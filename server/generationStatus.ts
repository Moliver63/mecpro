/**
 * Registro do estado da geracao de campanha por usuario+projeto (item 4, 27/12).
 *
 * Por que existe: quando a requisicao estoura o tempo, a geracao CONTINUA no
 * servidor. O cliente antes so perguntava "existe campanha nova?"; se a geracao
 * tinha FALHADO (Fact Guard, quality gate, IA fora) ele esperava 60s por nada.
 * Agora o servidor diz o estado real: gerando, concluida ou erro (com codigo).
 *
 * Em memoria, por processo: reinicio ou mais de uma instancia perde o registro
 * (o cliente cai no fallback antigo de /api/campaigns/latest). Guarda so
 * codigo fechado e id da campanha, nunca texto de erro.
 */
import { andamentoDaEtapa, ETAPAS_DA_GERACAO, type EtapaDaGeracao } from "../shared/generationStages";
import { classificarErroDeGeracao, detalheSeguroDoErro, ERRO_GERACAO_SEM_CAMPANHA, MENSAGEM_DE_ERRO_DE_GERACAO, type CodigoDeErroDeGeracao } from "../shared/generationErrors";

export type EstadoDaGeracao =
  | { estado: "gerando"; iniciadoEm: number; etapa?: EtapaDaGeracao }
  | { estado: "concluida"; iniciadoEm: number; campaignId: number; concluidaEm: number }
  | { estado: "erro"; iniciadoEm: number; codigo: CodigoDeErroDeGeracao; detalhe?: string };

const registro = new Map<string, EstadoDaGeracao>();
const VALIDADE_MS = 30 * 60_000;
const chave = (userId: number, projectId: number) => `${userId}:${projectId}`;

function limparAntigos(agora: number) {
  for (const [k, v] of registro) if (agora - v.iniciadoEm > VALIDADE_MS) registro.delete(k);
}

export function iniciarGeracao(userId: number, projectId: number, agora = Date.now()) {
  limparAntigos(agora);
  registro.set(chave(userId, projectId), { estado: "gerando", iniciadoEm: agora });
  return agora;
}
/** Marca a etapa atual. So avanca (ordem fixa) e so vale para a geracao que a iniciou. */
export function registrarEtapa(userId: number, projectId: number, iniciadoEm: number, etapa: EtapaDaGeracao) {
  const atual = registro.get(chave(userId, projectId));
  if (!atual || atual.estado !== "gerando" || atual.iniciadoEm !== iniciadoEm) return;
  const novo = ETAPAS_DA_GERACAO.indexOf(etapa);
  const velho = atual.etapa ? ETAPAS_DA_GERACAO.indexOf(atual.etapa) : -1;
  if (novo > velho) atual.etapa = etapa;
}
export function concluirGeracao(userId: number, projectId: number, iniciadoEm: number, campaignId: number) {
  const atual = registro.get(chave(userId, projectId));
  // Uma geracao nova ja substituiu esta: nao sobrescreve.
  if (atual && atual.iniciadoEm !== iniciadoEm) return;
  registro.set(chave(userId, projectId), { estado: "concluida", iniciadoEm, campaignId, concluidaEm: Date.now() });
}
export function falharGeracao(userId: number, projectId: number, iniciadoEm: number, erro: unknown): CodigoDeErroDeGeracao {
  let codigo = classificarErroDeGeracao(erro);
  if (codigo === "TIMEOUT") codigo = "DESCONHECIDO"; // demora de rede nao e falha definitiva da geracao em si
  const atual = registro.get(chave(userId, projectId));
  if (!atual || atual.iniciadoEm === iniciadoEm) registro.set(chave(userId, projectId), { estado: "erro", iniciadoEm, codigo, ...(detalheSeguroDoErro(erro) ? { detalhe: detalheSeguroDoErro(erro)! } : {}) });
  return codigo;
}
export function lerGeracao(userId: number, projectId: number, desde = 0, agora = Date.now()) {
  const v = registro.get(chave(userId, projectId));
  if (!v || v.iniciadoEm < desde || agora - v.iniciadoEm > VALIDADE_MS) return null;
  if (v.estado === "erro") return { estado: "erro" as const, codigo: v.codigo, mensagem: v.detalhe ?? MENSAGEM_DE_ERRO_DE_GERACAO[v.codigo] };
  if (v.estado === "concluida") return { estado: "concluida" as const, campaignId: v.campaignId };
  return { estado: "gerando" as const, ...andamentoDaEtapa(v.etapa) };
}
/**
 * Resumo da atividade de geracao de UM usuario, para o avatar (JP): ha geracao rodando agora e quando a ultima
 * campanha ficou pronta. So booleano e horario; nunca projeto, campanha ou texto. Mesma validade de 30 min.
 */
export function atividadeDeGeracaoDoUsuario(userId: number, agora = Date.now()): { gerando: boolean; concluidaEm: number | null; agora: number } {
  let gerando = false;
  let concluidaEm: number | null = null;
  const prefixo = `${userId}:`;
  for (const [k, v] of registro) {
    if (!k.startsWith(prefixo) || agora - v.iniciadoEm > VALIDADE_MS) continue;
    if (v.estado === "gerando") gerando = true;
    if (v.estado === "concluida" && (concluidaEm == null || v.concluidaEm > concluidaEm)) concluidaEm = v.concluidaEm;
  }
  return { gerando, concluidaEm, agora };
}

export interface LogDeGeracao { error: (area: string, msg: string, dados?: Record<string, unknown>) => void }

/**
 * Acompanha a promessa da geracao ate o fim, DECIDIDA ou nao pelo timeout da requisicao (P0-6):
 *  - rejeitou: registra o estado de erro e LOGA a causa (antes, com a corrida perdida para o timeout, ninguem logava);
 *  - resolveu sem campanha: vira erro SEM_CAMPANHA, com log (antes: "0 campanhas geradas" sem mensagem nem log);
 *  - resolveu com campanha: registra concluida.
 * Devolve uma promessa que rejeita nos dois casos de erro; o log nunca leva a mensagem crua alem de 300 caracteres.
 */
export function acompanharGeracao<T extends { id?: unknown } | null | undefined>(
  userId: number, projectId: number, iniciadoEm: number, promessa: Promise<T>, log: LogDeGeracao,
): Promise<T> {
  return promessa.then(
    (c) => {
      if (c && c.id) { concluirGeracao(userId, projectId, iniciadoEm, Number(c.id)); return c; }
      const erro = new Error(`${ERRO_GERACAO_SEM_CAMPANHA}: a geracao terminou sem devolver campanha`);
      falharGeracao(userId, projectId, iniciadoEm, erro);
      log.error("ai", "Geração terminou sem criar campanha", { userId, projectId, codigo: "SEM_CAMPANHA" });
      throw erro;
    },
    (e) => {
      const codigo = falharGeracao(userId, projectId, iniciadoEm, e);
      log.error("ai", "Geração de campanha falhou", { userId, projectId, codigo, erro: String((e as any)?.message ?? e ?? "").slice(0, 300) });
      throw e;
    },
  );
}

export function _limparParaTeste() { registro.clear(); }

/** Quanto a MCP espera a geracao antes de responder "gerando" (o cliente MCP corta em ~50 s; sobra folga para upload e resposta). */
export const ESPERA_MAXIMA_DA_MCP_MS = 40_000;

/**
 * Resposta da MCP quando a geracao ainda roda: nunca erro de tempo. A campanha so ganha id ao ser salva, entao o id
 * vem como `null` ate la; `get_generation_status` devolve o id quando a geracao termina.
 */
export function respostaDeGeracaoEmAndamento(projectId: number, name: string, leitura: ReturnType<typeof lerGeracao>) {
  const etapa = leitura && leitura.estado === "gerando" ? leitura : null;
  const passo = etapa ? ` (etapa ${etapa.indice} de ${etapa.total}: ${etapa.rotulo})` : "";
  return {
    text:
      `A campanha "${name}" ainda está sendo gerada${passo}. A geração continua no servidor e não deu erro de tempo. ` +
      `Em cerca de 1 minuto, chame get_generation_status com projectId ${projectId} para receber o id da campanha, ` +
      `ou confira list_campaigns. Ainda não publicada na Meta.`,
    structured: {
      estado: "gerando" as const,
      campaignId: null as number | null,
      projectId,
      name,
      etapa: etapa?.etapa ?? null,
      percentual: etapa?.percentual ?? null,
      proximoPasso: `get_generation_status(projectId=${projectId})`,
    },
  };
}

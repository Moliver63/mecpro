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
import { classificarErroDeGeracao, MENSAGEM_DE_ERRO_DE_GERACAO, type CodigoDeErroDeGeracao } from "../shared/generationErrors";

export type EstadoDaGeracao =
  | { estado: "gerando"; iniciadoEm: number }
  | { estado: "concluida"; iniciadoEm: number; campaignId: number }
  | { estado: "erro"; iniciadoEm: number; codigo: CodigoDeErroDeGeracao };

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
export function concluirGeracao(userId: number, projectId: number, iniciadoEm: number, campaignId: number) {
  const atual = registro.get(chave(userId, projectId));
  // Uma geracao nova ja substituiu esta: nao sobrescreve.
  if (atual && atual.iniciadoEm !== iniciadoEm) return;
  registro.set(chave(userId, projectId), { estado: "concluida", iniciadoEm, campaignId });
}
export function falharGeracao(userId: number, projectId: number, iniciadoEm: number, erro: unknown): CodigoDeErroDeGeracao {
  let codigo = classificarErroDeGeracao(erro);
  if (codigo === "TIMEOUT") codigo = "DESCONHECIDO"; // demora de rede nao e falha definitiva da geracao em si
  const atual = registro.get(chave(userId, projectId));
  if (!atual || atual.iniciadoEm === iniciadoEm) registro.set(chave(userId, projectId), { estado: "erro", iniciadoEm, codigo });
  return codigo;
}
export function lerGeracao(userId: number, projectId: number, desde = 0, agora = Date.now()) {
  const v = registro.get(chave(userId, projectId));
  if (!v || v.iniciadoEm < desde || agora - v.iniciadoEm > VALIDADE_MS) return null;
  if (v.estado === "erro") return { estado: "erro" as const, codigo: v.codigo, mensagem: MENSAGEM_DE_ERRO_DE_GERACAO[v.codigo] };
  if (v.estado === "concluida") return { estado: "concluida" as const, campaignId: v.campaignId };
  return { estado: "gerando" as const };
}
export function _limparParaTeste() { registro.clear(); }

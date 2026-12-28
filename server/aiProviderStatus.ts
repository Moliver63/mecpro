/**
 * Estado REAL da IA MECPro para a tela de Configuracoes (item 3, 27/12).
 *
 * Antes o cartao tinha "Ativo" fixo no JSX. Aqui o estado vem da cadeia de
 * provedores do chat: configuracao, pausa (cooldown), chaves esgotadas e a
 * ultima tentativa registrada.
 *
 * Seguranca por construcao: a saida e so vocabulario fechado (estado, codigo
 * de motivo, id do provedor, contagens). Nunca chave, prefixo de chave, nome
 * de variavel de ambiente, mensagem de erro ou prompt.
 */
export type EstadoDaIA = "ativo" | "instavel" | "fora";
export type MotivoDoProvedor = "ok" | "nao_configurado" | "em_pausa" | "sem_chave_disponivel";

export type TentativaRegistrada = { resultado: "ok" | "falha" | "pulado" | "sem_tempo"; codigoErro?: string; em: number };

export type ProvedorInstantaneo = { id: string; motivo: MotivoDoProvedor; ultima?: TentativaRegistrada };

export type SaudeDaIA = {
  estado: EstadoDaIA;
  /** Frase fixa, escrita por nos, pronta para o cliente final. */
  mensagem: string;
  provedores: Array<{ id: string; motivo: MotivoDoProvedor; ultimoResultado: TentativaRegistrada["resultado"] | null; ultimoCodigo: string | null; haSegundos: number | null }>;
};

/** So conta tentativa recente: falha de ontem nao deixa a IA "instavel" hoje. */
export const JANELA_DA_TENTATIVA_MS = 15 * 60_000;

const MENSAGENS: Record<EstadoDaIA, string> = {
  ativo: "A IA esta respondendo normalmente.",
  instavel: "A IA esta com instabilidade. Pode haver lentidao; seu trabalho continua salvo.",
  fora: "A IA esta fora do ar agora. Tente novamente em alguns minutos.",
};

export function classificarSaudeDaIA(provedores: ProvedorInstantaneo[], agora: number = Date.now()): SaudeDaIA {
  const recente = (p: ProvedorInstantaneo) => (p.ultima && agora - p.ultima.em <= JANELA_DA_TENTATIVA_MS ? p.ultima : undefined);
  const utilizaveis = provedores.filter(p => p.motivo === "ok");
  const comFalhaRecente = (p: ProvedorInstantaneo) => { const u = recente(p); return !!u && (u.resultado === "falha" || u.resultado === "sem_tempo"); };
  const funcionouRecente = (p: ProvedorInstantaneo) => recente(p)?.resultado === "ok";

  let estado: EstadoDaIA;
  if (!utilizaveis.length) estado = "fora";
  // Todos os utilizaveis falharam na ultima tentativa e nenhum funcionou depois.
  else if (utilizaveis.every(comFalhaRecente)) estado = "fora";
  // Algum provedor configurado esta em pausa/sem chave, ou algum falhou recentemente: ainda atende, mas sem folga.
  else if (provedores.some(p => p.motivo === "em_pausa" || p.motivo === "sem_chave_disponivel") || utilizaveis.some(comFalhaRecente)) estado = "instavel";
  else estado = "ativo";
  // Provedor que atendeu com sucesso por ultimo prevalece sobre pausa de outro: continua instavel, nunca "fora".
  if (estado === "fora" && utilizaveis.some(funcionouRecente)) estado = "instavel";

  return {
    estado,
    mensagem: MENSAGENS[estado],
    provedores: provedores.map(p => {
      const u = recente(p);
      return { id: p.id, motivo: p.motivo, ultimoResultado: u?.resultado ?? null, ultimoCodigo: u?.codigoErro ?? null, haSegundos: u ? Math.max(0, Math.round((agora - u.em) / 1000)) : null };
    }),
  };
}

// ── Registro em memoria da ultima tentativa por provedor ──
const ultimas = new Map<string, TentativaRegistrada>();
// Vocabulario fechado (mesmo de chatProviderTelemetry.CodigoDeErro): texto livre nunca entra.
const CODIGOS = /^(http_\d{3}|http_5xx|timeout|rede|cota|modelo_indisponivel|contexto_grande|credencial|sem_resposta|desconhecido)$/;
const RESULTADOS = new Set(["ok", "falha", "pulado", "sem_tempo"]);

export function anotarTentativaDeProvedor(e: { provedor: string; resultado: string; codigoErro?: string }, agora: number = Date.now()): void {
  try {
    const id = String(e.provedor || "").slice(0, 24).replace(/[^\w.-]/g, "_");
    if (!id || !RESULTADOS.has(e.resultado)) return;
    // "pulado" nao e tentativa: nao apaga a ultima tentativa real.
    if (e.resultado === "pulado") return;
    ultimas.set(id, { resultado: e.resultado as TentativaRegistrada["resultado"], codigoErro: e.codigoErro ? (CODIGOS.test(String(e.codigoErro)) ? String(e.codigoErro) : "desconhecido") : undefined, em: agora });
  } catch { /* passivo */ }
}

/** Provedores que a geracao de campanha (server/ai.ts) tenta, no mesmo vocabulario do painel. */
export const PROVEDORES_DA_GERACAO = ["gemini", "cloudflare", "deepseek", "groq", "openrouter"] as const;
const DA_GERACAO = new Map<string, TentativaRegistrada | undefined>(); // id -> o que havia antes (volta ao limpar)
let _falhasTotaisDaGeracao = 0;
export const contagemDeFalhasTotaisDaGeracao = () => _falhasTotaisDaGeracao;

/**
 * P0-5: a geracao de campanha percorreu TODOS os provedores e nenhum respondeu. O painel de Configuracoes
 * so enxergava o chat, entao mostrava "Ativo" com a geracao fora do ar. Marca cada provedor como falha recente.
 */
export function anotarFalhaTotalDaGeracao(agora: number = Date.now()): void {
  _falhasTotaisDaGeracao++;
  for (const id of PROVEDORES_DA_GERACAO) {
    if (!DA_GERACAO.has(id)) DA_GERACAO.set(id, ultimas.get(id));
    ultimas.set(id, { resultado: "falha", codigoErro: "sem_resposta", em: agora });
  }
}

/** Uma geracao voltou a funcionar: apaga so as falhas que a propria geracao marcou (as do chat ficam). */
export function limparFalhaTotalDaGeracao(): void {
  for (const [id, antes] of [...DA_GERACAO]) {
    if (ultimas.get(id)?.codigoErro === "sem_resposta") { if (antes) ultimas.set(id, antes); else ultimas.delete(id); }
    DA_GERACAO.delete(id);
  }
}

export function ultimaTentativaDe(id: string): TentativaRegistrada | undefined { return ultimas.get(id); }
export function _limparTentativasParaTeste(): void { ultimas.clear(); DA_GERACAO.clear(); _falhasTotaisDaGeracao = 0; }

/** Stripe/Resend: so se a configuracao existe. Nao sabemos se o servico externo esta no ar, e nao fingimos saber. */
export type ConfigDeServico = "configurado" | "nao_configurado";
export function estadoDeConfiguracao(valor: string | undefined | null): ConfigDeServico {
  return typeof valor === "string" && valor.trim() ? "configurado" : "nao_configurado";
}

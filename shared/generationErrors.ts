/**
 * Erros da geracao de campanha, traduzidos em um unico lugar (item 4, 27/12).
 * Usado pelo servidor (mensagem do TRPCError e registro de estado) e pelo
 * cliente (CampaignBuilder). Mensagens fixas em portugues: nunca repassam
 * texto cru do modelo, ids de campo ou stack ao usuario.
 */
export type CodigoDeErroDeGeracao =
  | "CREATIVE_REPAIR_REQUIRED" | "FACT_CONFLICT" | "QUALITY_GATE" | "ROTEIRO_LIMITE" | "SEM_CAMPANHA" | "IA_INDISPONIVEL" | "TIKTOK_SEM_VIDEO" | "TIMEOUT" | "BRIEFING" | "LIMITE" | "DESCONHECIDO";

export const MENSAGEM_DE_ERRO_DE_GERACAO: Record<CodigoDeErroDeGeracao, string> = {
  CREATIVE_REPAIR_REQUIRED: "Os textos dos anúncios ficaram fora das regras (tamanho ou campo vazio) e a IA não conseguiu corrigir. Nada foi salvo. Gere de novo; se repetir, simplifique a descrição da oferta.",
  FACT_CONFLICT: "A IA escreveu algo que não está nos dados que você confirmou (preço, endereço, número ou promessa). Nada foi salvo. Confira os dados do projeto e gere de novo.",
  QUALITY_GATE: "A campanha não passou na checagem de qualidade (criativos insuficientes ou com problema). Nada foi salvo. Gere de novo ou ajuste o briefing.",
  ROTEIRO_LIMITE: "O limite de chamadas de IA para reparar roteiros foi atingido e alguns cards ficaram sem roteiro. Nada foi salvo. Gere de novo.",
  SEM_CAMPANHA: "A geração terminou sem criar nenhuma campanha. Nada foi salvo. Tente de novo; se repetir, avise o suporte com o horário da tentativa.",
  TIKTOK_SEM_VIDEO: "Campanha de TikTok precisa de vídeo em todo criativo e não foi possível gerar. Nada foi salvo. Confira o gerador de vídeo (JSON2Video ou WanGP) e gere de novo, ou envie os vídeos você mesmo.",
  IA_INDISPONIVEL: "A IA está indisponível neste momento. Nada foi salvo. Tente novamente em alguns minutos.",
  TIMEOUT: "A geração está demorando mais que o normal. Vamos continuar verificando.",
  BRIEFING: "Faltam informações obrigatórias do briefing para gerar a campanha.",
  LIMITE: "Você atingiu o limite do plano para gerar campanhas.",
  DESCONHECIDO: "Não foi possível gerar a campanha agora. Nada foi salvo. Tente de novo em instantes.",
};

/** Erros de rede/tempo: a geracao pode ter continuado no servidor. Qualquer outro erro e definitivo. */
export function ehErroDeDemora(texto: string): boolean {
  return /TIMEOUT|demorou|Failed to fetch|Load failed|transform response|NetworkError|aborted|Bad Gateway|Gateway Time-?out|Service Unavailable|ECONNRESET|Unexpected token <|<html/i.test(texto);
}

/** Marca do erro "a geracao terminou e nao devolveu campanha" (P0-6: nunca "0 campanhas" sem explicacao). */
export const ERRO_GERACAO_SEM_CAMPANHA = "GERACAO_SEM_CAMPANHA";

const LIMITE_ROTEIRO = /Limite de (\d{1,3}) chamadas de IA para reparar roteiros atingido\. Cards sem roteiro: (\d{1,3}(?:, \d{1,3})*)\./;
/**
 * Frase que o usuario PODE ver com dado do erro (so numeros reconstruidos de um padrao fechado): o limite de
 * chamadas e quais cards ficaram sem roteiro. Qualquer outro texto cru continua proibido.
 */
export function detalheSeguroDoErro(erro: unknown): string | null {
  const t = String((erro as { message?: string })?.message ?? erro ?? "");
  const m = LIMITE_ROTEIRO.exec(t);
  return m ? `Limite de ${m[1]} chamadas de IA para reparar roteiros atingido. Cards sem roteiro: ${m[2]}. Nada foi salvo. Gere de novo ou escreva o roteiro desses cards.` : null;
}

export function classificarErroDeGeracao(erro: unknown): CodigoDeErroDeGeracao {
  const t = String((erro as { message?: string })?.message ?? erro ?? "");
  if (LIMITE_ROTEIRO.test(t)) return "ROTEIRO_LIMITE";
  if (t.includes(ERRO_GERACAO_SEM_CAMPANHA)) return "SEM_CAMPANHA";
  if (/CREATIVE_REPAIR_REQUIRED/.test(t)) return "CREATIVE_REPAIR_REQUIRED";
  if (/TIKTOK_SEM_VIDEO/.test(t)) return "TIKTOK_SEM_VIDEO";
  if (/QUALITY_GATE/.test(t)) return "QUALITY_GATE";
  if (/FACT_CONFLICT/.test(t)) return "FACT_CONFLICT";
  if (/PROVIDERS_UNAVAILABLE|provedores de IA|Todas as chaves|QUOTA_EXHAUSTED/i.test(t)) return "IA_INDISPONIVEL";
  if (ehErroDeDemora(t)) return "TIMEOUT";
  return "DESCONHECIDO";
}

/**
 * Texto que o cliente mostra para um erro definitivo da geracao.
 * O servidor ja devolve mensagem fixa em portugues (campaigns.generate traduz tudo que nao e TRPCError),
 * entao uma mensagem que veio do servidor (erro tRPC com `data.code`) e repassada como esta: limite do plano,
 * briefing bloqueado e geracao duplicada continuam com o texto proprio. Erro sem origem no servidor
 * (rede, parse) ou texto reconhecido como cru vira a mensagem fixa correspondente.
 */
export function mensagemDeGeracaoParaOUsuario(erro: unknown): string {
  const e = erro as { message?: string; data?: { code?: string } } | null;
  const msg = String(e?.message ?? "").trim();
  const detalhe = detalheSeguroDoErro(erro);
  if (detalhe) return detalhe;
  const fixas = Object.values(MENSAGEM_DE_ERRO_DE_GERACAO);
  if (fixas.includes(msg)) return msg;
  const codigo = classificarErroDeGeracao(erro);
  if (codigo !== "DESCONHECIDO") return MENSAGEM_DE_ERRO_DE_GERACAO[codigo];
  // Validacao zod do input chega como JSON ("[{...}]"): nunca vai para a tela.
  if (msg && e?.data?.code && e.data.code !== "INTERNAL_SERVER_ERROR" && !/^[\[{]/.test(msg)) return msg;
  return MENSAGEM_DE_ERRO_DE_GERACAO.DESCONHECIDO;
}

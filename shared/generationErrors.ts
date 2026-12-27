/**
 * Erros da geracao de campanha, traduzidos em um unico lugar (item 4, 27/12).
 * Usado pelo servidor (mensagem do TRPCError e registro de estado) e pelo
 * cliente (CampaignBuilder). Mensagens fixas em portugues: nunca repassam
 * texto cru do modelo, ids de campo ou stack ao usuario.
 */
export type CodigoDeErroDeGeracao =
  | "CREATIVE_REPAIR_REQUIRED" | "FACT_CONFLICT" | "QUALITY_GATE" | "IA_INDISPONIVEL" | "TIMEOUT" | "BRIEFING" | "LIMITE" | "DESCONHECIDO";

export const MENSAGEM_DE_ERRO_DE_GERACAO: Record<CodigoDeErroDeGeracao, string> = {
  CREATIVE_REPAIR_REQUIRED: "Os textos dos anúncios ficaram fora das regras (tamanho ou campo vazio) e a IA não conseguiu corrigir. Nada foi salvo. Gere de novo; se repetir, simplifique a descrição da oferta.",
  FACT_CONFLICT: "A IA escreveu algo que não está nos dados que você confirmou (preço, endereço, número ou promessa). Nada foi salvo. Confira os dados do projeto e gere de novo.",
  QUALITY_GATE: "A campanha não passou na checagem de qualidade (criativos insuficientes ou com problema). Nada foi salvo. Gere de novo ou ajuste o briefing.",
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

export function classificarErroDeGeracao(erro: unknown): CodigoDeErroDeGeracao {
  const t = String((erro as { message?: string })?.message ?? erro ?? "");
  if (/CREATIVE_REPAIR_REQUIRED/.test(t)) return "CREATIVE_REPAIR_REQUIRED";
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
  const fixas = Object.values(MENSAGEM_DE_ERRO_DE_GERACAO);
  if (fixas.includes(msg)) return msg;
  const codigo = classificarErroDeGeracao(erro);
  if (codigo !== "DESCONHECIDO") return MENSAGEM_DE_ERRO_DE_GERACAO[codigo];
  // Validacao zod do input chega como JSON ("[{...}]"): nunca vai para a tela.
  if (msg && e?.data?.code && e.data.code !== "INTERNAL_SERVER_ERROR" && !/^[\[{]/.test(msg)) return msg;
  return MENSAGEM_DE_ERRO_DE_GERACAO.DESCONHECIDO;
}

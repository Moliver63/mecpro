/**
 * Aplicacao da Recomendacao Inteligente ao formulario (itens 7 e 8, 27/12).
 *  - orcamento: se a recomendacao MUDA o que o usuario ja definiu, devolve o valor atual para a tela
 *    pedir confirmacao (nunca troca em silencio);
 *  - formato: o que o usuario escolheu nao e sobrescrito; a recomendacao vira sugestao em texto;
 *  - texto livre usa rotulos em portugues, nunca codigo cru.
 */
import { rotuloDeCta, rotuloDeFormato, rotuloDeGatilho } from "./ctaLabels";

export const ORCAMENTO_POR_FAIXA: Record<string, number> = { low: 500, mid: 1500, high: 3000, premium: 5000 };
export const DURACAO_POR_FAIXA: Record<string, number> = { short: 7, mid: 30, long: 60 };

export interface PlanoDeAplicacao {
  orcamentoAtual: number;
  orcamentoNovo: number | null;
  mudaOrcamento: boolean;
  duracaoAtual: number;
  duracaoNova: number | null;
  mudaDuracao: boolean;
  /** Texto para extraContext; vazio quando o usuario ja escreveu o dele. */
  extraContexto: string;
  /** Formato recomendado, em portugues, quando o usuario ja escolheu outro (so mostrar como sugestao). */
  formatoSugerido: string | null;
}

export function planejarAplicacao(
  form: { budget: number; duration: number; mediaFormat?: string; extraContext?: string },
  rec: any, niche: string,
): PlanoDeAplicacao {
  const orcamentoNovo = ORCAMENTO_POR_FAIXA[rec?.recommendedBudget] ?? null;
  const duracaoNova = DURACAO_POR_FAIXA[rec?.recommendedDuration] ?? null;
  const usuarioEscolheuFormato = !!form.mediaFormat && form.mediaFormat !== "mixed";
  const formatoPt = rec?.recommendedFormat ? rotuloDeFormato(rec.recommendedFormat) : "";
  const partes: string[] = [];
  if (formatoPt && !usuarioEscolheuFormato) partes.push(`Formato sugerido: ${formatoPt}.`);
  if (rec?.recommendedTrigger) partes.push(`Gatilho: ${rotuloDeGatilho(rec.recommendedTrigger)}.`);
  if (rec?.recommendedCta) partes.push(`Botão: ${rotuloDeCta(rec.recommendedCta)}.`);
  if (partes.length) partes.push(`Baseado em campanhas reais do segmento ${niche}.`);
  return {
    orcamentoAtual: form.budget,
    orcamentoNovo,
    mudaOrcamento: orcamentoNovo != null && orcamentoNovo !== form.budget,
    duracaoAtual: form.duration,
    duracaoNova,
    mudaDuracao: duracaoNova != null && duracaoNova !== form.duration,
    extraContexto: form.extraContext?.trim() ? "" : partes.join(" "),
    formatoSugerido: formatoPt && usuarioEscolheuFormato && form.mediaFormat !== rec.recommendedFormat ? formatoPt : null,
  };
}

/** Metrica esperada: sem dado = null (a tela mostra "sem dados do segmento"), nunca 0,00. */
export function metricaOuNulo(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

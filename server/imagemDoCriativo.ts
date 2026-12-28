import { criativoTemMidia } from "./carouselAudit";

/**
 * Imagem de criativo que falha (teste pos-deploy 28/12, campanha 839, card 3): `generateAdImage` devolveu nulo
 * (provedor fora ou timeout de 20 s) e o codigo seguiu sem log, sem nova tentativa e sem marcar o card. O card
 * saiu da geracao sem imagem e ninguem foi avisado. Aqui ficam as regras, puras e testaveis:
 *  - uma nova tentativa quando a primeira falha;
 *  - se a segunda tambem falha, o card e marcado com aviso claro;
 *  - a pre-checagem de publicacao bloqueia o card marcado (e qualquer card sem midia).
 */

export const MENSAGEM_IMAGEM_FALHOU = "A imagem deste card não foi gerada. Gere de novo ou envie uma foto antes de publicar.";

export interface ResultadoDaImagem { url: string | null; tentativas: number }

/** Roda `gerar` e tenta de novo UMA vez quando devolve nulo ou lanca. Nunca lanca. */
export async function gerarComUmaRetentativa(gerar: () => Promise<string | null>): Promise<ResultadoDaImagem> {
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    try {
      const url = await gerar();
      if (url) return { url, tentativas: tentativa };
    } catch { /* conta como falha desta tentativa */ }
  }
  return { url: null, tentativas: 2 };
}

/** Marca o card sem imagem: aviso visivel e revisao obrigatoria. Devolve o mesmo objeto. */
export function marcarFalhaDeImagem(creative: any, tentativas: number): any {
  creative.imageFailed = true;
  creative.imageAttempts = tentativas;
  creative.imageError = MENSAGEM_IMAGEM_FALHOU;
  creative.needsReview = true;
  return creative;
}

/** Imagem entrou depois (nova geracao ou upload): limpa a marca de falha. */
export function limparFalhaDeImagem(creative: any): any {
  delete creative.imageFailed; delete creative.imageAttempts; delete creative.imageError;
  return creative;
}

/** Indices dos cards sem midia publicavel (marcados como falha ou simplesmente vazios). */
export function criativosSemMidia(creatives: any[]): number[] {
  return (creatives || []).map((c, i) => ({ c, i })).filter(({ c }) => !criativoTemMidia(c)).map(({ i }) => i);
}

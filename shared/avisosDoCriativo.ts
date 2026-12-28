/**
 * Avisos que o card do criativo mostra na tela. Puro, sem rede. Um lugar so para os avisos de midia:
 *  - imagem que nao foi gerada (teste 28/12, campanha 839, card 3);
 *  - formato de video sem nenhum video vinculado (card 1 da mesma campanha).
 */
export const AVISO_SEM_IMAGEM = "A imagem deste card não foi gerada. Gere de novo ou envie uma foto antes de publicar.";
export const AVISO_SEM_VIDEO = "Este card está marcado como vídeo, mas nenhum vídeo foi enviado. Envie o vídeo ou mude o formato para imagem.";

const temVideo = (c: any): boolean => !!(
  c?.videoUrl || c?.feedVideoUrl || c?.storyVideoUrl || c?.storyVideoId || c?.feedVideoId || c?.squareVideoId
  || c?.publishMedia?.videoId || c?.creativeSystemV2?.legacyProjection?.publishMedia?.videoId
);
const temImagem = (c: any): boolean => !!(
  c?.feedImageUrl || c?.feedImageHash || c?.imageUrl || c?.imageHash || c?.metaImageHash || c?.mediaUrl
  || c?.storyImageUrl || c?.squareImageUrl
);

/** O formato do card pede video? ("Vídeo 15s", mediaType "video"). */
export function pedeVideo(c: any): boolean {
  const f = String(c?.format ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return c?.mediaType === "video" || /\bvideo\b/.test(f);
}

/**
 * Sem nenhum video vinculado, um card de formato video vira imagem (quando ha imagem), guardando o formato
 * original e uma nota para a tela. Teste 28/12, campanha 839, card 1: "Vídeo 15s" so com imagem. Devolve copia.
 * Video de banco (Pixabay) nao conta: nao e do cliente e nao e o que a publicacao envia.
 */
export function ajustarFormatoSemVideo<T extends Record<string, any>>(c: T): T {
  if (!pedeVideo(c) || temVideo(c) || !temImagem(c)) return c;
  return { ...c, mediaType: "image", format: "Imagem estática", formatoOriginal: c.format ?? "Vídeo", formatoAjustadoSemVideo: true };
}

export const AVISO_FORMATO_AJUSTADO = "Este card era de vídeo, mas nenhum vídeo foi enviado; o formato virou imagem. Envie um vídeo se quiser manter o formato original.";

export function avisosDoCriativo(c: any): string[] {
  const avisos: string[] = [];
  if (c?.formatoAjustadoSemVideo === true && !temVideo(c)) avisos.push(AVISO_FORMATO_AJUSTADO);
  if (!temImagem(c) && !temVideo(c)) avisos.push(AVISO_SEM_IMAGEM);
  else if (pedeVideo(c) && !temVideo(c)) avisos.push(AVISO_SEM_VIDEO);
  return avisos;
}

/**
 * Rotulo do video no Media Studio de UM criativo. "Vídeo OK" so aparece quando este card tem video de
 * verdade; o provedor configurado sozinho nao e video (item 3 do lote TikTok, campanha 840).
 */
export function rotuloDoVideo(estado: { provedorPronto?: boolean; provedor?: string; criativoTemVideo: boolean }): string {
  if (estado.criativoTemVideo) return "Vídeo OK";
  if (estado.provedorPronto) return `Sem vídeo neste criativo (gerador ${estado.provedor || "disponível"} pronto)`;
  return "Sem vídeo: configure JSON2VIDEO_API_KEY ou WanGP local";
}

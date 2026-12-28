/**
 * Avisos que o card do criativo mostra na tela. Puro, sem rede. Um lugar so para os avisos de midia:
 *  - imagem que nao foi gerada (teste 28/12, campanha 839, card 3);
 *  - formato de video sem nenhum video vinculado (card 1 da mesma campanha).
 */
export const AVISO_SEM_IMAGEM = "A imagem deste card não foi gerada. Gere de novo ou envie uma foto antes de publicar.";
export const AVISO_SEM_VIDEO = "Este card está marcado como vídeo, mas nenhum vídeo foi enviado. Envie o vídeo ou mude o formato para imagem.";

const temVideo = (c: any): boolean => !!(
  c?.videoUrl || c?.feedVideoUrl || c?.storyVideoUrl || c?._pixabayVideoUrl || c?.storyVideoId || c?.feedVideoId || c?.squareVideoId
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

export function avisosDoCriativo(c: any): string[] {
  const avisos: string[] = [];
  if (!temImagem(c) && !temVideo(c)) avisos.push(AVISO_SEM_IMAGEM);
  else if (pedeVideo(c) && !temVideo(c)) avisos.push(AVISO_SEM_VIDEO);
  return avisos;
}

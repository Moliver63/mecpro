import { getCreativeVideoId } from "./carouselAudit";

/** Campanha so de TikTok: o formato e vertical em video, nao existe anuncio de TikTok sem video. */
export function exigeVideoNoTikTok(plataforma: unknown): boolean {
  return String(plataforma ?? "").trim().toLowerCase() === "tiktok";
}

/** Video de verdade: arquivo gerado/enviado ou id de video ja subido. Video de banco de imagens nao conta. */
export function criativoTemVideo(c: any): boolean {
  if (!c) return false;
  if (getCreativeVideoId(c)) return true;
  return [c.videoUrl, c.storyVideoUrl, c.feedVideoUrl, c.squareVideoUrl]
    .some((u) => typeof u === "string" && /^https?:\/\//i.test(u.trim()));
}

export function criativosSemVideo(creatives: any[]): number[] {
  const faltam: number[] = [];
  (creatives || []).forEach((c, i) => { if (!criativoTemVideo(c)) faltam.push(i); });
  return faltam;
}

export const ERRO_TIKTOK_SEM_VIDEO = "TIKTOK_SEM_VIDEO";

export function erroTikTokSemVideo(indices: number[], motivo: "provedor" | "falha"): Error {
  const lista = indices.map((i) => i + 1).join(", ");
  const detalhe = motivo === "provedor"
    ? "O gerador de vídeo não está configurado."
    : `Não foi possível gerar o vídeo do criativo ${lista}.`;
  return new Error(`${ERRO_TIKTOK_SEM_VIDEO}: ${detalhe}`);
}

/**
 * Garante video em todo criativo de uma campanha TikTok. Tenta gerar uma vez por card (e mais uma se falhar).
 * Quem nao ficou com video entra em `falhas`: a geracao deve parar, nao salvar campanha TikTok sem video.
 */
export async function garantirVideoNosCriativos(
  creatives: any[],
  gerar: (c: any, indice: number) => Promise<string | null>,
): Promise<{ criativos: any[]; falhas: number[] }> {
  const criativos = (creatives || []).map((c) => ({ ...c }));
  const falhas: number[] = [];
  for (const i of criativosSemVideo(criativos)) {
    let url: string | null = null;
    for (let tentativa = 0; tentativa < 2 && !url; tentativa++) {
      try { url = await gerar(criativos[i], i); } catch { url = null; }
    }
    if (url) {
      criativos[i].storyVideoUrl = url;
      criativos[i].videoUrl = url;
      delete criativos[i].videoFailed;
    } else {
      criativos[i].videoFailed = true;
      falhas.push(i);
    }
  }
  return { criativos, falhas };
}

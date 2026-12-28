/**
 * Configuração do avatar animado. Nome, imagem e vídeos vêm daqui, para outro cliente trocar o personagem
 * sem mexer no componente: basta passar outro `AvatarConfig` (ou trocar o padrão abaixo).
 * Regras dos vídeos: MP4 H.264, mudo, curto, em loop, no máximo 1,5 MB cada (ver docs/AVATAR_ANIMADO.md).
 */
export const ESTADOS_DO_AVATAR = ["parado", "acenando", "pensando", "comemorando", "falando"] as const;
export type EstadoDoAvatar = (typeof ESTADOS_DO_AVATAR)[number];

export const ROTULO_DO_ESTADO: Record<EstadoDoAvatar, string> = {
  parado: "parado",
  acenando: "acenando",
  pensando: "pensando",
  comemorando: "comemorando",
  falando: "falando",
};

export interface AvatarConfig {
  /** Identificador estável (pasta em client/public/avatar/<id>/). */
  id: string;
  /** Nome exibido (ex.: texto alternativo). */
  nome: string;
  /** Imagem parada: aparece enquanto o vídeo carrega, quando falta o vídeo e com "reduzir movimento". */
  imagem: string;
  /** Um vídeo por estado. Estado sem vídeo mostra a imagem parada, sem erro. */
  videos: Partial<Record<EstadoDoAvatar, string>>;
  /** Cor de fundo do círculo (o avatar tem fundo próprio, não depende da tela). */
  fundo?: string;
}

export const TAMANHO_MAXIMO_DO_VIDEO_BYTES = 1.5 * 1024 * 1024;

export function configDeAvatar(id: string, nome: string, extras: Partial<Pick<AvatarConfig, "fundo">> = {}): AvatarConfig {
  const base = `/avatar/${id}`;
  return {
    id,
    nome,
    imagem: `${base}/${id}.jpg`,
    videos: Object.fromEntries(ESTADOS_DO_AVATAR.map((e) => [e, `${base}/${e}.mp4`])) as AvatarConfig["videos"],
    ...extras,
  };
}

/** Padrão do MecProAI. */
export const AVATAR_PADRAO: AvatarConfig = configDeAvatar("jp", "JP", {
  fundo: "linear-gradient(160deg, #dbeafe 0%, #bfdbfe 55%, #93c5fd 100%)",
});

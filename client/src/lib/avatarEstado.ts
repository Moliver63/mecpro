import type { EstadoDoAvatar } from "./avatarConfig";

/**
 * Qual estado o avatar mostra, a partir do que acontece de verdade no fluxo.
 * Prioridade (do mais importante ao menos): comemorando > pensando > falando > acenando > parado.
 *  - comemorando: a campanha acabou de ficar pronta
 *  - pensando: a geração roda (servidor) ou o chat espera a resposta
 *  - falando: o assistente acabou de responder
 *  - acenando: o chat acabou de abrir
 */
export interface EntradaDoAvatar {
  comemorando?: boolean;
  pensando?: boolean;
  falando?: boolean;
  acenando?: boolean;
}

export function estadoDoAvatar(e: EntradaDoAvatar): EstadoDoAvatar {
  if (e.comemorando) return "comemorando";
  if (e.pensando) return "pensando";
  if (e.falando) return "falando";
  if (e.acenando) return "acenando";
  return "parado";
}

/** Duração de cada estado de passagem (ms). `parado` e `pensando` duram enquanto a condição existir. */
export const DURACAO_ACENANDO_MS = 3200;
export const DURACAO_COMEMORANDO_MS = 4500;
export const FALANDO_MIN_MS = 2000;
export const FALANDO_MAX_MS = 8000;

/** Quanto o avatar "fala" depois de uma resposta: proporcional ao tamanho, entre 2 s e 8 s (~14 caracteres por segundo). */
export function duracaoDaFala(texto: string): number {
  const ms = Math.round((String(texto || "").length / 14) * 1000);
  return Math.min(FALANDO_MAX_MS, Math.max(FALANDO_MIN_MS, ms));
}

/**
 * Próximo estado provável, para pré-carregar só esse vídeo (nunca todos):
 *  parado, acenando e falando -> pensando (o passo seguinte real é o usuário enviar algo e a IA trabalhar)
 *  pensando -> comemorando (a campanha ficar pronta)
 *  comemorando -> nenhum (volta ao repouso, que o navegador já tem em cache)
 */
export function proximoProvavel(atual: EstadoDoAvatar): EstadoDoAvatar | null {
  switch (atual) {
    case "parado": return "pensando";
    case "acenando": return "pensando";
    case "pensando": return "comemorando";
    case "falando": return "pensando";
    case "comemorando": return null;
  }
}

/** Vídeo que o estado deve tocar agora, ou null (sem vídeo configurado: mostra a imagem parada). */
export function fonteDoVideo(videos: Partial<Record<EstadoDoAvatar, string>>, estado: EstadoDoAvatar): string | null {
  return videos[estado] || null;
}

/** Único vídeo a pré-carregar: o do próximo estado provável, se existir e for diferente do que já toca. */
export function fonteParaPrecarregar(videos: Partial<Record<EstadoDoAvatar, string>>, estado: EstadoDoAvatar): string | null {
  const prox = proximoProvavel(estado);
  if (!prox) return null;
  const src = videos[prox] || null;
  return src && src !== videos[estado] ? src : null;
}

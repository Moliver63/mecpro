import { AVATAR_PADRAO, ROTULO_DO_ESTADO, type AvatarConfig, type EstadoDoAvatar } from "@/lib/avatarConfig";

export interface AvatarAnimadoProps {
  estado: EstadoDoAvatar;
  /** Troca o personagem inteiro (nome, imagem e vídeos). Padrão: JP. */
  config?: AvatarConfig;
  /** Diâmetro do círculo em px. */
  tamanho?: number;
  className?: string;
}

/** Avatar em círculo com fundo próprio. Nesta etapa mostra a imagem parada; o vídeo de cada estado entra no item 2. */
export function AvatarAnimado({ estado, config = AVATAR_PADRAO, tamanho = 44, className }: AvatarAnimadoProps) {
  return (
    <div
      role="img"
      aria-label={`${config.nome}, ${ROTULO_DO_ESTADO[estado]}`}
      data-avatar={config.id}
      data-estado={estado}
      className={`avatar-animado${className ? ` ${className}` : ""}`}
      style={{ width: tamanho, height: tamanho, background: config.fundo }}
    >
      <img className="avatar-animado-imagem" src={config.imagem} alt="" draggable={false} />
    </div>
  );
}

import { useState } from "react";
import { AVATAR_PADRAO, ROTULO_DO_ESTADO, type AvatarConfig, type EstadoDoAvatar } from "@/lib/avatarConfig";
import { fonteDoVideo, fonteParaPrecarregar } from "@/lib/avatarEstado";
import { useReduzirMovimento } from "@/hooks/useReduzirMovimento";

export interface AvatarAnimadoProps {
  estado: EstadoDoAvatar;
  /** Troca o personagem inteiro (nome, imagem e vídeos). Padrão: JP. */
  config?: AvatarConfig;
  /** Diâmetro do círculo em px. */
  tamanho?: number;
  className?: string;
  /** Força o modo sem movimento (teste). Sem isso, segue a preferência "reduzir movimento" do sistema. */
  reduzirMovimento?: boolean;
}

/**
 * Avatar em círculo com fundo próprio. A imagem parada fica sempre por baixo: é o que se vê enquanto o vídeo carrega.
 * Cada estado toca um MP4 curto, mudo, em loop. Só o vídeo do PRÓXIMO estado provável é pré-carregado.
 */
export function AvatarAnimado({ estado, config = AVATAR_PADRAO, tamanho = 44, className, reduzirMovimento }: AvatarAnimadoProps) {
  const [tocando, setTocando] = useState<string | null>(null);
  // Vídeos que faltam ou não decodificam: o estado cai na imagem parada, sem erro na tela e sem nova tentativa.
  const [falhas, setFalhas] = useState<ReadonlySet<string>>(() => new Set());
  const falhou = (s: string) => setFalhas((a) => (a.has(s) ? a : new Set(a).add(s)));
  const reduzirDoSistema = useReduzirMovimento();
  // "Reduzir movimento": só a imagem parada. Nenhum vídeo é criado, tocado nem baixado.
  const semMovimento = reduzirMovimento ?? reduzirDoSistema;
  const candidato = semMovimento ? null : fonteDoVideo(config.videos, estado);
  const src = candidato && !falhas.has(candidato) ? candidato : null;
  const candidatoProximo = semMovimento ? null : fonteParaPrecarregar(config.videos, estado);
  const proximo = candidatoProximo && !falhas.has(candidatoProximo) ? candidatoProximo : null;

  return (
    <div
      role="img"
      aria-label={`${config.nome}, ${ROTULO_DO_ESTADO[estado]}`}
      data-avatar={config.id}
      data-estado={estado}
      data-sem-movimento={semMovimento}
      className={`avatar-animado${className ? ` ${className}` : ""}`}
      style={{ width: tamanho, height: tamanho, background: config.fundo }}
    >
      <img className="avatar-animado-imagem" src={config.imagem} alt="" draggable={false} />
      {src && (
        <video
          key={src}
          className="avatar-animado-video"
          src={src}
          data-pronto={tocando === src}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          disablePictureInPicture
          aria-hidden="true"
          tabIndex={-1}
          onPlaying={() => setTocando(src)}
          onError={() => falhou(src)}
        />
      )}
      {proximo && <video key={`proximo:${proximo}`} src={proximo} muted playsInline preload="auto" hidden aria-hidden="true" tabIndex={-1} onError={() => falhou(proximo)} />}
    </div>
  );
}

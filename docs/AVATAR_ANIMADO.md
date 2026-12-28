# Avatar animado (JP)

Criado em 28/12/2026 no ramo `avatar-jp-28dez`.

## O que é
`AvatarAnimado` (`client/src/components/AvatarAnimado.tsx`): personagem em círculo com fundo próprio, cinco estados:
parado, acenando, pensando, comemorando, falando. Cada estado toca um MP4 curto em loop.

## Configuração (para outro cliente trocar o personagem)
`client/src/lib/avatarConfig.ts`: `AvatarConfig { id, nome, imagem, videos, fundo }`. O padrão é `AVATAR_PADRAO` (JP).
Outro personagem: `configDeAvatar("ana", "Ana")` usa `/avatar/ana/ana.jpg` e `/avatar/ana/<estado>.mp4`; passe em
`<AvatarAnimado config={...} />`. Nada no componente é específico do JP.

## Ligação ao fluxo (chat de criação de campanha, `CampaignChat.tsx`)
| Estado | Quando |
|---|---|
| acenando | o chat acabou de abrir (3,2 s) |
| falando | o assistente acabou de responder (2 a 8 s, proporcional ao texto) |
| pensando | o chat espera a resposta OU o servidor diz que há geração rodando (`/api/campaigns/generation-activity`, a cada 4 s) |
| comemorando | a resposta trouxe campanha criada, ou o servidor registrou uma conclusão nova (4,5 s) |
| parado | o resto |

Prioridade quando mais de um vale: comemorando, pensando, falando, acenando, parado. Abrir o chat com campanha antiga no
servidor ou restaurar histórico não comemora nem fala (só a virada de carregando para pronto conta).

## Vídeos: `client/public/avatar/jp/`
Um arquivo por estado, nomes exatos: `parado.mp4`, `acenando.mp4`, `pensando.mp4`, `comemorando.mp4`, `falando.mp4`.
Imagem parada: `jp.jpg`. MP4 H.264, sem áudio, quadrado, em loop, no máximo 1,5 MB cada (o teste
`client/src/lib/__tests__/avatarArquivos.test.ts` falha se passar). Comando para comprimir:

    ffmpeg -i entrada.mp4 -an -vf "scale=480:480:force_original_aspect_ratio=increase,crop=480:480,fps=24" \
      -c:v libx264 -profile:v main -pix_fmt yuv420p -crf 28 -preset slow -movflags +faststart saida.mp4

Se faltar um arquivo (ou não decodificar), aquele estado mostra a imagem parada, sem erro na tela e sem nova tentativa.
Enquanto o vídeo carrega, também aparece a imagem parada. Só o vídeo do próximo estado provável é pré-carregado.

## Acessibilidade e consumo
- "Reduzir movimento" do sistema: só a imagem, nenhum `<video>` é criado nem baixado.
- Vídeo mudo, `playsinline`, sem controles, fora da ordem de tabulação; o círculo tem `aria-label` "JP, <estado>".
- Poll do servidor: só com o chat aberto e a aba visível, a cada 4 s, resposta de poucos bytes (booleano e horário).

## Limites conhecidos
- O estado de geração do servidor é em memória (ver `docs/CHANGELOG_2026-12-27.md`): reinício perde o registro.
- Gerações feitas pelo chat (`gerar_campanha`) não passam pelo registro do servidor: nelas o avatar pensa pelo
  carregamento do próprio chat. Gerações do construtor (outra aba) entram pelo registro.
- Só o cabeçalho do chat usa o avatar animado; o cartão de boas-vindas e a bolha flutuante continuam com a imagem estática.

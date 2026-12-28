# 28/12/2026: avatar animado JP (ramo `avatar-jp-28dez`, a partir da main `d46973a`)

Documento da feature: [AVATAR_ANIMADO.md](AVATAR_ANIMADO.md). Um commit por item.

1. Componente `AvatarAnimado` com 5 estados e `AvatarConfig` (nome, imagem, vídeos, fundo). Padrão JP; outro cliente passa outro `config`.
2. Vídeo curto em loop por estado (mudo, autoplay, playsinline) dentro do círculo com fundo próprio. A imagem parada fica por baixo enquanto o vídeo carrega. Só o próximo estado provável é pré-carregado.
3. Ligação ao fluxo real do chat de criação: acena ao abrir, fala ao responder, pensa enquanto o chat espera ou o servidor diz que há geração (`GET /api/campaigns/generation-activity`, só booleano e horário do próprio usuário), comemora quando a campanha fica pronta.
4. "Reduzir movimento": só a imagem; nenhum `<video>` é criado nem baixado.
5. `client/public/avatar/jp/`: imagem parada incluída; vídeo faltando ou com erro cai na imagem, sem erro na tela; teste barra arquivo acima de 1,5 MB.

## O que NÃO está pronto
- **Os cinco vídeos do JP não estão na pasta.** Não tenho como produzir a animação do personagem; só a imagem parada (`jp.jpg`, recorte do busto da arte enviada) foi incluída. Enquanto os MP4 não entrarem, o avatar aparece parado em todos os estados. Nomes e comando de compressão em `docs/AVATAR_ANIMADO.md`.
- O avatar animado está só no cabeçalho do chat. O cartão de boas-vindas e a bolha flutuante seguem com a imagem estática.
- Gerações feitas dentro do chat não passam pelo registro do servidor; nelas o "pensando" vem do carregamento do próprio chat.
- Não testado em navegador real (autoplay, troca de vídeo, "reduzir movimento" no sistema): só tipos, build e testes.

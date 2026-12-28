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

## Quarta auditoria (28/12, 08:38–08:47): correções da branch `correcao-auditoria4-28dez`

Um commit por item, cada um com teste. Nada publicado ainda.

1. Assistente recebe projetos e perfis da conta no prompt de cada turno (`server/chatContextoDaConta.ts`): até 8 projetos, campos cortados, falha na consulta não derruba o chat.
2. Glossário: exemplo fora da faixa plausível some e "(histórico real)" não é afirmado (`exemploDoGlossario`).
3. Leads: uma leitura só (`leadsDaCampanha`) para Resumo, projeção de ROI e plano semanal; o "60+" fixo saiu.
4. "Previsão de sucesso" só aparece com número válido; CTR ausente é derivado de CPM e CPC (`ctrDerivado`).
5. Recomendação Inteligente: o CTA do perfil vence a sugestão do segmento.
6. Perfil: o banner "Perfil salvo" só aparece com nome da empresa válido e sem erro.
7. Prévias de anúncio: corte na palavra inteira, nota colada separada ("4,9/5 de"), acentos em "condições".

Fora deste lote: Módulos 2 e 3 (dependem de dados de concorrentes), lentidão (medir antes), /messages (módulo planejado), login por senha (decisão do Michel).

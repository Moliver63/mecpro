# Publicação Meta: texto principal cortado e criativo sobrescrito

## Problema
Campanha 829, publicada em 01/12.
- Log `TEXT_TOO_LONG` e `server/adAudit.ts` (primaryText.max = 125): o texto principal acima de 125 caracteres era cortado com "..." e o texto cortado ia para a Meta (`server/_core/router.ts`, `message: auditedMessage`). Regras e ressalvas do anúncio sumiam.
- `server/_core/router.ts` (`creativeFromBank`, gravação após o criativo): o criativo publicado (índice 1) foi gravado no índice 0, apagando o primeiro criativo salvo, e a mídia do índice 0 era usada como reserva.

## Mudança
- O texto principal só é cortado acima de 2200 caracteres. 125 é apenas o ponto do "ver mais" no feed.
- Um único criativo da lista salva fornece texto, mídia e posição de gravação. `creativeIndex` informado define esse criativo (índice inexistente é erro). Sem ele, vale a escolha por posicionamento, localizada pelo objeto inteiro. Se não for encontrada, nada é gravado e não há mídia de reserva de outro criativo.
- Nenhum corte antes da auditoria abaixo de 2200. Stories e reels enviam o texto completo no lugar do roteiro de 3 linhas.

## Arquivos
server/adAudit.ts, server/carouselAudit.ts, server/_core/router.ts, server/__tests__/publishTextAndIndex.test.ts

## Fora do escopo
- Recuperar o criativo apagado na campanha 829 (uma republicação dela usaria o conteúdo errado) e editar o anúncio já criado na Meta.
- Limite de 125 nos campos da tela e nos pedidos ao gerador.
- Creative Dinâmico, contagem UTF-16 × ponto de código e escrita concorrente de `creatives` (comportamento anterior).

## Portas afetadas
Tela, chat e MCP usam a mesma rota de publicação.

## Dados
Sem migração. Coluna campaigns.creatives continua no mesmo formato.

## Como provar
`npx tsx --test server/__tests__/publishTextAndIndex.test.ts`. Em produção, a próxima publicação deve manter o texto inteiro e os demais criativos intactos.

## Revisão Goldfish
| Rodada | Fase | Bloqueantes | Riscos | Resultado |
|---|---|---|---|---|
| 1 | Spec | 3 | 4 | Corrigidos |
| 1 | Diff | 1 | 5 | Corrigido |
| 2 | Diff | 1 (anterior ao diff) | 7 | Michel decidiu em 01/12 publicar e tratar o bloqueio em mudanca separada: `isTruncatedCopy` descarta a copy terminada em linha curta sem pontuacao |

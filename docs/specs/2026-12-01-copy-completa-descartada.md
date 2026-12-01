# Publicação Meta: copy completa descartada como "cortada"

## Problema
`server/_core/router.ts` (`isTruncatedCopy` em `buildAdCopy`): copy com última linha menor que 15 caracteres e sem pontuação final (ex: "Saiba mais") era descartada inteira e o anúncio saía como gancho + título. Regras e ressalvas sumiam.

## Mudança
Só é considerado incompleto o texto com menos de 20 caracteres, ou com menos de 50 que termine em linha curta sem pontuação (intenção do comentário original).

## Arquivos
server/_core/router.ts, server/adAudit.ts, server/__tests__/textoIncompleto.test.ts

## Fora do escopo
Cortes de gancho (150) e outros riscos da revisão anterior.

## Portas afetadas
Tela, chat e MCP usam a mesma rota.

## Dados
Sem migração.

## Como provar
`npx tsx --test server/__tests__/textoIncompleto.test.ts`.

## Revisão Goldfish
| Rodada | Fase | Bloqueantes | Riscos | Resultado |
|---|---|---|---|---|
| 1 | Spec + diff (um revisor) | 0 | 4 | Sem bloqueio; riscos aceitos na publicacao de 01/12 |

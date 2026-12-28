# Critério: auditoria só começa com o commit certo no ar

Criado em 28/12/2026, depois da auditoria do projeto 130 / campanha 837. Ela rodou em produção no commit
`f8b27e5` (deploy de 07/12), e metade dos achados já estava corrigida na branch `correcao-teste-27dez`. O push
para a `main` saiu, mas o Render não iniciou o deploy sozinho, e ninguém conferiu.

## Regra
Antes de qualquer auditoria em produção, conferir que o commit no ar é o último da branch que está sendo auditada:

1. Commit da branch: `git rev-parse origin/main` (ou a branch auditada).
2. Commit no ar: no Render, serviço `mecpro.ai`, aba Deploys, deploy com status "live" e o hash do commit.
3. Os dois hashes precisam ser iguais. Se forem diferentes, a auditoria não começa: dispare o deploy (com o ok do
   Michel), espere ficar "live" e confira de novo.
4. Registrar no relatório da auditoria o hash auditado (primeira linha).

## Por que não confiar no push
O auto-deploy do Render depende do webhook do GitHub. Em 27/12 o push da `main` saiu, o serviço estava com
auto-deploy ligado por commit e, mesmo assim, nenhum deploy iniciou (nem evento de commit ignorado). Push feito
não prova deploy feito.

## Conferência rápida
- Render: lista de deploys do serviço, o mais recente com status `live`, campo do commit.
- Se houver dúvida, o hash também aparece no log de boot do serviço.
- Nunca mostrar URL de banco, host ou usuário em relatório, log ou tela.

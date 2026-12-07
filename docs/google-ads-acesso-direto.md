# Google Ads: conectar a própria conta sem MCC (diagnóstico de 2026-12-07)

Resposta: **depende de configuração**. O código permite; falta confirmar três itens fora do código (abaixo).

## O que o MecProAI exige de MCC, e de quem

| Exigência | De quem | Evidência |
|---|---|---|
| Conta gerente para obter o token de desenvolvedor | MecProAI (plataforma) | Docs Google "Quick start" e "onboarding". O cliente não precisa ter MCC. |
| `login-customer-id` | Só quando o acesso é via gerente | Docs "Access model": pode ser omitido no acesso direto. |
| ID de MCC digitado pelo cliente | Ninguém | `getGoogleAdsAuthUrl`/`exchangeGoogleAdsCode` nunca pediram. O formulário manual pede Developer Token e Customer ID (opção avançada, preservada). |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID` global | Michel (existe no Render) | Antes, toda chamada herdava esse valor: conta direta de cliente recebia o login da MCC do MecPro e dava `USER_PERMISSION_DENIED`. `resolveGoogleAdsRuntimeContext` já refazia sem o header; `testGoogle` não (enviava o próprio id). |
| Fluxo MCC do MecPro (`google_account_links`) | Admin/agência | Preservado sem alteração. |

## Problemas achados no fluxo atual (corrigidos nesta branch)

1. O botão de um clique nunca concluía: o popup enviava `GOOGLE_OAUTH_CODE` e o painel esperava `GOOGLE_ADS_OAUTH_CODE`.
2. `state` do Google sem assinatura, sem uso único e sem projeto; `redirectUri` vinha do navegador.
3. `exchangeGoogleAdsCode` assumia `customerIds[0]` (viola a regra de nunca assumir a primeira conta).
4. Nenhum vínculo conta↔projeto: a conta ficava por usuário.

## Mudanças

- `server/googleAdsAcesso.ts`: descobre contas (acesso direto sem `login-customer-id`; hierarquia dos gerentes com `login-customer-id` = gerente), junta duplicadas numa opção (direta primeiro), troca de rota só em erro de permissão.
- `server/googleOAuth.ts`: state assinado com usuário e projeto, 10 min, uso único; tabela aditiva `google_project_accounts` (um vínculo por projeto).
- Router: `getGoogleAdsAuthUrl`/`exchangeGoogleAdsCode` com state; `googleAdsListAccounts`, `googleAdsSelectAccount`, `googleAdsProjectAccount`; `googleMetrics` aceita `projectId`.
- Só o dono do projeto liga conta (admin não passa).
- Painel: um botão "Conectar Google Ads", escolha do projeto e da conta; opção manual intacta.
- Sem `developer-token` configurado, o cabeçalho é omitido nas chamadas novas.

## Validação por cenário

| Cenário | Validação | Resultado |
|---|---|---|
| Acesso direto, sem MCC | Só em teste (API simulada) | Lista a conta, nenhuma chamada com `login-customer-id`. |
| Só via MCC | Só em teste (API simulada) | Conta aparece com rota do gerente; `login-customer-id` = gerente. |
| Mesma conta nos dois caminhos | Só em teste | Uma opção; direta primeiro; cai no gerente se a direta for negada. |
| Conexão antiga (`api_integrations`) | Em teste + banco | O banco de produção (`mecpro-db`) tem **0** integrações Google, então não há conexão antiga real a quebrar. O caminho legado de `googleMetrics` sem `projectId` não foi alterado. |
| Métricas (gasto, impressões, cliques) | Só em teste (soma de linhas) | Chamada real ao Google não executada. |

Nenhum cenário foi validado com conta real do Google Ads. Bloqueio específico: não há conta externa de teste, e os logs de produção dos últimos 30 dias não têm nenhuma chamada ao Google Ads.

## Pendências fora do código (decidem "é possível" de fato)

1. **Token de desenvolvedor.** As páginas do Google Ads API (`access-levels` e `mcp-server`) dizem que os tokens de desenvolvedor foram descontinuados em 9 de setembro de 2026 e que o nível de acesso passa a ser por projeto do Google Cloud (Explorer, Basic, Standard); sem aprovação, produção falha com `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION`. Verificar no projeto Cloud dono de `GOOGLE_ADS_CLIENT_ID` qual nível ele tem. O código ainda lê `GOOGLE_ADS_DEVELOPER_TOKEN` nos fluxos legados.
2. **Tela de consentimento do OAuth** em produção e verificada para o escopo `adwords` (sensível), senão só usuários de teste autorizam.
3. **Variável `OAUTH_STATE_SECRET`** no Render (a branch depende do PR A da Meta, que usa a mesma).

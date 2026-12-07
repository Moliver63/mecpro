# Conectar por autorização, dentro do painel

Status: v5. PR A em produção. PR B (Meta) implementado na branch `feat/conexao-por-autorizacao-meta`, atrás da flag `CONNECTIONS_META_ENABLED` (desligada por padrão). Ver "PR B: o que foi entregue" no fim.
Histórico: a v3 estava só no working tree, sem commit. Foi localizada, atualizada e commitada nesta branch; não foi reconstruída do zero. Se a versão anterior sumir, esta v4 é a referência, reescrita a partir do briefing e do código atual.
Toca autorização (OAuth), dados entre clientes e tokens: revisão obrigatória (`docs/GOLDFISH_REVIEW.md`).
Substitui a v1 (convite por link) e a v2. O usuário conecta na própria sessão, sem convite.

## Pedido

Nova opção "Conectar por autorização" na área de integrações, ao lado dos métodos atuais, que continuam. Fluxo:

1. Usuário logado abre um projeto e escolhe uma plataforma.
2. Clica em "Conectar por autorização" e vai para a tela oficial da plataforma.
3. Confirma a conta, concede acesso e volta ao MecProAI.
4. Se houver mais de um ativo (conta de anúncios, página, propriedade), escolhe um.
5. O painel confirma a conexão no projeto de origem.

Sem convite, sem colar token, sem senha no MecProAI. O usuário escolhe, por plataforma, qual método usar.

## Estado atual (conferido no código)

| Plataforma | Hoje | Onde |
|---|---|---|
| Meta Ads/Páginas | OAuth direto, formulário manual, Business Manager | `getMetaAuthUrl`, `exchangeMetaCode`, `listMetaBusinesses`, `selectMetaAdAccount` (`server/_core/router.ts`) |
| TikTok Ads | OAuth com `state` assinado (HMAC, 30 min, sem uso único) | `server/tiktokMarketingAuth.ts` |
| TikTok orgânico | Login Kit, só perfil; app em sandbox, produção rejeitada 5 vezes | `server/tiktokOAuth.ts` |
| Google Ads | Refresh token por usuário (`adwords`); vínculo por MCC; sem botão de autorizar do usuário final | `googleAdsMcc.ts`, `getGoogleAdsClient` |
| GA4 / YouTube | GA4 só do site institucional; YouTube só via Google Ads (vídeo) | `siteAnalyticsRouter.ts` |
| Instagram | Sem conexão própria; exige escopos novos e App Review | `docs/instagram-facebook-publicacao.md` |
| LinkedIn | Nada no código | n/a |

Fatos que moldam o desenho (cada um conferido):

- `api_integrations` tem uma linha por (usuário, provedor), sem índice único (`getApiIntegration` em `db.ts:895` não recebe projeto; `upsertApiIntegration` é check-then-insert, `db.ts:902`). Há **cerca de 103 chamadas** a `getApiIntegration` fora de testes (`router.ts`, `mcpServer.ts`, `index.ts`, `chat.ts`, `chatAdsTools.ts`, `campaignPublish.ts:70`, `autonomousAgent.ts`, `ai.ts`, `financialEngine.ts`) e SQL cru em `api_integrations` (`server/_core/index.ts:630`, `server/_core/index.ts:1137`, `router.ts:6658`, `router.ts:6745`).
- Página e Pixel do projeto ficam em `client_profiles` (`facebookPageId` `schema.ts:105`, `tiktokPixelId` `schema.ts:63`, `projectId` único), não em `projects`.
- Tokens em texto puro. Não existe AES nem chave de criptografia no código.
- Não existe `sessionId` no contexto de login (`_core/context.ts`, `sdk.ts`, `cookies.ts`). O retorno do OAuth da Meta é uma página do cliente (`MetaOAuthCallback.tsx`) que repassa o `code` por `postMessage` e troca por tRPC.
- `exchangeMetaCode` grava validade fixa de 60 dias (`router.ts:7760`), contra a regra 12 do `SYSTEM_MEMORY.md`. Só outros procedimentos usam `/debug_token`.
- `state` da Meta: JSON em base64 sem assinatura, não validado em `exchangeMetaCode`. `redirectUri` vem do navegador.
- Log com 20 caracteres de token em `router.ts:4900`.
- Regras do repositório: sem `drizzle-kit push` em produção; reconexão nunca sobrescreve a conta escolhida nem assume `adAccounts[0]`; token nunca completo em log; nada de publicar sem confirmação explícita.

## Duas opções no painel (briefing de 2026-12-07)

- **Conectar por autorização**: usuário escolhe a plataforma, autoriza o app oficial do MecProAI, volta ao projeto de origem, escolhe o ativo se houver mais de um e o painel mostra a conta ligada. Sem convite, sem app criado pelo cliente, sem token ou credencial manual.
- **Conectar com app próprio**: mantém a opção avançada, as configurações, as permissões granulares e as conexões existentes. Uma conexão pelo app oficial só substitui um vínculo anterior por escolha explícita do usuário.
- Mesma conta de anúncios pode ser ligada a mais de um projeto, desde que cada vínculo seja autorizado. Remover um vínculo preserva os outros projetos que usam a mesma concessão.
- Cada capacidade (anúncios, dados orgânicos, relatórios, publicação) é habilitada só depois de validar permissões e aprovações exigidas. Status do app para contas de terceiros (principalmente TikTok e Google) é confirmado antes de liberar a clientes.
- Sem solução alternativa que contorne as permissões oficiais das APIs.

## Entrega em dois PRs

### PR A (separado, segurança, sai primeiro): OAuth da Meta

- `state` assinado (HMAC, `OAUTH_STATE_SECRET` próprio, **falha fechada** se ausente: sem fallback para `JWT_SECRET`), com usuário, provedor, prazo de 10 min; comparação com `timingSafeEqual`; validado em `exchangeMetaCode`. O mesmo segredo não vale entre provedores: o prefixo de provedor entra na assinatura.
- Uso único: o `state` consumido é registrado (tabela `oauth_state_used(hash, usedAt)` aditiva, limpeza por expiração).
- `redirectUri` fixo em configuração do servidor; o navegador não envia mais. O mesmo valor vai no início e na troca do código.
- Validade do token via `/debug_token` (nunca 60 dias fixos).
- Log de token limitado a 10 caracteres (inclui `router.ts:4900`).
- Conexões existentes e métodos atuais continuam iguais. Sem mudança em `api_integrations`.

### PR B: base comum + Meta primeiro

#### Retorno e ligação à sessão

Não existe `sessionId`. Em vez de inventar, a tentativa se liga ao navegador que a iniciou:

1. Ao iniciar, o servidor cria a tentativa, grava `bindingHash` e envia um cookie `mp_conn` (HttpOnly, Secure, SameSite=Lax, 10 min, nonce aleatório).
2. O retorno é uma **rota do servidor** (`GET /api/connections/callback/:provider`), não uma página com `postMessage`. Ela exige o cookie, confere `state`, usuário logado igual ao da tentativa, projeto e provedor, e responde com redirect para o painel (sem `code` nem `state` na URL final; `Referrer-Policy: no-referrer`).
3. Cookie ausente, usuário diferente ou tentativa já consumida: recusa, sem consumir a tentativa.

Isso fecha o login CSRF (atacante manda ao usuário o link de retorno com o `code` dele).

#### Escolha tardia do ativo (`awaiting_asset`)

Quando a escolha acontece depois do retorno OAuth:
- O `state` é validado e consumido **uma vez** no retorno. A escolha usa um registro pendente separado, ligado a usuário, navegador (cookie), projeto e provedor.
- O token fica cifrado no servidor, no máximo 10 minutos; expirou, o registro é apagado e o usuário reautoriza.
- A confirmação é idempotente: repetir não duplica a conexão (único `(projectId, provider, capability)` + `UPDATE ... WHERE status='awaiting_asset'`).
- Duas autorizações abertas em abas diferentes: cookie por tentativa (nome com o id da tentativa) e uma tentativa não consome a outra. O início deve ocorrer na mesma origem do `redirect_uri` (com ou sem www) para o cookie valer.
- Dono do projeto conferido no início, no retorno e na confirmação, com verificação própria que **não** deixa admin passar (vale também para a rota de callback do servidor). Papel de admin sozinho não autoriza ligar conta a projeto alheio.
- Consolidar `oauth_state_used` (PR A) e `connection_attempts` num único mecanismo de uso único.

#### Modelo de dados (aditivo, compatível com registros antigos)

Migração à mão (`CREATE TABLE IF NOT EXISTS` em `migration_*.sql` e no boot, como `AFFILIATES_MIGRATION`), com FKs e índices no próprio SQL, e declaração em `schema.ts`. Antes de mergear: comparar com o banco real (regra 18) e **nunca** rodar `db:push`. O código só lê as tabelas novas depois do boot criá-las, com tratamento de "tabela inexistente" (como `getMccConfig`).

- `connection_attempts(id, userId, projectId, provider, capability, stateHash UNIQUE, bindingHash, status, expiresAt, usedAt, createdAt)`. Validade 10 min, uso único em transação (`UPDATE ... WHERE usedAt IS NULL AND status='pending'`). Limpeza de expiradas no boot e a cada hora. Limite de início de tentativa por usuário (ex.: 10 por hora).
- `project_connections(id, projectId REFERENCES projects ON DELETE CASCADE, userId, provider, capability, externalAssetId, externalAssetName, grantedScopes, tokenEnc, keyId, tokenExpiresAt, status, createdAt, updatedAt)`. Único `(projectId, provider, capability)`.
- Estados de `status`: `active`, `needs_reauth`, `revoked`. "Válida" = `active` e (sem validade ou validade futura).

Unicidade do ativo: **não** haverá trava global por ativo na Meta (agência e cliente podem usar a mesma conta de anúncios legitimamente). Cada projeto tem o próprio token cifrado, então não há mistura. Para o Google, o `customerId UNIQUE` de `google_account_links` continua valendo como hoje. (Decisão 3 abaixo.)

Criptografia: AES-256-GCM, `keyId` por registro (rotação), `aad = projectId|provider|capability|externalAssetId` (um ciphertext copiado para outra linha não decifra). Chave `CONNECTION_ENC_KEY` só no servidor. Chave ausente ou inválida: a opção nova some do painel para novas conexões; `needs_reauth` é calculado na leitura (não persiste quando só falta a chave); persiste apenas em erro 190 da Meta ou revogação real. Nunca caem em silêncio no token de `api_integrations`. Perda da chave exige reconectar. Ao apagar o projeto, o token do vínculo é revogado no provedor quando houver endpoint de revogação.

#### Resolvedor único e consumidores (o ponto mais arriscado)

Um único resolvedor `resolverConexao({ userId, projectId, provider, capability })`:

1. Verifica dono do projeto (`ownership.ts`). Admin **não** conecta em projeto alheio.
2. Se existe linha em `project_connections` para o projeto/provedor/capacidade: usa só ela. Se não está `active`, devolve erro `needs_reauth`. **Sem fallback** para `api_integrations`.
3. Só se não existe nenhuma linha do projeto para o provedor, cai em `api_integrations` do usuário (comportamento de hoje).

Regra de segurança da migração: um provedor/capacidade só ganha o botão "Conectar por autorização" depois que **todos** os consumidores dele passam pelo resolvedor. Para a Meta Ads isso inclui: publicação (`campaignPublish.ts`), métricas e cron (`index.ts`), MCP (`mcpServer.ts`), chat/ferramentas (`chat.ts`, `chatAdsTools.ts`), `autonomousAgent.ts`, `metaAdAccountChoice.ts` e os SQL crus listados acima. Um teste de fonte falha se algum arquivo chamar `getApiIntegration(..., "meta")` ou ler `api_integrations` para Meta fora do resolvedor. Quando a chamada não tem projeto (cron global), o consumidor passa o projeto da campanha, não o do usuário.

Escolha de Página e Pixel: ao trocar a conta de anúncios do projeto pela nova conexão, `client_profiles.facebookPageId`/`tiktokPixelId` são conferidos contra o novo ativo; se não pertencem a ele, são limpos e o painel pede nova escolha.

#### Base comum (`server/connections/`)

Núcleo cuida de: iniciar, retorno, listar ativos, confirmar escolha, status, erros padronizados, revogação. Cada provedor implementa só: escopos, troca de código, listagem de ativos, elegibilidade, renovação, revogação.

- `redirect_uri` de tabela no servidor (por provedor e ambiente), idêntico no início e na troca.
- PKCE por provedor: Meta Login web (app confidencial) **não** usa PKCE; TikTok Ads e Google (OAuth web) aceitam; onde não se aplica, o `state` assinado, o cookie de ligação e a troca no servidor são a proteção. Verifier, quando houver, fica cifrado só durante a tentativa.
- Confirmação do ativo: a lista de ativos autorizados fica **no servidor** (ligada à tentativa); o navegador só devolve um índice/id e o servidor confere contra essa lista.
- Cancelamento, permissão negada ou escopo insuficiente: tentativa marcada, mensagem acionável, nada salvo.
- Logs: só 10 caracteres do token, ids e escopos concedidos.
- Reconexão nunca troca o ativo já escolhido se ele continua na lista; ativo ausente exige escolha explícita (nunca `[0]`).
- O `state` do TikTok em voo continua como está até a etapa do TikTok; a migração dele para o núcleo é uma etapa própria.

#### Painel

Em Integrações, dentro do projeto: cada plataforma mostra os métodos disponíveis (existente e "Conectar por autorização"). Depois do retorno: escolha do ativo quando houver mais de um; confirmação com nome do ativo, escopos e validade. Desconectar remove só a conexão daquele projeto, nunca toca `api_integrations` nem outro projeto.

### Capacidades por provedor (cada uma é uma conexão própria)

| Provedor | Capacidade | Escopo mínimo | Depende de | Status inicial |
|---|---|---|---|---|
| Meta | Anúncios (conta de anúncios) | `ads_management`, `ads_read`, `business_management` | App Meta em modo live (já usado); todos os consumidores no resolvedor | Primeira a implementar |
| Meta | Páginas Facebook | `pages_show_list`, `pages_read_engagement` | idem | Junto com anúncios |
| Meta | Instagram profissional | `instagram_basic` (+ `instagram_manage_insights`) | App Review; conta profissional ligada a Página | Pendente de aprovação |
| TikTok | Ads | escopos do app Marketing API | `TIKTOK_MARKETING_APP_ID/SECRET` (já existe) | Migrar para o núcleo depois da Meta |
| TikTok | Orgânico (perfil) | `user.info.basic`, `user.info.profile` | App em sandbox, produção rejeitada | Oculto até aprovar |
| Google | Ads | `adwords` | Tela de consentimento em produção; nível do developer token não verificado; seletor de conta filha | Pendente |
| Google | GA4 | `analytics.readonly` | Verificação de escopo sensível | Pendente |
| Google | YouTube | `youtube.readonly` | Verificação do Google | Pendente |
| LinkedIn | Perfil (Sign In) | `openid profile email` | App LinkedIn | Pendente, nada existe |
| LinkedIn | Páginas / Ads | `rw_organization_admin` / `r_ads`, `rw_ads` | Aprovação de produto LinkedIn | Pendente de aprovação |

Regra de exibição: o painel só mostra o botão para provedor/capacidade com credenciais configuradas, consumidores migrados e flag de "validado" no servidor. O resto vai para o relatório de pendências.

## Processo e entrega

- Trabalho em branches; deploy, merge e publicação só com autorização expressa do Michel.
- Validar pelo painel o fluxo atual (app próprio) e o novo (app oficial): contas já conectadas continuam funcionando, o ativo escolhido cai no projeto certo, confirmação repetida não duplica; testar cancelamento, expiração e isolamento entre projetos.
- Registrar testes e pendências por plataforma (pronta para produção / validada em teste / aguardando aprovação ou credencial).
- Testes com Postgres real e e2e são necessários para uso único, concorrência e migração; testes de fonte sozinhos não bastam.
- Goldfish: 2 rodadas feitas. Bloqueantes restantes foram resolvidos pelo briefing do Michel; PR A passa por revisão própria antes do merge.

## Fora de escopo

- Publicar ou ativar campanha.
- Remover ou alterar os métodos atuais, ou migrar conexões antigas.
- Corrigir a sobrescrita de conta nos fluxos antigos (`exchangeMetaCode` cai em `adAccounts[0]`, `exchangeTikTokAdsCode` na primeira conta) e a falta de índice único em `api_integrations`: ficam registrados como dívida, fora deste trabalho.
- Ler ou exibir tokens.

## Testes (obrigatórios)

PR A:
- `state` adulterado, expirado, reutilizado, de outro usuário, de outro projeto ou de outro provedor é recusado.
- `OAUTH_STATE_SECRET` ausente: falha fechada, sem fallback.
- `redirectUri` enviado pelo navegador é ignorado; o do servidor vale.
- Validade do token vem de `/debug_token`; `expires_at=0` vira `null`.
- Nenhum log com mais de 10 caracteres de token.
- Conexão antiga continua funcionando; método manual e Business Manager continuam funcionando.

PR B:
- Resolvedor: projeto com `project_connections` ativa usa X e não o Y de `api_integrations`, na publicação, nas métricas, no cron e no MCP.
- Projeto com conexão `revoked`/`needs_reauth` não cai no token legado.
- Teste de fonte: nenhum consumidor de Meta fora do resolvedor.
- Retorno sem cookie `mp_conn`, com outro usuário ou outro cookie: recusado e a tentativa não é consumida.
- Cancelamento; permissão insuficiente; retorno repetido; duas chamadas simultâneas (uma única conexão).
- Escolha de ativo fora da lista autorizada na confirmação é recusada.
- Projeto apagado entre início e retorno: tentativa falha sem gravar.
- Isolamento: dois usuários/projetos não enxergam nem sobrescrevem conexões um do outro; desconectar o projeto A não afeta o B nem `api_integrations`.
- Admin não conecta em projeto alheio.
- Token cifrado no banco; ciphertext copiado para outra linha não decifra; chave ausente leva a `needs_reauth` sem fallback.
- Migração: roda duas vezes sem erro; tabela inexistente não derruba o boot; sem `db:push`.
- Plataforma sem credencial ou sem consumidores migrados: sem botão.

Validação com conta externa (não dá para provar só com testes automáticos): fluxo completo de cada plataforma com uma conta que não seja a do Michel. Cada entrega diz qual parte foi testada e qual falta.

## Riscos que continuam abertos

- 103 chamadas a migrar na Meta Ads: é a maior parte do esforço e o maior risco de divergência entre conta publicada e conta de métricas. Mitigação: o botão só aparece quando todos estiverem no resolvedor.
- Perda ou rotação da chave de criptografia.
- Token da Meta é do usuário e passa a existir uma vez por projeto (mais cópias do segredo, todas cifradas).

## Decisões para o Michel

1. O PR A (state, redirect, validade, log) pode sair antes e separado?
2. Aprovar `CONNECTION_ENC_KEY` e `OAUTH_STATE_SECRET` no Render (você cola direto lá; eu nunca vejo os valores)?
3. Sem trava global de ativo na Meta (agência e cliente podem usar a mesma conta). De acordo?
4. Os apps OAuth do TikTok e do Google já estão aprovados para clientes de terceiros, ou só para a sua conta?
5. A Meta Ads só ganha o botão quando os 103 consumidores passarem pelo resolvedor. Aceita esse custo e ordem?


## PR B: o que foi entregue (2026-12-07, branch `feat/conexao-por-autorizacao-meta`)

Decisões tomadas com o "sim" do Michel para começar: 3 (sem trava global de ativo) e 5 (botão só depois de todos os consumidores no resolvedor) seguem a spec. A 2 depende do Michel criar as variáveis no Render.

Código:
- `server/connections/`: `cifra.ts` (AES-256-GCM, keyId, AAD), `sql.ts` (tabelas aditivas), `nucleo.ts` (fluxo comum), `provedorMeta.ts`, `storePg.ts`, `resolver.ts` (único leitor da conexão Meta), `rotas.ts` (início e retorno no servidor).
- `server/_core/connectionsRouter.ts`: `connections.disponiveis/status/pendentes/confirmar/desconectar`.
- Migração no boot (`migrations.ts`) e cópia em `migration_connections.sql`. Limpeza de tentativas a cada hora (`index.ts`).
- Painel: `client/src/components/IntegracoesDoProjeto.tsx`, montado em `ProjectDetail`. Só aparece com a flag ligada ou com conexão existente.

Consumidores (61 leituras + SQL cru) passam todos pelo resolvedor. Teste de fonte: `server/__tests__/conexaoResolverFonte.test.ts`.
- Com contexto de projeto: publicação, upload de imagem e vídeo (tRPC e rotas multipart, agora com `campaignId`), Páginas na publicação, Instagram da Página, pixel e públicos, agente autônomo, análise de concorrente, benchmark da geração, escolha de conta do chat (`metaAdAccountChoice`: com conexão de projeto, a lista é só a conta do projeto).
- Por objeto da Meta (`metaObjectId`): pausar, renomear, excluir, detalhes, orçamento, posicionamento, troca de capa, ação em lote, distribuição de verba, conferência de orçamento. O projeto vem do banco (`metaCampaignId/metaAdSetId/metaAdId`); se o objeto não está lá, pergunta à Meta a conta dele só com as conexões do próprio usuário.
- Laços: sync de métricas (tela, admin e cron), alerta de campanha pausada e motor financeiro (gasto agrupado por conta; pausa por saldo usa o token da campanha).
- Telas de conta (saldo, recarga, relatório geral, configurações, formulários de lead, comentários, `list_meta_pages` do MCP) continuam na conexão do usuário (`projectId` ausente). Limite conhecido: um usuário que só tem conexão por projeto não vê essas telas preenchidas.
- Exceções marcadas `conexoes:legado-permitido`: diagnóstico de admin, renovação dos tokens antigos, contagem sem token.

Desvios da spec, com motivo:
- Desconectar ou apagar o projeto NÃO revoga na Meta: o app oficial é o mesmo da conexão antiga, e a revogação da Meta é por usuário+app, não por projeto. Revogar derrubaria a conexão antiga e os outros projetos.
- Uma capacidade só (`ads`) com os mesmos escopos da conexão atual, incluindo Páginas: o token do projeto precisa servir a todos os recursos de Meta do projeto.
- Sem renovação automática do token do projeto: ao vencer vira `needs_reauth` e o painel pede reautorização.

Testes: `server/__tests__/conexaoPorAutorizacao.test.ts` (25) e `conexaoResolverFonte.test.ts` (3). Conferido que falham com cada proteção desfeita (cookie, primeira conta, dono, recaída no legado, troca sem confirmação). Suíte do servidor igual ao `main` (única falha antiga: ffmpeg do ambiente). Typecheck igual ao `main`.

Não validado: fluxo com conta Meta real e Postgres real (uso único e concorrência foram provados só com banco em memória).

Para ligar (Michel):
1. Render: `CONNECTION_ENC_KEY` (32 bytes aleatórios em base64, ou 64 caracteres hex). Opcional `CONNECTION_ENC_KEY_ID` (padrão `k1`).
2. App Meta `mecproapp`: cadastrar `https://www.mecproai.com/api/connections/callback/meta` em "URIs de redirecionamento do OAuth válidos".
3. Testar com uma conta que não seja a do Michel e só então `CONNECTIONS_META_ENABLED=1`.

### Revisão Goldfish do diff (PR B)

| Rodada | Fase | Bloqueantes | Riscos | Resultado |
|---|---|---|---|---|
| 1 | diff | 1 | 7 | Corrigidos: o bloqueante e os riscos 3 a 8 e 10 (parcial). Ficaram em aberto os riscos 2 e 9, descritos abaixo. |
| 2 | diff | 1 | 3 | Bloqueante novo, criado pela correção da corrida (a aba perdedora recebia "conectada"), corrigido com teste que falha sem a correção. Também corrigidos: conflito no retorno automático, criador manual bloqueado em projeto com conexão, paginação das Páginas, falha por conta em allPlatformCampaigns, testes de fonte para as travas do início/retorno/MCP. Não houve rodada 3 (limite de 2): estas correções finais não passaram por revisor sem histórico. |

Corrigido na rodada 1:
- BLOQUEANTE: a tela de publicação lia o token antigo no navegador para Páginas, WhatsApp da Página e preview. Agora isso é feito no servidor (`connections.paginasMetaDaCampanha`, `whatsappDaPagina`, `previewDoAnuncio`) com o token da campanha. O MCP `list_meta_pages` aceita `campaignId`. O teste de fonte também varre `client/src`.
- Resolvedor com falha fechada: erro de banco com projeto, campanha ou objeto no pedido devolve "não conectada" e não cai no token antigo.
- A Página do projeto é conferida nos dois caminhos de conclusão (retorno automático e escolha manual).
- Corrida entre abas: gravação condicionada à conta que a confirmação viu (ou `substituir`). Clique duplo na mesma conta responde como já feito.
- Início da conexão: recusa `Sec-Fetch-Site: cross-site` e leva para o host do `redirect_uri` antes de gravar o cookie.
- `allPlatformCampaigns` agrupa por conexão.
- Cifra exige tag de 16 bytes.

Em aberto (decisão do Michel):
- Risco 2: campanha publicada pela conexão antiga na conta A, e o projeto ligado depois à conta B. Métricas, alerta de pausa e o motor financeiro passam a usar o token de B para objetos de A. A correção é gravar na campanha a conta usada ao publicar e resolver por (projeto, conta). Até lá, ao ligar uma conta diferente da que o projeto já usava, as campanhas antigas daquele projeto ficam sem métrica e sem pausa por saldo.
- Risco 9: tabelas novas não declaradas em `server/schema.ts` e sem teste com Postgres real da migração rodando duas vezes.
- Opcionais: persistir erro 190 como `needs_reauth`; limitar as consultas à Meta em `projetoDoObjetoMeta` na ação em lote; `pageId` informado manualmente não é conferido contra a lista do token (a Meta recusa na publicação).
- `calcDistribution`, `fetchActiveCampaigns`, saldo e relatório geral continuam mostrando só a conta da conexão do usuário.

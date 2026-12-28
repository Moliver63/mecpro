# Changelog 27/12/2026 — Correções do teste de 27/12

Branch: `correcao-teste-27dez` (base main `f8b27e5`). Sem deploy, sem push para main.
Fact Guard, quality gate, checagem de placeholder e confirmação de publicação não foram relaxados.

| # | Commit | O que mudou | Teste |
|---|--------|-------------|-------|
| 1 | 85aa841 | Roteiro (e pain, solution, shortDescription, bodyText) `null` conta como ausente; headline, description, copy, hook e cta nulos continuam barrando | creativeRewriteGuard.test.ts (falha com a correção revertida) |
| 2 | 73e4a0a | Perfil criado pelo chat usa o nome do projeto como `companyName`; sem nome, pergunta | chatProfileName.test.ts |
| 3 | 861748e | Configurações mostram estado real da IA (ativo/instável/fora) e config real de Stripe/Resend; sem selo fixo; nunca expõe chave nem nome de variável | aiProviderStatus.test.ts |
| 4 | 6161464 | Erro definitivo de geração mostra mensagem fixa em português e não faz polling; polling lê o estado real no servidor | generationStatus.test.ts |
| 5 | ff0ebff | Sem IA, o chat extrai orçamento, dias, cidade, plataforma e objetivo do texto livre e diz o que registrou e o que não registrou | chatFreeText.test.ts |
| 6 | 3ec7f0c | Aviso sem cidade antes de descobrir concorrentes, marca quem está fora da região, Módulo 3 mostra "Dados insuficientes" | competitorRegion.test.ts |
| 7 e 8 | 12e29c3 | Estimativas por CPM/CTR do segmento (cliques ≤ alcance, "sem dados do segmento" em vez de 0,00), confirmação ao mudar orçamento, rótulos em português, exemplos sem colchetes | budgetEstimates.test.ts, rawTextsOnScreen.test.ts |
| 9 | 5b4586a | `?conexao=` antigo (tentativa inexistente, vencida, usada ou de outro navegador) limpa a URL sem toast de erro e mostra a conexão real do projeto; Configurações explica que o selo é da conta | conexaoTentativaObsoleta.test.ts (falha sem a correção) |
| 10 | 709cced | Login por senha: uma mensagem única para e-mail inexistente, conta sem senha e senha errada; mesmo gasto de bcrypt | loginMensagem.test.ts |
| - | 7518a9d | Proposta de WhatsApp Business em `docs/specs/2026-12-27-whatsapp-mensagens-proposta.md` (sem código) | - |

## Decisões do Michel (27/12, 14:17)
- Item 3: como está. Cliente vê estado e mensagem simples; detalhe por provedor só para admin.
- Item 6: avisar com botão "Seguir mesmo assim", sem bloquear o Módulo 4.
- Item 10: manter a mensagem genérica.
- `bodyText`: nulo ou ausente passa, vazio barra. `docs/creative-rewrite-safety.md` atualizado para bater.
- Estado da geração fica na memória do processo por agora.
- CTA duplicados e WhatsApp: ficam para depois.

## Revisão Goldfish (subagente de contexto limpo, rodada 1, itens 3, 4 e 9)
- BLOQUEANTE item 4: o cliente reclassificava a mensagem já traduzida pelo servidor e sempre mostrava "Não foi possível gerar agora", perdendo limite do plano, briefing e geração duplicada. Corrigido com `mensagemDeGeracaoParaOUsuario` (shared) e testes que chamam a função de produção.
- RISCO item 4: "Load failed", 502/504 em HTML e conexão resetada viravam erro definitivo sem polling. Corrigido em `ehErroDeDemora`.
- RISCO item 9: nenhum teste chamava o `catch` do router. A lógica foi para `ativosPendentesOuObsoleta` (nucleo.ts) e os testes passaram a chamá-la, inclusive "tentativa de outro usuário = id inexistente, mesmo corpo".
- Itens 3 e 9: sem bloqueantes.
- Rodada 2 (só a correção): sem bloqueantes; 2 riscos corrigidos (erro cru de gateway não promete "vamos continuar verificando"; JSON de validação zod não vai para a tela). Restam como RISCO baixo: regex de demora aceita HTML de proxy ou login (polling inútil, sem nova cobrança) e dois testes que só leem o fonte.

## PENDÊNCIAS
- Estado da IA (item 3) vem só da cadeia do chat. A geração de campanha em `ai.ts` tem provedores próprios que ainda não alimentam o registro; sem tráfego, o card pode mostrar "Ativo" só por haver chave. Ligar `ai.ts` ao mesmo registro.
- Item 4: o filtro `after` do polling usa o relógio do navegador. Com relógio adiantado, o erro pode não aparecer. Usar o horário do servidor.
- Item 3: remover `chaveDeepSeek` sem uso em `server/chat.ts`; avaliar limitar o "configurado/não configurado" de Stripe e Resend a admin.
- Mover o estado de geração (`server/generationStatus.ts`) da memória do processo para o banco. Hoje, reinício do servidor ou várias instâncias voltam à checagem antiga da última campanha.
- Migrar os mapas de rótulo de CTA duplicados (AdPreviewPanel, LiveAdPreviewModal, FacebookCampaignCreator, GoogleCampaignCreator) para `shared/ctaLabels.ts`.
- WhatsApp: proposta em `docs/specs/2026-12-27-whatsapp-mensagens-proposta.md`, sem decisão.
- Trocar a senha do banco (strings de conexão no histórico do `chave.txt`), limite de tentativas no login, e-mail revelado no cadastro, dependências com vulnerabilidade (ver Segurança).

## Segurança (sem valores)
- `chave.txt` removido da raiz e ignorado no `.gitignore` em 27/12. Histórico (commit 6e805b0, 26/03/2026) ainda contém `chave.txt` com 3 strings de conexão de Postgres com usuário e senha. O repositório é público. O arquivo hoje tem 1 byte, mas o histórico continua acessível. Recomendado: trocar a senha do banco e, se quiser, reescrever o histórico.
- O clone é raso: a varredura do histórico cobre só parte dele. Rodar uma ferramenta de varredura (gitleaks ou trufflehog) no repositório completo.
- Arquivos atuais: sem chave real. Os achados são exemplos com `<senha>`, um falso `AIza...E2E-fake-key` de teste e falsos positivos em SVG.
- Login: não encontrei limite de tentativas específico para `auth.login` no servidor (só o limitador de erros do cliente e o da geração). Recomendado adicionar limite por IP e por e-mail. Não implementado por não estar no escopo.
- `registerUser` responde "Email já cadastrado", o que confirma que o e-mail existe. Mesmo problema do item 10, no cadastro. Não alterado.
- Dependências: `npm audit --omit=dev` aponta 47 vulnerabilidades (25 moderadas, 19 altas, 3 críticas). Nenhuma atualização feita nesta branch.
- Permissões: itens 3, 4 e 9 mantêm checagem de dono do projeto sem passe de admin; item 3 só entrega detalhe por provedor a admin.

## Segunda rodada (prompt de 27/12, 18:41)
- P1-5 (3a5583a): `shared/campaignMetrics.ts` é a fonte única das métricas. O Resumo Executivo lia `cpl_estimado`/`ctr`/`leads_per_month`, a seção "Métricas estimadas" lia `estimatedCPL`/`estimatedCTR`/`leadsPerMonth`, e o gerador grava só o segundo grupo; por isso os cartões ficavam em "—". Teste: `campaignMetrics.test.ts` (valores da campanha 836: CPL R$ 120,00, CTR 1,20%, 12 leads).
- P0-1: causa confirmada em consulta somente leitura ao banco: as contas admin foram criadas pelo Google e têm `passwordHash` vazio (`findOrCreateUserByProvider` grava `""`). O login recusa corretamente; não há senha para comparar. `changePassword` exigia a senha atual, impossível nesse caso. Correção: `auth.hasPassword` e `auth.setInitialPassword` (só conta sem senha, UPDATE condicionado), "Definir senha" em Configurações e aviso na tela de login. Acréscimo: só com login de até 10 minutos (claim `iat` do JWT, agora gravado nas 3 emissões de sessão; sessões antigas pedem novo login pelo Google), e-mail ao dono com data e hora (melhor esforço, falha vai para o log), mesma regra de força do cadastro (`SENHA_MIN`). Teste: `passwordSetup.test.ts`.
- Projeto 128: coberto por testes com os dados de exemplo da campanha 836; o fluxo real fica para depois do deploy, com você.
- P1-4: o "R$ 1,9 milho" entra quando chegar nele.
- P0-2: `shared/metaConnectionState.ts` é a fonte única do estado da Meta. Configurações (tabela `integrations`) e o projeto (`connections`) davam respostas diferentes: o painel via só a existência do token, Configurações só `isActive`, e ninguém olhava a validade. Agora `contaMetaAtiva` exige token, `isActive` e validade; `connections.status` devolve `estadoMeta` (projeto conectado, precisa reautorizar, usa a conta, não conectada) com a mensagem e o passo exato; `connections.resumoDaConta` alimenta o selo de Configurações, que deixa de dizer só "Conectado" quando algum projeto precisa reautorizar. Conexão vencida do projeto não cai para a conta (sem fallback, como na spec). Teste: `metaConnectionState.test.ts`.
- Segurança: `chave.txt` removido, e2e sem senha embutida, guarda `segredosNoRepo.test.ts`. A única credencial real no histórico era uma string de conexão do Postgres de produção em `chave.txt`. Limpeza de histórico testada em cópia; falta seu ok para o force push e a troca da senha do banco.
- P0-3: `shared/profileValidation.ts`. `upsertClientProfile` (único ponto que insere em `client_profiles`: tela, chat, MCP, enriquecimento) recusa perfil novo sem nome da empresa e nunca apaga um nome existente; erro de not-null do banco vira "Falta preencher o nome da empresa no Perfil (Módulo 1)". A geração revalida o nome antes de iniciar. A tela do Perfil mostra o erro no campo, e o Módulo 1 só conta como concluído com nome válido. Teste: `profileValidation.test.ts`.
- P0-4: card de vídeo sem roteiro é reparado sozinho (só o campo `script`, até 2 tentativas por card, demais cards intocados); se não resolver, o erro diz o card e o motivo. Roteiro nulo em anúncio de imagem continua passando. Código: `roteiroFaltando`/`repararRoteiros` em `creativeRewriteGuard.ts`, chamado em `ai.ts` antes da lista final de problemas. Testes em `creativeRewriteGuard.test.ts`.

## Dono do projeto no `campaigns.generate` e varredura das rotas com id

- `campaigns.generate` confere `assertProjectOwner` como primeira instrução, antes de plano (`checkPlanLimit`), perfil e IA. Antes dependia só do middleware do `protectedProcedure`.
- `lojaDeDono(ctx, db)` (server/ownership.ts): o middleware e a rota leem a loja de dono do contexto; em produção é sempre o `db` (o contexto é montado só em `createContext`, nunca pela requisição). O teste injeta uma loja em memória e chama o `appRouter` real.
- Varredura (tRPC, MCP, Express): `projectId`, `campaignId` e `competitorId` numéricos de nível raiz são conferidos pelo middleware em todo `protectedProcedure`. Rotas com `id` solto conferem por SQL com `userId` ou por helper. Rotas `adminProcedure` têm acesso global por desenho. `campaignId: z.string()` é id de plataforma (Meta, Google, TikTok), que roda com o token do próprio usuário. Nenhuma rota usa `z.coerce` nesses campos e nenhuma `publicProcedure` recebe esses ids (teste guarda isso). Nenhuma brecha entre clientes encontrada.
- Testes: `server/__tests__/geracaoDono.test.ts` (usuário A com projeto de B recebe NOT_FOUND, mesma resposta que projeto inexistente, dono e admin passam, sem login é UNAUTHORIZED, ordem das checagens no corpo da rota). Mutação feita: sem a checagem na rota, o teste de ordem falha; sem o middleware, as rotas que dependem só dele falham.

## Gerador marca a midia do card (P0-4, complemento)

- Conferido: o prompt principal pede `format` ("Video 15s", "Reels 9:16", "Stories 9:16"...) e os cards de reserva gravam `format`, mas nada garantia o campo quando a IA o omitia, e "stories" estava na lista de video (um Stories de imagem seria barrado por falta de roteiro).
- `gravarMidiaDosCards` grava `mediaType` em todo card na entrada de `enrichCreativesWithScoresAndImages`; `midiaDoCard` decide (card vence; senao o formato pedido; "mixed" e Stories sozinho nao decidem). O chamador principal passa `mediaFormat`.
- Testes em `creativeRewriteGuard.test.ts` (30 passam): card sem formato com campanha pedida como video dispara a regra e repara so aquele card; Stories estatico nao e barrado; o gerador chama a gravacao antes do reparo (mutacao verificada).

## Goldfish (P0-1 a P0-4, dono, midia): 0 BLOQUEANTE, 6 RISCO, 8 OPCIONAL

Corrigidos depois da revisao:
- **Reparo de roteiro** (RISCO): o prompt de reescrita dizia "script SO se o criativo atual ja tiver" e `repairCreativeFields` ignorava `script` nulo sem rejeitar. No caso exato do reparo (script nulo) ele podia falhar nas duas tentativas. Agora, card de video sem roteiro torna `script` OBRIGATORIO no prompt e na validacao (`obrigatorios`).
- **Polling** (ver commit seguinte): os endpoints de polling liam `payload.sub`, que nenhum JWT emitido tem.

Pendentes (decisao do Michel ou fora do escopo):
- RESOLVIDO (decisao do Michel, 27/12): foto real enviada decide a midia; card de foto rotulado "Reels" pela IA passa sem roteiro. Ver docs/creative-rewrite-safety.md.
- `REPAROS_DE_ROTEIRO_MAX` limita so o laco externo; cada tentativa chama `improveCreativeIfWeak` (ate 2 rodadas x 2 provedores). Pior caso com 10 cards de video sem roteiro passa de 100 chamadas de IA. Sem laco infinito. Sugestao: limite global por campanha.
- E-mail de aviso da primeira senha manda "troque a senha em Configuracoes", mas Configuracoes nao deixa trocar sem a senha atual: o caminho real e "Esqueci a senha", e definir a senha nao derruba sessoes existentes. Ajustar o texto e invalidar sessoes e decisao do Michel.
- Meta: erro de banco no legado vira "Nao conectada"; token revogado pela Meta com validade nula segue "Conectado" (nada valida o token na Meta).
- `set_client_profile` do MCP nao captura `ErroDePerfil` (mensagem ja amigavel, sai como erro cru do handler).
- `lojaDeDono` e gancho de teste em codigo de producao; hoje inalcancavel de fora (contexto so de `createContext`). Opcional: restringir a NODE_ENV=test.

## Polling lia `payload.sub`, que nenhum JWT tem

- Achado pelo Goldfish e confirmado: login por senha, Google e Facebook emitem JWT com `userId`, nunca `sub`. `/api/campaigns/generation-status` (P0-6, escrito nesta rodada copiando o padrao), `/api/campaigns/latest` e o status do concorrente liam `payload.sub` e respondiam sempre vazio. Ou seja, o polling pos-timeout da geracao nao funcionava em producao.
- `server/sessionUserId.ts` (`userIdDoPayload`: `userId`, depois `sub`, so inteiro positivo) usado nos tres endpoints; a checagem de dono por SQL ou `assertCompetitorOwner` continua igual. Teste com JWT assinado no formato real do login, e guarda contra voltar a ler `payload.sub`.
- Efeito a observar apos o deploy: `/api/campaigns/latest` e o status do concorrente, que estavam inertes desde antes, passam a responder.

## Criterio novo: teste de rota usa o token que o login emite (decisao do Michel)

- `server/sessionToken.ts`: emissor unico do token de login (3 pontos de producao passam por ele), leitor e `usuarioDaSessao` (o `createContext` agora usa). Sem mudanca de formato: `{ userId, role? }`, `iat`, 7 dias.
- Helper `server/__tests__/helpers/sessao.ts` e guarda `tokensDeTeste.test.ts`; testes de rota existentes revisados e ajustados. Detalhes e tabela em `docs/TESTES_DE_ROTA.md`.


## Item 2: primeira senha (e-mail e sessões)
- E-mail: o caminho de quem não reconhece a ação agora é "Esqueci minha senha" (tela de login, botão existente; o teste confere o texto no Login.tsx). Configurações > Segurança só é citada com a ressalva de que pede a senha atual. A frase "encerramos as outras sessões" só entra se o encerramento deu certo.
- Sessões: nova tabela `user_session_cutoffs` (`userId`, `validFrom` em segundos), criada por `CREATE TABLE IF NOT EXISTS` no boot (`migrations.ts`). **Muda o banco no próximo deploy; precisa do ok do Michel para deploy.** Sem coluna nova em `users`.
- Ao definir a senha: grava corte = agora e reemite o cookie da sessão atual (continua logada). Middleware logo após o cookie-parser descarta o cookie `token` com iat anterior ao corte, em todas as rotas (tRPC e Express). Falha de leitura = falha aberta (ninguém é deslogado por erro).
- Escopo: cookie de navegador. Tokens OAuth/MCP e chaves de API não são afetados (limite documentado).
- Testes: `sessaoPrimeiraSenha.test.ts` (texto do e-mail, fluxo com tokens reais do emissor, outro usuário intacto, falha aberta, corte só avança, ligação em produção). Mutação provada.

## Item 3: limite global de 20 chamadas de IA no reparo de roteiro
- Cada campanha gerada tem um orçamento de 20 chamadas de IA só para reparar roteiro (`criarOrcamentoDeIA`, `LIMITE_CHAMADAS_REPARO_ROTEIRO`). Conta cada chamada enviada: Gemini, Groq (conta ao disparar, mesmo se cancelada depois) e conserto dirigido da Cloudflare. A reescrita normal dos cards (fora do reparo de roteiro) não gasta esse orçamento.
- Ao bater o limite, o reparo para, não tenta os cards restantes e a geração falha com `CREATIVE_REPAIR_REQUIRED: Limite de 20 chamadas de IA para reparar roteiros atingido. Cards sem roteiro: 2, 5. ...` (numeração dos cards como na tela). Esse erro já sobe até o usuário (`erroDeEnriquecimentoDeveSubir`).
- Cards reparados antes do limite ficam reparados. A chamada `gemini()` conta como uma, mesmo que o cliente tenha tentativas internas.
- Testes em `creativeRewriteGuard.test.ts` (42 passam): orçamento, mensagem, parada em `repararRoteiros`, ligação das três chamadas em `ai.ts`. Mutação provada.

## Item 2b: primeira senha também revoga OAuth/MCP e informa chaves de API
- Ao definir a primeira senha: `oauth_tokens` do usuário marcados `revoked = true` (assistentes/MCP precisam autorizar de novo). Chaves de API (`api_keys`) NÃO são tocadas.
- E-mail: informa quantas chaves de API ativas o usuário tem e que o lugar para revogar é Configurações > aba API. Se a revogação OAuth ou a contagem falharem, o e-mail não afirma nada sobre elas.
- Tabela `user_session_cutoffs`: aprovada pelo Michel para o deploy (27/12 20:14).

## Riscos Goldfish corrigidos (decisão do Michel, 27/12 20:14), um commit por risco
- `lojaDeDono`: com `NODE_ENV=production` a loja injetada é ignorada (teste nos dois ambientes).
- `set_client_profile` (MCP): `ErroDePerfil` volta como erro com mensagem clara ("Perfil não salvo: ..."), corpo extraído para `server/mcpPerfil.ts` e testado; erro inesperado continua subindo.
- Meta: (1) falha de leitura da conta no banco vira "Não foi possível verificar" (não mais "Não conectada"/"Pendente"); conexão própria ativa do projeto continua aparecendo. (2) Token da conta sem validade registrada segue usável, mas o selo vira aviso "validade não registrada". Nada valida o token na Meta (sem chamada externa).

## P1-1 Concorrentes da região errada + Módulo 3 vazio
- Antes: a descoberta só marcava "fora da região" e ainda listava (a IA devolvia 5 da Bahia para Balneário Camboriú/SC). Agora, para negócio local/regional, `filtrarConcorrentesPorRegiao` (shared/competitorRegion.ts) DESCARTA quem é de outra UF (ou outra cidade em escopo regional) e o usuário recebe o aviso: "Não encontramos concorrentes em Balneário Camboriú/SC..." ou "N sugestão(ões) de outras regiões foram descartadas". Sem cidade/UF informada o concorrente fica, marcado "Região não confirmada". Nacional/global não filtra. O prompt da IA agora exige a região ("NUNCA traga empresas de outro estado; se não souber, lista vazia").
- Módulo 3: já exibia "Dados insuficientes" com mensagem e caminho (item 6 da rodada 1) e não aparece "Análise concluída" sem dados. O Módulo 4 segue liberado com aviso, marcado `DECISAO DO MICHEL` no código (liberar com aviso ou travar): **decisão ainda pendente**.

## P1-2 Motor de estimativas
- Já existia (rodada 1): impressões = orçamento/CPM, cliques = impressões × CTR, alcance = impressões/frequência, cliques ≤ alcance garantido no código; sem benchmark = "sem dados do segmento".
- Novo: CPL e leads do mês derivados do orçamento e do CPL do segmento (leads ≤ cliques, invariante no código), exibidos no Construtor junto com alcance, cliques e CPC.
- Causa da contradição "R$ 100–500/mês" contra R$ 1.500: o rótulo da Recomendação Inteligente (`BUDGET_LABELS`: mid = R$100–500) e o valor que "Aplicar" colocava (`ORCAMENTO_POR_FAIXA`: mid = R$ 1.500) eram duas tabelas diferentes. Agora o rótulo vem da mesma tabela (`rotuloDaFaixaDeOrcamento`) e, quando a recomendação difere do orçamento informado, a tela explica ("Você informou R$ 1.500/mês, maior que a referência de R$ 500/mês, que vem de campanhas reais do segmento... Seu valor é mantido"). Métricas sem dado seguem como "sem dados do segmento" (nunca 0,00).
- Os valores de referência das faixas (500/1.500/3.000/5.000) são os que já eram aplicados; não os recalibrei. **Se quiser outros valores de referência por faixa, é decisão sua.**

## P1-3 Templates sem preencher, CTA cru, texto cortado
- `shared/textoExibido.ts` (puro, servidor e cliente): `preencherPlaceholders`/`preencherCard` ([cidade], {preço}, {{valor}}, [empresa], [produto]...), `semPlaceholderParaExibir` (nunca colchete na tela), `cortarNaPalavra` (corte na palavra, com "…"), `ctaParaExibir` (LEARN_MORE → "Saiba mais"; objetivo WhatsApp → "Conversar no WhatsApp").
- Servidor: `enrichCreativesWithScoresAndImages` preenche [cidade] e [produto] com os dados do perfil antes de pontuar/validar. Variável sem dado no perfil (ex.: [preço]) não é inventada: o card guarda `placeholdersPendentes` e o gate de placeholder continua valendo (não relaxado).
- Tela (`CampaignResult.tsx`): todos os pontos que exibem headline/copy/CTA dos cards passam por `textoDeExibicao`/`ctaParaExibir`; os `.slice(0, N)` que cortavam no meio da palavra ("frente ao ma") foram trocados por corte na palavra.
- Formato (imagem × vídeo): a mídia do card já é gravada e respeitada (itens 1 e P0-4) e a recomendação não sobrescreve o formato escolhido (rodada 1). Não mexi em proporção (quadrado/feed/stories) neste item.
- Limite: 3 pontos de exibição de CTA fora de `CampaignResult.tsx` (AdPreviewPanel, LiveAdPreviewModal, FacebookCampaignCreator) têm mapas próprios de rótulo e não foram trocados.

## P1-4 Assistente perde contexto e "R$ 1,9 milho"
- Causa do "R$ 1,9 milho": texto escrito pelo modelo (não há `slice` no caminho do chat). Agora `corrigirValoresNaResposta` (shared/moeda.ts) roda em toda resposta (`sanitizarRespostaChat`): "R$ 1,9 milho" → "R$ 1,9 milhão", "R$ 2 milho" → "R$ 2 milhões" (singular abaixo de 2); "milho" sem número antes (cereal) não muda. `formatarReais` é o formato único (R$ 1.900; R$ 49,90; R$ 1,9 milhão).
- Texto livre sem IA entende "milhão/milhões"; valor de R$ 1 milhão ou mais NÃO vira orçamento: vai para "não registrei: parece o preço da oferta".
- Contexto: o briefing já persistia na sessão (`mergeChatBriefing`), mas chegava ao modelo como JSON cru. Agora todo turno recebe `blocoDoBriefingPersistente`: lista JÁ COLETADO ("NÃO pergunte de novo"), AINDA FALTA (só isso, num bloco) e, com tudo coletado, a regra de UM resumo de confirmação antes de gerar. Não há como provar por teste automático que o modelo obedece; o que é garantido é que o bloco existe, está correto e entra em cada turno. Convém repetir o teste real do assistente após o deploy.

## Ajuste 1 do P1-1 (Michel, 27/12 20:53): o filtro de região depende do escopo do atendimento
- Campo do perfil: `businessScope` (local | regional | national | global), já existente; o Módulo 1 agora mostra "Atendimento local / regional / Nacional (venda online ou entrega para o país)" **sem valor pré-selecionado** e não deixa salvar sem escolher.
- Local: só a região. Regional: só o estado. Nacional/global: NÃO filtra (concorrentes de outras regiões ficam) e o prompt manda priorizar o mesmo segmento/produto. Escopo não informado: não assume "local" (isso filtraria vendedor online por engano): não filtra e a tela avisa para informar no Módulo 1.
- Limite: perfis antigos já gravados com o padrão do banco ("local") continuam como "local"; não há como saber se foi escolha. Quem vende online precisa abrir o Módulo 1 e trocar para Nacional.

## Ajuste 2 do P1-3 (Michel, 27/12 20:53): um mapa de CTA só
- AdPreviewPanel, LiveAdPreviewModal, FacebookCampaignCreator, TikTokCampaignCreator (mostrava "SHOP NOW"), GoogleCampaignCreator e o texto do post em CampaignResult passam a usar `rotuloDeCta` de `shared/ctaLabels.ts`. Os mapas próprios foram removidos (BOOK_TRAVEL entrou no mapa único). Os rótulos de alguns CTAs mudaram de redação para a do mapa único (ex.: SHOP_NOW agora é "Comprar agora" em todo lugar). O texto do post perdeu os emojis por CTA.
- Teste `ctaSemCodigoNaTela.test.ts`: varre `client/src` e falha se aparecer mapa próprio código→rótulo, CTA exibido com `_` trocado por espaço, ou código sem rótulo no mapa único.

## P0-5 lacunas: provedor de IA e status "Ativo"
- Já existiam: cadeia de provedores do chat com fallback (Gemini → Cloudflare → DeepSeek → Groq → OpenRouter), a geração de campanha com fallback (DeepSeek → Groq → Genspark → Claude → OpenRouter) e o estado de Configurações calculado por configuração, pausa e última tentativa (não mais "Ativo" fixo).
- Lacuna fechada: o estado só enxergava as tentativas do CHAT. Se a geração esgotava todos os provedores, o painel seguia "Ativo". Agora a geração que não encontra nenhum provedor marca todos como falha recente (`anotarFalhaTotalDaGeracao`) e o painel mostra "fora do ar"; quando uma geração volta a responder, só a falha que ela própria marcou é desfeita e a falha anterior do chat volta. Nada de mensagem de erro ou chave é guardado.
- Limite: não há sondagem ativa ("ping") dos provedores: o estado vem de tentativas reais (janela de 15 min) e de configuração. Uma sondagem periódica gasta cota; só faço se você pedir.

## P0-6 lacunas: geração nunca falha em silêncio
- `acompanharGeracao` (server/generationStatus.ts) substitui o rastreio solto do `campaigns.generate`: rejeição sempre registra o erro e LOGA a causa (inclusive quando o timeout de 55s já respondeu ao cliente); resolver sem campanha ("0 campanhas") vira erro `SEM_CAMPANHA` com mensagem fixa e log.
- Limite de 20 chamadas de IA: novo código `ROTEIRO_LIMITE`; o usuário vê o limite e os cards sem roteiro (só números reconstruídos de um padrão fechado; texto cru continua proibido). Corrige defeito do commit c4895e2, em que a mensagem seria trocada pela genérica.
- Relógio: `GET /api/campaigns/generation-clock`; o polling usa a hora do servidor como "desde" (cai no relógio local se a rede falhar).
- Limite conhecido: o estado da geração fica em memória (perde com reinício/várias instâncias; aí o cliente cai no "existe campanha nova?"). Persistir em banco exige tabela nova, não aprovada. DECISÃO DO MICHEL se quiser.
- Testes: `geracaoNuncaSilenciosa.test.ts` (5).

## P2-1: lentidão (progresso real e carregamento progressivo)
- Geração: `shared/generationStages.ts` define 5 etapas fixas (briefing, concorrentes, textos, criativos, salvando). `generateCampaign` avisa cada etapa por `onEtapa`; `registrarEtapa` só avança e só vale para a geração que a iniciou. `/api/campaigns/generation-status` devolve etapa, "Etapa x de y", rótulo e percentual (nunca 100% antes de concluir). `ProgressoDaGeracao` (barra + etapa) aparece abaixo do botão Gerar e consulta a cada 2,5 s.
- Telas: `Esqueleto`/`EsqueletoDeCartoes` no lugar de "Carregando..." em Dashboard (projetos e campanhas), Projetos e Configurações (status da conexão MCP). O painel de saúde dos serviços já mostrava "Verificando..." por selo.
- Limite: não é uma fila de jobs em banco (precisaria de tabela nova, não aprovada). O progresso vem do registro em memória do processo; sem registro, a barra mostra só "Iniciando a geração". DECISÃO DO MICHEL: fila persistente em banco se quiser sobreviver a reinício/várias instâncias.
- Não verificado em ambiente real (projeto 128 / navegador): só tipos, build e testes.
- Testes: `progressoDaGeracao.test.ts` (4).

## Auditoria de 28/12 (projeto 130, campanha 837), um commit por item
Contexto: a auditoria rodou em produção no commit f8b27e5 (deploy de 07/12). Ver `docs/CRITERIO_AUDITORIA_COMMIT_NO_AR.md`.
- 2a ROI/leads (`shared/roiEstimado.ts`): a tela fazia `replace(/\D/g,"")` no texto da IA e juntava todos os números ("20 a 150 leads… R$ 3.000… 30 dias" virava um número gigante). Agora lê "N leads" ou faixa "N a M leads" (ponto médio), formata em pt-BR e mostra "Sem estimativa" fora de 1 a 100.000 leads ou ROI acima de 200x. Teste com os formatos da 837. Obs.: as métricas brutas da 837 não vêm pela ferramenta MCP; os testes usam o formato que a IA grava e o valor absurdo visto na auditoria.
- 2b CPC/CPL (`sanearMetricas` em `shared/campaignMetrics.ts`): faixas plausíveis (CPC R$ 0,05 a 30; CPL R$ 0,50 a 2.000; CPM R$ 1 a 300; CTR 0,1 a 25%) e CPC maior que CPL é descartado. Aplicado na tela (cobre campanhas já gravadas, como a 837) e na gravação, com aviso na tela. Corrigido também `ai.ts` (motor de inteligência): `replace(/[^0-9.]/g,"")` apagava a vírgula ("R$ 1,20" virava 120).
- 2c "Não encontramos a campanha": `client/src/lib/desfechoDaGeracao.ts`. O aviso só sai se o servidor não tem estado da geração nem campanha nova; "ainda gerando" tem aviso próprio. A causa provável do aviso indevido (relógio do navegador no polling) já tinha sido corrigida no P0-6, que não estava no ar.
- 2d orçamento do Passo 1: escolher o segmento sobrescrevia o orçamento com o padrão do segmento (R$ 3.000). `shared/orcamentoInicial.ts`: o orçamento do perfil (R$ 1.500) vale primeiro. Se o perfil ainda não carregou no clique, cai no padrão do segmento.
- 2e CTAs: o mapa do P1-3 não tinha `AGENDAR_VISITA` nem `FALAR_COM_CORRETOR` (apareciam humanizados por acaso). Agora têm rótulo explícito. Ainda havia CTA cru no campo de edição do criativo, no texto copiado do roteiro e nos cards de concorrentes; corrigidos, com teste que varre essas telas.
- 2f assistente "não há projetos": o P1-4 NÃO cobria isso (só a lista vaga "e outros"). Nova trava em `server/chatProjectReply.ts`: se a resposta afirma lista vazia e o usuário da requisição tem projetos, a resposta vira a lista real (até 10, com contagem do resto). Consulta o banco só quando o texto faz essa afirmação.

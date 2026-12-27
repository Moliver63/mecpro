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

## DECISÃO DO MICHEL
- Item 3: o que o cliente final vê no card da IA além do estado (hoje: estado e mensagem fixa; detalhe por provedor só para admin).
- Item 6: bloquear o Módulo 4 sem concorrente analisado ou só avisar (hoje só avisa).
- Item 10: texto exato da mensagem de login. Hoje: "E-mail ou senha incorretos. Se você costuma entrar com o Google, use o botão Entrar com Google." Dizer "esta conta entra pelo Google" só é seguro depois de provar que a pessoa é dona do e-mail.
- `docs/creative-rewrite-safety.md` diz que `bodyText` é obrigatório, mas o schema Zod já o tem opcional. Agora null/ausente passa e "" continua barrando. Confirmar a regra.
- Estado de geração (item 4) é por processo: reinício ou várias instâncias voltam à checagem antiga da última campanha. Decidir se vai para o banco.
- Mapas de rótulo de CTA duplicados em AdPreviewPanel, LiveAdPreviewModal, FacebookCampaignCreator e GoogleCampaignCreator não foram migrados para `shared/ctaLabels.ts`.
- WhatsApp: ver a proposta em docs/specs.

## Segurança (sem valores)
- Histórico (commit 6e805b0, 26/03/2026) contém `chave.txt` com 3 strings de conexão de Postgres com usuário e senha. O repositório é público. O arquivo hoje tem 1 byte, mas o histórico continua acessível. Recomendado: trocar a senha do banco e, se quiser, reescrever o histórico.
- O clone é raso: a varredura do histórico cobre só parte dele. Rodar uma ferramenta de varredura (gitleaks ou trufflehog) no repositório completo.
- Arquivos atuais: sem chave real. Os achados são exemplos com `<senha>`, um falso `AIza...E2E-fake-key` de teste e falsos positivos em SVG.
- Login: não encontrei limite de tentativas específico para `auth.login` no servidor (só o limitador de erros do cliente e o da geração). Recomendado adicionar limite por IP e por e-mail. Não implementado por não estar no escopo.
- `registerUser` responde "Email já cadastrado", o que confirma que o e-mail existe. Mesmo problema do item 10, no cadastro. Não alterado.
- Dependências: `npm audit --omit=dev` aponta 47 vulnerabilidades (25 moderadas, 19 altas, 3 críticas). Nenhuma atualização feita nesta branch.
- Permissões: itens 3, 4 e 9 mantêm checagem de dono do projeto sem passe de admin; item 3 só entrega detalhe por provedor a admin.

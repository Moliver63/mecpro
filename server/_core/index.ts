// ─── Global error handlers (MUST be first) ──────────────────
process.on('uncaughtException', (err) => {
  console.error('[ERROR] uncaughtException:', err.stack || err.message);
  if (process.env.SENTRY_DSN) { try { require('@sentry/node').captureException(err); } catch {} }
});
process.on('unhandledRejection', (reason: unknown) => {
  console.error('[ERROR] unhandledRejection:', reason);
  if (process.env.SENTRY_DSN) { try { require('@sentry/node').captureException(reason); } catch {} }
});

// ─── Signal handlers para diagnóstico ─────────────────────
process.on('SIGTERM', () => {
  console.log('[SERVER] ⚠️  SIGTERM recebido — Render está encerrando o processo');
  console.log('[SERVER] Motivo possível: deploy novo, health check falhou, ou timeout de idle (free tier)');
  process.exit(0);
});
process.on('SIGINT', () => {
  console.log('[SERVER] SIGINT recebido — encerrando');
  process.exit(0);
});

console.log('[BOOT] Starting MECPro server...');
console.log('[BOOT] NODE_ENV:', process.env.NODE_ENV);
console.log('[BOOT] DATABASE_URL set:', !!process.env.DATABASE_URL);
console.log('[BOOT] JWT_SECRET set:', !!process.env.JWT_SECRET);
console.log('[BOOT] SESSION_SECRET set:', !!process.env.SESSION_SECRET);
console.log('[BOOT] STRIPE_SECRET_KEY set:', !!process.env.STRIPE_SECRET_KEY);
console.log('[BOOT] GEMINI_API_KEY set:', !!process.env.GEMINI_API_KEY);
// Achado real (Michel criou mais uma chave, 24/09): o codigo so le nomes
// ESPECIFICOS de variavel (GEMINI_API_KEY, _2.._5, _07, _08, _10, _11) —
// uma chave adicionada com outro nome e ignorada em silencio, sem erro
// nenhum. Ja aconteceu antes com 3 chaves. Este log mostra quantas
// entraram no pool DE FATO, pra que uma chave fora do padrao apareca na
// hora, em vez de so meses depois num incidente de cota esgotada.
const _geminiPoolNomes = ['GEMINI_API_KEY', 'GEMINI_API_KEY_2', 'GEMINI_API_KEY_3', 'GEMINI_API_KEY_4', 'GEMINI_API_KEY_5', 'GEMINI_API_KEY_07', 'GEMINI_API_KEY_08', 'GEMINI_API_KEY_10', 'GEMINI_API_KEY_11'];
const _geminiPoolAtivas = _geminiPoolNomes.filter(n => !!process.env[n]);
console.log(`[BOOT] Pool Gemini: ${_geminiPoolAtivas.length} de ${_geminiPoolNomes.length} chaves reconhecidas —`, _geminiPoolAtivas.join(', ') || '(nenhuma)');
const _geminiForaDoPool = Object.keys(process.env).filter(n => /^GEMINI_API_KEY/i.test(n) && !_geminiPoolNomes.includes(n));
if (_geminiForaDoPool.length) {
  console.log(`[BOOT] ⚠️  Variaveis Gemini IGNORADAS (nome fora do padrao lido pelo codigo):`, _geminiForaDoPool.join(', '));
}
// Achado real (28/09): o Cloudflare Workers AI entra como 2º provedor do
// chat reusando as MESMAS credenciais que ja geram imagem com FLUX. Como
// nao ha variavel nova pra configurar, o risco e justamente o inverso do
// OpenRouter: ninguem lembra de conferir. Este log mostra de relance se as
// duas metades estao presentes — o token sozinho, ou o account id sozinho,
// desliga o provedor silenciosamente.
{
  const _cfConta = !!String(process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const _cfToken = !!String(process.env.CLOUDFLARE_API_TOKEN || '').trim();
  const _cfRes = resolverModeloCloudflare(process.env.CLOUDFLARE_CHAT_MODEL);
  const _cfModelo = _cfRes.substituiu ? `${_cfRes.modelo} (CLOUDFLARE_CHAT_MODEL=${_cfRes.substituiu} esta aposentado desde 20/11; ajuste a variavel no Render)` : _cfRes.modelo;
  console.log(
    '[BOOT] Cloudflare Workers AI (2º provedor do chat):',
    _cfConta && _cfToken ? `✅ ${_cfModelo}` : `— desativado (account_id: ${_cfConta ? 'ok' : 'FALTA'}, token: ${_cfToken ? 'ok' : 'FALTA'})`,
  );
}
console.log('[BOOT] DEEPSEEK_API_KEY set:', !!process.env.DEEPSEEK_API_KEY);
console.log('[BOOT] GROQ_API_KEY set (Llama fallback):', !!process.env.GROQ_API_KEY);
// Achado real (Michel configurou a chave, 22/09): sem log de boot pra essa
// variavel, nao dava pra confirmar de relance no proximo deploy se o
// Render pegou a chave certo — precisaria esperar uma conversa real cair
// nesse 4º fallback (Gemini→DeepSeek→Groq→OpenRouter) pra descobrir.
console.log('[BOOT] OPENROUTER_API_KEY set (fallback gratuito):', !!process.env.OPENROUTER_API_KEY, process.env.OPENROUTER_API_KEY ? '✅' : '— nao configurada');
console.log('[BOOT] ANTHROPIC_API_KEY set (Claude fallback):', !!process.env.ANTHROPIC_API_KEY);
console.log('[BOOT] ASAAS_API_KEY set (Pix pagamentos):', !!process.env.ASAAS_API_KEY);
console.log('[BOOT] ASAAS_WEBHOOK_TOKEN set (segurança):', !!process.env.ASAAS_WEBHOOK_TOKEN);
const _hfKey     = (process.env.HUGGINGFACE_API_KEY || '').trim();
const _heygenKey = (process.env.HEYGEN_API_KEY      || '').trim();
// Antes esta linha dizia 'IMAGE_PROVIDER (efetivo): huggingface ✅', e enganava
// duas vezes: HF nao gera imagem em caminho nenhum (HF_MODELS vazio no codigo)
// e a fila de imagens de campanha nem consulta IMAGE_PROVIDER — vai direto no
// Cloudflare. Ver rotuloProvedorDeImagem.
const _imagem = rotuloProvedorDeImagem(process.env as Record<string, string | undefined>);
console.log('[BOOT] Imagem de campanha (fila):', _imagem.filaDeCampanha);
console.log('[BOOT] IMAGE_PROVIDER (so caminhos legados):', _imagem.caminhoLegado);
console.log('[BOOT] HEYGEN_API_KEY set:', !!_heygenKey, _heygenKey ? '✅' : '— nao configurada');
console.log('[BOOT] HUGGINGFACE_API_KEY set:', !!_hfKey, _hfKey ? '✅' : '— nao configurada');
console.log('[BOOT] CLOUDINARY configurado:', !!(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET), '(storage para HF)');
const _j2vKey = (process.env.JSON2VIDEO_API_KEY || '').trim();
console.log('[BOOT] JSON2VIDEO_API_KEY set (video IA):', !!_j2vKey, _j2vKey ? '✅' : '❌ nao configurado — adicionar no Render');
const _pixabayKey = process.env.PIXABAY_API_KEY || '';
console.log('[BOOT] PIXABAY_API_KEY set (imagens CC0):', !!_pixabayKey, _pixabayKey ? '✅' : '❌ FALTANDO — adicionar no Render');
console.log('[BOOT] ANTHROPIC_API_KEY set (Claude):', !!process.env.ANTHROPIC_API_KEY);
const _elevenKey  = (process.env.ELEVENLABS_API_KEY || '').trim();
const _gensparkKey = (process.env.GENSPARK_API_KEY   || '').trim();
console.log('[BOOT] ELEVENLABS_API_KEY set:', !!_elevenKey,  _elevenKey  ? '✅' : '— nao configurada');
console.log('[BOOT] GENSPARK_API_KEY set:',   !!_gensparkKey, _gensparkKey ? '✅' : '— nao configurada');
console.log('[BOOT] PID:', process.pid);
// Video e visao: diz no boot se cortar/adaptar video funciona e quem analisa imagens (sem chaves).
import("../bootMidia").then((m) => { for (const l of m.linhasDeMidiaParaBoot()) console.log(l); }).catch((e) => console.log('[BOOT] Video/visao: nao consegui verificar —', String(e?.message || e).slice(0, 120)));

// Qual commit esta de fato rodando.
//
// Sem esta linha, saber se um log e de antes ou de depois de um deploy exige
// comparar carimbo de hora com o horario do push. Em 15/10 isso aconteceu duas
// vezes num dia: uma aprovacao de imagem as 14:29 com deploy as 14:31 — mesma
// campanha, codigo diferente, e a unica forma de saber qual foi deduzindo pelo
// relogio. Com seis commits no mesmo dia, dedução nao serve.
//
// `RENDER_GIT_COMMIT` e `RENDER_GIT_BRANCH` vem do proprio Render. Fora dele
// (local, outro host) a linha diz que nao sabe, em vez de inventar.
const _commit = (process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || '').trim();
const _branch = (process.env.RENDER_GIT_BRANCH || process.env.GIT_BRANCH || '').trim();
console.log('[BOOT] Commit:', _commit ? `${_commit.slice(0, 7)}${_branch ? ` (${_branch})` : ''}` : 'desconhecido — sem RENDER_GIT_COMMIT no ambiente');

// ── Diagnóstico de integrações de plataformas ──────────────────────────────
const _metaAppId     = process.env.META_APP_ID     || process.env.FACEBOOK_APP_ID     || '';
const _metaSecret    = process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET || '';
const _tikTokKey     = process.env.TIKTOK_CLIENT_KEY    || '';
const _tikTokSecret  = process.env.TIKTOK_CLIENT_SECRET || '';
const _googleAdsId   = process.env.GOOGLE_ADS_CLIENT_ID  || process.env.GOOGLE_CLIENT_ID  || '';
const _googleAdsSecret = process.env.GOOGLE_ADS_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || '';
const _googleDevToken  = process.env.GOOGLE_ADS_DEVELOPER_TOKEN || '';

console.log('[BOOT] ── Integrações de plataformas ──────────────────────────');
console.log('[BOOT] META App ID set:',          !!_metaAppId,    _metaAppId    ? '✅' : '❌ ausente — OAuth Meta não funcionará');
console.log('[BOOT] META App Secret set:',      !!_metaSecret,   _metaSecret   ? '✅' : '❌ ausente');
console.log('[BOOT] TikTok Client Key set:',    !!_tikTokKey,    _tikTokKey    ? '✅' : '❌ ausente — OAuth TikTok não funcionará');
console.log('[BOOT] TikTok Client Secret set:', !!_tikTokSecret, _tikTokSecret ? '✅' : '❌ ausente');
console.log('[BOOT] Google Ads Client ID set:', !!_googleAdsId,  _googleAdsId  ? '✅' : '❌ ausente — OAuth Google Ads não funcionará');
console.log('[BOOT] Google Ads Secret set:',    !!_googleAdsSecret, _googleAdsSecret ? '✅' : '❌ ausente');
console.log('[BOOT] Google Ads Dev Token set:', !!_googleDevToken,  _googleDevToken  ? '✅' : '❌ ausente — chamadas Google Ads API não funcionarão');
console.log('[BOOT] ──────────────────────────────────────────────────────────');

// ── Sentry — captura erros em produção ──────────────────────────────────────
import * as Sentry from '@sentry/node';
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'production',
    tracesSampleRate: 0.1,
    beforeSend(event) {
      // Remove dados sensíveis antes de enviar
      if (event.request?.headers) {
        delete event.request.headers['authorization'];
        delete event.request.headers['cookie'];
      }
      return event;
    },
  });
  console.log('[BOOT] Sentry configurado');
}


import 'dotenv/config';
import { resolverModeloCloudflare } from '../ai-providers/cloudflareWorkersAI';
import { encerrarSessao } from '../authSession';
import express, { type Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import { registrarLoginFacebook } from '../facebookLoginRoutes.js';
import { registrarRotasDeConexao } from '../connections/rotas.js';
import { createExpressMiddleware } from '@trpc/server/adapters/express';
import publicApiRouter from '../publicApi';
import oauthRouter from '../oauthServer';
import { createContext } from './context.js';
import { appRouter } from './router.js';
import { rotuloProvedorDeImagem } from '../imageWorkflowPolicy';
import Stripe from 'stripe';
import { Webhook as SvixWebhook } from 'svix';
import { json } from 'express';
import cors from 'cors';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import * as db from '../db.js';
import { getPool } from '../db.js';
import { assertCampaignOwner, assertCompetitorOwner, ehAdmin } from '../ownership';
import { userIdDoPayload } from '../sessionUserId';
import { emitirTokenDeLogin, lerTokenDeLogin } from '../sessionToken';
import { sessaoAindaValida } from '../sessionCutoff';
import { cortesDeSessao } from '../sessionCutoffPg';

/** Sessao (cookie) de usuario admin/superadmin, conferida no banco. */
async function sessaoDeAdmin(req: any): Promise<boolean> {
  try {
    const sessao = req?.cookies?.token;
    if (!sessao) return false;
    const { jwtVerify } = await import('jose');
    const { payload } = await jwtVerify(sessao, new TextEncoder().encode(process.env.JWT_SECRET!));
    const usuario: any = await db.getUserById(Number((payload as any).userId));
    return ehAdmin(usuario);
  } catch { return false; }
}
import log from './logger.js';
import { motivoDeOrigemRecusada } from '../corsDiagnostico';
import path from 'path';
import { fileURLToPath } from 'url';
import { runMigrations } from './migrations.js';
import { getActiveIntegrationByToken, maskToken, recordSaleEvent, verifyProviderSignature } from '../salesAttribution.js';
import { parseSalesPayload } from '../salesWebhookParsing.js';
import { assinaturaValida, extrairComentarios, processarComentarios } from '../metaComentarios.js';
import { loadLLMModeFromDB, loadCopyEngineFromDB } from '../ai.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// ─── Health check (ANTES de qualquer middleware) ───────────
// ── MECPro Public REST API v1 ──────────────────────────────────────────────
app.use('/api/v1', publicApiRouter);

// GET /api/campaigns/generation-clock — hora do SERVIDOR. O cliente usa como "desde" do polling, para o
// relogio errado do navegador nao esconder (ou inventar) o estado da geracao. Sem dados do usuario.
app.get('/api/campaigns/generation-clock', (_req: any, res: any) => {
  res.set('Cache-Control', 'no-store');
  res.json({ agora: Date.now() });
});

// GET /api/campaigns/generation-status — estado real da geracao (gerando | concluida | erro) por projeto.
// Usado pelo cliente depois de um timeout; so devolve codigo fechado e mensagem fixa.
app.get('/api/campaigns/generation-status', async (req: any, res: any) => {
  try {
    const token = req.cookies?.token || (req.headers.authorization || "").replace("Bearer ", "").trim();
    if (!token) return res.json(null);
    const { jwtVerify } = await import('jose');
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload } = await jwtVerify(token, secret).catch(() => ({ payload: null }));
    const userId = userIdDoPayload(payload);
    if (!userId) return res.json(null);
    const projectId = parseInt(req.query.projectId as string);
    const desde = parseInt(req.query.after as string) || 0;
    if (!projectId) return res.json(null);
    // Dono do projeto: so le o estado de projeto proprio.
    const pool = await getPool();
    if (!pool) return res.json(null);
    const dono = await pool.query(`SELECT 1 FROM projects WHERE id = $1 AND "userId" = $2 LIMIT 1`, [projectId, userId]);
    if (!dono.rows.length) return res.json(null);
    const { lerGeracao } = await import('../generationStatus');
    res.json(lerGeracao(userId, projectId, desde));
  } catch { res.json(null); }
});

// GET /api/campaigns/generation-activity — ha geracao rodando para ESTE usuario e quando a ultima terminou.
// Alimenta o estado do avatar (pensando/comemorando). So booleano e horario, nada de projeto ou texto.
app.get('/api/campaigns/generation-activity', async (req: any, res: any) => {
  try {
    res.set('Cache-Control', 'no-store');
    const token = req.cookies?.token || (req.headers.authorization || "").replace("Bearer ", "").trim();
    if (!token) return res.json(null);
    const { jwtVerify } = await import('jose');
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload } = await jwtVerify(token, secret).catch(() => ({ payload: null }));
    const userId = userIdDoPayload(payload);
    if (!userId) return res.json(null);
    const { atividadeDeGeracaoDoUsuario } = await import('../generationStatus');
    res.json(atividadeDeGeracaoDoUsuario(userId));
  } catch { res.json(null); }
});

// GET /api/campaigns/latest — verifica se campanha foi criada recentemente (polling pós-timeout)
app.get('/api/campaigns/latest', async (req: any, res: any) => {
  try {
    // Auth inline — mesmo padrão do marketplaceAuthMiddleware
    const cookieToken = req.cookies?.token;
    const headerToken = (req.headers.authorization || "").replace("Bearer ", "").trim();
    const token = cookieToken || headerToken;
    if (!token) return res.json(null);
    const { jwtVerify } = await import('jose');
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload } = await jwtVerify(token, secret).catch(() => ({ payload: null }));
    const userId = userIdDoPayload(payload);
    if (!userId) return res.json(null);

    const projectId = parseInt(req.query.projectId as string);
    const after     = parseInt(req.query.after as string) || 0;
    if (!projectId) return res.json(null);
    const pool = await getPool();
    if (!pool) return res.json(null);
    const afterDate = new Date(after);
    // campaigns não tem userId diretamente — verifica via projects
    const result = await pool.query(
      `SELECT c.id, c.name, c."createdAt" FROM campaigns c
       INNER JOIN projects p ON p.id = c."projectId"
       WHERE c."projectId" = $1 AND p."userId" = $2 AND c."createdAt" > $3
       ORDER BY c."createdAt" DESC LIMIT 1`,
      [projectId, userId, afterDate]
    );
    res.json(result.rows[0] || null);
  } catch { res.json(null); }
});




// ── REST: Campaign by ID para pré-preencher wizard de publicação ──────────────
app.get('/api/campaigns/:id', async (req: Request, res: Response) => {
  try {
    const token = (req as any).cookies?.token;
    if (!token) return res.status(401).json({ error: 'Não autenticado' });
    const { jwtVerify } = await import('jose');
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload } = await jwtVerify(token, secret).catch(() => ({ payload: null }));
    if (!payload) return res.status(401).json({ error: 'Token inválido' });
    // Dono conferido (auditoria 23/11, rodada 2): qualquer usuario logado lia
    // nome, nicho e produto da campanha de outro cliente pelo id.
    const usuario: any = await db.getUserById(Number((payload as any).userId)).catch(() => null);
    if (!usuario) return res.status(401).json({ error: 'Token inválido' });
    try { await assertCampaignOwner(db as any, usuario, parseInt(req.params.id)); }
    catch { return res.status(404).json({ error: 'Campanha não encontrada' }); }
    const campaign = await db.getCampaignById(parseInt(req.params.id));
    if (!campaign) return res.status(404).json({ error: 'Campanha não encontrada' });
    // Extrai nicho do clientProfile se disponível
    const project = campaign.projectId ? await db.getProjectById(campaign.projectId) : null;
    const clientProfile = project ? await db.getClientProfileByProjectId(project.id) : null;
    res.json({
      id: (campaign as any).id,
      name: (campaign as any).name,
      niche: (clientProfile as any)?.niche || '',
      description: (clientProfile as any)?.productService || '',
      objective: (campaign as any).objective,
      platform: (campaign as any).platform,
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Webhook da Meta (comentarios da pagina) — auto-resposta em modo sugestao ─────────
// GET: verificacao do endpoint (hub.verify_token = META_WEBHOOK_VERIFY_TOKEN).
// POST: corpo bruto + assinatura X-Hub-Signature-256 com META_APP_SECRET (registrado antes do json parser).
// Responde 200 logo e processa depois, para a Meta nao reenviar o evento.
app.get('/api/webhook/meta', (req: Request, res: Response) => {
  const esperado = process.env.META_WEBHOOK_VERIFY_TOKEN;
  if (esperado && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === esperado) {
    return res.status(200).send(String(req.query['hub.challenge'] || ''));
  }
  return res.sendStatus(403);
});
app.post('/api/webhook/meta', express.raw({ type: '*/*', limit: '1mb' }), (req: Request, res: Response) => {
  const raw: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!assinaturaValida(raw, req.header('x-hub-signature-256'), process.env.META_APP_SECRET)) {
    log.warn('meta-webhook', 'Assinatura rejeitada', { ip: req.ip });
    return res.sendStatus(401);
  }
  res.sendStatus(200);
  try {
    const comentarios = extrairComentarios(JSON.parse(raw.toString('utf8') || '{}'));
    if (comentarios.length) {
      processarComentarios(comentarios).catch((err: any) => log.warn('meta-webhook', 'Erro ao processar comentarios', { error: String(err?.message || '').slice(0, 160) }));
    }
  } catch {
    log.warn('meta-webhook', 'Corpo invalido');
  }
});

// ─── Webhook de vendas (Kiwify / Hotmart) — venda real por campanha ──────────
// Registrado ANTES do json parser global de proposito: a verificacao opcional
// de assinatura da Kiwify precisa do corpo bruto. Autenticacao principal e o
// token de 192 bits na URL (uma por projeto, criada em trpc.sales.createIntegration).
// Responde 200 mesmo para evento ignorado, para a plataforma nao reenviar em loop;
// so responde 4xx quando a URL/assinatura e invalida.
app.post('/api/webhook/sales/:provider/:token', express.raw({ type: '*/*', limit: '1mb' }), async (req: Request, res: Response) => {
  const provider = String(req.params.provider || '').toLowerCase();
  if (provider !== 'kiwify' && provider !== 'hotmart') {
    return res.status(404).json({ error: 'provider_desconhecido' });
  }
  const token = String(req.params.token || '');
  try {
    const integration = await getActiveIntegrationByToken(provider, token);
    if (!integration) {
      log.warn('sales-webhook', 'URL de webhook invalida ou desativada', { provider, token: maskToken(token), ip: req.ip });
      return res.status(404).json({ error: 'webhook_nao_encontrado' });
    }
    const rawBody: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
    const check = verifyProviderSignature(integration, req as any, rawBody);
    if (!check.ok) {
      log.warn('sales-webhook', 'Assinatura rejeitada', { provider, integrationId: integration.id, reason: check.reason });
      return res.status(401).json({ error: check.reason });
    }
    let body: any = null;
    try { body = JSON.parse(rawBody.toString('utf8') || '{}'); } catch {
      return res.status(400).json({ error: 'json_invalido' });
    }
    const sale = parseSalesPayload(provider, body);
    if (!sale) {
      log.info('sales-webhook', 'Evento sem pedido reconhecivel — ignorado', { provider, integrationId: integration.id, keys: Object.keys(body || {}).slice(0, 12) });
      return res.json({ received: true, ignored: true });
    }
    const saved = await recordSaleEvent(integration, sale);
    log.info('sales-webhook', 'Venda registrada', {
      provider, integrationId: integration.id, projectId: integration.projectId,
      status: sale.status, amountCents: sale.amountCents,
      campaignId: saved?.campaignId ?? null, attribution: saved?.attributionMethod ?? null,
    });
    return res.json({ received: true, status: sale.status, attributed: !!saved?.campaignId });
  } catch (err: any) {
    log.warn('sales-webhook', 'Erro ao processar webhook de venda', { provider, error: err?.message?.slice(0, 200) });
    return res.status(500).json({ error: 'erro_interno' });
  }
});

// ── Marketplace REST API ──────────────────────────────────────────────────────
// Middleware JWT leve para injetar req.user (opcional — rotas públicas não precisam)
// cookieParser + json parser registrados ANTES do marketplace para req.cookies e req.body funcionarem
app.use(cookieParser());
// Sessao do navegador emitida antes do corte do usuario (ex.: definiu a primeira senha e pediu para derrubar as
// outras) deixa de valer em TODA rota: o cookie e descartado antes de qualquer handler (tRPC e Express).
app.use(async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const token = req.cookies?.token;
    if (token && process.env.JWT_SECRET) {
      const lido = await lerTokenDeLogin(token, process.env.JWT_SECRET);
      if (lido && !sessaoAindaValida(lido.iat, await cortesDeSessao.corteDe(lido.userId))) delete req.cookies.token;
    }
  } catch { /* falha aberta: nunca derruba a requisicao por causa do corte */ }
  next();
});
app.use(json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// ── Servidor OAuth 2.1 (conector remoto MCP do Claude) — montado na RAIZ,
// não sob /api/v1, porque .well-known/*, /authorize, /token e /register
// são esperados no domínio raiz pela especificação. Depois de
// cookieParser/json/urlencoded de propósito — precisa de req.cookies pra
// resolver o usuário logado na tela de consentimento.
app.use(oauthRouter);

const marketplaceAuthMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Tenta ler token do cookie (httpOnly) ou do header Authorization (Bearer)
    const cookieToken = (req as any).cookies?.token;
    const headerToken = (req.headers.authorization || "").replace("Bearer ", "").trim() || "";
    const token = cookieToken || headerToken || "";
    if (token) {
      const { jwtVerify } = await import('jose');
      const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
      const { payload } = await jwtVerify(token, secret).catch(() => ({ payload: null }));
      if (payload) {
        (req as any).user = { id: (payload as any).userId, role: (payload as any).role };
      }
    }
  } catch { /* sem auth — rotas públicas continuam */ }
  next();
};
import marketplaceRouter from '../marketplace.js';
app.use('/api/marketplace', marketplaceAuthMiddleware, marketplaceRouter);

app.get('/api/health', async (_req, res) => {
  // Importa estado do Circuit Breaker e cache do ai.ts
  let aiStatus: any = {};
  try {
    const ai = await import('../ai.js');
    aiStatus = (ai as any).getHealthStatus?.() || {};
  } catch {}

  const mem  = process.memoryUsage();
  const heap = Math.round(mem.heapUsed  / 1024 / 1024);
  const rss  = Math.round(mem.rss       / 1024 / 1024);

  res.json({
    status:  'ok',
    ts:      new Date().toISOString(),
    uptime:  Math.round(process.uptime()),
    pid:     process.pid,
    memory: { heapMB: heap, rssMB: rss },
    ai:      aiStatus,
  });
});


// ── /api/health/ai — Check do Motor Híbrido em Produção ──────────────────────
// Testa providers reais com prompts mínimos e mede latência/fallback real
app.get('/api/health/ai', async (req: any, res: any) => {
  const key = req.query.key as string;
  // Protege contra acesso público — exige token de diagnóstico
  if (key !== (process.env.DEBUG_TOKEN || 'mecpro-diag-2026')) {
    // Sem token: retorna status simplificado (sem dados internos)
    try {
      const ai = await import('../ai.js');
      const hs = (ai as any).getHealthStatus?.() || {};
      return res.json({
        status: 'ok',
        geminiKeysExhausted: hs.geminiKeys?.exhausted ?? 0,
        groqConfigured: hs.groqFallback?.configured ?? false,
        llmMode: hs.llmMode?.current ?? 'unknown',
      });
    } catch {
      return res.json({ status: 'ok' });
    }
  }

  const TIMEOUT_MS = 10000;
  const results: any[] = [];
  const start = Date.now();

  async function testProvider(name: string, fn: () => Promise<string>): Promise<any> {
    const t0 = Date.now();
    try {
      const resp = await Promise.race([
        fn(),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT_MS)),
      ]);
      return { provider: name, ok: true, latency: Date.now() - t0, preview: String(resp || '').slice(0, 60) };
    } catch (e: any) {
      return { provider: name, ok: false, latency: Date.now() - t0, error: e.message?.slice(0, 80) };
    }
  }

  try {
    const ai = await import('../ai.js');
    const hs  = (ai as any).getHealthStatus?.() || {};

    // ── Testa cada provider com prompt mínimo ───────────────────────────────
    const MINI_PROMPT = 'Responda apenas "ok" em português.';

    // 1. Gemini direto
    const geminiResult = await testProvider('gemini', async () => {
      return await (ai as any).gemini(MINI_PROMPT, { maxOutputTokens: 10 });
    });
    results.push(geminiResult);

    // 2. Groq direto (importa callGroqAPI via ai interno)
    const groqKey = process.env.GROQ_API_KEY;
    if (groqKey) {
      const groqResult = await testProvider('groq', async () => {
        const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
            messages: [{ role: 'user', content: MINI_PROMPT }],
            max_tokens: 10,
          }),
          signal: AbortSignal.timeout(8000),
        });
        const d: any = await r.json();
        if (d.error) throw new Error(d.error.message || 'groq error');
        return d.choices?.[0]?.message?.content || '';
      });
      results.push(groqResult);
    } else {
      results.push({ provider: 'groq', ok: false, latency: 0, error: 'GROQ_API_KEY não configurada' });
    }

    // 3. Anthropic/Claude
    const anthropicKey = process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY;
    if (anthropicKey) {
      const claudeResult = await testProvider('claude', async () => {
        const r = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'x-api-key': anthropicKey,
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: 'claude-haiku-4-5-20251001',
            max_tokens: 10,
            messages: [{ role: 'user', content: MINI_PROMPT }],
          }),
          signal: AbortSignal.timeout(8000),
        });
        const d: any = await r.json();
        if (d.error) throw new Error(d.error.message || 'claude error');
        return d.content?.[0]?.text || '';
      });
      results.push(claudeResult);
    } else {
      results.push({ provider: 'claude', ok: false, latency: 0, error: 'ANTHROPIC_API_KEY não configurada' });
    }

    // ── Calcula status do híbrido ────────────────────────────────────────────
    const working = results.filter((r: any) => r.ok);
    const failed  = results.filter((r: any) => !r.ok);
    const geminiOk = results.find((r: any) => r.provider === 'gemini')?.ok ?? false;
    const hasAnyOk = working.length > 0;

    let hybridStatus: 'ok' | 'degraded' | 'critical';
    let statusReason: string;

    if (!hasAnyOk) {
      hybridStatus = 'critical';
      statusReason = 'Todos os providers falharam — nenhuma resposta de IA disponível';
    } else if (!geminiOk && working.length === 1) {
      hybridStatus = 'degraded';
      statusReason = `Gemini indisponível — sistema operando apenas com ${working[0].provider}`;
    } else if (!geminiOk) {
      hybridStatus = 'degraded';
      statusReason = `Gemini indisponível — fallback automático ativo (${working.map((r: any) => r.provider).join(', ')})`;
    } else {
      hybridStatus = 'ok';
      statusReason = `Todos os providers respondem — motor híbrido operacional`;
    }

    // ── Estado interno do motor ──────────────────────────────────────────────
    const internalState = {
      geminiKeysExhausted:  hs.geminiKeys?.exhausted ?? 0,
      geminiKeysTotalUsed:  [
        process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEY2,
        process.env.GEMINI_API_KEY3, process.env.GEMINI_API_KEY4, process.env.GEMINI_API_KEY5,
      ].filter(Boolean).length,
      metaCBState:          hs.metaCircuitBreaker?.state ?? 'CLOSED',
      llmMode:              hs.llmMode?.current ?? 'unknown',
      groqConfigured:       hs.groqFallback?.configured ?? false,
      groqModel:            hs.groqFallback?.model ?? 'n/a',
      claudeConfigured:     hs.claudeFallback?.configured ?? false,
    };

    res.json({
      status:        hybridStatus,
      statusReason,
      totalMs:       Date.now() - start,
      providers:     results,
      summary: {
        total:   results.length,
        working: working.length,
        failed:  failed.length,
        fastestMs: working.length > 0 ? Math.min(...working.map((r: any) => r.latency)) : null,
        fallbackActive: !geminiOk && hasAnyOk,
        fallbackProviders: working.filter((r: any) => r.provider !== 'gemini').map((r: any) => r.provider),
      },
      internalState,
      timestamp:     new Date().toISOString(),
    });

  } catch (err: any) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});



// GET /api/competitors/status — polling pós-timeout da análise de concorrentes
app.get('/api/competitors/status', async (req: any, res: any) => {
  try {
    const cookieToken = req.cookies?.token;
    const headerToken = (req.headers.authorization || "").replace("Bearer ", "").trim();
    const token = cookieToken || headerToken;
    if (!token) return res.json({ ready: false });
    const { jwtVerify } = await import('jose');
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload } = await jwtVerify(token, secret).catch(() => ({ payload: null }));
    const idDoUsuario = userIdDoPayload(payload);
    if (!idDoUsuario) return res.json({ ready: false });

    const competitorId = parseInt(req.query.competitorId as string);
    const after        = parseInt(req.query.after as string) || 0;
    if (!competitorId) return res.json({ ready: false });

    // Concorrente do proprio usuario (auditoria 23/11, rodada 2), mesmo
    // usuario que esta rota ja identifica pelo token.
    const usuarioStatus: any = await db.getUserById(idDoUsuario).catch(() => null);
    if (!usuarioStatus) return res.json({ ready: false });
    try { await assertCompetitorOwner(db as any, usuarioStatus, competitorId); }
    catch { return res.json({ ready: false }); }

    const pool = await getPool();
    if (!pool) return res.json({ ready: false });

    // Verifica se apareceram novos scraped_ads após o timestamp
    const afterDate = new Date(after);
    const result = await pool.query(
      `SELECT COUNT(*) as cnt FROM scraped_ads
       WHERE "competitorId" = $1 AND "createdAt" > $2`,
      [competitorId, afterDate]
    );
    const ready = parseInt(result.rows[0]?.cnt || "0") > 0;

    // Busca contagem atual de ads
    const adsResult = await pool.query(
      `SELECT COUNT(*) as total FROM scraped_ads WHERE "competitorId" = $1`,
      [competitorId]
    );
    const adsCount = parseInt(adsResult.rows[0]?.total || "0");

    res.json({ ready, adsCount });
  } catch { res.json({ ready: false, adsCount: 0 }); }
});

// ─── Diagnóstico Meta Ads (admin only) ────────────────────
app.get('/api/diag/meta', async (req, res) => {
  // Lista email, nome, conta de anuncios e inicio do token Meta de TODOS os
  // clientes. A chave padrao 'mecpro-diag-2026' esta no codigo e no bundle do
  // navegador (AutonomousAgent.tsx), entao valia como senha publica quando
  // DEBUG_TOKEN nao estava definido (auditoria 23/11, rodada 2). Agora: sessao
  // de admin/superadmin, ou DEBUG_TOKEN definido explicitamente no ambiente.
  const key = req.query.key as string;
  const tokenExplicito = process.env.DEBUG_TOKEN;
  let autorizado = !!tokenExplicito && tokenExplicito !== 'mecpro-diag-2026' && key === tokenExplicito;
  if (!autorizado) autorizado = await sessaoDeAdmin(req);
  if (!autorizado) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  try {
    const { getPool } = await import('../db.js');
    const pool = await getPool();
    if (!pool) return res.json({ error: 'DB unavailable' });

    // Busca todas as integrações Meta ativas
    // conexoes:legado-permitido — diagnóstico de admin das conexões antigas (api_integrations), não opera campanha.
    const result = await pool.query(`
      SELECT u.id, u.email, u.name,
             i."accessToken", i."adAccountId", i."appId",
             i."tokenExpiresAt", i."isActive"
      FROM api_integrations i
      JOIN users u ON u.id = i."userId"
      WHERE i.provider = 'meta' AND i."isActive" = 1
      ORDER BY i."userId"
    `);

    const integrations = result.rows;
    const diagnostics = [];

    for (const intg of integrations) {
      const token = intg.accessToken;
      const diag: any = {
        userId:       intg.id,
        email:        intg.email,
        name:         intg.name,
        adAccountId:  intg.adAccountId,
        appId:        intg.appId,
        tokenExpiry:  intg.tokenExpiresAt,
        tokenExpired: intg.tokenExpiresAt ? new Date() > new Date(intg.tokenExpiresAt) : false,
        tokenLen:     token?.length || 0,
        tokenPreview: token ? token.slice(0, 10) + '...' : 'none',
      };

      if (token) {
        try {
          // Testa /me
          const meRes = await fetch(`https://graph.facebook.com/v20.0/me?access_token=${token}&fields=id,name`);
          const meData = await meRes.json() as any;
          diag.meOk = !meData.error;
          diag.meName = meData.name || meData.error?.message;
          diag.meCode = meData.error?.code;

          if (!meData.error) {
            // Testa permissões
            const permRes = await fetch(`https://graph.facebook.com/v20.0/me/permissions?access_token=${token}`);
            const permData = await permRes.json() as any;
            const perms = (permData.data || []).filter((p: any) => p.status === 'granted').map((p: any) => p.permission);
            diag.permissions = perms;
            diag.hasAdsRead = perms.includes('ads_read');

            // Testa Ads Library API
            const adsRes = await fetch(
              `https://graph.facebook.com/v20.0/ads_archive?access_token=${token}` +
              `&ad_reached_countries=BR&ad_active_status=ACTIVE&fields=id,page_name&limit=1`
            );
            const adsData = await adsRes.json() as any;
            diag.adsLibraryOk = !adsData.error;
            diag.adsLibraryError = adsData.error ? `code=${adsData.error.code}: ${adsData.error.message}` : null;
            diag.adsLibraryCode = adsData.error?.code;
          }
        } catch (e: any) {
          diag.fetchError = e.message;
        }
      }

      diagnostics.push(diag);
    }

    res.json({
      ts: new Date().toISOString(),
      count: diagnostics.length,
      integrations: diagnostics,
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// ─── CORS ─────────────────────────────────────────────────
const allowedOrigins = [
  'https://mecpro.onrender.com',
  'https://www.mecproai.com',
  'https://mecproai.com',
  'https://mecpro-ai.onrender.com',
  'http://localhost:5173',
  'http://localhost:3000',
  'http://localhost:5000',
];

// Limpa cache DB expirado na inicialização
import("../aiCache").then(({ cleanExpiredCache }) => {
  cleanExpiredCache().then(n => { if (n > 0) console.log(`[CACHE] ${n} entradas expiradas removidas`); });
}).catch(() => {});

app.use(cors({
  origin: (origin, callback) => {
    // Sem header Origin: cliente que nao e navegador (MCP, curl, app nativo).
    // CORS nao se aplica, e `null` NAO e o mesmo que ausente — ver
    // motivoDeOrigemRecusada.
    if (!origin) return callback(null, true);
    if (
      allowedOrigins.includes(origin) ||
      origin.endsWith('.onrender.com') ||
      origin.endsWith('.mecproai.com')
    ) return callback(null, true);
    // Loga a origem rejeitada com o MOTIVO. Antes saia so
    // "Origem bloqueada: null" — sete linhas iguais em 200ms no log de 12/10,
    // sem nada que permitisse descobrir o que chamava.
    log.warn('cors', `Origem bloqueada: ${origin}`, { motivo: motivoDeOrigemRecusada(origin) });
    // Rejeita sem lançar Error — evita stack trace 500 no log; o browser recebe a resposta sem headers CORS
    callback(null, false);
  },
  credentials: true,
}));

// ── Assistente de Campanhas via chat ──────────────────────────────────────
// Import dinâmico de propósito: qualquer erro de inicialização do módulo
// (deps novas, tipos de SDK) vira 503 isolado em vez de derrubar o servidor.
// Montado DEPOIS de cookieParser/json e do CORS — o chat precisa de
// req.cookies, req.body parseado e headers CORS (dev localhost).
// Achado real (Michel colou um erro real do console do navegador, 20/09):
// o ErrorBoundary só logava no console DO NAVEGADOR — pra eu ver, Michel
// precisava copiar manualmente toda vez. Isso reportava o erro pro
// servidor tambem, aparecendo nos MESMOS logs do Render que Michel ja
// compartilha comigo — sem precisar copiar nada na proxima ocorrencia.
// Rate limit simples (mesma lib ja usada em publicApi.ts) pra nao inundar
// o log se um componente entrar em loop de erro/re-render.
const clientErrorLimiter = rateLimit({ windowMs: 60_000, max: 20, standardHeaders: false, legacyHeaders: false });
app.post('/api/client-error', clientErrorLimiter, (req, res) => {
  const { message, componentStack, context, pathname } = req.body || {};
  log.error('client', 'Erro capturado pelo ErrorBoundary no navegador', {
    message: typeof message === "string" ? message.slice(0, 500) : undefined,
    context: typeof context === "string" ? context.slice(0, 100) : undefined,
    pathname: typeof pathname === "string" ? pathname.slice(0, 200) : undefined,
    componentStack: typeof componentStack === "string" ? componentStack.slice(0, 1000) : undefined,
  });
  res.status(204).end();
});

app.use('/api/chat', (req, res, next) => {
  import('../chat.js')
    .then(({ chatRouter }) => chatRouter(req, res, next))
    .catch((err: any) => {
      log.warn('chat', 'módulo de chat indisponível', { error: err?.message });
      res.status(503).json({ erro: 'chat_unavailable', mensagem: 'Assistente temporariamente indisponível. Tente novamente em instantes.' });
    });
});

// ─── Stripe (inicializado de forma segura) ─────────────────
const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2023-10-16' })
  : null;

// ─── Stripe webhook (raw body BEFORE json parser) ─────────
app.post('/api/webhook/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!stripe) return res.status(503).json({ error: 'Stripe not configured' });

  const sig            = req.headers['stripe-signature']!;
  const webhookSecret  = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    log.warn('stripe', 'STRIPE_WEBHOOK_SECRET não configurado — aceitando sem validação (dev)');
  }

  let event: Stripe.Event;
  try {
    event = webhookSecret
      ? stripe.webhooks.constructEvent(req.body, sig, webhookSecret)
      : JSON.parse(req.body.toString());
  } catch (err: any) {
    log.error('stripe', `Webhook signature error: ${err.message}`);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    log.info('stripe', `Webhook recebido: ${event.type}`);

    // ── Checkout concluído ───────────────────────────────────────────────
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const sessionType = session.metadata?.type;

      // ── WALLET DEPOSIT (recarga via cartão de crédito) ─────────────────
      if (sessionType === 'wallet_deposit') {
        const userId    = Number(session.metadata?.userId);
        const netAmount = Number(session.metadata?.netAmount || 0);
        const grossAmt  = Number(session.metadata?.feeAmount || 0) + netAmount;
        const feeAmount = Number(session.metadata?.feeAmount || 0);

        if (userId && netAmount > 0) {
          const pool = await getPool();
          if (pool) {
            try {
              // Marca depósito como aprovado
              await pool.query(
                `UPDATE media_budget
                 SET status='approved', "approvedAt"=NOW(), "operationStatus"='confirmed_api', "updatedAt"=NOW()
                 WHERE "stripeId" = $1 AND type = 'deposit'`,
                [session.id]
              );

              // Credita líquido na wallet
              await pool.query(`
                INSERT INTO media_balance ("userId", balance, "totalDeposited", "totalFees")
                VALUES ($1, $2, $3, $4)
                ON CONFLICT ("userId") DO UPDATE SET
                  balance          = media_balance.balance + $2,
                  "totalDeposited" = media_balance."totalDeposited" + $3,
                  "totalFees"      = media_balance."totalFees" + $4,
                  "updatedAt"      = NOW()
              `, [userId, netAmount, grossAmt, feeAmount]);

              log.info('stripe', '✅ Recarga via cartão creditada', {
                userId, sessionId: session.id, netAmount: netAmount / 100,
              });
            } catch (err: any) {
              log.error('stripe', 'Erro ao creditar wallet', { error: err.message, sessionId: session.id });
            }
          }
        }
        return res.json({ received: true });
      }

      // ── SUBSCRIPTION (ativação de plano — fluxo antigo) ───────────────
      const userId   = session.metadata?.user_id;
      const planSlug = session.metadata?.plan_slug as 'basic' | 'premium' | 'vip' | undefined;
      const stripeCustomerId    = session.customer as string;
      const stripeSubscriptionId = session.subscription as string;

      if (userId && planSlug) {
        // 1. Atualiza plano do usuário
        await db.updateUserPlan(Number(userId), planSlug);

        // 2. Salva stripeCustomerId no usuário
        const pool = await getPool();
        if (pool) {
          await pool.query(
            `UPDATE users SET "stripeCustomerId" = $1, "updatedAt" = NOW() WHERE id = $2`,
            [stripeCustomerId, Number(userId)]
          );

          // 3. Cria/atualiza registro de subscription
          if (stripeSubscriptionId) {
            // Busca o planId pelo slug
            const planRes = await pool.query(
              `SELECT id FROM subscription_plans WHERE slug = $1 LIMIT 1`,
              [planSlug]
            );
            const planId = planRes.rows[0]?.id;
            if (planId) {
              // Verifica se já tem subscription ativa para esse usuário
              const existingSub = await pool.query(
                `SELECT id FROM user_subscriptions WHERE "userId" = $1 LIMIT 1`,
                [Number(userId)]
              );
              if (existingSub.rows[0]) {
                await pool.query(`
                  UPDATE user_subscriptions SET
                    "planId" = $2, "stripeSubscriptionId" = $3, "stripeCustomerId" = $4,
                    status = 'active', "currentPeriodStart" = NOW(),
                    "currentPeriodEnd" = NOW() + INTERVAL '30 days', "updatedAt" = NOW()
                  WHERE "userId" = $1
                `, [Number(userId), planId, stripeSubscriptionId, stripeCustomerId]);
              } else {
                await pool.query(`
                  INSERT INTO user_subscriptions
                    ("userId", "planId", "stripeSubscriptionId", "stripeCustomerId",
                     status, "currentPeriodStart", "currentPeriodEnd", "createdAt", "updatedAt")
                  VALUES ($1, $2, $3, $4, 'active', NOW(), NOW() + INTERVAL '30 days', NOW(), NOW())
                `, [Number(userId), planId, stripeSubscriptionId, stripeCustomerId]);
              }
            }
          }
        }

        log.info('stripe', '✅ Plano ativado após checkout', { userId, planSlug, stripeCustomerId });
      } else {
        log.warn('stripe', 'checkout.session.completed sem metadata userId/planSlug', { sessionId: session.id });
      }
    }

    // ── Assinatura renovada ───────────────────────────────────────────────
    if (event.type === 'invoice.payment_succeeded') {
      const invoice = event.data.object as any;
      const subscriptionId = invoice.subscription;
      if (subscriptionId) {
        const pool = await getPool();
        if (pool) {
          await pool.query(`
            UPDATE user_subscriptions SET
              status = 'active',
              "currentPeriodEnd" = NOW() + INTERVAL '30 days',
              "updatedAt" = NOW()
            WHERE "stripeSubscriptionId" = $1
          `, [subscriptionId]);
          log.info('stripe', '✅ Assinatura renovada', { subscriptionId });
        }
      }
    }

    // ── Programa de parceiros: comissao da fatura paga (nunca bloqueia o webhook) ──
    if (event.type === 'invoice.payment_succeeded') {
      try {
        const { recordCommissionFromInvoice } = await import('../affiliates.js');
        const inv = event.data.object as any;
        const created = await recordCommissionFromInvoice({
          id: inv.id, customer: typeof inv.customer === 'string' ? inv.customer : inv.customer?.id,
          amount_paid: inv.amount_paid,
          payment_intent: typeof inv.payment_intent === 'string' ? inv.payment_intent : inv.payment_intent?.id,
          created: inv.status_transitions?.paid_at ?? inv.created,
        });
        if (created) log.info('stripe', '🤝 Comissao de parceiro registrada', { invoiceId: inv.id, commissionCents: created.commissionCents });
      } catch (err: any) {
        log.warn('stripe', 'Falha ao registrar comissao de parceiro', { error: err?.message });
      }
    }

    // ── Programa de parceiros: reembolso cancela/estorna a comissao ──
    if (event.type === 'charge.refunded') {
      try {
        const { handleChargeRefunded } = await import('../affiliates.js');
        const ch = event.data.object as any;
        await handleChargeRefunded({
          invoice: typeof ch.invoice === 'string' ? ch.invoice : ch.invoice?.id,
          payment_intent: typeof ch.payment_intent === 'string' ? ch.payment_intent : ch.payment_intent?.id,
          amount: ch.amount, amount_refunded: ch.amount_refunded, refunded: ch.refunded,
        });
      } catch (err: any) {
        log.warn('stripe', 'Falha ao tratar reembolso de parceiro', { error: err?.message });
      }
    }

    // ── Assinatura cancelada ou com falha ─────────────────────────────────
    if (event.type === 'customer.subscription.deleted' || event.type === 'invoice.payment_failed') {
      const obj = event.data.object as any;
      const stripeCustomerId = obj.customer;
      if (stripeCustomerId) {
        const pool = await getPool();
        if (pool) {
          // Rebaixa para plano free
          const userRes = await pool.query(
            `SELECT id FROM users WHERE "stripeCustomerId" = $1 LIMIT 1`,
            [stripeCustomerId]
          );
          if (userRes.rows[0]) {
            await db.updateUserPlan(userRes.rows[0].id, 'free');
            await pool.query(`
              UPDATE user_subscriptions SET status = 'canceled', "updatedAt" = NOW()
              WHERE "stripeCustomerId" = $1
            `, [stripeCustomerId]);
            log.info('stripe', '⚠️ Plano rebaixado para free', { userId: userRes.rows[0].id });
          }
        }
      }
    }

  } catch (err: any) {
    log.error('stripe', `Erro ao processar webhook: ${err.message}`, { type: event.type });
    // Retorna 200 mesmo com erro interno para evitar retries do Stripe
  }

  res.json({ received: true });
});

// ─── Diagnóstico do webhook Asaas (admin) ─────────
// Devolve depositos e saldos de TODOS os clientes. Respondia sem autenticacao
// nenhuma (revisao Goldfish, auditoria 23/11 rodada 2). Agora so admin.
app.get('/api/webhook/asaas/status', async (req: Request, res: Response) => {
  if (!(await sessaoDeAdmin(req))) return res.status(403).json({ error: 'Unauthorized' });
  try {
    const pool = await getPool();
    if (!pool) return res.status(500).json({ error: 'DB unavailable' });

    const deposits = await pool.query(`
      SELECT id, "userId", amount, "feeAmount", "netAmount",
             status, "stripeId" as "asaasId", "createdAt", "approvedAt"
      FROM media_budget WHERE type = 'deposit'
      ORDER BY "createdAt" DESC LIMIT 20
    `);
    const balances = await pool.query(`
      SELECT "userId", balance, "totalDeposited", "updatedAt"
      FROM media_balance ORDER BY "updatedAt" DESC LIMIT 20
    `);

    res.json({
      webhook_url:     (process.env.APP_URL || 'https://www.mecproai.com') + '/api/webhook/asaas',
      token_configured: !!process.env.ASAAS_WEBHOOK_TOKEN,
      asaas_key_set:    !!process.env.ASAAS_API_KEY,
      events_expected:  ['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED'],
      deposits: deposits.rows.map((r: any) => ({
        id: r.id, userId: r.userId,
        amount: Number(r.amount) / 100, net: Number(r.netAmount) / 100,
        status: r.status, asaasId: r.asaasId,
        createdAt: r.createdAt, approvedAt: r.approvedAt,
      })),
      balances: balances.rows.map((r: any) => ({
        userId: r.userId, balance: Number(r.balance) / 100,
        deposited: Number(r.totalDeposited) / 100, updatedAt: r.updatedAt,
      })),
    });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

// ─── Crédito manual de saldo (admin — resolver webhook falhou) ─────────────────
app.post('/api/admin/credit-balance', async (req: Request, res: Response) => {
  const adminSecret = process.env.ADMIN_SECRET || process.env.JWT_SECRET || '';
  const auth = (req.headers.authorization || '').replace('Bearer ', '');
  if (!auth || auth !== adminSecret) return res.status(401).json({ error: 'Unauthorized' });

  const { userId, amountReais, notes, depositId } = req.body;
  if (!userId || !amountReais) return res.status(400).json({ error: 'userId e amountReais obrigatorios' });

  try {
    const pool = await getPool();
    if (!pool) return res.status(500).json({ error: 'DB unavailable' });

    const amountCents = Math.round(Number(amountReais) * 100);

    if (depositId) {
      await pool.query(
        `UPDATE media_budget SET status='approved', "approvedAt"=NOW(), "updatedAt"=NOW() WHERE id=$1`,
        [depositId]
      );
    }

    await pool.query(`
      INSERT INTO media_balance ("userId", balance, "totalDeposited", "totalFees")
      VALUES ($1, $2, $2, 0)
      ON CONFLICT ("userId") DO UPDATE SET
        balance = media_balance.balance + $2,
        "totalDeposited" = media_balance."totalDeposited" + $2,
        "updatedAt" = NOW()
    `, [userId, amountCents]);

    await pool.query(`
      INSERT INTO media_budget ("userId", amount, "feePercent", "feeAmount", "netAmount",
        type, status, method, notes, "approvedAt")
      VALUES ($1, $2, 0, 0, $2, 'deposit', 'approved', 'manual', $3, NOW())
    `, [userId, amountCents, notes || 'Credito manual admin']);

    log.info('admin', 'Credito manual aplicado', { userId, amountReais });
    return res.json({ success: true, userId: Number(userId), credited: Number(amountReais) });
  } catch (err: any) { return res.status(500).json({ error: err.message }); }
});

// ─── Smoke test E2E — valida fluxo completo de recarga ──────────────────────
app.get('/api/smoke-test/recharge', async (req: Request, res: Response) => {
  const adminSecret = process.env.ADMIN_SECRET || process.env.JWT_SECRET || '';
  const auth = (req.headers.authorization || '').replace('Bearer ', '');
  if (!auth || auth !== adminSecret) return res.status(401).json({ error: 'Unauthorized' });

  const results: Record<string, any> = {};

  try {
    const pool = await getPool();
    if (!pool) throw new Error('DB unavailable');

    // 1. Verificar tabela media_budget e colunas de auditoria
    const colsRes = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'media_budget'
      ORDER BY ordinal_position
    `);
    const cols = colsRes.rows.map((r: any) => r.column_name);
    results.schema = {
      ok: ['externalId', 'verifiedAt', 'operationStatus', 'errorMsg'].every(c => cols.includes(c)),
      columns: cols,
    };

    // 2. Contar registros por status e tipo
    const statsRes = await pool.query(`
      SELECT type, status, "operationStatus", COUNT(*)::int as cnt
      FROM media_budget
      GROUP BY type, status, "operationStatus"
      ORDER BY cnt DESC
      LIMIT 20
    `);
    results.budgetStats = statsRes.rows;

    // 3. Verificar saldos por usuário
    const balRes = await pool.query(`
      SELECT mb."userId", mb.balance, mb."totalDeposited", mb."updatedAt"
      FROM media_balance mb
      ORDER BY mb."updatedAt" DESC LIMIT 10
    `);
    results.balances = balRes.rows.map((r: any) => ({
      userId:    r.userId,
      balance:   Number(r.balance) / 100,
      deposited: Number(r.totalDeposited) / 100,
      updatedAt: r.updatedAt,
    }));

    // 4. Últimas recargas com trilha de auditoria
    const rechargeRes = await pool.query(`
      SELECT id, "userId", amount, platform, status, "operationStatus",
             "verifiedBy", "verifiedAt", "externalId", "externalReceipt",
             "createdAt", "approvedAt"
      FROM media_budget
      WHERE type = 'spend' AND method IN ('guide', 'asaas_sync', 'manual')
      ORDER BY "createdAt" DESC LIMIT 10
    `);
    results.recentRecharges = rechargeRes.rows.map((r: any) => ({
      ...r,
      amount: Number(r.amount) / 100,
    }));

    // 5. Links das plataformas
    results.platformLinks = {
      meta:   'https://www.facebook.com/adsmanager/manage/billing',
      google: 'https://ads.google.com/aw/billing/addfunds',
      tiktok: 'https://ads.tiktok.com/i18n/topup/recharge',
    };

    // 6. Verificar integrações ativas
    const intRes = await pool.query(`
      SELECT "userId", provider, "isActive",
             CASE WHEN "accessToken" IS NOT NULL THEN true ELSE false END as has_token,
             "updatedAt"
      FROM api_integrations
      WHERE "isActive" = 1
      ORDER BY "updatedAt" DESC LIMIT 20
    `);
    results.activeIntegrations = intRes.rows;

    results.status = 'ok';
    results.timestamp = new Date().toISOString();

  } catch (err: any) {
    results.status = 'error';
    results.error = err.message;
  }

  res.json(results);
});

// ─── Site Verifications ───────────────────────────────────
// TikTok — método "upload de arquivo" (nome do arquivo = token)
app.get("/tiktokGmTH14mA1YdrvwoTJJyJeSzROidi1LnE.txt", (_req, res) => {
  res.setHeader("Content-Type", "text/plain");
  res.send("tiktok-developers-site-verification=GmTH14mA1YdrvwoTJJyJeSzROidi1LnE");
});
app.get("/privacy/tiktoklUKo4W0GpjnPD2r0cXK2xjUBGIOUf5e2.txt", (_req, res) => {
  res.setHeader("Content-Type", "text/plain");
  res.send("tiktok-developers-site-verification=lUKo4W0GpjnPD2r0cXK2xjUBGIOUf5e2");
});
app.get("/terms/tiktokrbOfXrV6I8CdbslityLtt9j6agr8WnCy.txt", (_req, res) => {
  res.setHeader("Content-Type", "text/plain");
  res.send("tiktok-developers-site-verification=rbOfXrV6I8CdbslityLtt9j6agr8WnCy");
});
// TikTok site verification — tokens por URL
app.get("/tiktok-developers-site-verification.txt", (_req, res) => {
  res.setHeader("Content-Type", "text/plain");
  res.send("GmTH14mA1YdrvwoTJJyJeSzROidi1LnE"); // domínio principal
});
// Rotas de verificação adicionais por página
app.get("/terms/tiktok-developers-site-verification.txt", (_req, res) => {
  res.setHeader("Content-Type", "text/plain");
  res.send("zTsqZWGhZ2bPFYKUDJzomWXrYqy4rJqr"); // terms
});
app.get("/privacy/tiktok-developers-site-verification.txt", (_req, res) => {
  res.setHeader("Content-Type", "text/plain");
  res.send("SUcXocJEDSh67LwL4H5D1SGRIESRzrnH"); // privacy
});

// ─── Body parsers ─────────────────────────────────────────
// Limite de 50MB para suportar upload de imagens e vídeos em base64 via tRPC
// json, urlencoded e cookieParser já registrados antes do marketplace router

// ─── Google OAuth ──────────────────────────────────────────
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  const CALLBACK_URL = process.env.GOOGLE_CALLBACK_URL
    || 'https://www.mecproai.com/api/auth/google/callback';

  passport.use(new GoogleStrategy({
    clientID:     process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL:  CALLBACK_URL,
  }, async (_accessToken: string, _refreshToken: string, profile: any, done: any) => {
    try {
      const email = profile.emails?.[0]?.value;
      if (!email) return done(new Error('Email não disponível no perfil Google'));
      const user = await db.findOrCreateUserByProvider({
        openId:      profile.id,
        email,
        name:        profile.displayName,
        loginMethod: 'google',
      });
      return done(null, user);
    } catch (err) {
      return done(err as Error);
    }
  }));

  app.use(passport.initialize());

  // Iniciar fluxo OAuth
  // Carrega ?redirect= (se veio de /login?redirect=... por sua vez vindo do
  // /authorize do MCP) através do parâmetro "state" do próprio OAuth —
  // sem isso, o callback nunca sabe pra onde voltar depois do login e cai
  // sempre em /dashboard, quebrando qualquer fluxo (como o /authorize do
  // MCP) que dependia de retornar pro lugar certo após autenticar.
  app.get('/api/auth/google', (req: Request, res: Response, next: NextFunction) => {
    const redirect = typeof req.query.redirect === 'string' ? req.query.redirect : undefined;
    // Só aceita path relativo (começa com /) ou URL do próprio domínio —
    // nunca repassa uma URL externa como state (mesmo cuidado de
    // redirecionamento aberto já aplicado no servidor OAuth)
    const appUrl = process.env.APP_URL || 'https://www.mecproai.com';
    const safeState = redirect && (redirect.startsWith('/') || redirect.startsWith(appUrl))
      ? redirect
      : undefined;
    passport.authenticate('google', { scope: ['profile', 'email'], session: false, state: safeState })(req, res, next);
  });

  // Callback do Google
  app.get('/api/auth/google/callback',
    (req: Request, res: Response, next: any) => {
      // `async` porque o ramo de erro verifica o cookie de sessao antes de
      // decidir o destino. Passport ignora o retorno do callback.
      passport.authenticate('google', { session: false }, async (err: any, user: any) => {
        if (err) {
          // TokenError: Malformed auth code — código OAuth usado 2x ou expirado
          const isTokenErr = err.name === 'TokenError' || err.message?.includes('Malformed');

          // Quem JA esta logado nao volta pra tela de login.
          //
          // Achado real (log de producao, 21/10): login concluido as 15:19:07 e
          // `Malformed auth code` as 15:19:08 e 15:19:41 — o mesmo codigo
          // reenviado (causa raiz no service worker, ver client/public/sw.js
          // v5). O ramo abaixo mandava TODO TokenError pro
          // `/login?error=oauth_expired`, entao quem tinha acabado de logar com
          // sucesso era jogado pra tela de login com erro de sessao expirada.
          //
          // Reenvio de codigo consumido por quem tem cookie valido nao e falha
          // de login: o login aconteceu. Segue pro destino.
          if (isTokenErr) {
            const jaLogado = await (async () => {
              try {
                const token = (req as any).cookies?.token;
                if (!token || !process.env.JWT_SECRET) return false;
                const { jwtVerify } = await import('jose');
                const secret = new TextEncoder().encode(process.env.JWT_SECRET);
                const { payload } = await jwtVerify(token, secret).catch(() => ({ payload: null as any }));
                return !!payload?.userId;
              } catch { return false; }
            })();
            if (jaLogado) {
              const estado = typeof req.query.state === 'string' ? req.query.state : undefined;
              const appUrl = process.env.APP_URL || 'https://www.mecproai.com';
              const destino = estado && (estado.startsWith('/') || estado.startsWith(appUrl)) ? estado : '/dashboard';
              log.info('oauth', 'Callback repetido com sessao valida — seguindo para o destino', { dest: destino.slice(0, 100) });
              return res.redirect(destino);
            }
          }

          log.warn('oauth', 'Google callback error', { name: err.name, msg: err.message?.slice(0, 80), tokenErr: isTokenErr });
          return res.redirect(isTokenErr
            ? '/login?error=oauth_expired'   // código expirou/reutilizado — pede novo login
            : '/login?error=oauth_failed'
          );
        }
        if (!user) return res.redirect('/login?error=oauth_failed');
        req.user = user;
        next();
      })(req, res, next);
    },
    async (req: Request, res: Response) => {
      try {
        const user = req.user as any;
        if (!user) return res.redirect('/login?error=oauth_failed');

        const token = await emitirTokenDeLogin({ id: user.id, role: user.role }, process.env.JWT_SECRET!);

        res.cookie('token', token, {
          httpOnly: true,
          secure:   true,
          sameSite: 'lax',
          maxAge:   7 * 24 * 60 * 60 * 1000,
        });

        // Contas unificadas: se o usuario veio de um login (ex.: Facebook) que bateu com este e-mail, vincula agora.
        try {
          const { vincularPendencia, PEND_COOKIE } = await import('../userIdentities.js');
          const v = await vincularPendencia((req as any).cookies?.[PEND_COOKIE], user, (uid, p) => db.linkIdentity(uid, p.provider, p.providerId, p.email));
          if (v.vinculou) { res.clearCookie(PEND_COOKIE, { path: '/' }); log.info('oauth', 'Login vinculado à conta (Google)', { userId: user.id, provider: v.provider }); }
        } catch (e: any) { log.warn('oauth', 'Vínculo pendente não aplicado: ' + String(e?.message).slice(0, 100)); }

        // Volta pro destino original (ex: /authorize do MCP) se veio via
        // state — valida de novo aqui (nunca confiar em query string sem
        // checar), senão cai no /dashboard normal.
        const returnedState = typeof req.query.state === 'string' ? req.query.state : undefined;
        const appUrl = process.env.APP_URL || 'https://www.mecproai.com';
        // Conta criada agora pelo Google: marca ?cadastro=google so no destino
        // padrao, para o navegador disparar sign_up no GA4 (o servidor nao tem
        // a sessao do GA com a UTM). Destino vindo de state (ex.: /authorize do
        // MCP) nao recebe parametro extra. Ver docs/specs/2026-11-15-ga4-sign-up.md.
        const { contaCriadaAgora } = await import('../signupTracking.js');
        const criadoAgora = contaCriadaAgora(user.createdAt);
        const dest = returnedState && (returnedState.startsWith('/') || returnedState.startsWith(appUrl))
          ? returnedState
          : (criadoAgora ? '/dashboard?cadastro=google' : '/dashboard');
        log.info('oauth', 'Google callback — redirecionando após login', { userId: user.id, temState: !!returnedState, dest: dest.slice(0, 100) });
        res.redirect(dest);
      } catch (err: any) {
        log.error('oauth', 'Google callback error: ' + err.message);
        res.redirect('/login?error=oauth_failed');
      }
    }
  );
  log.info('server', '✅ Google OAuth configurado');
} else {
  app.get('/api/auth/google', (_req: Request, res: Response) => {
    res.redirect('/login?error=oauth_not_configured');
  });
  log.warn('server', '⚠️ Google OAuth não configurado — variáveis ausentes');
}

// ─── Login com Facebook ───────────────────────────────────
// Registro síncrono: tem de vir antes do catch-all do site (no fim do arquivo), senão o site responde no lugar da rota.
registrarLoginFacebook(app, { db, log });
// Conectar por autorização (spec 2026-12-07, PR B): início e retorno no servidor, com cookie por tentativa.
registrarRotasDeConexao(app);

// ─── Meta upload media ────────────────────────────────────
// ── Upload multipart (imagem + vídeo) — sem limite de base64 ──────────────
// Multer sem limite de tamanho — arquivos ficam em memória temporariamente
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 500 * 1024 * 1024 }, // 500MB máximo
});

// Rota segura: usa JWT cookie para autenticar, busca token Meta do banco
app.post('/api/meta/upload-image', upload.single('file'), async (req: Request, res: Response) => {
  try {
    // Autenticação via JWT cookie
    const token = (req as any).cookies?.token;
    if (!token) return res.status(401).json({ error: 'Não autenticado' });

    const { jwtVerify } = await import('jose');
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload } = await jwtVerify(token, secret).catch(() => ({ payload: null }));
    if (!payload) return res.status(401).json({ error: 'Token inválido' });

    const userId = (payload as any).userId as number;
    // ?campaignId= (opcional): a mídia sobe na conta da conexão do projeto da campanha. O resolvedor só
    // usa a conexão do projeto se o usuário for o dono; senão, a conexão do próprio usuário, como antes.
    const { resolverIntegracaoMeta } = await import('../connections/resolver.js');
    const campanhaDoUpload = Number(req.query.campaignId);
    const integration = await resolverIntegracaoMeta({ userId, campaignId: Number.isSafeInteger(campanhaDoUpload) && campanhaDoUpload > 0 ? campanhaDoUpload : null }) as any;
    if (!integration?.accessToken) return res.status(400).json({ error: 'Meta não conectado' });

    const metaToken = integration.accessToken;
    const rawAccountId = integration.adAccountId || '';
    const act = rawAccountId.startsWith('act_') ? rawAccountId : `act_${rawAccountId}`;

    if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });

    log.info('meta', 'upload-image multipart', {
      userId, fileName: req.file.originalname,
      sizeMB: (req.file.size / 1024 / 1024).toFixed(1), mimeType: req.file.mimetype,
    });

    const form = new FormData();
    form.append('access_token', metaToken);
    form.append('source', new Blob([new Uint8Array(req.file.buffer)], { type: req.file.mimetype }), req.file.originalname);

    const uploadResp = await fetch(`https://graph.facebook.com/v19.0/${act}/adimages`, {
      method: 'POST', body: form as any,
    });
    const uploadData = await uploadResp.json() as any;
    if (!uploadResp.ok || uploadData.error) {
      log.warn('meta', 'upload-image erro', { error: uploadData.error?.message });
      return res.status(400).json({ error: uploadData.error?.message || 'Falha no upload' });
    }

    // Extrai hash da resposta
    const images = uploadData.images || {};
    const firstKey = Object.keys(images)[0];
    const hash = firstKey ? images[firstKey]?.hash : null;
    log.info('meta', 'upload-image OK', { userId, hash, fileName: req.file.originalname });
    return res.json({ hash, fileName: req.file.originalname });

  } catch (err: any) {
    log.warn('meta', 'upload-image exception', { error: err.message });
    return res.status(500).json({ error: err.message });
  }
});

// Rota de upload de vídeo via multipart
app.post('/api/meta/upload-video', upload.single('file'), async (req: Request, res: Response) => {
  try {
    const token = (req as any).cookies?.token;
    if (!token) return res.status(401).json({ error: 'Não autenticado' });

    const { jwtVerify } = await import('jose');
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload } = await jwtVerify(token, secret).catch(() => ({ payload: null }));
    if (!payload) return res.status(401).json({ error: 'Token inválido' });

    const userId = (payload as any).userId as number;
    // ?campaignId= (opcional): a mídia sobe na conta da conexão do projeto da campanha. O resolvedor só
    // usa a conexão do projeto se o usuário for o dono; senão, a conexão do próprio usuário, como antes.
    const { resolverIntegracaoMeta } = await import('../connections/resolver.js');
    const campanhaDoUpload = Number(req.query.campaignId);
    const integration = await resolverIntegracaoMeta({ userId, campaignId: Number.isSafeInteger(campanhaDoUpload) && campanhaDoUpload > 0 ? campanhaDoUpload : null }) as any;
    if (!integration?.accessToken) return res.status(400).json({ error: 'Meta não conectado' });

    const metaToken = integration.accessToken;
    const rawAccountId = integration.adAccountId || '';
    const act = rawAccountId.startsWith('act_') ? rawAccountId : `act_${rawAccountId}`;

    if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });

    log.info('meta', 'upload-video multipart', {
      userId, fileName: req.file.originalname,
      sizeMB: (req.file.size / 1024 / 1024).toFixed(1), mimeType: req.file.mimetype,
    });

    const form = new FormData();
    form.append('access_token', metaToken);
    form.append('source', new Blob([new Uint8Array(req.file.buffer)], { type: req.file.mimetype || 'video/mp4' }), req.file.originalname);

    const uploadResp = await fetch(`https://graph.facebook.com/v19.0/${act}/advideos`, {
      method: 'POST', body: form as any,
      signal: AbortSignal.timeout(120_000), // 120s timeout para vídeos grandes
    });
    const uploadData = await uploadResp.json() as any;
    if (!uploadResp.ok || uploadData.error) {
      log.warn('meta', 'upload-video erro', { error: uploadData.error?.message });
      return res.status(400).json({ error: uploadData.error?.message || 'Falha no upload' });
    }

    log.info('meta', 'upload-video OK', { userId, videoId: uploadData.id, fileName: req.file.originalname });
    return res.json({ videoId: uploadData.id, fileName: req.file.originalname });

  } catch (err: any) {
    log.warn('meta', 'upload-video exception', { error: err.message });
    return res.status(500).json({ error: err.message });
  }
});

// Rota legada mantida por compatibilidade
app.post('/api/meta/upload-media', upload.single('file'), async (req: Request, res: Response) => {
  try {
    const { adAccountId, accessToken } = req.body;
    if (!adAccountId || !accessToken) return res.status(400).json({ error: 'adAccountId and accessToken are required' });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const formData = new FormData();
    formData.append('source', new Blob([new Uint8Array(req.file.buffer)], { type: req.file.mimetype }), req.file.originalname);
    const uploadResp = await fetch(`https://graph.facebook.com/v19.0/act_${adAccountId}/adimages`, {
      method: 'POST', headers: { Authorization: `Bearer ${accessToken}` }, body: formData as any,
    });
    const uploadData = await uploadResp.json() as any;
    res.json(uploadData);
  } catch (err: any) {
    log.warn('meta-upload', 'legacy upload error', { error: err.message });
    res.status(500).json({ error: err.message });
  }
});

// Ativa plano a partir de um pagamento Asaas.
//  - Exige ASAAS_WEBHOOK_TOKEN configurado (fail-closed): sem token, qualquer um
//    poderia reenviar o id de um pagamento antigo e reativar plano.
//  - Erro devolve { erro: true } e o webhook responde 500, para o Asaas
//    REENVIAR (com 200 ele nao reenvia e o cliente que pagou ficava no free).
//    O processamento e idempotente por paymentId, entao reenvio e seguro.
// Ver docs/specs/2026-11-15-asaas-ativacao-de-plano.md.
async function ativarPlanoPorPagamentoAsaas(pool: any, paymentId: string): Promise<{ erro?: true; ativou?: boolean } | null> {
  if (!process.env.ASAAS_WEBHOOK_TOKEN) {
    log.warn('asaas-plano', 'ASAAS_WEBHOOK_TOKEN ausente — ativação automática de plano desligada', { paymentId });
    return null;
  }
  try {
    const { processarPagamentoDePlano, dependenciasDeProducao } = await import('../asaasPlanPayments.js');
    const r = await processarPagamentoDePlano(paymentId, dependenciasDeProducao(
      pool,
      (nivel, msg, dados) => (nivel === 'warn' ? log.warn : log.info)('asaas-plano', msg, dados),
      async (userId, plano) => {
        // Ativar nunca rebaixa: renovacao de assinatura menor nao derruba
        // plano maior (VIP dado pelo admin, upgrade com a antiga ainda ativa).
        const { planoResultante } = await import('../asaasPlanPayments.js');
        const atual = (await db.getUserById(userId) as any)?.plan;
        const alvo = planoResultante(atual, plano);
        if (alvo !== atual) await db.updateUserPlan(userId, alvo);
        else log.info('asaas-plano', 'Plano atual igual ou maior — mantido', { userId, atual, pago: plano });
      },
    ));
    return r.acao === 'ignorado' ? null : { ativou: r.acao === 'ativado' };
  } catch (err: any) {
    log.error('asaas-plano', 'Falha ao ativar plano por pagamento — Asaas vai reenviar', { paymentId, error: err?.message });
    return { erro: true };
  }
}

// Estorno ou chargeback de pagamento que ativou plano: o rebaixamento ainda e
// manual, entao o minimo e um alerta claro no log.
const EVENTOS_DE_ESTORNO = new Set(['PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE', 'PAYMENT_REFUND_IN_PROGRESS']);

// ─── Webhook Asaas — confirmação automática de Pix ──────────
app.post('/api/webhook/asaas', express.json(), async (req: Request, res: Response) => {
  try {
    // Valida token de autenticação do Asaas
    const asaasToken = process.env.ASAAS_WEBHOOK_TOKEN;
    if (asaasToken) {
      const receivedToken = req.headers['asaas-access-token'] as string;
      if (!receivedToken || receivedToken !== asaasToken) {
        log.warn('asaas-webhook', 'Token inválido — requisição rejeitada', {
          ip: req.ip, hasToken: !!receivedToken,
        });
        return res.status(401).json({ error: 'Unauthorized' });
      }
    }

    const event = req.body;
    log.info('asaas-webhook', 'Evento recebido', { event: event?.event, paymentId: event?.payment?.id });

    if (EVENTOS_DE_ESTORNO.has(event?.event) && event?.payment?.id) {
      try {
        const pool = await getPool();
        const r = pool ? await pool.query(`SELECT "userId", "planSlug" FROM payment_events WHERE "paymentId" = $1`, [event.payment.id]) : { rows: [] };
        if (r.rows[0]) {
          log.error('asaas-plano', 'ESTORNO de pagamento que ativou plano — rebaixar manualmente', {
            paymentId: event.payment.id, evento: event.event, userId: r.rows[0].userId, plano: r.rows[0].planSlug,
          });
        }
      } catch { /* tabela ausente: nada a alertar */ }
    }

    // Só processa pagamentos confirmados
    if (event?.event !== 'PAYMENT_RECEIVED' && event?.event !== 'PAYMENT_CONFIRMED') {
      return res.json({ received: true });
    }

    const asaasId   = event?.payment?.id;
    const paidValue = event?.payment?.value;
    if (!asaasId) return res.json({ received: true });

    const pool = await getPool();
    if (!pool) return res.status(500).json({ error: 'DB unavailable' });

    // Busca o depósito pelo asaasId (gravado na coluna stripeId)
    const depRes = await pool.query(
      `SELECT * FROM media_budget WHERE "stripeId" = $1 AND status = 'pending' LIMIT 1`,
      [asaasId]
    );

    if (!depRes.rows[0]) {
      // Nao e deposito pendente: pode ser mensalidade/anuidade de assinatura
      // (referencia user_<id>_<plano>) ou repeticao de um plano anual ja
      // creditado. Ativa o plano se o pagamento, conferido na API do Asaas,
      // for de plano. Ver docs/specs/2026-11-15-asaas-ativacao-de-plano.md.
      const plano = await ativarPlanoPorPagamentoAsaas(pool, asaasId);
      if (plano?.erro) return res.status(500).json({ error: 'retry' });
      if (!plano) log.warn('asaas-webhook', 'Depósito não encontrado ou já processado', { asaasId });
      return res.json({ received: true });
    }

    const dep = depRes.rows[0];

    // Marca como aprovado
    await pool.query(
      `UPDATE media_budget SET status = 'approved', "approvedAt" = NOW(), "updatedAt" = NOW() WHERE id = $1`,
      [dep.id]
    );

    // Credita saldo líquido automaticamente
    await pool.query(`
      INSERT INTO media_balance ("userId", balance, "totalDeposited", "totalFees")
      VALUES ($1, $2, $3, $4)
      ON CONFLICT ("userId") DO UPDATE SET
        balance = media_balance.balance + $2,
        "totalDeposited" = media_balance."totalDeposited" + $3,
        "totalFees" = media_balance."totalFees" + $4,
        "updatedAt" = NOW()
    `, [dep.userId, dep.netAmount, dep.amount, dep.feeAmount]);

    // ── GAP 1 CORRIGIDO: Registra no wallet_ledger para histórico completo ──
    try {
      const balRes = await pool.query(
        `SELECT COALESCE(balance, 0) as balance FROM media_balance WHERE "userId" = $1`,
        [dep.userId]
      );
      const balBefore = Number(balRes.rows[0]?.balance ?? 0);
      const balAfter  = balBefore + Number(dep.netAmount);
      // Determina o tipo: plano anual ou depósito de mídia
      const isAnnualPlan = (dep.notes || '').toLowerCase().includes('plano') &&
                           (dep.notes || '').toLowerCase().includes('anual');
      await pool.query(`
        INSERT INTO wallet_ledger (
          "userId", type, amount, direction, reference, notes,
          "balanceBefore", "balanceAfter", "createdAt"
        ) VALUES ($1, $2, $3, 'credit', $4, $5, $6, $7, NOW())
      `, [
        dep.userId,
        isAnnualPlan ? 'promo_credit' : 'deposit',
        dep.netAmount,
        asaasId,
        isAnnualPlan
          ? `Crédito promocional — ${dep.notes}`
          : `Depósito Pix confirmado — R$ ${(Number(dep.amount)/100).toFixed(2)} (taxa ${dep.feePercent}%)`,
        balBefore,
        balAfter,
      ]);
    } catch (ledgerErr: any) {
      // Falha no ledger não deve bloquear o crédito
      log.warn('asaas-webhook', 'Falha ao registrar no wallet_ledger', { error: ledgerErr.message });
    }

    log.info('asaas-webhook', '✅ Pix confirmado — saldo creditado automaticamente', {
      userId:    dep.userId,
      depositId: dep.id,
      asaasId,
      netCredit: Number(dep.netAmount) / 100,
      grossPaid: paidValue,
    });

    // Notifica o admin por email (se RESEND_API_KEY configurada)
    try {
      const { getAdminSettings } = await import('../db.js');
      const settings = await getAdminSettings();
      const adminEmail = settings['admin_email'] || 'contato@mecproai.com';
      // Aqui poderia enviar email via Resend — simplificado por ora
      log.info('asaas-webhook', `Admin notificado: ${adminEmail}`, {
        message: `Pix R$ ${paidValue} confirmado para userId ${dep.userId}. Saldo creditado: R$ ${Number(dep.netAmount)/100}`,
      });
    } catch {}

    // Plano anual: alem do credito, ativa o plano (antes so creditava saldo).
    // Se falhar, 500: o reenvio encontra o deposito ja 'approved', cai no ramo
    // sem deposito acima e so ativa o plano (sem creditar de novo).
    const planoAnual = dep.category === 'annual_plan' ? await ativarPlanoPorPagamentoAsaas(pool, asaasId) : null;
    if (planoAnual?.erro) return res.status(500).json({ error: 'retry' });

    return res.json({ received: true, credited: Number(dep.netAmount) / 100 });
  } catch (err: any) {
    log.warn('asaas-webhook', 'Erro no webhook', { error: err.message });
    return res.status(500).json({ error: err.message });
  }
});

// ─── Webhook Resend — bounce/complaint/delivery dos emails transacionais ───
// Verificação de assinatura via Svix (padrão usado pelo Resend). Corpo RAW
// obrigatório (igual Stripe) — a verificação é sobre os bytes exatos, não
// sobre o JSON já parseado.
app.post('/api/webhook/resend', express.raw({ type: 'application/json' }), async (req: Request, res: Response) => {
  const webhookSecret = process.env.RESEND_WEBHOOK_SECRET;

  let event: any;
  try {
    if (webhookSecret) {
      const wh = new SvixWebhook(webhookSecret);
      event = wh.verify(req.body, {
        'svix-id':        req.headers['svix-id'] as string,
        'svix-timestamp': req.headers['svix-timestamp'] as string,
        'svix-signature': req.headers['svix-signature'] as string,
      });
    } else {
      log.warn('resend-webhook', 'RESEND_WEBHOOK_SECRET não configurado — aceitando sem validação (dev)');
      event = JSON.parse(req.body.toString());
    }
  } catch (err: any) {
    log.warn('resend-webhook', `Assinatura inválida — requisição rejeitada: ${err.message}`);
    return res.status(400).json({ error: 'Invalid signature' });
  }

  try {
    const type = event?.type as string;
    const data = event?.data || {};
    const to   = Array.isArray(data.to) ? data.to[0] : data.to;

    log.info('resend-webhook', `Evento recebido: ${type}`, { to, email_id: data.email_id, subject: data.subject });

    // Bounce e complaint são os únicos que exigem ação/visibilidade real —
    // os demais (sent/delivered/opened/clicked/delivery_delayed) só logam.
    if (type === 'email.bounced' || type === 'email.complained') {
      const { errorLog } = await import('../errorTelemetry.js');
      const isComplaint = type === 'email.complained';
      errorLog[isComplaint ? 'warn' : 'error'](
        'email',
        isComplaint ? 'EMAIL_COMPLAINED' : 'EMAIL_BOUNCED',
        `Email ${isComplaint ? 'marcado como spam' : 'retornou (bounce)'}: ${to || 'destinatário desconhecido'} — assunto: "${data.subject || '?'}"`,
        { extra: { to, subject: data.subject, email_id: data.email_id, bounce_type: data.bounce?.type } },
      );
    }

    // ── email.received (inbound) — alguém mandou email pra caixa do admin ──
    // Payload do webhook só traz metadados; o corpo é buscado à parte via
    // REST direto (não via SDK, porque a versão do resend instalada aqui
    // não tem os métodos .emails.receiving.* — evita bump de major version
    // só por causa disso, que arriscaria quebrar os 8 emails já em produção).
    if (type === 'email.received' && data.email_id && process.env.RESEND_API_KEY) {
      const pool = await getPool();
      if (pool) {
        try {
          const jaExiste = await pool.query(
            `SELECT id FROM inbox_messages WHERE "resendEmailId" = $1`,
            [data.email_id]
          );
          if (jaExiste.rows.length === 0) {
            const emailRes = await fetch(`https://api.resend.com/emails/receiving/${data.email_id}`, {
              headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
              signal: AbortSignal.timeout(8000),
            });
            const email: any = await emailRes.json();
            if (!email.error) {
              const attachments = Array.isArray(email.attachments) && email.attachments.length > 0
                ? email.attachments.map((a: any) => ({
                    id: a.id, filename: a.filename || "arquivo",
                    size: a.size, contentType: a.content_type,
                  }))
                : null;
              await pool.query(
                `INSERT INTO inbox_messages
                   ("resendEmailId", "fromAddress", "toAddress", subject, "bodyText", "bodyHtml", attachments)
                 VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
                [
                  data.email_id,
                  email.from || "desconhecido",
                  Array.isArray(email.to) ? email.to.join(", ") : String(email.to || ""),
                  email.subject || "(sem assunto)",
                  email.text || null,
                  email.html || null,
                  JSON.stringify(attachments),
                ]
              );
              log.info('resend-webhook', 'Email inbound salvo na caixa do admin', { from: email.from, subject: email.subject });
            } else {
              log.warn('resend-webhook', 'Falha ao buscar corpo do email inbound', { error: email.error });
            }
          }
        } catch (inboundErr: any) {
          log.warn('resend-webhook', 'Erro ao processar email inbound (não crítico)', { error: inboundErr.message?.slice(0, 80) });
        }
      }
    }

    res.status(200).json({ received: true });
  } catch (err: any) {
    log.warn('resend-webhook', `Erro ao processar evento (não crítico)`, { error: err.message?.slice(0, 80) });
    // Sempre 200 — evita que o Resend reenvie o mesmo evento em loop
    res.status(200).json({ received: true });
  }
});

// ─── tRPC ─────────────────────────────────────────────────
app.use(
  '/api/trpc',
  createExpressMiddleware({
    router: appRouter,
    createContext,
    onError({ error, path }: { error: any; path: string | undefined }) {
      log.error('trpc', `[${path}] ${error.message}`);
      // Persiste erros críticos no banco para o admin ver
      setImmediate(async () => {
        try {
          if (error.code === "INTERNAL_SERVER_ERROR" || error.code === "TIMEOUT") {
            const { errorLog } = await import("../errorTelemetry.js");
            const area = path?.includes("publish")    ? "meta_publish" as const
                       : path?.includes("campaign")   ? "campaign_gen" as const
                       : path?.includes("competitor") ? "competitor"   as const
                       : path?.includes("image") || path?.includes("video") ? "image_gen" as const
                       : "general" as const;
            errorLog.error(area, error.code || "TRPC_ERROR", error.message?.slice(0, 300) || "tRPC error", {
              endpoint: path,
            });
          }
        } catch {}
      });
    },
  })
);



// ─── /api/auth/me — REST endpoint para useAuth hook ───────
// ─── Verificação de email via link ───────────────────────────────────────
app.get('/api/auth/verify-email', async (req: Request, res: Response) => {
  const token = req.query.token as string;
  if (!token || token.length < 32) {
    return res.status(400).json({ success: false, error: 'Token inválido ou ausente.' });
  }
  try {
    const pool = await getPool();
    if (!pool) return res.status(500).json({ success: false, error: 'DB indisponível.' });

    const user = await db.verifyEmailToken(token);
    if (!user) {
      return res.status(400).json({ success: false, error: 'Token inválido ou já utilizado. Solicite um novo link.' });
    }

    log.info('auth', 'Email verificado com sucesso', { userId: (user as any).id, email: (user as any).email });
    return res.json({ success: true, email: (user as any).email });
  } catch (err: any) {
    log.error('auth', 'Erro ao verificar email', { error: err?.message });
    return res.status(500).json({ success: false, error: 'Erro interno. Tente novamente.' });
  }
});

// ─── Reenviar email de verificação ───────────────────────────────────────
app.post('/api/auth/resend-verification', async (req: Request, res: Response) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ success: false, error: 'Email obrigatório.' });
  try {
    const user = await db.getUserByEmail(email);
    if (!user) return res.json({ success: true }); // silencioso por segurança

    if ((user as any).emailVerified) {
      return res.json({ success: true, alreadyVerified: true });
    }

    const verifyToken = await db.createEmailVerificationToken((user as any).id);
    const { sendVerificationEmail } = await import('../email');
    await sendVerificationEmail((user as any).email, (user as any).name ?? 'Usuário', verifyToken);
    log.info('auth', 'Email de verificação reenviado', { email });
    return res.json({ success: true });
  } catch (err: any) {
    log.error('auth', 'Erro ao reenviar verificação', { error: err?.message });
    return res.status(500).json({ success: false, error: 'Erro ao reenviar.' });
  }
});

app.post('/api/auth/logout', encerrarSessao);

app.get('/api/auth/me', async (req: Request, res: Response) => {
  try {
    const token = (req as any).cookies?.token;
    if (!token) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const { jwtVerify } = await import('jose');
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload } = await jwtVerify(token, secret);
    const { getUserById } = await import('../db.js');
    const user = await getUserById(payload.userId as number);
    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }
    const { passwordHash, ...safeUser } = user as any;
    return res.json(safeUser);
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
});

// ─── Serve frontend estático (SPA) ────────────────────────
const distPath = path.join(__dirname, '../../dist/public');

// ── Rotas estáticas para crawlers (Google, Meta) — sem necessidade de JS ──
// Servidas ANTES do express.static para garantir prioridade
const PRIVACY_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="Politica de Privacidade da MECProAI — MECPro Tecnologia Ltda, CNPJ 13.122.473/0001-03">
  <title>Politica de Privacidade — MECProAI</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 860px; margin: 0 auto; padding: 40px 24px; color: #334155; background: #f8fafc; }
    h1 { color: #0f172a; font-size: 28px; margin-bottom: 8px; }
    h2 { color: #0f172a; font-size: 18px; margin-top: 32px; margin-bottom: 8px; border-left: 4px solid #1d4ed8; padding-left: 12px; }
    p { line-height: 1.7; margin: 8px 0; }
    .header { background: #0f172a; color: white; padding: 32px; border-radius: 12px; margin-bottom: 32px; }
    .header p { color: rgba(255,255,255,0.7); margin: 4px 0 0; font-size: 14px; }
    .info-box { background: white; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px 20px; margin-bottom: 24px; display: flex; flex-wrap: wrap; gap: 20px; }
    .info-item label { font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase; display: block; margin-bottom: 2px; }
    .info-item span { font-size: 13px; font-weight: 600; color: #0f172a; }
    .section { background: white; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; margin-bottom: 16px; }
    .footer { text-align: center; margin-top: 32px; padding: 20px; background: white; border-radius: 10px; border: 1px solid #e2e8f0; }
    .footer a { color: #1d4ed8; text-decoration: none; margin: 0 8px; font-size: 13px; }
    a { color: #1d4ed8; }
  </style>
</head>
<body>
  <div class="header">
    <h1>Politica de Privacidade</h1>
    <p>Ultima atualizacao: 07 de abril de 2026 &middot; MECPro Tecnologia Ltda &middot; CNPJ 13.122.473/0001-03</p>
  </div>

  <div class="info-box">
    <div class="info-item"><label>Razao Social</label><span>MECPro Tecnologia Ltda</span></div>
    <div class="info-item"><label>CNPJ</label><span>13.122.473/0001-03</span></div>
    <div class="info-item"><label>Endereco</label><span>Rua Jose Damasio Duarte, 46 &mdash; Barra, Balneario Camboriu, SC</span></div>
    <div class="info-item"><label>E-mail DPO</label><span>contato@mecproai.com</span></div>
    <div class="info-item"><label>Site</label><span>www.mecproai.com</span></div>
  </div>

  <div class="section">
    <h2>1. Introducao e Controlador dos Dados</h2>
    <p>A MECPro Tecnologia Ltda, desenvolvedora do aplicativo MECProAI, inscrita no CNPJ 13.122.473/0001-03, com sede na Rua Jose Damasio Duarte, 46, Barra, Balneario Camboriu &mdash; SC, CEP 88330-000, e a controladora dos dados pessoais coletados por meio do aplicativo MECProAI (www.mecproai.com), disponivel como plataforma web.</p>
    <p>Esta Politica descreve como coletamos, usamos, armazenamos e protegemos seus dados, em conformidade com a LGPD (Lei n 13.709/2018) e o GDPR.</p>
  </div>

  <div class="section">
    <h2>2. Dados Coletados</h2>
    <p>Coletamos: nome completo, e-mail e dados da empresa (fornecidos no cadastro); tokens de acesso OAuth 2.0 para Meta Ads, Google Ads e TikTok Ads (fornecidos pelo usuario); endereco IP, logs de acesso e cookies tecnicos essenciais.</p>
  </div>

  <div class="section">
    <h2>3. Finalidade do Tratamento</h2>
    <p>O aplicativo MECProAI utiliza seus dados para: prestacao dos servicos contratados (criacao e gestao de campanhas de marketing via IA); integracao com APIs de terceiros (Meta Ads API, Google Ads API, TikTok Ads API) em nome do usuario autenticado via OAuth 2.0; geracao de relatorios de performance; melhoria continua do aplicativo MECProAI; comunicacoes sobre o servico.</p>
  </div>

  <div class="section">
    <h2>4. Base Legal (LGPD)</h2>
    <p>Execucao de contrato (Art. 7, V); Legitimo interesse (Art. 7, IX); Consentimento (Art. 7, I); Cumprimento de obrigacao legal (Art. 7, II).</p>
  </div>

  <div class="section">
    <h2>5. Integracao com APIs de Terceiros</h2>
    <p>A MECProAI integra-se com Meta Ads API, Google Ads API e TikTok Ads API mediante autorizacao expressa do usuario via OAuth 2.0. Os dados de campanha sao processados em nome e sob controle do usuario. Nao compartilhamos dados entre clientes. Todo acesso e feito exclusivamente em nome do cliente autenticado.</p>
    <p>O uso das APIs esta sujeito aos termos de cada plataforma: <a href="https://developers.facebook.com/devpolicy">Meta Business Tools Terms</a> | <a href="https://developers.google.com/google-ads/api/terms">Google Ads API Terms</a>.</p>
  </div>

  <div class="section">
    <h2>6. Compartilhamento de Dados</h2>
    <p>Nao vendemos seus dados. Compartilhamos apenas com: plataformas de anuncios autorizadas pelo usuario; provedores de hospedagem (Render.com) e IA (Google Gemini); autoridades competentes quando exigido por lei.</p>
  </div>

  <div class="section">
    <h2>7. Transferencia Internacional</h2>
    <p>Dados processados em servidores nos EUA (Render.com, Google Cloud), com base em clausulas contratuais padrao reconhecidas pela ANPD e GDPR.</p>
  </div>

  <div class="section">
    <h2>8. Seguranca</h2>
    <p>Criptografia em transito (HTTPS/TLS 1.3) e em repouso; tokens OAuth armazenados de forma criptografada; autenticacao JWT; controle de acesso por funcao (RBAC); logs de auditoria.</p>
  </div>

  <div class="section">
    <h2>9. Seus Direitos (LGPD/GDPR)</h2>
    <p>Voce tem direito a: acesso, correcao, portabilidade, eliminacao e oposicao ao tratamento de seus dados. Para exercer seus direitos: <strong>contato@mecproai.com</strong>. Respondemos em ate 15 dias uteis.</p>
  </div>

  <div class="section">
    <h2>10. Encarregado de Dados (DPO)</h2>
    <p>Michel Leal de Oliveira &mdash; contato@mecproai.com &mdash; Rua Jose Damasio Duarte, 46, Barra, Balneario Camboriu &mdash; SC, CEP 88330-000, Brasil.</p>
  </div>

  <div class="section">
    <h2>11. Contato e Reclamacoes</h2>
    <p>E-mail: contato@mecproai.com | Site: www.mecproai.com/contact | ANPD: www.gov.br/anpd</p>
  </div>

  <div class="footer">
    <p style="color:#94a3b8;font-size:13px;margin:0 0 8px">MECPro Tecnologia Ltda &middot; CNPJ 13.122.473/0001-03</p>
    <a href="/terms">Termos de Uso</a>
    <a href="/about">Sobre nos</a>
    <a href="/contact">Contato</a>
  </div>
</body>
</html>`;
const TERMS_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="Termos de Uso da MECProAI — MECPro Tecnologia Ltda, CNPJ 13.122.473/0001-03">
  <title>Termos de Uso — MECProAI</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 860px; margin: 0 auto; padding: 40px 24px; color: #334155; background: #f8fafc; }
    h1 { color: #0f172a; font-size: 28px; margin-bottom: 8px; }
    h2 { color: #0f172a; font-size: 18px; margin-top: 32px; margin-bottom: 8px; border-left: 4px solid #064e3b; padding-left: 12px; }
    p { line-height: 1.7; margin: 8px 0; }
    .header { background: #064e3b; color: white; padding: 32px; border-radius: 12px; margin-bottom: 32px; }
    .header p { color: rgba(255,255,255,0.7); margin: 4px 0 0; font-size: 14px; }
    .info-box { background: white; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px 20px; margin-bottom: 24px; display: flex; flex-wrap: wrap; gap: 20px; }
    .info-item label { font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase; display: block; margin-bottom: 2px; }
    .info-item span { font-size: 13px; font-weight: 600; color: #0f172a; }
    .section { background: white; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; margin-bottom: 16px; }
    .footer { text-align: center; margin-top: 32px; padding: 20px; background: white; border-radius: 10px; border: 1px solid #e2e8f0; }
    .footer a { color: #1d4ed8; text-decoration: none; margin: 0 8px; font-size: 13px; }
    a { color: #1d4ed8; }
  </style>
</head>
<body>
  <div class="header">
    <h1>Termos de Uso</h1>
    <p>Ultima atualizacao: 07 de abril de 2026 &middot; MECPro Tecnologia Ltda &middot; CNPJ 13.122.473/0001-03</p>
  </div>

  <div class="info-box">
    <div class="info-item"><label>Razao Social</label><span>MECPro Tecnologia Ltda</span></div>
    <div class="info-item"><label>CNPJ</label><span>13.122.473/0001-03</span></div>
    <div class="info-item"><label>Endereco</label><span>Rua Jose Damasio Duarte, 46 &mdash; Barra, Balneario Camboriu, SC</span></div>
    <div class="info-item"><label>E-mail</label><span>contato@mecproai.com</span></div>
    <div class="info-item"><label>Site</label><span>www.mecproai.com</span></div>
  </div>

  <div class="section">
    <h2>1. Aceitacao dos Termos</h2>
    <p>Ao acessar ou utilizar o aplicativo MECProAI (www.mecproai.com), voce concorda com estes Termos de Uso. O aplicativo MECProAI e desenvolvido e operado pela MECPro Tecnologia Ltda (CNPJ 13.122.473/0001-03). A MECPro Tecnologia Ltda, inscrita no CNPJ 13.122.473/0001-03, com sede na Rua Jose Damasio Duarte, 46, Barra, Balneario Camboriu &mdash; SC, CEP 88330-000, e a prestadora dos servicos.</p>
  </div>

  <div class="section">
    <h2>2. Descricao dos Servicos</h2>
    <p>A MECProAI e uma plataforma SaaS de marketing digital com inteligencia artificial que oferece: geracao automatica de campanhas via IA; analise de concorrentes; integracao com Meta Ads API, Google Ads API e TikTok Ads API para criacao e publicacao de campanhas em nome do usuario autenticado via OAuth 2.0; relatorios de performance; Academy com cursos de marketing digital.</p>
  </div>

  <div class="section">
    <h2>3. Integracao com APIs de Terceiros</h2>
    <p>Ao conectar suas contas de anuncios, voce autoriza a MECProAI a criar, editar e publicar campanhas em seu nome via API oficial. Os tokens de acesso sao armazenados de forma criptografada e utilizados exclusivamente para os servicos contratados. O uso esta sujeito aos termos de cada plataforma:</p>
    <p><a href="https://developers.facebook.com/devpolicy">Meta Business Tools Terms</a> | <a href="https://developers.google.com/google-ads/api/terms">Google Ads API Terms</a> | <a href="https://ads.tiktok.com/marketing_api/terms">TikTok Ads API Terms</a></p>
  </div>

  <div class="section">
    <h2>4. Planos e Pagamentos</h2>
    <p>Free (gratuito) | Basic R$ 97/mes | Premium R$ 197/mes | VIP R$ 397/mes. Cobranças mensais antecipadas. Cancelamento a qualquer momento com acesso ate fim do periodo pago.</p>
  </div>

  <div class="section">
    <h2>5. Uso Aceitavel</h2>
    <p>Proibido: criar campanhas com conteudo ilegal ou fraudulento; violar politicas das plataformas de anuncios; tentar acessar dados de outros usuarios; fazer engenharia reversa da plataforma; revender acesso as APIs integradas sem autorizacao.</p>
  </div>

  <div class="section">
    <h2>6. Propriedade Intelectual</h2>
    <p>Todo o codigo, design, algoritmos e marcas da MECProAI sao propriedade exclusiva da MECPro Tecnologia Ltda. Os dados e criativos criados pelo usuario permanecem de sua propriedade.</p>
  </div>

  <div class="section">
    <h2>7. Limitacao de Responsabilidade</h2>
    <p>A MECProAI nao se responsabiliza por resultados especificos de campanhas, decisoes de aprovacao das plataformas de anuncios, ou alteracoes nas APIs de terceiros. Nossa responsabilidade esta limitada ao valor pago no mes do evento.</p>
  </div>

  <div class="section">
    <h2>8. Lei Aplicavel e Foro</h2>
    <p>Regidos pelas leis do Brasil. Foro eleito: Comarca de Balneario Camboriu &mdash; SC. Para usuarios na UE, aplicam-se adicionalmente as disposicoes do GDPR.</p>
  </div>

  <div class="section">
    <h2>9. Contato</h2>
    <p>E-mail: contato@mecproai.com | Endereco: Rua Jose Damasio Duarte, 46, Barra, Balneario Camboriu &mdash; SC, CEP 88330-000 | Site: www.mecproai.com/contact</p>
  </div>

  <div class="footer">
    <p style="color:#94a3b8;font-size:13px;margin:0 0 8px">MECPro Tecnologia Ltda &middot; CNPJ 13.122.473/0001-03</p>
    <a href="/privacy">Politica de Privacidade</a>
    <a href="/about">Sobre nos</a>
    <a href="/contact">Contato</a>
  </div>
</body>
</html>`;

app.get('/privacy', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(PRIVACY_HTML);
});

app.get('/terms', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(TERMS_HTML);
});

// Bloqueia acesso público aos arquivos .map (sourcemap "hidden" no build —
// gerados pra decodificar stack trace depois, nunca pra servir ao navegador
// do usuário). Camada extra de segurança além de "hidden" já não referenciar
// o arquivo no bundle — nada aqui deveria alcançar isso na prática.
app.use((req, res, next) => {
  if (req.path.endsWith(".map")) return res.status(404).end();
  next();
});

app.use(express.static(distPath));

// SPA fallback – qualquer rota não-API retorna index.html
// Injeta meta tags de verificação dinamicamente (garante crawlers server-side)
app.get('*', async (_req, res) => {
  const indexPath = path.join(distPath, 'index.html');
  try {
    const { readFileSync } = await import('fs');
    let html = readFileSync(indexPath, 'utf-8');
    // Token por rota — normaliza path removendo barra final
    const reqPath = _req.path.replace(/\/+$/, "") || "/";
    const tiktokTokens: Record<string, string> = {
      "/terms":   "zTsqZWGhZ2bPFYKUDJzomWXrYqy4rJqr",
      "/privacy": "SUcXocJEDSh67LwL4H5D1SGRIESRzrnH",
      "/":        "GmTH14mA1YdrvwoTJJyJeSzROidi1LnE",
    };
    const token = tiktokTokens[reqPath] ?? "6NnqTEV8nGoeLT605bmpOKtPvtGE7oSh";

    // Remove meta tags TikTok existentes e injeta todas
    html = html.replace(/<meta name="tiktok-developers-site-verification"[^>]*\/?>\n?/g, "");
    // Injeta o token específico da rota + todos os outros como fallback
    const allTokens = [
      token,
      "GmTH14mA1YdrvwoTJJyJeSzROidi1LnE",
      "zTsqZWGhZ2bPFYKUDJzomWXrYqy4rJqr",
      "SUcXocJEDSh67LwL4H5D1SGRIESRzrnH",
    ].filter((t, i, arr) => arr.indexOf(t) === i); // deduplica

    const metaTags = allTokens
      .map(t => `<meta name="tiktok-developers-site-verification" content="${t}" />`)
      .join("\n    ");

    html = html.replace(
      '<meta name="robots"',
      metaTags + "\n    <meta name=\"robots\""
    );
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch {
    res.sendFile(indexPath);
  }
});

// ─── Error handler ────────────────────────────────────────
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (process.env.SENTRY_DSN) Sentry.captureException(err);
  log.error('express', err.stack || err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// ─── Start ────────────────────────────────────────────────
async function main() {
  try {
    await runMigrations();
    const { startCampaignImageWorker } = await import('../campaignImageJobs');
    startCampaignImageWorker();
  await loadLLMModeFromDB();      // Carrega modo LLM (Gemini/Groq) salvo pelo admin
  await loadCopyEngineFromDB();   // Carrega copy engine (gemini/groq/ml_first) salvo pelo admin
    log.info('migrations', '✅ Migrations applied successfully');
  } catch (err: any) {
    log.warn('migrations', `⚠️  Migration warning (server still starting): ${err.message}`);
  }

  const PORT = parseInt(process.env.PORT || '10000', 10);
  app.listen(PORT, '0.0.0.0', () => {
    log.info('server', `🚀 MECPro running on port ${PORT}`);
    console.log(`[SERVER] 🚀 MECPro running on port ${PORT}`);
    const mem = process.memoryUsage();
    console.log(`[SERVER] RAM usada: ${Math.round(mem.rss / 1024 / 1024)}MB RSS, ${Math.round(mem.heapUsed / 1024 / 1024)}MB Heap`);
  });

  // ── Cron: renovar tokens Meta que expiram em menos de 7 dias ─────────────
  // Roda a cada 6 horas — tokens Meta duram 60 dias, renovação tem janela ampla
  async function refreshExpiringMetaTokens() {
    try {
      const { getDb } = await import('../db.js');
      const { eq, and, lt, isNotNull } = await import('drizzle-orm');
      const { apiIntegrations } = await import('../schema.js');

      const drz = await getDb();
      if (!drz) return;

      const sevenDaysFromNow = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      // Busca integrações Meta com appId + appSecret + token expirando em 7 dias
      // conexoes:legado-permitido — manutenção dos próprios tokens antigos; conexões de projeto não passam aqui.
      const expiring = await drz.select().from(apiIntegrations).where(
        and(
          eq(apiIntegrations.provider, 'meta'),
          eq(apiIntegrations.isActive, 1),
          isNotNull(apiIntegrations.appId),
          isNotNull(apiIntegrations.appSecret),
        )
      );

      let renewed = 0;
      for (const integ of expiring) {
        const expiresAt = (integ as any).tokenExpiresAt;
        if (!expiresAt || new Date(expiresAt) > sevenDaysFromNow) continue;

        const shortToken = (integ as any).accessToken;
        const appId      = (integ as any).appId;
        const appSecret  = (integ as any).appSecret;
        if (!shortToken || !appId || !appSecret) continue;

        try {
          const url = `https://graph.facebook.com/v19.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${appId}&client_secret=${appSecret}&fb_exchange_token=${shortToken}`;
          const res  = await fetch(url);
          const data: any = await res.json();

          if (data.access_token) {
            const expiresIn      = data.expires_in || 5184000;
            const tokenExpiresAt = new Date(Date.now() + expiresIn * 1000);
            await drz.update(apiIntegrations)
              .set({ accessToken: data.access_token, tokenExpiresAt, updatedAt: new Date() } as any)
              .where(eq(apiIntegrations.id, integ.id));
            renewed++;
            log.info('auth', `Token Meta renovado automaticamente`, { userId: integ.userId, expiresAt: tokenExpiresAt.toISOString() });
          }
        } catch (e: any) {
          log.warn('auth', `Falha ao renovar token Meta`, { userId: integ.userId, error: e.message });
        }
      }

      if (renewed > 0) log.info('auth', `Cron: ${renewed} token(s) Meta renovados`);
    } catch (e: any) {
      log.warn('auth', 'Cron refresh token erro', { error: e.message });
    }
  }

  // ── Cron: verificar recargas manuais pendentes ───────────────────────────
  // Roda a cada 30 minutos
  // - Envia lembrete após 2h sem confirmação (uma vez)
  // - Cancela e devolve saldo após 24h sem confirmação
  async function checkPendingRecharges() {
    try {
      const pool = await getPool();
      if (!pool) return;

      const now = new Date();

      // Busca recargas tipo 'guide_generated' com status 'pending' e com plataforma
      // (registradas quando o usuário gera o guia via confirmRecharge ou generateRechargeGuide)
      const pendingRes = await pool.query(`
        SELECT
          mb.id, mb."userId", mb.amount, mb.platform, mb."createdAt",
          mb."reminderSentAt", mb."cancelledAt",
          u.email, u.name,
          EXTRACT(EPOCH FROM (NOW() - mb."createdAt")) / 3600 AS hours_pending
        FROM media_budget mb
        JOIN users u ON u.id = mb."userId"
        WHERE mb.status = 'pending'
          AND mb.type    = 'spend'
          AND mb.method  = 'guide'
          AND mb."cancelledAt" IS NULL
        ORDER BY mb."createdAt" ASC
      `);

      for (const row of pendingRes.rows) {
        const hoursPending = Number(row.hours_pending);
        const amountFmt    = (Number(row.amount) / 100).toFixed(2);

        // 1. Cancelamento automático após 24h
        if (hoursPending >= 24) {
          // Devolve o saldo
          await pool.query(`
            INSERT INTO media_balance ("userId", balance, "totalDeposited", "totalFees")
            VALUES ($1, $2, 0, 0)
            ON CONFLICT ("userId") DO UPDATE SET
              balance = media_balance.balance + $2,
              "updatedAt" = NOW()
          `, [row.userId, row.amount]);

          // Marca como cancelado
          await pool.query(`
            UPDATE media_budget
            SET status = 'cancelled', "cancelledAt" = NOW(), "updatedAt" = NOW()
            WHERE id = $1
          `, [row.id]);

          log.info('recharge-cron', 'Recarga cancelada após 24h — saldo devolvido', {
            userId: row.userId, budgetId: row.id, amount: amountFmt, platform: row.platform,
          });

          // Envia email de cancelamento
          try {
            const { sendRechargeCancelledEmail } = await import('../email.js');
            await sendRechargeCancelledEmail(
              row.email, row.name || 'Usuário',
              row.platform || 'plataforma', amountFmt,
            );
          } catch (emailErr: any) {
            log.warn('recharge-cron', 'Email cancelamento falhou', { error: emailErr.message });
          }
          continue;
        }

        // 2. Lembrete após 2h (apenas uma vez)
        if (hoursPending >= 2 && !row.reminderSentAt) {
          const confirmUrl = `${process.env.APP_URL || 'https://www.mecproai.com'}/financeiro`;

          try {
            const { sendRechargeReminderEmail } = await import('../email.js');
            await sendRechargeReminderEmail(
              row.email, row.name || 'Usuário',
              row.platform || 'plataforma', amountFmt,
              confirmUrl, Math.floor(hoursPending),
            );

            // Marca que lembrete foi enviado
            await pool.query(`
              UPDATE media_budget SET "reminderSentAt" = NOW(), "updatedAt" = NOW() WHERE id = $1
            `, [row.id]);

            log.info('recharge-cron', 'Lembrete de recarga enviado', {
              userId: row.userId, budgetId: row.id, platform: row.platform,
              hoursPending: Math.floor(hoursPending),
            });
          } catch (emailErr: any) {
            log.warn('recharge-cron', 'Email lembrete falhou', { error: emailErr.message });
          }
        }
      }

      if (pendingRes.rows.length > 0) {
        log.info('recharge-cron', `Verificação concluída: ${pendingRes.rows.length} recarga(s) pendente(s)`, {
          cancelled: pendingRes.rows.filter(r => Number(r.hours_pending) >= 24).length,
          reminded:  pendingRes.rows.filter(r => Number(r.hours_pending) >= 2 && !r.reminderSentAt).length,
        });
      }
    } catch (err: any) {
      log.error('recharge-cron', 'Erro no cron de recargas', { error: err.message });
    }
  }

  // Executa imediatamente e depois a cada 30 minutos
  checkPendingRecharges();
  setInterval(checkPendingRecharges, 30 * 60 * 1000);

  // ── checkPausedCampaigns: alerta quando campanha para de rodar na Meta ──
  // Motivado por incidente real (30/07): 5 campanhas de clientes pausaram
  // por falta de crédito sem NINGUÉM saber, descoberto só por acaso
  // debugando outra coisa. Isolado e não-crítico: falha aqui nunca afeta
  // nada além de si mesmo.
  async function checkPausedCampaigns() {
    try {
      const pool = await getPool();
      if (!pool) return;

      // Mesma elegibilidade do autoSyncMLMetrics — todas, não só as ainda
      // não notificadas, porque também precisamos detectar quem VOLTOU a
      // ficar ativo (pra resetar o debounce e poder alertar de novo no futuro)
      const camps = await pool.query(`
        SELECT c.id, c."metaCampaignId", c.name, c."pauseNotifiedAt", p."userId", c."projectId"
        FROM campaigns c
        JOIN projects p ON p.id = c."projectId"
        WHERE c."metaCampaignId" IS NOT NULL
          AND c."publishStatus" = 'success'
          AND c."publishedAt" > NOW() - INTERVAL '90 days'
        ORDER BY c."publishedAt" DESC
        LIMIT 100
      `).catch(() => ({ rows: [] }));
      if (camps.rows.length === 0) return;

      const byUser: Record<number, any[]> = {};
      for (const c of camps.rows) (byUser[c.userId] ||= []).push(c);

      for (const [userIdStr, userCamps] of Object.entries(byUser)) {
        const userId = Number(userIdStr);
        try {
          // Token por campanha: conexão do projeto dela, senão a do usuário (resolvedor único).
          const { criarResolvedorMetaPorProjeto } = await import('../connections/resolver.js');
          const integracaoDoProjeto = criarResolvedorMetaPorProjeto(userId);

          const newlyPaused: { name: string; status: string }[] = [];
          const backToActiveIds: number[] = [];
          let activeCount = 0;

          for (const camp of userCamps) {
            try {
              const token = ((await integracaoDoProjeto(camp.projectId)) as any)?.accessToken as string | undefined;
              if (!token) continue;
              const res = await fetch(
                `https://graph.facebook.com/v21.0/${camp.metaCampaignId}?fields=effective_status&access_token=${token}`,
                { signal: AbortSignal.timeout(8000) }
              );
              const data: any = await res.json();
              if (data.error) continue;
              const status = data.effective_status as string;
              const isActive = status === "ACTIVE";
              if (isActive) activeCount++;

              if (!isActive && !camp.pauseNotifiedAt) {
                // Nova pausa detectada, ainda não avisamos
                newlyPaused.push({ name: camp.name, status });
                await pool.query(`UPDATE campaigns SET "pauseNotifiedAt" = NOW() WHERE id = $1`, [camp.id]);
              } else if (isActive && camp.pauseNotifiedAt) {
                // Voltou a rodar — reseta pra poder alertar de novo numa pausa futura
                backToActiveIds.push(camp.id);
              }
            } catch { /* campanha individual — continue */ }
          }

          if (backToActiveIds.length > 0) {
            await pool.query(
              `UPDATE campaigns SET "pauseNotifiedAt" = NULL WHERE id = ANY($1::int[])`,
              [backToActiveIds]
            ).catch(() => {});
          }

          // Busca saldo 1x, reusado tanto pelo email de pausa quanto pelo aviso proativo
          const balRow = await pool.query(
            `SELECT balance, "lowBalanceNotifiedAt" FROM media_balance WHERE "userId" = $1`,
            [userId]
          ).catch(() => ({ rows: [] }));
          const balanceCents = Number(balRow.rows[0]?.balance || 0);
          const lowBalanceNotifiedAt = balRow.rows[0]?.lowBalanceNotifiedAt;

          if (newlyPaused.length > 0) {
            const userRow = await pool.query(`SELECT email, name FROM users WHERE id = $1`, [userId]).catch(() => ({ rows: [] }));
            const user = userRow.rows[0];
            if (user?.email) {
              try {
                const { sendCampaignsPausedEmail } = await import('../email.js');
                await sendCampaignsPausedEmail(
                  user.email, user.name || "Usuário",
                  newlyPaused, balanceCents,
                );
                log.info("pause-alert", `Email de campanha(s) pausada(s) enviado`, { userId, count: newlyPaused.length });
              } catch (emailErr: any) {
                log.warn("pause-alert", "Falha ao enviar email de campanha pausada", { userId, error: emailErr.message?.slice(0, 80) });
              }
            }
          }

          // ── Aviso PROATIVO de saldo baixo — dispara ANTES de pausar, não depois ──
          const LOW_BALANCE_THRESHOLD_CENTS = 15000; // R$150 (~2-3 dias de fôlego pro mínimo viável de R$675/mês)
          if (activeCount > 0 && balanceCents < LOW_BALANCE_THRESHOLD_CENTS && !lowBalanceNotifiedAt) {
            const userRow = await pool.query(`SELECT email, name FROM users WHERE id = $1`, [userId]).catch(() => ({ rows: [] }));
            const user = userRow.rows[0];
            if (user?.email) {
              try {
                const { sendLowBalanceWarningEmail } = await import('../email.js');
                await sendLowBalanceWarningEmail(user.email, user.name || "Usuário", balanceCents, activeCount);
                await pool.query(`UPDATE media_balance SET "lowBalanceNotifiedAt" = NOW() WHERE "userId" = $1`, [userId]).catch(() => {});
                log.info("pause-alert", "Email de saldo baixo (proativo) enviado", { userId, balanceCents });
              } catch (emailErr: any) {
                log.warn("pause-alert", "Falha ao enviar email de saldo baixo", { userId, error: emailErr.message?.slice(0, 80) });
              }
            }
          } else if (balanceCents >= LOW_BALANCE_THRESHOLD_CENTS && lowBalanceNotifiedAt) {
            // Saldo recuperado (recarga) — reseta pra poder avisar de novo numa queda futura
            await pool.query(`UPDATE media_balance SET "lowBalanceNotifiedAt" = NULL WHERE "userId" = $1`, [userId]).catch(() => {});
          }
        } catch { /* usuário individual — continue */ }
      }
    } catch (err: any) {
      log.warn("pause-alert", "Erro no check de campanhas pausadas", { error: err.message?.slice(0, 80) });
    }
  }

  // Primeira execução 15min após boot (dá tempo do resto do sistema estabilizar), depois a cada 2h
  setTimeout(() => {
    checkPausedCampaigns();
    setInterval(checkPausedCampaigns, 2 * 60 * 60 * 1000);
  }, 15 * 60 * 1000);

  // Executa imediatamente e depois a cada 6 horas
  refreshExpiringMetaTokens();
  setInterval(refreshExpiringMetaTokens, 6 * 60 * 60 * 1000);

  // Conexões por autorização: tentativas vencidas perdem o token cifrado; registros somem depois de 1 dia.
  const limparTentativasDeConexao = async () => {
    try {
      const { getPool } = await import('../db.js');
      const { CONNECTIONS_LIMPEZA_SQL } = await import('../connections/sql.js');
      const pool = await getPool();
      if (pool) await pool.query(CONNECTIONS_LIMPEZA_SQL);
    } catch (e: any) {
      if (e?.code !== '42P01') log.warn('conexoes', 'limpeza de tentativas falhou', { erro: String(e?.message || e).slice(0, 200) });
    }
  };
  limparTentativasDeConexao();
  setInterval(limparTentativasDeConexao, 60 * 60 * 1000);

  // ── Cron: Sincroniza métricas reais do Meta → fecha loop de aprendizado ML ──
  // Roda a cada 24h para todos os usuários com campanhas publicadas e token ativo
  async function autoSyncMLMetrics() {
    try {
      const pool = await getPool();
      if (!pool) return;
      // Busca usuários com campanhas publicadas e token Meta ativo
      const users = await pool.query(`
        SELECT DISTINCT p."userId"
        FROM campaigns c
        JOIN projects p ON p.id = c."projectId"
        WHERE c."metaCampaignId" IS NOT NULL
          AND c."publishStatus" = 'success'
          AND c."publishedAt" > NOW() - INTERVAL '90 days'
      `).catch(() => ({ rows: [] }));

      let totalSynced = 0;
      // 25s para a consulta diaria (`time_increment=1`), contra os 8s da
      // agregada. Ajustavel por env sem deploy; valor invalido cai no padrao.
      const TIMEOUT_INSIGHTS_DIARIO_MS = (() => {
        const n = Number(process.env.ML_CRON_INSIGHTS_TIMEOUT_MS);
        return Number.isFinite(n) && n >= 5_000 && n <= 120_000 ? Math.floor(n) : 25_000;
      })();
      let totalMetricsDaysSynced = 0;
      // Contadores para o log dizer POR QUE deu 0 linhas. Ver o log no fim.
      let metricasCampanhasConsideradas = 0;
      let metricasCampanhasComFalha = 0;
      for (const u of users.rows) {
        try {
          // Token por campanha: conexão do projeto dela, senão a do usuário (resolvedor único).
          const { criarResolvedorMetaPorProjeto } = await import('../connections/resolver.js');
          const integracaoDoProjeto = criarResolvedorMetaPorProjeto(Number(u.userId));

          // Campanahs publicadas deste usuário
          const camps = await pool.query(`
            SELECT c.id, c."metaCampaignId", c.platform, c.objective, c."projectId"
            FROM campaigns c JOIN projects p ON p.id = c."projectId"
            WHERE c."metaCampaignId" IS NOT NULL
              AND c."publishStatus" = 'success'
              AND p."userId" = $1
            ORDER BY c."publishedAt" DESC LIMIT 50
          `, [u.userId]);

          const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
          const today = new Date().toISOString().split("T")[0];

          for (const camp of camps.rows) {
            const token = ((await integracaoDoProjeto(camp.projectId)) as any)?.accessToken as string | undefined;
            if (!token) continue; // sem conexão Meta para este projeto: igual a antes (usuário sem token era pulado)
            try {
              const res = await fetch(
                `https://graph.facebook.com/v21.0/${camp.metaCampaignId}/insights` +
                `?fields=impressions,clicks,spend,ctr,cpm,cpc,actions` +
                `&time_range={"since":"${since}","until":"${today}"}` +
                `&access_token=${token}`,
                { signal: AbortSignal.timeout(8000) }
              );
              const data: any = await res.json();
              const ins = data.data?.[0];
              // ANTES: `if (!ins || data.error) continue;` pulava o loop
              // inteiro, incluindo o bloco de campaign_metrics diário logo
              // abaixo (tecnicamente um try/catch IRMÃO, mas `continue`
              // ainda salta pra próxima campanha antes de alcançá-lo) — a
              // mesma busca INDEPENDENTE (time_increment=1) podia trazer
              // linha mesmo quando o agregado sem time_increment não volta
              // nada. Corrigido: só a parte que DEPENDE do agregado
              // (ml_dataset) fica condicionada; o bloco diário roda sempre
              // (fix sessão 29, mesmo bug de server/_core/router.ts).
              if (ins && !data.error) {
              const ctr   = Number(ins.ctr   || 0);
              const cpc   = Number(ins.cpc   || 0);
              const spend = Number(ins.spend  || 0);
              const leads = Number((ins.actions || []).find((a: any) => a.action_type === "lead")?.value || 0);
              const cpl   = leads > 0 && spend > 0 ? spend / leads : 0;
              const isWinner = ctr >= 1.5 && spend >= 10 && (cpl === 0 || cpl <= 15);

              await pool.query(`
                UPDATE ml_dataset SET
                  real_ctr = $2, real_cpc = $3, real_cpl = $4, real_spend = $5,
                  label_ctr = $2, label_cpc = $3,
                  label_is_winner = CASE WHEN $6 THEN 1 ELSE label_is_winner END,
                  feedback_applied_at = NOW(), feedback_source = 'meta_api_cron'
                WHERE campaign_id = $1
              `, [camp.id, ctr, cpc, cpl, spend, isWinner]);

              totalSynced++;
              } // fecha if (ins && !data.error)
            } catch { /* individual campaign error — continue */ }

            // ── campaign_metrics diário (aditivo, isolado, não afeta o ml_dataset acima) ──
            // Mesmo padrão já validado em syncMetaCampaignMetrics (router.ts):
            // chamada SEPARADA com time_increment=1, try/catch próprio.
            metricasCampanhasConsideradas++;
            try {
              const AVG_CONVERSION_VALUE = 50;
              const dailyRes = await fetch(
                `https://graph.facebook.com/v21.0/${camp.metaCampaignId}/insights` +
                `?fields=impressions,clicks,spend,ctr,cpm,cpc,actions,action_values,reach,frequency` +
                `&time_range={"since":"${since}","until":"${today}"}` +
                `&time_increment=1` +
                `&access_token=${token}`,
                // Achado real (log 17/10): `campanha 586, "The operation was
                // aborted due to timeout"`, e o ciclo fechou com 0 linhas.
                //
                // Esta consulta usa `time_increment=1` sobre um intervalo de
                // datas — ela devolve uma linha por dia e e estritamente mais
                // pesada que a agregada acima, que roda com os mesmos 8s. O
                // orcamento mais apertado estava na consulta mais custosa.
                //
                // Isto e cron de fundo: ninguem espera a resposta. Um timeout
                // aqui perde o dia de metricas daquela campanha, que e a
                // entrada do laco de aprendizado. A assimetria manda esperar
                // mais: o custo de estender e o cron demorar, sem usuario
                // envolvido.
                { signal: AbortSignal.timeout(TIMEOUT_INSIGHTS_DIARIO_MS) }
              );
              const dailyData: any = await dailyRes.json();
              if (!dailyData.error && Array.isArray(dailyData.data)) {
                for (const day of dailyData.data) {
                  const dLeads     = (day.actions || []).find((a: any) => a.action_type === "lead")?.value || 0;
                  const dPurchases = (day.actions || []).find((a: any) => a.action_type === "purchase")?.value || 0;
                  const dPurchaseValue = Number((day.action_values || []).find((a: any) => a.action_type === "purchase")?.value || 0);
                  // Conversa de WhatsApp iniciada — mesmo sinal já lido no sync
                  // principal de router.ts (achado 03/09), faltava aqui também.
                  const dWaConversations = (day.actions || []).find(
                    (a: any) => a.action_type === "onsite_conversion.messaging_conversation_started_7d",
                  )?.value || 0;
                  const dSpend = Number(day.spend || 0);
                  const dRoas = dSpend > 0
                    ? (dPurchaseValue > 0 ? dPurchaseValue / dSpend : (Number(dPurchases) * AVG_CONVERSION_VALUE) / dSpend)
                    : 0;
                  await db.upsertCampaignMetricsDaily({
                    campaignId: camp.id,
                    date:       day.date_start,
                    impressions: Number(day.impressions || 0),
                    clicks:      Number(day.clicks || 0),
                    spend:       dSpend,
                    ctr:         Number(day.ctr || 0),
                    cpc:         Number(day.cpc || 0),
                    cpm:         Number(day.cpm || 0),
                    reach:       Number(day.reach || 0),
                    frequency:   Number(day.frequency || 0),
                    leads:       Number(dLeads),
                    purchases:   Number(dPurchases),
                    purchaseValue: dPurchaseValue,
                    roas:        dRoas,
                    waConversations: Number(dWaConversations),
                  });
                }
                totalMetricsDaysSynced += dailyData.data.length;
              }
            } catch (metricsErr: any) {
              metricasCampanhasComFalha++;
              log.warn("ml-cron", "Falha ao gravar campaign_metrics diário (não crítico)", {
                campaignId: camp.id, error: metricsErr?.message?.slice(0, 80),
              });
            }
          }
        } catch { /* user error — continue */ }
      }
      if (totalSynced > 0) {
        log.info("ml-cron", `✅ Auto-sync ML: ${totalSynced} campanhas atualizadas com métricas reais`);
      }
      if (totalMetricsDaysSynced > 0) {
        log.info("ml-cron", `✅ campaign_metrics: ${totalMetricsDaysSynced} linhas diárias gravadas`, {
          campanhasConsideradas: metricasCampanhasConsideradas, campanhasComFalha: metricasCampanhasComFalha,
        });
      } else {
        // "0 linhas" era a MESMA mensagem para duas situacoes opostas: nao
        // havia campanha publicada pra buscar (benigno), ou havia e todas
        // falharam (dado perdido). Mesma doenca do `visual_validator_unavailable`
        // de 03/10, que levou sete dias pra ser diagnosticada por isso.
        const porque = metricasCampanhasConsideradas === 0
          ? "nenhuma campanha com metaCampaignId para consultar"
          : metricasCampanhasComFalha >= metricasCampanhasConsideradas
            ? `todas as ${metricasCampanhasConsideradas} campanha(s) consultadas falharam`
            : `${metricasCampanhasConsideradas} campanha(s) consultadas nao retornaram dia nenhum`;
        log.info("ml-cron", `campaign_metrics: 0 linhas gravadas neste ciclo — ${porque}`, {
          campanhasConsideradas: metricasCampanhasConsideradas, campanhasComFalha: metricasCampanhasComFalha,
        });
      }
    } catch (err: any) {
      log.warn("ml-cron", "Erro no auto-sync ML", { error: err.message?.slice(0, 80) });
    }
  }

  // Primeira execução 5min após boot (antes era 2h — nunca acumulava dados)
  setTimeout(() => {
    autoSyncMLMetrics();
    setInterval(autoSyncMLMetrics, 24 * 60 * 60 * 1000);
  }, 5 * 60 * 1000);
  log.info("ml-cron", "Auto-sync ML agendado: primeira execução em 5min, depois a cada 24h");

  // ── Cron: Análise completa do histórico + winner_patterns automáticos ──────
  // Roda 3h após o boot (depois do sync Meta) e a cada 48h
  // Analisa todas as campanhas, extrai padrões vencedores e aprova automaticamente
  async function autoRunAnalysis() {
    try {
      log.info("ml-cron", "Iniciando análise automática do histórico de campanhas...");
      const { runAnalysisInternal } = await import("./adminIntelligenceRouter.js");
      const result = await runAnalysisInternal({ minScore: 60, limit: 300, autoApprove: true });
      log.info("ml-cron", `✅ Análise automática concluída`, {
        scored: result.scored,
        patternsExtracted: result.patternsExtracted,
        errors: result.errors,
      });
    } catch (err: any) {
      log.warn("ml-cron", "Erro na análise automática", { error: err.message?.slice(0, 80) });
    }
  }

  setTimeout(() => {
    autoRunAnalysis();
    setInterval(autoRunAnalysis, 48 * 60 * 60 * 1000); // a cada 48h
  }, 10 * 60 * 1000); // 10min após boot (sync Meta roda em 5min, análise logo depois)
  log.info("ml-cron", "Análise automática agendada: primeira execução em 10min, depois a cada 48h");
}

main().catch((err) => {
  console.error('[FATAL] main() failed:', err);
});

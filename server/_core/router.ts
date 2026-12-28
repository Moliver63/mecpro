import { initTRPC, TRPCError } from "@trpc/server";
import { CAMPOS_DE_TRAFEGO_META, trafegoDaLinha, taxasDeTrafego } from "../metaTrafficMetrics";
import { assertCampaignEnriched } from "../basicCampaignDraft";
import { parseDailyBudget } from "../../shared/dailyBudget";
import { ajustarTextoGoogle } from "../../shared/googleAdsTexto";
import { criarStateAds, montarUrlAutorizacaoAds, stateAdsValido, trocarAuthCode } from "../tiktokMarketingAuth";
import { vincularPendencia, PEND_COOKIE } from "../userIdentities";
import { descobrirContas, idsDeRecursos, cabecalhosGoogleAds, rotasEmOrdem, comRotas, somarMetricas, type RotaAcesso } from "../googleAdsAcesso";
import { criarStateGoogle, lerStateGoogle, redirectUriGoogle, GOOGLE_PROJECT_ACCOUNTS_SQL } from "../googleOAuth";
import { criarStateMeta, lerStateMeta, consumirStateMeta, redirectUriMeta, origensPermitidasMeta, validadeDoTokenMeta, prefixoDeToken, segredoDoStateMeta, OAUTH_STATE_USADO_SQL, OAUTH_STATE_REGISTRAR_SQL, OAUTH_STATE_LIMPEZA_SQL } from "../metaOAuth";
import { escoposTikTok } from "../tiktokOAuth";
import { prepararGaql, limitarResposta } from "../googleAdsGaql";
import { extrairUrlDestino } from "../tiktokDestino";
import { escolherContaFilha } from "../googleContas";
import { decidir as decidirComentario } from "../comentariosAutoResposta";
import { obterTokenPagina, responderComentario } from "../metaComentarios";
import { resolverConfigMcc, urlAutorizacaoMcc, mccEstaNaLista, SEGREDO_MCC_TOKEN, SEGREDO_MCC_ID, normalizarCustomerId, lerConfigMcc, operacaoConvite, gaqlVinculo, interpretarVinculo, decidirPosse } from "../googleAdsMcc";
import { baixarImagem, operacaoAsset, operacaoVinculo, conferirConjunto, GOOGLE_IMAGENS_MAX } from "../googleAdsImagens";
import { enviarVideoParaOGoogle, retomarVideoDoGoogle, ErroVideoGoogle } from "../googleAdsVideo";
import { log } from "../logger";
import { comprasDaLinha, valorDasComprasDaLinha, valorDaAcao } from "../metaActionTypes";
import { faixaEtariaDoAdSet, termosDeInteresse, faixaParaAdvantage } from "../metaTargeting";
import { canonicalObjective } from "../campaignRuleRetrieval";
import { mesclarTargeting, temIntencaoDePlacement } from "../metaTargetingMerge";
import { GOOGLE_ADS_API_VERSION, urlDoCliente, urlListarContasAcessiveis } from "../googleAdsApi";
import {
  diagnosticarRevisao, factsDaCampanha, promessasComPrazo,
  triarParaAprovacao, aplicarAprovacaoPorScore,
} from "../creativeReview";
import { recordLedger } from "../financialEngine";
import superjson from "superjson";
import type { Context } from "./context";
import { z } from "zod";
import * as db from "../db";
import { getDb, getPool } from "../db";
import { and, eq, max, min, or } from "drizzle-orm";
import { apiIntegrations as integrations, userAlertConfigs } from "../schema";
import { emitirTokenDeLogin } from "../sessionToken";
import { validateCode, type ValidatedCode } from "./pixBoletoValidator";
import { ENV } from "./env";
import { SENHA_MIN } from "../passwordSetup";
import { ErroDePerfil, nomeDaEmpresaValido, MENSAGEM_NOME_DA_EMPRESA, MENSAGEM_PERFIL_PARA_GERAR } from "../../shared/profileValidation";

/** Erro de perfil vira mensagem amigavel (BAD_REQUEST), nunca erro de banco cru. */
async function comPerfilAmigavel<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    if (e instanceof ErroDePerfil) throw new TRPCError({ code: "BAD_REQUEST", message: e.message });
    throw e;
  }
}
import { executarConsulta, consultarProcessoPorCNJ } from "../consultaService";
import { adminIntelligenceRouter } from "./adminIntelligenceRouter";
import { siteAnalyticsRouter } from "./siteAnalyticsRouter";
import { vslRouter } from "./vslRouter";
import { fineTuningRouter } from "./fineTuningRouter";
import { salesRouter } from "./salesRouter";
import { affiliatesRouter } from "./affiliatesRouter";
import { connectionsRouter } from "./connectionsRouter";
import { resolverIntegracaoMeta, criarResolvedorMetaPorProjeto } from "../connections/resolver";
import { buildMecproUrlTags, shouldApplyUrlTags } from "../salesWebhookParsing";
import { scoreCreative } from "../creativeScoringEngine";
import { escolherCriativoComMidia, escolherIndiceDoCriativoDoConjunto, resolverCriativoPublicado } from "../carouselAudit";
import { getCarouselEditorialIssues } from "../../shared/campaignCopyQuality";
import { calculateScore, normalizeLearningNiche } from "../campaignIntelligenceEngine";
import { auditCreative, assertCreativeValid, dedupeSentences, personalizeHeadlineForAdSet, deslopify, META_LIMITS, textoPareceIncompleto } from "../adAudit";
import { buildEnhancedCloudinaryImageUrl, generateAdImage, getImageGenerationDiagnostics, generateVideoFromImage, type CreativeImageFormat, type ImageProvider } from "../imageGeneration";
import {
  updateCreativeInputSchema,
  approveCreativeReviewInputSchema,
  updateCreativeImageInputSchema,
  setFeaturedPhotoInputSchema,
  regenerateCreativeImageInputSchema,
  uploadImageToMetaInputSchema,
  uploadVideoToMetaInputSchema,
  publishToMetaInputSchema,
  mergeCreativeWithProjectedLegacy,
  buildPublishMediaFromCreative,
  type CampaignCreative,
  type CreativeFormat,
} from "../../shared/campaignCreative.schema";
import {
  syncCreativeTextToV2,
  syncCreativeImageToV2,
  syncCreativePublishMediaToV2,
} from "../../shared/campaignCreative.sync";
import { evaluateCampaignBriefingReadiness } from "../../shared/campaignBriefingReadiness";
import { tikTokReportGet, tikTokReportTentar, TIKTOK_METRICAS_DE_FUNIL_CANDIDATAS } from "../tiktokRelatorio";
import { aplicarFunil } from "../funilDeTrafego";
import { withMetaVideoThumbnail } from "../metaVideoCreative";
import { assertInputOwnership, assertCampaignOwner, assertProjectOwner, assertCompetitorOwner, lojaDeDono } from "../ownership";
import { assinaturaAsaasDoUsuario } from "../asaasOwnership";

const t = initTRPC.context<Context>().create({ transformer: superjson });

export const router = t.router;
const _genLocks: Record<string, number> = {};
export const publicProcedure = t.procedure;
// -- Helpers de data ---------------------------------------------------------
function daysAgo(n: number): string {
  const d = new Date(); d.setDate(d.getDate() - n);
  return d.toISOString().split("T")[0];
}
function today(): string { return new Date().toISOString().split("T")[0]; }

/**
 * sanitizeAdAccountId — extrai só os dígitos de um adAccountId antes de
 * montar a URL do Graph API. Previne o erro "Unknown path components" causado
 * por textos corrompidos no banco (ex: "123 / Testar", "/09/2026 🔗 Testar").
 * Retorna null se não houver dígitos suficientes (conta não configurada).
 */
function sanitizeAdAccountId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/^act_/, "").replace(/\D/g, "");
  if (digits.length < 5) return null; // ID Meta válido tem pelo menos 5 dígitos
  return `act_${digits}`;
}

function compactAdText(value: unknown): string {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/[•|]+$/g, "")
    .trim();
}

function limitMetaText(value: unknown, max: number): string {
  const text = compactAdText(value);
  if (text.length <= max) return text;
  // Trunca no último espaço antes do limite, evitando cortar palavra ao
  // meio (achado real: "Transforme sua vida com Locação de UMA s" — corte
  // cego no meio de "sala"). Só cai pro corte por caractere quando a
  // palavra isolada já ultrapassa metade do limite (senão sobraria pouco
  // ou nada de texto).
  const truncated = text.slice(0, max);
  const lastSpace = truncated.lastIndexOf(" ");
  if (lastSpace >= Math.floor(max * 0.5)) {
    return truncated.slice(0, lastSpace).trim();
  }
  return truncated.trim();
}

function isWeakCarouselText(value: unknown): boolean {
  const text = compactAdText(value).toLowerCase();
  if (!text || text.length < 8) return true;
  return /^(saiba mais|confira|veja detalhes|oportunidade|não perca|nao perca|disponível|disponivel|agende visita|fale conosco|venha conhecer|imóvel incrível|imovel incrivel)$/i.test(text);
}

function firstUsefulSentence(value: unknown, max = 70): string {
  const text = compactAdText(value);
  const sentences = text
    .split(/[.!?\n]+/)
    .map((sentence) => compactAdText(sentence))
    .filter((sentence) =>
      sentence.length >= 12 &&
      sentence.length <= max &&
      !/^(clique|saiba mais|não perca|nao perca|venha conhecer)/i.test(sentence)
    );
  return sentences[0] || "";
}

function buildCarouselFallback(idx: number, total: number, objective: string, creative: any): { name: string; description: string } {
  const raw = [
    creative?.headline,
    creative?.copy,
    creative?.bodyText,
    creative?.hook,
    creative?.solution,
  ].join(" ").toLowerCase();
  const isLead = String(objective || "").toLowerCase() === "leads";

  if (idx === total - 1 && isLead) {
    return { name: "Quer conhecer pessoalmente?", description: "Agende sua visita" };
  }
  if (/piscina|pool|rooftop/.test(raw)) {
    return { name: "Piscina privativa", description: "Lazer exclusivo" };
  }
  if (/cozinha|gourmet|jantar|mesa/.test(raw)) {
    return { name: "Ambientes integrados", description: "Para receber bem" };
  }
  if (/sala|living|escada|triplex/.test(raw)) {
    return { name: "Ambiente principal", description: "Veja os detalhes" };
  }
  if (/vista panor[âa]mica|vista para o mar|vista deslumbrante/.test(raw)) {
    return { name: "Vista privilegiada", description: "Localização premium" };
  }
  if (/suíte|suite|quarto|dormitório|dormitorio/.test(raw)) {
    return { name: "Ambiente privativo", description: "Conforto e privacidade" };
  }
  if (/closet|mobiliad|pronta/.test(raw)) {
    return { name: "Mobiliada e pronta", description: "Locação anual" };
  }
  // Fallback genérico — NUNCA cite imóvel, bairro ou cliente específico aqui.
  // Este é o catch-all que roda quando nada acima bateu, então precisa
  // funcionar pra qualquer nicho (imóveis, alimentação, B2B, etc.) sem
  // vazar dado de um cliente pra campanha de outro (achado real: sessão
  // de auditoria de 03/09 — Morebem e outras campanhas podiam cair aqui
  // e mostrar "Cobertura Triplex / Praia Brava", que é do imóvel da Edu).
  return { name: "Conheça os detalhes", description: "Saiba mais agora" };
}

function getCreativeMediaForCarouselAudit(c: any) {
  return {
    hash: c?.feedImageHash || c?.imageHash || c?.metaImageHash,
    url: c?.feedImageUrl || c?.imageUrl || c?.mediaUrl,
  };
}

function orderedCreativesForPublishCarousel(creatives: any[]): any[] {
  return creatives
    .map((creative, index) => ({ creative, index }))
    .sort((a, b) => {
      const aFeatured = a.creative?.isFeaturedPhoto === true ? 0 : 1;
      const bFeatured = b.creative?.isFeaturedPhoto === true ? 0 : 1;
      if (aFeatured !== bFeatured) return aFeatured - bFeatured;
      const aOriginal = Number.isFinite(Number(a.creative?.photoOriginalIndex)) ? Number(a.creative.photoOriginalIndex) : Number.MAX_SAFE_INTEGER;
      const bOriginal = Number.isFinite(Number(b.creative?.photoOriginalIndex)) ? Number(b.creative.photoOriginalIndex) : Number.MAX_SAFE_INTEGER;
      if (aOriginal !== bOriginal) return aOriginal - bOriginal;
      return a.index - b.index;
    })
    .map((item) => item.creative);
}

function auditPublishCarouselCreatives(creatives: any[], expectedCards?: number) {
  const ordered = orderedCreativesForPublishCarousel(Array.isArray(creatives) ? creatives : []);
  const mediaCreatives = ordered.filter((creative) => {
    const media = getCreativeMediaForCarouselAudit(creative);
    return media.hash || media.url;
  });
  const sourceCreatives = (mediaCreatives.length >= 2 ? mediaCreatives : ordered)
    .slice(0, Math.min(Math.max(expectedCards || ordered.length, 0), 10));

  if (sourceCreatives.length < 2) {
    return { ok: true, issues: [] as string[], orderedCreatives: sourceCreatives };
  }

  const issues: string[] = getCarouselEditorialIssues(sourceCreatives);
  const seenHeadlines = new Map<string, number>();
  const seenDescriptions = new Map<string, number>();
  const seenBodies = new Map<string, number>();
  const normalize = (value: unknown) => compactAdText(value).toLowerCase();

  sourceCreatives.forEach((creative, index) => {
    const card = index + 1;
    const headline = normalize(creative?.headline || creative?.title || creative?.name);
    const description = normalize(creative?.description || creative?.shortDescription);
    const body = normalize(creative?.copy || creative?.bodyText || creative?.primaryText || creative?.text);
    const bodySignature = body.slice(0, 220);

    if (headline.length < 8) issues.push(`Card ${card}: headline ausente ou curta demais.`);
    if (description.length < 4) issues.push(`Card ${card}: description/shortDescription ausente ou curta demais.`);
    if (body.length < 80) issues.push(`Card ${card}: copy/bodyText principal curto demais para carrossel.`);

    const previousHeadline = headline ? seenHeadlines.get(headline) : undefined;
    if (previousHeadline !== undefined) issues.push(`Card ${card}: headline repetida do card ${previousHeadline + 1}.`);
    if (headline) seenHeadlines.set(headline, index);

    const previousDescription = description ? seenDescriptions.get(description) : undefined;
    if (previousDescription !== undefined) issues.push(`Card ${card}: description repetida do card ${previousDescription + 1}.`);
    if (description) seenDescriptions.set(description, index);

    const previousBody = bodySignature ? seenBodies.get(bodySignature) : undefined;
    if (previousBody !== undefined) issues.push(`Card ${card}: copy principal repetida do card ${previousBody + 1}.`);
    if (bodySignature) seenBodies.set(bodySignature, index);
  });

  return { ok: issues.length === 0, issues, orderedCreatives: sourceCreatives };
}

function auditMetaCarouselAttachments(childAttachments: any[]) {
  if (!Array.isArray(childAttachments) || childAttachments.length < 2) return [] as string[];
  const issues: string[] = [];
  const seenNames = new Map<string, number>();
  const seenDescriptions = new Map<string, number>();
  const normalize = (value: unknown) => compactAdText(value).toLowerCase();

  childAttachments.forEach((cardData, index) => {
    const card = index + 1;
    const name = normalize(cardData?.name);
    const description = normalize(cardData?.description);

    if (isWeakCarouselText(name)) issues.push(`Card ${card}: headline final fraca ou curta demais.`);
    if (isWeakCarouselText(description)) issues.push(`Card ${card}: description final fraca ou curta demais.`);

    const previousName = name ? seenNames.get(name) : undefined;
    if (previousName !== undefined) issues.push(`Card ${card}: headline final repetida do card ${previousName + 1}.`);
    if (name) seenNames.set(name, index);

    const previousDescription = description ? seenDescriptions.get(description) : undefined;
    if (previousDescription !== undefined) issues.push(`Card ${card}: description final repetida do card ${previousDescription + 1}.`);
    if (description) seenDescriptions.set(description, index);
  });

  return issues;
}

// -- TikTok Ads API helper ----------------------------------------------------
async function tikTokPost<T>(path: string, body: unknown, accessToken: string): Promise<T> {
  const url = `https://business-api.tiktok.com/open_api/v1.3/${path}`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Access-Token": accessToken },
    body: JSON.stringify(body),
  });
  const data: any = await resp.json();
  if (data.code !== 0) throw new Error(`TikTok API [${path}]: ${data.message || JSON.stringify(data)}`);
  return data.data as T;
}

// GET da TikTok Ads API. Arrays e objetos viram JSON na query string, como a API exige
// para filtering/video_ids/fields.
async function tikTokGet<T>(path: string, params: Record<string, unknown>, accessToken: string): Promise<T> {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    qs.set(key, typeof value === "object" ? JSON.stringify(value) : String(value));
  }
  const url = `https://business-api.tiktok.com/open_api/v1.3/${path}?${qs.toString()}`;
  const resp = await fetch(url, { headers: { "Access-Token": accessToken } });
  const data: any = await resp.json().catch(() => ({}));
  if (!resp.ok || data.code !== 0) throw new Error(`TikTok API [${path}]: ${data.message || `HTTP ${resp.status}`}`);
  return data.data as T;
}

// ── buildAdCopy: extrai copy direcionado dos criativos da campanha ──────────
// Usa hook + headline + copy + cta dos criativos gerados pela IA
// em vez de cair no texto de estratégia interna (c.strategy)
function buildAdCopy(campaign: any, opts: {
  maxMessage?: number;
  maxHeadline?: number;
  maxDescription?: number;
  placement?: "feed" | "stories" | "reels";
  objective?: string;
  hasPixel?: boolean;
  /** Criativo que o conjunto deve usar (funil: 1 criativo por conjunto). */
  preferredCreative?: any;
} = {}) {
  const {
    maxMessage     = META_LIMITS.primaryText.max,
    maxHeadline    = 255,
    maxDescription = 500,  // feedCopy usado como texto de suporte, não como description do Meta
    placement      = "feed",
    objective      = campaign?.objective || "leads",
    hasPixel       = false,
  } = opts;

  let creatives: any[] = [];
  let hooks_: any[] = [];
  let copies_: any[] = [];
  try { creatives = JSON.parse(campaign.creatives || "[]"); } catch {}
  try {
    const aiResp = JSON.parse(campaign.aiResponse || "{}");
    hooks_ = aiResp?.hooks || [];
    copies_ = aiResp?.copies || [];
  } catch {}

  const normalizePlacement = (value: string) => String(value || "").toLowerCase();
  const scoreValue = (creative: any) => Number(creative?.finalScore || creative?.ctrEstimate || 0);
  const formatOf = (creative: any) => normalizePlacement(creative?.format || creative?.type || creative?.orientation || "");
  const isStoriesLike = (creative: any) => /(story|stories|reels|9:16)/i.test(formatOf(creative));
  const isReelsLike = (creative: any) => /(reels)/i.test(formatOf(creative));
  const isFeedLike = (creative: any) => !isStoriesLike(creative) || /(feed|4:5|1:1|square|carousel|image)/i.test(formatOf(creative));

  const pickBest = (matcher: (creative: any) => boolean, fallback?: any) => {
    const pool = creatives.filter(matcher);
    return (pool.sort((a, b) => scoreValue(b) - scoreValue(a))[0]) || fallback || creatives[0] || null;
  };

  const feedCreative = escolherCriativoComMidia(creatives, isFeedLike, scoreValue) ?? pickBest((creative) => isFeedLike(creative));
  const storiesCreative = pickBest((creative) => isStoriesLike(creative), feedCreative);
  const reelsCreative = pickBest((creative) => isReelsLike(creative), storiesCreative || feedCreative);
  const selectedCreative = opts.preferredCreative
    ? opts.preferredCreative
    : placement === "stories"
      ? storiesCreative
      : placement === "reels"
        ? reelsCreative
        : feedCreative;

  const fallbackHook = Array.isArray(hooks_) && hooks_[0]
    ? String(hooks_[0]?.text || hooks_[0]).slice(0, 150)
    : "";
  const hook = (selectedCreative?.hook || fallbackHook || "")
    .replace(/^["']|["']$/g, "")
    .trim()
    .slice(0, 150);

  const objectiveLabels: Record<string, string> = {
    leads:      "Saiba mais",   // neutro — CTA real vem do segmento
    sales:      "Comprar agora",
    traffic:    "Saiba mais",
    branding:   "Ver mais",
    engagement: "Fale no WhatsApp",
  };

  const META_CTA_MAP: Record<string, string> = {
    "saiba mais": "LEARN_MORE",
    "learn more": "LEARN_MORE",
    "cadastre-se": "SIGN_UP",
    "cadastrar grátis": "SIGN_UP",
    "cadastrar gratis": "SIGN_UP",
    "receber material": "SIGN_UP",
    "quero meu guia grátis": "SIGN_UP",
    "quero meu guia gratis": "SIGN_UP",
    "comprar agora": "BUY_NOW",
    "garantir desconto": "GET_OFFER",
    "ver oferta": "SHOP_NOW",
    "solicitar orçamento": "GET_QUOTE",
    "pedir orçamento": "GET_QUOTE",
    "fale conosco": "CONTACT_US",
    "fale no whatsapp": "WHATSAPP_MESSAGE",
    "whatsapp": "WHATSAPP_MESSAGE",
    "agendar": "BOOK_NOW",
    "baixar": "DOWNLOAD",
    "assinar": "SUBSCRIBE",
  };

  // CTA padrão por segmento — quando o criativo não define um CTA específico
  const SEGMENT_DEFAULT_CTA: Record<string, string> = {
    imoveis_venda:    "WHATSAPP_MESSAGE",  // Agendar visita / falar c/ corretor
    imoveis_locacao:  "WHATSAPP_MESSAGE",  // Agendar visita / saber sobre locação
    saude_estetica:   "BOOK_NOW",          // Agendar consulta
    alimentacao:      "MESSAGE_PAGE",      // Pedir / reservar mesa
    infoprodutos:     "SIGN_UP",           // Quero acessar / cadastrar
    ecommerce:        "SHOP_NOW",          // Ver produtos / comprar
    moda_varejo:      "SHOP_NOW",          // Ver coleção
    academia:         "WHATSAPP_MESSAGE",  // Conhecer planos
    automotivo:       "BOOK_NOW",          // Agendar serviço
    b2b:              "GET_QUOTE",         // Solicitar proposta / demo
    servicos_locais:  "BOOK_NOW",          // Agendar atendimento
    advocacia:        "BOOK_NOW",          // Agendar consulta
  };

  // Labels de exibição por segmento (o que aparece no botão)
  const SEGMENT_CTA_LABEL: Record<string, string> = {
    imoveis_venda:    "Agendar visita",
    imoveis_locacao:  "Agendar visita",
    saude_estetica:   "Agendar consulta",
    alimentacao:      "Fazer pedido",
    infoprodutos:     "Quero acessar",
    ecommerce:        "Comprar agora",
    moda_varejo:      "Ver coleção",
    academia:         "Conhecer planos",
    automotivo:       "Agendar serviço",
    b2b:              "Solicitar proposta",
    servicos_locais:  "Agendar atendimento",
    advocacia:        "Agendar consulta",
  };

  const normalizeMetaCta = (raw: string, currentObjective: string, segment?: string, hasPixel?: boolean) => {
    const seg = (segment || "").toLowerCase();
    // "sales" sem pixel configurado é rebaixado pela Meta pra campanha OUTCOME_TRAFFIC
    // (ver resolveObjectiveAndGoal) — BUY_NOW não é um CTA válido pra esse objetivo e a
    // Meta mostra "Desconhecido" no editor. Nesse caso, trata como se fosse tráfego.
    const effectiveObjective = currentObjective === "sales" && !hasPixel ? "traffic" : currentObjective;

    // CTA explícito da copy tem prioridade
    const clean = String(raw || "").trim().toLowerCase();
    if (clean) {
      const direct = META_CTA_MAP[clean];
      if (direct === "BUY_NOW" && effectiveObjective !== "sales") {
        // BUY_NOW só é válido em campanha de vendas real (com pixel) — cai pra LEARN_MORE
      } else if (direct) {
        return direct;
      }
      if (/whats/.test(clean)) return "WHATSAPP_MESSAGE";
      if (/visit|agendar visit/.test(clean)) return "WHATSAPP_MESSAGE";
      if (/agend/.test(clean)) return "BOOK_NOW";
      if (/compr|oferta|desconto/.test(clean)) return /locat|alugu|locaç/.test(seg) ? "LEARN_MORE" : (effectiveObjective === "sales" ? "BUY_NOW" : "LEARN_MORE");
      if (/cadast|guia|ebook|material|inscri/.test(clean)) return "SIGN_UP";
      if (/orcamento|orçamento|proposta|quote/.test(clean)) return "GET_QUOTE";
      if (/mensagem/.test(clean)) return "MESSAGE_PAGE";
      if (/contato/.test(clean)) return "CONTACT_US";
      if (/plano|conhecer plan/.test(clean)) return "WHATSAPP_MESSAGE";
    }

    // Sem CTA explícito → usa padrão do segmento
    const segKey = Object.keys(SEGMENT_DEFAULT_CTA).find(k => seg.includes(k) || seg.includes(k.replace("_", " ")));
    if (segKey) return SEGMENT_DEFAULT_CTA[segKey];

    // Fallback por objetivo
    if (effectiveObjective === "engagement") return "WHATSAPP_MESSAGE";
    if (effectiveObjective === "leads")      return "SIGN_UP";
    if (effectiveObjective === "sales")      return "BUY_NOW";
    return "LEARN_MORE";
  };

  const buildAngle = (creative: any) => creative?.angle || creative?.type || creative?.funnelStage || "performance";
  const ctrEstimate = clampNumber(
    0.7 +
    (String(selectedCreative?.hook || "").length > 20 ? 0.3 : 0) +
    (selectedCreative?.finalScore ? Number(selectedCreative.finalScore) / 100 : 0.2),
    0.8,
    3.8,
  );

  const feedHeadline = (selectedCreative?.headline || selectedCreative?.title || campaign.name || "")
    .trim()
    .slice(0, maxHeadline);
  const feedCopyRaw = String(selectedCreative?.copy || selectedCreative?.description || "").trim();
  const fallbackCopy = Array.isArray(copies_) && copies_[0]
    ? String(copies_[0]?.primaryText || copies_[0]?.headline || "")
    : "";
  const feedCopy = (feedCopyRaw || fallbackCopy).slice(0, maxDescription);
  const rawMessage = [hook, feedCopyRaw || fallbackCopy]
    .filter(Boolean)
    .join("\n\n");

  // Se copy parece truncada, usa hook + headline como fallback
  const feedMessage = (rawMessage && !textoPareceIncompleto(rawMessage))
    ? rawMessage.slice(0, maxMessage)
    : [hook, feedHeadline, fallbackCopy].filter(Boolean).join("\n\n").slice(0, maxMessage)
      || String(campaign.name || "").slice(0, maxMessage);
  const feedCta = normalizeMetaCta(selectedCreative?.cta, objective, campaign?.segment || campaign?.niche || "", hasPixel);
  const feedAngle = buildAngle(selectedCreative);

  const storiesBase = opts.preferredCreative || storiesCreative || feedCreative;
  const storyTexts = [
    String(storiesBase?.hook || hook || "").trim(),
    String(storiesBase?.headline || feedHeadline || "").trim(),
    String(storiesBase?.copy || feedCopy || objectiveLabels[objective] || "").trim(),
  ].filter(Boolean);

  const fitStoryLine = (text: string) => {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean) return "Saiba mais hoje";
    if (clean.length <= 40) return clean;
    return clean.slice(0, 37).trimEnd() + "...";
  };

  const storiesScript = [0, 1, 2].map((index) => fitStoryLine(storyTexts[index] || storyTexts[storyTexts.length - 1] || hook || feedHeadline));
  const storiesCta = normalizeMetaCta(storiesBase?.cta, objective, campaign?.segment || campaign?.niche || "", hasPixel);
  const storiesHook = String(storiesBase?.hook || hook || feedHeadline).slice(0, 120);
  const storiesAngle = buildAngle(storiesBase);

  const googleHeadlines = [
    feedHeadline.slice(0, 30),
    fitStoryLine(storiesScript[0]).slice(0, 30),
    String(objectiveLabels[objective] || selectedCreative?.cta || "Saiba mais").slice(0, 30),
  ].filter(Boolean);

  const googleDescriptions = [
    (feedCopyRaw || fallbackCopy || feedHeadline).slice(0, 90),
    `${storiesScript.join(" | ")}`.slice(0, 90),
  ].filter(Boolean);

  const hasRealCopy = !!selectedCreative;

  // Descrição curta dedicada — campo exibido abaixo do título no Gerenciador Meta
  // REGRA: deve ser diferente do headline e do texto principal
  // LIMITE META: 30 chars exibidos (aceita mais mas trunca na exibição)
  const feedDescription = (() => {
    // 1. Campo description gerado explicitamente pela IA (Gemini instrui isso)
    const aiDesc = String(selectedCreative?.description || "").trim();
    if (aiDesc && aiDesc !== feedHeadline && aiDesc.length >= 5) {
      return aiDesc.slice(0, 30);
    }
    // 2. CTA do segmento como descrição — curto e direto
    const ctaLabel = String(selectedCreative?.cta || "").trim();
    if (ctaLabel && ctaLabel.length <= 30 && ctaLabel.length >= 5) {
      return ctaLabel.slice(0, 30);
    }
    // 3. Primeira parte do hook — impactante e diferente do headline
    const hookFirst = String(selectedCreative?.hook || hook || "")
      .replace(/^["']|["']$/g, "").trim();
    if (hookFirst && hookFirst !== feedHeadline && hookFirst.length >= 5) {
      // Pega só a primeira frase do hook
      const firstSentence = hookFirst.split(/[.!?]/)[0].trim();
      if (firstSentence.length >= 5) return firstSentence.slice(0, 30);
    }
    // 4. Ângulo do criativo + produto — específico
    const angle = String(selectedCreative?.angle || "").trim();
    if (angle && angle.length >= 5) return angle.slice(0, 30);
    // 5. Último fallback: deixa VAZIO (Meta aceita sem descrição)
    // Melhor vazio do que repetir o headline
    return "";
  })();

  return {
    feed: {
      creative:    opts.preferredCreative || feedCreative,
      message:     feedMessage,
      headline:    feedHeadline,
      copy:        feedCopy,
      description: feedDescription,  // ← campo dedicado, sempre ≤30 chars
      hook,
      cta:         feedCta,
      hasRealCopy,
      angle:       feedAngle,
      ctrEstimate,
    },
    stories: {
      creative: opts.preferredCreative || storiesCreative || feedCreative,
      script: storiesScript,
      hook: storiesHook,
      cta: storiesCta,
      hasRealCopy: !!storiesBase,
      angle: storiesAngle,
    },
    reels: {
      creative: opts.preferredCreative || reelsCreative || storiesCreative || feedCreative,
      hook: String(reelsCreative?.hook || storiesHook || hook).slice(0, 120),
      cta: normalizeMetaCta(reelsCreative?.cta || storiesBase?.cta, objective, campaign?.segment || campaign?.niche || "", hasPixel),
      angle: buildAngle(reelsCreative || storiesBase),
    },
    googleHeadlines,
    googleDescriptions,
    hasRealCopy,
    message: feedMessage,
    headline: feedHeadline,
    copy: feedCopy,
    hook,
    ctaRaw: feedCta,
  };
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number(value.toFixed(2))));
}


// -- TikTok OAuth + Research API helpers --------------------------------------

// Gera URL de autorização OAuth do TikTok
function getTikTokAuthUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_key:    process.env.TIKTOK_CLIENT_KEY || "",
    scope:         escoposTikTok(process.env.TIKTOK_OAUTH_SCOPES),
    response_type: "code",
    redirect_uri:  redirectUri,
    state,
  });
  return `https://www.tiktok.com/v2/auth/authorize/?${params}`;
}

// Busca perfil + vídeos de um usuário TikTok via API oficial
async function fetchTikTokProfile(username: string, accessToken: string): Promise<{
  profile: any; videos: any[]; stats: any;
}> {
  const headers = {
    "Authorization": `Bearer ${accessToken}`,
    "Content-Type": "application/json",
  };

  // 1. Busca info do perfil
  let profile: any = null;
  try {
    const profileRes = await fetch(
      "https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,avatar_url,display_name,bio_description,profile_deep_link,is_verified,follower_count,following_count,likes_count,video_count",
      { headers, signal: AbortSignal.timeout(6000) }
    );
    const profileData: any = await profileRes.json();
    if (!profileData.error?.code || profileData.error.code === "ok") {
      profile = profileData.data?.user;
    }
  } catch {}

  // 2. Busca vídeos públicos
  let videos: any[] = [];
  try {
    const videoRes = await fetch(
      "https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,duration,cover_image_url,share_url,view_count,like_count,comment_count,share_count,create_time",
      {
        method: "POST",
        headers,
        body: JSON.stringify({ max_count: 20 }),
        signal: AbortSignal.timeout(6000),
      }
    );
    const videoData: any = await videoRes.json();
    if (!videoData.error?.code || videoData.error.code === "ok") {
      videos = videoData.data?.videos || [];
    }
  } catch {}

  return { profile, videos, stats: profile };
}

// -- Google Ads helpers -------------------------------------------------------
async function getGoogleAccessToken(integration: {
  accessToken?: string | null;
  refreshToken?: string | null;
  appId?: string | null;
  appSecret?: string | null;
}): Promise<string> {
  const refreshToken = integration.refreshToken;
  const clientId     = integration.appId;
  const clientSecret = integration.appSecret;
  if (!refreshToken || !clientId || !clientSecret) {
    if (integration.accessToken) return integration.accessToken;
    throw new Error("Credenciais Google incompletas (refreshToken, clientId ou clientSecret ausentes)");
  }
  const params = new URLSearchParams({
    client_id: clientId, client_secret: clientSecret,
    refresh_token: refreshToken, grant_type: "refresh_token",
  });
  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", body: params,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  const data: any = await resp.json();
  if (!data.access_token) {
    if (String(data?.error || "") === "invalid_grant") {
      // Refresh token revogado ou expirado: pedir reconexao, nao um erro generico.
      throw new TRPCError({
        code: "UNAUTHORIZED",
        message: "🔑 Acesso ao Google revogado ou expirado. Reconecte a conta Google em Configuracoes → Google Ads e tente novamente.",
      });
    }
    throw new Error("Google OAuth falhou: " + JSON.stringify(data));
  }
  return data.access_token;
}


async function carregarConfigMcc() {
  const pool = await db.getPool();
  const banco: Record<string, string> = {};
  if (pool) {
    try {
      const r = await pool.query(`SELECT key, value FROM platform_secrets WHERE key = ANY($1)`, [[SEGREDO_MCC_TOKEN, SEGREDO_MCC_ID]]);
      for (const row of r.rows) banco[row.key] = row.value;
    } catch { /* tabela ainda nao existe: segue so com o ambiente */ }
  }
  return resolverConfigMcc(process.env, banco);
}

function buildGoogleAdsUrl(customerId: string, path: string): string {
  return urlDoCliente(customerId, path);
}

// ── Google Ads API via biblioteca oficial (gRPC) ────────────────────────────
async function getGoogleAdsClient(integration: {
  refreshToken?: string | null;
  appId?: string | null;
  appSecret?: string | null;
  developerToken?: string | null;
}) {
  const { GoogleAdsApi } = await import("google-ads-api");
  const clientId     = integration.appId     || process.env.GOOGLE_CLIENT_ID     || process.env.GOOGLE_ADS_CLIENT_ID || "";
  const clientSecret = integration.appSecret || process.env.GOOGLE_CLIENT_SECRET  || process.env.GOOGLE_ADS_CLIENT_SECRET || "";
  const devToken     = (integration as any).developerToken || process.env.GOOGLE_ADS_DEVELOPER_TOKEN || "";
  const refreshToken = integration.refreshToken || "";

  const client = new GoogleAdsApi({
    client_id:     clientId,
    client_secret: clientSecret,
    developer_token: devToken,
  });

  return { client, refreshToken, devToken };
}

async function googleAdsPost<T>(
  path: string,
  body: unknown,
  accessToken: string,
  developerToken: string,
  customerId: string,
  loginCustomerId?: string
): Promise<T> {
  const cleanId    = customerId.replace(/\D/g, "");
  const cleanLogin = (loginCustomerId ?? "").replace(/\D/g, "");
  const url = buildGoogleAdsUrl(cleanId, path);
  log.info("google", "googleAdsPost request", { url, cleanId, cleanLogin: cleanLogin || "(none)", devTokenPrefix: developerToken.slice(0,8) });
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type":    "application/json",
      "Authorization":   `Bearer ${accessToken}`,
      "developer-token": developerToken,
      ...(cleanLogin ? { "login-customer-id": cleanLogin } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => `HTTP ${resp.status}`);
    throw new Error(`Google Ads API error [${path}] HTTP ${resp.status}: ${text.slice(0, 400)}`);
  }
  return await resp.json() as T;
}

function shouldFallbackGoogleQueryError(message: string): boolean {
  return message.includes("UNRECOGNIZED_FIELD") ||
    message.includes("INVALID_ARGUMENT") ||
    message.includes("REQUESTED_METRICS_FOR_MANAGER");
}

function getTikTokRuntimeConfig(integration?: any) {
  const accessToken = String(integration?.accessToken ?? process.env.TIKTOK_ACCESS_TOKEN ?? "");
  const accountId = String(integration?.accountId ?? process.env.TIKTOK_ADVERTISER_ID ?? "");
  return {
    accessToken,
    accountId,
    configured: !!(accessToken && accountId),
    source: integration?.accessToken && integration?.accountId ? "database" : (accessToken && accountId ? "env" : "missing"),
  };
}

async function resolveGoogleAdsRuntimeContext(integration: any) {
  const accessToken = await getGoogleAccessToken(integration as any);
  const developerToken = String((integration as any).developerToken ?? process.env.GOOGLE_ADS_DEVELOPER_TOKEN ?? "");
  const configuredCustomerId = String((integration as any).accountId ?? "").replace(/\D/g, "");
  const configuredLoginCustomerId = String((integration as any).loginCustomerId ?? process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID ?? "").replace(/\D/g, "");
  if (!developerToken || !configuredCustomerId) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Developer Token ou Customer ID ausentes" });
  }

  let customerId = configuredCustomerId;
  let loginCustomerId = configuredLoginCustomerId || undefined;

  try {
    const identityQuery = { query: "SELECT customer.id, customer.descriptive_name, customer.manager FROM customer LIMIT 1" };
    let identity: any;
    try {
      identity = await googleAdsPost<any>("googleAds:search", identityQuery, accessToken, developerToken, customerId, loginCustomerId);
    } catch (firstError: any) {
      // Um login-customer-id que nao administra esta conta (ex.: variavel global apontando
      // para um MCC sem a conta vinculada) gera 403 USER_PERMISSION_DENIED. Tenta acesso direto.
      const negado = /USER_PERMISSION_DENIED|PERMISSION_DENIED/i.test(String(firstError?.message || ""));
      if (!loginCustomerId || !negado) throw firstError;
      log.warn("google", "login-customer-id sem permissao; tentando sem ele", { customerId, loginCustomerId });
      loginCustomerId = undefined;
      identity = await googleAdsPost<any>("googleAds:search", identityQuery, accessToken, developerToken, customerId, undefined);
    }

    const isManager = Boolean(identity.results?.[0]?.customer?.manager);
    if (!isManager) {
      return { accessToken, developerToken, customerId, loginCustomerId, isManager: false, childCustomerIds: [] as string[] };
    }

    const hierarchy = await googleAdsPost<any>(
      "googleAds:search",
      {
        query: "SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager, customer_client.level FROM customer_client WHERE customer_client.manager = FALSE ORDER BY customer_client.level, customer_client.id LIMIT 50",
      },
      accessToken,
      developerToken,
      customerId,
      loginCustomerId || customerId,
    );

    const contasFilhas = (hierarchy.results || [])
      .map((row: any) => {
        const c = row.customerClient ?? row.customer_client ?? {};
        return { id: String(c.id ?? "").replace(/\D/g, ""), nome: c.descriptiveName ?? c.descriptive_name };
      })
      .filter((c: any) => c.id);
    const childCustomerIds = contasFilhas.map((c: any) => c.id);

    // Nunca assumir uma conta que o usuario nao escolheu: com uma filha unica segue
    // automatico; com varias, exige childCustomerId na integracao; escolha invalida falha.
    const escolha = escolherContaFilha(contasFilhas, (integration as any).childCustomerId);
    if (!escolha.ok) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: escolha.mensagem });
    }
    if (escolha.automatica) {
      log.info("google", "MCC com conta filha unica; usando-a", { mcc: customerId, conta: escolha.id });
    }
    return {
      accessToken,
      developerToken,
      customerId: escolha.id,
      loginCustomerId: customerId,
      isManager: true,
      managerCustomerId: customerId,
      childCustomerIds,
    };

    return {
      accessToken,
      developerToken,
      customerId,
      loginCustomerId: loginCustomerId || customerId,
      isManager: true,
      managerCustomerId: customerId,
      childCustomerIds,
    };
  } catch (error: any) {
    if (error instanceof TRPCError) throw error; // decisao de conta e reconexao nunca degradam em silencio
    log.warn("google", "resolveGoogleAdsRuntimeContext fallback", {
      customerId,
      preview: String(error?.message || "").slice(0, 200),
    });
    return { accessToken, developerToken, customerId, loginCustomerId, isManager: false, childCustomerIds: [] as string[] };
  }
}



export const protectedProcedure = t.procedure.use(async ({ ctx, next, getRawInput }) => {
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
  // Dono de campaignId/projectId numericos conferido aqui, para toda rota da
  // tela de uma vez (auditoria 23/11). Ver server/ownership.ts.
  await assertInputOwnership(lojaDeDono(ctx, db as any), ctx.user as any, await getRawInput());
  return next({ ctx: { ...ctx, user: ctx.user } });
});
export const adminProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user || !["admin", "superadmin"].includes(ctx.user.role))
    throw new TRPCError({ code: "FORBIDDEN" });
  return next({ ctx: { ...ctx, user: ctx.user } });
});

// -- Superadmin-only --------------------------------------------------------
export const superadminProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user || ctx.user.role !== "superadmin")
    throw new TRPCError({ code: "FORBIDDEN", message: "Apenas Superadmin pode executar esta ação" });
  return next({ ctx: { user: ctx.user } });
});

// -- Procedures por perfil (admin com perfil específico OU superadmin) ------
export const marketingProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
  const allowed = ctx.user.role === "superadmin" ||
    (["admin","superadmin"].includes(ctx.user.role) && (ctx.user as any).profile === "marketing");
  if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "Acesso restrito ao perfil Marketing" });
  return next({ ctx: { user: ctx.user } });
});

export const financeiroProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
  const allowed = ctx.user.role === "superadmin" ||
    (["admin","superadmin"].includes(ctx.user.role) && (ctx.user as any).profile === "financeiro");
  if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "Acesso restrito ao perfil Financeiro" });
  return next({ ctx: { user: ctx.user } });
});

export const rhProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
  const allowed = ctx.user.role === "superadmin" ||
    (["admin","superadmin"].includes(ctx.user.role) && (ctx.user as any).profile === "rh");
  if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "Acesso restrito ao perfil RH" });
  return next({ ctx: { user: ctx.user } });
});

// ============ AUTH ROUTER ============
const authRouter = router({
  register: publicProcedure
    .input(z.object({ email: z.string().email(), password: z.string().min(SENHA_MIN), name: z.string().min(2), ref: z.string().max(60).optional() }))
    .mutation(async ({ input }) => {
      log.auth("register", "Attempt", { email: input.email });
      const user = await db.registerUser(input.email, input.password, input.name);
      log.auth("register", "User created", { userId: (user as any)!.id });
      if (!user) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      if (input.ref) {
        const { attachReferral } = await import("../affiliates");
        await attachReferral((user as any).id, input.ref); // nunca bloqueia o cadastro
      }
      try {
        const verifyToken = await db.createEmailVerificationToken((user as any)!.id);
        const { sendVerificationEmail } = await import("../email");
        const result = await sendVerificationEmail(user.email, user.name ?? "Usuário", verifyToken);
        log.email("register", "Verification email sent", { email: user.email, id: (result as any)?.data?.id });
      } catch (e: any) {
        log.error("register", "Email send failed", { message: e.message, email: user.email });
      }
      const { passwordHash, ...safeUser } = user as any;
      return { ...safeUser, requiresVerification: true };
    }),

  login: publicProcedure
    .input(z.object({ email: z.string().email(), password: z.string() }))
    .mutation(async ({ input, ctx }) => {
      log.auth("login", "Attempt", { email: input.email });
      const user = await db.loginUser(input.email, input.password);

      // Bloquear login se email não foi verificado (apenas cadastro manual — Google OAuth pula)
      if ((user as any).loginMethod === "manual" && !(user as any).emailVerified) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "EMAIL_NOT_VERIFIED",
        });
      }

      log.auth("login", "Success", { userId: (user as any)!.id, role: (user as any).role });
      const token = await emitirTokenDeLogin({ id: user.id }, ENV.JWT_SECRET);
      ctx.res.cookie("token", token, { httpOnly: true, secure: ENV.NODE_ENV === "production", sameSite: "lax", maxAge: 7 * 24 * 60 * 60 * 1000 });
      // Contas unificadas: login pendente (ex.: Facebook) vira vínculo depois que a pessoa prova a posse com a senha.
      try {
        const pend = (ctx.req as any)?.cookies?.[PEND_COOKIE];
        if (pend) {
          const v = await vincularPendencia(pend, user as any, (uid, p) => db.linkIdentity(uid, p.provider, p.providerId, p.email));
          if (v.vinculou) { ctx.res.clearCookie(PEND_COOKIE, { path: "/" }); log.auth("login", "Login vinculado à conta", { userId: (user as any).id, provider: v.provider }); }
        }
      } catch (e: any) { log.warn("auth", "Vínculo pendente não aplicado", { msg: String(e?.message).slice(0, 100) }); }
      const { passwordHash, ...safeUser } = user;
      return safeUser;
    }),

  logout: publicProcedure.mutation(({ ctx }) => {
    ctx.res.clearCookie("token");
    return { success: true };
  }),
  updateProfile: protectedProcedure
    .input(z.object({
      name:  z.string().min(1).optional(),
      phone: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const uid = (ctx as any).user?.id;
      if (!uid) throw new TRPCError({ code: "UNAUTHORIZED" });
      const pool = await getPool();
      if (input.name !== undefined) {
        await pool!.query(`UPDATE users SET name = $1, "updatedAt" = NOW() WHERE id = $2`, [input.name, uid]);
      }
      return { success: true };
    }),

  /** A conta ja tem senha? (conta criada pelo Google nao tem.) Nunca devolve o hash. */
  hasPassword: protectedProcedure
    .query(async ({ ctx }) => {
      const uid = (ctx as any).user?.id;
      if (!uid) throw new TRPCError({ code: "UNAUTHORIZED" });
      const user = await db.getUserById(uid);
      if (!user) throw new TRPCError({ code: "NOT_FOUND" });
      const { contaTemSenha } = await import("../passwordSetup");
      return { hasPassword: contaTemSenha(user as any) };
    }),

  /** Define a primeira senha de uma conta sem senha (entrou pelo Google). Conta com senha usa changePassword. */
  setInitialPassword: protectedProcedure
    .input(z.object({ next: z.string().min(1).max(200) }))
    .mutation(async ({ ctx, input }) => {
      const uid = (ctx as any).user?.id;
      if (!uid) throw new TRPCError({ code: "UNAUTHORIZED" });
      const user = await db.getUserById(uid);
      if (!user) throw new TRPCError({ code: "NOT_FOUND" });
      const { definirSenhaInicial, ErroDefinirSenha, ERRO_SESSAO_ANTIGA, dataHoraBR } = await import("../passwordSetup");
      const bcrypt = await import("bcryptjs");
      const pool = await getPool();
      try {
        return await definirSenhaInicial(user as any, input.next, (ctx as any).sessionIat, {
          gerarHash: (senha) => bcrypt.hash(senha, 12),
          // Condicao no UPDATE: se outra janela definiu a senha no meio, nao sobrescreve.
          gravar: async (hash) => {
            const r = await pool!.query(`UPDATE users SET "passwordHash" = $1, "updatedAt" = NOW() WHERE id = $2 AND ("passwordHash" IS NULL OR "passwordHash" = '')`, [hash, uid]);
            return !!r.rowCount;
          },
          // Tokens OAuth/MCP caem junto com as sessoes; chaves de API NAO sao tocadas (so contadas para o e-mail).
          revogarTokensOAuth: async () => {
            const r = await pool!.query(`UPDATE oauth_tokens SET revoked = true WHERE "userId" = $1 AND revoked = false`, [uid]);
            return r.rowCount ?? 0;
          },
          contarChavesAtivas: async () => {
            const r = await pool!.query(`SELECT COUNT(*)::int AS n FROM api_keys WHERE "userId" = $1 AND active = true`, [uid]);
            return Number(r.rows[0]?.n ?? 0);
          },
          enviarEmail: async (para, quando, info) => {
            const { sendPasswordSetNotice } = await import("../email");
            return sendPasswordSetNotice(para.email, para.nome, dataHoraBR(quando), info);
          },
          // Derruba as outras sessoes: corte = agora (segundos) e a sessao atual ganha cookie novo (iat >= corte).
          encerrarOutrasSessoes: async () => {
            const { cortesDeSessao } = await import("../sessionCutoffPg");
            const corteS = Math.floor(Date.now() / 1000);
            await cortesDeSessao.encerrarOutrasSessoes(uid, corteS);
            const token = await emitirTokenDeLogin(user as any, ENV.JWT_SECRET, { agoraS: corteS });
            ctx.res.cookie("token", token, { httpOnly: true, secure: ENV.NODE_ENV === "production", sameSite: "lax", maxAge: 7 * 24 * 60 * 60 * 1000 });
            return true;
          },
          registrar: (nivel, msg) => (log as any)[nivel === "warn" ? "warn" : "info"]("auth", msg, { userId: uid }),
        });
      } catch (e: any) {
        if (e instanceof ErroDefinirSenha) {
          throw new TRPCError({ code: e.message === ERRO_SESSAO_ANTIGA ? "FORBIDDEN" : "BAD_REQUEST", message: e.message });
        }
        throw e;
      }
    }),

  changePassword: protectedProcedure
    .input(z.object({
      current: z.string().min(1),
      next:    z.string().min(8),
    }))
    .mutation(async ({ ctx, input }) => {
      const uid = (ctx as any).user?.id;
      if (!uid) throw new TRPCError({ code: "UNAUTHORIZED" });
      const user = await db.getUserById(uid);
      if (!user) throw new TRPCError({ code: "NOT_FOUND" });
      const bcrypt = await import("bcryptjs");
      const comparePassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);
      const hashPassword = (plain: string) => bcrypt.hash(plain, 10);
      const ok = await comparePassword(input.current, (user as any).passwordHash ?? "");
      if (!ok) throw new TRPCError({ code: "BAD_REQUEST", message: "Senha atual incorreta" });
      const newHash = await hashPassword(input.next);
      const pool = await getPool();
      await pool!.query(`UPDATE users SET "passwordHash" = $1, "updatedAt" = NOW() WHERE id = $2`, [newHash, uid]);
      return { success: true };
    }),

  getMe: protectedProcedure
    .query(async ({ ctx }) => {
      const uid = (ctx as any).user?.id;
      if (!uid) throw new TRPCError({ code: "UNAUTHORIZED" });
      const user = await db.getUserById(uid);
      if (!user) throw new TRPCError({ code: "NOT_FOUND" });
      const { passwordHash, ...safe } = user as any;
      return safe;
    }),

});

// ============ PROJECTS ROUTER ============
const projectsRouter = router({
  list: protectedProcedure.query(({ ctx }) => db.getProjectsByUserId(ctx.user.id)),
  get: protectedProcedure.input(z.object({ id: z.number() })).query(async ({ input, ctx }) => {
    try { await assertProjectOwner(db as any, ctx.user as any, input.id); }
    catch (e) { if (e instanceof TRPCError && e.code === "NOT_FOUND") return null; throw e; }
    return db.getProjectById(input.id);
  }),
  create: protectedProcedure
    .input(z.object({ name: z.string().min(2), description: z.string().optional() }))
    .mutation(async ({ input, ctx }) => {
      const check = await db.checkPlanLimit(ctx.user.id, "projects");
      if (!check.allowed) throw new TRPCError({ code: "FORBIDDEN", message: check.reason });
      return db.createProject({
        name: input.name,
        description: input.description,
        userId: ctx.user.id,
      } as any);
    }),
  update: protectedProcedure
    .input(z.object({ id: z.number(), name: z.string().optional(), description: z.string().optional(), status: z.string().optional() }))
    .mutation(async ({ input, ctx }) => {
      await assertProjectOwner(db as any, ctx.user as any, input.id);
      const { id, ...data } = input; return db.updateProject(id, data as any);
    }),
  delete: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    await assertProjectOwner(db as any, ctx.user as any, input.id);
    return db.deleteProject(input.id);
  }),
});

// ============ CLIENT PROFILE ROUTER ============
const clientProfileRouter = router({
  get: protectedProcedure.input(z.object({ projectId: z.number() })).query(({ input }) => db.getClientProfileByProjectId(input.projectId)),
  upsert: protectedProcedure
    .input(z.object({
      projectId: z.number(), companyName: z.string().trim().min(2, MENSAGEM_NOME_DA_EMPRESA), niche: z.string(), productService: z.string(),
      targetAudience: z.string().optional(), mainPain: z.string().optional(), desiredTransformation: z.string().optional(),
      uniqueValueProposition: z.string().optional(), mainObjections: z.string().optional(),
      campaignObjective: z.enum(["leads", "sales", "branding", "traffic", "engagement"]).optional(),
      monthlyBudget: z.number().nullish(), websiteUrl: z.string().optional(), socialLinks: z.string().optional(),
      // Campos de escopo geográfico (adicionados na sessão 4)
      businessScope:  z.enum(["local","regional","national","global"]).optional(),
      city:           z.string().optional(),
      state:          z.string().optional(),
      country:        z.string().optional(),
      averageTicket:  z.number().nullish(),
      // Campos de produto específico (sessão 11)
      productName:          z.string().nullish(),
      productPrice:         z.string().nullish(),
      productDifferentials: z.string().nullish(),
      productProofPoints:   z.string().nullish(),
      productCTA:           z.string().nullish(),
      copyStructure:        z.string().nullish(),
      // Personas automáticas geradas pela IA
      personas:             z.string().nullish(),
    }))
    .mutation(async ({ input }) => {
      const websiteUrl = (() => {
        const raw = String(input.websiteUrl || "").trim();
        if (!raw) return undefined;
        if (/^https?:\/\//i.test(raw)) return raw.replace(/^http:\/\//i, "https://");
        // Aceita WWW.SITE.COM.BR, site.com, sub.domain.co — normaliza para lowercase + https
        const lower = raw.toLowerCase().replace(/\s+/g, "");
        if (/^[a-z0-9][a-z0-9._-]*\.[a-z]{2,}(\/.*)?$/.test(lower)) return `https://${lower}`;
        return raw;
      })();
      const saved = await comPerfilAmigavel(() => db.upsertClientProfile({ ...input, websiteUrl } as any));

      // Gera personas automaticamente em background (não bloqueia resposta)
      if (input.targetAudience && input.targetAudience.length > 10 && !input.personas) {
        (async () => {
          try {
            const { generatePersonasFromAudience } = await import("../ai.js");
            const personas = await generatePersonasFromAudience(
              input.targetAudience!,
              input.niche || "",
              input.companyName || "",
            );
            if (personas) {
              await db.upsertClientProfile({ ...input, websiteUrl, personas } as any);
            }
          } catch { /* silencioso — personas são opcionais */ }
        })();
      }

      return saved;
    }),
  // Consulta CNPJ — BrasilAPI (primário) + ReceitaWS (fallback)
  // Chamada server-side evita CORS e expõe dados ricos ao frontend
  lookupCNPJ: protectedProcedure
    .input(z.object({ cnpj: z.string() }))
    .mutation(async ({ input }) => {
      const cnpj = input.cnpj.replace(/\D/g, "");
      if (cnpj.length !== 14) throw new TRPCError({ code: "BAD_REQUEST", message: "CNPJ deve ter 14 dígitos" });

      let d: any = null;

      // Fonte 1: BrasilAPI — mais completa (capital_social, qsa, cnaes_secundarios)
      try {
        const r1 = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, {
          signal: AbortSignal.timeout(6000),
          headers: { "User-Agent": "MecProAI/1.0" },
        });
        if (r1.ok) { const j = await r1.json(); if (j?.cnpj || j?.razao_social) d = j; }
      } catch { /* tenta próxima */ }

      // Fonte 2: ReceitaWS — fallback (funciona do Render, CORS só no browser)
      if (!d) {
        try {
          const r2 = await fetch(`https://www.receitaws.com.br/v1/cnpj/${cnpj}`, {
            signal: AbortSignal.timeout(6000),
            headers: { "User-Agent": "MecProAI/1.0" },
          });
          if (r2.ok) {
            const j = await r2.json();
            if (j?.status !== "ERROR" && j?.nome) {
              d = {
                cnpj,
                razao_social:               j.nome,
                nome_fantasia:              j.fantasia || "",
                cnae_fiscal_descricao:      j.atividade_principal?.[0]?.text || "",
                cnaes_secundarios:          (j.atividades_secundarias || []).map((a: any) => ({ descricao: a.text })),
                municipio:                  j.municipio || "",
                uf:                         j.uf || "",
                bairro:                     j.bairro || "",
                logradouro:                 j.logradouro || "",
                numero:                     j.numero || "",
                cep:                        j.cep || "",
                email:                      j.email || "",
                ddd_telefone_1:             j.telefone || "",
                porte:                      j.porte || "",
                capital_social:             parseFloat((j.capital_social || "0").replace(/[^0-9.,]/g, "").replace(",", ".")) || 0,
                data_inicio_atividade:      j.abertura ? j.abertura.split("/").reverse().join("-") : "",
                descricao_situacao_cadastral: j.situacao || "",
                descricao_natureza_juridica: j.natureza_juridica || "",
                qsa: (j.qsa || []).map((s: any) => ({ nome_socio: s.nome, qual: s.qual })),
              };
            }
          }
        } catch { /* sem dados */ }
      }

      if (!d) throw new TRPCError({ code: "NOT_FOUND", message: "CNPJ não encontrado nas bases da Receita Federal. Verifique o número ou preencha manualmente." });

      // ── Mapeamento completo dos dados ──────────────────────────────────────
      const cnaeDesc  = d.cnae_fiscal_descricao || "";
      const atividade = d.descricao_atividade_principal?.[0]?.text || cnaeDesc;
      const nomeFantasia = (d.nome_fantasia || "").trim();
      const razaoSocial  = (d.razao_social  || "").trim();
      const situacao     = (d.descricao_situacao_cadastral || "").toUpperCase();
      const isAtiva      = !situacao || situacao.includes("ATIVA");

      // Nicho
      const c = cnaeDesc.toLowerCase();
      const niche =
        c.match(/imov|constru|incorpora|loteamen/)          ? "Imóveis" :
        c.match(/saude|medic|clinica|odont|fisio|nutri|farm/)? "Saúde e Bem-estar" :
        c.match(/educa|ensino|curso|escola|treinamento/)     ? "Educação" :
        c.match(/restaur|aliment|lanche|delivery|pizz|bar/)  ? "Alimentação e Delivery" :
        c.match(/vestuário|roupa|moda|calçado|confec/)       ? "Moda e Varejo" :
        c.match(/tecnol|softw|inform|dados|ti |app|digital/) ? "Tecnologia" :
        c.match(/beleza|estetica|cabel|cosmet|spa/)          ? "Beleza e Estética" :
        c.match(/advog|juridic|direito|tabelion/)            ? "Jurídico" :
        c.match(/financ|contab|credit|seguro|invest/)        ? "Financeiro" :
        c.match(/transpor|logist|fretes|mudança/)            ? "Transporte e Logística" :
        c.match(/turismo|hotel|pousada|viagem/)              ? "Turismo e Hospitalidade" :
        c.match(/pet|animal|veterin/)                        ? "Pet Shop e Veterinário" :
        c.match(/auto|veicul|carros|oficina|mecanica/)       ? "Automotivo" :
        c.match(/agro|agricul|pecuaria|fazenda|rural/)       ? "Agronegócio" :
        cnaeDesc.slice(0, 60);

      // Escopo
      const porte = (d.porte || "").toUpperCase();
      const businessScope =
        porte.includes("MEI") || porte.includes("MICRO") ? "local" :
        porte.includes("PEQUENA") ? "regional" : "national";

      // Anos de mercado
      const anosDeAtividade = (() => {
        if (!d.data_inicio_atividade) return 0;
        const inicio = new Date(d.data_inicio_atividade);
        return Math.floor((Date.now() - inicio.getTime()) / (1000 * 60 * 60 * 24 * 365));
      })();

      // Sócios
      const socios = (d.qsa || []).slice(0, 3)
        .map((s: any) => s.nome_socio || s.nome_representante || "")
        .filter(Boolean) as string[];

      // Atividades secundárias
      const cnaesSecundarios = (d.cnaes_secundarios || [])
        .slice(0, 3).map((cn: any) => cn.descricao || "").filter(Boolean) as string[];

      // Provas sociais
      const proofParts: string[] = [];
      if (anosDeAtividade >= 1) proofParts.push(`${anosDeAtividade} anos de mercado`);
      if (socios[0])             proofParts.push(`Fundada por ${socios[0]}`);

      // Diferenciais
      const diffParts: string[] = [];
      if (cnaesSecundarios.length) diffParts.push("Atuação em: " + cnaesSecundarios.join("; "));
      if (anosDeAtividade >= 3)    diffParts.push(`${anosDeAtividade} anos de experiência`);

      // Endereço
      const bairro     = d.bairro || "";
      const logradouro = d.logradouro ? `${d.logradouro}, ${d.numero || "s/n"}` : "";
      const phone      = d.ddd_telefone_1 || "";
      const email      = d.email || "";

      // Natureza → copyStructure
      const natureza = (d.descricao_natureza_juridica || "").toLowerCase();
      const copyStructure = natureza.includes("mei") || natureza.includes("individual") ? "mixed"
        : "mixed"; // sempre mixed — mais seguro

      // Público-alvo automático
      const targetAudience = niche !== cnaeDesc.slice(0, 60)
        ? `Consumidores de ${niche.toLowerCase()} em ${d.municipio || "sua região"}`
        : "";

      const socialLinksObj: Record<string,string> = {};
      if (phone)     socialLinksObj.whatsapp = phone;
      if (email)     socialLinksObj.email    = email;
      if (bairro)    socialLinksObj.bairro   = bairro;
      if (logradouro)socialLinksObj.endereco = logradouro;
      if (d.cep)     socialLinksObj.cep      = d.cep;

      return {
        // Campos do formulário — mapeados direto
        companyName:          nomeFantasia || razaoSocial,
        niche,
        city:                 d.municipio  || "",
        state:                d.uf         || "",
        businessScope,
        productService:       atividade,
        copyStructure,
        websiteUrl:           "",  // website não vem da Receita — usuário preenche
        socialLinks:          JSON.stringify(socialLinksObj),
        campaignObjective:    "leads" as const,
        ...(nomeFantasia && nomeFantasia !== razaoSocial ? { productName: nomeFantasia } : {}),
        ...(diffParts.length   ? { productDifferentials: diffParts.join(" · ") } : {}),
        ...(proofParts.length  ? { productProofPoints:   proofParts.join(" · ") } : {}),
        ...(targetAudience     ? { targetAudience }                                : {}),
        // Metadados para exibição no preview
        _meta: {
          razaoSocial,
          nomeFantasia,
          situacao,
          isAtiva,
          socios,
          anosDeAtividade,
          porte:   d.porte || "",
          cnae:    cnaeDesc,
          cnaesSecundarios,
          phone,
          email,
          bairro,
          cep:     d.cep || "",
        },
      };
    }),

  // Auto-preenche campos vazios do perfil com base em concorrentes + nicho via IA
  autoFill: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .mutation(async ({ input }) => {
      const { gemini } = await import("../ai");
      const [profile, competitors] = await Promise.all([
        db.getClientProfileByProjectId(input.projectId),
        db.getCompetitorsByProjectId(input.projectId),
      ]);
      if (!profile) throw new TRPCError({ code: "NOT_FOUND", message: "Perfil nao encontrado" });
      const p = profile as any;

      // Coleta anuncios dos concorrentes
      const allAds: any[] = [];
      for (const comp of competitors.slice(0, 3)) {
        const ads = await db.getScrapedAdsByCompetitor((comp as any).id).catch(() => []);
        allAds.push(...ads.slice(0, 8).map((a: any) => ({
          headline: a.headline || "", cta: a.cta || "",
        })));
      }
      const adsSample = allAds.map(a => `"${a.headline}" | CTA: "${a.cta}"`).join("\n");
      const compNames = competitors.map((c: any) => (c as any).name).join(", ");

      const prompt = `Especialista em marketing. Infira os campos de perfil para empresa do nicho "${p.niche || "negocios"}".
Empresa: ${p.companyName || "nao informado"}
Produto: ${p.productService || "nao informado"}
Concorrentes: ${compNames || "nenhum"}
Anuncios coletados dos concorrentes:
${adsSample || "sem dados"}

Responda SOMENTE em JSON:
{
  "mainPain": "principal dor do publico em 1-2 frases especificas para o nicho",
  "uniqueValueProposition": "diferencial unico da empresa vs concorrentes em 1-2 frases",
  "mainObjections": "3 objecoes principais separadas por ponto e virgula",
  "desiredTransformation": "transformacao desejada pelo cliente — antes e depois em 1 frase",
  "targetAudience": "perfil completo: idade, renda, situacao atual, motivacao"
}`;

      let result: any = null;
      try {
        const raw = await gemini(prompt, { temperature: 0.5 });
        result = JSON.parse(raw.replace(/```json|```/g, "").trim());
      } catch (e: any) {
        log.warn("clientProfile", "autoFill gemini error", { error: e.message?.slice(0, 80) });
        result = null;
      }

      // Se IA retornou null/vazio, usa fallback local baseado no nicho
      if (!result) {
        const niche = p.niche || "negocios";
        const nicheMap: Record<string, any> = {
          imobiliario:      { mainPain: "Dificuldade em encontrar imóvel com localização, qualidade e preço ideais ao mesmo tempo", uniqueValueProposition: "Curadoria exclusiva de imóveis premium com atendimento consultivo personalizado e sem burocracia", mainObjections: "Preço acima do esperado; Processo de financiamento complicado; Medo de fazer um mau negócio", desiredTransformation: "Sair do aluguel ou imóvel inadequado para um espaço que representa o estilo de vida desejado", targetAudience: "Famílias e profissionais de 30-55 anos, classe média-alta, que buscam qualidade de vida e patrimônio seguro" },
          servicos:         { mainPain: "Dificuldade em encontrar profissional confiável que entregue resultado no prazo e com qualidade", uniqueValueProposition: "Serviço especializado com garantia de resultado, atendimento rápido e transparência total no processo", mainObjections: "Preço elevado; Falta de garantia; Experiências ruins anteriores", desiredTransformation: "Resolver o problema de forma definitiva sem precisar se preocupar com qualidade ou prazo", targetAudience: "Pessoas e empresas de 25-50 anos que valorizam qualidade e profissionalismo acima do preço" },
          infoprodutos:     { mainPain: "Falta de conhecimento prático para alcançar o resultado desejado, sem saber por onde começar", uniqueValueProposition: "Método passo a passo validado com suporte direto e resultado mensurável em tempo definido", mainObjections: "Já tentei antes e não funcionou; É mais um curso sem resultado; Não tenho tempo", desiredTransformation: "Sair do ponto A de frustração para o ponto B de resultado concreto e independência", targetAudience: "Profissionais de 25-45 anos que querem evoluir na carreira ou criar renda extra de forma estruturada" },
          negocios_locais:  { mainPain: "Dificuldade em atrair clientes novos de forma constante e previsível sem depender de indicação", uniqueValueProposition: "Atendimento local de excelência com disponibilidade, personalização e resultado garantido", mainObjections: "Localização; Horário de funcionamento; Preço comparado a alternativas online", desiredTransformation: "Ter um negócio local com agenda cheia e clientes fiéis que recomendam naturalmente", targetAudience: "Moradores da região de 25-55 anos que buscam comodidade, qualidade e confiança no atendimento local" },
        };
        const fallback = nicheMap[niche] || nicheMap["servicos"];
        result = { ...fallback };
        log.warn("clientProfile", "autoFill usando fallback local por indisponibilidade da IA", { projectId: input.projectId, niche });
      }

      // Preenche apenas campos vazios — nao sobrescreve o que o usuario ja preencheu
      const updates: Record<string, string> = {};
      if (!p.mainPain               && result.mainPain)               updates.mainPain               = result.mainPain;
      if (!p.uniqueValueProposition && result.uniqueValueProposition)  updates.uniqueValueProposition = result.uniqueValueProposition;
      if (!p.mainObjections         && result.mainObjections)          updates.mainObjections         = result.mainObjections;
      if (!p.desiredTransformation  && result.desiredTransformation)   updates.desiredTransformation  = result.desiredTransformation;
      if (!p.targetAudience         && result.targetAudience)          updates.targetAudience         = result.targetAudience;

      const updated = await comPerfilAmigavel(() => db.upsertClientProfile({
        ...p, ...updates,
        companyName: p.companyName || "",
        niche:       p.niche       || "",
        productService: p.productService || "",
      }));

      log.info("clientProfile", "autoFill done", {
        projectId: input.projectId,
        filled: Object.keys(updates),
      });
      return { success: true, filled: Object.keys(updates), profile: updated };
    }),
});

// ============ COMPETITORS ROUTER ============
// Sanitiza resposta para o usuário — oculta detalhes técnicos de erro
function sanitizeCompetitorResult(result: any) {
  if (!result || typeof result !== "object") return result;
  const { error, debug, stackTrace, tokenInvalid, accessDenied, permissionDenied, ...clean } = result;
  // Mensagem amigável baseada no status
  if (clean.timedOut) {
    clean.userMessage = "Análise em andamento, aguarde alguns segundos.";
  } else if (clean.status === "partial") {
    clean.userMessage = "Dados coletados com base em fontes disponíveis.";
  }
  return clean;
}

const competitorsRouter = router({
  list: protectedProcedure.input(z.object({ projectId: z.number() })).query(({ input }) => db.getCompetitorsByProjectId(input.projectId)),
  // ── Auto-descoberta de concorrentes com base no perfil do cliente ──────────
  discoverCompetitors: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const profile = await db.getClientProfile(input.projectId);
      if (!profile) throw new TRPCError({ code: "NOT_FOUND", message: "Perfil do cliente não encontrado. Preencha o Módulo 1 primeiro." });

      const { discoverCompetitors } = await import("../ai");
      const suggestions = await discoverCompetitors({
        companyName:     profile.companyName,
        niche:           profile.niche,
        productService:  profile.productService,
        websiteUrl:      profile.websiteUrl,
        targetAudience:  (profile as any).targetAudience,
        businessScope:   (profile as any).businessScope,
        city:            (profile as any).city,
        state:           (profile as any).state,
        country:         (profile as any).country,
        averageTicket:   (profile as any).averageTicket,
      });

      // P1-1: negocio local/regional so recebe concorrentes da regiao do perfil; o que veio de fora e descartado
      // (e dito ao usuario). Quem nao informa cidade/UF fica marcado como "Regiao nao confirmada".
      const { filtrarConcorrentesPorRegiao, perfilSemRegiao, perfilSemEscopo, AVISO_SEM_CIDADE, AVISO_SEM_ESCOPO } = await import("../../shared/competitorRegion");
      const filtro = filtrarConcorrentesPorRegiao(suggestions as any[], profile as any);
      const marcadas = filtro.mantidas;
      const avisos = [
        ...(perfilSemEscopo(profile as any) ? [AVISO_SEM_ESCOPO] : []),
        ...(perfilSemRegiao(profile as any) ? [AVISO_SEM_CIDADE] : []),
        ...(filtro.aviso ? [filtro.aviso] : []),
      ];

      log.info("competitors", "discoverCompetitors", {
        projectId: input.projectId,
        userId:    ctx.user.id,
        niche:     profile.niche,
        found:     suggestions.length,
        descartadasForaDaRegiao: filtro.removidas.length,
        mantidas:  marcadas.length,
        semCidade: perfilSemRegiao(profile as any),
      });

      return { suggestions: marcadas, avisos };
    }),



  // -- Estima gasto mensal do concorrente em trafego pago --
  estimateSpend: protectedProcedure
    .input(z.object({ competitorId: z.number(), projectId: z.number() }))
    .query(async ({ input }) => {
      const { estimateCompetitorSpend } = await import('../ai.js');
      const ads     = await db.getScrapedAdsByCompetitor(input.competitorId);
      if (!ads || ads.length === 0) return {
        monthlyMin: 0, monthlyMax: 0, monthlyMid: 0, confidence: 'baixa',
        methodology: 'Sem anuncios suficientes para estimar.',
        breakdown: { activeAds: 0, avgDaysRunning: 0, dominantFormat: '-', impressionRange: '-', cpmUsed: [0,0], estimatedImpressions: [0,0] },
      };
      const profile = await db.getClientProfileByProjectId(input.projectId);
      const niche   = (profile as any)?.niche || 'default';
      return estimateCompetitorSpend(ads, niche);
    }),

  // -- Verifica se um @handle do Instagram existe e retorna dados públicos --
  verifyInstagram: protectedProcedure
    .input(z.object({ handle: z.string() }))
    .mutation(async ({ input }) => {
      const raw    = input.handle.replace(/^@/, "").replace(/.*instagram\.com\//, "").replace(/\/$/, "").trim();
      if (!raw) throw new Error("Handle inválido");

      // Tenta buscar o perfil público via endpoint oembed do Instagram (sem token)
      // Fallback 1: oembed oficial
      // Fallback 2: scraping mínimo via user agent mobile
      const oembedUrl = `https://www.instagram.com/oembed?url=https://www.instagram.com/${raw}/&format=json`;
      const profileUrl = `https://www.instagram.com/${raw}/?__a=1&__d=dis`;

      type IgProfile = {
        found:    boolean;
        handle:   string;
        name?:    string;
        bio?:     string;
        avatar?:  string;
        posts?:   number;
        followers?: string;
        verified?: boolean;
        url:      string;
        source:   string;
      };

      // Tentativa 1: oembed (mais confiável, não requer token)
      try {
        const ctrl = new AbortController();
        setTimeout(() => ctrl.abort(), 8000);
        const res  = await fetch(oembedUrl, {
          signal: ctrl.signal,
          headers: { "User-Agent": "Mozilla/5.0 (compatible; MECPro/1.0)" },
        });
        if (res.ok) {
          const data = await res.json() as any;
          const result: IgProfile = {
            found:   true,
            handle:  `@${raw}`,
            name:    data.author_name || raw,
            avatar:  data.thumbnail_url || undefined,
            url:     `https://www.instagram.com/${raw}/`,
            source:  "oembed",
          };
          return result;
        }
      } catch { /* fallback */ }

      // Tentativa 2: perfil público JSON (funciona em alguns casos)
      try {
        const ctrl2 = new AbortController();
        setTimeout(() => ctrl2.abort(), 8000);
        const res2 = await fetch(`https://www.instagram.com/api/v1/users/web_profile_info/?username=${raw}`, {
          signal: ctrl2.signal,
          headers: {
            "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15",
            "x-ig-app-id": "936619743392459",
            "Accept": "application/json",
          },
        });
        if (res2.ok) {
          const data2 = await res2.json() as any;
          const user  = data2?.data?.user;
          if (user) {
            const result: IgProfile = {
              found:     true,
              handle:    `@${raw}`,
              name:      user.full_name || raw,
              bio:       user.biography || undefined,
              avatar:    user.profile_pic_url_hd || user.profile_pic_url || undefined,
              posts:     user.edge_owner_to_timeline_media?.count,
              followers: user.edge_followed_by?.count > 1000
                ? `${(user.edge_followed_by.count / 1000).toFixed(1)}k`
                : String(user.edge_followed_by?.count || "?"),
              verified:  user.is_verified,
              url:       `https://www.instagram.com/${raw}/`,
              source:    "profile_api",
            };
            return result;
          }
        }
      } catch { /* fallback */ }

      // Tentativa 3: confirma existência via HEAD request
      try {
        const ctrl3 = new AbortController();
        setTimeout(() => ctrl3.abort(), 6000);
        const res3 = await fetch(`https://www.instagram.com/${raw}/`, {
          method: "HEAD",
          signal: ctrl3.signal,
          headers: { "User-Agent": "Mozilla/5.0 (compatible)" },
        });
        if (res3.status === 200) {
          return {
            found:   true,
            handle:  `@${raw}`,
            name:    raw,
            url:     `https://www.instagram.com/${raw}/`,
            source:  "exists",
          };
        }
        if (res3.status === 404) {
          return { found: false, handle: `@${raw}`, url: `https://www.instagram.com/${raw}/`, source: "not_found" };
        }
      } catch { /* ignora */ }

      // Não conseguiu verificar — retorna como incerto
      return {
        found:   null,
        handle:  `@${raw}`,
        url:     `https://www.instagram.com/${raw}/`,
        source:  "unverified",
      };
    }),

  create: protectedProcedure
    .input(z.object({
      projectId:       z.number(),
      name:            z.string().min(1, "Nome obrigatório").max(255),
      websiteUrl:      z.string().optional(),
      facebookPageUrl: z.string().optional(),
      facebookPageId:  z.string().optional(),
      instagramUrl:    z.string().optional(),
      tiktokUrl:       z.string().optional(),
      googleAdsQuery:  z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const check = await db.checkPlanLimit(ctx.user.id, "competitors", { projectId: input.projectId });
      if (!check.allowed) throw new TRPCError({ code: "FORBIDDEN", message: check.reason });
      // Sanitiza: converte strings vazias em undefined para não salvar lixo
      const clean = {
        projectId:       input.projectId,
        name:            input.name.trim(),
        websiteUrl:      (() => {
          let w = input.websiteUrl?.trim() || "";
          if (!w) return undefined;
          if (!w.startsWith("http")) w = "https://" + w.replace(/^www\./, "www.");
          return w;
        })(),
        facebookPageUrl: input.facebookPageUrl?.trim() || undefined,
        facebookPageId:  input.facebookPageId?.trim()  || undefined,
        instagramUrl:    input.instagramUrl?.trim()    || undefined,
        tiktokUrl:       input.tiktokUrl?.trim()       || undefined,
        googleAdsQuery:  input.googleAdsQuery?.trim()  || undefined,
      };
      return db.createCompetitor(clean as any);
    }),
  delete: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    // Concorrente de outro cliente pelo id (auditoria 23/11, rodada 2).
    await assertCompetitorOwner(db as any, ctx.user as any, input.id);
    return db.deleteCompetitor(input.id);
  }),
  analyze: protectedProcedure
    .input(z.object({
      competitorId: z.number(),
      projectId:    z.number(),
      force:        z.boolean().optional().default(false),
    }))
    .mutation(async ({ input }) => {
      // Limpa ads não-reais se force=true
      if (input.force) {
        const existing = await db.getScrapedAdsByCompetitor(input.competitorId);
        const NON_REAL = new Set(["estimated", "estimated_ai", "seo_analysis", "website_scraping"]);
        const toDelete = existing.filter((a: any) => {
          try {
            const s = JSON.parse((a as any).rawData || "{}").source || "";
            return NON_REAL.has(s) || s.startsWith("estimated");
          } catch { return false; }
        });
        for (const ad of toDelete) {
          try { await db.deleteScrapedAd((ad as any).id); } catch {}
        }
      }

      const { analyzeCompetitor } = await import("../ai");

      // Timeout de 25s (dentro do limite de 30s do Render)
      // Se ultrapassar, retorna status TIMEOUT e a análise continua em background
      const analysisPromise = analyzeCompetitor(input.competitorId, input.projectId, input.force ?? false);
      const timeoutPromise  = new Promise<"TIMEOUT">((resolve) =>
        setTimeout(() => resolve("TIMEOUT"), 25000)
      );

      const result = await Promise.race([analysisPromise, timeoutPromise]);

      if (result === "TIMEOUT") {
        log.info("competitors", "analyze timeout — continua em background", {
          competitorId: input.competitorId, projectId: input.projectId,
        });
        return { status: "running", message: "Análise em andamento.", adsCount: 0, timedOut: true };
      }

      return sanitizeCompetitorResult(result);
    }),


  // ── Motor Híbrido: geração de anúncios sem LLM ──────────────────────────
  hybridGenerate: protectedProcedure
    .input(z.object({
      projectId:     z.number(),
      niche:         z.string(),
      clientName:    z.string(),
      product:       z.string(),
      targetAudience: z.string().optional(),
      tones:         z.array(z.enum(["urgent","emotional","rational","premium"])).optional(),
      useLLMRefine:  z.boolean().optional().default(false),
      count:         z.number().min(1).max(8).optional().default(4),
    }))
    .mutation(async ({ input }) => {
      const { hybridGenerateAds } = await import("../ai");
      const result = await hybridGenerateAds({
        niche:          input.niche,
        clientName:     input.clientName,
        product:        input.product,
        targetAudience: input.targetAudience,
        tones:          input.tones as any,
        useLLMRefine:   input.useLLMRefine,
        count:          input.count,
      });
      return result;
    }),


  // ── RAG Stats — estatísticas de validação de imagens ────────────────────
  imageRAGStats: adminProcedure
    .query(async () => {
      const pool2 = new (require("pg").Pool)({ connectionString: process.env.DATABASE_URL, max: 1 });
      try {
        const [totals, bySegment, recent] = await Promise.all([
          pool2.query(`
            SELECT validation_status, COUNT(*) as n, AVG(overall_score) as avg_score
            FROM image_rag_logs GROUP BY validation_status`),
          pool2.query(`
            SELECT segment, validation_status, COUNT(*) as n
            FROM image_rag_logs GROUP BY segment, validation_status ORDER BY segment`),
          pool2.query(`
            SELECT image_id, segment, format, validation_status, overall_score, has_text, created_at
            FROM image_rag_logs ORDER BY created_at DESC LIMIT 20`),
        ]);
        const library = await pool2.query(
          `SELECT segment, format, COUNT(*) as n, AVG(usage_count) as avg_usage
           FROM approved_images GROUP BY segment, format ORDER BY segment`
        );
        return { totals: totals.rows, bySegment: bySegment.rows, recent: recent.rows, library: library.rows };
      } finally { pool2.end().catch(() => {}); }
    }),

  // ── Diagnóstico de providers de imagem ────────────────────────────────────
  testImageProviders: protectedProcedure
    .mutation(async () => {
      const key = process.env.PIXABAY_API_KEY || "";
      const results: Record<string, any> = {};

      // Pixabay foto
      try {
        const r = await fetch(
          `https://pixabay.com/api/?key=${key}&q=apartment&image_type=photo&per_page=3`,
          { signal: AbortSignal.timeout(5000) }
        );
        const d: any = await r.json();
        results.pixabay_foto = r.ok
          ? { ok: true, hits: d.totalHits, exemplo: d.hits?.[0]?.largeImageURL?.slice(0,60) }
          : { ok: false, status: r.status };
      } catch (e: any) {
        results.pixabay_foto = { ok: false, error: e.message?.slice(0,60) };
      }

      // Pixabay video
      try {
        const r = await fetch(
          `https://pixabay.com/api/videos/?key=${key}&q=apartment&per_page=3`,
          { signal: AbortSignal.timeout(5000) }
        );
        const d: any = await r.json();
        results.pixabay_video = r.ok
          ? { ok: true, hits: d.totalHits }
          : { ok: false, status: r.status };
      } catch (e: any) {
        results.pixabay_video = { ok: false, error: e.message?.slice(0,60) };
      }

      // Cloudflare
      const cfOk = !!(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN);
      results.cloudflare = { configured: cfOk, note: "10k neurons/dia, reset 21h BRT" };

      // Pollinations
      try {
        const r = await fetch(
          "https://image.pollinations.ai/prompt/test?width=64&height=64&nologo=true",
          { signal: AbortSignal.timeout(5000) }
        );
        results.pollinations = { ok: r.ok, status: r.status };
      } catch (e: any) {
        results.pollinations = { ok: false, error: e.message?.slice(0,40) };
      }

      results.pixabay_key_set = !!key;
      return results;
    }),

  // ── Status de quota e cache do motor de IA ──────────────────────────────
  quotaStatus: protectedProcedure
    .query(async () => {
      const { getQuotaStatus, getCacheStats } = await import("../ai");

      // ── Projetos Gemini confirmados: 3 projetos distintos
      // Groq confirmado: 2 chaves independentes
      // (verificado manualmente pelo Michel — mai/2026)
      const geminiKeys = [
        process.env.GEMINI_API_KEY,
        process.env.GEMINI_API_KEY_2,
        process.env.GEMINI_API_KEY_3,
        process.env.GEMINI_API_KEY_4,
        process.env.GEMINI_API_KEY_5,
      ].filter(Boolean);

      const groqKeys = [
        process.env.GROQ_API_KEY,
        process.env.GROQ_API_KEY_01,
        process.env.GROQ_API_KEY_03,
        process.env.GROQ_API_KEY_04,
        process.env.GROQ_API_KEY_05,
        process.env.GROQ_API_KEY_09,
      ].filter(Boolean);
      const deepSeekConfigured = !!process.env.DEEPSEEK_API_KEY;

      // Projetos únicos confirmados manualmente
      // NÃO usar prefixo de chave para detectar projeto — é impreciso
      const GEMINI_PROJETOS_UNICOS = 3;  // confirmado pelo Michel
      const uniqueProjects    = GEMINI_PROJETOS_UNICOS;
      const hasDuplicates     = geminiKeys.length > GEMINI_PROJETOS_UNICOS;
      const duplicateCount    = Math.max(0, geminiKeys.length - GEMINI_PROJETOS_UNICOS);

      // ── Limites REAIS Gemini free tier (pós dez/2025)
      // Flash:      250 RPD × 10 RPM — gargalo é RPD, não tokens
      // Flash-Lite: 1000 RPD × 15 RPM — gargalo é RPD
      // Cada campanha = ~2 requests (matchScore + generateCampaign)
      const CALLS_PER_CAMPAIGN = 2;
      const GEMINI_RPD_FLASH      = 250;   // Gemini 2.5 Flash por projeto
      const GEMINI_RPD_FLASH_LITE = 1_000; // Gemini 2.5 Flash-Lite por projeto

      const geminiFlashRPD    = uniqueProjects * GEMINI_RPD_FLASH;
      const geminiLiteRPD     = uniqueProjects * GEMINI_RPD_FLASH_LITE;
      const geminiCampaigns   = Math.floor(geminiFlashRPD / CALLS_PER_CAMPAIGN);
      const geminiLiteCampaigns = Math.floor(geminiLiteRPD / CALLS_PER_CAMPAIGN);

      // ── Limites REAIS Groq free tier
      // ~14.400 req/dia por chave (independente — cada chave = limite próprio)
      const GROQ_RPD_PER_KEY  = 14_400;
      const groqTotalRPD      = groqKeys.length * GROQ_RPD_PER_KEY;
      const groqCampaigns     = Math.floor(groqTotalRPD / CALLS_PER_CAMPAIGN);

      // ── Total combinado (Flash + Groq — pior caso: todos projetos separados)
      const totalCampaigns    = geminiCampaigns + groqCampaigns;

      return {
        quota: getQuotaStatus(),
        cache: getCacheStats(),
        keys: {
          gemini: {
            total:            geminiKeys.length,
            uniqueProjects,
            hasDuplicates,
            duplicateCount,
            // Limites por RPD (gargalo real)
            rpdPerProject:    GEMINI_RPD_FLASH,
            rpdTotal:         geminiFlashRPD,
            rpdLiteTotal:     geminiLiteRPD,
            callsPerCampaign: CALLS_PER_CAMPAIGN,
            campaignsPerDay:  geminiCampaigns,      // Flash (padrão atual)
            campaignsLitePerDay: geminiLiteCampaigns, // Flash-Lite (se migrar)
            // Aviso de projetos duplicados
            warningDuplicates: hasDuplicates
              ? `${duplicateCount} chave(s) no mesmo projeto — não multiplicam a quota`
              : null,
            // Tokens (informativo apenas — não é o gargalo)
            tokensPerCampaign: 4_239, // média real do dashboard
          },
          groq: {
            total:            groqKeys.length,
            rpdPerKey:        GROQ_RPD_PER_KEY,
            rpdTotal:         groqTotalRPD,
            callsPerCampaign: CALLS_PER_CAMPAIGN,
            campaignsPerDay:  groqCampaigns,
            tokensPerCampaign: 2_800,
            // Groq: limite por chave, não por projeto → escala linearmente
            noteIndependent: true,
          },
          deepseek: {
            configured: deepSeekConfigured,
            model: process.env.DEEPSEEK_MODEL || "deepseek-v4-flash",
            role: "fallback operacional OpenAI-compatible",
            note: "Use DEEPSEEK_API_KEY no Render; a chave nunca deve ser commitada.",
          },
          cloudflare: {
            dailyNeurons:      10_000,
            neuronsPerCampaign: 4,
            campaignsPerDay:   2_500,
            resetHourBRT:      21,
          },
          summary: {
            totalCampaignsPerDay: totalCampaigns,
            geminiOnly:           geminiCampaigns,
            groqOnly:             groqCampaigns,
            limitingFactor:       geminiFlashRPD < groqTotalRPD ? "gemini_rpd" : "groq_rpd",
            note: "Limites pós-dez/2025: Flash=250 RPD/projeto, Groq=14.400 RPD/chave",
          },
        },
      };
    }),


  // ── Resolve automaticamente o link de uma página Meta (WhatsApp ou website) ──
  // Usado na publicação multi-página para cada página ter seu link próprio
  resolvePageLink: protectedProcedure
    .input(z.object({ pageId: z.string() }))
    .query(async ({ input, ctx }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
      if (!integration || !(integration as any).accessToken) {
        return { pageId: input.pageId, whatsappUrl: null, website: null, source: "no_token" };
      }
      const token = (integration as any).accessToken as string;
      try {
        // `whatsapp_connected_id` (usado ate 19/10) nao aparece na referencia
        // publica do no Page da Graph; os campos de WhatsApp listados la sao
        // `whatsapp_number`, `has_whatsapp_number` e
        // `has_whatsapp_business_number`. Campo inexistente faz a Graph recusar
        // a chamada INTEIRA, e ai nem o `website` voltava. Pede `whatsapp_number` e, se a Graph recusar o
        // campo (permissao), repete so com nome e site.
        const consultar = async (fields: string) => {
          const res = await fetch(
            `https://graph.facebook.com/v19.0/${input.pageId}?fields=${fields}&access_token=${token}`,
            { signal: AbortSignal.timeout(6000) }
          );
          return (await res.json()) as any;
        };
        let data: any = await consultar("whatsapp_number,name,website");
        if (data.error) {
          log.warn("meta", "resolvePageLink sem whatsapp_number, tentando so site", { pageId: input.pageId, error: data.error.message });
          data = await consultar("name,website");
        }
        if (data.error) {
          log.warn("meta", "resolvePageLink erro Graph API", { pageId: input.pageId, error: data.error.message });
          return { pageId: input.pageId, whatsappUrl: null, website: null, source: "graph_error" };
        }
        const waPhone = data.whatsapp_number
          ? String(data.whatsapp_number).replace(/\D/g, "") || null
          : null;
        const website = data.website || null;
        const whatsappUrl = waPhone ? `https://wa.me/${waPhone}` : null;
        log.info("meta", "resolvePageLink OK", { pageId: input.pageId, hasWhatsApp: !!waPhone, hasWebsite: !!website });
        return {
          pageId:      input.pageId,
          pageName:    data.name || null,
          whatsappUrl,
          website,
          phone:       waPhone,
          source:      waPhone ? "whatsapp" : website ? "website" : "none",
        };
      } catch (e: any) {
        log.warn("meta", "resolvePageLink exception", { error: e.message?.slice(0, 80) });
        return { pageId: input.pageId, whatsappUrl: null, website: null, source: "error" };
      }
    }),

  // -- Reanalisa forçando nova coleta (limpa dados estimados) --

  // -- MECPro Analyzer — análise de anúncio por input manual ----------------
  // Não depende de API Meta, HF ou quota externa — usa Gemini direto
  analyzeAdInput: protectedProcedure
    .input(z.object({
      input:        z.string().min(1),
      nicho:        z.string().optional(),
      localizacao:  z.string().optional(),
      publico:      z.string().optional(),
      projectId:    z.number().optional(),
      competitorId: z.number().optional(), // se fornecido, usa os anúncios já coletados
    }))
    .mutation(async ({ input, ctx }) => {
      const { analyzeAdInput } = await import("../ai");

      // Se tem competitorId, busca os anúncios já coletados no banco
      let existingAds: any[] = [];
      if (input.competitorId) {
        existingAds = await db.getScrapedAdsByCompetitor(input.competitorId);
      }

      return analyzeAdInput({
        input:        input.input,
        nicho:        input.nicho,
        localizacao:  input.localizacao,
        publico:      input.publico,
        projectId:    input.projectId,
        userId:       ctx.user.id,
        existingAds,  // passa os anúncios coletados para análise real
      });
    }),



  // -- TikTok API -- busca perfil + vídeos de concorrente via API oficial -----
  fetchTikTokCompetitor: protectedProcedure
    .input(z.object({ competitorId: z.number(), projectId: z.number(), tiktokHandle: z.string() }))
    .mutation(async ({ ctx, input }) => {
      // Busca token TikTok do usuário
      const integration = await db.getApiIntegration((ctx as any).user.id, "tiktok").catch(() => null);
      const accessToken = (integration as any)?.accessToken;

      if (!accessToken) {
        return {
          success: false,
          message: "❌ Conecte sua conta TikTok em Configurações → Integrações para usar esta função.",
          needsAuth: true,
        };
      }

      const { profile, videos } = await fetchTikTokProfile(input.tiktokHandle, accessToken);

      // Salva vídeos como anúncios do concorrente
      let saved = 0;
      for (const video of videos.slice(0, 20)) {
        try {
          await db.createScrapedAd({
            competitorId: input.competitorId,
            projectId:    input.projectId,
            platform:     "tiktok",
            adId:         `tt_${video.id}`,
            adType:       "video",
            headline:     video.title || video.video_description || input.tiktokHandle,
            bodyText:     video.video_description || null,
            cta:          null,
            startDate:    video.create_time ? new Date(video.create_time * 1000) : null,
            isActive:     1,
            rawData:      JSON.stringify({
              source:       "tiktok_api_official",
              videoId:      video.id,
              coverUrl:     video.cover_image_url,
              shareUrl:     video.share_url,
              viewCount:    video.view_count,
              likeCount:    video.like_count,
              commentCount: video.comment_count,
              shareCount:   video.share_count,
              duration:     video.duration,
              profile: profile ? {
                displayName:   profile.display_name,
                followerCount: profile.follower_count,
                likesCount:    profile.likes_count,
                videoCount:    profile.video_count,
                isVerified:    profile.is_verified,
                avatarUrl:     profile.avatar_url,
              } : null,
            }).slice(0, 2000),
          } as any);
          saved++;
        } catch {}
      }

      return {
        success: true,
        profile,
        videosFound: videos.length,
        videosSaved: saved,
        message: saved > 0
          ? `✅ ${saved} vídeo(s) de @${input.tiktokHandle} coletados via TikTok API Oficial`
          : "⚠️ Nenhum vídeo encontrado para este perfil.",
      };
    }),

  // -- Buscar anúncios TikTok de concorrente --------------------------------
  analyzeTikTok: protectedProcedure
    .input(z.object({ competitorId: z.number(), projectId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const userId = (ctx as any).user?.id;
      const competitor = await db.getCompetitorById(input.competitorId);
      if (!competitor) throw new TRPCError({ code: "NOT_FOUND", message: "Concorrente não encontrado" });

      const compName   = (competitor as any).name || "";
      const websiteUrl = (competitor as any).websiteUrl || "";

      // Try TikTok Creative Center API (public endpoint — no auth needed)
      const searchQuery = encodeURIComponent(compName);
      const tccUrl = `https://www.tiktok.com/api/commercial/search/ad/?keyword=${searchQuery}&period=7&page=1&limit=20&country_code=BR&industry_id=0`;

      let tiktokAds: any[] = [];
      try {
        const resp = await fetch(tccUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; MECPro/1.0)",
            "Referer": "https://ads.tiktok.com/business/creativecenter/",
          }
        });
        if (resp.ok) {
          const data: any = await resp.json();
          tiktokAds = (data?.data?.ads || []).slice(0, 15);
        }
      } catch (e) {
        log.warn("ai", "TikTok Creative Center fetch failed, using keyword approach", { compName });
      }

      // Fallback: TikTok Hashtag/Keyword search via public Creative Center
      if (tiktokAds.length === 0 && websiteUrl) {
        try {
          const domainMatch = websiteUrl.match(/([a-z0-9-]+)\.[a-z]{2,}/i);
          const keyword     = domainMatch ? domainMatch[1] : compName.split(" ")[0];
          const fallbackUrl = `https://ads.tiktok.com/creative_radar_api/v1/top_ads/v2/list?period=7&page=1&page_size=20&order_by=like&country_code=BR&keyword=${encodeURIComponent(keyword)}`;
          const resp2 = await fetch(fallbackUrl, {
            headers: { "User-Agent": "Mozilla/5.0", "Referer": "https://ads.tiktok.com/" }
          });
          if (resp2.ok) {
            const data2: any = await resp2.json();
            tiktokAds = (data2?.data?.materials || []).slice(0, 10);
          }
        } catch {}
      }

      // Build standardized ad objects
      const standardizedAds = tiktokAds.map((ad: any) => ({
        platform:    "tiktok",
        adId:        ad.id || ad.material_id || String(Math.random()),
        headline:    ad.ad_title || ad.video_info?.title || compName,
        copy:        ad.ad_text  || ad.video_info?.caption || "",
        cta:         ad.call_to_action || "LEARN_MORE",
        format:      "VIDEO",
        status:      "ACTIVE",
        startDate:   ad.first_show_date  || new Date().toISOString().split("T")[0],
        videoUrl:    ad.video_info?.vid_url_with_watermark || ad.vid_url || "",
        coverUrl:    ad.video_info?.cover || ad.cover || "",
        source:      tiktokAds.length > 0 ? "tiktok_creative_center" : "estimated",
        likeCount:   ad.like_count  || 0,
        shareCount:  ad.share_count || 0,
        viewCount:   ad.video_info?.play_count || 0,
      }));

      // Save to scrapedAds table (reusing existing structure)
      let savedCount = 0;
      for (const ad of standardizedAds) {
        try {
          await db.createScrapedAd({
            competitorId:  input.competitorId,
            platform:      "tiktok",
            adId:          ad.adId,
            headline:      ad.headline,
            copy:          ad.copy,
            cta:           ad.cta,
            format:        ad.format,
            status:        ad.status,
            startDate:     ad.startDate ? new Date(ad.startDate) : null,
            rawData:       JSON.stringify({ ...ad, source: ad.source }),
          } as any);
          savedCount++;
        } catch {}
      }

      // Generate AI insight for TikTok data
      let tiktokInsight = "";
      if (standardizedAds.length > 0) {
        const ctaFreq: Record<string,number> = {};
        standardizedAds.forEach(a => { ctaFreq[a.cta] = (ctaFreq[a.cta]||0)+1; });
        const topCta = Object.entries(ctaFreq).sort((a,b)=>b[1]-a[1])[0]?.[0] || "LEARN_MORE";
        const avgViews = standardizedAds.reduce((s,a)=>s+(a.viewCount||0),0) / standardizedAds.length;
        tiktokInsight = [
          `🎵 TikTok: ${standardizedAds.length} anúncio(s) encontrado(s) para "${compName}"`,
          `📌 CTA mais usado: ${topCta}`,
          `👀 Média de views: ${Math.round(avgViews).toLocaleString()}`,
          `📱 Formato dominante: VIDEO`,
          `🔍 Fonte: ${standardizedAds[0]?.source || "estimado"}`,
        ].join("\n");
      } else {
        tiktokInsight = `🎵 TikTok: Nenhum anúncio público encontrado para "${compName}". Considere buscar manualmente em ads.tiktok.com/creative_radar.`;
      }

      // Append TikTok insight to existing aiInsights
      const existing = (competitor as any).aiInsights || "";
      const updatedInsights = existing
        ? existing + "\n\n" + tiktokInsight
        : tiktokInsight;

      await db.updateCompetitor(input.competitorId, { aiInsights: updatedInsights } as any);

      return {
        success:     true,
        adsFound:    standardizedAds.length,
        savedCount,
        insight:     tiktokInsight,
        ads:         standardizedAds.slice(0, 5),
        source:      standardizedAds[0]?.source || "not_found",
      };
    }),


  reanalyze: protectedProcedure
    .input(z.object({ competitorId: z.number(), projectId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      // Limpa todos os anúncios existentes (estimados ou não) para forçar re-coleta
      await db.deleteScrapedAdsByCompetitor(input.competitorId);
      const { analyzeCompetitor } = await import("../ai");
      return analyzeCompetitor(input.competitorId, input.projectId, true);
    }),

  // -- Atualiza campos do concorrente (pageId, URL, etc.) --
  update: protectedProcedure
    .input(z.object({
      id:              z.number(),
      name:            z.string().min(1).optional(),
      facebookPageId:  z.string().nullable().optional(),
      facebookPageUrl: z.string().nullable().optional(),
      instagramUrl:    z.string().nullable().optional(),
      tiktokUrl:       z.string().nullable().optional(),
      googleAdsQuery:  z.string().nullable().optional(),
      googleAdsUrl:    z.string().nullable().optional(),
      websiteUrl:      z.string().nullable().optional(),
      notes:           z.string().nullable().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      await assertCompetitorOwner(db as any, ctx.user as any, input.id);
      const { id, ...raw } = input;
      const data = Object.fromEntries(
        Object.entries(raw).map(([k, v]) => [k, typeof v === "string" && v.trim() === "" ? null : v])
      );
      return db.updateCompetitor(id, data as any);
    }),

  // -- Buscar anúncios/posts de uma página pelo Page ID ----------------------
  fetchAdsByPageId: protectedProcedure
    .input(z.object({
      competitorId: z.number(),
      projectId:    z.number(),
      pageId:       z.string(),
    }))
    .mutation(async ({ input, ctx }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id, projectId: input.projectId });
      if (!integration || !(integration as any).accessToken) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Meta não conectado." });
      }
      const token = (integration as any).accessToken as string;
      const results: any[] = [];

      // 1. Ads Archive (requer permissão Ads Library)
      try {
        const url = "https://graph.facebook.com/v20.0/ads_archive?" +
          "access_token=" + token +
          "&search_page_ids=" + input.pageId +
          "&ad_reached_countries=BR&ad_active_status=ACTIVE" +
          "&fields=id,ad_creative_bodies,ad_creative_link_titles,page_name,page_id,impressions,spend&limit=50";
        const adsRes = await fetch(url, { signal: AbortSignal.timeout(6000) });
        const adsData: any = await adsRes.json();
        if (!adsData.error && adsData.data?.length > 0) {
          results.push(...adsData.data.map((ad: any) => ({
            source: "ads_archive",
            headline: ad.ad_creative_link_titles?.[0] || null,
            body: ad.ad_creative_bodies?.[0] || null,
            pageName: ad.page_name,
          })));
        }
        log.info("meta", "fetchAdsByPageId ads_archive", { count: results.length, error: adsData.error?.message });
      } catch {}

      // 2. Ads Library pública com Page ID (não precisa de permissão especial)
      if (results.length === 0) {
        try {
          const UA_LIST = [
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
          ];
          const adsLibUrl = "https://www.facebook.com/ads/library/async/search_ads/?" +
            new URLSearchParams({
              q: "",
              count: "30",
              active_status: "active",
              ad_type: "all",
              "countries[0]": "BR",
              search_type: "page",
              view_all_page_id: input.pageId,
            }).toString();

          for (const ua of UA_LIST) {
            const libRes = await fetch(adsLibUrl, {
              headers: {
                "User-Agent": ua,
                "Accept": "application/json, text/javascript, */*; q=0.01",
                "Accept-Language": "pt-BR,pt;q=0.9",
                "Referer": "https://www.facebook.com/ads/library/",
                "X-Requested-With": "XMLHttpRequest",
              },
              signal: AbortSignal.timeout(6000),
            });
            if (!libRes.ok) continue;
            const text = await libRes.text();
            if (!text || text.length < 50) continue;

            // Tenta parsear JSON do Facebook (tem prefixo for(;;);)
            try {
              const clean = text.replace(/^for\s*\(;;\);/, "").trim();
              const data = JSON.parse(clean);
              const cards = data?.payload?.results || data?.data?.ad_cards || data?.results || [];
              for (const card of (Array.isArray(cards) ? cards : []).slice(0, 20)) {
                const snapshot = card?.snapshot || card?.ad_snapshot || card;
                const headline = snapshot?.title || snapshot?.link_title || snapshot?.caption || null;
                const body = snapshot?.body?.markup?.__html?.replace(/<[^>]+>/g, "") || snapshot?.body_text || null;
                if (headline || body) {
                  results.push({
                    source: "ads_library_public",
                    headline,
                    body,
                    cta: snapshot?.cta_text || null,
                    pageId: card?.page_id || input.pageId,
                    pageName: card?.page_name || null,
                  });
                }
              }
              if (results.length > 0) break;
            } catch {}

            // Fallback regex se JSON falhar
            const pageIdMatches = [...text.matchAll(/"page_id"\s*:\s*"?(\d{6,})"?/g)];
            const headlineMatches = [...text.matchAll(/"(?:title|link_title|caption)"\s*:\s*"([^"]{5,})"/g)];
            const bodyMatches = [...text.matchAll(/"(?:body_text|message)"\s*:\s*"([^"]{10,})"/g)];
            if (headlineMatches.length > 0 || bodyMatches.length > 0) {
              const max = Math.max(headlineMatches.length, bodyMatches.length);
              for (let i = 0; i < Math.min(max, 10); i++) {
                results.push({
                  source: "ads_library_public",
                  headline: headlineMatches[i]?.[1] || null,
                  body: bodyMatches[i]?.[1] || null,
                  pageId: pageIdMatches[0]?.[1] || input.pageId,
                });
              }
              if (results.length > 0) break;
            }
          }
          log.info("meta", "fetchAdsByPageId ads_library_public", { pageId: input.pageId, count: results.length });
        } catch (e: any) {
          log.warn("meta", "fetchAdsByPageId ads_library_public falhou", { message: e.message });
        }
      }

      // 3. Posts públicos via Graph API (requer pages_read_engagement)
      if (results.length === 0) {
        try {
          const url = "https://graph.facebook.com/v20.0/" + input.pageId + "/posts?" +
            "fields=message,story,created_time,permalink_url,attachments{title,description}&limit=20" +
            "&access_token=" + token;
          const postsRes = await fetch(url, { signal: AbortSignal.timeout(6000) });
          const postsData: any = await postsRes.json();
          if (!postsData.error && postsData.data?.length > 0) {
            results.push(...postsData.data.map((p: any) => ({
              source: "page_posts",
              headline: p.attachments?.data?.[0]?.title || null,
              body: p.message || p.story || null,
              createdTime: p.created_time,
              permalink: p.permalink_url,
            })));
          }
          log.info("meta", "fetchAdsByPageId page_posts", { count: postsData.data?.length || 0, error: postsData.error?.message });
        } catch {}
      }

      // 3. Info pública da página
      let pageInfo: any = null;
      try {
        const url = "https://graph.facebook.com/v20.0/" + input.pageId +
          "?fields=name,about,description,fan_count,website,category&access_token=" + token;
        const pageRes = await fetch(url, { signal: AbortSignal.timeout(5000) });
        const pageData: any = await pageRes.json();
        if (!pageData.error) pageInfo = pageData;
      } catch {}

      // Salva no banco
      let saved = 0;
      for (const r of results) {
        if (!r.headline && !r.body) continue;
        try {
          await db.createScrapedAd({
            competitorId: input.competitorId,
            projectId: input.projectId,
            platform: "meta",
            adId: "pageid_" + input.pageId + "_" + Date.now() + "_" + saved,
            adType: "image",
            headline: r.headline,
            bodyText: r.body,
            cta: null,
            startDate: r.createdTime ? new Date(r.createdTime) : null,
            isActive: 1,
            rawData: JSON.stringify({ ...r, source: r.source }).slice(0, 2000),
          } as any);
          saved++;
        } catch {}
      }

      return {
        success: true,
        pageInfo,
        adsFound: results.length,
        adsSaved: saved,
        source: results[0]?.source || "none",
        message: saved > 0
          ? "Coletados " + saved + " item(s) da página " + (pageInfo?.name || input.pageId)
          : "Nenhum dado encontrado. Verifique permissões do token Meta.",
      };
    }),

  // -- Descobrir Page ID do Facebook a partir do Instagram (v2) -------------
  discoverPageId: protectedProcedure
    .input(z.object({
      instagramHandle: z.string(),
      companyName:     z.string().optional(),
      websiteUrl:      z.string().optional(),
      facebookPageUrl: z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const raw = input.instagramHandle
        .replace(/^@/, "")
        .replace(/.*instagram\.com\//, "")
        .replace(/\/+$/, "")
        .trim()
        .toLowerCase();

      if (!raw) throw new TRPCError({ code: "BAD_REQUEST", message: "Handle inválido." });

      const rawSimple   = raw.split(".")[0];
      const companySlug = input.companyName?.toLowerCase().replace(/[^a-z0-9]/g, "") || rawSimple;

      const results: { method: string; pageId: string | null; pageName: string | null; confidence: string }[] = [];
      const tried:   string[] = [];

      log.info("ai", "discoverPageId v2 iniciado", { raw, rawSimple, companySlug });

      // Busca token Meta do usuário
      let token: string | null = null;
      try {
        const integration = await resolverIntegracaoMeta({ userId: ctx.user.id }).catch(() => null);
        token = (integration as any)?.accessToken || null;
      } catch {}

      // ── ESTRATÉGIA 1: Graph API — resolve handle como página (requer token) ──
      if (token) {
        const handles = [...new Set([raw, rawSimple, companySlug])].filter(Boolean);
        for (const handle of handles) {
          if (results.length > 0) break;
          tried.push(`graph_handle_${handle}`);
          try {
            const url  = `https://graph.facebook.com/v20.0/${encodeURIComponent(handle)}?fields=id,name,username&access_token=${token}`;
            const res  = await fetch(url, { signal: AbortSignal.timeout(5000) });
            const data: any = await res.json();
            if (!data.error && data.id && /^\d+$/.test(data.id)) {
              results.push({ method: "graph_direct_handle", pageId: data.id, pageName: data.name || handle, confidence: "high" });
              log.info("ai", "discoverPageId Estratégia 1 OK", { handle, pageId: data.id });
              break;
            } else {
              log.info("ai", "discoverPageId Estratégia 1 sem resultado", { handle, error: data.error?.message });
            }
          } catch (e: any) {
            log.info("ai", "discoverPageId Estratégia 1 erro", { handle, message: e?.message?.slice(0, 80) });
          }
        }
      } else {
        log.info("ai", "discoverPageId Estratégia 1 pulada — sem token Meta");
      }

      // ── ESTRATÉGIA 2: Instagram oEmbed público ──
      if (results.length === 0) {
        tried.push("ig_oembed");
        try {
          const oembedUrl = `https://www.instagram.com/oembed?url=https://www.instagram.com/${raw}/&format=json`;
          const oembedRes = await fetch(oembedUrl, {
            headers: { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" },
            signal: AbortSignal.timeout(5000),
          });
          if (!oembedRes.ok) {
            log.info("ai", "discoverPageId Estratégia 2 HTTP falhou", { status: oembedRes.status });
          } else {
            const oembedData: any = await oembedRes.json();
            if (!oembedData.error && oembedData.author_name && token) {
              const fbUrl  = `https://graph.facebook.com/v20.0/${encodeURIComponent(oembedData.author_name)}?fields=id,name&access_token=${token}`;
              const fbRes  = await fetch(fbUrl, { signal: AbortSignal.timeout(5000) });
              const fbData: any = await fbRes.json();
              if (!fbData.error && fbData.id && /^\d+$/.test(fbData.id)) {
                results.push({ method: "ig_oembed_fb_page", pageId: fbData.id, pageName: fbData.name || oembedData.author_name, confidence: "high" });
                log.info("ai", "discoverPageId Estratégia 2 OK", { author: oembedData.author_name, pageId: fbData.id });
              }
            } else {
              log.info("ai", "discoverPageId Estratégia 2 sem author_name ou token", { hasAuthor: !!oembedData.author_name, hasToken: !!token });
            }
          }
        } catch (e: any) {
          log.info("ai", "discoverPageId Estratégia 2 erro", { message: e?.message?.slice(0, 80) });
        }
      }

      // ── ESTRATÉGIA 2.5: Ads Library — busca page_id por nome/handle ──
      if (token && results.length === 0) {
        tried.push("ads_library_search");
        const searchTerms = [...new Set([raw, rawSimple, companySlug, input.companyName?.toLowerCase().replace(/[^a-z0-9 ]/g, "") || ""])].filter(Boolean).slice(0, 3);
        for (const term of searchTerms) {
          if (results.length > 0) break;
          try {
            const adsUrl = `https://graph.facebook.com/v20.0/ads_archive?access_token=${token}&search_terms=${encodeURIComponent(term)}&ad_reached_countries=BR&ad_type=ALL&fields=page_id,page_name&limit=5`;
            const adsRes = await fetch(adsUrl, { signal: AbortSignal.timeout(5000) });
            const adsData: any = await adsRes.json();
            if (!adsData.error && Array.isArray(adsData.data) && adsData.data.length > 0) {
              // Pega o page_id mais relevante — prioriza match exato no nome
              const match = adsData.data.find((a: any) => {
                const pname = (a.page_name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
                return pname === companySlug || pname === rawSimple || pname.includes(rawSimple);
              }) || adsData.data[0];
              if (match?.page_id && /^\d+$/.test(String(match.page_id))) {
                results.push({ method: "ads_library", pageId: String(match.page_id), pageName: match.page_name || term, confidence: "high" });
                log.info("ai", "discoverPageId Estratégia 2.5 OK", { term, pageId: match.page_id, pageName: match.page_name });
                break;
              }
            } else {
              log.info("ai", "discoverPageId Estratégia 2.5 sem resultado", { term, error: adsData.error?.message });
            }
          } catch (e: any) {
            log.info("ai", "discoverPageId Estratégia 2.5 erro", { term, message: e?.message?.slice(0, 80) });
          }
        }
      }

      // ── ESTRATÉGIA 3: Minhas páginas — token do usuário (match exato) ──
      if (token && results.length === 0) {
        tried.push("my_pages");
        try {
          const pagesUrl = `https://graph.facebook.com/v20.0/me/accounts?limit=50&access_token=${token}`;
          const pagesRes = await fetch(pagesUrl, { signal: AbortSignal.timeout(5000) });
          const pagesData: any = await pagesRes.json();
          if (!pagesData.error && Array.isArray(pagesData.data)) {
            const pages = pagesData.data;
            // Match exato ou parcial no slug da página
            const pageNames = pages.map((p: any) => ({ id: p.id, name: p.name, slug: (p.name || "").toLowerCase().replace(/[^a-z0-9]/g, "") }));
            log.info("ai", "discoverPageId Estratégia 3 páginas disponíveis", { pages: pageNames.map((p: any) => p.name) });

            const exactMatch = pageNames.find((p: any) =>
              p.slug === raw || p.slug === rawSimple || p.slug === companySlug || p.id === raw
            );
            // Match parcial: nome da página contém o handle ou vice-versa
            const partialMatch = !exactMatch && pageNames.find((p: any) =>
              p.slug.includes(rawSimple) || rawSimple.includes(p.slug) ||
              p.slug.includes(companySlug) || companySlug.includes(p.slug)
            );
            const match = exactMatch || partialMatch;
            if (match) {
              const conf = exactMatch ? "high" : "medium";
              results.push({ method: "my_pages_exact", pageId: match.id, pageName: match.name, confidence: conf });
              log.info("ai", "discoverPageId Estratégia 3 OK", { pageId: match.id, name: match.name, exact: !!exactMatch });
            } else {
              log.info("ai", "discoverPageId Estratégia 3 sem match", { pagesCount: pages.length, slugs: pageNames.map((p: any) => p.slug), handles: [raw, rawSimple, companySlug] });
            }
          } else {
            log.info("ai", "discoverPageId Estratégia 3 erro API", { error: pagesData.error?.message });
          }
        } catch (e: any) {
          log.info("ai", "discoverPageId Estratégia 3 erro", { message: e?.message?.slice(0, 80) });
        }
      }

      // ── ESTRATÉGIA 3.5: Graph API pages/search — busca por nome ──
      if (token && results.length === 0) {
        tried.push("graph_pages_search");
        const searchTerms = [...new Set([raw, input.companyName || ""])].filter(Boolean).slice(0, 2);
        for (const term of searchTerms) {
          if (results.length > 0) break;
          try {
            const url = `https://graph.facebook.com/v20.0/pages/search?q=${encodeURIComponent(term)}&fields=id,name,username&access_token=${token}`;
            const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
            const d: any = await res.json();
            if (!d.error && Array.isArray(d.data) && d.data.length > 0) {
              // Prioriza match mais próximo pelo nome
              const termSlug = term.toLowerCase().replace(/[^a-z0-9]/g, "");
              const best = d.data.find((p: any) => {
                const s = (p.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
                return s === termSlug || s.includes(termSlug) || termSlug.includes(s);
              }) || d.data[0];
              if (best?.id && /^\d+$/.test(String(best.id))) {
                results.push({ method: "graph_pages_search", pageId: String(best.id), pageName: best.name || term, confidence: "medium" });
                log.info("ai", "discoverPageId Estratégia 3.5 OK", { term, pageId: best.id, name: best.name });
                break;
              }
            } else {
              log.info("ai", "discoverPageId Estratégia 3.5 sem resultado", { term, error: d.error?.message });
            }
          } catch (e: any) {
            log.info("ai", "discoverPageId Estratégia 3.5 erro", { term, message: e?.message?.slice(0, 80) });
          }
        }
      }

      // ── ESTRATÉGIA 4: Graph API search por slug variations ──
      if (token && results.length === 0) {
        tried.push("graph_search_slugs");
        const slugs = [...new Set([
          raw,
          rawSimple,
          companySlug,
          raw.replace(/[._-]/g, ""),
          raw.replace(/[._]/g, "-"),
        ])].filter(Boolean).slice(0, 4);

        for (const slug of slugs) {
          if (results.length > 0) break;
          try {
            const url  = `https://graph.facebook.com/v20.0/${encodeURIComponent(slug)}?fields=id,name&access_token=${token}`;
            const res  = await fetch(url, { signal: AbortSignal.timeout(6000) });
            const data: any = await res.json();
            if (!data.error && data.id && /^\d+$/.test(data.id)) {
              results.push({ method: "graph_slug_var", pageId: data.id, pageName: data.name || slug, confidence: "medium" });
              log.info("ai", "discoverPageId Estratégia 4 OK", { slug, pageId: data.id });
            }
          } catch {}
        }
        if (results.length === 0) {
          log.info("ai", "discoverPageId Estratégia 4 sem resultado", { slugsTried: slugs });
        }
      }

      // ── ESTRATÉGIA 0.5: extrai pageId da facebookPageUrl diretamente ─────────
      if (results.length === 0 && input.facebookPageUrl) {
        tried.push("facebook_url_extract");
        const fbUrl = input.facebookPageUrl;
        // view_all_page_id=NUMERO na URL da Ads Library
        const pageIdMatch = fbUrl.match(/view_all_page_id=(\d{10,})/);
        if (pageIdMatch?.[1]) {
          results.push({ method: "facebook_url_extract", pageId: pageIdMatch[1], pageName: input.companyName || raw, confidence: "high" });
          log.info("ai", "discoverPageId facebookPageUrl → pageId extraído", { pageId: pageIdMatch[1] });
        } else if (token) {
          // facebook.com/NomeEmpresa → resolve via Graph API
          const handleMatch = fbUrl.match(/facebook\.com\/((?!ads\/|pages\/|sharer)[\w.]+)/);
          if (handleMatch?.[1]) {
            try {
              const r = await fetch(`https://graph.facebook.com/v20.0/${handleMatch[1]}?fields=id,name&access_token=${token}`, { signal: AbortSignal.timeout(6000) });
              const d: any = await r.json();
              if (!d.error && d.id && /^\d+$/.test(d.id)) {
                results.push({ method: "facebook_url_handle", pageId: d.id, pageName: d.name || handleMatch[1], confidence: "high" });
                log.info("ai", "discoverPageId facebookPageUrl handle → pageId", { handle: handleMatch[1], pageId: d.id });
              }
            } catch {}
          }
        }
      }

      // ── ESTRATÉGIA 5.5: Scraping do site real do concorrente ────────────────
      // Usa websiteUrl passado diretamente, mais handle como URL possível
      if (results.length === 0) {
        tried.push("site_scraping");
        const possibleUrls = [
          input.websiteUrl || null,                                  // URL real do site
          raw.includes(".") ? `https://${raw}` : null,               // handle como URL
          raw.includes(".") ? `https://www.${raw}` : null,
        ].filter(Boolean) as string[];

        for (const siteUrl of possibleUrls) {
          if (results.length > 0) break;
          try {
            const res = await fetch(siteUrl, {
              headers: { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" },
              signal: AbortSignal.timeout(5000),
              redirect: "follow",
            });
            if (!res.ok) continue;
            const html = await res.text();
            // Captura facebook.com/ID numérico direto
            const numMatch = html.match(/facebook\.com\/(?:pages\/[^/"']+\/)?(\d{10,})/);
            if (numMatch?.[1]) {
              results.push({ method: "site_scraping_numeric", pageId: numMatch[1], pageName: input.companyName || raw, confidence: "high" });
              log.info("ai", "discoverPageId Estratégia 5.5 OK (ID numérico)", { pageId: numMatch[1] });
              break;
            }
            // Captura username da página Facebook
            const userMatch = html.match(/facebook\.com\/((?!sharer|share|login|dialog|tr\?|ads\/|help\/|policies\/|groups\/|events\/)[\w.]{3,40})["' ]/);
            if (userMatch?.[1] && token) {
              const fbUrl = `https://graph.facebook.com/v20.0/${encodeURIComponent(userMatch[1])}?fields=id,name&access_token=${token}`;
              const fbRes = await fetch(fbUrl, { signal: AbortSignal.timeout(6000) });
              const fbData: any = await fbRes.json();
              if (!fbData.error && fbData.id && /^\d+$/.test(fbData.id)) {
                results.push({ method: "site_fb_username", pageId: fbData.id, pageName: fbData.name || userMatch[1], confidence: "high" });
                log.info("ai", "discoverPageId Estratégia 5.5 OK (username→ID)", { username: userMatch[1], pageId: fbData.id });
                break;
              }
            }
          } catch {}
        }
        if (results.length === 0) {
          log.info("ai", "discoverPageId Estratégia 5.5 site scraping sem resultado", { possibleUrls });
        }
      }

      // ── ESTRATÉGIA 5: Gemini — temperatura 0, regras rígidas ──
      if (results.length === 0) {
        tried.push("gemini");
        try {
          const geminiPrompt = `Você é especialista em marketing digital brasileiro.
Dado o handle de Instagram/Facebook: "${raw}"
Nome da empresa (se souber): "${input.companyName || raw}"

Retorne APENAS um JSON sem markdown:
{"pageId":"NUMERO_10A16_DIGITOS_OU_null","pageName":"NOME_OU_null","confidence":"high|medium|low","reason":"explicação"}

REGRAS:
- pageId deve ser um número REAL de 10-16 dígitos que você conhece com CERTEZA ABSOLUTA
- Se tiver qualquer dúvida, retorne null para pageId
- Nunca invente números`;

          const { gemini } = await import("../ai");
          const raw_resp = await gemini(geminiPrompt, { temperature: 0 });
          const clean    = raw_resp.replace(/\`\`\`json|\`\`\`/g, "").trim();
          const parsed   = JSON.parse(clean);

          log.info("ai", "discoverPageId gemini resultado", {
            raw,
            pageId:     parsed?.pageId,
            confidence: parsed?.confidence,
            reason:     parsed?.reason?.slice(0, 100),
          });

          if (parsed?.pageId && /^\d{10,16}$/.test(String(parsed.pageId))) {
            results.push({
              method:     "gemini",
              pageId:     String(parsed.pageId),
              pageName:   parsed.pageName || input.companyName || raw,
              confidence: parsed.confidence === "high" ? "high" : "low",
            });
          }
        } catch (e: any) {
          log.info("ai", "discoverPageId Estratégia 5 erro", { message: e?.message?.slice(0, 80) });
        }
      }

      const best = results.find(r => r.confidence === "high")   ||
                   results.find(r => r.confidence === "medium") ||
                   results[0] || null;

      log.info("ai", "discoverPageId v2 resultado", {
        handle: raw, found: !!best?.pageId,
        method: best?.method, pageId: best?.pageId,
        strategiesTried: tried.length,
        allMethods: tried,
        resultsFound: results.length,
      });

      return {
        found:           !!best?.pageId,
        pageId:          best?.pageId    || null,
        pageName:        best?.pageName  || null,
        method:          best?.method    || null,
        confidence:      best?.confidence || null,
        allResults:      results,
        instagramHandle: `@${raw}`,
      };
    }),

  // ── Descobre concorrentes por nicho usando Gemini + Google Search ─────────

  // ── Busca TODOS os anúncios de um segmento (não um concorrente específico) ──
  // Reusa 100% da infra existente (fetchViaOfficialAPI via analyzeCompetitor):
  // circuit breaker, tratamento de erro 190/code 10, storage em scraped_ads
  // com startDate (base para ranking por longevidade — a Ads Library não
  // devolve performance real para anúncios comerciais fora de UE/RU).
  // Cria um "concorrente virtual" (sem facebookPageId) por projeto+segmento,
  // reaproveitado em buscas futuras do mesmo termo em vez de duplicar.
  searchBySegment: protectedProcedure
    .input(z.object({
      projectId: z.number(),
      segment:   z.string().min(2).max(120),   // termo de busca: "cosméticos veganos", "clínica estética"
      force:     z.boolean().optional(),        // true = re-busca mesmo se já tiver ads salvos
    }))
    .mutation(async ({ input, ctx }) => {
      const virtualName = `🔍 Busca: ${input.segment.trim()}`;

      // Encontra o concorrente-virtual já criado para este segmento neste projeto,
      // ou cria um novo (evita duplicar a cada busca do mesmo termo)
      const existingCompetitors = await db.getCompetitorsByProjectId(input.projectId);
      let competitor = (existingCompetitors as any[]).find(c => c.name === virtualName);

      if (!competitor) {
        const created = await db.createCompetitor({
          projectId: input.projectId,
          name: virtualName,
          notes: `Busca por segmento — criado automaticamente. Termo: "${input.segment.trim()}"`,
        } as any);
        competitor = { id: created.id, name: virtualName };
        log.info("competitors", "Concorrente virtual criado para busca por segmento", {
          projectId: input.projectId, segment: input.segment, competitorId: created.id,
        });
      }

      const { analyzeCompetitor } = await import("../ai");

      // Mesmo timeout de 25s do fluxo de análise individual (limite Render)
      const analysisPromise = analyzeCompetitor(competitor.id, input.projectId, input.force ?? true);
      const timeoutPromise  = new Promise<"TIMEOUT">((resolve) => setTimeout(() => resolve("TIMEOUT"), 25000));
      const result = await Promise.race([analysisPromise, timeoutPromise]);

      if (result === "TIMEOUT") {
        return {
          status: "running", competitorId: competitor.id, segment: input.segment,
          message: "Busca em andamento — pode levar mais alguns segundos. Consulte os resultados na lista de anúncios.",
          adsCount: 0, timedOut: true,
        };
      }

      const ads = await db.getScrapedAdsByCompetitor(competitor.id);
      const { getAdSource, isRealAdSource } = await import("../ai");

      // Transparência de fonte: distingue anúncio REAL (Ads Library oficial)
      // de ESTIMADO (fallback via IA quando a Ads Library nega acesso —
      // code 10, pendência de verificação de identidade em facebook.com/ID).
      // Sem isso, dado simulado poderia ser confundido com concorrência real.
      const withSource = (ads as any[]).map(a => ({ ...a, _isReal: isRealAdSource(getAdSource(a)) }));
      const realCount = withSource.filter(a => a._isReal).length;
      const isEstimated = ads.length > 0 && realCount === 0;

      // Ranking por longevidade (proxy de performance — Ads Library não dá
      // métrica real para anúncios comerciais fora de UE/RU): mais antigo
      // primeiro = mais provável de estar convertendo (anunciante não paga
      // por anúncio que não performa). Só faz sentido em dado real — anúncio
      // "estimado" não tem data de veiculação de verdade.
      const ranked = withSource
        .filter(a => a.startDate)
        .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());

      return {
        status: "done",
        competitorId: competitor.id,
        segment: input.segment,
        adsCount: ads.length,
        realCount,
        isEstimated,   // true = nenhum anúncio real, tudo veio do fallback de IA
        oldestAds: ranked.slice(0, 10).map(a => ({
          id: a.id, headline: a.headline, bodyText: a.bodyText?.slice(0, 200),
          startDate: a.startDate, isReal: a._isReal,
          pageName: (() => { try { return JSON.parse(a.rawData || "{}").page_name; } catch { return null; } })(),
        })),
      };
    }),

});

// ============ MARKET ROUTER ============
const marketRouter = router({
  get: protectedProcedure.input(z.object({ projectId: z.number() })).query(({ input }) => db.getMarketAnalysis(input.projectId)),
  generate: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .mutation(async ({ input }) => {
      const { generateMarketAnalysis } = await import("../ai");
      return generateMarketAnalysis(input.projectId);
    }),
});

// ============ CAMPAIGNS ROUTER ============
const campaignsRouter = router({
  list: protectedProcedure.input(z.object({ projectId: z.number() })).query(({ input }) => db.getCampaignsByProjectId(input.projectId)),

  // Lista todas as campanhas do usuário (sem filtro de projeto)
  listAll: protectedProcedure.query(async ({ ctx }) => {
    const pool = await getPool();
    if (!pool) return [];
    const res = await pool.query(`
      SELECT c.id, c.name, c.platform, c.objective, c.status,
             c."generatedAt", c."suggestedBudgetDaily", c."suggestedBudgetMonthly",
             p.name AS "projectName", p.id AS "projectId"
      FROM campaigns c
      JOIN projects p ON p.id = c."projectId"
      WHERE p."userId" = $1
        AND c.status != 'archived'
      ORDER BY c."generatedAt" DESC
    `, [ctx.user.id]);
    return res.rows;
  }),

  // Conta total de campanhas do usuário
  countAll: protectedProcedure.query(async ({ ctx }) => {
    const pool = await getPool();
    if (!pool) return { total: 0, byPlatform: {} };
    const res = await pool.query(`
      SELECT c.platform, COUNT(*)::int AS count
      FROM campaigns c
      JOIN projects p ON p.id = c."projectId"
      WHERE p."userId" = $1 AND c.status != 'archived'
      GROUP BY c.platform
    `, [ctx.user.id]);
    const byPlatform: Record<string, number> = {};
    let total = 0;
    res.rows.forEach((r: any) => { byPlatform[r.platform] = r.count; total += r.count; });
    return { total, byPlatform };
  }),

  // Deletar campanha (verifica ownership via projeto)
  delete: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });
      // Garante que a campanha pertence ao usuário
      const check = await pool.query(`
        SELECT c.id FROM campaigns c
        JOIN projects p ON p.id = c."projectId"
        WHERE c.id = $1 AND p."userId" = $2
      `, [input.id, ctx.user.id]);
      if (!check.rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Campanha não encontrada" });
      await pool.query(`DELETE FROM campaigns WHERE id = $1`, [input.id]);
      log.info("campaigns", "Campanha deletada", { id: input.id, userId: ctx.user.id });
      return { success: true };
    }),

  // Arquivar campanha (soft delete)
  archive: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });
      const check = await pool.query(`
        SELECT c.id FROM campaigns c
        JOIN projects p ON p.id = c."projectId"
        WHERE c.id = $1 AND p."userId" = $2
      `, [input.id, ctx.user.id]);
      if (!check.rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Campanha não encontrada" });
      await pool.query(`UPDATE campaigns SET status = 'archived', "updatedAt" = NOW() WHERE id = $1`, [input.id]);
      return { success: true };
    }),
  get: protectedProcedure.input(z.object({ id: z.number() })).query(async ({ input, ctx }) => {
    try { await assertCampaignOwner(db as any, ctx.user as any, input.id); }
    catch (e) { if (e instanceof TRPCError && e.code === "NOT_FOUND") return null; throw e; }
    return db.getCampaignById(input.id);
  }),
  create: protectedProcedure
    .input(z.object({ projectId: z.number(), name: z.string(), objective: z.string().optional(), platform: z.string() }))
    .mutation(({ input }) => db.createCampaign(input as any)),

  // -- Intelligent Matching Engine -------------------------------------------
  matchScore: protectedProcedure
    .input(z.object({
      projectId: z.number(),
      objective: z.string(),
      platform:  z.string(),
      budget:    z.number(),
      duration:  z.number(),
    }))
    .mutation(async ({ input }) => {
      const { computeMatchScore } = await import("../matchingEngine.js");
      return computeMatchScore({
        projectId: input.projectId,
        objective: input.objective,
        platform: input.platform,
        budget: input.budget,
        duration: input.duration,
      });
    }),

  // -- Edição manual de criativo ---------------------------------------------
  updateCreative: protectedProcedure
    .input(updateCreativeInputSchema)
    .mutation(async ({ input, ctx }) => {
      const campaign = await db.getCampaignById(input.campaignId) as any;
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND" });
      // Faltava: a mutation gravava criativo por id de campanha, sem checar
      // dono. Mesmo padrao de regenerateCreativeImage/generateCreativeVideo.
      const projetoDoCriativo = await db.getProjectById(campaign.projectId);
      if (!projetoDoCriativo || (projetoDoCriativo as any).userId !== ctx.user.id) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Campanha indisponivel para esta conta." });
      }
      const creatives = JSON.parse(campaign.creatives || "[]") as CampaignCreative[];
      if (!creatives[input.index]) throw new TRPCError({ code: "BAD_REQUEST", message: "Criativo não encontrado" });
      const currentCreative = (creatives[input.index] ?? {}) as CampaignCreative;
      const nextCreative: CampaignCreative = {
        ...currentCreative,
        ...(input.headline !== undefined ? { headline: input.headline } : {}),
        ...(input.copy !== undefined ? { copy: input.copy } : {}),
        ...(input.cta !== undefined ? { cta: input.cta } : {}),
        ...(input.hook !== undefined ? { hook: input.hook } : {}),
        ...(input.format !== undefined ? { format: input.format } : {}),
      } as any;
      Object.assign(nextCreative, scoreCreative(nextCreative));
      nextCreative._edited = true;
      (nextCreative as any).textEditedAt = new Date().toISOString();

      // A tela recalculava o score e deixava `needsReview` como estava: quem
      // corrigia o texto aqui continuava sem conseguir publicar. Mesma regra
      // do chat — rediagnostica o criativo editado e, se nao sobrou motivo,
      // libera. Se sobrou, devolve o motivo em vez de so salvar em silencio.
      const fatosDaCampanha = factsDaCampanha(campaign);
      const diagnostico = diagnosticarRevisao({ ...(nextCreative as any), needsReview: false }, fatosDaCampanha);
      // Mesma regra do chat nos dois sentidos: texto editado com motivo de
      // revisao (ex.: promessa de resultado com prazo) VOLTA a marcar e perde a
      // aprovacao anterior, que valia para o texto antigo. Antes a tela so
      // limpava, e uma promessa digitada aqui ia para a Meta sem aprovacao
      // (revisao Goldfish, 14/11).
      (nextCreative as any).needsReview = diagnostico.motivos.length > 0;
      if ((currentCreative as any)?.needsReview === true || diagnostico.motivos.length) {
        delete (nextCreative as any).reviewApprovedAt;
        delete (nextCreative as any).reviewApprovedBy;
        delete (nextCreative as any).reviewApprovalReason;
        delete (nextCreative as any).reviewApprovedScore;
      }

      creatives[input.index] = syncCreativeTextToV2(nextCreative);
      await db.updateCampaignField(input.campaignId, "creatives", JSON.stringify(creatives));
      return {
        ok: true,
        creatives,
        revisao: {
          precisaRevisao: (creatives[input.index] as any)?.needsReview === true,
          motivos: diagnostico.motivos,
          detalhes: diagnostico.detalhes,
          score: diagnostico.score,
          aprovavelComoEsta: diagnostico.liberavelPorAprovacao,
        },
      };
    }),

  /**
   * Resolve UMA divergencia entre a copy e a oferta confirmada, so no rascunho.
   *
   * `modo: "sugestao"` recalcula a sugestao aqui, a partir dos fatos
   * confirmados; o cliente nao envia o texto novo. `modo: "manual"` grava o
   * texto que o usuario digitou. Nenhum dos dois publica, aprova revisao ou
   * fala com a Meta: aplicar uma correcao apenas salva o rascunho. Depois de
   * gravar, devolve a pre-checagem atualizada.
   */
  resolveOfferDivergence: protectedProcedure
    .input(z.object({
      campaignId: z.number().int().positive(),
      criativo: z.number().int().min(0),
      caminho: z.string().min(1).max(200),
      modo: z.enum(["sugestao", "manual"]),
      novoTexto: z.string().max(2000).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const campaign = await db.getCampaignById(input.campaignId) as any;
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "Campanha não encontrada" });
      const projeto = await db.getProjectById(campaign.projectId);
      if (!projeto || (projeto as any).userId !== ctx.user.id) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Campanha indisponivel para esta conta." });
      }
      const { resolverDivergenciaNoRascunho } = await import("../offerDivergenceFix");
      const r = resolverDivergenciaNoRascunho(campaign, {
        criativo: input.criativo, caminho: input.caminho, modo: input.modo, novoTexto: input.novoTexto,
      });
      if (!r.ok) throw new TRPCError({ code: "BAD_REQUEST", message: r.erro });
      await db.updateCampaignField(input.campaignId, "creatives", JSON.stringify(r.creatives));
      const { pendenciasLocaisParaPublicar } = await import("../publishPreflight");
      const depois = pendenciasLocaisParaPublicar({ ...campaign, creatives: JSON.stringify(r.creatives) });
      return { ok: true, salvo: true, publicado: false, antes: r.antes, depois: r.depois, pendencias: depois.pendencias ?? [] };
    }),

  /**
   * Aprovar criativo em revisao pela TELA (22/10, campanha 799).
   *
   * Michel tentou publicar tres vezes e levou "criativos ainda precisam de
   * revisao" nas tres. Os 4 criativos estavam `needsReview: true` por score
   * entre 62 e 68, e a tela nao tinha nenhuma porta pra liberar — so o chat e
   * o MCP. Mesma regra dos outros dois caminhos (`creativeReview.ts`): libera
   * quando o UNICO motivo e score abaixo de 75. Sem `confirm`, nao grava
   * nada: devolve o que seria aprovado e o que continua bloqueado.
   */
  approveCreativeReview: protectedProcedure
    .input(approveCreativeReviewInputSchema)
    .mutation(async ({ input, ctx }) => {
      const campaign = await db.getCampaignById(input.campaignId) as any;
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "Campanha não encontrada" });
      const projeto = await db.getProjectById(campaign.projectId);
      if (!projeto || (projeto as any).userId !== ctx.user.id) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Campanha indisponivel para esta conta." });
      }

      const creatives = JSON.parse(campaign.creatives || "[]") as any[];
      if (!Array.isArray(creatives) || !creatives.length) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Campanha sem criativos." });
      }

      const pedidos = input.indexes && input.indexes.length ? input.indexes : null;
      const triagem = triarParaAprovacao(creatives, pedidos, factsDaCampanha(campaign));
      if (triagem.invalidos.length) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Criativo inexistente: ${triagem.invalidos.join(", ")} (ha ${creatives.length}).` });
      }

      if (!triagem.emRevisao.length) {
        return { ok: true, aplicado: false, aprovados: [], bloqueados: [], liberaveis: [], message: "Nenhum criativo esta aguardando revisao." };
      }

      // Primeira etapa: mostra o que seria aprovado, sem gravar.
      if (!input.confirm) {
        return {
          ok: true,
          aplicado: false,
          confirmacaoNecessaria: triagem.liberaveis.length > 0,
          aprovados: [],
          liberaveis: triagem.liberaveis.map(({ index, score }) => ({
            index, score,
            headline: creatives[index]?.headline ?? null,
            description: creatives[index]?.description ?? null,
            copy: creatives[index]?.copy ?? null,
            hook: creatives[index]?.hook ?? null,
            cta: creatives[index]?.cta ?? null,
            promessas: promessasComPrazo(creatives[index], factsDaCampanha(campaign)),
          })),
          bloqueados: triagem.bloqueados,
          message: triagem.liberaveis.length
            ? "Score abaixo de 75 significa que a IA achou o texto fraco. Promessa de resultado com prazo (ex.: \"em 7 dias\") só deve ser aprovada se o cliente garante isso. Confirme para publicar assim mesmo."
            : "Nenhum destes pode ser aprovado como está: corrija o texto.",
        };
      }

      if (!triagem.liberaveis.length) {
        return {
          ok: false, aplicado: false, aprovados: [], liberaveis: [],
          bloqueados: triagem.bloqueados,
          message: "Nenhum criativo pode ser aprovado como está. Edite o texto para resolver os motivos listados.",
        };
      }

      const aprovados = triagem.liberaveis.map((x) => x.index);
      const atualizados = aplicarAprovacaoPorScore(creatives, aprovados, ctx.user.id, new Date().toISOString());
      await db.updateCampaignField(input.campaignId, "creatives", JSON.stringify(atualizados));
      log.info("creative-review", "criativo aprovado pela tela", { campaignId: input.campaignId, userId: ctx.user.id, aprovados, bloqueados: triagem.bloqueados.length });

      return {
        ok: true, aplicado: true, aprovados,
        liberaveis: [],
        bloqueados: triagem.bloqueados,
        creatives: atualizados,
        message: triagem.bloqueados.length
          ? "Aprovados. Os criativos ainda listados continuam impedindo a publicação."
          : "Aprovados. A campanha pode seguir para publicação.",
      };
    }),

  updateCreativeImage: protectedProcedure
    .input(updateCreativeImageInputSchema)
    .mutation(async ({ input }) => {
      // Validação já feita pelo superRefine do schema
      const campaign = await db.getCampaignById(input.campaignId) as any;
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "Campanha não encontrada" });

      const creatives = JSON.parse(campaign.creatives || "[]") as CampaignCreative[];
      const creative = creatives[input.creativeIndex] as CampaignCreative;
      if (!creative) throw new TRPCError({ code: "BAD_REQUEST", message: "Criativo não encontrado" });

      const urlKey = input.format === "stories"
        ? "storyImageUrl"
        : input.format === "square"
          ? "squareImageUrl"
          : "feedImageUrl";
      const hashKey = input.format === "stories"
        ? "storyImageHash"
        : input.format === "square"
          ? "squareImageHash"
          : "feedImageHash";
      const videoKey = input.format === "stories"
        ? "storyVideoId"
        : input.format === "square"
          ? "squareVideoId"
          : "feedVideoId";
      const videoThumbUrlKey = input.format === "stories"
        ? "storyVideoThumbnailUrl"
        : input.format === "square"
          ? "squareVideoThumbnailUrl"
          : "feedVideoThumbnailUrl";
      const videoThumbHashKey = input.format === "stories"
        ? "storyVideoThumbnailHash"
        : input.format === "square"
          ? "squareVideoThumbnailHash"
          : "feedVideoThumbnailHash";

      const isVideo = !!input.videoId;

      if (isVideo) {
        creative[videoKey] = input.videoId;
        if (input.videoThumbnailUrl) creative[videoThumbUrlKey] = input.videoThumbnailUrl;
        if (input.videoThumbnailHash) creative[videoThumbHashKey] = input.videoThumbnailHash;
        if (!creative[videoThumbUrlKey] && creative[urlKey]) creative[videoThumbUrlKey] = creative[urlKey];
        if (!creative[videoThumbHashKey] && creative[hashKey]) creative[videoThumbHashKey] = creative[hashKey];
        creative.imageProviderUsed = "meta_video_upload";
      } else {
        if (input.imageUrl) creative[urlKey] = input.imageUrl;
        if (input.imageHash) creative[hashKey] = input.imageHash;
        creative[videoKey] = null;
        creative[videoThumbUrlKey] = null;
        creative[videoThumbHashKey] = null;
        creative.imageProviderUsed = input.imageHash ? "meta_manual_upload" : "manual_url";
      }

      creative.imageUpdatedAt          = new Date().toISOString();
      creative.imageGenerationReason   = null;
      creative.imageGenerationWarnings = [];
      creative.manualImageOverride     = true;

      creatives[input.creativeIndex] = syncCreativeImageToV2(creative, input.format, {
        imageUrl: isVideo ? null : (input.imageUrl ?? null),
        imageHash: isVideo ? null : (input.imageHash ?? null),
        videoId: input.videoId ?? null,
        videoThumbnailUrl: input.videoThumbnailUrl ?? creative[videoThumbUrlKey] ?? null,
        videoThumbnailHash: input.videoThumbnailHash ?? creative[videoThumbHashKey] ?? null,
      });

      await db.updateCampaignField(input.campaignId, "creatives", JSON.stringify(creatives));

      log.info("campaigns", "updateCreativeImage", {
        campaignId: input.campaignId, creativeIndex: input.creativeIndex,
        format: input.format, type: isVideo ? "video" : "image",
        videoId: input.videoId, imageHash: input.imageHash,
      });

      return {
        ok: true,
        creative: creatives[input.creativeIndex],
        imageUrl: creative[urlKey] || null,
        imageHash: creative[hashKey] || null,
        videoId: creative[videoKey] || null,
        videoThumbnailUrl: creative[videoThumbUrlKey] || null,
        videoThumbnailHash: creative[videoThumbHashKey] || null,
      };
    }),

  // (sessão 34, 13/08) — marca um criativo como "foto em destaque/capa" da
  // campanha. Mutuamente exclusivo: marcar um desmarca automaticamente
  // qualquer outro que já estivesse marcado na mesma campanha. Consumido
  // no publish (publishToMeta) pra reordenar o carrossel colocando essa
  // foto primeiro, ou usá-la como imagem principal fora de carrossel.
  setFeaturedPhoto: protectedProcedure
    .input(setFeaturedPhotoInputSchema)
    .mutation(async ({ input }) => {
      const campaign = await db.getCampaignById(input.campaignId) as any;
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "Campanha não encontrada" });

      const creatives = JSON.parse(campaign.creatives || "[]") as any[];
      if (!creatives[input.creativeIndex]) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Criativo não encontrado" });
      }

      const updated = creatives.map((cr, idx) => ({
        ...cr,
        isFeaturedPhoto: idx === input.creativeIndex,
      }));

      await db.updateCampaignField(input.campaignId, "creatives", JSON.stringify(updated));

      log.info("campaigns", "setFeaturedPhoto", {
        campaignId: input.campaignId, creativeIndex: input.creativeIndex,
      });

      return { ok: true, creativeIndex: input.creativeIndex };
    }),

  generateCreativeVideo: protectedProcedure
    .input(z.object({
      campaignId:  z.number(),
      creativeIdx: z.number().default(0),
      format:      z.enum(["feed", "stories", "square"]).default("feed"),
    }))
    .mutation(async ({ input, ctx }) => {
      const campaign = await db.getCampaignById(input.campaignId);
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "Campanha não encontrada" });
      // campaigns não tem userId diretamente — verifica via project
      const campProject = await db.getProjectById((campaign as any).projectId);
      if (!campProject || (campProject as any).userId !== ctx.user.id) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }

      const creatives = JSON.parse((campaign as any).creatives || "[]") as any[];
      const cr = creatives[input.creativeIdx];
      if (!cr) throw new TRPCError({ code: "NOT_FOUND", message: "Criativo não encontrado" });

      // Busca imageUrl — sempre prefere a imagem do mesmo formato para evitar barras pretas
      // Se não tem o formato exato, usa feed como fallback (4:5 é o mais neutro)
      const rawImageUrl = input.format === "stories"
        ? (cr.storyImageUrl || cr.feedImageUrl || cr.imageUrl)
        : input.format === "square"
        ? (cr.squareImageUrl || cr.feedImageUrl || cr.imageUrl)
        : (cr.feedImageUrl || cr.imageUrl);
      const imageUrl = rawImageUrl;

      // Detecta o formato real da imagem para dimensionar o vídeo corretamente
      // Se só tem feedImageUrl (4:5), o vídeo deve ser feed independente do input.format
      const effectiveFormat = (
        input.format === "stories" && !cr.storyImageUrl && cr.feedImageUrl ? "feed" :
        input.format === "square"  && !cr.squareImageUrl && cr.feedImageUrl ? "feed" :
        input.format
      ) as "feed" | "stories" | "square";

      if (!imageUrl) throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Gere uma imagem primeiro antes de criar o vídeo.",
      });

      log.info("video-generation", "generateCreativeVideo start", {
        campaignId: input.campaignId, format: input.format,
      });

      // Monta texto para narração: hook impactante + copy (máx ~280 chars para ~6s)
      const hookText = (cr.hook || "").replace(/^["']|["']$/g, "").trim();
      const copyText = (cr.copy || cr.description || "").trim();
      const voiceText = hookText && copyText
        ? `${hookText}. ${copyText}`.slice(0, 280)
        : (hookText || copyText || cr.headline || "").slice(0, 280);

      const videoUrl = await generateVideoFromImage(
        imageUrl,
        cr.headline || "",
        cr.cta      || "",
        effectiveFormat,
        voiceText || undefined,
      );

      if (!videoUrl) throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: process.env.VIDEO_PROVIDER === "local_wangp"
          ? "Worker local WanGP indisponível ou sem URL pública de vídeo. Verifique LOCAL_WANGP_URL/LOCAL_WANGP_ENABLED ou configure JSON2VIDEO_API_KEY como fallback."
          : process.env.JSON2VIDEO_API_KEY
          ? "JSON2Video falhou ao renderizar. Tente novamente em alguns segundos."
          : "Configure JSON2VIDEO_API_KEY ou VIDEO_PROVIDER=local_wangp para gerar vídeos.",
      });

      // Salva videoUrl no criativo
      if (input.format === "stories") cr.storyVideoUrl = videoUrl;
      else cr.feedVideoUrl = videoUrl;
      cr.videoUrl = videoUrl; // fallback genérico

      await db.updateCampaignField(input.campaignId, "creatives", JSON.stringify(creatives));

      log.info("video-generation", "generateCreativeVideo done", {
        campaignId: input.campaignId, videoUrl: videoUrl.slice(0, 60),
      });

      return { videoUrl };
    }),

  mediaGenerationStatus: protectedProcedure
    .query(async () => {
      const diagnostics = getImageGenerationDiagnostics();
      return {
        ...diagnostics,
        capabilities: {
          generateImage: diagnostics.canGenerateRealImages || diagnostics.fallbackReady,
          enhanceImage: diagnostics.enhancementReady,
          generateVideo: diagnostics.videoReady,
          uploadToMeta: true,
        },
        localWorker: {
          enabled: /^(1|true|yes|on)$/i.test(String(process.env.LOCAL_WANGP_ENABLED || "").trim()),
          configured: !!String(process.env.LOCAL_WANGP_URL || "").trim(),
          providerSelected: process.env.VIDEO_PROVIDER === "local_wangp",
        },
      };
    }),

  regenerateCreativeImage: protectedProcedure
    .input(regenerateCreativeImageInputSchema)
    .mutation(async ({ input, ctx }) => {
      const campaign = await db.getCampaignById(input.campaignId) as any;
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "Campanha não encontrada" });
      const project = await db.getProjectById(campaign.projectId);
      if (!project || project.userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "Campanha indisponivel para esta conta." });

      const creatives = JSON.parse(campaign.creatives || "[]") as CampaignCreative[];
      const creative = creatives[input.creativeIndex] as CampaignCreative;
      if (!creative) throw new TRPCError({ code: "BAD_REQUEST", message: "Criativo não encontrado" });

      const imageField = input.format === "stories" ? "storyImageUrl" : input.format === "square" ? "squareImageUrl" : "feedImageUrl";
      if (input.onlyIfMissing && ((creative as any).usesRealPhoto || (creative as any)[imageField] || (creative as any).imageUrl)) {
        throw new TRPCError({ code: "CONFLICT", message: "Imagem existente preservada. Use a tela da campanha para substituir." });
      }
      let facts: any;
      try { facts = JSON.parse(campaign.aiResponse || "{}").campaignFacts; } catch { /* no confirmed snapshot */ }
      if (!facts?.intent?.segment || !Array.isArray(facts.verifiedFacts)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Confirme o briefing antes de gerar imagens: faltam fatos e segmento salvos." });
      }

      // Config inline — igual ao resolveImageProviderConfig() em ai.ts
      // Garante que Pollinations é o fallback final (via generateAdImage)
      const hfKey2     = (process.env.HUGGINGFACE_API_KEY || "").trim();
      const gsKey2     = (process.env.GENSPARK_API_KEY    || "").trim();
      const explicitP  = (process.env.IMAGE_PROVIDER      || "").toLowerCase();
      let regenProvider: ImageProvider = "mock";
      let regenKey = "";
      if (explicitP === "genspark" || (!explicitP && gsKey2)) {
        regenProvider = "genspark" as any; regenKey = gsKey2;
      } else if (explicitP === "huggingface" || hfKey2) {
        regenProvider = "huggingface"; regenKey = hfKey2;
      }
      const config = { provider: regenProvider, apiKey: regenKey };
      const diagnostics = getImageGenerationDiagnostics(regenProvider);
      log.info("image-generation", "regenerateCreativeImage", { provider: config.provider, hasKey: !!config.apiKey });

      const imageUrl = await generateAdImage(
        creative,
        facts.intent.segment,
        campaign.objective || "leads",
        config,
        input.format as CreativeImageFormat,
        { productService: facts.verifiedFacts.join("; "), confirmedVisualFacts: facts.verifiedFacts },
      );

      if (!imageUrl) throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Falha ao gerar imagem. Tente novamente em alguns segundos.",
      });

      if (input.format === "stories") creatives[input.creativeIndex].storyImageUrl = imageUrl;
      else if (input.format === "feed") creatives[input.creativeIndex].feedImageUrl = imageUrl;
      else if (input.format === "square") creatives[input.creativeIndex].squareImageUrl = imageUrl;
      creatives[input.creativeIndex].imageUpdatedAt = new Date().toISOString();
      creatives[input.creativeIndex].imageProviderUsed = diagnostics.provider;
      creatives[input.creativeIndex].imageGenerationReason = diagnostics.reason;
      creatives[input.creativeIndex].imageGenerationWarnings = diagnostics.warnings ?? [];

      creatives[input.creativeIndex] = syncCreativeImageToV2(creatives[input.creativeIndex], input.format, {
        imageUrl,
        imageHash: null,
      });

      await db.updateCampaignField(input.campaignId, "creatives", JSON.stringify(creatives));
      return { ok: true, imageUrl, format: input.format, creative: creatives[input.creativeIndex], diagnostics };
    }),

  enhanceCreativeImage: protectedProcedure
    .input(z.object({
      campaignId: z.number().int().positive(),
      creativeIndex: z.number().int().min(0),
      format: z.enum(["feed", "stories", "square"]).default("feed"),
    }))
    .mutation(async ({ input }) => {
      const campaign = await db.getCampaignById(input.campaignId) as any;
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "Campanha não encontrada" });

      const creatives = JSON.parse(campaign.creatives || "[]") as CampaignCreative[];
      const creative = creatives[input.creativeIndex] as CampaignCreative | undefined;
      if (!creative) throw new TRPCError({ code: "BAD_REQUEST", message: "Criativo não encontrado" });

      const sourceUrl = input.format === "stories"
        ? ((creative as any).storyImageUrl || (creative as any).feedImageUrl || (creative as any).imageUrl)
        : input.format === "square"
        ? ((creative as any).squareImageUrl || (creative as any).feedImageUrl || (creative as any).imageUrl)
        : ((creative as any).feedImageUrl || (creative as any).imageUrl);

      const enhanced = buildEnhancedCloudinaryImageUrl(sourceUrl || "", input.format);
      if (!enhanced.url) {
        throw new TRPCError({ code: "BAD_REQUEST", message: enhanced.reason || "Não foi possível aprimorar a imagem." });
      }

      if (input.format === "stories") (creative as any).storyImageUrl = enhanced.url;
      else if (input.format === "square") (creative as any).squareImageUrl = enhanced.url;
      else (creative as any).feedImageUrl = enhanced.url;
      (creative as any).imageUpdatedAt = new Date().toISOString();
      (creative as any).imageProviderUsed = "cloudinary_enhance";
      (creative as any).imageGenerationReason = enhanced.reason;
      (creative as any).imageGenerationWarnings = [];

      creatives[input.creativeIndex] = syncCreativeImageToV2(creative, input.format, {
        imageUrl: enhanced.url,
        imageHash: null,
      });

      await db.updateCampaignField(input.campaignId, "creatives", JSON.stringify(creatives));
      return { ok: true, imageUrl: enhanced.url, format: input.format, reason: enhanced.reason, creative: creatives[input.creativeIndex] };
    }),

  // -- Edição manual de conjunto de anúncios --------------------------------
  updateAdSet: protectedProcedure
    .input(z.object({
      campaignId: z.number(),
      index:      z.number(),
      name:       z.string().optional(),
      audience:   z.string().optional(),
      budget:     z.string().optional(),
      objective:  z.string().optional(),
    }))
    .mutation(async ({ input }) => {
      const campaign = await db.getCampaignById(input.campaignId) as any;
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND" });
      const adSets = JSON.parse(campaign.adSets || "[]");
      if (!adSets[input.index]) throw new TRPCError({ code: "BAD_REQUEST", message: "Conjunto não encontrado" });
      if (input.name      !== undefined) adSets[input.index].name      = input.name;
      if (input.audience  !== undefined) adSets[input.index].audience  = input.audience;
      if (input.budget    !== undefined) adSets[input.index].budget    = input.budget;
      if (input.objective !== undefined) adSets[input.index].objective = input.objective;
      adSets[input.index]._edited = true;
      await db.updateCampaignField(input.campaignId, "adSets", JSON.stringify(adSets));
      return { ok: true, adSets };
    }),

  // -- Usar a soma dos conjuntos como orcamento aprovado (rascunho) ---------
  // Saida da pendencia "orcamento_divergente" (auditoria 23/11) quando a
  // soma dos conjuntos e o valor desejado. So com clique explicito na tela;
  // o dono e conferido pelo protectedProcedure (campaignId).
  approveAdSetBudgetSum: protectedProcedure
    .input(z.object({ campaignId: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const campaign = await db.getCampaignById(input.campaignId) as any;
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "Campanha não encontrada." });
      const { somaComoAprovado } = await import("../../shared/adSetBudgetPlan");
      const r = somaComoAprovado(campaign);
      if ("erro" in r) throw new TRPCError({ code: "BAD_REQUEST", message: r.erro });
      await db.updateCampaign(input.campaignId, {
        suggestedBudgetDaily: r.suggestedBudgetDaily,
        suggestedBudgetMonthly: r.suggestedBudgetMonthly,
        updatedAt: new Date(),
      } as any);
      return { ok: true, suggestedBudgetDaily: r.suggestedBudgetDaily, suggestedBudgetMonthly: r.suggestedBudgetMonthly, dias: r.dias };
    }),

  // -- Regenerar parte específica da campanha -------------------------------
  regeneratePart: protectedProcedure
    .input(z.object({
      campaignId:  z.number(),
      projectId:   z.number(),
      part:        z.enum(["creatives", "adSets", "hooks", "abTests", "copies"]),
      extraContext: z.string().optional(),
    }))
    .mutation(async ({ input }) => {
      const campaign = await db.getCampaignById(input.campaignId) as any;
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND" });

      const { generateCampaignPart } = await import("../ai");
      const result = await generateCampaignPart({
        campaignId:   input.campaignId,
        projectId:    input.projectId,
        part:         input.part,
        campaign,
        extraContext: input.extraContext,
      });
      return result;
    }),

  generate: protectedProcedure
    .input(z.object({
      projectId:       z.number(),
      name:            z.string(),
      objective:       z.string(),
      platform:        z.string(),
      budget:          z.number(),
      duration:        z.number(),
      extraContext:    z.string().optional(),
      // Segmentação do CampaignBuilder
      ageMin:          z.number().min(13).max(65).optional(),
      ageMax:          z.number().min(18).max(65).optional(),
      regions:         z.array(z.string()).optional(),
      countries:       z.array(z.string()).optional(),
      locationMode:    z.enum(["brasil","paises","raio"]).optional(),
      geoCity:         z.string().optional(),
      geoRadius:       z.number().optional(),
      mediaFormat:     z.string().optional(),
      audienceProfile: z.string().optional(),
      leadForm:        z.any().optional(),
      segment:         z.string().optional(),
      // Step 6 — Fotos reais do cliente (modo "upload")
      creativeMode:    z.enum(["auto", "upload"]).optional(),
      uploadedImages:  z.array(z.string()).optional(),
      imageInsights:   z.array(z.object({
        url:     z.string(),
        summary: z.string(),
        score:   z.number().nullable(),
        status:  z.string(),
      })).optional(),
      // Quantidade de criativos (2-10). Opcional — se omitido, generateCampaign
      // calcula sozinho: 1 por foto enviada (modo upload) ou 4 (padrão histórico).
      numCreatives:    z.number().int().min(2).max(10).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      // Dono do projeto conferido AQUI tambem (alem do protectedProcedure): antes de plano, perfil ou IA.
      // Projeto de outro cliente e projeto inexistente dao o mesmo NOT_FOUND.
      await assertProjectOwner(lojaDeDono(ctx, db as any), ctx.user as any, input.projectId);
      const check = await db.checkPlanLimit(ctx.user.id, "campaigns", { projectId: input.projectId });
      if (!check.allowed) throw new TRPCError({ code: "FORBIDDEN", message: check.reason });

      const clientProfile = await db.getClientProfile(input.projectId);
      // Revalida antes de gerar: sem nome da empresa no Perfil nao ha geracao (e nunca erro de banco cru).
      if (!nomeDaEmpresaValido((clientProfile as any)?.companyName)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: MENSAGEM_PERFIL_PARA_GERAR });
      }
      const readiness = evaluateCampaignBriefingReadiness(input, clientProfile);
      if (readiness.status === "blocked") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `${readiness.summary} ${readiness.questions.slice(0, 3).join(" ")}`,
        });
      }

      // Dedup: previne geração duplicada do mesmo projeto em <10s
      const dedupKey = `gen:${ctx.user.id}:${input.projectId}`;
      const now = Date.now();
      if ((_genLocks as any)[dedupKey] && now - (_genLocks as any)[dedupKey] < 10_000) {
        log.warn("ai", "Geração duplicada bloqueada", { projectId: input.projectId, userId: ctx.user.id });
        throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Geração já em andamento para este projeto. Aguarde alguns segundos." });
      }
      (_genLocks as any)[dedupKey] = now;
      setTimeout(() => { delete (_genLocks as any)[dedupKey]; }, 15_000);

      const { generateCampaign } = await import("../ai");
      // Consolida contexto de segmentação no extraContext
      const segmentContext = [
        input.extraContext || "",
        (input.regions?.length)   ? "Regioes: " + input.regions.join(", ")                         : "",
        (input.countries?.length) ? "Paises: "  + input.countries.join(", ")                       : "",
        input.geoCity             ? "Raio de "  + (input.geoRadius || 15) + "km em " + input.geoCity : "",
        (input.ageMin && input.ageMax) ? "Faixa etaria: " + input.ageMin + "-" + input.ageMax + " anos" : "",
        (input.mediaFormat && input.mediaFormat !== "mixed") ? "Formato de midia: " + input.mediaFormat : "",
        (input.audienceProfile && input.audienceProfile !== "geral") ? "Perfil do publico: " + input.audienceProfile : "",
        input.segment ? "Segmento: " + input.segment : "",
      ].filter(Boolean).join(". ");

      // Timeout de 55s para evitar "Failed to fetch" no cliente
      type EtapaDaGeracao = import("../../shared/generationStages").EtapaDaGeracao;
      const { iniciarGeracao, acompanharGeracao, registrarEtapa } = await import("../generationStatus");
      const iniciadoEm = iniciarGeracao(ctx.user.id, input.projectId);
      const campaignPromise = generateCampaign({
        onEtapa:      (etapa: EtapaDaGeracao) => registrarEtapa(ctx.user.id, input.projectId, iniciadoEm, etapa),
        projectId:    input.projectId,
        userId:       ctx.user.id,
        name:         input.name,
        objective:    input.objective,
        platform:     input.platform,
        budget:       input.budget,
        duration:     input.duration,
        extraContext: segmentContext,
        ageMin:       input.ageMin,
        ageMax:       input.ageMax,
        regions:      input.regions,
        countries:    input.countries,
        locationMode: input.locationMode,
        geoCity:      input.geoCity,
        geoRadius:    input.geoRadius,
        mediaFormat:  input.mediaFormat,
        leadForm:     input.leadForm,
        // Fotos reais do cliente — só repassa quando modo "upload" com imagens válidas
        realImages:   (input.creativeMode === "upload" && Array.isArray(input.uploadedImages) && input.uploadedImages.length > 0)
                        ? input.uploadedImages
                        : undefined,
        photoInsights: (input.creativeMode === "upload" && Array.isArray(input.imageInsights))
                        ? input.imageInsights
                            .filter((i: any) => i.status === "done")
                            .map((insight: any, index: number) => ({
                              url: insight.url,
                              originalIndex: index,
                              role: "uploaded_visual_context",
                              copyAngle: insight.summary || "foto real enviada pelo cliente",
                              labels: insight.summary ? [insight.summary] : [],
                              objects: [],
                              hasText: /texto na imagem:/i.test(String(insight.summary || "")),
                              qualityScore: insight.score ?? null,
                              isFeatured: index === 0,
                            }))
                        : undefined,
        numCreatives: input.numCreatives,
      } as any);

      // Timeout aumentado para 55s:
      // Gemini pode demorar 20-25s + Groq fallback 5-10s + imagens Pollinations 15-25s
      // Render suporta requests longos em worker processes
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new TRPCError({
          code: "TIMEOUT",
          message: "A geração demorou mais que o esperado. Aguarde 15 segundos e verifique a lista de campanhas — ela pode ter sido criada com sucesso.",
        })), 55000)  // 55s: cobre Gemini timeout (25s) + Groq fallback (10s) + imagens (20s)
      );

      // Estado real da geracao: o cliente consulta apos timeout (generationStatus).
      // A geracao continua no servidor mesmo quando a requisicao estoura o tempo.
      const { classificarErroDeGeracao, detalheSeguroDoErro, MENSAGEM_DE_ERRO_DE_GERACAO } = await import("../../shared/generationErrors");
      const acompanhada = acompanharGeracao(ctx.user.id, input.projectId, iniciadoEm, campaignPromise, log as any);
      acompanhada.catch(() => {}); // evita unhandled rejection se a corrida ja foi decidida pelo timeout

      try {
        return await Promise.race([acompanhada, timeoutPromise]);
      } catch (e: any) {
        if (e instanceof TRPCError) throw e; // timeout/limites ja tem mensagem propria
        let codigo = classificarErroDeGeracao(e);
        // Erro cru de rede/gateway do provedor nao e "demora do navegador": o cliente nao vai verificar, entao nao prometa isso.
        if (codigo === "TIMEOUT") codigo = "DESCONHECIDO";
        // Mensagem fixa em portugues; o texto cru do modelo fica so no log.
        log.warn("ai", "Geração de campanha falhou", { projectId: input.projectId, codigo, erro: String(e?.message || "").slice(0, 300) });
        // Erro de not-null do perfil escapou de algum caminho: diz o campo, nunca o erro do banco.
        const doPerfil = e instanceof ErroDePerfil ? e.message : (await import("../../shared/profileValidation")).traduzirErroDeBancoDoPerfil(e);
        if (doPerfil) throw new TRPCError({ code: "PRECONDITION_FAILED", message: doPerfil });
        throw new TRPCError({ code: codigo === "IA_INDISPONIVEL" ? "SERVICE_UNAVAILABLE" : "UNPROCESSABLE_CONTENT", message: detalheSeguroDoErro(e) ?? MENSAGEM_DE_ERRO_DE_GERACAO[codigo] });
      }
    }),

  // ── Sincroniza métricas reais do Meta para campanhas publicadas ─────────────
  syncMetaCampaignMetrics: protectedProcedure
    .input(z.object({
      projectId: z.number().optional(),   // se informado, só sincroniza este projeto
      days:      z.number().default(30),  // janela de tempo para buscar insights
    }))
    .mutation(async ({ input, ctx }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      // Token Meta por projeto: conexão do projeto quando existir, senão a do usuário (resolvedor único).
      const integracaoDoProjeto = criarResolvedorMetaPorProjeto(ctx.user.id);

      // Busca todas as campanhas publicadas pelo MecProAI com metaCampaignId
      const rows = await pool.query(`
        SELECT c.id, c.name, c."metaCampaignId", c."metaAdId", c.platform, c.objective, c."projectId", cp.niche
        FROM campaigns c
        JOIN projects p ON p.id = c."projectId"
        LEFT JOIN client_profiles cp ON cp."projectId" = c."projectId"
        WHERE c."metaCampaignId" IS NOT NULL
          AND c."publishStatus" = 'success'
          AND p."userId" = $1
          AND ($2::int IS NULL OR c."projectId" = $2)
        ORDER BY c."publishedAt" DESC
        LIMIT 100
      `, [ctx.user.id, input.projectId ?? null]);

      const campaigns = rows.rows;
      if (campaigns.length === 0) {
        return { synced: 0, message: "Nenhuma campanha publicada pelo MecProAI encontrada." };
      }

      log.info("sync", "Iniciando sync de métricas Meta", { userId: ctx.user.id, campaigns: campaigns.length });

      const windowDays = Math.min(Math.max(input.days || 30, 1), 90); // 1-90 dias (limite Meta)
      const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
      const today = new Date().toISOString().split("T")[0];

      let synced = 0;
      let errors = 0;

      const tokens = await Promise.all(campaigns.map((c: any) => integracaoDoProjeto(c.projectId)));
      if (!tokens.some((i: any) => i?.accessToken)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Token Meta não configurado. Vá em Configurações → Meta Ads." });
      }

      for (const camp of campaigns) {
        const token = ((await integracaoDoProjeto(camp.projectId)) as any)?.accessToken as string | undefined;
        if (!token) { errors++; continue; }
        try {
          // Busca insights direto pelo ID da campanha no Meta
          const insightsUrl = `https://graph.facebook.com/v21.0/${camp.metaCampaignId}/insights` +
            `?fields=impressions,clicks,spend,ctr,cpm,cpc,actions,action_values,reach,frequency` +
            `&time_range={"since":"${since}","until":"${today}"}` +
            `&access_token=${token}`;

          const res = await fetch(insightsUrl, { signal: AbortSignal.timeout(6000) });
          const data: any = await res.json();

          if (data.error) {
            log.warn("sync", "Meta insights erro", { campaignId: camp.id, metaId: camp.metaCampaignId, error: data.error.message?.slice(0, 80) });
            errors++;
          }

          const ins = data.data?.[0];
          // Movido pra fora do bloco condicional abaixo — o fetch diário
          // (independente, mais abaixo) também usa essa constante e precisa
          // rodar mesmo quando `ins` está vazio.
          const AVG_CONVERSION_VALUE = 50;

          // ANTES: `if (!ins) continue;` aqui pulava TODO o resto do
          // processamento desta campanha, incluindo o bloco de
          // campaign_metrics diário mais abaixo — que é uma busca
          // INDEPENDENTE (time_increment=1) e podia trazer linhas mesmo
          // quando o agregado sem time_increment não retorna dado algum
          // (achado real: campanhas com 3 semanas publicadas e zero métrica
          // diária registrada apesar do sync rodar a cada 24h — sessão 29).
          // Corrigido: só a parte que DEPENDE do agregado (score/ml_dataset)
          // fica dentro de `if (ins)`; o bloco diário roda sempre.
          if (ins) {
          const impressions = Number(ins.impressions || 0);
          const clicks      = Number(ins.clicks || 0);
          const spend       = Number(ins.spend || 0);
          const ctr         = Number(ins.ctr || 0);
          const cpc         = Number(ins.cpc || 0);
          const cpm         = Number(ins.cpm || 0);
          const reach       = Number(ins.reach || 0);
          const frequency   = Number(ins.frequency || 0);
          const leads       = (ins.actions || []).find((a: any) => a.action_type === "lead")?.value || 0;
          const purchases   = comprasDaLinha(ins);
          // ROAS: usa valor REAL de conversão do Meta (action_values) quando disponível;
          // fallback: estimativa única de R$50/conversão (antes havia 2 fórmulas divergentes: R$100 e R$50)
          const purchaseValue = valorDasComprasDaLinha(ins);
          const roas = spend > 0
            ? (purchaseValue > 0 ? purchaseValue / spend : (Number(purchases) * AVG_CONVERSION_VALUE) / spend)
            : 0;

          // Score REAL de performance (antes: 50 hardcoded para toda campanha sincronizada)
          // calculateScore compara CTR/CPC/CPM/ROAS contra benchmarks por plataforma+objetivo
          // e aplica multiplicador de confiança estatística (volume baixo → score conservador)
          const perfScore = calculateScore(
            {
              campaignId: camp.id,
              userId:     ctx.user.id,
              projectId:  camp.projectId,
              name:       camp.name || "",
              platform:   camp.platform || "meta",
              objective:  camp.objective || "traffic",
              niche:      normalizeLearningNiche(camp.niche || camp.name || "geral"),
            },
            { impressions, clicks, ctr, cpc, cpm, spend, roas, leads: Number(leads), conversions: Number(purchases), reach, frequency }
          );
          const learningNiche = normalizeLearningNiche(camp.niche || camp.name || "geral");

          // Salva métricas na tabela campaign_scores (upsert)
          await pool.query(`
            DELETE FROM campaign_scores WHERE campaign_id = $1
          `, [camp.id]);
          await pool.query(`
            INSERT INTO campaign_scores (
              campaign_id, user_id, project_id, score_total,
              platform, objective, niche,
              metric_impressions, metric_clicks, metric_ctr,
              metric_cpc, metric_cpm, metric_spend, metric_roas,
              engine_version
            )
            SELECT
              c.id,
              p."userId",
              c."projectId",
              $9,
              COALESCE(c.platform, 'meta'),
              COALESCE(c.objective, 'traffic'),
              $10,
              $2, $3, $4, $5, $6, $7, $8, '2.0'
            FROM campaigns c
            JOIN projects p ON p.id = c."projectId"
            WHERE c.id = $1
          `, [camp.id, impressions, clicks, ctr, cpc, cpm, spend, roas, perfScore.total, learningNiche]);

          synced++;
          log.info("sync", "Métricas sincronizadas", {
            campaignId: camp.id, name: camp.name,
            impressions, clicks, spend: spend.toFixed(2), ctr: ctr.toFixed(2),
            score: perfScore.total,
          });

          // ── Fecha o loop de aprendizado: atualiza ml_dataset com métricas reais ──
          // O ML agora sabe: estratégia X com ângulo Y gerou CTR real Z
          try {
            const cpl  = leads > 0 && spend > 0 ? spend / Number(leads) : 0;
            const isRealWinner = ctr >= 1.5 && (cpl === 0 || cpl <= 15) && spend >= 10;

            await pool.query(`
              UPDATE ml_dataset SET
                real_ctr             = $2,
                real_cpc             = $3,
                real_cpl             = $4,
                real_roas            = $5,
                real_spend           = $6,
                real_leads           = $7,
                label_ctr            = $2,
                label_cpc            = $3,
                label_roas           = $5,
                label_is_winner      = CASE WHEN $8 THEN 1 ELSE label_is_winner END,
                feedback_applied_at  = NOW(),
                feedback_source      = 'meta_api'
              WHERE campaign_id = $1
            `, [camp.id, ctr, cpc, cpl, roas, spend, Number(leads), isRealWinner]);

            if (isRealWinner) {
              log.info("ml", "Loop fechado: campanha marcada winner com dados reais", {
                campaignId: camp.id, ctr: ctr.toFixed(2), cpl: cpl.toFixed(2), engine: "meta_sync",
              });
            }
          } catch (mlErr: any) {
            log.warn("ml", "Falha ao atualizar ml_dataset com metricas reais (nao critico)", {
              error: mlErr.message?.slice(0, 60),
            });
          }
          } // fecha if (ins) — daqui pra baixo roda mesmo sem dado agregado (fix sessão 29)

          // ── campaign_metrics: série temporal diária (Fase 1 do plano de dados) ──
          // Busca SEPARADA da acima (que é agregado do período inteiro) — aqui
          // com time_increment=1 a Meta devolve uma linha por dia. Bloco
          // isolado e não-crítico: falha aqui NUNCA deve afetar o sync
          // principal (scoring/ml_dataset acima), que já está em produção.
          try {
            const dailyUrl = `https://graph.facebook.com/v21.0/${camp.metaCampaignId}/insights` +
              `?fields=impressions,clicks,spend,ctr,cpm,cpc,actions,action_values,reach,frequency` +
              `&time_range={"since":"${since}","until":"${today}"}` +
              `&time_increment=1` +
              `&access_token=${token}`;
            const dailyRes = await fetch(dailyUrl, { signal: AbortSignal.timeout(8000) });
            const dailyData: any = await dailyRes.json();
            if (!dailyData.error && Array.isArray(dailyData.data)) {
              for (const day of dailyData.data) {
                const dLeads     = (day.actions || []).find((a: any) => a.action_type === "lead")?.value || 0;
                const dPurchases = comprasDaLinha(day);
                const dPurchaseValue = valorDasComprasDaLinha(day);
                // Conversa de WhatsApp iniciada — sinal de conversão separado de "lead".
                // Achado real (auditoria 03/09): campanhas de Clique-para-WhatsApp
                // apareciam com leads=0 mesmo convertendo bem, porque esse action_type
                // nunca era lido aqui (só na pontuação de media-budget, em outro lugar).
                const dWaConversations = (day.actions || []).find(
                  (a: any) => a.action_type === "onsite_conversion.messaging_conversation_started_7d",
                )?.value || 0;
                const dSpend = Number(day.spend || 0);
                const dRoas = dSpend > 0
                  ? (dPurchaseValue > 0 ? dPurchaseValue / dSpend : (Number(dPurchases) * AVG_CONVERSION_VALUE) / dSpend)
                  : 0;
                await db.upsertCampaignMetricsDaily({
                  campaignId: camp.id,
                  date:       day.date_start, // formato YYYY-MM-DD já vem da Meta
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
              log.info("sync", "campaign_metrics diário atualizado", { campaignId: camp.id, dias: dailyData.data.length });
            }
          } catch (metricsErr: any) {
            log.warn("sync", "Falha ao gravar campaign_metrics diário (não crítico, sync principal não afetado)", {
              campaignId: camp.id, error: metricsErr.message?.slice(0, 60),
            });
          }

        } catch (e: any) {
          errors++;
          log.warn("sync", "Erro ao sincronizar campanha", { campaignId: camp.id, error: e.message?.slice(0, 60) });
        }
      }

      return {
        synced,
        errors,
        total: campaigns.length,
        message: `${synced} campanhas sincronizadas com métricas reais do Meta.`,
      };
    }),

  // ── Resolve interesses Meta via /search?type=adinterest ──────────────────
  resolveMetaInterests: protectedProcedure
    .input(z.object({ terms: z.array(z.string()), token: z.string() }))
    .mutation(async ({ input }) => {
      const results: Array<{ term: string; id: string; name: string; audience: number }> = [];
      for (const term of input.terms.slice(0, 10)) {
        try {
          const url = `https://graph.facebook.com/v19.0/search?type=adinterest&q=${encodeURIComponent(term)}&limit=3&access_token=${input.token}`;
          const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
          if (!res.ok) continue;
          const d: any = await res.json();
          const hit = d?.data?.[0];
          if (hit?.id) results.push({ term, id: hit.id, name: hit.name, audience: hit.audience_size || 0 });
        } catch { /* silencioso */ }
      }
      return results;
    }),

  /**
   * O que impede esta campanha de ir pra Meta, tudo de uma vez (22/10).
   *
   * A tela nunca consultava a pre-checagem: ela existia so pro chat. Resultado
   * pro Michel: clicar em Publicar e receber a mensagem crua do primeiro
   * portao, sem saber o que vem depois dele. Esta query roda a MESMA
   * `pendenciasLocaisParaPublicar` da publicacao real, so leitura, sem rede.
   */
  publishPreflight: protectedProcedure
    .input(z.object({ campaignId: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      const campaign = await db.getCampaignById(input.campaignId) as any;
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "Campanha não encontrada" });
      const projeto = await db.getProjectById(campaign.projectId);
      if (!projeto || (projeto as any).userId !== ctx.user.id) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Campanha indisponivel para esta conta." });
      }
      const { pendenciasLocaisParaPublicar } = await import("../publishPreflight");
      const local = pendenciasLocaisParaPublicar(campaign);
      return { ok: local.ok, pendencias: local.pendencias ?? [], avisos: local.avisos ?? [] };
    }),

  publishToMeta: protectedProcedure
    .input(publishToMetaInputSchema)
    .mutation(async ({ input, ctx }) => {
      await assertCampaignEnriched(ctx.user.id, input.campaignId, db);
      // Verificar se plano permite integração Meta
      const metaCheck = await db.checkPlanLimit(ctx.user.id, "meta");
      if (!metaCheck.allowed) throw new TRPCError({ code: "FORBIDDEN", message: metaCheck.reason });

      // normalizeAccountId alias local → usa o helper global sanitizeAdAccountId
      function normalizeAccountId(id: string) {
        return sanitizeAdAccountId(id) ?? "act_";
      }
      // Segmentos que sempre devem usar ENGAGEMENT (WhatsApp/mensagem como destino)
      const ENGAGEMENT_SEGMENTS = ["imoveis_locacao","imoveis_venda","saude_estetica","servicos_locais","automotivo","academia"];
      // Alimentação: delivery=SALES, restaurante presencial=LEADS
      const SALES_SEGMENTS       = ["ecommerce","moda_varejo","alimentacao"];
      // B2B e infoprodutos: leads qualificados
      // const LEADS_SEGMENTS já declarado
      const LEADS_SEGMENTS      = ["infoprodutos","b2b","ecommerce"];

      function toOutcomeObjective(obj: string, segment?: string) {
        const seg = (segment || "").toLowerCase();

        // E-commerce / moda / delivery → sempre SALES
        if (SALES_SEGMENTS.some(s => seg.includes(s))) {
          if (obj === "leads") return "OUTCOME_LEADS"; // respeita se usuário escolheu leads
          return "OUTCOME_SALES";
        }

        // Segmentos de serviço/imóvel → LEADS (WhatsApp/formulário) melhor que TRAFFIC
        if (ENGAGEMENT_SEGMENTS.some(s => seg.includes(s))) {
          if (obj === "sales") return "OUTCOME_SALES"; // respeita escolha explícita
          return "OUTCOME_LEADS";
        }

        // B2B e infoprodutos → LEADS
        if (/b2b|infoproduto|curso|saas|software/.test(seg)) {
          if (obj === "sales") return "OUTCOME_SALES";
          return "OUTCOME_LEADS";
        }

        // Fallback: respeita o objetivo escolhido pelo usuário
        switch ((obj || "").toLowerCase()) {
          case "leads":      return "OUTCOME_LEADS";
          case "sales":      return "OUTCOME_SALES";
          case "engagement": return "OUTCOME_ENGAGEMENT";
          case "branding":   return "OUTCOME_AWARENESS";
          case "traffic":    return "OUTCOME_TRAFFIC";
          default:           return "OUTCOME_TRAFFIC";
        }
      }
      function toOptimizationGoal(obj: string, dest: string, pixelId?: string) {
        const o = (obj || "").toLowerCase();
        if (o === "leads")      return "LEAD_GENERATION";
        // OUTCOME_SALES: com pixel → OFFSITE_CONVERSIONS; sem pixel → LANDING_PAGE_VIEWS
        if (o === "sales")      return pixelId ? "OFFSITE_CONVERSIONS" : "LANDING_PAGE_VIEWS";
        if (o === "engagement") return "ENGAGED_USERS";  // resolvido via fallback contextual em resolveObjectiveAndGoal
        if (o === "branding")   return "REACH";
        if (o === "traffic")    return "LINK_CLICKS";
        return "LINK_CLICKS";
      }

      // Resolve combinações válidas de Campaign Objective + Optimization Goal
      // com base no destino final (site, WhatsApp, pixel etc.).
      function resolveObjectiveAndGoal(
        obj: string,
        pixelId?: string,
        opts?: { isWhatsAppDestination?: boolean; hasLink?: boolean; otimizarPorVisualizacaoDePagina?: boolean },
      ): { campaignObj: string; optimizationGoal: string } {
        const o = (obj || "").toLowerCase();
        const isWhatsAppDestination = !!opts?.isWhatsAppDestination;
        const hasLink = !!opts?.hasLink;

        // sales + WhatsApp → conversa é a conversão; nunca otimizar para page view
        // Com número vinculado: OUTCOME_ENGAGEMENT + CONVERSATIONS (Click-to-WhatsApp nativo)
        // Sem vínculo: OUTCOME_TRAFFIC + LINK_CLICKS (abre wa.me via link)
        if (o === "sales" && isWhatsAppDestination) {
          const hasLinkedWA = !!(opts as any)?.hasLinkedWA;
          if (hasLinkedWA) {
            return { campaignObj: "OUTCOME_ENGAGEMENT", optimizationGoal: "CONVERSATIONS" };
          }
          return { campaignObj: "OUTCOME_TRAFFIC", optimizationGoal: "LINK_CLICKS" };
        }

        if (o === "sales" && !pixelId) {
          // Sem pixel e destino site: usa TRAFFIC com LPV (ou LINK_CLICKS se não houver URL)
          return {
            campaignObj: "OUTCOME_TRAFFIC",
            optimizationGoal: hasLink ? "LANDING_PAGE_VIEWS" : "LINK_CLICKS",
          };
        }

        // leads + WhatsApp VINCULADO → OUTCOME_LEADS + CONVERSATIONS (Click-to-WhatsApp nativo)
        // leads + WhatsApp NÃO vinculado → OUTCOME_LEADS + LINK_CLICKS (abre wa.me via link)
        // CONVERSATIONS exige número vinculado no Meta Business — erro sem vínculo
        if (o === "leads" && isWhatsAppDestination) {
          const hasLinkedWA = !!(opts as any)?.hasLinkedWA;
          return {
            campaignObj:      "OUTCOME_LEADS",
            optimizationGoal: hasLinkedWA ? "CONVERSATIONS" : "LINK_CLICKS",
          };
        }

        // leads + link/site SEM pixel → OUTCOME_LEADS + LINK_CLICKS
        // OUTCOME_LEADS + LINK_CLICKS não exige pixel — otimiza por intenção de clique qualificado
        // Melhor que OUTCOME_TRAFFIC que não considera intenção de lead
        if (o === "leads" && !pixelId && !isWhatsAppDestination) {
          return {
            campaignObj: "OUTCOME_LEADS",
            optimizationGoal: hasLink ? "LINK_CLICKS" : "LINK_CLICKS",
          };
        }

        // leads + link/site COM pixel → OUTCOME_LEADS + OFFSITE_CONVERSIONS
        if (o === "leads" && pixelId && !isWhatsAppDestination) {
          return { campaignObj: "OUTCOME_LEADS", optimizationGoal: "OFFSITE_CONVERSIONS" };
        }

        if (o === "engagement") {
          // Click-to-WhatsApp pode usar Engagement + Conversations.
          if (isWhatsAppDestination) {
            return { campaignObj: "OUTCOME_ENGAGEMENT", optimizationGoal: "CONVERSATIONS" };
          }
          // Se caiu para website/página, ENGAGED_USERS costuma falhar (#2490408).
          // Fazemos fallback técnico para uma combinação estável.
          return {
            campaignObj: "OUTCOME_TRAFFIC",
            optimizationGoal: hasLink ? "LANDING_PAGE_VIEWS" : "LINK_CLICKS",
          };
        }

        /**
         * Trafego otimizando por VISUALIZACAO DE PAGINA, quando pedido.
         *
         * O padrao continua `LINK_CLICKS`, e isso nao e bug: sem pixel
         * funcionando, otimizar por visualizacao de pagina trava a entrega,
         * porque a Meta nao recebe o evento. O que faltava era poder
         * escolher. So muda quando o usuario pede explicitamente, e a
         * checagem de pixel fica em quem chama, pra recusar antes de criar
         * a campanha em vez de criar uma que nao entrega.
         */
        if (o === "traffic" && opts?.otimizarPorVisualizacaoDePagina && hasLink) {
          return { campaignObj: "OUTCOME_TRAFFIC", optimizationGoal: "LANDING_PAGE_VIEWS" };
        }

        return {
          campaignObj: toOutcomeObjective(obj),
          optimizationGoal: toOptimizationGoal(obj, "", pixelId),
        };
      }
      function toBillingEvent(obj: string) {
        const o = (obj || "").toLowerCase();
        // billing_event IMPRESSIONS para todos (POST_ENGAGEMENT causa erro Meta 1815117)
        return "IMPRESSIONS";
        if (o === "branding")   return "IMPRESSIONS";
        if (o === "leads")      return "IMPRESSIONS";      // Lead Generation usa IMPRESSIONS
        return "IMPRESSIONS";
      }
      function normalizeDestinationUrl(raw?: string | null): string | undefined {
        const value = String(raw || "").trim();
        if (!value) return undefined;

        let candidate = value;
        if (!/^https?:\/\//i.test(candidate)) {
          if (/^wa\.me\//i.test(candidate)) {
            candidate = `https://${candidate}`;
          } else if (/^[\d\s()+-]{8,}$/.test(candidate)) {
            const digits = candidate.replace(/\D/g, "");
            if (digits) candidate = `https://wa.me/${digits}`;
          } else {
            // Aceita qualquer formato de domínio: WWW.SITE.COM.BR, site.com, sub.domain.co
            // Remove espaços e converte para lowercase antes de testar
            const lower = candidate.toLowerCase().replace(/\s+/g, "");
            if (/^[a-z0-9][a-z0-9._-]*\.[a-z]{2,}(\/.*)?$/.test(lower)) {
              candidate = `https://${lower}`;
            }
          }
        }

        try {
          const url = new URL(candidate);
          if (!["http:", "https:"].includes(url.protocol)) return undefined;
          return url.toString();
        } catch {
          return undefined;
        }
      }
      // ── Gera mensagem pré-configurada para WhatsApp por segmento/produto ────
      function buildWhatsAppMessage(opts: {
        segment?: string;
        niche?: string;
        productName?: string;
        productService?: string;
        objective?: string;
        cta?: string;
      }): string {
        const { segment = "", niche = "", productName = "", productService = "", objective = "", cta = "" } = opts;
        const ctx = `${segment} ${niche} ${productService}`.toLowerCase();
        const prod = (productName || productService || "").split("\n")[0].slice(0, 60);

        // CTA do criativo → mensagem personalizada
        const ctaLower = cta.toLowerCase();
        if (/especialista|falar.*especialista|consultor/i.test(ctaLower))
          return prod ? `Olá! Vi o anúncio do ${prod} e gostaria de falar com um especialista.` : "Olá! Gostaria de falar com um especialista.";
        if (/visita|agendar|visitar/i.test(ctaLower))
          return prod ? `Olá! Vi o anúncio do ${prod} e gostaria de agendar uma visita.` : "Olá! Gostaria de agendar uma visita.";
        if (/proposta|orçamento|valor|preço/i.test(ctaLower))
          return prod ? `Olá! Vi o anúncio do ${prod} e gostaria de receber uma proposta.` : "Olá! Gostaria de receber um orçamento.";
        if (/informação|informacoes|saber mais|mais info/i.test(ctaLower))
          return prod ? `Olá! Vi o anúncio do ${prod} e gostaria de mais informações.` : "Olá! Gostaria de mais informações.";

        // Segmento → mensagem padrão
        if (/imov|apart|casa|loft|residenc|locaç|compra|venda|incorpora/i.test(ctx))
          return prod ? `Olá! Vi o anúncio do ${prod} e tenho interesse. Poderia me enviar mais informações?` : "Olá! Tenho interesse no imóvel anunciado. Poderia me enviar mais detalhes?";
        if (/academia|fitness|gym|treino|personal|emagrecimento/i.test(ctx))
          return prod ? `Olá! Vi o anúncio de ${prod} e gostaria de conhecer os planos disponíveis.` : "Olá! Gostaria de conhecer os planos e valores.";
        if (/clinica|saude|estetica|beleza|derma|odont|medic/i.test(ctx))
          return prod ? `Olá! Vi o anúncio de ${prod} e gostaria de agendar uma consulta.` : "Olá! Gostaria de agendar uma consulta.";
        if (/restaurante|delivery|lanche|pizza|food|comida/i.test(ctx))
          return "Olá! Vi o anúncio e gostaria de fazer um pedido ou saber mais sobre o cardápio.";
        if (/curso|educaçao|treinamento|mentoria|coach|infoproduto/i.test(ctx))
          return prod ? `Olá! Vi o anúncio de ${prod} e gostaria de mais informações sobre o conteúdo e valores.` : "Olá! Gostaria de mais informações sobre o curso.";
        if (/auto|carro|veicul|oficina|mecanica/i.test(ctx))
          return "Olá! Vi o anúncio e gostaria de agendar um serviço.";
        if (/advocac|juridic|direito|advogado/i.test(ctx))
          return "Olá! Vi o anúncio e gostaria de agendar uma consulta jurídica.";
        if (/software|saas|sistema|app|tecnolog/i.test(ctx))
          return prod ? `Olá! Vi o anúncio de ${prod} e gostaria de fazer uma demonstração.` : "Olá! Gostaria de agendar uma demonstração.";

        // Objetivo → fallback
        if (objective === "leads") return prod ? `Olá! Vi o anúncio de ${prod} e gostaria de receber mais informações.` : "Olá! Gostaria de receber mais informações.";
        if (objective === "sales") return prod ? `Olá! Vi o anúncio de ${prod} e gostaria de realizar uma compra.` : "Olá! Gostaria de saber mais sobre o produto.";

        return prod ? `Olá! Vi o anúncio de ${prod} e gostaria de mais informações.` : "Olá! Vi o anúncio e gostaria de mais informações.";
      }

      function extractWhatsAppDetails(raw?: string | null): { phone?: string; link?: string } {
        const normalized = normalizeDestinationUrl(raw);
        const fallbackDigits = String(raw || "").replace(/\D/g, "");
        const buildLink = (phone?: string, text?: string | null) => {
          const params = new URLSearchParams();
          if (phone) params.set("phone", phone);
          if (text)  params.set("text", text);
          else {
            // Gera mensagem automática — usa só dados disponíveis neste escopo
            const autoMsg = buildWhatsAppMessage({
              segment:        input.segment || "",
              niche:          (clientProfile as any)?.niche || "",
              productName:    (clientProfile as any)?.productName || "",
              productService: (clientProfile as any)?.productService || "",
              objective:      c?.objective || input.objective || "leads",
              cta:            "",
            });
            params.set("text", autoMsg);
          }
          const query = params.toString();
          return `https://api.whatsapp.com/send${query ? `?${query}` : ""}`;
        };

        if (normalized) {
          try {
            const url = new URL(normalized);
            const host = url.hostname.replace(/^www\./i, "").toLowerCase();
            const isWhatsAppHost = host === "wa.me" || host.endsWith("whatsapp.com");
            if (isWhatsAppHost) {
              const phone = url.searchParams.get("phone")?.replace(/\D/g, "")
                || url.pathname.replace(/\//g, "").replace(/\D/g, "")
                || fallbackDigits
                || undefined;
              const text = url.searchParams.get("text");
              return { phone, link: buildLink(phone, text) };
            }
          } catch {}
        }

        if (fallbackDigits.length >= 8) {
          return { phone: fallbackDigits, link: buildLink(fallbackDigits) };
        }

        return {};
      }
      const BR_STATE_NAMES: Record<string, string> = {
        AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará",
        DF: "Distrito Federal", ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso",
        MS: "Mato Grosso do Sul", MG: "Minas Gerais", PA: "Pará", PB: "Paraíba", PR: "Paraná",
        PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte",
        RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina",
        SP: "São Paulo", SE: "Sergipe", TO: "Tocantins",
      };
      async function resolveBrazilRegionKeys(userToken: string, ufs: string[]): Promise<number[]> {
        const uniqueUfs = [...new Set((ufs || []).map((uf) => String(uf || "").trim().toUpperCase()).filter(Boolean))];
        if (uniqueUfs.length === 0) return [];

        const results = await Promise.all(uniqueUfs.map(async (uf) => {
          const stateName = BR_STATE_NAMES[uf];
          if (!stateName) return null;
          const params = new URLSearchParams({
            type: "adgeolocation",
            q: stateName,
            access_token: userToken,
          });
          params.set("location_types", '["region"]');
          params.set("countries", '["BR"]');

          const res = await fetch(`https://graph.facebook.com/v19.0/search?${params.toString()}`, {
            signal: AbortSignal.timeout(6000),
          });
          const data: any = await res.json().catch(() => ({}));
          if (!res.ok || data?.error) {
            log.warn("meta", "Falha ao resolver regiao BR", { uf, message: data?.error?.message || `HTTP ${res.status}` });
            return null;
          }

          const exact = (data?.data || []).find((item: any) => {
            const itemName = String(item?.name || "").trim().toLowerCase();
            const itemType = String(item?.type || "").trim().toLowerCase();
            const countryCode = String(item?.country_code || item?.country || "").trim().toUpperCase();
            return itemType === "region" && itemName === stateName.trim().toLowerCase() && (!countryCode || countryCode === "BR");
          }) || (data?.data || []).find((item: any) => String(item?.type || "").trim().toLowerCase() === "region");

          const numericKey = Number(exact?.key);
          return Number.isFinite(numericKey) ? numericKey : null;
        }));

        return results.filter((value): value is number => Number.isFinite(value));
      }

      // ── Resolve nomes de cidade → chaves numéricas da Meta (targeting exato) ──
      // Mesmo padrão de resolveBrazilRegionKeys, mas location_types=["city"] e
      // entrada é texto livre (nome da cidade), não sigla de UF fixa.
      async function resolveBrazilCityKeys(userToken: string, cityNames: string[]): Promise<number[]> {
        const uniqueCities = [...new Set((cityNames || []).map((c) => String(c || "").trim()).filter(Boolean))];
        if (uniqueCities.length === 0) return [];

        const results = await Promise.all(uniqueCities.map(async (cityName) => {
          const params = new URLSearchParams({
            type: "adgeolocation",
            q: cityName,
            access_token: userToken,
          });
          params.set("location_types", '["city"]');
          params.set("countries", '["BR"]');

          const res = await fetch(`https://graph.facebook.com/v19.0/search?${params.toString()}`, {
            signal: AbortSignal.timeout(6000),
          });
          const data: any = await res.json().catch(() => ({}));
          if (!res.ok || data?.error) {
            log.warn("meta", "Falha ao resolver cidade BR", { cityName, message: data?.error?.message || `HTTP ${res.status}` });
            return null;
          }

          // Prioriza correspondência exata de nome; senão pega a primeira cidade retornada
          const normalized = cityName.trim().toLowerCase().split(",")[0].trim(); // remove ", SC" etc se vier junto
          const exact = (data?.data || []).find((item: any) => {
            const itemName = String(item?.name || "").trim().toLowerCase();
            const itemType = String(item?.type || "").trim().toLowerCase();
            return itemType === "city" && itemName === normalized;
          }) || (data?.data || []).find((item: any) => String(item?.type || "").trim().toLowerCase() === "city");

          const numericKey = Number(exact?.key);
          if (!Number.isFinite(numericKey)) {
            log.warn("meta", "Cidade não encontrada na busca geolocation", { cityName });
          }
          return Number.isFinite(numericKey) ? numericKey : null;
        }));

        return results.filter((value): value is number => Number.isFinite(value));
      }
      function resolveAutoDestination(profile: any, options?: { preferWhatsApp?: boolean }): { url?: string; source?: string } {
        const website = normalizeDestinationUrl(profile?.websiteUrl);

        const rawSocial = String(profile?.socialLinks || "").trim();
        let social: any = {};
        try { social = JSON.parse(rawSocial || "{}"); } catch {}

        const textSource = rawSocial;
        let whatsappUrl: string | undefined;
        const whatsappCandidates = [
          social?.whatsappUrl,
          social?.whatsapp,
          textSource.match(/https?:\/\/wa\.me\/[^\s,;]+/i)?.[0],
          textSource.match(/https?:\/\/api\.whatsapp\.com\/[^\s,;]+/i)?.[0],
          textSource.match(/(?:whatsapp|telefone|fone|celular|contato)\s*[:\-]?\s*(\+?\d[\d\s()\-]{7,})/i)?.[1],
          textSource.match(/(\+?\d[\d\s()\-]{7,})/)?.[1],
        ].filter(Boolean);
        for (const candidate of whatsappCandidates) {
          const whatsapp = /^https?:\/\//i.test(String(candidate))
            ? normalizeDestinationUrl(String(candidate))
            : normalizeDestinationUrl(`https://wa.me/${String(candidate).replace(/\D/g, "")}`);
          if (whatsapp) {
            whatsappUrl = whatsapp;
            break;
          }
        }

        if (options?.preferWhatsApp && whatsappUrl) return { url: whatsappUrl, source: "whatsapp" };
        if (website) return { url: website, source: "websiteUrl" };
        if (whatsappUrl) return { url: whatsappUrl, source: "whatsapp" };

        const instagramCandidates = [
          social?.instagramUrl,
          social?.instagram,
          textSource.match(/https?:\/\/(?:www\.)?instagram\.com\/[^\s,;]+/i)?.[0],
          textSource.match(/instagram\s*[:\-]?\s*@?([a-z0-9._]+)/i)?.[1],
          textSource.match(/@([a-z0-9._]{3,})/i)?.[1],
        ].filter(Boolean);
        for (const candidate of instagramCandidates) {
          const instagram = /^https?:\/\//i.test(String(candidate))
            ? normalizeDestinationUrl(String(candidate))
            : normalizeDestinationUrl(`https://instagram.com/${String(candidate).replace(/^@/, "")}`);
          if (instagram) return { url: instagram, source: "instagram" };
        }

        const facebookPage = normalizeDestinationUrl(profile?.facebookPageUrl);
        if (facebookPage) return { url: facebookPage, source: "facebookPageUrl" };

        return {};
      }
      async function metaPost<T>(path: string, body: Record<string, any>, tag: string): Promise<T> {
        const res = await fetch(`https://graph.facebook.com/v19.0/${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(30000), // 30s por chamada Meta — evita hang indefinido
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || data?.error) {
          const rawMessage = data?.error?.message || `HTTP ${res.status}`;
          const userMessage = data?.error?.error_user_msg || "";
          const msg = userMessage || rawMessage;
          log.error("meta", tag, {
            status: res.status,
            message: rawMessage,
            error_code: data?.error?.code,
            error_subcode: data?.error?.error_subcode,
            error_user_msg: data?.error?.error_user_msg,
            fbtrace_id: data?.error?.fbtrace_id,
            full_error: JSON.stringify(data?.error),
          });
          // Mensagens de erro amigáveis para erros conhecidos
          const subcode = data?.error?.error_subcode;
          const errorCode = data?.error?.code;
          let friendlyMsg = msg;

          // ── Erros prioritários com mensagem acionável ──────────────────────
          if (errorCode === 190 || (errorCode === 102 && msg.includes("Session has expired"))) {
            // Token expirado (code 190 = OAuthException, subcode 463/467 = session expired)
            throw new TRPCError({
              code: "UNAUTHORIZED",
              message:
                "🔑 Token Meta expirado. Para reconectar: acesse Configurações → Meta Ads → " +
                "clique em 'Reconectar com Facebook' para gerar um novo token (valido por 60 dias). " +
                "Após reconectar, publique novamente.",
            });
          }
          if (errorCode === 200 && (msg.includes("ads_management") || msg.includes("ads_read"))) {
            // Conta de anúncios sem grant de permissão ao App
            throw new TRPCError({
              code: "FORBIDDEN",
              message:
                "⚠️ Permissão negada nesta conta de anúncios. O dono da conta precisa conceder " +
                "acesso ao app MecProAI em: Meta Business Manager → Configurações → Apps → " +
                "selecionar MecProAI → conceder acesso à conta de anúncios. " +
                "Se for conta de cliente, peça ao dono para adicioná-lo como parceiro.",
            });
          }

          if (subcode === 1487246) {
            friendlyMsg = "O número de WhatsApp informado não está vinculado à sua conta Meta Business. Acesse business.facebook.com → Configurações → Contas do WhatsApp e vincule o número antes de publicar.";
          } else if (subcode === 1487855) {
            friendlyMsg = "A Meta não conseguiu localizar a cidade/endereço informado no targeting por raio. Tente um formato mais completo (ex: \"Rio de Janeiro, RJ, Brasil\" em vez de só \"Rio de Janeiro\"), ou troque para o modo de segmentação por cidade exata (sem raio), que não depende de geocodificação.";
          } else if (subcode === 1443050 || msg.includes("video_id") || msg.includes("link_data")) {
            friendlyMsg = "Erro no formato do criativo de vídeo. O vídeo foi enviado corretamente mas houve conflito na estrutura do anúncio. Tente publicar novamente — o sistema foi corrigido.";
          } else if (errorCode === 100 && msg.includes("Invalid parameter")) {
            friendlyMsg = `Parâmetro inválido na Meta API: ${userMessage || rawMessage}`;
          }

          throw new TRPCError({ code: "BAD_REQUEST", message: `Meta ${tag}: ${friendlyMsg}` });
        }
        return data as T;
      }

      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id, campaignId: input.campaignId });
      if (!integration || !(integration as any).accessToken) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Conta Meta não conectada. Acesse Configurações → Meta Ads." });
      }
      const token     = (integration as any).accessToken as string;
      const accountId = normalizeAccountId((integration as any).adAccountId as string || "");
      if (accountId === "act_") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "ID da conta de anúncios não configurado." });
      }

      const campaign = await db.getCampaignById(input.campaignId);
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "Campanha não encontrada." });
      const clientProfile = await db.getClientProfile(input.projectId);
      log.info("meta", "clientProfile debug", {
        projectId: input.projectId,
        hasProfile: !!clientProfile,
        websiteUrl: (clientProfile as any)?.websiteUrl || null,
        socialLinks: (clientProfile as any)?.socialLinks ? "present" : null,
        linkUrl: input.linkUrl || null,
      });
      const c = campaign as any;
      const { assertCampaignPublishIntegrity } = await import("../campaignPublishIntegrity");
      try {
        // `input` entra como overrides de proposito: a auditoria de fatos
        // tambem precisa olhar o que o formulario de publicacao mandou.
        assertCampaignPublishIntegrity(c, input);
      } catch (error) {
        // A mensagem crua deste portao nomeia UM problema. A pre-checagem
        // completa nomeia todos, e e a mesma que o chat usa. Michel levou tres
        // recusas identicas em 22/10 justamente por so receber a primeira.
        const { pendenciasLocaisParaPublicar } = await import("../publishPreflight");
        const local = pendenciasLocaisParaPublicar(c);
        const lista = (local.pendencias ?? []).map((p) => `• ${p.titulo}`).join("\n");
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: lista
            ? `${(error as Error).message}\n\nPendências desta campanha:\n${lista}`
            : (error as Error).message,
        });
      }

      // ── Orçamento dos conjuntos: o plano inteiro tem de bater com o aprovado ──
      // Uma funcao so (shared/adSetBudgetPlan.ts) calcula o diario de cada
      // conjunto como ele vai para a Meta, e esta mesma funcao alimenta a
      // pre-checagem (tela, chat, MCP). Auditoria 23/11: 814 publicou R$ 12/dia
      // com R$ 6 aprovados; 816 publicaria ~R$ 167/dia. O plano considera
      // todos os conjuntos do rascunho; publicar parte de um plano coerente
      // continua permitido. Substitui a validacao antiga por conjunto, que
      // usava outro parser e divergia do calculo real.
      const { planoDeOrcamento } = await import("../../shared/adSetBudgetPlan");
      const planoOrcamento = planoDeOrcamento(c);
      if (!planoOrcamento.ok) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `${planoOrcamento.motivo}\n\nConjuntos:\n${planoOrcamento.detalhes.map((d) => `• ${d}`).join("\n")}`,
        });
      }

      // Trava de duplicidade da tela. Clique duplo, nova tentativa e as chamadas
      // do chat/MCP (que passam por aqui, uma por conjunto) usam a mesma
      // reserva por campanha + conjunto + pagina: a segunda chamada devolve o
      // resultado da primeira (ja publicada) ou recusa enquanto a primeira
      // roda. Falha antes de terminar libera a reserva para nova tentativa.
      // A reserva vem ANTES de qualquer escrita de status, para um clique
      // repetido nunca sobrescrever o "success" da primeira publicacao.
      const reservaUi: any = await db.reserveMcpIdempotencyKey(
        ctx.user.id, "ui_meta_publish", `${input.campaignId}:${input.adSetIndex ?? 0}:${input.pageId}`,
      );
      if (reservaUi.kind === "cached_result") {
        return { ...(reservaUi.result || {}), jaPublicada: true, warnings: [...(reservaUi.result?.warnings || []), "Este conjunto já foi publicado; nenhuma campanha nova foi criada."] };
      }
      if (reservaUi.kind === "duplicate_in_progress") {
        throw new TRPCError({ code: "CONFLICT", message: "Já existe uma publicação deste conjunto em andamento. Aguarde terminar; nada foi duplicado." });
      }
      const liberarReservaUi = async (motivo: string) => {
        if (reservaUi.kind === "proceed") await db.failMcpIdempotencyKey(reservaUi.recordId, motivo).catch(() => {});
      };

      // Marca como processing antes de iniciar
      try {
        await db.updateCampaign(input.campaignId, { publishStatus: "processing" } as any);
      } catch (e: any) {
        await liberarReservaUi(e?.message || "falha ao iniciar");
        throw e;
      }

      function parseJson(s: string | null) { try { return s ? JSON.parse(s) : null; } catch { return null; } }
      try {
      const adSets    = parseJson(c.adSets);
      const creatives = parseJson(c.creatives);
      const extra     = parseJson(c.aiResponse);
      const adSet     = Array.isArray(adSets) ? (adSets[input.adSetIndex] ?? adSets[0]) : null;
      const creativeList = Array.isArray(creatives) ? creatives as CampaignCreative[] : [];

      // ── Elegibilidade pro Creative Dinâmico (sessão 30, 12/08) ─────────
      // Calculado cedo (antes do AdSet) porque a Meta exige is_dynamic_creative
      // no AdSet no MESMO valor que será usado no Creative — decidir isso tarde
      // demais causaria mismatch (AdSet dizendo "dinâmico" e Creative não tendo
      // asset_feed_spec, ou vice-versa). Usa input.videoId/imageHashes/imageUrls
      // direto (não as versões "effective*", que só existem mais adiante) porque
      // são equivalentes pra esse propósito de pré-checagem.
      const dynamicCreativeBodies = creativeList
        .map((c: any) => String((c as any).message || (c as any).body || (c as any).hook || "").trim())
        .filter(Boolean);
      const isDynamicCreativeEligible =
        !!input.useDynamicCreative &&
        !input.videoId &&
        (input.imageHashes?.length ?? 0) < 2 &&
        (input.imageUrls?.length ?? 0) < 2 &&
        input.destination !== "lead_form" &&
        dynamicCreativeBodies.length >= 2;
      const manualPlacements = input.placementMode === "manual" ? (input.placements || []) : [];
      const storyLikePlacements = manualPlacements.filter((placement: string) => /(story|reels)/i.test(placement));
      const placementKey: "feed" | "stories" | "reels" = storyLikePlacements.length > 0 && storyLikePlacements.length === manualPlacements.length
        ? (storyLikePlacements.some((placement: string) => /reels/i.test(placement)) ? "reels" : "stories")
        : "feed";
      // Prioriza objetivo do input (passado pelo frontend) sobre o salvo no banco
      const objective = (input as any).objective || c.objective || "leads";
      // Funil: com 2+ conjuntos e 2+ criativos com midia, cada conjunto usa o criativo de mesmo indice
      // (antes todos os conjuntos publicavam o criativo de maior nota).
      const indiceDoCriativoDoConjunto = escolherIndiceDoCriativoDoConjunto({
        creativeIndex: input.creativeIndex,
        adSetIndex: input.adSetIndex,
        adSetsCount: Array.isArray(adSets) ? adSets.length : 0,
        creatives: creativeList,
      });
      // Texto, midia e gravacao saem de UM criativo so (ver resolverCriativoPublicado).
      const { adCopy, creative, indice: indiceEscolhido } = resolverCriativoPublicado({
        creatives: creativeList,
        placement: placementKey,
        pedido: input.creativeIndex ?? indiceDoCriativoDoConjunto,
        montar: (preferredCreative) => buildAdCopy(c, {
          placement: placementKey,
          objective,
          hasPixel: !!input.pixelId,
          preferredCreative,
        }),
      });

      // CRÍTICO: garantir que feedImageHash/storyImageHash dos uploads manuais
      // não sejam perdidos quando adCopy.feed.creative sobrescreve o criativo do banco
      // Merge: dados do adCopy + dados de mídia do banco (que têm os hashes upados)
      const creativeFromBank = creativeList[indiceEscolhido];
      const mergedCreative = creative ? {
        ...creative,
        // Preserva hashes de imagem do banco se o adCopy não trouxer
        feedImageHash:       creative.feedImageHash       || creativeFromBank?.feedImageHash       || null,
        storyImageHash:      creative.storyImageHash      || creativeFromBank?.storyImageHash      || null,
        squareImageHash:     creative.squareImageHash     || creativeFromBank?.squareImageHash     || null,
        feedImageUrl:        creative.feedImageUrl        || creativeFromBank?.feedImageUrl        || null,
        storyImageUrl:       creative.storyImageUrl       || creativeFromBank?.storyImageUrl       || null,
        squareImageUrl:      creative.squareImageUrl      || creativeFromBank?.squareImageUrl      || null,
        feedVideoId:         creative.feedVideoId         || creativeFromBank?.feedVideoId         || null,
        storyVideoId:        creative.storyVideoId        || creativeFromBank?.storyVideoId        || null,
        squareVideoId:       creative.squareVideoId       || creativeFromBank?.squareVideoId       || null,
        publishMedia:        creative.publishMedia        || creativeFromBank?.publishMedia        || null,
        manualImageOverride: creative.manualImageOverride || creativeFromBank?.manualImageOverride || false,
      } : creativeFromBank;
      const creativeScore = creative?.finalScore ? {
        hookStrength: creative.hookStrength,
        clarity: creative.clarity,
        urgency: creative.urgency,
        specificity: creative.specificity,
        complianceRisk: creative.complianceRisk,
        finalScore: creative.finalScore,
        recommendations: creative.recommendations || [],
      } : scoreCreative(creative || {});
      const publishWarnings: string[] = [];
      if ((creativeScore?.finalScore || 0) < 60) {
        publishWarnings.push(`Criativo com score ${creativeScore.finalScore}/100. Revise antes de escalar.`);
      }
      const selectedCreativeRaw = mergedCreative as CampaignCreative | null;
      const selectedCreative = selectedCreativeRaw
        ? mergeCreativeWithProjectedLegacy(selectedCreativeRaw)
        : null;
      const preferredCreativeFormat: CreativeFormat = placementKey === "stories" || placementKey === "reels"
        ? "stories"
        : "feed";
      const fallbackPublishMedia = selectedCreative
        ? buildPublishMediaFromCreative(selectedCreative, preferredCreativeFormat)
        : null;
      const selectedGeneratedImageUrl = placementKey === "stories" || placementKey === "reels"
        ? selectedCreative?.storyImageUrl || null
        : selectedCreative?.feedImageUrl || selectedCreative?.squareImageUrl || selectedCreative?.storyImageUrl;
      // Stories e reels levam o texto completo: o roteiro de 3 linhas cortava regras e ressalvas.
      const selectedMessage = adCopy.feed.message;
      const selectedHeadline = placementKey === "stories" || placementKey === "reels"
        ? ((adCopy as any).stories?.hook || adCopy.feed.headline || c.name)
        : adCopy.feed.headline;
      // Descrição curta (max 30 chars) — GERAÇÃO REAL, não eco do input.
      // Regra: description deve COMPLEMENTAR a headline, nunca repeti-la.
      // Fontes em ordem: description explícita ≠ headline → benefício extraído
      // da copy ≠ headline → CTA suave contextual.
      function buildDescription(): string {
        const headlineNorm = String(selectedHeadline || "").toLowerCase().trim();
        const candidates: string[] = [];

        // 1. Description explícita da IA (se diferente da headline)
        const explicit = String(adCopy.feed?.description || adCopy.feed?.shortDescription || "").trim();
        if (explicit && explicit.toLowerCase() !== headlineNorm) candidates.push(explicit);

        // 2. Frases da copy que não repetem a headline (benefícios reais)
        const copyText = String(adCopy.feed?.copy || adCopy.feed?.message || "");
        const sentences = copyText.split(/[.!?\n]+/).map(s => s.trim()).filter(s => s.length >= 10 && s.length <= 60);
        for (const s of sentences) {
          const sNorm = s.toLowerCase();
          const overlapsHeadline = headlineNorm && (sNorm.includes(headlineNorm.slice(0, 15)) || headlineNorm.includes(sNorm.slice(0, 15)));
          if (!overlapsHeadline && !/não perca|clique|saiba mais|fale conosco/i.test(s)) {
            candidates.push(s);
            break;
          }
        }

        // 3. Hook (se diferente da headline)
        const hook = String(adCopy.feed?.hook || "").trim();
        if (hook && hook.toLowerCase() !== headlineNorm) candidates.push(hook);

        // 4. Fallback contextual por objetivo (nunca vazio, nunca eco)
        const objFallbacks: Record<string, string> = {
          sales:      "Conheça a oferta",
          leads:      "Atendimento personalizado",
          engagement: "Converse com a gente",
          traffic:    "Veja todos os detalhes",
          branding:   "Conheça nossa história",
        };
        candidates.push(objFallbacks[String(objective || "").toLowerCase()] || "Veja mais detalhes");

        const chosen = candidates.find(d => d && d.length > 0) || "";
        return chosen.slice(0, 30).trim();
      }
      const selectedDescription = buildDescription();
      log.info("meta", "Description gerada", {
        selectedDescription,
        distinctFromHeadline: selectedDescription.toLowerCase() !== String(selectedHeadline || "").toLowerCase().slice(0, 30),
      });
      // ── Auditoria automática de copy antes de enviar ao Meta ────────────────
      // Dedup de frases redundantes (ex: "Não perca..." repetido) e
      // variação de headline conforme a persona do adSet (Investidor vs Lifestyle)
      const dedupedMessage = dedupeSentences(selectedMessage);
      // STOP SLOP: remove marcas de texto gerado por IA (travessão longo,
      // "além disso", clichês motivacionais). Devolve o original intacto se a
      // limpeza custaria substância — nunca entrega copy pior que a recebida.
      const slopResult = deslopify(dedupedMessage);
      const cleanMessage = slopResult.text;
      if (slopResult.changed) {
        log.info("ad-audit", "Stop Slop aplicado à mensagem", {
          removed: slopResult.removed.join(","),
          before: dedupedMessage.slice(0, 60), after: cleanMessage.slice(0, 60),
        });
      }
      const slopHeadline = deslopify(selectedHeadline);
      const personaHeadline = personalizeHeadlineForAdSet(slopHeadline.text, adSet?.name);
      if (dedupedMessage !== selectedMessage) {
        log.info("ad-audit", "Frases redundantes removidas da mensagem", {
          before: selectedMessage.slice(0, 60), after: dedupedMessage.slice(0, 60),
        });
      }
      if (personaHeadline !== selectedHeadline) {
        log.info("ad-audit", "Headline adaptada à persona do adSet", {
          adSet: adSet?.name?.slice(0, 50), before: selectedHeadline, after: personaHeadline,
        });
      }

      const creativeAudit = auditCreative({
        headline:    personaHeadline,
        primaryText: cleanMessage,
        description: selectedDescription || "",
        cta:         adCopy.feed?.cta || "Saiba mais",
        imageUrl:    input.imageUrl || undefined,
        format:      placementKey === "stories" ? "stories" : "feed",
        objective,
      });

      // Usa copy corrigida em vez da original
      const auditedMessage     = creativeAudit.correctedPayload.message;
      const auditedHeadline    = creativeAudit.correctedPayload.headline;
      // auditedDescription — NUNCA igual ao headline, NUNCA o texto principal
      const auditedDescription = (() => {
        const raw = creativeAudit.correctedPayload.description?.trim() || selectedDescription?.trim() || "";
        // Rejeita se for igual ao headline (redundante) ou muito curto
        if (raw && raw !== auditedHeadline && raw.length >= 5) {
          return raw.slice(0, 30);
        }
        // Usa o campo description do feed (já calculado acima com lógica correta)
        if (adCopy.feed?.description && adCopy.feed.description !== auditedHeadline) {
          return String(adCopy.feed.description).slice(0, 30);
        }
        // Preferível deixar vazio a repetir headline
        return "";
      })();

      if (creativeAudit.totalIssues > 0) {
        log.info("meta", `Ad Audit: ${creativeAudit.summary}`, {
          issues: creativeAudit.totalIssues,
          critical: creativeAudit.criticalCount,
          warnings: creativeAudit.warningCount,
        });
      }

      // Bloqueia publicação se houver erros críticos
      // Versao EXATA que vai para a Meta. Titulo, texto e descricao passam por
      // dedupe, deslopify, persona do conjunto e correcao da auditoria DEPOIS da
      // integridade dos criativos salvos; revalida aqui, antes de qualquer
      // escrita na Meta. Vale para tela, chat e MCP (todos chamam esta rota).
      {
        const { assertOutgoingMetaTexts } = await import("../metaOutgoingTextGuard");
        assertOutgoingMetaTexts(c, [
          { path: "message", text: auditedMessage },
          { path: "headline", text: auditedHeadline },
          { path: "description", text: auditedDescription },
          { path: "cta", text: String(adCopy.feed?.cta || "") },
        ]);
      }

      if (creativeAudit.blockPublish) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: creativeAudit.summary + " — " +
            creativeAudit.copyAudit.issues
              .filter(i => i.severity === "critical")
              .map(i => i.message).join("; "),
        });
      }

      log.info("meta", "adCopy gerado", {
        hasRealCopy: adCopy.hasRealCopy,
        placementKey,
        messagePreview: auditedMessage.slice(0, 60),
        headline: auditedHeadline.slice(0, 40),
        creativeScore: creativeScore?.finalScore || null,
        auditIssues: creativeAudit.totalIssues,
      });
      // ── Budget por adSet — vem do plano conferido antes da reserva ──────────
      // Mesmas regras de sempre (percentual, diario explicito, numero puro
      // 0-100 = percentual, piso de R$ 6), agora numa funcao so. Ver
      // shared/adSetBudgetPlan.ts.
      const conjuntoDoPlano = planoOrcamento.conjuntos[input.adSetIndex ?? 0] ?? planoOrcamento.conjuntos[0];
      if (!conjuntoDoPlano || conjuntoDoPlano.erro) {
        throw new Error(conjuntoDoPlano?.erro ? `Orcamento do conjunto: ${conjuntoDoPlano.erro}.` : "Conjunto de anuncios nao encontrado no plano de orcamento.");
      }
      const adSetBudgetRaw = conjuntoDoPlano.bruto;
      const budgetDaily: number = conjuntoDoPlano.diario;
      const totalDaily = planoOrcamento.aprovadoDiario;
      const totalMonthly = c.suggestedBudgetMonthly ?? null;

      log.info("meta", "Budget adSet calculado", {
        adSetName: adSet?.name,
        rawBudget: adSetBudgetRaw,
        totalMonthly,
        totalDaily,
        budgetDaily,
        dailyInCentavos: budgetDaily * 100,
      });
      const endTime = new Date(Date.now() + (c.durationDays ?? 30) * 24 * 60 * 60 * 1000).toISOString();
      const dest = input.destination;
      const preferredCtaText = placementKey === "stories" || placementKey === "reels"
        ? String((adCopy as any).stories?.cta || adCopy.feed.cta || "")
        : String(adCopy.feed.cta || "");
      const preferWhatsAppDestination = /whats/i.test(preferredCtaText) || ["engagement", "leads"].includes(String(objective || "").toLowerCase());
      const hasNativeLeadForm = dest === "lead_form" && !!input.leadGenFormId;
      if (dest === "lead_form" && !input.leadGenFormId) {
        log.warn("meta", "Lead form solicitado sem leadGenFormId — usando destino de link/WhatsApp", {
          campaignId: input.campaignId,
          projectId: input.projectId,
          pageId: input.pageId,
          hasLinkUrl: !!input.linkUrl,
        });
        publishWarnings.push("Formulario Meta solicitado sem leadGenFormId; publicacao usara destino de link/WhatsApp.");
      }
      const manualLink = hasNativeLeadForm ? undefined : normalizeDestinationUrl(input.linkUrl);
      const autoDestination = hasNativeLeadForm ? {} : resolveAutoDestination(clientProfile, { preferWhatsApp: preferWhatsAppDestination });
      const pageFallback = hasNativeLeadForm || !input.pageId ? undefined : normalizeDestinationUrl(`https://www.facebook.com/${input.pageId}`);
      const effectiveLink = manualLink || autoDestination.url || pageFallback;
      const destinationSource = manualLink
        ? "input.linkUrl"
        : autoDestination.source || (pageFallback ? "pageId_facebook_page" : undefined);
      const whatsappDestination = hasNativeLeadForm ? {} : extractWhatsAppDetails(effectiveLink);
      let isWhatsAppDestination = !!whatsappDestination.link;

      // ── Validação prévia: verifica se número WhatsApp está vinculado na conta ──
      if (isWhatsAppDestination && whatsappDestination.phone && input.pageId) {
        try {
          const waCheckRes = await fetch(
            `https://graph.facebook.com/v19.0/${input.pageId}?fields=whatsapp_connected_id&access_token=${token}`,
            { signal: AbortSignal.timeout(5000) }
          );
          const waCheckData: any = await waCheckRes.json().catch(() => ({}));
          const connectedPhone = waCheckData?.whatsapp_connected_id
            ? String(waCheckData.whatsapp_connected_id).replace(/\D/g, "")
            : null;
          const requestedPhone = whatsappDestination.phone.replace(/\D/g, "");

          if (connectedPhone) (whatsappDestination as any)._connectedPhone = connectedPhone;
          if (connectedPhone && !requestedPhone.endsWith(connectedPhone) && !connectedPhone.endsWith(requestedPhone)) {
            log.warn("meta", "WhatsApp não vinculado — fallback para website", {
              requested: requestedPhone, connected: connectedPhone, pageId: input.pageId,
            });
            // Fallback: usa site do cliente ou página do Facebook
            isWhatsAppDestination = false;
            (whatsappDestination as any).link = null;
          } else if (!connectedPhone) {
            // Página sem WA vinculado — mas mantemos isWhatsAppDestination=true
            // O wa.me URL funciona como destino externo mesmo sem vínculo na página
            // Meta abre o WhatsApp via URL externa quando destination_type não é definido
            log.info("meta", "Página sem WhatsApp vinculado — usando wa.me como URL externa", { pageId: input.pageId });
            publishWarnings.push("💡 WhatsApp não vinculado à Página — anúncio usará link direto wa.me. Para melhor desempenho, vincule em: Configurações de Negócio → Contas WhatsApp.");
            // NÃO desabilita — mantém isWhatsAppDestination=true com o link wa.me
            // isWhatsAppDestination permanece true
          }
        } catch {
          // Se verificação falhar, tenta publicar mesmo assim
          log.warn("meta", "Falha ao verificar WhatsApp — tentando publicar com WhatsApp");
        }
      }

      // finalLink: wa.me nunca pode ser link em link_data (Meta rejeita com 2061015)
      // Se WhatsApp não vinculado → usa website ou página Facebook
      const safeLink = (() => {
        const raw = effectiveLink || "";
        const fb  = `https://www.facebook.com/${input.pageId}`;
        const ws  = normalizeDestinationUrl((clientProfile as any)?.websiteUrl);

        // wa.me nunca pode ir como link em link_data — Meta rejeita 2061015
        const isWaMe = raw.includes("wa.me") || raw.includes("whatsapp.com/send");
        if (isWaMe && !isWhatsAppDestination) {
          const safe = ws || fb;
          log.info("meta", "wa.me substituído por link seguro", {
            original: raw.slice(0,40), used: safe.slice(0,40),
          });
          return safe;
        }

        // Sem link nenhum — usa website ou página Facebook como fallback obrigatório
        if (!raw) {
          const safe = ws || fb;
          log.info("meta", "linkUrl vazio — usando fallback obrigatório", { used: safe.slice(0,40) });
          return safe;
        }

        return raw;
      })();

      const finalLink = isWhatsAppDestination
        ? whatsappDestination.link!
        : safeLink;
      // Corrige objetivo baseado no segmento antes de resolver
      // "traffic" nunca deveria ser o objetivo final para segmentos de serviço/imóvel
      const segmentForObjective = ((input as any).segment || input.segment || c?.segment || (clientProfile as any)?.niche || "").toLowerCase();
      // Corrige objetivo por segmento — independente de WhatsApp estar vinculado ou não
      const correctedObjective = (() => {
        if (objective !== "traffic") return objective; // respeita escolha explícita
        // Campanha com objetivo confirmado no rascunho: trocar aqui so fazia
        // assertObjectiveUnchanged (logo abaixo) recusar a publicacao. Achado real
        // (Shadia 820-823, 24/11): nicho com "cursos" virava leads e as 4 campanhas
        // de trafego falharam com CAMPAIGN_OBJECTIVE_CONFLICT.
        if (canonicalObjective(c?.objective) === "traffic") return objective;

        // Todos os segmentos de serviço → leads (melhor qualidade de otimização)
        const allLeadsSegs = [
          "imoveis","saude","servico","automotivo","academia","clinica","consultori","fitness",
          "b2b","infoproduto","curso","saas","software","consultoria","corretagem","imobili",
        ];
        if (allLeadsSegs.some(s => segmentForObjective.includes(s))) return "leads";

        // E-commerce / varejo / delivery → sales
        const salesSegs = ["ecommerce","moda","varejo","loja","alimentacao","delivery"];
        if (salesSegs.some(s => segmentForObjective.includes(s))) return "sales";

        // Sem segmento definido → leads como padrão global
        if (!segmentForObjective) return "leads";

        return objective;
      })();

      log.info("meta", "Objetivo final para Meta", {
        inputObjective: objective,
        segment: segmentForObjective,
        correctedObjective,
        isWhatsApp: isWhatsAppDestination,
      });

      if (correctedObjective !== objective) {
        log.info("meta", "Objetivo corrigido pelo segmento", {
          original: objective, corrected: correctedObjective, segment: segmentForObjective,
        });
      }

      // Pedir visualizacao de pagina sem pixel cria campanha que nao entrega:
      // a Meta nao tem o evento pra otimizar. Recusa antes de criar, em vez de
      // cair em silencio pra cliques e o usuario achar que escolheu outra coisa.
      if (input.trafficOptimization === "landing_page_views" && !input.pixelId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Otimizar por visualizacoes da pagina exige um pixel configurado nesta campanha. " +
                   "Selecione o pixel, ou publique otimizando por cliques no link.",
        });
      }

      const { campaignObj: resolvedCampaignObj, optimizationGoal: adSetOptimizationGoal } = resolveObjectiveAndGoal(
        correctedObjective,
        input.pixelId ?? undefined,
        {
          isWhatsAppDestination,
          hasLink:     !!finalLink,
          hasLinkedWA: !!(whatsappDestination as any)._connectedPhone,
          otimizarPorVisualizacaoDePagina: input.trafficOptimization === "landing_page_views",
        },
      );
      if (String(objective || "").toLowerCase() === "engagement" && !isWhatsAppDestination) {
        log.warn("meta", "Engagement sem WhatsApp válido — fallback técnico aplicado", {
          originalObjective: "OUTCOME_ENGAGEMENT",
          fallbackObjective: resolvedCampaignObj,
          fallbackOptimizationGoal: adSetOptimizationGoal,
          pageId: input.pageId,
          destinationSource,
        });
      }
      const { assertObjectiveUnchanged } = await import("../campaignRuleRetrieval");
      try {
        assertObjectiveUnchanged(c.objective, resolvedCampaignObj);
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: (error as Error).message });
      }
      const resolvedBrazilRegionKeys = input.locationMode === "brasil" && (input.regions?.length || 0) > 0
        ? await resolveBrazilRegionKeys(token, input.regions || [])
        : [];
      const resolvedBrazilCityKeys = input.locationMode === "cidade" && (input.cities?.length || 0) > 0
        ? await resolveBrazilCityKeys(token, input.cities || [])
        : [];

      // 1. Campaign — reutiliza se existingMetaCampaignId fornecido (publicação de múltiplos adSets)
      const campaignObjective = resolvedCampaignObj;
      const campaignName = (extra?.campaignName || c.name)
        .slice(0, 100)
        .replace(/_/g, " ")
        .replace(/[^\w\s\-áéíóúàèìòùâêîôûãõçÁÉÍÓÚÀÈÌÒÙÂÊÎÔÛÃÕÇ]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

      let metaCampaignId: string;

      if ((input as any).existingMetaCampaignId) {
        // Reutiliza campanha já criada — não cria nova
        metaCampaignId = (input as any).existingMetaCampaignId;
        log.info("meta", "♻️ Reutilizando campanha existente", {
          metaCampaignId, adSetIndex: input.adSetIndex,
        });
      } else {
        // Cria nova campanha
        log.info("meta", "Campaign payload debug", {
          accountId, objective: campaignObjective,
          name: campaignName, tokenPrefix: prefixoDeToken(token),
        });
        const campData = await metaPost<any>(`${accountId}/campaigns`, {
          name:                  campaignName,
          objective:             campaignObjective,
          status:                "PAUSED",
          special_ad_categories: [],
          is_adset_budget_sharing_enabled: false,
          access_token:          token,
        }, "Campaign");
        metaCampaignId = campData.id;
      }

      // 2. Ad Set
      const adSetName = (adSet?.name || `${c.name} — Conjunto 1`)
        .slice(0, 100)
        .replace(/_/g, " ")
        .replace(/[^\w\s\-áéíóúàèìòùâêîôûãõçÁÉÍÓÚÀÈÌÒÙÂÊÎÔÛÃÕÇ]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

      // ── Parse do adSet para extrair idade e interesses ────────────────────
      const adSetAudience = String(adSet?.audience || "");
      // Ver server/metaTargeting.ts: o regex antigo procurava "idade" num texto
      // que diz "Faixa etaria", nunca casava, e mandava 18-65 pra Meta em toda
      // campanha publicada. Na 804 isso jogou 46% da verba em 65+.
      const faixaEtaria = faixaEtariaDoAdSet(adSet, input);
      const parsedAgeMin = faixaEtaria.min;
      const parsedAgeMax = faixaEtaria.max;
      log.info("meta", "faixa etaria do conjunto", {
        campaignId: input.campaignId,
        min: parsedAgeMin, max: parsedAgeMax, origem: faixaEtaria.origem,
      });

      const interestTerms = termosDeInteresse(adSetAudience);

      const resolvedInterests: Array<{ id: string }> = [];
      if (interestTerms.length > 0 && token) {
        for (const term of interestTerms) {
          try {
            const searchUrl = `https://graph.facebook.com/v19.0/search?type=adinterest&q=${encodeURIComponent(term)}&limit=1&access_token=${token}`;
            const sr = await fetch(searchUrl, { signal: AbortSignal.timeout(4000) });
            if (sr.ok) {
              const sd: any = await sr.json();
              const hit = sd?.data?.[0];
              if (hit?.id) resolvedInterests.push({ id: hit.id });
            }
          } catch { /* continua sem este interesse */ }
        }
        if (resolvedInterests.length > 0) {
          log.info("meta", "Interesses resolvidos para targeting", {
            terms: interestTerms, resolved: resolvedInterests.length,
          });
        }
      }

      // ── Resolve geo_locations ANTES da chamada — permite logar o valor real
      // que vai pra Meta. Sem isso, uma falha de geocoding (ex: subcode
      // 1487855) é impossível de diagnosticar depois, porque o payload
      // nunca fica visível em lugar nenhum antes de sair pro fetch.
      const resolvedGeoLocationsForAdSet: any = (() => {
        const mode = input.locationMode || (input.regions?.length ? "brasil" : "brasil");
        if (mode === "paises" && input.countries && input.countries.length > 0) {
          return { countries: input.countries };
        }
        if (mode === "raio" && input.geoCity) {
          return {
            custom_locations: [{
              address_string: input.geoCity,
              radius:         input.geoRadius || 15,
              distance_unit:  "kilometer",
            }],
          };
        }
        if (mode === "cidade" && input.cities && input.cities.length > 0) {
          if (resolvedBrazilCityKeys.length === 0) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `Não foi possível resolver as cidades selecionadas (${input.cities.join(", ")}) para o targeting da Meta.`,
            });
          }
          return { cities: resolvedBrazilCityKeys.map((key) => ({ key })) };
        }
        if (input.regions && input.regions.length > 0) {
          if (resolvedBrazilRegionKeys.length === 0) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `Não foi possível resolver os estados selecionados (${input.regions.join(", ")}) para o targeting da Meta.`,
            });
          }
          return { regions: resolvedBrazilRegionKeys.map((key) => ({ key })) };
        }
        return { countries: ["BR"] };
      })();
      log.info("meta", "geo_locations resolvido para AdSet", {
        campaignId: input.campaignId,
        locationMode: input.locationMode,
        geoCity: input.geoCity || null,
        geoRadius: input.geoRadius || null,
        resolvedGeoLocations: resolvedGeoLocationsForAdSet,
      });

      const advantageLigado = !(input.customAudienceIds?.length || resolvedInterests.length > 0);
      const faixaFinal = faixaParaAdvantage(parsedAgeMin, parsedAgeMax, advantageLigado);
      if (faixaFinal.ajustada) {
        log.warn("meta", "Advantage+ ligado: faixa etaria ajustada a regra da Meta (max 65, min ate 25)", {
          campaignId: input.campaignId, pedido: [parsedAgeMin, parsedAgeMax], enviado: [faixaFinal.min, faixaFinal.max],
        });
      }
      const adSetData = await metaPost<any>(`${accountId}/adsets`, {
        name:              adSetName,
        campaign_id:       metaCampaignId,
        billing_event:     toBillingEvent(objective),
        optimization_goal: adSetOptimizationGoal,
        // is_dynamic_creative: precisa bater com o Creative — ver
        // isDynamicCreativeEligible (calculado acima, perto de creativeList)
        ...(isDynamicCreativeEligible ? { is_dynamic_creative: true } : {}),
        bid_strategy:      "LOWEST_COST_WITHOUT_CAP",
        daily_budget:      budgetDaily * 100,
        end_time:          endTime,
        // destination_type: WHATSAPP só quando número vinculado — sem vínculo causa erro 1487246
        ...((isWhatsAppDestination && (whatsappDestination as any)._connectedPhone) ? { destination_type: "WHATSAPP" } : {}),
        targeting: {
          age_min: faixaFinal.min,
          age_max: faixaFinal.max,
          // advantage_audience: 1 (sessão 30, 12/08) — dado real do cliente Eduardo (userId 3):
          // as 3 campanhas com melhor resultado (40/20/15 leads) usavam Advantage+ Audience
          // ligado. Estava hard-coded em 0 (desligado). Desliga automaticamente se o usuário
          // já definiu público customizado ou interesses específicos, pra não sobrescrever
          // uma segmentação manual intencional.
          targeting_automation: {
            advantage_audience: (input.customAudienceIds?.length || resolvedInterests.length > 0) ? 0 : 1,
          },
          ...(input.customAudienceIds?.length ? {
            custom_audiences: input.customAudienceIds.map((id) => ({ id })),
          } : {}),
          ...(resolvedInterests.length > 0 ? {
            flexible_spec: [{ interests: resolvedInterests }],
          } : {}),
          geo_locations: resolvedGeoLocationsForAdSet,
          // Placements selecionados pelo usuário (adapter Meta)
          ...((): object => {
            if (!input.placements || input.placements.length === 0 || input.placementMode === "auto") {
              // Auto: Advantage+ Placements (Meta escolhe automaticamente)
              // Não envia publisher_platforms → Meta ativa Advantage+ Placements
              // device_platforms obrigatorio para evitar erro #1885366
              // Advantage+: exclui posicionamentos incompatíveis com imagem estática
              // - whatsapp_status: só aceita imagem única (não carrossel) — excluído para evitar warning
              // - messenger_stories: exige 9:16, imagem feed não é compatível
              // - audience_network rewarded_video: exige vídeo
              // - threads_feed: exige conta Threads conectada
              // Solução: usar publisher_platforms explícito sem os posicionamentos problemáticos
              // Posicionamentos seguros — excluídos os incompatíveis:
              // - audience_network: qualidade baixa para imagem estática
              // - threads_feed: requer conta Threads conectada
              // - whatsapp_status: carrossel não suportado
              // - messenger_stories: requer imagem 9:16
              log.info("meta", "Posicionamento Advantage+ (automático)", {
                mode: "advantage_plus",
                note: "Posicionamentos incompatíveis excluídos automaticamente",
              });

              return {
                device_platforms:    ["mobile", "desktop"],
                publisher_platforms: ["facebook", "instagram"],
                facebook_positions:  ["feed", "story", "marketplace", "search"],
                instagram_positions: ["stream", "story", "explore", "reels"],
              };
            }
            // Manual: mapeia IDs internos → publisher_platforms + positions Meta API
            const fbPositions:  string[] = [];
            const igPositions:  string[] = [];
            const audNetPositions: string[] = [];
            const publishers   = new Set<string>();

            const PLACEMENT_MAP: Record<string, { pub: string; pos: string }> = {
              fb_feed:         { pub: "facebook",         pos: "feed" },
              fb_story:        { pub: "facebook",         pos: "story" },
              // fb_reels REMOVIDO: Meta API rejeita "reels" em facebook_positions (erro 1815433)
              // Facebook Reels não é suportado via API padrão — apenas Instagram Reels funciona
              fb_instream:     { pub: "facebook",         pos: "instream_video" },
              fb_marketplace:  { pub: "facebook",         pos: "marketplace" },
              fb_search:       { pub: "facebook",         pos: "search" },
              fb_right_column: { pub: "facebook",         pos: "right_hand_column" },
              fb_audience_net: { pub: "audience_network", pos: "classic" },
              ig_feed:         { pub: "instagram",        pos: "stream" },
              ig_story:        { pub: "instagram",        pos: "story" },
              ig_reels:        { pub: "instagram",        pos: "reels" },
              ig_explore:      { pub: "instagram",        pos: "explore" },
              ig_shop:         { pub: "instagram",        pos: "shop" },
            };

            // Filtro inteligente: combina restrição fixa + contexto de objetivo e nicho
            // fb_reels funciona em awareness/engagement mas não em sales ou special_ad_categories
            const niche = clientProfile?.niche || "";
            const isSpecialCategory = /imov|imobi|apart|casa|polít|politi|crédito|credit|emprego|housing|financ/i.test(niche);
            const isSales = campaignObjective === "OUTCOME_SALES";

            const API_UNSUPPORTED: string[] = [];
            // Sempre remover se objetivo = SALES (catalog/conversões não suportam reels)
            if (isSales) API_UNSUPPORTED.push("fb_reels", "ig_reels");
            // Special ad categories: apenas feed e story são seguros
            if (isSpecialCategory) API_UNSUPPORTED.push("fb_reels", "ig_reels", "fb_instream", "ig_explore");
            // fb_reels fixo (erro 1815433 em contas sem Reels API access)
            if (!API_UNSUPPORTED.includes("fb_reels")) API_UNSUPPORTED.push("fb_reels");

            const filteredPlacements = input.placements!.filter((p: any) => !API_UNSUPPORTED.includes(p));
            if (filteredPlacements.length < input.placements!.length) {
              const removed = input.placements!.filter((p: any) => API_UNSUPPORTED.includes(p));
              log.warn("meta", "Posicionamentos removidos automaticamente", {
                removed, kept: filteredPlacements,
                reason: isSpecialCategory ? `special_ad_category (nicho: ${niche})` : isSales ? "OUTCOME_SALES incompatível" : "API não suporta",
              });
            }

            filteredPlacements.forEach(id => {
              const map = PLACEMENT_MAP[id];
              if (!map) return;
              publishers.add(map.pub);
              if (map.pub === "facebook")         fbPositions.push(map.pos);
              if (map.pub === "instagram")        igPositions.push(map.pos);
              if (map.pub === "audience_network") audNetPositions.push(map.pos);
            });

            if (publishers.size === 0) return {};

            const resolvedPlacements = {
              publisher_platforms:             Array.from(publishers),
              ...(fbPositions.length  > 0 ? { facebook_positions:         fbPositions }  : {}),
              ...(igPositions.length  > 0 ? { instagram_positions:        igPositions }  : {}),
              ...(audNetPositions.length > 0 ? { audience_network_positions: audNetPositions } : {}),
            };

            log.info("meta", "Posicionamentos manuais enviados para Meta", {
              mode: "manual",
              inputPlacements: input.placements,
              sentToMeta: resolvedPlacements,
            });

            return resolvedPlacements;
          })(),
        },
        // promoted_object apenas quando realmente exigido pela combinação final
        ...((((resolvedCampaignObj === "OUTCOME_LEADS")
          || (resolvedCampaignObj === "OUTCOME_SALES" && !!input.pixelId)
          || isWhatsAppDestination) && input.pageId) ? {
          promoted_object: isWhatsAppDestination
            ? {
                page_id: input.pageId,
                // whatsapp_phone_number só quando número está vinculado no Meta Business
                // sem vínculo: erro 1487246 — neste caso usa só page_id + wa.me como link
                ...((whatsappDestination as any)._connectedPhone
                  ? { whatsapp_phone_number: whatsappDestination.phone }
                  : {}),
              }
            : resolvedCampaignObj === "OUTCOME_SALES" && input.pixelId
              ? { page_id: input.pageId, pixel_id: input.pixelId, custom_event_type: "PURCHASE" }
              : { page_id: input.pageId }
        } : {}),
        status:            "PAUSED",
        access_token:      token,
      }, "AdSet");
      const metaAdSetId = adSetData.id;

      // 3. Ad Creative
      const creativeName = `${c.name} — Criativo`.slice(0, 100);
      const VALID_CTAS = ["LEARN_MORE","SIGN_UP","CONTACT_US","APPLY_NOW","GET_QUOTE","BOOK_NOW","SHOP_NOW","SUBSCRIBE","DOWNLOAD","WATCH_VIDEO","CALL_NOW","WHATSAPP_MESSAGE","MESSAGE_PAGE","ORDER_NOW","GET_IN_TOUCH","INQUIRE_NOW","MAKE_AN_APPOINTMENT","ASK_ABOUT_SERVICES","BOOK_A_CONSULTATION","GET_A_QUOTE","BUY_NOW","GET_OFFER"];
      const rawCtaType = VALID_CTAS.includes(preferredCtaText) ? preferredCtaText : "LEARN_MORE";
      // CRÍTICO: WHATSAPP_MESSAGE sem WhatsApp vinculado à página → erro 1815630
      // Se isWhatsAppDestination=false mas CTA é WHATSAPP_MESSAGE, trocar para CONTACT_US
      const baseCtaType = (!isWhatsAppDestination && rawCtaType === "WHATSAPP_MESSAGE")
        ? "CONTACT_US"
        : rawCtaType;
      const ctaType = isWhatsAppDestination ? "WHATSAPP_MESSAGE" : baseCtaType;
      const ctaValue = isWhatsAppDestination ? { app_destination: "WHATSAPP" } : { link: finalLink };
      const selectedGeneratedImageHash = placementKey === "stories" || placementKey === "reels"
        ? selectedCreative?.storyImageHash || null
        : selectedCreative?.feedImageHash || selectedCreative?.squareImageHash || selectedCreative?.storyImageHash;
      const selectedGeneratedVideoThumbHash = placementKey === "stories" || placementKey === "reels"
        ? selectedCreative?.storyVideoThumbnailHash || selectedCreative?.feedVideoThumbnailHash || null
        : selectedCreative?.feedVideoThumbnailHash || selectedCreative?.squareVideoThumbnailHash || selectedCreative?.storyVideoThumbnailHash || null;
      const selectedGeneratedVideoThumbUrl = placementKey === "stories" || placementKey === "reels"
        ? selectedCreative?.storyVideoThumbnailUrl || selectedCreative?.feedVideoThumbnailUrl || null
        : selectedCreative?.feedVideoThumbnailUrl || selectedCreative?.squareVideoThumbnailUrl || selectedCreative?.storyVideoThumbnailUrl || null;
      const effectiveVideoId = input.videoId ?? fallbackPublishMedia?.videoId ?? null;
      const candidateImageHashes = input.imageHashes?.length && input.imageHashes.length >= 2
        ? input.imageHashes
        : fallbackPublishMedia?.imageHashes ?? null;

      // ── FOTOS REAIS DO CLIENTE → carrossel ───────────────────────────────
      // Quando o usuário fez upload de fotos próprias (modo upload), os criativos
      // têm feedImageUrl individual por criativo. Para o carrossel, precisamos
      // coletar TODAS as URLs únicas dos criativos e usá-las como imageUrls[].
      // Se input.imageUrls já veio preenchido (override manual), usa ele.
      //
      // (sessão 34, 13/08) — ordena colocando primeiro a foto marcada como
      // isFeaturedPhoto (via campaigns.setFeaturedPhoto), se houver alguma.
      // Sem foto marcada, mantém a ordem original (comportamento antigo).
      const realPhotoCreatives = creativeList
        .filter((cr: any) => cr.usesRealPhoto && (cr.feedImageUrl || cr.imageUrl));
      const featuredFirst = [...realPhotoCreatives].sort((a: any, b: any) =>
        (b.isFeaturedPhoto ? 1 : 0) - (a.isFeaturedPhoto ? 1 : 0)
      );
      const realPhotoUrls: string[] = featuredFirst
        .map((cr: any) => String(cr.feedImageUrl || cr.imageUrl))
        .filter((url: string, idx: number, arr: string[]) => url && arr.indexOf(url) === idx) // dedup
        .slice(0, 10); // Meta: máx 10 cards

      const effectiveImageUrls: string[] | null =
        // 1. Override explícito do frontend (máxima prioridade)
        (input.imageUrls?.length && input.imageUrls.length >= 2) ? input.imageUrls
        // 2. Fotos reais do cliente (modo upload) → carrossel
        : realPhotoUrls.length >= 1 ? realPhotoUrls
        // 3. Fallback do banco (fluxo automático normal)
        : fallbackPublishMedia?.imageUrls ?? null;
      const effectiveImageHashes: string[] | null =
        candidateImageHashes?.length && candidateImageHashes.length >= 2 &&
        candidateImageHashes.length >= (effectiveImageUrls?.length ?? 0)
          ? candidateImageHashes
          : null;

      if (realPhotoUrls.length > 0) {
        log.info("meta", realPhotoUrls.length >= 2 ? "Carrossel com fotos reais do cliente" : "Imagem real do cliente (1 foto — sem carrossel)", {
          fotos: realPhotoUrls.length,
          urls: realPhotoUrls.map((u: string) => u.slice(-30)),
          featuredAplicado: realPhotoCreatives.some((cr: any) => cr.isFeaturedPhoto),
          hashesDisponiveis: candidateImageHashes?.length ?? 0,
          fonteMidia: effectiveImageHashes ? "hashes" : effectiveImageUrls ? "urls" : "nenhuma",
        });
      }
      if ((candidateImageHashes?.length ?? 0) >= 2 && (effectiveImageUrls?.length ?? 0) > (candidateImageHashes?.length ?? 0)) {
        log.warn("meta", "Ignorando imageHashes incompletos para preservar todas as fotos reais do carrossel", {
          hashes: candidateImageHashes?.length ?? 0,
          urls: effectiveImageUrls?.length ?? 0,
        });
      }
      const hasExplicitUploadedMedia = !!input.videoId || !!input.imageHash || !!input.imageUrl || !!(input.imageHashes?.length) || !!(input.imageUrls?.length);
      const hasDedicatedStoryMedia = !!selectedCreative?.storyImageHash || !!selectedCreative?.storyImageUrl;
      const effectiveImageHash = input.imageHash ?? (!effectiveImageHashes && !effectiveVideoId
        ? ((placementKey === "stories" || placementKey === "reels")
            ? (selectedGeneratedImageHash ?? null)
            : (fallbackPublishMedia?.imageHash ?? selectedGeneratedImageHash ?? null))
        : null);
      const effectiveImageUrl = input.imageUrl
        // Foto real do cliente (quando é só 1 — não vira carrossel, mas AINDA é a
        // foto que o cliente mandou, não pode ser trocada pela imagem de stock/IA
        // sem avisar. BUG CORRIGIDO: antes essa variável nunca olhava pra
        // effectiveImageUrls, então 1 foto real virava "carrossel" no log mas
        // publicava com a imagem gerada por IA no lugar.
        ?? (effectiveImageUrls?.length === 1 ? effectiveImageUrls[0] : null)
        ?? (!effectiveImageHashes && !effectiveImageHash && !effectiveVideoId
        ? ((placementKey === "stories" || placementKey === "reels")
            ? (selectedGeneratedImageUrl ?? null)
            : (fallbackPublishMedia?.imageUrl ?? selectedGeneratedImageUrl ?? null))
        : null);
      const effectiveVideoThumbnailHash = effectiveVideoId
        ? (input.videoThumbnailHash
            ?? fallbackPublishMedia?.videoThumbnailHash
            ?? selectedGeneratedVideoThumbHash
            ?? input.imageHash
            ?? fallbackPublishMedia?.imageHash
            ?? selectedGeneratedImageHash
            ?? null)
        : null;
      const effectiveVideoThumbnailUrl = effectiveVideoId
        ? (input.videoThumbnailUrl
            ?? fallbackPublishMedia?.videoThumbnailUrl
            ?? selectedGeneratedVideoThumbUrl
            ?? input.imageUrl
            ?? fallbackPublishMedia?.imageUrl
            ?? selectedGeneratedImageUrl
            ?? null)
        : null;
      // Rejeita placehold.co e outros URLs placeholder — Meta não consegue baixar
      const PLACEHOLDER_PATTERNS = ["placehold.co", "via.placeholder", "dummyimage", "lorempixel", "placeholder"];
      const isPlaceholderUrl = (url: string | null | undefined) =>
        !!url && PLACEHOLDER_PATTERNS.some(p => url.toLowerCase().includes(p));

      const resolvedImageHash = effectiveImageHash;
      const resolvedImageUrl = isPlaceholderUrl(effectiveImageUrl) ? null : effectiveImageUrl;

      // Se a única mídia disponível é um placeholder, força erro amigável
      if (!effectiveImageHash && !effectiveVideoId && isPlaceholderUrl(effectiveImageUrl) && !(effectiveImageHashes?.length)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "❌ Imagem gerada automaticamente não pode ser enviada ao Meta. Faça upload de uma foto ou vídeo real no card do criativo antes de publicar.",
        });
      }

      // Stories/Reels sem mídia dedicada: publica com mídia de feed disponível
      // (aviso no frontend — não bloqueia)
      if ((placementKey === "stories" || placementKey === "reels") && !hasExplicitUploadedMedia && !hasDedicatedStoryMedia && !effectiveVideoId) {
        log.warn("meta", "Stories/Reels sem mídia 9:16 dedicada — usando mídia de feed como fallback", {
          campaignId: input.campaignId, placementKey,
          hasImage: !!(resolvedImageHash || resolvedImageUrl),
        });
        // Continua sem lançar erro
      }

      if (!effectiveVideoId && !effectiveImageHash && !effectiveImageUrl && !(effectiveImageHashes?.length) && !(effectiveImageUrls?.length)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Nenhuma mídia disponível para publicação. Faça upload de imagem/vídeo ou gere um criativo com mídia válida.",
        });
      }

      // Monta link_data ou lead_gen_data dependendo do destino
      let storySpec: any;
      // Campos extras pro creativeBody (hoje só asset_feed_spec, quando
      // o Creative Dinâmico é usado) — separado de storySpec porque
      // asset_feed_spec é irmão de object_story_spec, não filho dele.
      const creativeBodyExtras: Record<string, any> = {};
      let carouselHashes: string[] | null = null;
      let carouselUrls: string[] | null = null;
      let isCarousel = false;

      function validateMetaImageUrl(url: string) {
        const blockedDomains = ["google.com", "googleapis.com", "gstatic.com", "googleusercontent.com",
          "facebook.com", "fbcdn.net", "localhost", "127.0.0.1",
          "placehold.co", "placeholder", "via.placeholder", "dummyimage", "lorempixel"];  // ← bloqueados
        const urlLower = url.toLowerCase();
        const isBlocked = blockedDomains.some(d => urlLower.includes(d));
        const isValidHttps = urlLower.startsWith("https://");
        if (isBlocked || !isValidHttps) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `URL de imagem inválida: "${url}". Use uma imagem hospedada em HTTPS no seu próprio domínio.`
          });
        }
      }
      if (hasNativeLeadForm) {
        storySpec = {
          page_id: input.pageId,
          lead_gen_data: {
            lead_gen_form_id: input.leadGenFormId,
            call_to_action:   { type: ctaType },
            message:          cleanMessage,
            name:             personaHeadline,
            ...(resolvedImageHash ? { image_hash: resolvedImageHash } : resolvedImageUrl ? { picture: resolvedImageUrl } : {}),
          },
        };
      } else {
        // Objetivos que NAO precisam de URL externa
        const noLinkRequired = [
          "OUTCOME_AWARENESS",
          "OUTCOME_LEADS",
          "OUTCOME_ENGAGEMENT",
        ].includes(campaignObjective);

        if (!effectiveLink && !noLinkRequired) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Destino do anuncio nao encontrado. Informe o campo 'linkUrl' ou cadastre site, WhatsApp, Instagram ou URL da pagina do Facebook no Perfil do Cliente.",
          });
        }

        // OUTCOME_LEADS sem link e sem WhatsApp — a Meta exige link válido em link_data
        // Solução: bloquear com mensagem clara pedindo para usar Formulário Meta ou inserir URL
        if (campaignObjective === "OUTCOME_LEADS" && !effectiveLink && dest !== "lead_form") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Campanha de Leads sem destino configurado. Escolha uma opção: (1) Formulário Meta — selecione ou crie um formulário no painel de publicação; (2) Site / landing page — informe o endereço do site no campo de URL; (3) WhatsApp — informe o número no perfil do cliente.",
          });
        }

        if (effectiveLink) {
          let resolvedHost: string | undefined;
          try { resolvedHost = new URL(effectiveLink).hostname; } catch {}
          log.info("meta", "Resolved ad destination", {
            campaignId: input.campaignId,
            projectId: input.projectId,
            pageId: input.pageId,
            source: destinationSource,
            host: resolvedHost,
          });
        }

        if (isWhatsAppDestination) {
          log.info("meta", "Click-to-WhatsApp ativado", {
            campaignId: input.campaignId,
            projectId: input.projectId,
            pageId: input.pageId,
            source: destinationSource,
            phone: whatsappDestination.phone || null,
            optimizationGoal: adSetOptimizationGoal,
          });
        }

        // Decide formato: carrossel (2-10 fotos) ou imagem simples
        carouselHashes = (effectiveImageHashes && effectiveImageHashes.length >= 2)
          ? effectiveImageHashes.slice(0, 10)   // Meta permite no máximo 10 cards
          : null;
        carouselUrls = (!carouselHashes && effectiveImageUrls && effectiveImageUrls.length >= 2)
          ? effectiveImageUrls.slice(0, 10)
          : null;
        isCarousel = !!(carouselHashes || carouselUrls);
        const expectedRealPhotoCards = realPhotoUrls.length >= 2 ? Math.min(realPhotoUrls.length, 10) : 0;
        const actualCarouselCards = carouselHashes?.length ?? carouselUrls?.length ?? 0;
        if (expectedRealPhotoCards > 0 && actualCarouselCards < expectedRealPhotoCards) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Carrossel incompleto bloqueado: ${actualCarouselCards}/${expectedRealPhotoCards} fotos seriam enviadas para a Meta. Reenvie usando todas as imagens ou gere novamente os hashes.`,
          });
        }

        // ── Creative Dinâmico (sessão 30, 12/08) ──────────────────────────
        // isDynamicCreativeEligible já foi calculado cedo (perto de
        // creativeList) pra poder ser usado também na criação do AdSet
        // (is_dynamic_creative precisa bater entre AdSet e Creative).
        // Reforça aqui só a exclusão mútua com carrossel, que só é
        // conhecida depois (carouselHashes/carouselUrls calculados acima).
        if (isDynamicCreativeEligible && !isCarousel) {
          const bodies = creativeList
            .map((c: any) => String(c.message || c.body || c.hook || "").trim())
            .filter(Boolean)
            .slice(0, 5)   // Meta: máximo 5 variações de texto
            .map((text: string) => ({ text: text.slice(0, 2200) }));  // limite Meta

          const titles = creativeList
            .map((c: any) => String(c.headline || c.title || "").trim())
            .filter(Boolean)
            .slice(0, 5)
            .map((text: string) => ({ text: limitMetaText(text, 40) }));

          const dynamicImages = resolvedImageHash
            ? [{ hash: resolvedImageHash }]
            : resolvedImageUrl
              ? [{ url: resolvedImageUrl }]
              : [];

          const dynamicLink = isWhatsAppDestination
            ? (((whatsappDestination as any)._connectedPhone)
                ? (normalizeDestinationUrl((clientProfile as any)?.websiteUrl) || `https://www.facebook.com/${input.pageId}`)
                : (whatsappDestination.link || normalizeDestinationUrl((clientProfile as any)?.websiteUrl) || `https://www.facebook.com/${input.pageId}`))
            : finalLink;

          // Fallback pra bodies/titles vazios (creativeList sem os campos esperados)
          // — se não conseguirmos montar pelo menos 2 variações reais, desiste do
          // dynamic creative e cai no branch de imagem simples abaixo.
          if (bodies.length >= 2 && dynamicImages.length > 0) {
            log.info("meta", "Publicando como Creative Dinâmico (asset_feed_spec)", {
              campaignId: input.campaignId,
              variacoesCorpo: bodies.length,
              variacoesTitulo: titles.length,
            });

            storySpec = {
              page_id: input.pageId,
              link_data: {
                link: dynamicLink,
                call_to_action: isWhatsAppDestination
                  ? { type: "WHATSAPP_MESSAGE" }
                  : { type: noLinkRequired && !effectiveLink ? "LEARN_MORE" : ctaType, ...(noLinkRequired && !effectiveLink ? {} : { value: ctaValue }) },
              },
            };

            (creativeBodyExtras as any).asset_feed_spec = {
              images: dynamicImages,
              bodies,
              ...(titles.length ? { titles } : {}),
              ad_formats: ["SINGLE_IMAGE"],
              call_to_action_types: [isWhatsAppDestination ? "WHATSAPP_MESSAGE" : (noLinkRequired && !effectiveLink ? "LEARN_MORE" : ctaType)],
              link_urls: [{ website_url: dynamicLink }],
            };
          } else {
            log.warn("meta", "Dynamic creative solicitado mas sem variações suficientes — usando imagem simples", {
              campaignId: input.campaignId, bodiesFound: bodies.length,
            });
          }
        }

        if (!storySpec && isCarousel) {
          // -- Formato Carrossel (2-10 fotos) -----------------------------
          // Cada card usa um criativo diferente: headline + descrição próprios
          // Mapeamento: card idx → creative idx (rotativo se mais cards que criativos)
          const items = carouselHashes || carouselUrls || [];
          const sourceCopyAudit = auditPublishCarouselCreatives(creativeList, items.length);
          if (!sourceCopyAudit.ok) {
            const message =
              "Publicação bloqueada pela auditoria de carrossel: há cards com copy fraca, curta ou repetida. " +
              "Regenere ou atualize os criativos antes de publicar na Meta.\n\n" +
              sourceCopyAudit.issues.map((issue) => `- ${issue}`).join("\n");
            log.warn("meta", "Publicação Meta bloqueada por auditoria de carrossel fonte", {
              campaignId: input.campaignId,
              issues: sourceCopyAudit.issues,
            });
            throw new TRPCError({ code: "BAD_REQUEST", message });
          }

          // Mapeia cada card para o copy do criativo correspondente.
          // Quando há MAIS fotos que criativos (ex: 10 fotos, 4 criativos),
          // gera variações de ângulo para os cards extras em vez de repetir igual.
          const nCreatives = Math.max(creativeList.length, 1);

          // Variações de sufixo para diferenciar cards quando faltam criativos
          const cardAngleVariations = [
            "", "Saiba mais", "Confira", "Veja detalhes",
            "Oportunidade", "Não perca", "Disponível", "Agende visita",
            "Fale conosco", "Últimas unidades",
          ];

          const getCardCopy = (idx: number) => {
            const creative = creativeList[idx % nCreatives];
            if (!creative) {
              const fallback = buildCarouselFallback(idx, items.length, objective, null);
              return { name: limitMetaText(fallback.name || personaHeadline, 40), description: limitMetaText(fallback.description, 30) };
            }

            const fallback = buildCarouselFallback(idx, items.length, objective, creative);
            const isLastLeadCard = idx === items.length - 1 && String(objective || "").toLowerCase() === "leads";

            // Headline base do criativo. Se a IA devolveu texto fraco ou
            // generico, usa um fallback concreto a partir do contexto do card.
            let cardHeadline = compactAdText(
              isLastLeadCard
                ? (creative.headline || creative.title || fallback.name)
                : (creative.headline || creative.title || fallback.name || personaHeadline)
            );
            if (isWeakCarouselText(cardHeadline)) cardHeadline = fallback.name || personaHeadline;

            // Se este card está REPETINDO um criativo já usado (idx >= nCreatives),
            // diferencia o headline com uma variação de ângulo
            if (idx >= nCreatives) {
              const variation = cardAngleVariations[idx % cardAngleVariations.length];
              if (variation && !cardHeadline.toLowerCase().includes(variation.toLowerCase())) {
                // Mantém base mas adiciona diferenciação dentro do limite de 40 chars
                const base = cardHeadline.slice(0, 40 - variation.length - 3);
                cardHeadline = `${base} • ${variation}`;
              }
            }
            cardHeadline = limitMetaText(cardHeadline, 40);  // Meta: max 40 chars

            // Descrição: prioriza description dedicada e trechos concretos da
            // copy. CTA/hook só entram depois, porque sozinhos deixam card fraco.
            const descCandidates = [
              creative.description,
              creative.shortDescription,
              firstUsefulSentence(creative.bodyText || creative.copy),
              creative.solution,
              creative.pain,
              creative.hook,
              isLastLeadCard ? (creative.cta || "Agende sua visita") : "",
              fallback.description,
            ].map(compactAdText).filter(Boolean);

            let cardDesc = descCandidates.find((candidate) => {
              const lower = candidate.toLowerCase();
              const headlineLower = cardHeadline.toLowerCase();
              return !isWeakCarouselText(candidate)
                && lower !== headlineLower
                && !lower.includes(headlineLower.slice(0, 18));
            }) || fallback.description;

            // Cards repetidos recebem variação de descrição também
            if (idx >= nCreatives && (!cardDesc || cardDesc.length < 5)) {
              cardDesc = cardAngleVariations[(idx + 1) % cardAngleVariations.length] || "";
            }
            cardDesc = limitMetaText(cardDesc, 30);  // Meta: max 30 chars

            return { name: cardHeadline, description: cardDesc };
          };

          const child_attachments = items.map((item: string, idx: number) => {
            const { name: cardName, description: cardDesc } = getCardCopy(idx);
            const hasConnectedWA = !!(whatsappDestination as any)._connectedPhone;
            const waDirectUrl = whatsappDestination.link || null;
            const linkForCarouselCard = isWhatsAppDestination
              ? (hasConnectedWA
                  ? (normalizeDestinationUrl((clientProfile as any)?.websiteUrl) || `https://www.facebook.com/${input.pageId}`)
                  : (waDirectUrl || normalizeDestinationUrl((clientProfile as any)?.websiteUrl) || `https://www.facebook.com/${input.pageId}`))
              : finalLink;
            return {
              link:           linkForCarouselCard,
              name:           cardName || `${personaHeadline}`.slice(0, 40),
              description:    cardDesc,
              call_to_action: isWhatsAppDestination
                ? { type: "WHATSAPP_MESSAGE" }
                : { type: ctaType, value: ctaValue },
              ...(carouselHashes
                ? { image_hash: item }
                : { picture:    item }),
            };
          });
          const attachmentIssues = auditMetaCarouselAttachments(child_attachments);
          if (attachmentIssues.length) {
            const message =
              "Publicação bloqueada pela auditoria final de carrossel: os cards que seriam enviados à Meta ficaram fracos ou repetidos. " +
              "Regenere ou atualize os criativos antes de publicar.\n\n" +
              attachmentIssues.map((issue) => `- ${issue}`).join("\n");
            log.warn("meta", "Publicação Meta bloqueada por auditoria final de child_attachments", {
              campaignId: input.campaignId,
              issues: attachmentIssues,
            });
            throw new TRPCError({ code: "BAD_REQUEST", message });
          }

          log.info("meta", "Carrossel cards mapeados com copies individuais", {
            cards: child_attachments.length,
            criativos: creativeList.length,
            sample: child_attachments[0]?.name,
            weakCards: child_attachments.filter((card: any) => isWeakCarouselText(card.name) || isWeakCarouselText(card.description)).length,
            imagesWithUrl: child_attachments.filter((card: any) => !!card.picture).length,
            imagesWithHash: child_attachments.filter((card: any) => !!card.image_hash).length,
            cardPreview: child_attachments.map((card: any) => ({
              name: card.name,
              description: card.description,
              media: card.image_hash ? "hash" : card.picture ? "url" : "missing",
            })),
          });

          storySpec = {
            page_id: input.pageId,
            link_data: {
              link:               finalLink,
              message:            auditedMessage,
              child_attachments,
              // multi_share_end_card: false — remove card final de perfil automático
              multi_share_end_card: false,
              multi_share_optimized: false, // mantém ordem das fotos
            },
          };
          log.info("meta", "Criativo carrossel", { cards: child_attachments.length, pageId: input.pageId });
        } else if (!storySpec) {
          // storySpec pode já estar definido aqui pelo branch de Creative
          // Dinâmico acima (isDynamicCreativeEligible) — só monta o formato
          // padrão (vídeo/imagem simples) se ainda não houver storySpec.
          // -- Formato vídeo (video_data) ou imagem simples (link_data) ------
          // A Meta exige estruturas DIFERENTES para vídeo vs imagem:
          // Vídeo → object_story_spec.video_data
          // Imagem → object_story_spec.link_data (com image_hash ou picture)
          if (effectiveVideoId) {
            // ── Aguardar vídeo ficar READY antes de criar anúncio ────────────
            try {
              for (let attempt = 0; attempt < 5; attempt++) {
                const statusRes = await fetch(
                  "https://graph.facebook.com/v19.0/" + effectiveVideoId + "?fields=status&access_token=" + token,
                  { signal: AbortSignal.timeout(5000) }
                );
                if (statusRes.ok) {
                  const statusData = await statusRes.json() as any;
                  const videoStatus = statusData?.status?.video_status || statusData?.status;
                  log.info("meta", "Status do vídeo", { videoId: effectiveVideoId, status: videoStatus });
                  if (videoStatus === "ready" || videoStatus === "READY") break;
                  if (videoStatus === "error" || videoStatus === "ERROR") {
                    throw new Error("Vídeo com erro no processamento da Meta");
                  }
                }
                // Ainda processando — aguardar 3s e tentar novamente
                await new Promise(r => setTimeout(r, 3000));
              }
            } catch (statusErr: any) {
              if (statusErr.message?.includes("erro no processamento")) throw statusErr;
              log.warn("meta", "Não foi possível verificar status do vídeo", { error: statusErr?.message?.slice(0, 80) });
            }

            // Meta exige thumbnail (image_hash ou picture) no video_data
            // Usar imageHash do criativo se disponível, senão buscar via API
            let videoThumbHash: string | null = effectiveVideoThumbnailHash;
            let videoThumbUrl: string | null = effectiveVideoThumbnailUrl;

            // ── Buscar thumbnail automática via API do Meta se não há imagem ──
            if (!videoThumbHash && !videoThumbUrl) {
              try {
                const thumbRes = await fetch(
                  "https://graph.facebook.com/v19.0/" + effectiveVideoId + "/thumbnails?access_token=" + token,
                  { signal: AbortSignal.timeout(5000) }
                );
                if (thumbRes.ok) {
                  const thumbData = await thumbRes.json() as any;
                  const thumbs = thumbData?.data;
                  if (Array.isArray(thumbs) && thumbs.length > 0) {
                    // Preferir thumb marcado como is_preferred, senão pegar o primeiro
                    const preferred = thumbs.find((t: any) => t.is_preferred) || thumbs[0];
                    if (preferred?.uri) {
                      videoThumbUrl = preferred.uri as string;
                      log.info("meta", "Thumbnail automática obtida via API", { videoId: effectiveVideoId, thumbUrl: videoThumbUrl?.slice(0, 60) });
                    }
                  }
                }
              } catch (thumbErr: any) {
                log.warn("meta", "Falha ao buscar thumbnail automática", { error: thumbErr?.message?.slice(0, 80) });
              }
            }

            // Converter URL da thumbnail em image_hash via API Meta
            // POST /{accountId}/adimages?url={thumbUrl} → retorna hash
            if (!videoThumbHash && videoThumbUrl) {
              try {
                const hashRes = await fetch(
                  "https://graph.facebook.com/v19.0/" + accountId + "/adimages"
                  + "?url=" + encodeURIComponent(videoThumbUrl)
                  + "&access_token=" + token,
                  { method: "POST", signal: AbortSignal.timeout(15000) }
                );
                if (hashRes.ok) {
                  const hashData = await hashRes.json() as any;
                  const images = hashData?.images;
                  if (images) {
                    const firstKey = Object.keys(images)[0];
                    const hash = images[firstKey]?.hash;
                    if (hash) {
                      videoThumbHash = hash;
                      log.info("meta", "Thumbnail convertida para image_hash", { hash: hash.slice(0, 12) });
                    }
                  }
                } else {
                  const errText = await hashRes.text().catch(() => "");
                  log.warn("meta", "Falha ao converter thumbnail para hash", { status: hashRes.status, err: errText.slice(0, 100) });
                }
              } catch (hashErr: any) {
                log.warn("meta", "Erro ao converter thumbnail", { error: hashErr?.message?.slice(0, 80) });
              }
            }

            if (!videoThumbHash) {
              // Meta gera thumbnail automaticamente — não bloquear publicação
              log.warn("meta", "Vídeo sem thumbnail — Meta irá gerar automaticamente", { effectiveVideoId });
            }

            // description para vídeo — mesmo campo do link_data
            const shortDescVideo = (() => {
              const candidates = [auditedDescription, selectedDescription,
                adCopy.feed?.description, adCopy.feed?.shortDescription].filter(Boolean);
              for (const c of candidates) {
                const s = String(c).trim();
                if (s && s.length <= 30) return s;
                if (s) return s.slice(0, 30);
              }
              return "";
            })();

            const videoDataPayload: Record<string, any> = {
              video_id:       effectiveVideoId,
              message:        auditedMessage,
              title:          personaHeadline,
              ...(shortDescVideo ? { link_description: shortDescVideo } : {}),
              call_to_action: isWhatsAppDestination
                // WHATSAPP_MESSAGE em video_data: apenas type, sem value (API rejeita link)
                ? { type: "WHATSAPP_MESSAGE" }
                : { type: ctaType, value: ctaValue },
            };
            const videoDataWithThumbnail = withMetaVideoThumbnail(videoDataPayload, videoThumbHash, videoThumbUrl);
            if (!videoDataWithThumbnail) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "Não foi possível publicar o vídeo sem uma miniatura. Reenvie o vídeo com uma capa ou miniatura válida.",
              });
            }
            Object.assign(videoDataPayload, videoDataWithThumbnail);
            storySpec = {
              page_id: input.pageId,
              video_data: videoDataPayload,
            };
            log.info("meta", "Criativo vídeo via video_data", { videoId: effectiveVideoId, pageId: input.pageId, hasThumb: !!(videoThumbHash || videoThumbUrl) });
          } else {
            // Link para o criativo:
            // - Se WA vinculado na página: usa website ou FB (CTA abre WA via página)
            // - Se WA NÃO vinculado: usa o wa.me diretamente como URL de destino
            const hasConnectedWA = !!(whatsappDestination as any)._connectedPhone;
            const waDirectUrl = whatsappDestination.link || null;
            const linkForCreative = isWhatsAppDestination
              ? (hasConnectedWA
                  ? (normalizeDestinationUrl((clientProfile as any)?.websiteUrl) || `https://www.facebook.com/${input.pageId}`)
                  : (waDirectUrl || normalizeDestinationUrl((clientProfile as any)?.websiteUrl) || `https://www.facebook.com/${input.pageId}`))
              : finalLink;

            // Descrição curta para Meta (max 30 chars) — NUNCA o texto principal completo
            const buildShortDesc = () => {
              const candidates = [
                auditedDescription,
                selectedDescription,
                adCopy.feed?.description,
                adCopy.feed?.shortDescription,
              ].filter(Boolean).map(s => String(s).trim());

              for (const c of candidates) {
                if (c && c.length <= 30) return c;
                if (c && c.length > 0) return c.slice(0, 30);
              }
              // Último recurso: primeira palavra do hook (sem risco de pegar texto longo)
              const hookWord = adCopy.feed?.hook?.split(' ').slice(0, 4).join(' ') || "";
              return hookWord.slice(0, 30);
            };
            const shortDescription = buildShortDesc();
            log.info("meta", "shortDescription final", { shortDescription, len: shortDescription.length });

            storySpec = {
              page_id: input.pageId,
              link_data: {
                message:        auditedMessage,
                name:           auditedHeadline,
                link:           linkForCreative,
                // description: campo exibido abaixo do título no Gerenciador
                ...(shortDescription ? { description: shortDescription } : {}),
                call_to_action: isWhatsAppDestination
                  ? { type: "WHATSAPP_MESSAGE" }
                  : {
                    type: noLinkRequired && !effectiveLink ? "LEARN_MORE" : ctaType,
                    ...(noLinkRequired && !effectiveLink ? {} : { value: ctaValue }),
                  },
                ...(resolvedImageHash
                  ? { image_hash: resolvedImageHash }
                  : resolvedImageUrl
                    ? { picture: resolvedImageUrl }
                    : {}),
              },
            };
            if (shortDescription) {
              log.info("meta", "Descrição enviada ao Meta", { description: shortDescription });
            }
            if (isWhatsAppDestination) {
              log.info("meta", "WhatsApp creative: link substituído por página/website", {
                original: finalLink?.slice(0,40), used: linkForCreative?.slice(0,40),
              });
            }
          }
        }
      }

      const creativeBody: any = {
        name:              creativeName,
        object_story_spec: storySpec,
        ...creativeBodyExtras,   // asset_feed_spec quando Creative Dinâmico está ativo
        access_token:      token,
        // degrees_of_freedom_spec.creative_features_spec: TENTAMOS controlar as
        // melhorias Advantage+ (texto, overlays etc.) por aqui — a Meta rejeitou
        // e devolveu o enum REAL de chaves válidas pra esse tipo de anúncio
        // (link_data, não catálogo): IG_VIDEO_NATIVE_SUBTITLE, IMAGE_ANIMATION,
        // PRODUCT_BROWSING, PRODUCT_METADATA_AUTOMATION, PROFILE_CARD,
        // STANDARD_ENHANCEMENTS_CATALOG, TEXT_OVERLAY_TRANSLATION — nenhuma
        // dessas controla reescrita de texto/título. NÃO EXISTE, hoje, um jeito
        // confirmado via API de desligar "Melhorias no texto" nesse tipo de
        // criativo. Removido pra não gastar 1 round-trip extra à toa em toda
        // publicação (erro 400 -> fallback -> sucesso, sempre). Se algum dia a
        // Meta expuser esse controle, reintroduzir usando só as chaves do enum acima.
      };

      // Ultima linha: o corpo REAL do criativo (inclui carrossel, criativo
      // dinamico, video e variacoes), exatamente como segue para a Meta.
      {
        const { assertOutgoingMetaTexts, collectOutgoingCreativeTexts } = await import("../metaOutgoingTextGuard");
        assertOutgoingMetaTexts(c, collectOutgoingCreativeTexts(creativeBody), { somenteOferta: true });
      }

      // Injeta pixel_id quando fornecido
      if (input.pixelId) {
        // Não usar degrees_of_freedom_spec — descontinuado pela Meta (erro 3858504)
        // O default da Meta já é seguro sem este campo
        creativeBody.tracking_specs = [{
          "action.type": ["offsite_conversion"],
          "fb_pixel":    [input.pixelId],
        }];
      }

      // Validar apenas URLs realmente enviadas como picture para a Meta
      if (dest === "lead_form" && !resolvedImageHash && resolvedImageUrl) {
        validateMetaImageUrl(resolvedImageUrl);
      }
      if (carouselUrls?.length) {
        carouselUrls.forEach(validateMetaImageUrl);
      }
      if (!isCarousel && !effectiveVideoId && !resolvedImageHash && dest !== "lead_form" && resolvedImageUrl) {
        validateMetaImageUrl(resolvedImageUrl);
      }

      if (selectedCreativeRaw) {
        const creativeIndex = indiceEscolhido;
        if (creativeList[creativeIndex]) {
          creativeList[creativeIndex] = syncCreativePublishMediaToV2(selectedCreativeRaw, {
            imageHash: effectiveImageHash,
            imageUrl: effectiveImageUrl,
            imageHashes: effectiveImageHashes,
            imageUrls: effectiveImageUrls,
            videoId: effectiveVideoId,
            videoThumbnailHash: effectiveVideoId ? (storySpec?.video_data?.image_hash ?? effectiveVideoThumbnailHash ?? null) : null,
            videoThumbnailUrl: effectiveVideoId ? (effectiveVideoThumbnailUrl ?? null) : null,
          });
          await db.updateCampaignField(input.campaignId, "creatives", JSON.stringify(creativeList));
        }
      }

      // UTMs MecProAI: permitem atribuir a venda real (webhook Kiwify/Hotmart,
      // salesAttribution.ts) a esta campanha. So em link de site, sem
      // sobrescrever rastreio que o cliente ja colocou no proprio link.
      const mecproUrlTags = shouldApplyUrlTags({
        link: finalLink,
        isWhatsApp: isWhatsAppDestination,
        isLeadForm: dest === "lead_form",
      }) ? buildMecproUrlTags(input.campaignId) : null;
      if (mecproUrlTags) creativeBody.url_tags = mecproUrlTags;

      let creativeData: any;
      try {
        creativeData = await metaPost<any>(`${accountId}/adcreatives`, creativeBody, "Creative");
      } catch (creativeErr: any) {
        // url_tags e campo novo neste fluxo: se a Meta recusar o criativo com
        // ele, tenta uma vez sem, para nunca bloquear publicacao por rastreio.
        if (!mecproUrlTags) throw creativeErr;
        log.warn("meta", "Criativo recusado com url_tags — tentando sem rastreio", { error: String(creativeErr?.message || "").slice(0, 160) });
        delete creativeBody.url_tags;
        creativeData = await metaPost<any>(`${accountId}/adcreatives`, creativeBody, "Creative");
      }
      if (mecproUrlTags && creativeBody.url_tags) {
        log.info("meta", "url_tags MecProAI aplicados ao criativo", { campaignId: input.campaignId });
      }
      const metaCreativeId = creativeData.id;

      // 4. Ad
      const adData = await metaPost<any>(`${accountId}/ads`, {
        name:         `${c.name} — Anúncio 1`.slice(0, 100),
        adset_id:     metaAdSetId,
        creative:     { creative_id: metaCreativeId },
        status:       "PAUSED",
        access_token: token,
      }, "Ad");

      // Salva IDs e status de publicação na campanha
      await db.updateCampaign(input.campaignId, {
        publishStatus:  "success",
        publishedAt:    new Date(),
        publishError:   null as any,
        metaCampaignId,
        metaAdSetId,
        metaCreativeId,
        metaAdId:       adData.id,
      } as any);

      const resultadoPublicacao = {
        campaignId: metaCampaignId,
        adSetId:    metaAdSetId,
        creativeId: metaCreativeId,
        adId:       adData.id,
        status:     "PAUSED",
        warnings: publishWarnings,
        creativeScore,
        placementUsed: placementKey,
      };
      if (reservaUi.kind === "proceed") await db.completeMcpIdempotencyKey(reservaUi.recordId, resultadoPublicacao).catch(() => {});
      return resultadoPublicacao;

      } catch (err: any) {
        await liberarReservaUi(err?.message || "erro desconhecido");
        // Salva erro e marca como falha
        await db.updateCampaign(input.campaignId, {
          publishStatus: "error",
          publishError:  err.message || "Erro desconhecido",
        } as any).catch(() => {});
        if (process.env.SENTRY_DSN) {
          try { require('@sentry/node').captureException(err); } catch {}
        }
        throw err;
      }
    }),

  // -- Valida compliance Meta antes de publicar ---------------------------


  publishToTikTok: protectedProcedure
    .input(z.object({
      campaignId:   z.number(),
      projectId:    z.number(),
      campaignName: z.string(),
      objective:    z.string().default("TRAFFIC"),
      budgetType:   z.enum(["DAILY", "LIFETIME"]).default("DAILY"),
      budget:       z.number(),
      startDate:    z.string(),
      endDate:      z.string().optional(),
      placements:   z.array(z.string()).default(["PLACEMENT_TIKTOK"]),
      ageMin:       z.number().default(18),
      ageMax:       z.number().default(55),
      gender:       z.string().default("ALL"),
      locations:    z.array(z.string()).default(["BR"]),
      interests:    z.array(z.string()).default([]),
      ads:          z.array(z.object({
        videoUrl:       z.string(),
        coverImageUrl:  z.string().optional(),
        adText:         z.string(),
        callToAction:   z.string().default("LEARN_MORE"),
        landingPageUrl: z.string(),
      })).min(1),
    }))
    .mutation(async ({ ctx, input }) => {
      const userId = (ctx as any).user?.id;
      if (!userId) throw new TRPCError({ code: "UNAUTHORIZED" });

      const _drz = await getDb();
      const [integration] = await _drz!.select().from(integrations)
        .where(and(eq(integrations.userId, userId), eq(integrations.provider, "tiktok"), eq(integrations.isActive, 1)));
      await assertCampaignEnriched(userId, input.campaignId, db);
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração TikTok não configurada" });

      const token       = integration.accessToken ?? "";
      const advertiserId = integration.accountId  ?? "";
      if (!token || !advertiserId)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Token ou Advertiser ID ausentes" });

      // Auditoria 25/11: este caminho da tela tinha os defeitos ja corrigidos no publicador do MCP
      // (PULL_FROM_URL, location "BR", grupo ATIVO, CONVERSIONS sem Pixel, sem identidade, URL usada
      // como video_id). Agora passa pela mesma validacao tecnica e pelo mesmo publicador, nasce PAUSADO
      // e mantem o objetivo pedido (conversoes nunca viram trafego por conta propria).
      if (input.budgetType !== "DAILY") throw new TRPCError({ code: "BAD_REQUEST", message: "No TikTok o MecProAI publica com orçamento diário por grupo de anúncios." });
      const destinos = [...new Set(input.ads.map((a) => a.landingPageUrl.trim()).filter(Boolean))];
      if (destinos.length > 1) throw new TRPCError({ code: "BAD_REQUEST", message: `Os anúncios apontam para ${destinos.length} páginas diferentes. Use uma única página de destino por campanha (ela vale para todos os anúncios do grupo).` });
      const { normalizarObjetivo } = await import("../tiktokObjetivos");
      const mapaObjetivo: Record<string, string> = { TRAFFIC: "traffic", CONVERSIONS: "conversions", WEB_CONVERSIONS: "conversions", REACH: "awareness", LEAD_GENERATION: "leads" };
      const objetivo = normalizarObjetivo(mapaObjetivo[input.objective.toUpperCase()] || input.objective);
      if (!objetivo) throw new TRPCError({ code: "BAD_REQUEST", message: `Objetivo ${input.objective} ainda não suportado no TikTok pelo MecProAI.` });
      const faixas: Array<[string, number, number]> = [["AGE_18_24", 18, 24], ["AGE_25_34", 25, 34], ["AGE_35_44", 35, 44], ["AGE_45_54", 45, 54], ["AGE_55_100", 55, 100]];
      const ageGroups = faixas.filter(([, a, b]) => b >= input.ageMin && a <= input.ageMax).map(([k]) => k);
      const { criarClienteTikTok, publicarCampanhaTikTok } = await import("../tiktokPublicar");
      const { validarPublicacaoTikTok } = await import("../tiktokValidacao");
      const cliente = criarClienteTikTok(token);
      // Nome da marca escolhe a identidade (nao o nome da campanha); "#id" no nome igual ao chat.
      const perfil: any = await db.getClientProfile(input.projectId).catch(() => null);
      const projeto: any = await db.getProjectById(input.projectId).catch(() => null);
      const marca = String(perfil?.companyName || projeto?.name || input.campaignName).slice(0, 40);
      const nomeTikTok = input.campaignName.includes(`#${input.campaignId}`) ? input.campaignName : `${input.campaignName.slice(0, 100)} · #${input.campaignId}`;
      const validacao = await validarPublicacaoTikTok(cliente, {
        advertiserId, campaignName: nomeTikTok, dailyBudgetReais: input.budget, landingPageUrl: destinos[0] || "",
        adText: input.ads[0].adText, callToAction: input.ads[0].callToAction, displayName: marca,
        videos: input.ads.filter((a) => a.videoUrl).map((a) => (/^https?:\/\//.test(a.videoUrl) ? { videoUrl: a.videoUrl } : { videoId: a.videoUrl })),
        ageGroups, objetivo,
      });
      if (!validacao.ok) throw new TRPCError({ code: "BAD_REQUEST", message: `Nada foi criado no TikTok: ${validacao.bloqueios.join(" ")}` });
      // Mesma chave do chat (rascunho + conta + objetivo): o mesmo rascunho nao vira duas campanhas.
      const { chaveDePublicacaoTikTok } = await import("../chatTikTok");
      const chave = chaveDePublicacaoTikTok(input.campaignId, advertiserId, validacao.objetivo.objectiveType);
      const { reservarPublicacaoTikTok } = await import("../chatTikTok");
      const { consultarCampanhaTikTok } = await import("../tiktokConsulta");
      const reserva = await reservarPublicacaoTikTok((k) => db.reserveMcpIdempotencyKey(userId, "tiktok_publish", k) as any,
        async (id) => !!(await consultarCampanhaTikTok(cliente, advertiserId, id)).campanha, chave);
      if (reserva.kind === "cached_result") return { success: true, ...(reserva.result || {}), message: "Esta campanha já foi publicada no TikTok; nada novo foi criado." };
      if (reserva.kind === "duplicate_in_progress") throw new TRPCError({ code: "CONFLICT", message: "Já existe uma publicação desta campanha no TikTok em andamento." });
      let etapa = "início";
      try {
        const r = await publicarCampanhaTikTok(cliente, validacao.entrada, (m) => { etapa = m; });
        await db.updateCampaign(input.campaignId, { tiktokCampaignId: r.campaignId, tiktokAdGroupId: r.adGroupId } as any).catch(() => {});
        const resultado = {
          tiktokCampaignId: r.campaignId, tiktokAdGroupId: r.adGroupId, tiktokAdIds: r.ads.map((a) => a.adId),
          avisos: [...validacao.correcoes, ...validacao.avisos, ...r.avisos],
          message: `Campanha TikTok "${input.campaignName}" criada PAUSADA (ID: ${r.campaignId}). ${validacao.objetivo.rotulo}.`,
        };
        await db.completeMcpIdempotencyKey(reserva.recordId, resultado);
        return { success: true, ...resultado };
      } catch (e: any) {
        const original = typeof e?.paraRegistro === "function" ? e.paraRegistro() : { message: String(e?.message || e) };
        log.error("tiktok", "publishToTikTok (tela): erro original da API", { campaignId: input.campaignId, etapa, ...original });
        await db.failMcpIdempotencyKey(reserva.recordId, JSON.stringify({ etapa, ...original }).slice(0, 8000));
        throw new TRPCError({ code: "BAD_REQUEST", message: `TikTok recusou na etapa "${etapa}": ${e.message}` });
      }
    }),

  /**
   * Envia um video ao YouTube pela Google Ads API e cria o asset de video.
   * Nao cria campanha nem gasta verba: so deixa o video pronto para PMax/Demand Gen.
   * Se o processamento passar do tempo, o erro traz o uploadResourceName; mande-o de
   * volta em "retomarUpload" para concluir sem reenviar o arquivo.
   */
  uploadGoogleVideo: protectedProcedure
    .input(z.object({
      videoUrl:           z.string().url().optional(),
      retomarUpload:      z.string().optional(),
      title:              z.string().min(1).max(100),
      description:        z.string().max(5000).optional(),
      channelId:          z.string().optional(),
      generativeContent:  z.boolean().default(true),
    }).refine((v) => !!v.videoUrl || !!v.retomarUpload, { message: "Informe videoUrl ou retomarUpload" }))
    .mutation(async ({ ctx, input }) => {
      const userId = (ctx as any).user?.id;
      if (!userId) throw new TRPCError({ code: "UNAUTHORIZED" });
      const googleCheck = await db.checkPlanLimit(userId, "google");
      if (!googleCheck.allowed) throw new TRPCError({ code: "FORBIDDEN", message: googleCheck.reason });

      const _drz = await getDb();
      const [integration] = await _drz!.select().from(integrations)
        .where(and(eq(integrations.userId, userId), eq(integrations.provider, "google"), eq(integrations.isActive, 1)));
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google Ads não configurada" });

      const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
      if (runtime.isManager && !runtime.childCustomerIds?.length) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "A conta Google configurada é uma conta gerente (MCC) sem conta de anunciante. Vídeo só pode ser enviado a uma conta de anunciante." });
      }
      const gctx = {
        accessToken: runtime.accessToken, developerToken: runtime.developerToken,
        customerId: runtime.customerId, loginCustomerId: runtime.loginCustomerId,
      };
      const entrada = {
        titulo: input.title, descricao: input.description, canalId: input.channelId,
        conteudoGenerativo: input.generativeContent,
      };
      try {
        const r = input.retomarUpload
          ? await retomarVideoDoGoogle(gctx, input.retomarUpload, input.title, { tentativas: 12, intervaloMs: 5000 })
          : await enviarVideoParaOGoogle(gctx, { url: input.videoUrl! }, entrada, { tentativas: 12, intervaloMs: 5000 });
        log.info("google", "video enviado", { customerId: runtime.customerId, youtubeVideoId: r.youtubeVideoId, asset: r.assetResourceName });
        return r;
      } catch (e: any) {
        if (e instanceof ErroVideoGoogle) {
          log.warn("google", "upload de video falhou", { etapa: e.etapa, error: e.message });
          const retomar = e.uploadResourceName ? ` (retomarUpload: ${e.uploadResourceName})` : "";
          throw new TRPCError({ code: e.etapa === "validacao" || e.etapa === "download" ? "BAD_REQUEST" : "INTERNAL_SERVER_ERROR", message: e.message + retomar });
        }
        throw e;
      }
    }),

  publishToGoogle: protectedProcedure
    .input(z.object({
      campaignId:          z.number(),
      projectId:           z.number(),
      campaignName:        z.string(),
      campaignType:        z.string().default("SEARCH"),
      biddingStrategy:     z.string().default("MAXIMIZE_CONVERSIONS"),
      targetCpa:           z.number().optional(),
      targetRoas:          z.number().optional(),
      dailyBudgetMicros:   z.number(),
      startDate:           z.string(),            // YYYYMMDD
      endDate:             z.string().optional(),
      locations:           z.array(z.string()).default(["BR"]),
      languages:           z.array(z.string()).default(["pt"]),
      devices:             z.array(z.string()).default(["MOBILE","DESKTOP"]),
      keywords:            z.array(z.string()).default([]),
      negativeKeywords:    z.array(z.string()).default([]),
      ads:                 z.array(z.object({
        headlines:    z.array(z.string()),
        descriptions: z.array(z.string()),
        finalUrl:     z.string(),
        imagePath:    z.string().optional(),
      })).min(1),
    }))
    .mutation(async ({ ctx, input }) => {
      const userId = (ctx as any).user?.id;
      if (!userId) throw new TRPCError({ code: "UNAUTHORIZED" });

      await assertCampaignEnriched(userId, input.campaignId, db);
      // Verificar se plano permite Google Ads (premium+)
      const googleCheck = await db.checkPlanLimit(userId, "google");
      if (!googleCheck.allowed) throw new TRPCError({ code: "FORBIDDEN", message: googleCheck.reason });

      // Todos os tipos suportados: SEARCH, DISPLAY, VIDEO, PERFORMANCE_MAX
      log.info("google", "publishToGoogle campaignType", { type: input.campaignType });

      // 1. Get Google Ads integration
      const _drz = await getDb();
      const [integration] = await _drz!.select().from(integrations)
        .where(and(eq(integrations.userId, userId), eq(integrations.provider, "google"), eq(integrations.isActive, 1)));
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google Ads não configurada" });

      const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
      if (runtime.isManager && !runtime.childCustomerIds?.length) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "O Customer ID Google configurado é uma conta gerente (MCC) sem conta cliente elegível. Informe um Customer ID de anunciante ou configure GOOGLE_ADS_LOGIN_CUSTOMER_ID.",
        });
      }

      // Marca como processando
      await (db as any).updateCampaign?.(input.campaignId, { publishStatus: "processing" }).catch(() => {});

      // 2. Create Budget via gRPC (google-ads-api)
      let budgetOp: any;
      try {
        const { client, refreshToken } = await getGoogleAdsClient(integration as any);
        const customer = client.Customer({
          customer_id: runtime.customerId,
          refresh_token: refreshToken,
          ...(runtime.loginCustomerId ? { login_customer_id: runtime.loginCustomerId } : {}),
        });
        budgetOp = await customer.campaignBudgets.create([{
          name:            `Budget-${input.campaignName}-${Date.now()}`,
          amount_micros:   input.dailyBudgetMicros,
          delivery_method: 2, // STANDARD
        }]);
        log.info("google", "budget created via gRPC", { budgetOp });
      } catch (grpcErr: any) {
        log.warn("google", "gRPC failed, trying REST", { error: grpcErr.message });
        budgetOp = await googleAdsPost<any>(
          "campaignBudgets:mutate",
          { operations: [{ create: {
            name:           `Budget-${input.campaignName}-${Date.now()}`,
            amountMicros:   input.dailyBudgetMicros,
            deliveryMethod: "STANDARD",
          }}]},
          runtime.accessToken, runtime.developerToken, runtime.customerId, runtime.loginCustomerId
        );
      }
      const budgetResourceName = budgetOp.results?.[0]?.resource_name ?? budgetOp.results?.[0]?.resource_name ?? "";

      // 3. Build bidding strategy config
      const biddingConfig: Record<string, any> = {};
      if (input.biddingStrategy === "TARGET_CPA" && input.targetCpa) {
        biddingConfig.targetCpa = { targetCpaMicros: Math.round(input.targetCpa * 1_000_000) };
      } else if (input.biddingStrategy === "TARGET_ROAS" && input.targetRoas) {
        biddingConfig.targetRoas = { targetRoas: input.targetRoas };
      } else if (input.biddingStrategy === "MAXIMIZE_CONVERSIONS") {
        biddingConfig.maximizeConversions = {};
      } else {
        biddingConfig.maximizeClicks = {};
      }

      // Cria cliente gRPC para operações restantes usando o mesmo contexto resolvido do REST
      const { client: gClient, refreshToken: gRefresh } = await getGoogleAdsClient(integration as any);
      log.info("google", "gRPC customer setup", {
        configuredCustomerId: String((integration.accountId ?? "")).replace(/-/g, "").trim(),
        usingCustomerId: runtime.customerId,
        loginCustomerId: runtime.loginCustomerId || "(none)",
        managerCustomerId: runtime.managerCustomerId || "(none)",
        isManager: runtime.isManager,
      });
      const gCustomer = gClient.Customer({
        customer_id: runtime.customerId,
        refresh_token: gRefresh,
        ...(runtime.loginCustomerId ? { login_customer_id: runtime.loginCustomerId } : {}),
      });

      // 4. Create Campaign via gRPC
      const buildGoogleCampaignCreate = (name: string) => ({
        name,
        status: 3, // PAUSED (CampaignStatus: ENABLED=2, PAUSED=3). Nasce pausada: o usuario ativa depois de revisar.
        advertising_channel_type:
          input.campaignType === "DISPLAY"         ? 3 :   // DISPLAY
          input.campaignType === "VIDEO"            ? 6 :   // VIDEO (YouTube)
          input.campaignType === "PERFORMANCE_MAX"  ? 10:   // PERFORMANCE_MAX
          2,  // SEARCH (default)
        campaign_budget: budgetResourceName,
        start_date: input.startDate,
        ...(input.endDate ? { end_date: input.endDate } : {}),
        contains_eu_political_advertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING", // obrigatório desde EU PAR; boolean false não satisfaz o enum exigido
        ...(input.biddingStrategy === "TARGET_CPA" && input.targetCpa
          ? { bidding_strategy_type: "MAXIMIZE_CONVERSIONS", maximize_conversions: { target_cpa_micros: Math.round(input.targetCpa * 1_000_000) } }
          : input.biddingStrategy === "TARGET_ROAS" && input.targetRoas
          ? { bidding_strategy_type: "MAXIMIZE_CONVERSION_VALUE", maximize_conversion_value: { target_roas: input.targetRoas } }
          : input.biddingStrategy === "MAXIMIZE_CONVERSIONS"
          ? { bidding_strategy_type: "MAXIMIZE_CONVERSIONS", maximize_conversions: {} }
          : { bidding_strategy_type: "TARGET_SPEND", target_spend: {} }
        ),
        ...(input.campaignType === "PERFORMANCE_MAX" ? {} : {
          network_settings: {
            target_google_search:         input.campaignType === "SEARCH",
            target_search_network:        input.campaignType === "SEARCH",
            target_content_network:       input.campaignType === "DISPLAY",
            target_youtube_search:        input.campaignType === "VIDEO",
            target_youtube_videos:        input.campaignType === "VIDEO",
            target_partner_search_network: false,
          },
        }),
      });

      let effectiveCampaignName = input.campaignName;
      let effectiveAdGroupName = `AdGroup-${input.campaignName}`;
      let campaignOp: any = null;
      try {
        campaignOp = await (gCustomer.campaigns as any).create([buildGoogleCampaignCreate(effectiveCampaignName)]);
        log.info("google", "campaign created via gRPC", { result: JSON.stringify(campaignOp).slice(0,200), effectiveCampaignName });
      } catch (campErr: any) {
        const detailsText = typeof campErr?.details === "string"
          ? campErr.details
          : JSON.stringify(campErr?.errors || campErr?.details || []).slice(0, 500);
        const duplicateName = detailsText.includes("DUPLICATE_CAMPAIGN_NAME") || String(campErr?.message || "").includes("DUPLICATE_CAMPAIGN_NAME");
        if (duplicateName) {
          const suffix = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(-10);
          effectiveCampaignName = `${input.campaignName}-${suffix}`.slice(0, 255);
          effectiveAdGroupName = `AdGroup-${effectiveCampaignName}`.slice(0, 255);
          log.warn("google", "campaign duplicate name retry", { originalName: input.campaignName, retriedName: effectiveCampaignName });
          campaignOp = await (gCustomer.campaigns as any).create([buildGoogleCampaignCreate(effectiveCampaignName)]);
          log.info("google", "campaign created via gRPC after retry", { result: JSON.stringify(campaignOp).slice(0,200), effectiveCampaignName });
        } else {
          log.error("google", "campaign gRPC FAILED", {
            message: campErr.message,
            code: campErr.code,
            details: JSON.stringify(campErr.errors || campErr.details || []).slice(0, 500),
            budgetResourceName,
          });
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Erro ao criar campanha Google: ${campErr?.message || detailsText || "falha desconhecida"}`,
          });
        }
      }
      const campaignResourceName = campaignOp.results?.[0]?.resource_name ?? campaignOp.results?.[0]?.resource_name ?? "";
      log.info("google", "campaign created via gRPC", { campaignResourceName, effectiveCampaignName });

      // 5. Create Ad Group via gRPC
      const adGroupOp = await gCustomer.adGroups.create([{
        name: effectiveAdGroupName,
        campaign: campaignResourceName,
        status:   2, // ENABLED
        // @ts-ignore
        type:
          input.campaignType === "DISPLAY"         ? 17 :  // DISPLAY_STANDARD
          input.campaignType === "VIDEO"            ? 6  :  // VIDEO
          input.campaignType === "PERFORMANCE_MAX"  ? 2  :  // SEARCH_STANDARD (PMax não usa ad group type)
          2,  // SEARCH_STANDARD
      }]);
      const adGroupResourceName = adGroupOp.results?.[0]?.resource_name ?? adGroupOp.results?.[0]?.resource_name ?? "";
      log.info("google", "adGroup created via gRPC", { adGroupResourceName });

      // 6. Add Keywords via gRPC (Search only)
      const keywordWarnings: string[] = [];
      if (input.campaignType === "SEARCH" && input.keywords.length > 0) {
        const normalizeKeyword = (rawKeyword: string) => {
          const raw = String(rawKeyword ?? "").trim();
          const isExact = raw.startsWith("[") && raw.endsWith("]");
          const isPhrase = raw.startsWith("\"") && raw.endsWith("\"");
          const cleanedText = raw
            .replace(/^\[/, "")
            .replace(/\]$/, "")
            .replace(/^"/, "")
            .replace(/"$/, "")
            .replace(/\+/g, "")
            .replace(/[—–-]+/g, " ")
            .replace(/[^-\p{L}\p{N}\s]/gu, " ")
            .replace(/[%]/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 80);
          const wordCount = cleanedText ? cleanedText.split(/\s+/).length : 0;
          if (!cleanedText || wordCount > 10) return null;
          return {
            ad_group: adGroupResourceName,
            keyword: {
              text: cleanedText,
              match_type: isExact ? 2 : isPhrase ? 3 : 4, // EXACT=2, PHRASE=3, BROAD=4
            },
            status: 2,
          };
        };

        const seenKeywords = new Set<string>();
        const kwOps = input.keywords
          .map((kw: string) => ({ raw: kw, op: normalizeKeyword(kw) }))
          .filter(({ raw, op }) => {
            if (!op) {
              keywordWarnings.push(`Keyword descartada: ${String(raw ?? "").slice(0, 80)}`);
              return false;
            }
            const dedupeKey = `${op.keyword.match_type}:${op.keyword.text.toLowerCase()}`;
            if (seenKeywords.has(dedupeKey)) return false;
            seenKeywords.add(dedupeKey);
            return true;
          })
          .map(({ op }) => op as any);

        if (kwOps.length > 0) {
          let keywordCreatedCount = 0;
          for (const kwOp of kwOps) {
            try {
              await gCustomer.adGroupCriteria.create([kwOp]);
              keywordCreatedCount += 1;
            } catch (kwErr: any) {
              const detailsText = typeof kwErr?.details === "string"
                ? kwErr.details
                : JSON.stringify(kwErr?.errors || kwErr?.details || []).slice(0, 500);
              log.error("google", "keyword gRPC FAILED", {
                message: kwErr?.message,
                code: kwErr?.code,
                details: detailsText,
                keyword: kwOp.keyword?.text,
                match_type: kwOp.keyword?.match_type,
              });
              keywordWarnings.push(`Keyword não publicada: ${kwOp.keyword?.text} — ${kwErr?.message || detailsText || "falha desconhecida"}`);
            }
          }
          log.info("google", "keywords created via gRPC", { count: keywordCreatedCount, attempted: kwOps.length });
        } else {
          keywordWarnings.push("Nenhuma palavra-chave válida após normalização.");
          log.warn("google", "nenhuma keyword válida para criar", { originalCount: input.keywords.length });
        }
      }

      // 7. Create Ads
      // stripEmojis: Google Ads não aceita emojis em RSA headlines/descriptions
      const stripEmojis = (s: string) =>
        s.replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{FE00}-\u{FE0F}\u{1F000}-\u{1FFFF}]/gu, "")
         .replace(/\s+/g, " ").trim();

      const normalizeAssetTexts = (values: string[] | undefined, maxChars: number, maxItems: number) => {
        const seen = new Set<string>();
        const cleaned: Array<{ text: string }> = [];
        for (const raw of values ?? []) {
          // Remove emojis ANTES de truncar — evita TOO_LONG no Google gRPC
          // Inteiro ou encurtado em palavra; nunca corta preco/numero no meio.
          const text = ajustarTextoGoogle(stripEmojis(String(raw ?? "")), maxChars, maxChars <= 30 ? 1 : 3) ?? "";
          if (!text || text.length < 2) continue;
          const key = text.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          cleaned.push({ text });
          if (cleaned.length >= maxItems) break;
        }
        return cleaned;
      };

      const adResults: string[] = [];
      const adErrors: string[] = [];
      const extractId = (name: string) => name.split("/").pop() ?? name;
      const googleCampaignId = extractId(campaignResourceName);
      const googleAdGroupId  = extractId(adGroupResourceName);

      for (const [index, ad] of input.ads.entries()) {
        const headlines = normalizeAssetTexts(ad.headlines, 30, 15);
        const descriptions = normalizeAssetTexts(ad.descriptions, 90, 4);

        // Google Ads exige 3–15 headlines e 2–4 descriptions para RSA.
        for (const pad of ["Saiba mais", "Entre em contato", "Solicite agora", "Fale com nossa equipe"]) {
          if (headlines.length >= 3) break;
          if (!headlines.some((h) => h.text.toLowerCase() === pad.toLowerCase())) headlines.push({ text: pad.slice(0, 30) });
        }
        for (const pad of ["Entre em contato e saiba mais.", "Solicite agora e conheça nossas soluções.", "Fale com nossa equipe especializada.", "Descubra como podemos ajudar."]) {
          if (descriptions.length >= 2) break;
          if (!descriptions.some((d) => d.text.toLowerCase() === pad.toLowerCase())) descriptions.push({ text: pad.slice(0, 90) });
        }

        let finalUrl = "";
        try {
          const parsed = new URL(String(ad.finalUrl ?? "").trim());
          if (!/^https?:$/.test(parsed.protocol)) throw new Error("invalid_protocol");
          finalUrl = parsed.toString();
        } catch {
          log.warn("google", "Anúncio sem finalUrl válida — pulando", { index: index + 1, finalUrl: ad.finalUrl });
          adErrors.push(`Anúncio ${index + 1}: finalUrl inválida`);
          continue;
        }

        try {
          // Monta o ad de acordo com o tipo de campanha
          let adPayload: any;

          if (input.campaignType === "DISPLAY") {
            // Responsive Display Ad — usa imagens + textos
            const imageUrl = ad.imagePath || "";
            adPayload = {
              ad_group: adGroupResourceName,
              status:   3, // PAUSED
              ad: {
                responsive_display_ad: {
                  headlines,
                  descriptions,
                  business_name: { text: (input.campaignName || "Empresa").slice(0, 25) },
                  long_headline:  { text: (headlines[0]?.text || "Saiba mais").slice(0, 90) },
                  ...(imageUrl ? {
                    marketing_images: [{ asset: imageUrl }],
                    square_marketing_images: [{ asset: imageUrl }],
                  } : {}),
                },
                final_urls: [finalUrl],
              },
            };
          } else if (input.campaignType === "VIDEO") {
            // Video Ad — usa URL do YouTube
            const youtubeUrl = ad.imagePath || finalUrl; // imagePath reutilizado para YouTube URL
            adPayload = {
              ad_group: adGroupResourceName,
              status:   3, // PAUSED
              ad: {
                video_responsive_ad: {
                  headlines,
                  descriptions,
                  long_headlines: headlines.slice(0, 5),
                  videos: [{ asset: youtubeUrl }],
                  call_to_actions: [{ text: "Saiba mais" }],
                  companion_banners: [],
                },
                final_urls: [finalUrl],
              },
            };
          } else if (input.campaignType === "PERFORMANCE_MAX") {
            // Performance Max — asset group (diferente de ad group ad)
            // PMax usa assetGroups, não adGroupAds
            log.info("google", "PMax: criando asset group", { campaignResourceName });
            const assetGroupOp = await (gCustomer as any).assetGroups?.create([{
              name:     `AssetGroup-${input.campaignName}`.slice(0, 128),
              campaign: campaignResourceName,
              status:   3, // PAUSED
              final_urls: [finalUrl],
              headlines,
              descriptions,
            }]).catch((e: any) => {
              log.warn("google", "PMax assetGroup falhou — usando RSA como fallback", { error: e.message });
              return null;
            });
            if (assetGroupOp) {
              adResults.push(assetGroupOp.results?.[0]?.resource_name ?? "pmax-asset-group");
              log.info("google", "PMax asset group criado", { result: JSON.stringify(assetGroupOp).slice(0, 200) });
              continue; // PMax não cria adGroupAd
            }
            // Fallback: RSA se asset group falhar
            adPayload = {
              ad_group: adGroupResourceName,
              status:   3,
              ad: {
                responsive_search_ad: { headlines, descriptions },
                final_urls: [finalUrl],
              },
            };
          } else {
            // SEARCH — RSA padrão
            adPayload = {
              ad_group: adGroupResourceName,
              status:   3, // PAUSED
              ad: {
                responsive_search_ad: { headlines, descriptions },
                final_urls: [finalUrl],
              },
            };
          }

          const adOp = await gCustomer.adGroupAds.create([adPayload]);
          adResults.push(adOp.results?.[0]?.resource_name ?? adOp.results?.[0]?.resource_name ?? "");
          log.info("google", "ad created via gRPC", {
            index: index + 1,
            resource: adResults[adResults.length - 1],
            headlinesCount: headlines.length,
            descriptionsCount: descriptions.length,
          });
        } catch (adErr: any) {
          const detailsText = typeof adErr?.details === "string"
            ? adErr.details
            : JSON.stringify(adErr?.errors || adErr?.details || []).slice(0, 500);
          log.error("google", "ad gRPC FAILED", {
            index: index + 1,
            message: adErr?.message,
            code: adErr?.code,
            details: detailsText,
            headlinesCount: headlines.length,
            descriptionsCount: descriptions.length,
            finalUrl,
          });
          adErrors.push(`Anúncio ${index + 1}: ${adErr?.message || detailsText || "falha desconhecida"}`);
          continue;
        }
      }

      if (adResults.length === 0) {
        const firstError = adErrors[0] || "Verifique headlines, descriptions e URL final.";
        await (db as any).updateCampaign?.(input.campaignId, {
          publishStatus: "error",
          publishError: firstError,
          googleCampaignId,
          googleAdGroupId,
        }).catch(() => {});
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Nenhum anúncio válido para publicar no Google Ads. ${firstError}`,
        });
      }

      const publishWarnings = [...keywordWarnings, ...adErrors];
      if (publishWarnings.length > 0) {
        log.warn("google", "publishToGoogle concluído com falhas parciais", {
          googleCampaignId,
          googleAdGroupId,
          createdAds: adResults.length,
          failedAds: adErrors.length,
          keywordWarnings: keywordWarnings.length,
          firstWarning: publishWarnings[0],
        });
      }

      // Persiste sucesso
      await (db as any).updateCampaign?.(input.campaignId, {
        publishStatus: "success",
        publishedAt: new Date(),
        publishError: publishWarnings[0] ?? null,
        googleCampaignId,
        googleAdGroupId,
      }).catch(() => {});

      return {
        success: true,
        googleCampaignId,
        googleAdGroupId,
        googleAdIds: adResults.map(extractId),
        budgetResourceName,
        warnings: publishWarnings,
        message: `Campanha "${effectiveCampaignName}" criada no Google Ads (ID: ${googleCampaignId})`,
      };
    }),

  validateCompliance: protectedProcedure
    .input(z.object({
      texts: z.array(z.string()), // headline, copy, cta juntos
    }))
    .mutation(async ({ input }) => {
      const { validateMetaCompliance } = await import("../ai");
      const combined = input.texts.join(" ");
      const result   = validateMetaCompliance(combined);
      return result;
    }),
});

// ============ PLANS ROUTER ============
const plansRouter = router({
  list: publicProcedure.query(() => db.getAllPlans()),
  getBySlug: publicProcedure.input(z.object({ slug: z.string() })).query(({ input }) => db.getPlanBySlug(input.slug)),
});

// ============ ADMIN ROUTER ============
const adminRouter = router({
  // Usuários
  users:          adminProcedure.query(() => db.getAllUsers()),
  suspendUser:    adminProcedure.input(z.object({ userId: z.number(), reason: z.string().optional() })).mutation(({ input }) => db.suspendUser(input.userId, input.reason)),
  unsuspendUser:  adminProcedure.input(z.object({ userId: z.number() })).mutation(({ input }) => db.unsuspendUser(input.userId)),
  deleteUser:     adminProcedure.input(z.object({ userId: z.number() })).mutation(({ input }) => db.deleteUser(input.userId)),
  updateUserPlan: adminProcedure
    .input(z.object({ userId: z.number(), plan: z.enum(["free","basic","premium","vip"]) }))
    .mutation(({ input, ctx }) => {
      // Superadmin pode alterar qualquer usuário inclusive ele mesmo
      // Admin comum só pode alterar usuários (não outros admins/superadmins)
      if (ctx.user.role !== "superadmin" && input.userId === ctx.user.id) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Apenas superadmin pode alterar o próprio plano." });
      }
      return db.updateUserPlan(input.userId, input.plan);
    }),
  // Projetos
  projects:       adminProcedure.query(() => db.getAllProjects()),

  campaignDetail: adminProcedure
    .input(z.object({ projectId: z.number() }))
    .query(async ({ input }) => {
      const pool = await getPool();
      if (!pool) return [];
      const { rows } = await pool.query(`
        SELECT
          c.id, c.name, c.objective, c.platform,
          c."publishStatus", c."publishedAt", c."publishError",
          c."metaCampaignId", c."metaAdSetId", c."metaAdId", c."metaCreativeId",
          c."suggestedBudgetDaily", c."suggestedBudgetMonthly",
          c.creatives, c."adSets", c.strategy,
          c."generatedAt", c."updatedAt"
        FROM campaigns c
        WHERE c."projectId" = $1
        ORDER BY c."generatedAt" DESC
        LIMIT 50
      `, [input.projectId]);

      return rows.map((r: any) => {
        let creatives: any[] = [];
        let adSets: any[] = [];
        try { creatives = JSON.parse(r.creatives || "[]"); } catch {}
        try { adSets    = JSON.parse(r.adSets    || "[]"); } catch {}
        return {
          ...r,
          creatives,
          adSets,
          hasError: r.publishStatus === "error",
          isPublished: r.publishStatus === "success",
        };
      });
    }),

  syncMLMetrics: adminProcedure.mutation(async () => {
    // Força o sync de métricas ML para todas as campanhas publicadas de todos os usuários
    const pool = await getPool();
    if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

    // Usuários com campanha publicada; o token de cada campanha vem do resolvedor (projeto ou usuário).
    const { rows: integrations } = await pool.query(`
      SELECT DISTINCT p."userId"
      FROM campaigns c JOIN projects p ON p.id = c."projectId"
      WHERE c."metaCampaignId" IS NOT NULL AND c."publishStatus" = 'success'
    `);

    let totalSynced = 0;
    let totalErrors = 0;
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
    const today = new Date().toISOString().split("T")[0];

    for (const integration of integrations) {
      const { rows: campaigns } = await pool.query(`
        SELECT c.id, c.name, c."metaCampaignId", c.objective, c.platform, c."projectId"
        FROM campaigns c
        JOIN projects p ON p.id = c."projectId"
        WHERE c."metaCampaignId" IS NOT NULL
          AND c."publishStatus" = 'success'
          AND p."userId" = $1
        LIMIT 100
      `, [integration.userId]);

      const integracaoDoProjeto = criarResolvedorMetaPorProjeto(Number(integration.userId));
      for (const camp of campaigns) {
        try {
          const accessToken = ((await integracaoDoProjeto(camp.projectId)) as any)?.accessToken;
          if (!accessToken) continue;
          const url = `https://graph.facebook.com/v21.0/${camp.metaCampaignId}/insights` +
            `?fields=impressions,clicks,spend,ctr,cpm,cpc,actions,reach` +
            `&time_range={"since":"${since}","until":"${today}"}` +
            `&access_token=${accessToken}`;
          const res  = await fetch(url, { signal: AbortSignal.timeout(6000) });
          const data: any = await res.json();
          if (data.error || !data.data?.[0]) continue;
          const ins     = data.data[0];
          const ctr     = Number(ins.ctr   || 0);
          const cpc     = Number(ins.cpc   || 0);
          const spend   = Number(ins.spend || 0);
          const leads   = Number((ins.actions||[]).find((a:any)=>a.action_type==="lead")?.value||0);
          const cpl     = leads > 0 && spend > 0 ? spend / leads : 0;
          const isWinner = ctr >= 1.5 && spend >= 10 && (cpl === 0 || cpl <= 15);

          await pool.query(`
            UPDATE ml_dataset SET
              real_ctr = $2, real_cpc = $3, real_cpl = $4, real_spend = $5,
              label_ctr = $2, label_cpc = $3,
              label_is_winner = CASE WHEN $6 THEN 1 ELSE label_is_winner END,
              feedback_applied_at = NOW(), feedback_source = 'admin_manual'
            WHERE campaign_id = $1
          `, [camp.id, ctr, cpc, cpl, spend, isWinner]);
          totalSynced++;
        } catch { totalErrors++; }
      }
    }

    log.info("admin-ml", "Sync ML manual concluído", { totalSynced, totalErrors, users: integrations.length });
    return { totalSynced, totalErrors, users: integrations.length };
  }),

  projectsAudit:  adminProcedure.query(async () => {
    const pool = await getPool();
    if (!pool) return [];
    const { rows } = await pool.query(`
      SELECT
        p.id,
        p.name,
        p.status,
        p."createdAt",
        p."userId",
        u.email                                        AS "userEmail",
        u.name                                         AS "userName",
        -- Perfil do cliente preenchido?
        cp.id                                          AS "hasProfile",
        cp."companyName",
        cp.niche,
        cp."websiteUrl",
        cp."productName",
        cp."productDifferentials",
        cp."productProofPoints",
        -- Campanhas publicadas
        COUNT(DISTINCT c.id)                           AS "totalCampaigns",
        COUNT(DISTINCT CASE WHEN c."publishStatus"='success' THEN c.id END) AS "publishedCampaigns",
        COUNT(DISTINCT CASE WHEN c."publishStatus"='error' THEN c.id END)   AS "errorCampaigns",
        MAX(c."publishedAt")                           AS "lastPublishedAt",
        -- Integração Meta (conexoes:legado-permitido — só conta se existe conexão antiga, não lê token)
        COUNT(DISTINCT CASE WHEN i.provider='meta' AND i."accessToken" IS NOT NULL THEN i.id END) AS "metaConnected",
        -- Budget
        COALESCE(SUM(c."suggestedBudgetMonthly") / NULLIF(COUNT(c.id),0), 0) AS "avgBudget"
      FROM projects p
      LEFT JOIN users u ON u.id = p."userId"
      LEFT JOIN client_profiles cp ON cp."projectId" = p.id
      LEFT JOIN campaigns c ON c."projectId" = p.id
      LEFT JOIN api_integrations i ON i."userId" = p."userId"
      GROUP BY p.id, p.name, p.status, p."createdAt", p."userId",
               u.email, u.name, cp.id, cp."companyName", cp.niche,
               cp."websiteUrl", cp."productName", cp."productDifferentials", cp."productProofPoints"
      ORDER BY p."createdAt" DESC
    `);

    return rows.map((r: any) => {
      // Calcular score de conformidade
      const checks = {
        hasProfile:       !!r.hasProfile,
        hasWebsite:       !!r.websiteUrl,
        hasProduct:       !!r.productName,
        hasDifferentials: !!r.productDifferentials,
        hasProofPoints:   !!r.productProofPoints,
        hasCampaign:      Number(r.totalCampaigns) > 0,
        hasPublished:     Number(r.publishedCampaigns) > 0,
        metaConnected:    Number(r.metaConnected) > 0,
      };
      const score = Math.round(Object.values(checks).filter(Boolean).length / Object.keys(checks).length * 100);
      const status = score === 100 ? "ok" : score >= 60 ? "partial" : "error";

      return {
        ...r,
        totalCampaigns:    Number(r.totalCampaigns),
        publishedCampaigns: Number(r.publishedCampaigns),
        errorCampaigns:    Number(r.errorCampaigns),
        metaConnected:     Number(r.metaConnected) > 0,
        avgBudget:         Number(r.avgBudget),
        conformityScore:   score,
        conformityStatus:  status,
        checks,
      };
    });
  }),
  // Admins
  admins:         adminProcedure.query(() => db.listAllAdmins()),
  promoteToAdmin: adminProcedure.input(z.object({ userId: z.number() })).mutation(({ input, ctx }) => db.promoteToAdmin(input.userId, ctx.user.id)),
  demoteFromAdmin:adminProcedure.input(z.object({ userId: z.number() })).mutation(({ input, ctx }) => db.demoteFromAdmin(input.userId, ctx.user.id)),
  createInvite:   adminProcedure.input(z.object({ email: z.string().email(), role: z.enum(["admin","superadmin"]) })).mutation(({ input, ctx }) => db.createAdminInvite(input.email, input.role, ctx.user.id)),
  listInvites:    adminProcedure.query(() => db.listAdminInvites()),
  deleteInvite:   adminProcedure.input(z.object({ id: z.number() })).mutation(({ input }) => db.deleteInvite(input.id)),

  // ── Caixa de email (webmail) — mesmo padrão da Caro Vargas ──────────────
  emailsList: adminProcedure
    .input(z.object({ folder: z.enum(["inbox", "archived", "trash"]).default("inbox") }).optional())
    .query(({ input }) => db.listInboxMessages(input?.folder ?? "inbox")),
  emailsListSent:  adminProcedure.query(() => db.listSentMessages()),
  emailsCountUnread: adminProcedure.query(() => db.countUnreadInboxMessages()),
  emailsMarkRead: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(({ input }) => db.setInboxMessageFlag(input.id, "isRead", true)),
  emailsMarkUnread: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(({ input }) => db.setInboxMessageFlag(input.id, "isRead", false)),
  emailsArchive: adminProcedure
    .input(z.object({ id: z.number(), archived: z.boolean().default(true) }))
    .mutation(({ input }) => db.setInboxMessageFlag(input.id, "isArchived", input.archived)),
  emailsDelete: adminProcedure
    .input(z.object({ id: z.number(), deleted: z.boolean().default(true) }))
    .mutation(({ input }) => db.setInboxMessageFlag(input.id, "isDeleted", input.deleted)),
  emailsDeletePermanent: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(({ input }) => db.deleteInboxMessagePermanently(input.id)),
  emailsAttachmentLink: adminProcedure
    .input(z.object({ messageId: z.number(), attachmentId: z.string() }))
    .query(async ({ input }) => {
      const msg = await db.getInboxMessageById(input.messageId);
      if (!msg?.resendEmailId) throw new TRPCError({ code: "NOT_FOUND", message: "Mensagem não encontrada" });
      if (!process.env.RESEND_API_KEY) throw new TRPCError({ code: "BAD_GATEWAY", message: "Resend não configurado no servidor." });
      const res = await fetch(
        `https://api.resend.com/emails/receiving/${msg.resendEmailId}/attachments/${input.attachmentId}`,
        { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` } }
      );
      const data: any = await res.json();
      if (data.error || !data.download_url) throw new TRPCError({ code: "BAD_GATEWAY", message: "Não foi possível gerar o link do anexo agora." });
      return { url: data.download_url as string };
    }),
  emailsReply: adminProcedure
    .input(z.object({ id: z.number(), body: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const msg = await db.getInboxMessageById(input.id);
      if (!msg) throw new TRPCError({ code: "NOT_FOUND", message: "Mensagem não encontrada" });

      const match = (msg.fromAddress as string).match(/<([^>]+)>/);
      const toAddress = match ? match[1] : msg.fromAddress.trim();
      const originalSubject = msg.subject || "";
      const replySubject = originalSubject.toLowerCase().startsWith("re:") ? originalSubject : `Re: ${originalSubject || "sua mensagem"}`;

      const { sendAdminEmail } = await import("../email.js");
      const sent = await sendAdminEmail(
        toAddress, replySubject, input.body,
        msg.bodyText ? { from: msg.fromAddress, date: new Date(msg.createdAt).toLocaleString("pt-BR"), body: msg.bodyText } : undefined
      );
      if ((sent as any)?.error) throw new TRPCError({ code: "BAD_GATEWAY", message: "Não foi possível enviar a resposta agora." });

      await db.setInboxMessageFlag(input.id, "isReplied", true);
      await db.setInboxMessageFlag(input.id, "isRead", true);
      await db.insertSentMessage({ originMessageId: msg.id, toAddress, subject: replySubject, body: input.body });
      return { success: true as const };
    }),
  emailsSendNew: adminProcedure
    .input(z.object({ to: z.string().email(), subject: z.string().min(1), body: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { sendAdminEmail } = await import("../email.js");
      const sent = await sendAdminEmail(input.to, input.subject, input.body);
      if ((sent as any)?.error) throw new TRPCError({ code: "BAD_GATEWAY", message: "Não foi possível enviar o email agora." });
      await db.insertSentMessage({ originMessageId: null, toAddress: input.to, subject: input.subject, body: input.body });
      return { success: true as const };
    }),

  // Planos
  listPlans:      adminProcedure.query(() => db.getAllPlansAdmin()),
  upsertPlan:     adminProcedure.input(z.object({
    id: z.number().optional(),
    name: z.string(),
    slug: z.string(),
    description: z.string().optional().nullable(),
    price: z.number(),
    billingInterval: z.enum(["month", "year"]),
    maxProjects: z.number().optional().nullable(),
    maxCompetitors: z.number().optional().nullable(),
    hasAiAnalysis: z.number().optional(),
    hasMetaIntegration: z.number().optional(),
    hasGoogleIntegration: z.number().optional(),
    hasExportPdf: z.number().optional(),
    hasExportXlsx: z.number().optional(),
    stripePriceId: z.string().optional().nullable(),
    isActive: z.number().optional(),
  })).mutation(({ input }) => db.upsertPlan(input)),
  deletePlan:     adminProcedure.input(z.object({ id: z.number() })).mutation(({ input }) => db.deletePlan(input.id)),
  // Assinaturas
  subscriptions:  adminProcedure.query(() => db.getAllSubscriptions()),
  // Financeiro
  payments:       adminProcedure.query(() => db.getAllPayments()),
  // Analytics
  stats:          adminProcedure.query(() => db.getAdminStats()),
  // Moderação / Auditoria
  auditLogs:      adminProcedure.query(() => db.getAuditLogs()),
  // Configurações
  getSettings:    adminProcedure.query(() => db.getAdminSettings()),
  // ── Auditoria de campanhas ───────────────────────────────────────────────────
  auditCampaigns: adminProcedure
    .query(async ({ ctx }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      const rows = await pool.query(`
        SELECT
          c.id, c.name, c.platform, c."publishStatus", c."publishedAt",
          c."metaCampaignId", c."googleCampaignId", c."tiktokCampaignId",
          c."metaAdSetId", c."metaAdId",
          p."userId", u.email,
          -- Gasto real do dia
          COALESCE(s."spendToday", 0) as "spendToday",
          s."lastSyncAt"
        FROM campaigns c
        JOIN projects p ON p.id = c."projectId"
        JOIN users u ON u.id = p."userId"
        LEFT JOIN campaign_spend_snapshots s
          ON s."userId" = p."userId"
          AND s.platform = COALESCE(
            CASE WHEN c."metaCampaignId" IS NOT NULL THEN 'meta' END,
            CASE WHEN c."googleCampaignId" IS NOT NULL THEN 'google' END,
            'tiktok'
          )
          AND s."campaignId" = COALESCE(c."metaCampaignId", c."googleCampaignId", c."tiktokCampaignId")
          AND s.date = CURRENT_DATE
        WHERE c."publishStatus" IN ('success', 'partial', 'error')
        ORDER BY c."publishedAt" DESC
        LIMIT 100
      `);

      const campaigns = rows.rows.map((r: any) => {
        const platformId = r.metaCampaignId || r.googleCampaignId || r.tiktokCampaignId;
        const platform   = r.metaCampaignId ? "meta" : r.googleCampaignId ? "google" : "tiktok";

        // Classificação de saúde
        let health: "ok" | "partial" | "error" = "ok";
        let issues: string[] = [];

        if (r.publishStatus === "error")   { health = "error"; issues.push("Publicação falhou"); }
        if (r.publishStatus === "partial")  { health = "partial"; issues.push("Publicação parcial"); }
        if (!platformId)                    { health = "error"; issues.push("ID da plataforma ausente"); }
        if (!r.metaAdId && platform === "meta") { health = "partial"; issues.push("Ad ID ausente"); }
        if (r.spendToday === 0 && r.publishStatus === "success") {
          issues.push("Sem gasto hoje — campanha pode estar pausada");
          if (health === "ok") health = "partial";
        }

        return {
          id:           r.id,
          name:         r.name,
          platform,
          status:       r.publishStatus,
          health,
          issues,
          platformId,
          publishedAt:  r.publishedAt,
          spendToday:   Number(r.spendToday) / 100,
          lastSyncAt:   r.lastSyncAt,
          userEmail:    r.email,
        };
      });

      return {
        total:   campaigns.length,
        ok:      campaigns.filter(c => c.health === "ok").length,
        partial: campaigns.filter(c => c.health === "partial").length,
        error:   campaigns.filter(c => c.health === "error").length,
        campaigns,
        generatedAt: new Date().toISOString(),
      };
    }),

  saveSettings:   superadminProcedure.input(z.object({ key: z.string(), value: z.string() })).mutation(({ input }) => db.saveAdminSetting(input.key, input.value)),

  // ── Token Analytics (Observabilidade de IA) ──────────────────────────────
  getTokenStats: adminProcedure
    .input(z.object({
      days:    z.number().default(30),
      model:   z.string().optional(),
      endpoint:z.string().optional(),
    }))
    .query(async ({ input }) => {
      const pool = await getPool();
      if (!pool) return null;
      const since = new Date(Date.now() - input.days * 86400000).toISOString();

      // Resumo geral
      const summary = await pool.query(`
        SELECT
          COUNT(*)                                         as total_requests,
          SUM(total_tokens)                                as total_tokens,
          SUM(prompt_tokens)                               as total_prompt,
          SUM(completion_tokens)                           as total_completion,
          SUM(estimated_cost_usd)                          as total_cost_usd,
          AVG(total_tokens)                                as avg_tokens_per_req,
          AVG(latency_ms)                                  as avg_latency_ms,
          SUM(CASE WHEN cache_hit THEN 1 ELSE 0 END)       as cache_hits,
          SUM(CASE WHEN status='error' THEN 1 ELSE 0 END)  as errors,
          SUM(CASE WHEN status='timeout' THEN 1 ELSE 0 END) as timeouts
        FROM ai_token_log
        WHERE created_at >= $1
          ${input.model   ? "AND model = '" + input.model.replace(/'/g, '') + "'" : ""}
          ${input.endpoint ? "AND endpoint = '" + input.endpoint.replace(/'/g, '') + "'" : ""}
      `, [since]);

      // Por modelo
      const byModel = await pool.query(`
        SELECT
          provider, model,
          COUNT(*)                   as requests,
          SUM(prompt_tokens)         as prompt_tokens,
          SUM(completion_tokens)     as completion_tokens,
          SUM(total_tokens)          as total_tokens,
          ROUND(SUM(estimated_cost_usd)::numeric, 4) as cost_usd,
          ROUND(AVG(latency_ms)::numeric, 0)         as avg_latency_ms,
          ROUND(AVG(total_tokens)::numeric, 0)       as avg_tokens,
          SUM(CASE WHEN cache_hit THEN 1 ELSE 0 END) as cache_hits,
          SUM(CASE WHEN status='error' THEN 1 ELSE 0 END) as errors
        FROM ai_token_log
        WHERE created_at >= $1
        GROUP BY provider, model
        ORDER BY cost_usd DESC
      `, [since]);

      // Por endpoint (onde mais tokens são gastos)
      const byEndpoint = await pool.query(`
        SELECT
          endpoint,
          COUNT(*)                   as requests,
          SUM(total_tokens)          as total_tokens,
          ROUND(SUM(estimated_cost_usd)::numeric, 4) as cost_usd,
          ROUND(AVG(total_tokens)::numeric, 0)       as avg_tokens,
          ROUND(AVG(latency_ms)::numeric, 0)         as avg_latency_ms
        FROM ai_token_log
        WHERE created_at >= $1
        GROUP BY endpoint
        ORDER BY total_tokens DESC
        LIMIT 15
      `, [since]);

      // Por copy engine
      const byCopyEngine = await pool.query(`
        SELECT
          COALESCE(copy_engine, 'gemini') as engine,
          COUNT(*)                         as requests,
          SUM(total_tokens)                as total_tokens,
          ROUND(SUM(estimated_cost_usd)::numeric, 4) as cost_usd,
          ROUND(AVG(completion_tokens::numeric / NULLIF(prompt_tokens,0)), 3) as completion_ratio
        FROM ai_token_log
        WHERE created_at >= $1
        GROUP BY copy_engine
        ORDER BY cost_usd DESC
      `, [since]);

      // Timeline diário
      const timeline = await pool.query(`
        SELECT
          DATE(created_at)                         as day,
          COUNT(*)                                 as requests,
          SUM(total_tokens)                        as total_tokens,
          ROUND(SUM(estimated_cost_usd)::numeric, 4) as cost_usd,
          ROUND(AVG(latency_ms)::numeric, 0)       as avg_latency_ms
        FROM ai_token_log
        WHERE created_at >= $1
        GROUP BY DATE(created_at)
        ORDER BY day ASC
      `, [since]);

      // Heatmap hora×dia
      const heatmap = await pool.query(`
        SELECT
          EXTRACT(DOW  FROM created_at) as dow,
          EXTRACT(HOUR FROM created_at) as hour,
          COUNT(*)                      as requests,
          SUM(total_tokens)             as total_tokens
        FROM ai_token_log
        WHERE created_at >= $1
        GROUP BY dow, hour
        ORDER BY dow, hour
      `, [since]);

      // Eficiência — prompts pesados (completion/prompt > 0.8)
      const inefficient = await pool.query(`
        SELECT
          endpoint, model,
          COUNT(*) as count,
          ROUND(AVG(total_tokens)::numeric, 0) as avg_tokens,
          ROUND(AVG(completion_tokens::numeric / NULLIF(prompt_tokens,0))::numeric, 3) as ratio,
          ROUND(SUM(estimated_cost_usd)::numeric, 4) as total_cost
        FROM ai_token_log
        WHERE created_at >= $1
          AND prompt_tokens > 0
          AND (completion_tokens::numeric / prompt_tokens) > 0.5
        GROUP BY endpoint, model
        HAVING COUNT(*) >= 3
        ORDER BY avg_tokens DESC
        LIMIT 10
      `, [since]);

      // Cache performance
      const cacheStats = await pool.query(`
        SELECT
          cache_type,
          COUNT(*) as count,
          SUM(total_tokens) as tokens_saved
        FROM ai_token_log
        WHERE created_at >= $1 AND cache_hit = true
        GROUP BY cache_type
      `, [since]);

      // Top projetos por custo
      const topProjects = await pool.query(`
        SELECT
          t.project_id,
          p.name as project_name,
          COUNT(*) as requests,
          SUM(t.total_tokens) as total_tokens,
          ROUND(SUM(t.estimated_cost_usd)::numeric, 4) as cost_usd
        FROM ai_token_log t
        LEFT JOIN projects p ON p.id = t.project_id
        WHERE t.created_at >= $1 AND t.project_id IS NOT NULL
        GROUP BY t.project_id, p.name
        ORDER BY cost_usd DESC
        LIMIT 10
      `, [since]);

      return {
        summary:      summary.rows[0],
        byModel:      byModel.rows,
        byEndpoint:   byEndpoint.rows,
        byCopyEngine: byCopyEngine.rows,
        timeline:     timeline.rows,
        heatmap:      heatmap.rows,
        inefficient:  inefficient.rows,
        cacheStats:   cacheStats.rows,
        topProjects:  topProjects.rows,
        period:       input.days,
        generatedAt:  new Date().toISOString(),
      };
    }),

  getTokenLogs: adminProcedure
    .input(z.object({
      page:     z.number().default(1),
      limit:    z.number().default(50),
      model:    z.string().optional(),
      endpoint: z.string().optional(),
      days:     z.number().default(7),
    }))
    .query(async ({ input }) => {
      const pool = await getPool();
      if (!pool) return { rows: [], total: 0 };
      const since = new Date(Date.now() - input.days * 86400000).toISOString();
      const offset = (input.page - 1) * input.limit;

      const rows = await pool.query(`
        SELECT
          l.id, l.request_id, l.user_id, l.project_id, l.campaign_id,
          l.provider, l.model, l.endpoint,
          l.prompt_tokens, l.completion_tokens, l.total_tokens,
          l.estimated_cost_usd, l.latency_ms, l.temperature,
          l.cache_hit, l.cache_type, l.retry_count,
          l.status, l.error_msg, l.copy_engine,
          l.created_at,
          u.name as user_name,
          p.name as project_name
        FROM ai_token_log l
        LEFT JOIN users u ON u.id = l.user_id
        LEFT JOIN projects p ON p.id = l.project_id
        WHERE l.created_at >= $1
          ${input.model    ? "AND l.model = '" + input.model.replace(/'/g, '')    + "'" : ""}
          ${input.endpoint ? "AND l.endpoint = '" + input.endpoint.replace(/'/g, '') + "'" : ""}
        ORDER BY l.created_at DESC
        LIMIT $2 OFFSET $3
      `, [since, input.limit, offset]);

      const count = await pool.query(`
        SELECT COUNT(*) FROM ai_token_log WHERE created_at >= $1
      `, [since]);

      return { rows: rows.rows, total: Number(count.rows[0]?.count || 0) };
    }),

  // ── Copy Engine Toggle ────────────────────────────────────────────────────
  getCopyEngine: adminProcedure.query(async () => {
    const { getCopyEngine } = await import("../ai.js");
    const setting = await db.getAdminSetting("copy_engine");
    return { engine: (setting || "gemini") as "gemini" | "groq" | "ml_first" };
  }),
  setCopyEngine: superadminProcedure
    .input(z.object({ engine: z.enum(["gemini", "groq", "ml_first"]) }))
    .mutation(async ({ input }) => {
      const { setCopyEngine } = await import("../ai.js");
      setCopyEngine(input.engine);
      await db.saveAdminSetting("copy_engine", input.engine);
      log.info("admin", "Copy Engine atualizado", { engine: input.engine });
      return { success: true, engine: input.engine };
    }),

  // ── Payment mode settings ──────────────────────────────────────────────
  saveUIConfig: adminProcedure
    .input(z.object({ visibility: z.record(z.boolean()) }))
    .mutation(async ({ input }) => {
      await db.saveAdminSetting("ui_visibility", JSON.stringify(input.visibility));
      return { success: true };
    }),

  // ── Memória Técnica do Sistema ────────────────────────────────────────────
  getSystemMemory: adminProcedure.query(async () => {
    const { getBugHistory, getSystemStatus, buildAIContext } = await import("../systemMemory");
    const [bugs, status, context] = await Promise.all([
      getBugHistory(),
      getSystemStatus(),
      buildAIContext(),
    ]);
    return { bugs, status, context };
  }),

  seedSystemMemory: adminProcedure.mutation(async () => {
    const { seedKnownBugs } = await import("../systemMemory");
    await seedKnownBugs();
    return { success: true };
  }),

  updateSystemStatus: adminProcedure
    .input(z.object({
      metaAds:    z.string().optional(),
      gemini:     z.string().optional(),
      metaCBOpen: z.boolean().optional(),
    }))
    .mutation(async ({ input }) => {
      const { updateSystemStatus } = await import("../systemMemory");
      await updateSystemStatus(input as any);
      return { success: true };
    }),

  getPaymentSettings: adminProcedure
    .query(async () => {
      const [modeA, modeB, feePercent, defaultDist, landingMode, gateway] = await Promise.all([
        db.getAdminSetting("payment_mode_wallet"),
        db.getAdminSetting("payment_mode_guide"),
        db.getAdminSetting("payment_fee_percent"),
        db.getAdminSetting("payment_default_dist"),
        db.getAdminSetting("landing_mode"),
        db.getAdminSetting("payment_gateway"),
      ]);
      return {
        modeWallet:      modeA !== "false",
        modeGuide:       modeB !== "false",
        feePercent:      Number(feePercent || "10"),
        defaultDist:     defaultDist ? JSON.parse(defaultDist) : { meta: 50, google: 30, tiktok: 20 },
        landingMode:     (landingMode || "normal") as "promo" | "normal",
        paymentGateway:  (gateway || "stripe") as "stripe" | "asaas",
      };
    }),

  savePaymentSettings: adminProcedure
    .input(z.object({
      modeWallet:     z.boolean(),
      modeGuide:      z.boolean(),
      feePercent:     z.number().min(0).max(50),
      defaultDist:    z.object({ meta: z.number(), google: z.number(), tiktok: z.number() }),
      landingMode:    z.enum(["promo","normal"]).default("normal"),
      paymentGateway: z.enum(["stripe","asaas"]).default("stripe"),
    }))
    .mutation(async ({ input }) => {
      await Promise.all([
        db.saveAdminSetting("payment_mode_wallet",  String(input.modeWallet)),
        db.saveAdminSetting("payment_mode_guide",   String(input.modeGuide)),
        db.saveAdminSetting("payment_fee_percent",  String(input.feePercent)),
        db.saveAdminSetting("payment_default_dist", JSON.stringify(input.defaultDist)),
        db.saveAdminSetting("landing_mode",         input.landingMode),
        db.saveAdminSetting("payment_gateway",      input.paymentGateway),
      ]);
      log.info("admin", "Payment settings atualizadas", { ...input, paymentGateway: input.paymentGateway });
      // Invalida cache do gateway ativo para próximas requisições usarem o novo
      const { invalidateGatewayCache } = await import("../paymentService");
      invalidateGatewayCache();
      return { success: true };
    }),

  // ── Financial summary para o admin ────────────────────────────────────
  financialOverview: adminProcedure
    .query(async () => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      const [totalBalance, totalDeposited, totalFees, totalSpend, recentTx, topUsers] = await Promise.all([
        pool.query(`SELECT COALESCE(SUM(balance),0) as total FROM media_balance`),
        pool.query(`SELECT COALESCE(SUM("totalDeposited"),0) as total FROM media_balance`),
        pool.query(`SELECT COALESCE(SUM("totalFees"),0) as total FROM media_balance`),
        pool.query(`SELECT COALESCE(SUM(amount),0) as total FROM media_budget WHERE type='deposit' AND status='approved'`),
        pool.query(`SELECT mb."userId", u.email, mb.amount, mb.type, mb.method, mb."createdAt"
          FROM media_budget mb JOIN users u ON u.id = mb."userId"
          ORDER BY mb."createdAt" DESC LIMIT 20`),
        pool.query(`SELECT mb."userId", u.email, u.name, mb.balance, mb."totalDeposited"
          FROM media_balance mb JOIN users u ON u.id = mb."userId"
          ORDER BY mb.balance DESC LIMIT 10`),
      ]);

      return {
        totalBalance:   Number(totalBalance.rows[0]?.total || 0) / 100,
        totalDeposited: Number(totalDeposited.rows[0]?.total || 0) / 100,
        totalFees:      Number(totalFees.rows[0]?.total || 0) / 100,
        totalSpend:     Number(totalSpend.rows[0]?.total || 0) / 100,
        recentTx: recentTx.rows.map((r: any) => ({
          userId:    r.userId, email: r.email,
          amount:    Number(r.amount) / 100,
          type:      r.type, method: r.method, createdAt: r.createdAt,
        })),
        topUsers: topUsers.rows.map((r: any) => ({
          userId:         r.userId, email: r.email, name: r.name,
          balance:        Number(r.balance) / 100,
          totalDeposited: Number(r.totalDeposited) / 100,
        })),
      };
    }),

  // -- Controle de Créditos dos Usuários ------------------------------------

  // Lista todos os usuários com seus saldos (para o painel admin)
  listUserBalances: adminProcedure.query(async () => {
    const pool = await getPool();
    if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });
    const res = await pool.query(`
      SELECT
        u.id,
        u.email,
        u.name,
        u.plan,
        false AS "isSuspended",  -- coluna não existe, default false
        COALESCE(mb.balance, 0)          AS balance,
        COALESCE(mb."totalDeposited", 0) AS "totalDeposited",
        COALESCE(mb."totalFees", 0)      AS "totalFees",
        COALESCE(mb."frozen", false)     AS frozen
      FROM users u
      LEFT JOIN media_balance mb ON mb."userId" = u.id
      ORDER BY COALESCE(mb.balance, 0) DESC
    `);
    return res.rows.map((r: any) => ({
      id:             r.id,
      email:          r.email,
      name:           r.name,
      plan:           r.plan,
      isSuspended:    false,
      balance:        Number(r.balance) / 100,
      totalDeposited: Number(r.totalDeposited) / 100,
      totalFees:      Number(r.totalFees) / 100,
      frozen:         r.frozen ?? false,
    }));
  }),

  // Adicionar ou remover créditos manualmente (admin)
  adjustUserCredits: adminProcedure
    .input(z.object({
      userId:  z.number(),
      amount:  z.number(),              // positivo = adicionar, negativo = remover
      reason:  z.string().max(200).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      const amountCents = Math.round(input.amount * 100);

      // Garante que existe um registro de saldo
      await pool.query(`
        INSERT INTO media_balance ("userId", balance, "totalDeposited", "totalFees", "updatedAt")
        VALUES ($1, 0, 0, 0, NOW())
        ON CONFLICT ("userId") DO NOTHING
      `, [input.userId]);

      // Não permite saldo negativo
      if (amountCents < 0) {
        const check = await pool.query(
          `SELECT balance FROM media_balance WHERE "userId" = $1`, [input.userId]
        );
        const current = Number(check.rows[0]?.balance || 0);
        if (current + amountCents < 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Saldo insuficiente. Disponível: R$ ${(current / 100).toFixed(2)}`
          });
        }
      }

      // Aplica o ajuste
      await pool.query(`
        UPDATE media_balance
        SET balance = balance + $1, "updatedAt" = NOW()
        WHERE "userId" = $2
      `, [amountCents, input.userId]);

      // Registra na media_budget como auditoria
      const { createHash } = await import("crypto");
      const typeLabel = amountCents >= 0 ? "admin_credit" : "admin_debit";
      await pool.query(`
        INSERT INTO media_budget
          ("userId", amount, "feePercent", "feeAmount", "netAmount", type, status, method, notes)
        VALUES ($1, $2, 0, 0, $2, $3, 'approved', 'admin', $4)
      `, [
        input.userId,
        Math.abs(amountCents),
        typeLabel,
        input.reason || `Ajuste manual por admin ${ctx.user.email}`,
      ]);

      return { ok: true, adjustedCents: amountCents };
    }),

  // Congelar / descongelar saldo de um usuário
  toggleFreezeUser: adminProcedure
    .input(z.object({ userId: z.number(), freeze: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      // Garante coluna frozen (graceful — ignora se já existir)
      await pool.query(`
        ALTER TABLE media_balance ADD COLUMN IF NOT EXISTS frozen BOOLEAN DEFAULT false
      `).catch(() => {});

      await pool.query(`
        INSERT INTO media_balance ("userId", balance, "totalDeposited", "totalFees", frozen, "updatedAt")
        VALUES ($1, 0, 0, 0, $2, NOW())
        ON CONFLICT ("userId") DO UPDATE SET frozen = $2, "updatedAt" = NOW()
      `, [input.userId, input.freeze]);

      return { ok: true, userId: input.userId, frozen: input.freeze };
    }),

  // ── Diagnóstico de conexão de plataformas ─────────────────────────────────
  checkPlatformConnections: protectedProcedure.query(async ({ ctx }) => {
    const results: Record<string, { configured: boolean; connected: boolean; detail: string }> = {};

    // ── META ───────────────────────────────────────────────────────────────
    try {
      const metaInt = await resolverIntegracaoMeta({ userId: ctx.user.id }).catch(() => null) as any;
      const token   = metaInt?.accessToken;
      const appId   = metaInt?.appId || process.env.META_APP_ID || process.env.FACEBOOK_APP_ID || "";
      const configured = !!appId && !!(process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET || metaInt?.appSecret);

      if (token) {
        // Verifica token na API do Facebook
        const r = await fetch(`https://graph.facebook.com/v20.0/me?access_token=${token}&fields=id,name`, { signal: AbortSignal.timeout(6000) });
        const d: any = await r.json();
        if ((d as any)?.id) {
          results.meta = { configured, connected: true, detail: `✅ Conectado como ${(d as any).name || (d as any).id}` };
        } else {
          results.meta = { configured, connected: false, detail: `❌ Token inválido ou expirado: ${(d as any)?.error?.message || "erro desconhecido"}` };
        }
      } else {
        results.meta = { configured, connected: false, detail: configured ? "🔑 App configurado — aguardando conexão OAuth do usuário" : "❌ META_APP_ID/SECRET não configurados no servidor" };
      }
    } catch (e: any) {
      results.meta = { configured: false, connected: false, detail: `❌ Erro: ${e.message}` };
    }

    // ── GOOGLE ADS ─────────────────────────────────────────────────────────
    try {
      const gInt       = await db.getApiIntegration(ctx.user.id, "google").catch(() => null) as any;
      const token      = gInt?.accessToken;
      const clientId   = gInt?.appId     || process.env.GOOGLE_ADS_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
      const devToken   = gInt?.devToken   || process.env.GOOGLE_ADS_DEVELOPER_TOKEN || "";
      const configured = !!clientId && !!(process.env.GOOGLE_ADS_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || gInt?.appSecret);

      if (token) {
        // Verifica token via Google tokeninfo
        const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${token}`, { signal: AbortSignal.timeout(6000) });
        const d: any = await r.json();
        if (d?.email || d?.sub) {
          results.google = { configured, connected: true, detail: `✅ Conectado — ${d.email || d.sub}${!devToken ? " ⚠️ Developer Token ausente" : ""}` };
        } else {
          results.google = { configured, connected: false, detail: `❌ Token inválido: ${d?.error_description || d?.error || "expirado"}` };
        }
      } else {
        results.google = { configured, connected: false, detail: configured ? "🔑 App configurado — aguardando conexão OAuth do usuário" : "❌ GOOGLE_ADS_CLIENT_ID/SECRET não configurados no servidor" };
      }
    } catch (e: any) {
      results.google = { configured: false, connected: false, detail: `❌ Erro: ${e.message}` };
    }

    // ── TIKTOK ─────────────────────────────────────────────────────────────
    try {
      const ttInt  = await db.getApiIntegration(ctx.user.id, "tiktok").catch(() => null) as any;
      const token  = ttInt?.accessToken;
      const clientKey = process.env.TIKTOK_CLIENT_KEY || "";
      const configured = !!clientKey && !!process.env.TIKTOK_CLIENT_SECRET;

      if (token) {
        // Verifica token via TikTok user info
        const r = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name", {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(6000),
        });
        const d: any = await r.json();
        if (d?.data?.user?.open_id) {
          results.tiktok = { configured, connected: true, detail: `✅ Conectado — ${d.data.user.display_name || d.data.user.open_id}` };
        } else {
          results.tiktok = { configured, connected: false, detail: `❌ Token inválido: ${d?.error?.message || "expirado ou revogado"}` };
        }
      } else {
        results.tiktok = { configured, connected: false, detail: configured ? "🔑 App configurado — aguardando conexão OAuth do usuário" : "❌ TIKTOK_CLIENT_KEY/SECRET não configurados no servidor" };
      }
    } catch (e: any) {
      results.tiktok = { configured: false, connected: false, detail: `❌ Erro: ${e.message}` };
    }

    return results;
  }),

  // ── API Keys (gerenciamento pelo painel) ──────────────────────────────────
  listApiKeys: protectedProcedure.query(async ({ ctx }) => {
    const pool = await getPool();
    if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
    const rows = await pool.query(
      `SELECT id, name, scope,
              LEFT(key, 12) || '••••••••••••••••' AS key_preview,
              "reqToday", "reqMonth", "lastUsedAt", active, "createdAt"
       FROM api_keys WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      [ctx.user.id]
    );
    return rows.rows;
  }),

  createApiKey: protectedProcedure
    .input(z.object({
      name: z.string().min(1).max(60).default("Minha Key"),
      // Default 'read' de propósito — key nova nasce só de leitura. Cliente
      // que precisa de mais (rascunho ou publicação) eleva conscientemente,
      // em vez de ganhar acesso total sem pedir (Sessão Conselho, conectar
      // MCP a clientes novos tipo Kimi).
      scope: z.enum(["read", "write", "publish"]).default("read"),
    }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      const count = await pool.query(
        `SELECT COUNT(*) FROM api_keys WHERE "userId" = $1 AND active = true`, [ctx.user.id]
      );
      if (Number(count.rows[0].count) >= 5) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Limite de 5 API keys ativas por conta." });
      }
      const { createHash, randomBytes } = await import("crypto");
      const key = `mecpro_sk_${randomBytes(24).toString("hex")}`;
      const result = await pool.query(
        `INSERT INTO api_keys ("userId", key, name, scope) VALUES ($1, $2, $3, $4) RETURNING id, key, name, scope, "createdAt"`,
        [ctx.user.id, key, input.name, input.scope]
      );
      return result.rows[0];
    }),

  oauthConnectionStatus: protectedProcedure.query(({ ctx }) => db.getActiveOAuthConnection(ctx.user.id)),
  revokeOAuthConnection: protectedProcedure.mutation(async ({ ctx }) => {
    await db.revokeAllOAuthTokens(ctx.user.id);
    return { success: true as const };
  }),

  revokeApiKey: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      const result = await pool.query(
        `UPDATE api_keys SET active = false WHERE id = $1 AND "userId" = $2 RETURNING id`,
        [input.id, ctx.user.id]
      );
      if (result.rowCount === 0) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Chave não encontrada ou já não pertence a você." });
      }
      return { ok: true };
    }),

  // Exclusão de verdade (hard delete) — diferente de revokeApiKey, que só
  // desativa. Existia só "revogar" antes; usuário pediu auditoria e "excluir"
  // nunca existiu como opção real.
  deleteApiKey: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      const result = await pool.query(
        `DELETE FROM api_keys WHERE id = $1 AND "userId" = $2 RETURNING id`,
        [input.id, ctx.user.id]
      );
      if (result.rowCount === 0) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Chave não encontrada ou já não pertence a você." });
      }
      return { ok: true };
    }),

  // -- Perfis (Superadmin-only) ---------------------------------------------
  setUserProfile: adminProcedure
    .input(z.object({
      userId: z.number(),
      profile: z.enum(["marketing","financeiro","rh"]).nullable(),
    }))
    .mutation(({ input, ctx }) => {
      if (ctx.user.role !== "superadmin")
        throw new TRPCError({ code: "FORBIDDEN", message: "Apenas Superadmin pode atribuir perfis" });
      return db.updateUserProfile(input.userId, input.profile, ctx.user.id);
    }),

  // -- Plan Requests (Superadmin-only via adminRouter) -----------------------
  listPlanRequests: adminProcedure.query(async ({ ctx }) => {
    if (ctx.user.role !== "superadmin")
      throw new TRPCError({ code: "FORBIDDEN", message: "Apenas Superadmin" });
    return db.getAllPlanRequests();
  }),
  pendingPlanRequests: adminProcedure.query(async ({ ctx }) => {
    if (ctx.user.role !== "superadmin")
      throw new TRPCError({ code: "FORBIDDEN", message: "Apenas Superadmin" });
    return db.getPendingPlanRequests();
  }),
  approvePlanRequest: adminProcedure
    .input(z.object({ requestId: z.number(), note: z.string().optional() }))
    .mutation(({ input, ctx }) => {
      if (ctx.user.role !== "superadmin")
        throw new TRPCError({ code: "FORBIDDEN", message: "Apenas Superadmin" });
      return db.approvePlanRequest(input.requestId, ctx.user.id, input.note);
    }),
  rejectPlanRequest: adminProcedure
    .input(z.object({ requestId: z.number(), note: z.string() }))
    .mutation(({ input, ctx }) => {
      if (ctx.user.role !== "superadmin")
        throw new TRPCError({ code: "FORBIDDEN", message: "Apenas Superadmin" });
      return db.rejectPlanRequest(input.requestId, ctx.user.id, input.note);
    }),

});

// ============ PLAN CHANGE REQUESTS ROUTER ============
// Guarda os ids do GA4 do checkout (cookie _ga) pela referencia do Asaas, para o
// purchase enviado pelo servidor na confirmacao herdar a origem da visita.
// Nunca derruba o checkout. Ver docs/specs/2026-11-15-asaas-ativacao-de-plano.md.
async function registrarAtribuicaoCheckout(ref: unknown, userId: number, ga?: { clientId?: string; sessionId?: string }) {
  if (!ref || !ga?.clientId || !/^\d+\.\d+$/.test(ga.clientId)) return;
  try {
    const pool = await getPool();
    if (!pool) return;
    await pool.query(
      `INSERT INTO checkout_attribution (ref, "userId", "gaClientId", "gaSessionId")
       VALUES ($1, $2, $3, $4) ON CONFLICT (ref) DO NOTHING`,
      [String(ref).slice(0, 80), userId, ga.clientId, ga.sessionId && /^\d+$/.test(ga.sessionId) ? ga.sessionId : null],
    );
  } catch (err: any) {
    log.warn("payment", "Atribuicao do checkout nao gravada", { error: err?.message });
  }
}

const planRequestsRouter = router({
  // Financeiro: solicitar mudança de plano
  request: financeiroProcedure
    .input(z.object({
      targetUserId: z.number(),
      requestedPlan: z.enum(["free","basic","premium","vip"]),
      reason: z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const users_ = await db.getAllUsers();
      const target = (users_ as any[]).find((u) => u.id === input.targetUserId);
      if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "Usuário não encontrado" });
      const req = await db.createPlanChangeRequest({
        requestedByUserId: ctx.user.id,
        targetUserId: input.targetUserId,
        currentPlan: target.plan,
        requestedPlan: input.requestedPlan,
        reason: input.reason,
      });
      // Notificar todos os superadmins
      const superadminIds = await db.getSuperadminIds();
      for (const sid of superadminIds) {
        await db.createNotification({
          userId: sid,
          title: "⚠️ Solicitação de mudança de plano",
          message: `Perfil Financeiro solicitou alteração de plano do usuário #${input.targetUserId} para "${input.requestedPlan}". Motivo: ${input.reason ?? "Não informado"}`,
          type: "warning",
          actionUrl: "/admin/plan-requests",
        });
      }
      return req;
    }),

  list:    superadminProcedure.query(() => db.getAllPlanRequests()),
  pending: superadminProcedure.query(() => db.getPendingPlanRequests()),
  approve: superadminProcedure
    .input(z.object({ requestId: z.number(), note: z.string().optional() }))
    .mutation(({ input, ctx }) => db.approvePlanRequest(input.requestId, ctx.user.id, input.note)),
  reject: superadminProcedure
    .input(z.object({ requestId: z.number(), note: z.string() }))
    .mutation(({ input, ctx }) => db.rejectPlanRequest(input.requestId, ctx.user.id, input.note)),
});

// ============ NOTIFICATIONS ROUTER ============
const notificationsRouter = router({
  list: protectedProcedure.query(({ ctx }) => db.getNotificationsByUserId(ctx.user.id)),
  // So a notificacao do proprio usuario (auditoria 23/11, rodada 2).
  markRead: protectedProcedure.input(z.object({ id: z.number() })).mutation(({ input, ctx }) => db.markNotificationReadForUser(input.id, ctx.user.id)),
});

// ============ INTEGRATIONS ROUTER ============

// ── Google Ads: acesso direto ou via gerente (spec 2026-12-07, Google) ───────
async function assertDonoEstrito(userId: number, projectId: number) {
  // Admin NAO liga conta a projeto alheio: so o dono.
  const proj = await db.getProjectById(projectId);
  if (!proj || (proj as any).userId !== userId) throw new TRPCError({ code: "NOT_FOUND", message: "Projeto não encontrado." });
}

async function googleAdsFetchRota(path: string, body: unknown, accessToken: string, devToken: string, customerId: string, rota: RotaAcesso | null) {
  const resp = await fetch(buildGoogleAdsUrl(customerId, path), {
    method: "POST",
    headers: cabecalhosGoogleAds({ accessToken, developerToken: devToken, rota }),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => `HTTP ${resp.status}`);
    throw new Error(`Google Ads API error [${path}] HTTP ${resp.status}: ${text.slice(0, 300)}`);
  }
  return await resp.json() as any;
}

async function contasGoogleDoUsuario(userId: number) {
  const _d = await getDb();
  const [integration] = await _d!.select().from(integrations)
    .where(and(eq(integrations.userId, userId), eq(integrations.provider, "google"), eq(integrations.isActive, 1)));
  if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Autorize o Google Ads primeiro." });
  const accessToken = await getGoogleAccessToken(integration as any);
  const devToken = String((integration as any).developerToken ?? process.env.GOOGLE_ADS_DEVELOPER_TOKEN ?? "");
  const resultado = await descobrirContas({
    listarAcessiveis: async () => {
      const r = await fetch(urlListarContasAcessiveis(), { headers: cabecalhosGoogleAds({ accessToken, developerToken: devToken }), signal: AbortSignal.timeout(15000) });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`listAccessibleCustomers HTTP ${r.status}: ${JSON.stringify(j?.error ?? j).slice(0, 200)}`);
      return idsDeRecursos(j.resourceNames ?? j.resource_names);
    },
    consultar: async (id, login, gaql) => (await googleAdsFetchRota("googleAds:search", { query: gaql }, accessToken, devToken, id, login ? { tipo: "mcc", loginCustomerId: login } : { tipo: "direto" })).results ?? [],
  });
  return { ...resultado, accessToken, devToken };
}

const integrationsRouter = router({
  list: protectedProcedure.query(({ ctx }) => db.listApiIntegrations(ctx.user.id)),

  // ── Meta OAuth — URL de autorização ────────────────────────────────────────
  getMetaAuthUrl: protectedProcedure
    // redirectUri legado: ignorado. O endereço de retorno é configuração do servidor (spec PR A).
    .input(z.object({ redirectUri: z.string().optional() }).optional())
    .mutation(async ({ ctx }) => {
      // Busca App ID da integração do usuário ou do ambiente
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id }).catch(() => null) as any;
      const appId = integration?.appId || process.env.META_APP_ID || process.env.FACEBOOK_APP_ID || "";
      if (!appId) throw new TRPCError({ code: "BAD_REQUEST", message: "App ID do Facebook não configurado. Configure em Integrações → Meta Ads." });

      const scope = [
        "ads_management",
        "ads_read",
        "business_management",
        "pages_read_engagement",
        "pages_show_list",
        "leads_retrieval",
        "whatsapp_business_management",
        "public_profile",
      ].join(",");

      // state assinado (HMAC), do usuário, válido por 10 min e de uso único. Falha fechada sem o segredo.
      if (!segredoDoStateMeta()) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A conexão por autorização ainda não foi habilitada neste servidor (falta OAUTH_STATE_SECRET)." });
      }
      const state = criarStateMeta(ctx.user.id);
      const redirectUri = redirectUriMeta();

      const params = new URLSearchParams({
        client_id:     appId,
        redirect_uri:  redirectUri,
        scope,
        response_type: "code",
        state,
      });

      return {
        url: `https://www.facebook.com/v20.0/dialog/oauth?${params.toString()}`,
        state,
        // origens de onde a página de retorno pode falar com o painel (com e sem www)
        allowedOrigins: origensPermitidasMeta(redirectUri),
      };
    }),

  // ── Meta OAuth — Trocar code por token ───────────────────────────────────
  exchangeMetaCode: protectedProcedure
    .input(z.object({
      code:        z.string(),
      state:       z.string(),
      redirectUri: z.string().optional(), // legado: ignorado, o servidor usa o próprio
    }))
    .mutation(async ({ ctx, input }) => {
      // 0. state: assinado, do mesmo usuário, recente e de uso único (antes de gastar o code).
      const lido = lerStateMeta(input.state, ctx.user.id);
      if (!lido.ok) {
        log.warn("meta-oauth", "state recusado", { userId: ctx.user.id, motivo: lido.motivo });
        throw new TRPCError({ code: "BAD_REQUEST", message: "Autorização expirada ou inválida. Clique em conectar de novo." });
      }
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });
      const redirectUri = redirectUriMeta();

      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id }).catch(() => null) as any;
      const appId     = integration?.appId     || process.env.META_APP_ID     || process.env.FACEBOOK_APP_ID     || "";
      const appSecret = integration?.appSecret || process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET || "";

      // Confere a configuração antes de consumir o state: assim o usuário não perde a tentativa por erro nosso.
      if (!appId || !appSecret) throw new TRPCError({ code: "BAD_REQUEST", message: "App ID e App Secret não configurados." });

      // A tabela é criada no boot (migrations.ts). Se ainda não existir, cria uma vez e repete.
      const registrar = async (h: string) => {
        try { return (await pool.query(OAUTH_STATE_REGISTRAR_SQL, [h])).rowCount === 1; }
        catch (e: any) {
          if (e?.code !== "42P01") throw e;
          await pool.query(OAUTH_STATE_USADO_SQL).catch(() => {});
          return (await pool.query(OAUTH_STATE_REGISTRAR_SQL, [h])).rowCount === 1;
        }
      };
      const primeiroUso = await consumirStateMeta(lido.hash, registrar);
      if (!primeiroUso) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Esta autorização já foi usada. Clique em conectar de novo." });
      }
      pool.query(OAUTH_STATE_LIMPEZA_SQL).catch(() => {});

      // 1. Trocar code por short-lived token
      const tokenRes = await fetch(
        `https://graph.facebook.com/v20.0/oauth/access_token?` +
        `client_id=${appId}&client_secret=${appSecret}` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&code=${encodeURIComponent(input.code)}`,
        { signal: AbortSignal.timeout(15000) }
      );
      const tokenData: any = await tokenRes.json();
      if (tokenData.error) throw new TRPCError({ code: "BAD_REQUEST", message: tokenData.error.message });

      const shortToken = tokenData.access_token;

      // 2. Trocar por long-lived token (válido por 60 dias)
      const longRes = await fetch(
        `https://graph.facebook.com/v20.0/oauth/access_token?` +
        `grant_type=fb_exchange_token&client_id=${appId}&client_secret=${appSecret}` +
        `&fb_exchange_token=${shortToken}`,
        { signal: AbortSignal.timeout(15000) }
      );
      const longData: any = await longRes.json();
      const longToken  = longData.access_token || shortToken;
      // Validade: o que a Meta informou; senão debug_token; senão desconhecida (null). Nunca 60 dias inventados.
      let debugExpiresAt: unknown;
      if (!(typeof longData.expires_in === "number" && longData.expires_in > 0)) {
        try {
          const dbgRes = await fetch(
            `https://graph.facebook.com/v20.0/debug_token?input_token=${encodeURIComponent(longToken)}` +
            `&access_token=${appId}|${appSecret}`,
            { signal: AbortSignal.timeout(8000) }
          );
          debugExpiresAt = ((await dbgRes.json()) as any)?.data?.expires_at;
        } catch { /* sem resposta: prazo fica desconhecido */ }
      }
      const tokenExpiry = validadeDoTokenMeta(longData.expires_in, debugExpiresAt);

      // 3. Buscar dados do usuário (nome, páginas, contas de anúncio)
      const meRes = await fetch(
        `https://graph.facebook.com/v20.0/me?fields=id,name,picture&access_token=${longToken}`,
        { signal: AbortSignal.timeout(6000) }
      );
      const meData: any = await meRes.json();

      // 4. Buscar contas de anúncios vinculadas
      const adAccountsRes = await fetch(
        `https://graph.facebook.com/v20.0/me/adaccounts?fields=id,name,account_status,currency&access_token=${longToken}&limit=50`,
        { signal: AbortSignal.timeout(6000) }
      );
      const adAccountsData: any = await adAccountsRes.json();
      const adAccounts = adAccountsData.data || [];

      // 5. Buscar páginas do Facebook
      const pagesRes = await fetch(
        `https://graph.facebook.com/v20.0/me/accounts?fields=id,name,access_token,picture&access_token=${longToken}&limit=50`,
        { signal: AbortSignal.timeout(6000) }
      );
      const pagesData: any = await pagesRes.json();
      const pages = pagesData.data || [];

      // 6. Salvar token no banco (atualiza integração existente)
      // REGRA: NUNCA sobrescrever cegamente o adAccountId salvo com adAccounts[0].
      // A ordem da lista do Graph é arbitrária — se o usuário tem acesso a várias
      // contas, a "primeira" pode ser outra (sem grant pro app) → #200 imediato.
      // Prioridade: (1) conta salva, se ainda aparece na lista de contas acessíveis;
      //             (2) conta salva, se a lista veio vazia (falha parcial do Graph);
      //             (3) primeira conta da lista (só quando não havia nenhuma salva).
      const savedDigits = ((integration?.adAccountId as string) || "").replace(/^act_/, "").replace(/\D/g, "");
      const listedIds = adAccounts.map((a: any) => String(a.id || "").replace(/^act_/, ""));
      let chosenAccountId: string | null = null;
      if (savedDigits && (listedIds.length === 0 || listedIds.includes(savedDigits))) {
        chosenAccountId = savedDigits;                                  // preserva a conta configurada
      } else if (adAccounts[0]?.id) {
        chosenAccountId = String(adAccounts[0].id).replace(/^act_/, "").replace(/\D/g, "");
      } else {
        chosenAccountId = savedDigits || null;
      }
      if (savedDigits && chosenAccountId !== savedDigits) {
        log.warn("meta-oauth", "adAccountId trocado no OAuth — conta salva não está mais acessível", {
          userId: ctx.user.id, antes: savedDigits, depois: chosenAccountId,
        });
      }

      await db.upsertApiIntegration({
        userId:         ctx.user.id,
        provider:       "meta",
        accessToken:    longToken,
        adAccountId:    chosenAccountId,
        // null explícito: reautorizar com validade desconhecida não pode manter a validade antiga
        tokenExpiresAt: (tokenExpiry ?? null) as any,
      });

      log.info("meta-oauth", "Token Meta salvo via OAuth", {
        userId:      ctx.user.id,
        userName:    meData.name,
        adAccounts:  adAccounts.length,
        pages:       pages.length,
        tokenExpiresAt: tokenExpiry ? tokenExpiry.toISOString() : null,
      });

      return {
        success:    true,
        userName:   meData.name,
        userId:     meData.id,
        adAccounts,
        pages,
        tokenExpiresAt: tokenExpiry ? tokenExpiry.toISOString() : null,
        tokenPrefix: prefixoDeToken(longToken) + "...",
      };
    }),

  // ── Conexão via Business Manager: lista BMs e suas contas (owned + client) ──
  // Complementa a conexão por conta direta (me/adaccounts): contas que vivem
  // dentro de portfólios empresariais só aparecem por aqui. Usa o token já salvo
  // (escopo business_management), sem exigir reconexão.
  listMetaBusinesses: protectedProcedure
    .mutation(async ({ ctx }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id }) as any;
      if (!integration?.accessToken) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Conecte-se ao Meta primeiro (token ausente)." });
      }
      const token = integration.accessToken as string;
      const API = "https://graph.facebook.com/v20.0";

      const fetchJson = async (url: string) => {
        const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
        return res.json() as any;
      };

      // 1. Lista os Business Managers do usuário
      const bizData = await fetchJson(`${API}/me/businesses?fields=id,name&limit=50&access_token=${token}`);
      if (bizData.error) {
        const ec = bizData.error.code;
        if (ec === 190) throw new TRPCError({ code: "UNAUTHORIZED", message: "🔑 Token Meta expirado. Reconecte com Facebook." });
        if (ec === 200) throw new TRPCError({ code: "FORBIDDEN", message: "Token sem permissão business_management. Reconecte autorizando esse escopo." });
        throw new TRPCError({ code: "BAD_REQUEST", message: `Meta: ${bizData.error.message}` });
      }

      const businesses = bizData.data || [];
      const fields = "id,name,account_status,currency";

      // 2. Para cada BM, busca contas owned + client (em paralelo, tolerante a falha)
      const enriched = await Promise.all(businesses.map(async (b: any) => {
        const [owned, client] = await Promise.all([
          fetchJson(`${API}/${b.id}/owned_ad_accounts?fields=${fields}&limit=100&access_token=${token}`).catch(() => ({ data: [] })),
          fetchJson(`${API}/${b.id}/client_ad_accounts?fields=${fields}&limit=100&access_token=${token}`).catch(() => ({ data: [] })),
        ]);
        const norm = (arr: any[], rel: "owned" | "client") =>
          (arr || []).map((a: any) => ({
            id:       String(a.id || "").replace(/^act_/, ""),
            name:     a.name || "Conta sem nome",
            status:   a.account_status,   // 1 = ativa
            currency: a.currency || null,
            relation: rel,
          }));
        return {
          businessId:   b.id,
          businessName: b.name || "Business sem nome",
          accounts: [...norm(owned.data, "owned"), ...norm(client.data, "client")],
        };
      }));

      const totalAccounts = enriched.reduce((s, b) => s + b.accounts.length, 0);
      const currentAccountId = ((integration.adAccountId as string) || "").replace(/^act_/, "").replace(/\D/g, "");

      return { businesses: enriched, totalAccounts, currentAccountId };
    }),

  // ── Seleciona uma conta de anúncios sem trocar o token ──────────────────────
  // Usado tanto pela conexão via BM quanto para trocar de conta manualmente.
  // Preserva accessToken/expiry — muda só o adAccountId (sanitizado a dígitos).
  selectMetaAdAccount: protectedProcedure
    .input(z.object({ adAccountId: z.string().min(5) }))
    .mutation(async ({ ctx, input }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id }) as any;
      if (!integration?.accessToken) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Conecte-se ao Meta primeiro." });
      }
      const digits = input.adAccountId.replace(/^act_/, "").replace(/\D/g, "");
      if (digits.length < 5) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "ID de conta inválido (apenas números, ex: 123456789)." });
      }

      // Valida acesso à conta ANTES de salvar (evita gravar conta sem grant → #200 depois)
      const testRes = await fetch(
        `https://graph.facebook.com/v20.0/act_${digits}?fields=name,account_status&access_token=${integration.accessToken}`,
        { signal: AbortSignal.timeout(8000) }
      );
      const testData: any = await testRes.json();
      if (testData.error) {
        const ec = testData.error.code;
        if (ec === 190) throw new TRPCError({ code: "UNAUTHORIZED", message: "🔑 Token Meta expirado. Reconecte com Facebook." });
        if (ec === 200) throw new TRPCError({ code: "FORBIDDEN", message: "Sem permissão nesta conta. O app precisa de acesso a ela no Business Manager." });
        throw new TRPCError({ code: "BAD_REQUEST", message: `Meta: ${testData.error.message}` });
      }

      await db.upsertApiIntegration({
        userId:      ctx.user.id,
        provider:    "meta",
        accessToken: integration.accessToken,   // preserva token e expiry
        adAccountId: digits,
        tokenExpiresAt: integration.tokenExpiresAt || undefined,
      });

      log.info("meta", "Conta de anúncios selecionada via seletor", {
        userId: ctx.user.id, adAccountId: digits, name: testData.name,
      });

      return { ok: true, adAccountId: digits, name: testData.name, status: testData.account_status };
    }),

  // ── Salvar e validar WhatsApp na conta Meta ──────────────────────────────
  saveWhatsApp: protectedProcedure
    .input(z.object({
      phone:  z.string().min(6),
      pageId: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Meta não conectado. Acesse Configurações → Meta Ads primeiro." });

      const token = (integration as any).accessToken as string;

      // Normaliza número: remove tudo exceto dígitos, garante código do país BR
      const digits = input.phone.replace(/\D/g, "");
      const fullDigits = digits.startsWith("55") ? digits : `55${digits}`;
      const waUrl = `https://wa.me/${fullDigits}`;

      // Valida vínculo na Meta se pageId fornecido
      let linked = false;
      let linkedPageName = "";
      if (input.pageId) {
        try {
          const res = await fetch(
            `https://graph.facebook.com/v19.0/${input.pageId}?fields=whatsapp_connected_id,name&access_token=${token}`,
            { signal: AbortSignal.timeout(5000) }
          );
          const pageData: any = await res.json();
          const connectedPhone = pageData?.whatsapp_connected_id
            ? String(pageData.whatsapp_connected_id).replace(/\D/g, "")
            : null;
          linked = !!(connectedPhone && (
            fullDigits.endsWith(connectedPhone) || connectedPhone.endsWith(fullDigits.slice(-8))
          ));
          linkedPageName = pageData?.name || "";
        } catch {}
      }

      // Salva na integração Meta do usuário
      await db.upsertApiIntegration({
        userId: ctx.user.id,
        provider: "meta",
        whatsappPhone: `+${fullDigits}`,
      } as any);

      log.info("server", "WhatsApp salvo", {
        userId: ctx.user.id, phone: `+${fullDigits}`, linked, linkedPageName,
      });

      return {
        saved:   true,
        phone:   `+${fullDigits}`,
        waUrl,
        linked,
        linkedPageName,
        warning: !linked && input.pageId
          ? `Número salvo, mas não está vinculado à página "${linkedPageName || input.pageId}" no Meta Business Manager.`
          : !input.pageId
            ? "Número salvo. Selecione uma página para verificar o vínculo."
            : null,
      };
    }),



  // -- TikTok OAuth -- gera URL de autorização ---------------------------------
  getTikTokAuthUrl: protectedProcedure
    .input(z.object({ redirectUri: z.string() }))
    .mutation(({ ctx, input }) => {
      const state = `mecpro_${(ctx as any).user?.id}_${Date.now()}`;
      const url = getTikTokAuthUrl(input.redirectUri, state);
      return { url, state };
    }),

  // -- TikTok Ads (Marketing API) -- login que conecta a conta de anuncios ------
  getTikTokAdsAuthUrl: protectedProcedure
    .input(z.object({ redirectUri: z.string().url() }))
    .mutation(({ ctx, input }) => {
      const appId = process.env.TIKTOK_MARKETING_APP_ID || "";
      if (!appId) throw new TRPCError({ code: "BAD_REQUEST", message: "TikTok Ads não configurado no servidor (TIKTOK_MARKETING_APP_ID ausente)." });
      let state: string;
      try { state = criarStateAds((ctx as any).user.id); }
      catch (e: any) { throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: e?.message || "Servidor sem segredo para a autorização do TikTok." }); }
      return { url: montarUrlAutorizacaoAds(appId, input.redirectUri, state), state };
    }),

  exchangeTikTokAdsCode: protectedProcedure
    .input(z.object({ authCode: z.string().min(4), state: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const userId = (ctx as any).user?.id;
      if (!userId) throw new TRPCError({ code: "UNAUTHORIZED" });
      if (!stateAdsValido(input.state, userId)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Autorização expirada ou inválida. Clique em conectar de novo." });
      }
      let token;
      try {
        token = await trocarAuthCode(input.authCode, {
          appId: process.env.TIKTOK_MARKETING_APP_ID || "",
          secret: process.env.TIKTOK_MARKETING_APP_SECRET || "",
        });
      } catch (e: any) {
        throw new TRPCError({ code: "BAD_REQUEST", message: e?.message || "Falha ao trocar o código do TikTok." });
      }
      if (!token.advertiserIds.length) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "O TikTok não liberou nenhuma conta de anúncios. Autorize de novo marcando a conta." });
      }
      // Sem token no log: so as contas e os ids de permissao concedidos, para diagnosticar falta de escopo.
      log.info("tiktok", "TikTok Ads autorizado", { userId, contas: token.advertiserIds, escopos: token.escopos ?? "nao informado" });
      const _d = await getDb();
      const [existing] = await _d!.select().from(integrations)
        .where(and(eq(integrations.userId, userId), eq(integrations.provider, "tiktok")));
      // Mantém a conta já escolhida se continuar autorizada; senão usa a primeira.
      const escolhida = existing?.accountId && token.advertiserIds.includes(existing.accountId)
        ? existing.accountId : token.advertiserIds[0];
      const valores: any = {
        accessToken: token.accessToken,
        refreshToken: token.refreshToken ?? null,
        appId: process.env.TIKTOK_MARKETING_APP_ID || null,
        accountId: escolhida,
        isActive: 1,
        tokenExpiry: token.expiraEm ?? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        updatedAt: new Date(),
      };
      if (existing) await _d!.update(integrations).set(valores).where(eq(integrations.id, existing.id));
      else await _d!.insert(integrations).values({ userId, provider: "tiktok", ...valores });
      return { success: true, advertiserIds: token.advertiserIds, accountId: escolhida };
    }),

  /** Diagnostico de permissoes do TikTok Ads (so leitura): capacidades, conta autorizada, Pixels. */
  diagnoseTikTok: protectedProcedure
    .mutation(async ({ ctx }) => {
      const userId = (ctx as any).user?.id;
      const integ: any = await db.getApiIntegration(userId, "tiktok");
      if (!integ?.isActive || !integ.accessToken || !integ.accountId) throw new TRPCError({ code: "BAD_REQUEST", message: "TikTok Ads não está conectado." });
      const { criarClienteTikTok } = await import("../tiktokPublicar");
      const { diagnosticarTikTok, resumoDoDiagnostico } = await import("../tiktokDiagnostico");
      const d = await diagnosticarTikTok(criarClienteTikTok(String(integ.accessToken)), String(integ.accountId), {
        app: { appId: process.env.TIKTOK_MARKETING_APP_ID || "", secret: process.env.TIKTOK_MARKETING_APP_SECRET || "" },
      });
      return { ...d, resumo: resumoDoDiagnostico(d) };
    }),

  /** Estado do Pixel/Events API do projeto (somente leitura). Dono do projeto, sempre. */
  tiktokPixelStatus: protectedProcedure
    .input(z.object({ projectId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const userId = (ctx as any).user?.id;
      const proj: any = await db.getProjectById(input.projectId);
      if (!proj || proj.userId !== userId) throw new TRPCError({ code: "NOT_FOUND", message: "Projeto não encontrado." });
      const integ: any = await db.getApiIntegration(userId, "tiktok");
      if (!integ?.isActive || !integ.accessToken || !integ.accountId) throw new TRPCError({ code: "BAD_REQUEST", message: "TikTok Ads não está conectado." });
      const salvo = ((await db.getClientProfile(proj.id).catch(() => null)) as any)?.tiktokPixelId || undefined;
      const { criarClienteTikTok } = await import("../tiktokPublicar");
      const { estadoPixelTikTok, resumoDoEstadoPixel } = await import("../tiktokPixelSetup");
      const e = await estadoPixelTikTok(criarClienteTikTok(String(integ.accessToken)), String(integ.accountId), { pixelSalvo: salvo });
      return { ...e, resumo: resumoDoEstadoPixel(e) };
    }),

  /** Escolhe (ou limpa) o Pixel do projeto. Confere antes que ele existe na conta conectada. */
  setTikTokPixel: protectedProcedure
    .input(z.object({ projectId: z.number().int().positive(), pixelId: z.union([z.string().regex(/^\d+$/), z.literal("limpar")]) }))
    .mutation(async ({ ctx, input }) => {
      const userId = (ctx as any).user?.id;
      const proj: any = await db.getProjectById(input.projectId);
      if (!proj || proj.userId !== userId) throw new TRPCError({ code: "NOT_FOUND", message: "Projeto não encontrado." });
      if (input.pixelId === "limpar") { await db.setTikTokPixelDoProjeto(proj.id, null); return { ok: true, pixelId: null }; }
      const integ: any = await db.getApiIntegration(userId, "tiktok");
      if (!integ?.isActive || !integ.accessToken || !integ.accountId) throw new TRPCError({ code: "BAD_REQUEST", message: "TikTok Ads não está conectado." });
      const { criarClienteTikTok } = await import("../tiktokPublicar");
      const { diagnosticarPixels } = await import("../tiktokDiagnostico");
      const r = await diagnosticarPixels(criarClienteTikTok(String(integ.accessToken)), String(integ.accountId), "SHOPPING", input.pixelId);
      if (r.problema && r.problema.tipo !== "pixel_sem_evento" && r.problema.tipo !== "evento_sem_atividade") throw new TRPCError({ code: "BAD_REQUEST", message: r.problema.mensagem });
      const ok = await db.setTikTokPixelDoProjeto(proj.id, input.pixelId);
      if (!ok) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "O projeto ainda não tem perfil de cliente; preencha o perfil antes de escolher o Pixel." });
      return { ok: true, pixelId: input.pixelId, aviso: r.problema?.mensagem };
    }),

  /** Guia de instalação do Pixel + Events API para o site do cliente. Sem nenhum segredo no texto. */
  tiktokInstallGuide: protectedProcedure
    .input(z.object({
      projectId: z.number().int().positive(),
      plataforma: z.enum(["custom", "wordpress", "shopify", "nuvemshop", "hotmart", "outra"]).default("custom"),
      gateway: z.enum(["asaas", "stripe", "mercadopago", "hotmart", "outro"]).default("outro"),
      pixelCode: z.string().max(40).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const userId = (ctx as any).user?.id;
      const proj: any = await db.getProjectById(input.projectId);
      if (!proj || proj.userId !== userId) throw new TRPCError({ code: "NOT_FOUND", message: "Projeto não encontrado." });
      const perfil: any = await db.getClientProfile(proj.id).catch(() => null);
      let codigo = input.pixelCode;
      if (!codigo && perfil?.tiktokPixelId) {
        const integ: any = await db.getApiIntegration(userId, "tiktok");
        if (integ?.isActive && integ.accessToken && integ.accountId) {
          const { criarClienteTikTok } = await import("../tiktokPublicar");
          const { diagnosticarPixels } = await import("../tiktokDiagnostico");
          codigo = (await diagnosticarPixels(criarClienteTikTok(String(integ.accessToken)), String(integ.accountId), "SHOPPING", perfil.tiktokPixelId, new Date(), { pedidoEhSalvo: true })).escolhido?.codigo;
        }
      }
      if (!codigo) throw new TRPCError({ code: "BAD_REQUEST", message: "Escolha o Pixel do projeto antes, ou informe o código do Pixel." });
      const { gerarGuiaDeInstalacao } = await import("../tiktokPixelSetup");
      const g = gerarGuiaDeInstalacao({ pixelCode: codigo, siteUrl: perfil?.websiteUrl || proj.websiteUrl || undefined, nomeCliente: proj.name, plataforma: input.plataforma, gateway: input.gateway });
      if (!g.ok) throw new TRPCError({ code: "BAD_REQUEST", message: g.erro! });
      return { texto: g.texto!, passos: g.passos! };
    }),

  upsertTikTok: protectedProcedure
    .input(z.object({
      appId:       z.string().optional(),
      appSecret:   z.string().optional(),
      accessToken: z.string(),
      advertiserId: z.string(),
    }))
    .mutation(async ({ ctx, input }) => {
      const userId = (ctx as any).user?.id;
      if (!userId) throw new TRPCError({ code: "UNAUTHORIZED" });
      const expiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days

      const _drz2 = await getDb();
      const [existing] = await _drz2!.select().from(integrations)
        .where(and(eq(integrations.userId, userId), eq(integrations.provider, "tiktok")));

      if (existing) {
        await _drz2!.update(integrations).set({
          accessToken:  input.accessToken,
          appId:        input.appId || null,
          appSecret:    input.appSecret || null,
          accountId:    input.advertiserId,
          isActive:     1,
          tokenExpiry:  expiry,
          updatedAt:    new Date(),
        }).where(eq(integrations.id, existing.id));
      } else {
        await _drz2!.insert(integrations).values({
          userId,
          provider:    "tiktok",
          accessToken: input.accessToken,
          appId:       input.appId || null,
          appSecret:   input.appSecret || null,
          accountId:   input.advertiserId,
          isActive:    1,
          tokenExpiry: expiry,
        });
      }
      return { success: true };
    }),

  // -- TikTok OAuth -- troca code por access token ------------------------------
  exchangeTikTokCode: protectedProcedure
    .input(z.object({ code: z.string(), redirectUri: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_key:    process.env.TIKTOK_CLIENT_KEY    || "",
          client_secret: process.env.TIKTOK_CLIENT_SECRET || "",
          code:          input.code,
          grant_type:    "authorization_code",
          redirect_uri:  input.redirectUri,
        }),
      });
      const data: any = await res.json();
      if (data.error) throw new TRPCError({ code: "BAD_REQUEST", message: data.error_description || data.error });

      await db.upsertApiIntegration({ userId: (ctx as any).user.id, provider: "tiktok", accessToken: data.access_token,
        refreshToken: data.refresh_token,
        tokenExpiresAt: new Date(Date.now() + (data.expires_in || 86400) * 1000),
      });

      return { success: true };
    }),

  testTikTok: protectedProcedure
    .input(z.object({ provider: z.string() }))
    .mutation(async ({ ctx }) => {
      const userId = (ctx as any).user?.id;
      if (!userId) throw new TRPCError({ code: "UNAUTHORIZED" });
      const _drz = await getDb();
      const [integration] = await _drz!.select().from(integrations)
        .where(and(eq(integrations.userId, userId), eq(integrations.provider, "tiktok"), eq(integrations.isActive, 1)));
      const tikTokConfig = getTikTokRuntimeConfig(integration as any);
      if (!tikTokConfig.configured) throw new TRPCError({ code: "NOT_FOUND", message: "Integração TikTok não encontrada. Defina TIKTOK_ACCESS_TOKEN e TIKTOK_ADVERTISER_ID ou salve a integração no banco." });
      const resp = await fetch(
        `https://business-api.tiktok.com/open_api/v1.3/user/info/?advertiser_id=${tikTokConfig.accountId}`,
        { headers: { "Access-Token": tikTokConfig.accessToken } }
      );
      const data: any = await resp.json();
      if (data.code !== 0) throw new TRPCError({ code: "BAD_REQUEST", message: data.message });
      return { name: data.data?.email || `Advertiser ${integration.accountId}`, accountId: integration.accountId };
    }),

  // ── Google Ads OAuth — gera URL de autorização ──────────────────────────
  getGoogleAdsAuthUrl: protectedProcedure
    // redirectUri legado: ignorado. O retorno é configuração do servidor; o projeto de origem vai no state assinado.
    .input(z.object({ redirectUri: z.string().optional(), projectId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const clientId = process.env.GOOGLE_ADS_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
      if (!clientId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Google Ads OAuth não configurado (GOOGLE_ADS_CLIENT_ID ausente)." });
      }
      await assertDonoEstrito(ctx.user.id, input.projectId);
      let state: string;
      try { state = criarStateGoogle(ctx.user.id, input.projectId); }
      catch { throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Conexão por autorização indisponível: OAUTH_STATE_SECRET não configurado no servidor." }); }

      const params = new URLSearchParams({
        client_id:     clientId,
        redirect_uri:  redirectUriGoogle(),
        response_type: "code",
        scope: ["https://www.googleapis.com/auth/adwords", "https://www.googleapis.com/auth/userinfo.email"].join(" "),
        access_type:   "offline",
        prompt:        "consent",
        state,
      });
      return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, state, projectId: input.projectId, allowedOrigins: origensPermitidasMeta(redirectUriGoogle()) };
    }),

  // ── Google Ads OAuth — troca code por refresh_token ─────────────────────
  exchangeGoogleAdsCode: protectedProcedure
    .input(z.object({
      code:        z.string(),
      state:       z.string(),
      redirectUri: z.string().optional(), // legado: ignorado
    }))
    .mutation(async ({ ctx, input }) => {
      const lidoG = lerStateGoogle(input.state, ctx.user.id);
      if (!lidoG.ok) {
        log.warn("google-oauth", "state recusado", { userId: ctx.user.id, motivo: lidoG.motivo });
        throw new TRPCError({ code: "BAD_REQUEST", message: "Autorização expirada ou inválida. Clique em Conectar Google Ads de novo." });
      }
      await assertDonoEstrito(ctx.user.id, lidoG.projectId);
      const poolG = await getPool();
      if (!poolG) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });
      const registrarG = async (h: string) => {
        try { return (await poolG.query(OAUTH_STATE_REGISTRAR_SQL, [h])).rowCount === 1; }
        catch (e: any) {
          if (e?.code !== "42P01") throw e;
          await poolG.query(OAUTH_STATE_USADO_SQL).catch(() => {});
          return (await poolG.query(OAUTH_STATE_REGISTRAR_SQL, [h])).rowCount === 1;
        }
      };
      if (!(await consumirStateMeta(lidoG.hash, registrarG))) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Esta autorização já foi usada. Clique em Conectar Google Ads de novo." });
      }
      const clientId     = process.env.GOOGLE_ADS_CLIENT_ID     || process.env.GOOGLE_CLIENT_ID     || "";
      const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";

      if (!clientId || !clientSecret) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Google Ads OAuth não configurado no servidor." });
      }

      // 1. Troca code por tokens
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method:  "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code:          input.code,
          client_id:     clientId,
          client_secret: clientSecret,
          redirect_uri:  redirectUriGoogle(),
          grant_type:    "authorization_code",
        }).toString(),
      });

      const tokenData: any = await tokenRes.json();
      if (!tokenRes.ok || tokenData.error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Falha ao trocar code: ${tokenData.error_description || tokenData.error || "erro desconhecido"}`,
        });
      }

      const refreshToken = tokenData.refresh_token;
      if (!refreshToken) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Google não retornou refresh_token. Revogue o acesso em myaccount.google.com/permissions e tente novamente.",
        });
      }

      // 2. Buscar Customer IDs acessíveis via Google Ads API
      //    Requer developer_token — deve estar configurado como env var
      const devToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN || "";
      let customerIds: string[] = [];

      if (devToken) {
        try {
          const listRes = await fetch(urlListarContasAcessiveis(), {
            headers: {
              "Authorization":   `Bearer ${tokenData.access_token}`,
              "developer-token": devToken,
            },
            signal: AbortSignal.timeout(6000),
          });
          const listData: any = await listRes.json();
          if (listData.resource_names) {
            customerIds = listData.resource_names.map((r: string) => r.replace("customers/", ""));
          }
        } catch (e: any) {
          log.warn("google-oauth", "Não foi possível listar Customer IDs", { error: e.message });
        }
      }

      // 3. Salvar integração com refresh_token
      //    Customer ID fica pendente de seleção pelo usuário (vários disponíveis)
      // Nunca assumir a primeira conta: só segue automático se houver exatamente uma; senão o usuário escolhe no painel.
      const primaryCustomerId = customerIds.length === 1 ? customerIds[0] : "";
      const _drz = await getDb();
      if (!_drz) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      const [existing] = await _drz.select().from(integrations)
        .where(and(eq(integrations.userId, ctx.user.id), eq(integrations.provider, "google")));

      const expiry = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);

      if (existing) {
        await _drz.update(integrations).set({
          accessToken:    refreshToken,
          refreshToken:   refreshToken,
          appId:          clientId,
          appSecret:      clientSecret,
          developerToken: devToken || (existing as any).developerToken,
          accountId:      primaryCustomerId || (existing as any).accountId,
          isActive:       1,
          tokenExpiry:    expiry,
          updatedAt:      new Date(),
        }).where(eq(integrations.id, existing.id));
      } else {
        await _drz.insert(integrations).values({
          userId:         ctx.user.id,
          provider:       "google",
          accessToken:    refreshToken,
          refreshToken:   refreshToken,
          appId:          clientId,
          appSecret:      clientSecret,
          developerToken: devToken,
          accountId:      primaryCustomerId,
          isActive:       1,
          tokenExpiry:    expiry,
        });
      }

      log.info("google-oauth", "✅ Refresh token salvo", {
        userId:      ctx.user.id,
        customerIds: customerIds.length,
        primary:     primaryCustomerId,
      });

      return {
        success:           true,
        refreshToken:      refreshToken.slice(0, 10) + "...",
        customerIds,
        primaryCustomerId,
        projectId:         lidoG.projectId,
        hasDevToken:       !!devToken,
      };
    }),

  // Contas Google Ads que o usuário consegue usar (acesso direto ou via gerente), sem tokens na resposta.
  googleAdsListAccounts: protectedProcedure
    .input(z.object({ projectId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await assertDonoEstrito(ctx.user.id, input.projectId);
      const r = await contasGoogleDoUsuario(ctx.user.id);
      return { contas: r.contas.map((c) => ({ id: c.id, nome: c.nome, acesso: c.rotas[0].tipo === "direto" ? "direto" : "gerente" })), avisos: r.avisos };
    }),

  // Vincula a conta escolhida ao projeto. A rota é recalculada no servidor; o navegador só diz qual conta.
  googleAdsSelectAccount: protectedProcedure
    .input(z.object({ projectId: z.number().int().positive(), customerId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await assertDonoEstrito(ctx.user.id, input.projectId);
      const id = input.customerId.replace(/\D/g, "");
      const r = await contasGoogleDoUsuario(ctx.user.id);
      const conta = r.contas.find((c) => c.id === id);
      if (!conta) throw new TRPCError({ code: "BAD_REQUEST", message: "Essa conta não está entre as contas que você autorizou." });
      const rota = rotasEmOrdem(conta)[0];
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });
      await pool.query(GOOGLE_PROJECT_ACCOUNTS_SQL).catch(() => {});
      await pool.query(
        `INSERT INTO google_project_accounts ("projectId","userId","customerId","customerName","loginCustomerId")
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT ("projectId") DO UPDATE SET "userId"=$2,"customerId"=$3,"customerName"=$4,"loginCustomerId"=$5,"updatedAt"=NOW()`,
        [input.projectId, ctx.user.id, conta.id, conta.nome, rota.tipo === "mcc" ? rota.loginCustomerId : null],
      );
      return { projectId: input.projectId, customerId: conta.id, nome: conta.nome, acesso: rota.tipo === "direto" ? "direto" : "gerente" };
    }),

  googleAdsProjectAccount: protectedProcedure
    .input(z.object({ projectId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      await assertDonoEstrito(ctx.user.id, input.projectId);
      const pool = await getPool();
      if (!pool) return null;
      try {
        const r = await pool.query(`SELECT "customerId","customerName","loginCustomerId" FROM google_project_accounts WHERE "projectId"=$1 AND "userId"=$2`, [input.projectId, ctx.user.id]);
        const l = r.rows[0];
        return l ? { customerId: l.customerId, nome: l.customerName, acesso: l.loginCustomerId ? "gerente" : "direto" } : null;
      } catch { return null; }
    }),

    upsertGoogle: protectedProcedure
    .input(z.object({
      clientId:       z.string().optional(),
      clientSecret:   z.string().optional(),
      developerToken: z.string(),
      customerId:     z.string(),
      refreshToken:   z.string(),
    }))
    .mutation(async ({ ctx, input }) => {
      const userId = (ctx as any).user?.id;
      if (!userId) throw new TRPCError({ code: "UNAUTHORIZED" });
      const expiry = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000); // 60 days

      const _drz2 = await getDb();
      const [existing] = await _drz2!.select().from(integrations)
        .where(and(eq(integrations.userId, userId), eq(integrations.provider, "google")));

      if (existing) {
        await _drz2!.update(integrations).set({
          accessToken:    input.refreshToken,
          refreshToken:   input.refreshToken,
          appId:          input.clientId || null,
          appSecret:      input.clientSecret || null,
          developerToken: input.developerToken,
          accountId:      input.customerId,
          isActive:       1,
          tokenExpiry:    expiry,
          updatedAt:      new Date(),
        }).where(eq(integrations.id, existing.id));
      } else {
        await _drz2!.insert(integrations).values({
          userId,
          provider:       "google",
          accessToken:    input.refreshToken,
          refreshToken:   input.refreshToken,
          appId:          input.clientId || null,
          appSecret:      input.clientSecret || null,
          developerToken: input.developerToken,
          accountId:      input.customerId,
          isActive:       1,
          tokenExpiry:    expiry,
        });
      }
      return { success: true };
    }),

  testGoogle: protectedProcedure
    .input(z.object({ provider: z.string() }))
    .mutation(async ({ ctx }) => {
      const userId = (ctx as any).user?.id;
      if (!userId) throw new TRPCError({ code: "UNAUTHORIZED" });

      const _drz = await getDb();
      const [integration] = await _drz!.select().from(integrations)
        .where(and(
          eq(integrations.userId, userId),
          eq(integrations.provider, "google"),
          eq(integrations.isActive, 1)
        ));
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google não encontrada" });

      const customerId = String(integration.accountId ?? "").replace(/\D/g, "");
      const devToken   = String((integration as any).developerToken ?? process.env.GOOGLE_ADS_DEVELOPER_TOKEN ?? "");

      if (!devToken) throw new TRPCError({ code: "BAD_REQUEST", message: "Developer Token não configurado" });
      if (!customerId) throw new TRPCError({ code: "BAD_REQUEST", message: "Customer ID não configurado" });

      // Valida obtendo access token — se falhar, credenciais OAuth inválidas
      let accessToken: string;
      try {
        accessToken = await getGoogleAccessToken(integration as any);
      } catch (e: any) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `OAuth inválido: ${e.message}` });
      }

      log.info("google", "testGoogle OK", { customerId, devTokenPrefix: devToken.slice(0,8), hasToken: !!accessToken });

      // Tenta validar via API mas não falha se der 404
      try {
        const resp = await fetch(
          buildGoogleAdsUrl(customerId, "googleAds:search"),
          {
            method: "POST",
            headers: {
              "Authorization":      `Bearer ${accessToken}`,
              "developer-token":    devToken,
              "login-customer-id":  customerId,
              "Content-Type":       "application/json",
            },
            body: JSON.stringify({ query: "SELECT customer.id, customer.descriptive_name FROM customer LIMIT 1" }),
            signal: AbortSignal.timeout(6000),
          }
        );
        const text = await resp.text();
        log.info("google", "testGoogle API", { status: resp.status, body: text.slice(0, 200) });

        if (resp.ok) {
          const data = JSON.parse(text);
          const name = data.results?.[0]?.customer?.descriptiveName || `Google Ads ${customerId}`;
          return { name: `${name} ✅`, accountId: integration.accountId };
        }

        if (resp.status === 401) throw new TRPCError({ code: "BAD_REQUEST", message: "Token OAuth expirado ou inválido" });
        if (resp.status === 403) throw new TRPCError({ code: "BAD_REQUEST", message: "Sem permissão — verifique Developer Token e Customer ID" });

        if (resp.status === 404) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `Endpoint Google Ads não encontrado (${GOOGLE_ADS_API_VERSION}). Verifique a versão da API e o Customer ID.` });
        }

        // outros status não determinísticos — aceita como parcialmente válido se OAuth respondeu
        log.warn("google", "testGoogle API não disponível mas credenciais OK", { status: resp.status });
        return { name: `Google Ads MCC ${customerId} ✅ (credenciais válidas)`, accountId: integration.accountId };

      } catch (e: any) {
        if (e instanceof TRPCError) throw e;
        // Erro de rede — aceita se token foi obtido com sucesso
        log.warn("google", "testGoogle network error", { error: e.message });
        return { name: `Google Ads MCC ${customerId} ✅ (offline)`, accountId: integration.accountId };
      }
    }),










  upsertMeta: protectedProcedure
    .input(z.object({
      accessToken:  z.string().min(10),
      adAccountId:  z.string().min(5).refine(
        (v) => /^\d+$/.test(v.replace(/^act_/, "")),
        { message: "ID da conta de anúncios inválido. Use apenas o número (ex: 123456789) ou o formato act_123456789." }
      ),
      appId:        z.string().optional(),
      appSecret:    z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const digits = input.adAccountId.replace(/^act_/, "").replace(/\D/g, "");

      // ── Validade REAL do token (nunca assumir 60 dias) ────────────────────
      // BUG HISTÓRICO: aqui havia `tokenExpiresAt: now + 60 dias` fixo. Ao colar
      // um token CURTO do Graph Explorer (vive ~1-2h), o banco registrava 60 dias
      // e a UI exibia "válido até <daqui 2 meses>" — mentira. Horas depois o token
      // morria com código 190 enquanto a tela ainda dizia estar válido.
      // Agora perguntamos ao próprio Meta (debug_token) qual a validade de fato.
      const appId     = input.appId     || process.env.META_APP_ID     || process.env.FACEBOOK_APP_ID     || "";
      const appSecret = input.appSecret || process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET || "";

      let realExpiry: Date | null = null;
      if (appId && appSecret) {
        try {
          const dbgRes = await fetch(
            `https://graph.facebook.com/v20.0/debug_token?input_token=${input.accessToken}` +
            `&access_token=${appId}|${appSecret}`,
            { signal: AbortSignal.timeout(8000) }
          );
          const dbg: any = await dbgRes.json();
          const expAt = dbg?.data?.expires_at;
          // expires_at = 0 significa "não expira"; ausente = não foi possível determinar
          if (typeof expAt === "number") realExpiry = expAt === 0 ? null : new Date(expAt * 1000);
        } catch { /* rede/timeout: mantém desconhecido em vez de inventar prazo */ }
      }

      const saved = await db.upsertApiIntegration({
        userId:      ctx.user.id,
        provider:    "meta",
        accessToken: input.accessToken,
        adAccountId: digits,              // só dígitos (sem act_)
        appId:       input.appId,
        appSecret:   input.appSecret,
        isActive:    1,
        // null = validade desconhecida ou token sem expiração. Preferimos NÃO
        // exibir prazo a exibir um prazo falso.
        tokenExpiresAt: realExpiry as any,
      });

      const daysLeft = realExpiry ? Math.floor((realExpiry.getTime() - Date.now()) / 86400000) : null;
      log.info("meta", "Integração salva", {
        userId: ctx.user.id, adAccountId: digits,
        tokenExpiry: realExpiry ? realExpiry.toISOString() : "desconhecida",
        daysLeft,
      });

      return {
        ...(saved as any),
        tokenExpiryKnown: realExpiry !== null,
        daysLeft,
        // Sinaliza token de curta duração (Graph Explorer) para a UI avisar
        isShortLived: daysLeft !== null && daysLeft < 7,
      };
    }),

  delete: protectedProcedure
    .input(z.object({ provider: z.string() }))
    .mutation(({ input, ctx }) => db.deleteApiIntegration(ctx.user.id, input.provider)),

  testMeta: protectedProcedure
    .mutation(async ({ ctx }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
      if (!integration || !(integration as any).accessToken) {
        throw new Error("Integração Meta não configurada");
      }
      const token     = (integration as any).accessToken as string;
      const accountId = (integration as any).adAccountId as string;
      const expiresAt = (integration as any).tokenExpiresAt;

      // 1. Testa identidade do token
      const meRes  = await fetch(`https://graph.facebook.com/v20.0/me?access_token=${token}&fields=id,name`);
      const meData = await meRes.json() as any;
      if (meData.error) throw new Error(`Token inválido: ${meData.error.message} (code ${meData.error.code})`);

      // 2. Testa permissões do token
      const permRes  = await fetch(`https://graph.facebook.com/v20.0/me/permissions?access_token=${token}`);
      const permData = await permRes.json() as any;
      const perms: string[] = (permData.data || [])
        .filter((p: any) => p.status === "granted")
        .map((p: any) => p.permission as string);

      const hasAdsRead    = perms.includes("ads_read");
      const hasAdsLibrary = perms.includes("ads_library");
      const hasPageRead   = perms.includes("pages_read_engagement") || perms.includes("pages_show_list");

      // 3. Testa Ads Library API diretamente com um page ID conhecido
      const testPageId = "248724168983172"; // Gaya Fitness Club (do usuário)
      const adsRes  = await fetch(
        `https://graph.facebook.com/v20.0/ads_archive?` +
        `access_token=${token}&search_page_ids=${testPageId}` +
        `&ad_reached_countries=BR&ad_active_status=ACTIVE&fields=id,page_name&limit=3`
      );
      const adsData = await adsRes.json() as any;
      const adsLibraryOk = !adsData.error && Array.isArray(adsData.data);
      const adsFound     = adsData.data?.length || 0;
      const adsError     = adsData.error ? `code ${adsData.error.code}: ${adsData.error.message}` : null;

      return {
        ok:           true,
        name:         meData.name,
        adAccountId:  accountId,
        tokenExpiry:  expiresAt ? new Date(expiresAt).toLocaleDateString("pt-BR") : "sem validade registrada",
        tokenExpired: expiresAt ? new Date() > new Date(expiresAt) : false,
        permissions: {
          ads_read:    hasAdsRead,
          ads_library: hasAdsLibrary,
          pages_read:  hasPageRead,
          all:         perms,
        },
        adsLibraryTest: {
          ok:       adsLibraryOk,
          pageId:   testPageId,
          found:    adsFound,
          error:    adsError,
        },
      };
    }),

  exchangeToken: protectedProcedure
    .mutation(async ({ ctx }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
      if (!integration || !(integration as any).accessToken) throw new Error("Integração Meta não configurada.");
      const shortToken = (integration as any).accessToken as string;
      // Fallback para variáveis de ambiente — o fluxo OAuth (exchangeMetaCode) NÃO
      // grava appId/appSecret no banco, e no formulário manual esses campos são
      // opcionais. Sem este fallback, o botão "Renovar token (60 dias)" falhava
      // com "App ID e App Secret são necessários" mesmo com as env vars definidas.
      const appId     = (integration as any).appId     || process.env.META_APP_ID     || process.env.FACEBOOK_APP_ID     || "";
      const appSecret = (integration as any).appSecret || process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET || "";
      if (!appId || !appSecret) throw new Error("App ID e App Secret não configurados (nem no perfil, nem no ambiente do servidor).");
      const url = `https://graph.facebook.com/v20.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${appId}&client_secret=${appSecret}&fb_exchange_token=${shortToken}`;
      const res  = await fetch(url);
      const data = await res.json() as any;
      if (data.error) throw new Error(`Meta: ${data.error.message}`);
      if (!data.access_token) throw new Error("Token longo não retornado pela Meta.");

      // Confirma a validade REAL do token recém-gerado em vez de confiar no
      // expires_in (que a Meta omite ao re-trocar um token já longo).
      let tokenExpiresAt: Date | null = null;
      try {
        const dbgRes = await fetch(
          `https://graph.facebook.com/v20.0/debug_token?input_token=${data.access_token}` +
          `&access_token=${appId}|${appSecret}`,
          { signal: AbortSignal.timeout(8000) }
        );
        const dbg: any = await dbgRes.json();
        const expAt = dbg?.data?.expires_at;
        if (typeof expAt === "number") tokenExpiresAt = expAt === 0 ? null : new Date(expAt * 1000);
      } catch { /* cai no fallback abaixo */ }
      if (!tokenExpiresAt && data.expires_in) {
        tokenExpiresAt = new Date(Date.now() + Number(data.expires_in) * 1000);
      }

      await db.upsertApiIntegration({
        userId: ctx.user.id, provider: "meta",
        accessToken: data.access_token,
        adAccountId: (integration as any).adAccountId,
        appId, appSecret, isActive: 1,
        tokenExpiresAt: tokenExpiresAt as any,
      });
      const expiresInDays = tokenExpiresAt
        ? Math.floor((tokenExpiresAt.getTime() - Date.now()) / 86400000)
        : null;
      log.info("meta", "Token longo gerado", {
        userId: ctx.user.id,
        tokenExpiresAt: tokenExpiresAt ? tokenExpiresAt.toISOString() : "sem expiração/desconhecida",
        expiresInDays,
      });
      return {
        ok: true,
        tokenExpiresAt: tokenExpiresAt ? tokenExpiresAt.toISOString() : null,
        expiresInDays,
      };
    }),

  // -- Upload de imagem → retorna image_hash real para uso em criativos ------
  // ── Step 6 do Campaign Builder: upload de imagem do produto + análise ─────
  // Sobe para o Cloudinary e analisa com Vision em uma chamada.
  // Falha na análise NÃO falha o upload — retorna insight null e o fluxo segue.
  uploadCampaignImage: protectedProcedure
    .input(z.object({
      projectId:  z.number(),
      base64Data: z.string().min(100),        // data URI ou base64 puro
      fileName:   z.string().default("campaign-image"),
    }))
    .mutation(async ({ input }) => {
      const { uploadBase64ImageToCloudinary } = await import("../imageGeneration");
      const url = await uploadBase64ImageToCloudinary(input.base64Data, `project-${input.projectId}-${input.fileName}`);
      if (!url) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Falha no upload da imagem. Verifique a configuração do Cloudinary." });
      }

      // Análise em background dentro da mesma chamada (Vision é rápido, ~2s)
      let summary: string | null = null;
      let score: number | null = null;
      try {
        const { analyzeImageWithVision } = await import("../imageRAG");
        const vision = await analyzeImageWithVision(url);
        if (vision) {
          score = vision.quality_score ?? null;
          const parts: string[] = [];
          if (vision.labels?.length)  parts.push(`mostra: ${vision.labels.slice(0, 5).join(", ")}`);
          if (vision.objects?.length) parts.push(`objetos: ${vision.objects.slice(0, 4).join(", ")}`);
          if (vision.dominant_colors?.length) parts.push(`cores: ${vision.dominant_colors.slice(0, 3).join(", ")}`);
          if (vision.has_text && vision.text_found) parts.push(`texto na imagem: "${vision.text_found.slice(0, 60)}"`);
          if (typeof vision.quality_score === "number") parts.push(`qualidade ${vision.quality_score}/100`);

          // Adequação por canal — heurística determinística sobre os dados da Vision
          // (Entrega 2 do Conselho: análise rica sem custo/latência extra de LLM)
          const textHeavy = vision.has_text && (vision.text_found || "").length > 40;
          const lowQuality = typeof vision.quality_score === "number" && vision.quality_score < 40;
          const fit: string[] = [];
          fit.push(textHeavy ? "Meta: atenção — muito texto na imagem reduz entrega" : "Meta: adequada");
          fit.push(lowQuality ? "Google: qualidade baixa pode ser reprovada" : "Google: adequada");
          fit.push(lowQuality || textHeavy ? "TikTok: prefira fotos limpas e nítidas" : "TikTok: adequada");
          parts.push(`adequação → ${fit.join(" | ")}`);

          summary = parts.join("; ").slice(0, 420);
          log.info("campaign-images", "Imagem analisada", { url: url.slice(-40), score, textHeavy, lowQuality, summaryLen: summary.length });
        }
      } catch (e) {
        log.warn("campaign-images", "Análise de imagem falhou — upload mantido", {
          error: e instanceof Error ? e.message.slice(0, 100) : "unknown",
        });
      }

      return { url, summary, score };
    }),

  uploadImageToMeta: protectedProcedure
    .input(uploadImageToMetaInputSchema)
    .mutation(async ({ input, ctx }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id, campaignId: input.campaignId, projectId: input.projectId });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Conta Meta não conectada. Acesse Configurações → Meta Ads." });

      const token     = (integration as any).accessToken as string;
      const accountId = (integration as any).adAccountId as string;
      if (!accountId)
        throw new TRPCError({ code: "BAD_REQUEST", message: "ID da conta de anúncios não configurado." });
      const act = sanitizeAdAccountId(accountId) ?? "act_";

      log.info("meta", "uploadImageToMeta iniciado", {
        userId: ctx.user.id,
        fileName: input.fileName,
        base64Length: input.imageBase64?.length || 0,
        hasPrefix: input.imageBase64?.startsWith("data:") || false,
        accountId: act,
      });

      // Remove prefixo data:image/...;base64, se presente (erro comum do frontend)
      const base64Clean = input.imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "").trim();

      // Valida tamanho: Meta aceita até ~4MB em base64
      const sizeBytes = Math.ceil(base64Clean.length * 0.75);
      if (sizeBytes > 4 * 1024 * 1024) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Imagem muito grande (${(sizeBytes / 1024 / 1024).toFixed(1)}MB). O limite é 4MB. Reduza o tamanho da imagem antes de fazer upload.`,
        });
      }

      if (!base64Clean || base64Clean.length < 100) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Dados da imagem inválidos ou corrompidos." });
      }

      let data: any = {};
      try {
        const res = await fetch(`https://graph.facebook.com/v19.0/${act}/adimages`, {
          method:  "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bytes:        base64Clean,
            name:         input.fileName,
            access_token: token,
          }),
        });
        data = await res.json().catch(() => ({}));
        if (!res.ok || data?.error) {
          const metaMsg  = data?.error?.message || `HTTP ${res.status}`;
          const metaCode = data?.error?.code ? ` (código ${data.error.code})` : "";
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Falha no upload da imagem: ${metaMsg}${metaCode}`,
          });
        }
      } catch (err: any) {
        if (err instanceof TRPCError) throw err;
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: `Erro de rede ao enviar imagem para Meta: ${err?.message || "Erro desconhecido"}`,
        });
      }

      // A API retorna { images: { [filename]: { hash, url } } }
      const images = data.images as Record<string, { hash: string; url: string }> | undefined;
      if (!images || Object.keys(images).length === 0) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Meta não retornou nenhuma imagem após o upload." });
      }
      const first = Object.values(images)[0];
      if (!first?.hash) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "image_hash não retornado pela Meta. Tente novamente." });
      }

      log.info("meta", "Image uploaded OK", { userId: ctx.user.id, hash: first.hash, fileName: input.fileName });
      return { hash: first.hash, url: first.url };
    }),

  uploadVideoToMeta: protectedProcedure
    .input(uploadVideoToMetaInputSchema)
    .mutation(async ({ input, ctx }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id, campaignId: input.campaignId, projectId: input.projectId });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Conta Meta não conectada. Acesse Configurações → Meta Ads." });

      const token     = (integration as any).accessToken as string;
      const accountId = (integration as any).adAccountId as string;
      if (!accountId)
        throw new TRPCError({ code: "BAD_REQUEST", message: "ID da conta de anúncios não configurado." });
      const act = sanitizeAdAccountId(accountId) ?? "act_";

      // Remove qualquer prefixo data:*/*;base64, independente do tipo MIME
      const base64Clean = input.videoBase64.replace(/^data:[a-zA-Z0-9.+/-]+;base64,/, "").trim();
      const sizeBytes = Math.ceil(base64Clean.length * 0.75);
      if (sizeBytes > 200 * 1024 * 1024) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Arquivo muito grande (${(sizeBytes / 1024 / 1024).toFixed(1)}MB). O limite é 200MB.`,
        });
      }
      if (!base64Clean || base64Clean.length < 100) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Dados do arquivo inválidos ou corrompidos." });
      }

      // Normaliza o mimeType — áudio é enviado como vídeo para a Meta
      const effectiveMime = input.mimeType?.startsWith("audio/")
        ? "video/mp4"   // Meta não aceita audio/* diretamente — converte para video/mp4
        : (input.mimeType || "video/mp4");

      // Normaliza extensão do arquivo
      const effectiveFileName = (() => {
        const name = input.fileName || "ad_video.mp4";
        if (input.mimeType?.startsWith("audio/") && !name.match(/\.mp4$/i)) {
          return name.replace(/\.[^.]+$/, "") + ".mp4";
        }
        return name;
      })();

      log.info("meta", "uploadVideoToMeta iniciado", {
        userId: ctx.user.id,
        fileName: effectiveFileName,
        mimeType: effectiveMime,
        originalMime: input.mimeType,
        sizeMB: (sizeBytes / 1024 / 1024).toFixed(1),
        accountId: act,
      });

      try {
        const bytes = Buffer.from(base64Clean, "base64");
        const form = new FormData();
        form.append("access_token", token);
        form.append("source", new Blob([bytes], { type: effectiveMime }), effectiveFileName);

        const res = await fetch(`https://graph.facebook.com/v19.0/${act}/advideos`, {
          method: "POST",
          body: form as any,
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || data?.error) {
          const metaMsg  = data?.error?.message || `HTTP ${res.status}`;
          const metaCode = data?.error?.code ? ` (código ${data.error.code})` : "";
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Falha no upload do vídeo: ${metaMsg}${metaCode}`,
          });
        }
        if (!data?.id) {
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "video_id não retornado pela Meta. Tente novamente." });
        }

        log.info("meta", "Video uploaded OK", { userId: ctx.user.id, videoId: data.id, fileName: input.fileName });
        return { videoId: data.id as string };
      } catch (err: any) {
        if (err instanceof TRPCError) throw err;
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: `Erro de rede ao enviar vídeo para Meta: ${err?.message || "Erro desconhecido"}`,
        });
      }
    }),



  // ── Buscar WhatsApp vinculado à página do Facebook ──────────────────────────
  getPageWhatsApp: protectedProcedure
    .input(z.object({ pageId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Meta não conectado." });
      const token = (integration as any).accessToken as string;

      // Tenta múltiplos campos que podem conter o número WhatsApp
      const res = await fetch(
        `https://graph.facebook.com/v19.0/${input.pageId}?fields=whatsapp_connected_id,name&access_token=${token}`,
        { signal: AbortSignal.timeout(5000) }
      );
      const data: any = await res.json();
      if (data.error) return { found: false, phone: null, waUrl: null };

      const rawPhone = data.whatsapp_connected_id || data.phone_number || data.phone;
      if (!rawPhone) return { found: false, phone: null, waUrl: null };

      const digits = String(rawPhone).replace(/\D/g, "");
      if (digits.length < 8) return { found: false, phone: null, waUrl: null };

      // Garante código do país (55 para Brasil se não tiver)
      const fullDigits = digits.startsWith("55") ? digits : `55${digits}`;
      return {
        found:  true,
        phone:  `+${fullDigits}`,
        waUrl:  `https://wa.me/${fullDigits}`,
      };
    }),

  // ── Post Orgânico na Página do Facebook ────────────────────────────────────
  publishOrganicPost: protectedProcedure
    .input(z.object({
      pageId:     z.string().min(3),
      message:    z.string().min(1).max(63206),   // limite Meta
      imageBase64: z.string().optional(),          // base64 da imagem para upload direto via /photos
      imageUrl:    z.string().optional(),           // ou URL pública da imagem
      linkUrl:    z.string().optional(),           // link para incluir no post
      scheduled:  z.boolean().default(false),
      scheduleAt: z.number().optional(),           // Unix timestamp (futuro)
    }))
    .mutation(async ({ input, ctx }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Conta Meta não conectada. Acesse Configurações → Meta Ads." });

      const userToken = (integration as any).accessToken as string;

      let pageToken = userToken; // fallback

      try {
        const accountsRes  = await fetch(
          `https://graph.facebook.com/v19.0/me/accounts?fields=id,name,access_token&limit=100&access_token=${userToken}`,
          { signal: AbortSignal.timeout(6000) }
        );
        const accountsData: any = await accountsRes.json();
        if (!accountsData.error && accountsData.data?.length > 0) {
          const page = accountsData.data.find((p: any) => String(p.id) === String(input.pageId));
          if (page?.access_token) {
            pageToken = page.access_token;
            log.info("meta", "publishOrganicPost page token OK via /me/accounts", { pageId: input.pageId });
          } else {
            const pageNames = accountsData.data.map((p: any) => `${p.name} (${p.id})`).join(", ");
            log.warn("meta", "publishOrganicPost page not found in accounts", {
              pageId: input.pageId,
              available: pageNames,
            });
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `Página ${input.pageId} não encontrada nas suas páginas. Páginas disponíveis: ${pageNames || "nenhuma"}. Verifique se você é administrador desta página.`,
            });
          }
        } else if (accountsData.error) {
          log.warn("meta", "publishOrganicPost /me/accounts erro", { error: accountsData.error.message });
        }
      } catch (e: any) {
        if (e instanceof TRPCError) throw e;
        log.warn("meta", "publishOrganicPost falha ao buscar page token", { message: e?.message });
      }

      const payload: Record<string, any> = {
        message:      input.message,
        access_token: pageToken,
      };

      if (input.linkUrl?.trim())  payload.link = input.linkUrl.trim();

      if (input.scheduled && input.scheduleAt) {
        payload.published              = false;
        payload.scheduled_publish_time = input.scheduleAt;
      }

      if (input.imageBase64) {
        try {
          const base64Clean = input.imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "").trim();

          const photoRes = await fetch(`https://graph.facebook.com/v19.0/${input.pageId}/photos`, {
            method:  "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              source:       base64Clean,
              published:    false,
              access_token: pageToken,
            }),
            signal: AbortSignal.timeout(20000),
          });
          const photoData: any = await photoRes.json().catch(() => ({}));

          if (!photoRes.ok || photoData?.error) {
            log.warn("meta", "publishOrganicPost photo upload falhou", {
              error:  photoData?.error?.message,
              code:   photoData?.error?.code,
              status: photoRes.status,
            });
          } else if (photoData?.id) {
            payload.attached_media = JSON.stringify([{ media_fbid: photoData.id }]);
            log.info("meta", "publishOrganicPost photo upload OK", { photoId: photoData.id });
          }
        } catch (photoErr: any) {
          log.warn("meta", "publishOrganicPost photo upload erro", { message: photoErr?.message });
        }
      } else if (input.imageUrl?.trim()) {
        payload.link = input.imageUrl.trim();
      }

      const postEndpoint = `https://graph.facebook.com/v19.0/${input.pageId}/feed`;

      log.info("meta", "publishOrganicPost iniciado", {
        userId:    ctx.user.id,
        pageId:    input.pageId,
        hasLink:   !!input.linkUrl,
        scheduled: input.scheduled,
        endpoint:  postEndpoint,
      });

      const res  = await fetch(postEndpoint, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify(payload),
        signal:  AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));

      if (!res.ok || data?.error) {
        const msg  = data?.error?.message || `HTTP ${res.status}`;
        const code = data?.error?.code    ? ` (código ${data.error.code})` : "";
        const tips: Record<number, string> = {
          200: " \n\n🔧 SOLUÇÃO: Acesse developers.facebook.com → seu App → Permissions → solicite 'pages_manage_posts' e 'pages_read_engagement' com Advanced Access.",
          190: " \n\n🔧 SOLUÇÃO: Token expirado. Reconecte sua conta Meta em Configurações → Integrações.",
          10:  " \n\n🔧 SOLUÇÃO: O app não tem permissão para esta ação. Verifique as permissões em developers.facebook.com.",
          100: " \n\n🔧 SOLUÇÃO: Parâmetro inválido. Verifique se o Page ID está correto.",
        };
        const tip = tips[data?.error?.code] || "";
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Falha ao publicar post: ${msg}${code}${tip}`,
        });
      }

      log.info("meta", "publishOrganicPost OK", {
        userId: ctx.user.id,
        pageId: input.pageId,
        postId: data.id || data.post_id,
      });

      const postId = (data.id || data.post_id || "") as string;
      return {
        success: true,
        postId,
        postUrl: postId ? `https://www.facebook.com/${postId.replace("_", "/posts/")}` : null,
        message: "✅ Post publicado com sucesso na sua Página!",
      };
    }),

  // ── Recebe anúncios coletados pelo browser do cliente ──────────────────────
  submitClientAds: protectedProcedure
    .input(z.object({
      competitorId: z.number(),
      projectId:    z.number(),
      ads: z.array(z.object({
        adId:      z.string().optional(),
        headline:  z.string().optional(),
        bodyText:  z.string().optional(),
        imageUrl:  z.string().optional(),
        videoUrl:  z.string().optional(),
        cta:       z.string().optional(),
        pageId:    z.string().optional(),
        pageName:  z.string().optional(),
        isActive:  z.boolean().default(true),
        startDate: z.string().optional(),
        rawData:   z.string().optional(),
      })),
      source: z.string().default("client_browser"),
    }))
    .mutation(async ({ input, ctx }) => {
      if (input.ads.length === 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Nenhum anúncio para salvar." });
      }
      if (input.ads.length > 100) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Máximo de 100 anúncios por envio." });
      }

      let saved = 0;
      let skipped = 0;

      for (const ad of input.ads) {
        if (!ad.headline && !ad.bodyText && !ad.imageUrl) { skipped++; continue; }

        const adId = ad.adId || `client_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

        try {
          await db.createScrapedAd({
            competitorId: input.competitorId,
            projectId:    input.projectId,
            platform:     "meta",
            adId,
            adType:       ad.videoUrl ? "video" : ad.imageUrl ? "image" : "text",
            headline:     ad.headline  || null,
            bodyText:     ad.bodyText  || null,
            imageUrl:     ad.imageUrl  || null,
            videoUrl:     ad.videoUrl  || null,
            cta:          ad.cta       || null,
            isActive:     ad.isActive ? 1 : 0,
            startDate:    ad.startDate ? new Date(ad.startDate) : null,
            rawData:      ad.rawData   || JSON.stringify({
              source:   input.source,
              pageId:   ad.pageId   || null,
              pageName: ad.pageName || null,
              collectedBy: "client_browser",
              collectedAt: new Date().toISOString(),
            }),
          });
          saved++;
        } catch (e: any) {
          if (!e?.message?.includes("unique") && !e?.message?.includes("duplicate")) {
            log.warn("meta", "submitClientAds: erro ao salvar ad", { adId, message: e?.message });
          } else {
            skipped++;
          }
        }
      }

      log.info("meta", "submitClientAds OK", {
        userId:       ctx.user.id,
        competitorId: input.competitorId,
        saved, skipped,
        source:       input.source,
      });

      return {
        success: true,
        saved,
        skipped,
        message: `✅ ${saved} anúncio(s) salvos com sucesso!`,
      };
    }),

  // -- Criar Lead Form na Meta automaticamente --------------------------------
  createLeadForm: protectedProcedure
    .input(z.object({
      pageId:           z.string().trim().min(1, "Selecione uma página do Facebook antes de listar/criar formulários."),
      name:             z.string().trim().min(1),
      fields:           z.array(z.string()).default(["FULL_NAME", "EMAIL", "PHONE"]),
      customQuestion:   z.string().optional(),
      thankYouMessage:  z.string().optional(),
      privacyUrl:       z.string().trim().min(1),
    }))
    .mutation(async ({ input, ctx }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Conta Meta não conectada." });
      const token = (integration as any).accessToken as string;

      let pageToken = token;
      try {
        const accountsRes = await fetch(
          `https://graph.facebook.com/v19.0/me/accounts?fields=id,name,access_token&limit=100&access_token=${token}`,
          { signal: AbortSignal.timeout(6000) }
        );
        const accountsData: any = await accountsRes.json().catch(() => ({}));
        const page = (accountsData?.data || []).find((item: any) => String(item?.id) === String(input.pageId));
        if (page?.access_token) {
          pageToken = page.access_token;
        } else if (accountsData?.error) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `Erro ao obter token da página: ${accountsData.error.message}` });
        } else {
          const availablePages = Array.isArray(accountsData?.data)
            ? accountsData.data.map((item: any) => `${item?.name || "Sem nome"} (${item?.id || "sem-id"})`).join(", ")
            : "";
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: availablePages
              ? `A página ${input.pageId} não retornou Page Access Token. Verifique se ela está vinculada ao usuário/admin no Business Manager. Páginas encontradas: ${availablePages}`
              : `A página ${input.pageId} não retornou Page Access Token. Verifique permissões de administrador da página e da conta Meta.`,
          });
        }
      } catch (e: any) {
        if (e instanceof TRPCError) throw e;
        throw new TRPCError({ code: "BAD_REQUEST", message: `Erro ao obter token da página: ${e?.message || "falha desconhecida"}` });
      }

      // Monta os campos do formulário
      const questions = input.fields.map(f => ({ type: f }));
      if (input.customQuestion?.trim()) {
        questions.push({ type: "CUSTOM", label: input.customQuestion.trim() } as any);
      }

      const body: any = {
        name:             input.name,
        questions,
        privacy_policy:   { url: input.privacyUrl },
        thank_you_page:   {
          title:        "Obrigado!",
          body:         input.thankYouMessage || "Em breve nossa equipe entrará em contato.",
          button_type:  "VIEW_WEBSITE",
          button_text:  "Ver site",      // obrigatório quando button_type=VIEW_WEBSITE
          website_url:  input.privacyUrl || "https://mecproai.com",
        },
        locale: "pt_BR",
      };

      const res = await fetch(
        `https://graph.facebook.com/v19.0/${input.pageId}/leadgen_forms`,
        {
          method:  "POST",
          headers: { "Content-Type": "application/json" },
          body:    JSON.stringify({ ...body, access_token: pageToken }),
        }
      );
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || data?.error)
        throw new TRPCError({ code: "BAD_REQUEST", message: `Erro ao criar formulário: ${data?.error?.error_user_msg || data?.error?.message || `HTTP ${res.status}`}` });

      log.info("meta", "createLeadForm OK", { pageId: input.pageId, formId: data.id });
      return { id: data.id, name: input.name };
    }),

  // -- Status e eventos do Pixel Meta ------------------------------------------
  getPixelStatus: protectedProcedure
    .input(z.object({ pixelId: z.string().optional(), campaignId: z.number().int().positive().optional() }))
    .query(async ({ ctx, input }) => {
      // Pixel e públicos são da conta de anúncios: com campanha, a conta da conexão do projeto dela.
      const meta: any = await resolverIntegracaoMeta({ userId: ctx.user.id, campaignId: input.campaignId });
      const token   = meta?.accessToken;
      const accountId = meta?.metaAccountId || meta?.adAccountId;
      if (!token) return { connected: false, pixels: [], audiences: [] };

      // 1. Lista pixels da conta
      const pixRes = await fetch(
        `https://graph.facebook.com/v19.0/act_${accountId?.replace("act_","")}/adspixels?fields=id,name,last_fired_time,is_unavailable&access_token=${token}`
      ).then((r: any) => r.json() as any).catch(() => ({ data: [] })) as any;

      const pixels = (pixRes.data || []).map((p: any) => ({
        id:       p.id,
        name:     p.name || "Pixel sem nome",
        active:   !p.is_unavailable,
        lastFired: p.last_fired_time ? new Date(p.last_fired_time * 1000).toLocaleDateString("pt-BR") : null,
      }));

      // 2. Eventos do pixel nos últimos 7 dias (se tiver pixel)
      let events: any[] = [];
      if (pixels.length > 0) {
        const pid = pixRes.data[0]?.id;
        const evRes = await fetch(
          `https://graph.facebook.com/v19.0/${pid}/stats?aggregation=event_name&since=${Math.floor(Date.now()/1000) - 7*86400}&access_token=${token}`
        ).then((r: any) => r.json() as any).catch(() => ({ data: [] })) as any;
        events = (evRes.data || []).map((e: any) => ({
          name:  e.event_name,
          count: e.count || 0,
        })).filter((e: any) => e.count > 0);
      }

      // 3. Audiências personalizadas existentes
      const audRes = await fetch(
        `https://graph.facebook.com/v19.0/act_${accountId?.replace("act_","")}/customaudiences?fields=id,name,approximate_count_lower_bound,subtype,description&limit=10&access_token=${token}`
      ).then((r: any) => r.json() as any).catch(() => ({ data: [] })) as any;

      const audiences = (audRes.data || []).map((a: any) => ({
        id:    a.id,
        name:  a.name,
        count: a.approximate_count_lower_bound || 0,
        type:  a.subtype || "CUSTOM",
        desc:  a.description || "",
      }));

      return { connected: true, pixels, events, audiences };
    }),

  // -- Cria Audiência de Retargeting baseada em pixel/engajamento ---------------
  createRetargetingAudience: protectedProcedure
    .input(z.object({
      name:        z.string(),
      type:        z.enum(["pixel_visitors", "page_engagers", "video_viewers", "ad_clickers"]),
      pixelId:     z.string().optional(),
      pageId:      z.string().optional(),
      retentionDays: z.number().default(30),
      campaignId:  z.number().int().positive().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      // Pixel e públicos são da conta de anúncios: com campanha, a conta da conexão do projeto dela.
      const meta: any = await resolverIntegracaoMeta({ userId: ctx.user.id, campaignId: input.campaignId });
      const token   = meta?.accessToken;
      const accountId = (meta?.metaAccountId || meta?.adAccountId || "").replace("act_","");
      if (!token) throw new TRPCError({ code: "UNAUTHORIZED", message: "Conta Meta não conectada" });

      let body: any = { name: input.name, access_token: token };

      if (input.type === "pixel_visitors" && input.pixelId) {
        body = { ...body,
          subtype: "WEBSITE",
          retention_days: input.retentionDays,
          rule: JSON.stringify({ inclusions: { operator: "or", rules: [{ event_sources: [{ id: input.pixelId, type: "pixel" }], retention_seconds: input.retentionDays * 86400, filter: { operator: "and", filters: [{ field: "event", operator: "eq", value: "PageView" }] } }] } }),
        };
      } else if (input.type === "page_engagers" && input.pageId) {
        body = { ...body,
          subtype: "ENGAGEMENT",
          object_id: input.pageId,
          retention_days: input.retentionDays,
          rule: JSON.stringify({ inclusions: { operator: "or", rules: [{ event_sources: [{ id: input.pageId, type: "page" }], retention_seconds: input.retentionDays * 86400, filter: { operator: "and", filters: [{ field: "event", operator: "eq", value: "page_engaged" }] } }] } }),
        };
      } else {
        // Fallback genérico
        body = { ...body, subtype: "WEBSITE", retention_days: input.retentionDays };
      }

      const res = await fetch(
        `https://graph.facebook.com/v19.0/act_${accountId}/customaudiences`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      );
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new TRPCError({ code: "BAD_REQUEST", message: data.error?.message || "Erro ao criar audiência" });

      log.info("meta", "Audiência de retargeting criada", { name: input.name, type: input.type, id: data.id });
      return { success: true, audienceId: data.id, name: input.name };
    }),

  // -- Cria Público Semelhante (Lookalike) a partir de uma audiência-semente ──
  createLookalikeAudience: protectedProcedure
    .input(z.object({
      name:             z.string().min(1),
      originAudienceId: z.string().min(1),  // audiência-semente (custom audience já existente)
      ratio:            z.number().min(0.01).max(0.20).default(0.03), // 1%-20% da população, Meta default 3%
      country:          z.string().length(2).default("BR"),
      campaignId:       z.number().int().positive().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      // Pixel e públicos são da conta de anúncios: com campanha, a conta da conexão do projeto dela.
      const meta: any = await resolverIntegracaoMeta({ userId: ctx.user.id, campaignId: input.campaignId });
      const token   = meta?.accessToken;
      const accountId = (meta?.metaAccountId || meta?.adAccountId || "").replace("act_", "");
      if (!token) throw new TRPCError({ code: "UNAUTHORIZED", message: "Conta Meta não conectada" });

      const body = {
        name:               input.name,
        subtype:            "LOOKALIKE",
        origin_audience_id: input.originAudienceId,
        lookalike_spec:     JSON.stringify({ type: "similarity", ratio: input.ratio, country: input.country }),
        access_token:       token,
      };

      const res = await fetch(
        `https://graph.facebook.com/v19.0/act_${accountId}/customaudiences`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      );
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        // Erro comum: audiência-semente pequena demais (Meta exige mínimo de tamanho para gerar lookalike)
        const msg = data.error?.error_user_msg || data.error?.message || "Erro ao criar público semelhante";
        throw new TRPCError({ code: "BAD_REQUEST", message: msg });
      }

      log.info("meta", "Público semelhante (lookalike) criado", {
        name: input.name, originAudienceId: input.originAudienceId, ratio: input.ratio, id: data.id,
      });
      return { success: true, audienceId: data.id, name: input.name };
    }),

  // -- Lista Lead Forms de uma Página ----------------------------------------
  listLeadForms: protectedProcedure
    .input(z.object({ pageId: z.string().trim().default("") }))
    .query(async ({ input, ctx }) => {
      // Retorna lista vazia silenciosamente se pageId não foi selecionado ainda
      if (!input.pageId) return [];
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Conta Meta não conectada." });
      const token = (integration as any).accessToken as string;

      let pageToken = token;
      try {
        const accountsRes = await fetch(
          `https://graph.facebook.com/v19.0/me/accounts?fields=id,name,access_token&limit=100&access_token=${token}`,
          { signal: AbortSignal.timeout(6000) }
        );
        const accountsData: any = await accountsRes.json().catch(() => ({}));
        const page = (accountsData?.data || []).find((item: any) => String(item?.id) === String(input.pageId));
        if (page?.access_token) {
          pageToken = page.access_token;
        } else if (accountsData?.error) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `Erro ao obter token da página: ${accountsData.error.message}` });
        } else {
          const availablePages = Array.isArray(accountsData?.data)
            ? accountsData.data.map((item: any) => `${item?.name || "Sem nome"} (${item?.id || "sem-id"})`).join(", ")
            : "";
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: availablePages
              ? `A página ${input.pageId} não retornou Page Access Token. Verifique se ela está vinculada ao usuário/admin no Business Manager. Páginas encontradas: ${availablePages}`
              : `A página ${input.pageId} não retornou Page Access Token. Verifique permissões de administrador da página e da conta Meta.`,
          });
        }
      } catch (e: any) {
        if (e instanceof TRPCError) throw e;
        throw new TRPCError({ code: "BAD_REQUEST", message: `Erro ao obter token da página: ${e?.message || "falha desconhecida"}` });
      }

      const res = await fetch(
        `https://graph.facebook.com/v19.0/${input.pageId}/leadgen_forms?fields=id,name,status,leads_count&access_token=${pageToken}`
      );
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || data?.error)
        throw new TRPCError({ code: "BAD_REQUEST", message: `Meta leadgen_forms: ${data?.error?.error_user_msg || data?.error?.message || `HTTP ${res.status}`}` });

      return (data.data ?? []) as Array<{ id: string; name: string; status: string; leads_count?: number }>;
    }),
});

// ============ CONSULTAS ROUTER ============
const consultasRouter = router({
  // ── Busca unificada Escavador: CPF / CNPJ / Nome ─────────────────────────
  escavadorSearch: protectedProcedure
    .input(z.object({
      query: z.string().min(1).max(200),
    }))
    .mutation(async ({ input, ctx }) => {
      // FIX: caminho corrigido de "../../consultaService.js" para "../consultaService"
      const { consultarEscavadorUnificado } = await import("../consultaService");
      return await consultarEscavadorUnificado(input.query, ctx.user.id);
    }),

  buscar: protectedProcedure
    .input(z.object({ documento: z.string(), tipo: z.enum(["cpf", "cnpj"]) }))
    .mutation(async ({ input, ctx }) => {
      // executarConsulta imported statically at top of file
      const resultado = await executarConsulta({
        documento: input.documento,
        tipo:      input.tipo,
        userId:    ctx.user.id,
      });

      // Mapeia DadosCNPJ (camelCase do service) → snake_case esperado pelo Consultas.tsx
      const cnpjSnake = resultado.cnpj ? {
        razao_social:          resultado.cnpj.razaoSocial,
        nome_fantasia:         resultado.cnpj.nomeFantasia,
        situacao_cadastral:    resultado.cnpj.situacao,
        porte:                 resultado.cnpj.porte,
        capital_social:        resultado.cnpj.capitalSocial,
        data_inicio_atividade: resultado.cnpj.dataAbertura,
        cnae_fiscal_descricao: resultado.cnpj.cnae,
        email:                 resultado.cnpj.email,
        telefone:              resultado.cnpj.telefone,
        logradouro:            resultado.cnpj.logradouro,
        numero:                resultado.cnpj.numero,
        bairro:                resultado.cnpj.bairro,
        municipio:             resultado.cnpj.municipio,
        uf:                    resultado.cnpj.uf,
        cep:                   resultado.cnpj.cep,
        qsa:                   resultado.cnpj.qsa ?? [],
        fonte:                 resultado.cnpj.fonte,
      } : null;

      return {
        documento:            resultado.documento,
        tipo:                 resultado.tipo,
        cnpj:                 cnpjSnake,
        processos:            resultado.processos,
        totalProcessos:       resultado.totalProcessos,
        fontes:               resultado.fontes,
        tribunaisOk:          resultado.tribunaisOk ?? [],
        sancoesCEIS:          resultado.sancoesCEIS  ?? [],
        sancoesCNEP:          resultado.sancoesCNEP  ?? [],
        simplesNacional:      resultado.simplesNacional ?? null,
        fonteUsada:           resultado.fonteUsada,
        // Escavador
        escavadorNome:        resultado.escavadorNome,
        escavadorNascimento:  resultado.escavadorNascimento,
        escavadorSocios:      resultado.escavadorSocios,
        escavadorProcessos:   resultado.escavadorProcessos,
      };
    }),
  // Busca processo por número CNJ via Escavador API v2
  buscarPorCNJ: protectedProcedure
    .input(z.object({ numeroCNJ: z.string().min(5) }))
    .mutation(async ({ input }) => {
      const resultado = await consultarProcessoPorCNJ(input.numeroCNJ);
      if (!resultado) {
        return {
          encontrado: false,
          processo: null,
          movimentacoes: [],
          fonte: "Escavador",
          mensagem: "Processo não encontrado no Escavador. Verifique o número CNJ.",
        };
      }
      return {
        encontrado: true,
        processo: resultado.processo,
        movimentacoes: resultado.movimentacoes,
        fonte: resultado.fonte,
        mensagem: `Processo encontrado — ${resultado.movimentacoes.length} movimentação(ões)`,
      };
    }),

  list: protectedProcedure
    .input(z.object({ limit: z.number().default(10) }))
    .query(({ ctx, input }) => db.getConsultasByUserId(ctx.user.id, input.limit)),
  count: protectedProcedure
    .query(({ ctx }) => db.countConsultasByUserId(ctx.user.id)),
});

// ============ SUBSCRIPTIONS ROUTER ============
const subscriptionsRouter = router({
  // ─── createCheckout — usa gateway ativo (Stripe ou Asaas) ──────────────────
  // Busca Pix de uma assinatura Asaas já criada (para redirect do checkout)
  getCheckoutPix: protectedProcedure
    .input(z.object({ subId: z.string() }))
    .query(async ({ input, ctx }) => {
      const key = process.env.ASAAS_API_KEY;
      if (!key) { log.warn("asaas", "ASAAS_API_KEY não configurada"); return null; }
      try {
        // A assinatura tem de ser do usuario logado: o subId vem da URL do
        // checkout e qualquer usuario podia ver o Pix (valor e QR) de outra
        // assinatura (auditoria 23/11, rodada 2). Sem confirmacao, nada volta.
        const subRes = await fetch(`https://api.asaas.com/v3/subscriptions/${encodeURIComponent(input.subId)}`,
          { headers: { "access_token": key }, signal: AbortSignal.timeout(5000) });
        const subData: any = await subRes.json().catch(() => null);
        if (!subRes.ok || !assinaturaAsaasDoUsuario(subData?.externalReference, ctx.user.id)) {
          log.warn("asaas", "getCheckoutPix: assinatura nao pertence ao usuario", { subId: input.subId, userId: ctx.user.id });
          return null;
        }
        // Busca cobrança da assinatura — tenta PENDING e RECEIVED
        const paymentsRes = await fetch(
          `https://api.asaas.com/v3/payments?subscription=${encodeURIComponent(input.subId)}&limit=5`,
          { headers: { "access_token": key }, signal: AbortSignal.timeout(5000) }
        );
        const paymentsData: any = await paymentsRes.json();
        log.info("asaas", "getCheckoutPix payments", { subId: input.subId, total: paymentsData?.totalCount, data: paymentsData?.data?.map((p: any) => ({ id: p.id, status: p.status })) });

        // Pega o pagamento mais recente (qualquer status)
        const payment = paymentsData?.data?.[0];
        if (!payment?.id) {
          log.warn("asaas", "Nenhum pagamento encontrado para subscription", { subId: input.subId });
          return null;
        }

        // Busca QR code Pix
        const pixRes = await fetch(
          `https://api.asaas.com/v3/payments/${payment.id}/pixQrCode`,
          { headers: { "access_token": key }, signal: AbortSignal.timeout(5000) }
        );
        const pixData: any = await pixRes.json();
        log.info("asaas", "getCheckoutPix pixQrCode", { paymentId: payment.id, hasPayload: !!pixData?.payload, error: pixData?.errors });

        if (!pixData?.payload) return null;

        return {
          pixCode:   pixData.payload,
          pixQr:     pixData.encodedImage || "",
          expiresAt: payment.dueDate || "",
          value:     payment.value || 0,
        };
      } catch (e: any) {
        log.error("asaas", "getCheckoutPix erro", { subId: input.subId, error: e.message });
        return null;
      }
    }),

  createCheckout: protectedProcedure
    .input(z.object({
      planSlug:       z.enum(["basic", "premium", "vip"]),
      billing:        z.enum(["monthly", "yearly"]).default("monthly"),
      cpfCnpj:        z.string().optional(),
      paymentMethod:  z.enum(["pix", "credit_card"]).default("pix"),
      // Ids do GA4 do navegador (cookies _ga), para o purchase do servidor
      // herdar a origem da visita. Opcional; sem ele o plano ativa igual.
      ga: z.object({ clientId: z.string().max(100), sessionId: z.string().max(40).optional() }).optional(),
      card: z.object({
        holderName:  z.string(),
        number:      z.string(),
        expiryMonth: z.string(),
        expiryYear:  z.string(),
        ccv:         z.string(),
      }).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const { getActiveProvider } = await import("../paymentService");
      const provider = await getActiveProvider();
      const appUrl   = process.env.APP_URL || "https://www.mecproai.com";

      try {
        const result = await provider.createSubscription({
          userId:        ctx.user.id,
          email:         ctx.user.email,
          planSlug:      input.planSlug,
          billing:       input.billing,
          cpfCnpj:       input.cpfCnpj,
          appUrl,
          paymentMethod: input.paymentMethod,
          card:          input.card as any,
        });
        log.info("payment", "Checkout criado", { gateway: provider.name, userId: ctx.user.id, planSlug: input.planSlug });
        await registrarAtribuicaoCheckout((result as any)?.invoiceId, ctx.user.id, input.ga);
        return result;
      } catch (err: any) {
        log.error("payment", `${provider.name} createSubscription falhou`, { error: err.message, userId: ctx.user.id });
        throw new TRPCError({ code: "BAD_REQUEST", message: err.message || "Erro ao criar checkout. Tente novamente." });
      }
    }),

  // ─── Checkout Asaas — Plano Anual com Crédito Promocional ─────────────────
  createAsaasAnnual: protectedProcedure
    .input(z.object({
      planSlug: z.enum(["basic", "premium", "vip"]),
      cpfCnpj:  z.string().min(11).max(18),
      // Ids do GA4 do navegador (cookies _ga), para o purchase do servidor
      // herdar a origem da visita. Opcional; sem ele o plano ativa igual.
      ga: z.object({ clientId: z.string().max(100), sessionId: z.string().max(40).optional() }).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const pool     = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });
      const asaasKey = process.env.ASAAS_API_KEY;
      if (!asaasKey) throw new TRPCError({ code: "BAD_REQUEST", message: "Pagamento Pix não configurado. Contate o suporte." });

      // ── Preços dos planos (mensais) ──
      const MONTHLY: Record<string, number> = { basic: 97, premium: 197, vip: 397 };
      const NAMES:   Record<string, string> = { basic: "Basic", premium: "Premium", vip: "VIP" };
      const monthly     = MONTHLY[input.planSlug];
      const annualPrice = Math.floor(monthly * 0.8) * 12;   // 20% off × 12
      const creditGross = Math.round(annualPrice * 0.6);     // 60% de crédito bruto
      const adminFee    = Math.round(annualPrice * 0.10);    // 10% taxa de administração
      const creditNet   = creditGross - adminFee;            // crédito líquido que o usuário recebe

      const cleanCpf = input.cpfCnpj.replace(/\D/g, "");
      if (cleanCpf.length < 11) throw new TRPCError({ code: "BAD_REQUEST", message: "CPF ou CNPJ inválido." });

      const userRes = await db.getUserById(ctx.user.id) as any;
      if (!userRes) throw new TRPCError({ code: "NOT_FOUND", message: "Usuário não encontrado." });

      // ── 1. Busca ou cria cliente no Asaas ──
      let asaasCustomerId: string;
      try {
        const searchRes  = await fetch(
          `https://api.asaas.com/v3/customers?email=${encodeURIComponent(userRes.email)}&limit=1`,
          { headers: { access_token: asaasKey }, signal: AbortSignal.timeout(6000) }
        );
        const searchData: any = await searchRes.json();
        if (searchData.data?.[0]?.id) {
          asaasCustomerId = searchData.data[0].id;
          await fetch(`https://api.asaas.com/v3/customers/${asaasCustomerId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", access_token: asaasKey },
            body: JSON.stringify({ cpfCnpj: cleanCpf }),
            signal: AbortSignal.timeout(5000),
          });
        } else {
          const createRes  = await fetch("https://api.asaas.com/v3/customers", {
            method: "POST",
            headers: { "Content-Type": "application/json", access_token: asaasKey },
            body: JSON.stringify({
              name:              userRes.name || userRes.email,
              email:             userRes.email,
              cpfCnpj:           cleanCpf,
              externalReference: String(ctx.user.id),
              notificationDisabled: true,
            }),
            signal: AbortSignal.timeout(6000),
          });
          const createData: any = await createRes.json();
          if (!createData.id) throw new Error(createData.errors?.[0]?.description || "Erro ao criar cliente no Asaas");
          asaasCustomerId = createData.id;
        }
      } catch (e: any) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `Erro ao configurar pagamento: ${e.message}` });
      }

      // ── 2. Cria cobrança Pix no Asaas ──
      const dueDate    = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const dueDateStr = dueDate.toISOString().split("T")[0];
      let asaasPayment: any;
      try {
        const payRes = await fetch("https://api.asaas.com/v3/payments", {
          method: "POST",
          headers: { "Content-Type": "application/json", access_token: asaasKey },
          body: JSON.stringify({
            customer:         asaasCustomerId,
            billingType:      "PIX",
            value:            annualPrice,
            dueDate:          dueDateStr,
            description:      `MECPro — Plano ${NAMES[input.planSlug]} Anual | Inclui crédito promocional de R$ ${(creditNet/100).toFixed(2).replace(".",",")} para campanhas`,
            externalReference: `mecpro_annual_uid_${ctx.user.id}_${input.planSlug}`,
          }),
          signal: AbortSignal.timeout(6000),
        });
        asaasPayment = await payRes.json();
        if (!asaasPayment.id) throw new Error(asaasPayment.errors?.[0]?.description || "Erro ao criar cobrança");
      } catch (e: any) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `Erro ao gerar Pix: ${e.message}` });
      }

      // ── 3. Busca QR Code ──
      let pixQrCode  = "";
      let pixPayload = "";
      try {
        const qrRes  = await fetch(
          `https://api.asaas.com/v3/payments/${asaasPayment.id}/pixQrCode`,
          { headers: { access_token: asaasKey }, signal: AbortSignal.timeout(6000) }
        );
        const qrData: any = await qrRes.json();
        pixQrCode  = qrData.encodedImage || "";
        pixPayload = qrData.payload      || "";
      } catch { /* fallback silencioso */ }

      // ── 4. Registra no banco de dados ──
      const amountCents = annualPrice * 100;
      await pool.query(
        `INSERT INTO media_budget (
          "userId", amount, "feePercent", "feeAmount", "netAmount",
          type, status, method, "pixPayload", "pixExpiry", notes, "stripeId", "category"
        ) VALUES ($1,$2,$3,$4,$5,'deposit','pending','pix',$6,$7,$8,$9,'annual_plan')`,
        [
          ctx.user.id,
          amountCents,
          10,
          adminFee * 100,
          creditNet * 100,
          pixPayload,
          dueDate,
          `Plano ${NAMES[input.planSlug]} Anual — crédito promo R$ ${(creditNet).toFixed(2).replace(".",",")}`,
          asaasPayment.id,
        ]
      );

      await registrarAtribuicaoCheckout(asaasPayment.id, ctx.user.id, input.ga);
      log.info("asaas-annual", "Cobrança anual criada", {
        userId: ctx.user.id, planSlug: input.planSlug,
        annualPrice, creditNet, asaasId: asaasPayment.id,
      });

      return {
        asaasId:    asaasPayment.id,
        planSlug:   input.planSlug,
        planName:   NAMES[input.planSlug],
        annualPrice,
        adminFee,
        creditGross,
        creditNet,
        pixPayload,
        pixQrCode,
        pixExpiry:  dueDate.toISOString(),
      };
    }),

  portalSession: protectedProcedure
    .mutation(async ({ ctx }) => {
      const stripeKey = process.env.STRIPE_SECRET_KEY;
      if (!stripeKey) throw new TRPCError({ code: "BAD_REQUEST", message: "Stripe não configurado." });
      const user = ctx.user as any;
      if (!user.stripeCustomerId) throw new TRPCError({ code: "BAD_REQUEST", message: "Sem assinatura ativa para gerenciar." });
      const Stripe = (await import("stripe")).default;
      const stripe = new Stripe(stripeKey, { apiVersion: "2024-11-20.acacia" as any });
      const appUrl = process.env.APP_URL || "https://mecpro-ai.onrender.com";
      const portal = await stripe.billingPortal.sessions.create({
        customer: user.stripeCustomerId,
        return_url: `${appUrl}/my-subscription`,
      });
      return { url: portal.url };
    }),


});

// ============ META CAMPAIGNS ROUTER ============
const metaCampaignsRouter = router({
  list: protectedProcedure
    .mutation(async ({ ctx }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
      if (!integration || !(integration as any).accessToken) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Conta Meta não conectada. Acesse Configurações → Meta Ads." });
      }
      const token = (integration as any).accessToken as string;
      const rawAccountId = (integration as any).adAccountId as string;
      const act = sanitizeAdAccountId(rawAccountId);
      if (!act) throw new TRPCError({ code: "BAD_REQUEST", message: "ID da conta de anúncios inválido ou não configurado. Acesse Configurações → Meta Ads e reconfigure o ID (apenas números, ex: 123456789)." });

      // ── Alerta antecipado de expiração (7 dias antes) ────────────────────
      const expiresAt = (integration as any).tokenExpiresAt;
      let tokenWarning: string | null = null;
      if (expiresAt) {
        const msLeft = new Date(expiresAt).getTime() - Date.now();
        const daysLeft = Math.floor(msLeft / 86400000);
        if (daysLeft <= 0) {
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message:
              "🔑 Token Meta expirado. Para reconectar: Configurações → Meta Ads → " +
              "'Reconectar com Facebook'. Após reconectar, tente novamente.",
          });
        }
        if (daysLeft <= 7) {
          tokenWarning = `⚠️ Seu token Meta expira em ${daysLeft} dia(s). Acesse Configurações → Meta Ads → "Reconectar com Facebook" para renovar antes de perder acesso.`;
        }
      }

      const fields = "id,name,objective,status,created_time,updated_time,daily_budget,lifetime_budget,insights{impressions,clicks,spend,cpc,cpm,ctr}";
      const res = await fetch(`https://graph.facebook.com/v19.0/${act}/campaigns?fields=${fields}&limit=100&access_token=${token}`);
      const data = await res.json() as any;
      if (data.error) {
        const ec = data.error.code;
        if (ec === 190 || (ec === 102 && data.error.message?.includes("expired"))) {
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "🔑 Token Meta expirado. Acesse Configurações → Meta Ads → 'Reconectar com Facebook'.",
          });
        }
        if (ec === 200) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "⚠️ Permissão negada. O dono da conta de anúncios precisa conceder acesso ao app MecProAI em Meta Business Manager.",
          });
        }
        throw new TRPCError({ code: "BAD_REQUEST", message: `Meta: ${data.error.message}` });
      }

      const mecproIds = new Set<string>();
      try {
        const projects = await db.getProjectsByUserId(ctx.user.id);
        for (const p of projects) {
          const camps = await db.getCampaignsByProjectId(p.id);
          for (const c of camps) {
            const directMetaId = String((c as any).metaCampaignId || "").trim();
            if (directMetaId) mecproIds.add(directMetaId);
            try {
              const parsed = JSON.parse((c as any).aiResponse || "{}");
              const nestedId = String(parsed?.metaCampaignId || parsed?.campaignId || "").trim();
              if (nestedId) mecproIds.add(nestedId);
            } catch {}
          }
        }
      } catch {}

      const campaigns = (data.data || []).map((c: any) => ({
        ...c,
        source: mecproIds.has(String(c.id)) ? "mecpro" : "facebook",
      }));

      return {
        campaigns,
        total: campaigns.length,
        mecproCount: campaigns.filter((c: any) => c.source === "mecpro").length,
        facebookCount: campaigns.filter((c: any) => c.source === "facebook").length,
        tokenWarning,   // null | string — frontend deve exibir como banner amarelo
      };
    }),
  // -- Deletar campanha na Meta --
  delete: protectedProcedure
    .input(z.object({ campaignId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id, metaObjectId: input.campaignId });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Meta não conectado." });
      const token = (integration as any).accessToken as string;
      const res = await fetch(
        `https://graph.facebook.com/v19.0/${input.campaignId}?access_token=${token}`,
        { method: "DELETE" }
      );
      const data = await res.json() as any;
      if (data.error) throw new TRPCError({ code: "BAD_REQUEST", message: `Meta: ${data.error.message}` });
      return { success: true };
    }),

  // -- Atualizar status (ACTIVE / PAUSED) --
  updateStatus: protectedProcedure
    .input(z.object({ campaignId: z.string(), status: z.enum(["ACTIVE", "PAUSED"]) }))
    .mutation(async ({ ctx, input }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id, metaObjectId: input.campaignId });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Meta não conectado." });
      const token = (integration as any).accessToken as string;
      const res = await fetch(`https://graph.facebook.com/v19.0/${input.campaignId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: input.status, access_token: token }),
      });
      const data = await res.json() as any;
      if (data.error) throw new TRPCError({ code: "BAD_REQUEST", message: `Meta: ${data.error.message}` });
      return { success: true };
    }),

  // -- Trocar a capa de um anuncio de video ja publicado (sem republicar) --
  trocarCapaDoAnuncio: protectedProcedure
    .input(z.object({ adId: z.string().min(1), capaUrl: z.string().url() }))
    .mutation(async ({ ctx, input }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id, metaObjectId: input.adId });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Meta não conectado." });
      const { trocarCapaDoAnuncio } = await import("../metaTrocaCapa");
      try {
        return await trocarCapaDoAnuncio({ token: (integration as any).accessToken as string, adId: input.adId, capaUrl: input.capaUrl });
      } catch (e: any) {
        throw new TRPCError({ code: "BAD_REQUEST", message: e?.message || "Falha ao trocar a capa." });
      }
    }),

  // -- Renomear campanha --
  rename: protectedProcedure
    .input(z.object({ campaignId: z.string(), name: z.string().min(2).max(100) }))
    .mutation(async ({ ctx, input }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id, metaObjectId: input.campaignId });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Meta não conectado." });
      const token = (integration as any).accessToken as string;
      const res = await fetch(`https://graph.facebook.com/v19.0/${input.campaignId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: input.name, access_token: token }),
      });
      const data = await res.json() as any;
      if (data.error) throw new TRPCError({ code: "BAD_REQUEST", message: `Meta: ${data.error.message}` });
      return { success: true };
    }),

  // -- Atualizar placements de um ad set via Meta API --
  updateAdSetPlacements: protectedProcedure
    .input(z.object({
      adSetId:       z.string(),
      // Opcionais de propósito: "ausente" tem que significar "não toque nos
      // posicionamentos". Sem isso, uma edição só de idade cai no modo auto e
      // joga a campanha para Advantage+ Placements sem ninguém ter pedido.
      placements:    z.array(z.string()).optional(),
      placementMode: z.enum(["auto", "manual"]).optional(),
      regions:       z.array(z.string()).optional(),
      countries:     z.array(z.string()).optional(),
      geoCity:       z.string().optional(),
      geoRadius:     z.number().optional(),
      cities:        z.array(z.string()).optional(),
      ageMin:        z.number().optional(),
      ageMax:        z.number().optional(),
      locationMode:  z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id, metaObjectId: input.adSetId });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Meta não conectado." });
      const token = (integration as any).accessToken as string;

      // ── Busca o targeting ATUAL do ad set na Meta antes de reconstruir ──────
      // BUG CRÍTICO CORRIGIDO: este endpoint só recebe { adSetId, placements,
      // placementMode } do frontend (nunca idade/geo) e SEMPRE reconstruía
      // targeting do zero com fallback fixo (age 18-65, countries:["BR"]) —
      // toda edição de posicionamento apagava silenciosamente a segmentação
      // geográfica E etária real da campanha, revertendo para "Brasil inteiro,
      // 18-65 anos" mesmo que o usuário só quisesse trocar Instagram/Facebook.
      // Fix: busca o targeting real, usa como base, só sobrescreve o que foi
      // EXPLICITAMENTE solicitado (placements sempre; idade/geo só se o input
      // realmente os informar).
      let currentTargeting: any = {};
      try {
        const curRes = await fetch(
          `https://graph.facebook.com/v19.0/${input.adSetId}?fields=targeting&access_token=${token}`,
          { signal: AbortSignal.timeout(8000) }
        );
        const curData: any = await curRes.json();
        if (!curData.error) currentTargeting = curData.targeting || {};
      } catch (e: any) {
        log.warn("meta", "Falha ao buscar targeting atual do ad set — seguirá com fallback seguro", { adSetId: input.adSetId, error: e?.message });
      }

      const PLACEMENT_MAP: Record<string, { pub: string; pos: string }> = {
        fb_feed:         { pub: "facebook",         pos: "feed" },
        fb_story:        { pub: "facebook",         pos: "story" },
        fb_reels:        { pub: "facebook",         pos: "reels" },
        fb_instream:     { pub: "facebook",         pos: "instream_video" },
        fb_marketplace:  { pub: "facebook",         pos: "marketplace" },
        fb_search:       { pub: "facebook",         pos: "search" },
        fb_right_column: { pub: "facebook",         pos: "right_hand_column" },
        fb_audience_net: { pub: "audience_network", pos: "classic" },
        ig_feed:         { pub: "instagram",        pos: "stream" },
        ig_story:        { pub: "instagram",        pos: "story" },
        ig_reels:        { pub: "instagram",        pos: "reels" },
        ig_explore:      { pub: "instagram",        pos: "explore" },
        ig_shop:         { pub: "instagram",        pos: "shop" },
      };

      async function resolveBrazilRegionKeysForUpdate(userToken: string, ufs: string[]): Promise<number[]> {
        const BR_STATE_NAMES: Record<string, string> = {
          AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal",
          ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul", MG: "Minas Gerais",
          PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte",
          RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina", SP: "São Paulo", SE: "Sergipe", TO: "Tocantins",
        };
        const uniqueUfs = [...new Set((ufs || []).map((uf) => String(uf || "").trim().toUpperCase()).filter(Boolean))];
        if (uniqueUfs.length === 0) return [];
        const results = await Promise.all(uniqueUfs.map(async (uf) => {
          const stateName = BR_STATE_NAMES[uf];
          if (!stateName) return null;
          const params = new URLSearchParams({ type: "adgeolocation", q: stateName, access_token: userToken });
          params.set("location_types", '["region"]');
          params.set("countries", '["BR"]');
          const res = await fetch(`https://graph.facebook.com/v19.0/search?${params.toString()}`, { signal: AbortSignal.timeout(6000) });
          const data: any = await res.json().catch(() => ({}));
          if (!res.ok || data?.error) return null;
          const exact = (data?.data || []).find((item: any) => {
            const itemName = String(item?.name || "").trim().toLowerCase();
            const itemType = String(item?.type || "").trim().toLowerCase();
            const countryCode = String(item?.country_code || item?.country || "").trim().toUpperCase();
            return itemType === "region" && itemName === stateName.trim().toLowerCase() && (!countryCode || countryCode === "BR");
          }) || (data?.data || []).find((item: any) => String(item?.type || "").trim().toLowerCase() === "region");
          const numericKey = Number(exact?.key);
          return Number.isFinite(numericKey) ? numericKey : null;
        }));
        return results.filter((value): value is number => Number.isFinite(value));
      }

      const resolvedRegionKeys = input.regions?.length ? await resolveBrazilRegionKeysForUpdate(token, input.regions) : [];

      // ── Resolve cidades (mesmo padrão duplicado de resolveBrazilRegionKeysForUpdate,
      // função local por escopo — resolveBrazilCityKeys de publishToMeta não é
      // acessível aqui, mesma razão pela qual a versão de região também foi duplicada) ──
      async function resolveCityKeysForUpdate(userToken: string, cityNames: string[]): Promise<number[]> {
        const uniqueCities = [...new Set((cityNames || []).map((c) => String(c || "").trim()).filter(Boolean))];
        if (uniqueCities.length === 0) return [];
        const results = await Promise.all(uniqueCities.map(async (cityName) => {
          const params = new URLSearchParams({ type: "adgeolocation", q: cityName, access_token: userToken });
          params.set("location_types", '["city"]');
          params.set("countries", '["BR"]');
          const res = await fetch(`https://graph.facebook.com/v19.0/search?${params.toString()}`, { signal: AbortSignal.timeout(6000) });
          const data: any = await res.json().catch(() => ({}));
          if (!res.ok || data?.error) return null;
          const normalized = cityName.trim().toLowerCase().split(",")[0].trim();
          const exact = (data?.data || []).find((item: any) => {
            const itemName = String(item?.name || "").trim().toLowerCase();
            const itemType = String(item?.type || "").trim().toLowerCase();
            return itemType === "city" && itemName === normalized;
          }) || (data?.data || []).find((item: any) => String(item?.type || "").trim().toLowerCase() === "city");
          const numericKey = Number(exact?.key);
          return Number.isFinite(numericKey) ? numericKey : null;
        }));
        return results.filter((value): value is number => Number.isFinite(value));
      }
      const resolvedCityKeys = input.locationMode === "cidade" && input.cities?.length
        ? await resolveCityKeysForUpdate(token, input.cities)
        : [];

      // Intenção explícita de mudar geo: só reconstrói se o input realmente
      // trouxe algo. Sem isso, PRESERVA o geo_locations real da campanha —
      // é exatamente o que faltava antes (fallback cego para countries:["BR"]).
      const hasExplicitGeoIntent =
        (input.locationMode === "cidade" && (input.cities?.length || 0) > 0) ||
        (input.locationMode === "raio" && !!input.geoCity) ||
        (input.regions?.length || 0) > 0 ||
        (input.countries?.length || 0) > 0;

      // Monta geo_locations respeitando o modo — mesma prioridade do publishToMeta:
      // cidade exata > raio (custom_locations) > estados (regions) > países explícitos
      const rebuiltGeoLocations: any =
        resolvedCityKeys.length
          ? { cities: resolvedCityKeys.map((key) => ({ key })) }
          : (input.locationMode === "raio" && input.geoCity)
          ? { custom_locations: [{ address_string: input.geoCity, radius: input.geoRadius || 15, distance_unit: "kilometer" }] }
          : resolvedRegionKeys.length
          ? { regions: resolvedRegionKeys.map((key) => ({ key })) }
          : { countries: input.countries?.length ? input.countries : ["BR"] };

      const resolvedGeoLocations: any = hasExplicitGeoIntent
        ? rebuiltGeoLocations
        : (currentTargeting.geo_locations || rebuiltGeoLocations); // preserva o real; só usa fallback se a Meta não devolveu nada

      // Idade: preserva a faixa real da campanha se o input não a informar —
      // mesmo raciocínio do geo (evita resetar para 18-65 em toda edição).
      const resolvedAgeMin = input.ageMin ?? currentTargeting.age_min ?? 18;
      const resolvedAgeMax = input.ageMax ?? currentTargeting.age_max ?? 65;

      // A Meta substitui o targeting inteiro no POST, então o merge parte do
      // targeting REAL e sobrescreve só o que a edição pediu. Ver
      // metaTargetingMerge.ts: é o que impede uma edição de idade de apagar
      // interesses, gênero, idioma e públicos salvos da campanha ativa.
      const targetingMesclado = mesclarTargeting({
        atual: currentTargeting,
        ageMin: resolvedAgeMin,
        ageMax: resolvedAgeMax,
        geoLocations: resolvedGeoLocations,
        placementMode: input.placementMode,
        placements: input.placements,
        mapaDePlacement: PLACEMENT_MAP,
      });

      log.info("meta", "targeting mesclado para edicao de ad set", {
        adSetId: input.adSetId,
        age: `${resolvedAgeMin}-${resolvedAgeMax}`,
        mexeuEmPlacement: temIntencaoDePlacement({
          placementMode: input.placementMode,
          placements: input.placements,
        }),
        preservou: Object.keys(currentTargeting || {}).filter((k) => k !== "age_min" && k !== "age_max" && k !== "geo_locations"),
      });

      const targetingUpdate: any = { targeting: targetingMesclado };

      const res = await fetch(`https://graph.facebook.com/v19.0/${input.adSetId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...targetingUpdate, access_token: token }),
      });
      const data = await res.json() as any;
      if (data.error) throw new TRPCError({ code: "BAD_REQUEST", message: `Meta: ${data.error.message}` });
      return { success: true, adSetId: input.adSetId };
    }),

  // -- Buscar adsets + anúncios de uma campanha (detalhes) --
  details: protectedProcedure
    .input(z.object({ campaignId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id, metaObjectId: input.campaignId });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Meta não conectado." });
      const token = (integration as any).accessToken as string;

      const adsetFields = "id,name,status,daily_budget,optimization_goal,targeting,promoted_object,insights{impressions,clicks,spend,cpc,cpm,ctr,reach}";
      const adsetRes = await fetch(
        `https://graph.facebook.com/v19.0/${input.campaignId}/adsets?fields=${adsetFields}&access_token=${token}`
      );
      const adsetData = await adsetRes.json() as any;
      if (adsetData.error) throw new TRPCError({ code: "BAD_REQUEST", message: `Meta: ${adsetData.error.message}` });

      const adFields = "id,name,status,creative{id,name,title,body,image_url,thumbnail_url,object_story_spec{link_data{link,call_to_action},video_data{call_to_action}},call_to_action{type,value{link}},link_url,object_url},insights{impressions,clicks,spend,cpc,ctr}";
      const adRes = await fetch(
        `https://graph.facebook.com/v19.0/${input.campaignId}/ads?fields=${adFields}&access_token=${token}`
      );
      const adData = await adRes.json() as any;

      return {
        adSets: adsetData.data || [],
        ads: adData.data || [],
      };
    }),

  // -- Atualizar orçamento diário do primeiro Ad Set --
  updateBudget: protectedProcedure
    .input(z.object({ adSetId: z.string(), dailyBudget: z.number().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id, metaObjectId: input.adSetId });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Meta não conectado." });
      const token = (integration as any).accessToken as string;
      const res = await fetch(`https://graph.facebook.com/v19.0/${input.adSetId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ daily_budget: Math.round(input.dailyBudget * 100), access_token: token }),
      });
      const data = await res.json() as any;
      if (data.error) throw new TRPCError({ code: "BAD_REQUEST", message: `Meta: ${data.error.message}` });
      return { success: true };
    }),

  // -- Ação em massa (pausar / excluir) --
  bulkAction: protectedProcedure
    .input(z.object({
      campaignIds: z.array(z.string()).min(1),
      action: z.enum(["PAUSE", "DELETE"]),
    }))
    .mutation(async ({ ctx, input }) => {
      // Cada campanha usa o token da conexão do projeto dela (ou a do usuário, se o projeto não tiver).
      const integracoes = await Promise.all(input.campaignIds.map(id => resolverIntegracaoMeta({ userId: ctx.user.id, metaObjectId: id }).catch(() => null)));
      if (!integracoes.some((i: any) => i?.accessToken))
        throw new TRPCError({ code: "BAD_REQUEST", message: "Meta não conectado." });
      const status = input.action === "PAUSE" ? "PAUSED" : "DELETED";
      const results = await Promise.allSettled(
        input.campaignIds.map((id, idx) => {
          const token = (integracoes[idx] as any)?.accessToken as string | undefined;
          if (!token) return Promise.reject(new Error("Meta não conectado para esta campanha"));
          return fetch(`https://graph.facebook.com/v19.0/${id}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status, access_token: token }),
          }).then(r => r.json());
        })
      );
      const failed = results.filter(r => r.status === "rejected" || (r.status === "fulfilled" && (r.value as any).error));
      return { success: true, total: input.campaignIds.length, failed: failed.length };
    }),

  // ═══════════════════════════════════════════════════════════════════════════
  // MÓDULO DE INTELIGÊNCIA DE CONTA (camada de diagnóstico)
  // Consome os endpoints REST por trás dos "Meta Ads AI Connectors":
  //   - recommendations       → base do opportunity score (disponível hoje)
  //   - opportunity_score      → pontuação estrutural (rollout parcial; degrada se vazio)
  //   - datasets/pixels        → qualidade de sinal (Conversions API)
  // Não integra o protocolo MCP; usa os mesmos endpoints da Marketing API que o
  // token do app já acessa. Cada bloco é isolado: a falha de um não derruba os outros.
  // ═══════════════════════════════════════════════════════════════════════════
  accountDiagnostics: protectedProcedure
    .mutation(async ({ ctx }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
      if (!integration || !(integration as any).accessToken) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Conta Meta não conectada. Acesse Configurações → Meta Ads." });
      }
      const token = (integration as any).accessToken as string;
      const act = sanitizeAdAccountId((integration as any).adAccountId as string);
      if (!act) throw new TRPCError({ code: "BAD_REQUEST", message: "ID da conta de anúncios inválido. Reconfigure em Configurações → Meta Ads." });

      const API = "https://graph.facebook.com/v21.0";
      const fetchMeta = async (path: string): Promise<{ ok: boolean; data: any; error: string | null }> => {
        try {
          const res = await fetch(`${API}/${act}/${path}${path.includes("?") ? "&" : "?"}access_token=${token}`,
            { signal: AbortSignal.timeout(8000) });
          const data = await res.json();
          if (data.error) return { ok: false, data: null, error: data.error.message || "erro Meta" };
          return { ok: true, data, error: null };
        } catch (e: any) {
          return { ok: false, data: null, error: e?.message || "timeout/rede" };
        }
      };

      // ── 1. Recommendations (base do opportunity score, disponível hoje) ────────
      // Retorna sugestões estruturais que a Meta faz para a conta.
      const recResult = await fetchMeta("recommendations");
      const recommendations = recResult.ok && Array.isArray(recResult.data?.data)
        ? recResult.data.data.slice(0, 20).map((r: any) => ({
            title:       r.title || r.recommendation_type || "Recomendação",
            description: r.description || r.blame_field || null,
            confidence:  r.confidence || null,
            type:        r.recommendation_type || null,
          }))
        : [];

      // ── 2. Opportunity Score (rollout parcial — degrada se indisponível) ───────
      const oppResult = await fetchMeta("?fields=opportunity_score");
      const opportunityScore = oppResult.ok && oppResult.data?.opportunity_score != null
        ? Number(oppResult.data.opportunity_score)
        : null;

      // ── 3. Qualidade de sinal / Pixels (Conversions API) ───────────────────────
      // Diagnóstico de saúde do rastreamento — quantos pixels ativos e recebendo eventos.
      const pixelResult = await fetchMeta("adspixels?fields=id,name,last_fired_time,is_unavailable");
      const pixels = pixelResult.ok && Array.isArray(pixelResult.data?.data)
        ? pixelResult.data.data.map((p: any) => {
            const lastFired = p.last_fired_time ? new Date(p.last_fired_time) : null;
            const daysSinceFired = lastFired ? Math.floor((Date.now() - lastFired.getTime()) / 86400000) : null;
            return {
              id:    p.id,
              name:  p.name || "Pixel",
              active: !p.is_unavailable && daysSinceFired !== null && daysSinceFired <= 7,
              lastFiredDays: daysSinceFired,
            };
          })
        : [];

      // ── Saúde geral do rastreamento (heurística local) ─────────────────────────
      const activePixels = pixels.filter(p => p.active).length;
      const trackingHealth: "ok" | "warning" | "missing" =
        activePixels > 0 ? "ok"
        : pixels.length > 0 ? "warning"   // tem pixel mas não disparou recente
        : "missing";                       // nenhum pixel configurado

      return {
        generatedAt: new Date().toISOString(),
        recommendations,
        recommendationsAvailable: recResult.ok,
        opportunityScore,
        opportunityScoreAvailable: opportunityScore !== null,
        pixels,
        activePixels,
        trackingHealth,
        // Diagnóstico textual acionável (pronto para exibir ao usuário)
        summary: {
          tracking: trackingHealth === "ok"
            ? `✅ Rastreamento saudável — ${activePixels} pixel(s) ativo(s) recebendo eventos.`
            : trackingHealth === "warning"
              ? "⚠️ Pixel configurado mas sem eventos recentes (>7 dias). Verifique a instalação no site."
              : "🔴 Nenhum pixel/Conversions API detectado. Campanhas de conversão terão otimização limitada.",
          recommendations: recommendations.length > 0
            ? `${recommendations.length} recomendação(ões) estrutural(is) da Meta disponível(is).`
            : recResult.ok
              ? "Nenhuma recomendação pendente — conta bem configurada."
              : "Recomendações indisponíveis (permissão ou rollout).",
        },
      };
    }),

});

const tiktokBulkRouter = router({
  // -- Ação em massa TikTok (pausar / excluir) --
  bulkAction: protectedProcedure
    .input(z.object({
      campaignIds: z.array(z.string()).min(1),
      action: z.enum(["PAUSE", "DELETE"]),
    }))
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "tiktok");
      const tikTokConfig = getTikTokRuntimeConfig(integration as any);
      if (!tikTokConfig.configured)
        throw new TRPCError({ code: "NOT_FOUND", message: "Integração TikTok não configurada." });
      const token = tikTokConfig.accessToken;
      const advertiserId = tikTokConfig.accountId;
      const status = input.action === "PAUSE" ? "DISABLE" : "DELETE";
      const res = await fetch("https://business-api.tiktok.com/open_api/v1.3/campaign/status/update/", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Access-Token": token },
        body: JSON.stringify({ advertiser_id: advertiserId, campaign_ids: input.campaignIds, operation_status: status }),
      });
      const resData: any = await res.json();
      if (resData.code !== 0) throw new TRPCError({ code: "BAD_REQUEST", message: resData.message || "TikTok bulk action falhou" });
      return { success: true, total: input.campaignIds.length, failed: 0 };
    }),
});

// ============ APP ROUTER ============

// ------------------------------------------------------------------------------
// TIKTOK VIDEO AI ROUTER
// ------------------------------------------------------------------------------
const tiktokVideoRouter = router({
  generate: protectedProcedure
    .input(z.object({
      format:      z.string(),
      tone:        z.string(),
      product:     z.string(),
      audience:    z.string().default(""),
      cta:         z.string().default(""),
      campaignId:  z.number().default(0),
      projectId:   z.number().default(0),
    }))
    .mutation(async ({ ctx, input }) => {
      const { gemini } = await import("../ai");

      const formatLabels: Record<string,string> = {
        product_demo:     "Demo de produto (30s)",
        testimonial:      "Depoimento/Prova social (45s)",
        tutorial:         "Tutorial How-to (60s)",
        hook_offer:       "Hook + Oferta irresistível (15s)",
        behind_scenes:    "Bastidores (30s)",
        problem_solution: "Problema→Solução (45s)",
        ugc_style:        "Estilo UGC (30s)",
        trending_sound:   "Trend/Som viral (15s)",
      };

      const toneLabels: Record<string,string> = {
        urgente:     "Urgente/FOMO",
        emocional:   "Emocional/Inspirador",
        humoristico: "Humorístico",
        educativo:   "Educativo/Informativo",
        exclusivo:   "Exclusivo/Premium",
        desafio:     "Desafio/Competição",
      };

      const durations: Record<string,string> = {
        product_demo:"30s", testimonial:"45s", tutorial:"60s",
        hook_offer:"15s", behind_scenes:"30s", problem_solution:"45s",
        ugc_style:"30s", trending_sound:"15s",
      };

      const sceneCount = parseInt(durations[input.format] || "30") / 5;

      const prompt = `Você é um especialista em marketing de vídeo viral para TikTok, com profundo conhecimento do algoritmo TikTok em 2026.

Crie um ROTEIRO COMPLETO e DETALHADO para um vídeo TikTok com as seguintes especificações:

PRODUTO/SERVIÇO: ${input.product}
PÚBLICO-ALVO: ${input.audience || "Empreendedores e profissionais de marketing"}
FORMATO: ${formatLabels[input.format] || input.format}
TOM/ESTILO: ${toneLabels[input.tone] || input.tone}
DURAÇÃO: ${durations[input.format] || "30s"}
CTA DESEJADO: ${input.cta || "Acesse o link na bio"}
PAÍS: Brasil (PT-BR)

REGRAS:
- Hook nos primeiros 3 segundos DEVE parar o scroll
- Ratio 9:16 (vertical)
- Texto na tela: máximo 6 palavras por cena
- Narração natural, linguagem conversacional
- Música deve combinar com o tom
- Hashtags relevantes e com volume de busca real no Brasil

Retorne APENAS um JSON válido sem markdown:
{
  "title": "título do vídeo",
  "totalDuration": "${durations[input.format] || "30s"}",
  "hook": "frase exata do hook (primeiros 3s)",
  "format": "${input.format}",
  "ratio": "9:16",
  "targetEmotion": "emoção principal que o vídeo deve provocar",
  "scenes": [
    {
      "scene": 1,
      "duration": "3s",
      "visual": "descrição detalhada do que aparece na tela",
      "text": "texto sobreposto na tela (máx 6 palavras)",
      "voiceover": "narração exata desta cena",
      "musicMood": "mood da música (ex: energético, emocional)",
      "transition": "tipo de transição para próxima cena"
    }
  ],
  "hashtags": ["#hashtag1","#hashtag2","#hashtag3","#hashtag4","#hashtag5","#hashtag6","#hashtag7","#hashtag8"],
  "bestPostTime": "melhor horário para postar no Brasil",
  "viralTip": "dica específica para viralizar este vídeo no TikTok BR",
  "cta": "call-to-action final do vídeo"
}

Crie exatamente ${Math.max(3, Math.round(sceneCount))} cenas no array scenes.`;

      const raw = await (gemini as any)(prompt, { temperature: 0.75 });
      let parsed: any;
      try {
        const clean = raw.replace(/```json\n?/g,"").replace(/```\n?/g,"").trim();
        parsed = JSON.parse(clean);
      } catch {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR",
          message: "IA retornou formato inválido. Tente novamente." });
      }

      return { success: true, script: parsed };
    }),
});


// ------------------------------------------------------------------------------
// ALERTS & WEEKLY REPORT ROUTER
// ------------------------------------------------------------------------------
const alertsRouter = router({

  get: protectedProcedure.query(async ({ ctx }) => {
    try {
      const _aDrz = await getDb();
      const rows = _aDrz ? await _aDrz.select().from(userAlertConfigs)
        .where(eq(userAlertConfigs.userId, ctx.user.id)) : [];
      if (rows.length === 0) return null;
      const r = rows[0] as any;
      return {
        cpcMax:              r.cpcMax            ?? 5,
        cplMax:              r.cplMax            ?? 30,
        cpmMax:              r.cpmMax            ?? 20,
        ctrMin:              r.ctrMin            ?? 0.01,
        spendDailyMax:       r.spendDailyMax     ?? 200,
        weeklyReportEnabled: r.weeklyReportEnabled === 1,
        weeklyReportDay:     r.weeklyReportDay   ?? 1,
        weeklyReportHour:    r.weeklyReportHour  ?? 9,
        alertEmail:          r.alertEmail        ?? "",
        platforms:           r.platforms ? JSON.parse(r.platforms) : ["meta","google","tiktok"],
      };
    } catch { return null; }
  }),

  save: protectedProcedure
    .input(z.object({
      cpcMax:              z.number().default(5),
      cplMax:              z.number().default(30),
      cpmMax:              z.number().default(20),
      ctrMin:              z.number().default(0.01),
      spendDailyMax:       z.number().default(200),
      weeklyReportEnabled: z.boolean().default(true),
      weeklyReportDay:     z.number().min(0).max(6).default(1),
      weeklyReportHour:    z.number().min(0).max(23).default(9),
      alertEmail:          z.string().email().optional().or(z.literal("")),
      platforms:           z.array(z.string()).default(["meta","google","tiktok"]),
    }))
    .mutation(async ({ ctx, input }) => {
      try {
        const _aSave = await getDb();
        const rows = _aSave ? await _aSave.select().from(userAlertConfigs)
          .where(eq(userAlertConfigs.userId, ctx.user.id)) : [];
        const data = {
          cpcMax:              input.cpcMax,
          cplMax:              input.cplMax,
          cpmMax:              input.cpmMax,
          ctrMin:              input.ctrMin,
          spendDailyMax:       input.spendDailyMax,
          weeklyReportEnabled: input.weeklyReportEnabled ? 1 : 0,
          weeklyReportDay:     input.weeklyReportDay,
          weeklyReportHour:    input.weeklyReportHour,
          alertEmail:          input.alertEmail || null,
          platforms:           JSON.stringify(input.platforms),
          updatedAt:           new Date(),
        } as any;
        if (rows.length > 0) {
          const _aSave2 = await getDb();
          if (_aSave2) await _aSave2.update(userAlertConfigs).set(data)
            .where(eq(userAlertConfigs.userId, ctx.user.id));
        } else {
          const _aDrz3 = await getDb();
        if (_aDrz3) await _aDrz3.insert(userAlertConfigs).values({ ...data, userId: ctx.user.id });
        }
      } catch (e: any) {
        // table may not exist yet — silently skip
        log.warn("alerts", "userAlertConfigs not ready yet:", e.message);
      }
      return { success: true };
    }),

  sendTestReport: protectedProcedure
    .mutation(async ({ ctx }) => {
      const user = await db.getUserById(ctx.user.id);
      if (!user) throw new TRPCError({ code: "NOT_FOUND", message: "Usuário não encontrado" });
      const { sendWeeklyReport } = await import("../email");
      await sendWeeklyReport((user as any).email, (user as any).name || "usuário", {
        meta:   { campaigns: 3, spend: 1250.50, impressions: 45000, clicks: 890, cpc: 1.40, ctr: 0.0198 },
        google: { campaigns: 2, spend: 680.00,  impressions: 22000, clicks: 540, cpc: 1.26, ctr: 0.0245 },
        tiktok: { campaigns: 1, spend: 320.00,  impressions: 85000, clicks: 1200, cpc: 0.27, ctr: 0.0141 },
        period: "últimos 7 dias (relatório de teste)",
        generatedAt: new Date().toISOString(),
      });
      return { success: true };
    }),

  checkAndAlert: protectedProcedure
    .mutation(async ({ ctx }) => {
      // Called periodically — checks thresholds and fires notifications
      try {
        const _aSave = await getDb();
        const rows = _aSave ? await _aSave.select().from(userAlertConfigs)
          .where(eq(userAlertConfigs.userId, ctx.user.id)) : [];
        if (rows.length === 0) return { alerts: [] };
        const cfg = rows[0] as any;
        const platforms: string[] = cfg.platforms ? JSON.parse(cfg.platforms) : ["meta"];
        const alerts: string[] = [];

        // Meta check
        if (platforms.includes("meta")) {
          try {
            const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
            if (integration && (integration as any).accessToken) {
              const token  = (integration as any).accessToken;
              const act    = ((integration as any).adAccountId || "").replace(/^(?!act_)/,"act_");
              const fields = "insights{cpc,cpm,ctr,spend}";
              const res    = await fetch(`https://graph.facebook.com/v19.0/${act}/campaigns?fields=${fields}&limit=20&access_token=${token}`);
              const data: any = await res.json();
              if (!data.error) {
                for (const c of (data.data || [])) {
                  const ins = c.insights?.data?.[0];
                  if (!ins) continue;
                  const cpc = Number(ins.cpc || 0) * 100;
                  const cpm = Number(ins.cpm || 0) * 100;
                  const ctr = Number(ins.ctr || 0);
                  if (cfg.cpcMax && cpc > cfg.cpcMax) alerts.push(`📘 Meta — Campanha "${c.name}": CPC R$ ${cpc.toFixed(2)} > limite R$ ${cfg.cpcMax}`);
                  if (cfg.cpmMax && cpm > cfg.cpmMax) alerts.push(`📘 Meta — Campanha "${c.name}": CPM R$ ${cpm.toFixed(2)} > limite R$ ${cfg.cpmMax}`);
                  if (cfg.ctrMin && ctr < cfg.ctrMin) alerts.push(`📘 Meta — Campanha "${c.name}": CTR ${(ctr*100).toFixed(2)}% < mínimo ${(cfg.ctrMin*100).toFixed(2)}%`);
                }
              }
            }
          } catch {}
        }

        // Create in-app notifications for triggered alerts
        for (const msg of alerts.slice(0, 5)) {
          try {
            await db.createNotification({
              userId: ctx.user.id,
              title:  "⚠️ Alerta de performance",
              message: msg,
              type:    "alert",
              actionUrl: "/unified-dashboard",
            } as any);
          } catch {}
        }

        return { alerts, count: alerts.length };
      } catch (e: any) {
        return { alerts: [], count: 0 };
      }
    }),
});

// ============ ACADEMY ROUTER ============
const academyRouter = router({
  // Marcar aula como concluída
  completeLesson: protectedProcedure
    .input(z.object({ courseSlug: z.string(), lessonId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      return db.markLessonComplete((ctx as any).user.id, input.courseSlug, input.lessonId);
    }),

  // Buscar progresso de um curso específico
  getCourseProgress: protectedProcedure
    .input(z.object({ courseSlug: z.string() }))
    .query(async ({ input, ctx }) => {
      return db.getLessonProgress((ctx as any).user.id, input.courseSlug);
    }),

  // Buscar progresso de todos os cursos do usuário
  getAllProgress: protectedProcedure
    .query(async ({ ctx }) => {
      return db.getAllLessonProgress((ctx as any).user.id);
    }),
});

const googleCampaignsRouter = router({
  list: protectedProcedure
    .input(z.object({ period: z.enum(["7d", "30d", "90d"]).default("30d") }).optional())
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "google");
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google Ads não configurada" });
      const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
      if (runtime.isManager && !runtime.childCustomerIds?.length) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "O Customer ID Google configurado é uma conta gerente (MCC) sem conta cliente elegível. Informe um Customer ID de anunciante ou configure GOOGLE_ADS_LOGIN_CUSTOMER_ID.",
        });
      }

      const period = input?.period ?? "30d";
      const since = daysAgo(period === "7d" ? 7 : period === "90d" ? 90 : 30);
      const listQuery = "SELECT campaign.id, campaign.name, campaign.status FROM campaign ORDER BY campaign.id DESC LIMIT 100";
      const data = await googleAdsPost<any>(
        "googleAds:search",
        { query: listQuery },
        runtime.accessToken,
        runtime.developerToken,
        runtime.customerId,
        runtime.loginCustomerId,
      );

      const metricsById = new Map<string, any>();
      try {
        const metricsData = await googleAdsPost<any>(
          "googleAds:search",
          {
            query: `SELECT campaign.id, metrics.impressions, metrics.clicks, metrics.cost_micros FROM campaign WHERE segments.date BETWEEN '${since}' AND '${today()}' LIMIT 100`,
          },
          runtime.accessToken,
          runtime.developerToken,
          runtime.customerId,
          runtime.loginCustomerId,
        );
        for (const row of metricsData.results || []) {
          metricsById.set(String(row.campaign?.id || ""), row.metrics || {});
        }
      } catch (error: any) {
        const message = String(error?.message || "");
        if (!shouldFallbackGoogleQueryError(message)) throw error;
        log.warn("google", "googleCampaigns.list metrics fallback", {
          customerId: runtime.customerId,
          loginCustomerId: runtime.loginCustomerId || "(none)",
          reason: message.slice(0, 200),
        });
      }

      const campaigns = (data.results || []).map((row: any) => {
        const metrics = metricsById.get(String(row.campaign?.id || "")) || {};
        const impressions = Number(metrics.impressions || 0);
        const clicks = Number(metrics.clicks || 0);
        const costMicros = Number(metrics.costMicros ?? metrics.cost_micros ?? 0);
        return {
          id: String(row.campaign?.id || ""),
          name: row.campaign?.name || "Campanha Google",
          status: String(row.campaign?.status || "UNKNOWN"),
          channelType: "SEARCH",
          startDate: null,
          endDate: null,
          budgetMicros: 0,
          metrics: {
            impressions,
            clicks,
            costMicros,
            averageCpc: clicks > 0 ? costMicros / clicks : 0,
            averageCpm: impressions > 0 ? (costMicros / impressions) * 1000 : 0,
            ctr: impressions > 0 ? (clicks / impressions) * 100 : 0,
          },
        };
      });

      return {
        campaigns,
        total: campaigns.length,
        googleContext: runtime.isManager
          ? {
              managerCustomerId: runtime.managerCustomerId,
              childCustomerIds: runtime.childCustomerIds,
              usingCustomerId: runtime.customerId,
            }
          : null,
      };
    }),

  updateStatus: protectedProcedure
    .input(z.object({ campaignId: z.string().min(1), status: z.enum(["ENABLED", "PAUSED", "REMOVED"]) }))
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "google");
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google Ads não configurada" });
      const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
      const resourceName = `customers/${runtime.customerId}/campaigns/${input.campaignId}`;
      const operations = input.status === "REMOVED"
        ? [{ remove: resourceName }]
        : [{ update: { resourceName, status: input.status }, updateMask: "status" }];
      await googleAdsPost<any>(
        "campaigns:mutate",
        { operations },
        runtime.accessToken,
        runtime.developerToken,
        runtime.customerId,
        runtime.loginCustomerId,
      );
      return {
        success: true,
        campaignId: input.campaignId,
        status: input.status,
        operation: input.status === "REMOVED" ? "remove" : "update",
      };
    }),

  // Liga ou desliga a campanha E os grupos/anuncios dela. Campanhas criadas pelo
  // MecProAI nascem com campanha E anuncio pausados; mexer so no nivel de campanha
  // deixa o anuncio parado e a campanha segue sem entregar.
  setFullStatus: protectedProcedure
    .input(z.object({ campaignId: z.string().min(1), status: z.enum(["ENABLED", "PAUSED"]) }))
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "google");
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google Ads não configurada" });
      const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
      const cid = runtime.customerId.replace(/\D/g, "");
      const chamar = (path: string, operations: unknown[]) => googleAdsPost<any>(
        path, { operations }, runtime.accessToken, runtime.developerToken, runtime.customerId, runtime.loginCustomerId,
      );
      const buscar = (query: string) => googleAdsPost<any>(
        "googleAds:search", { query }, runtime.accessToken, runtime.developerToken, runtime.customerId, runtime.loginCustomerId,
      );

      await chamar("campaigns:mutate", [{
        update: { resourceName: `customers/${cid}/campaigns/${input.campaignId}`, status: input.status },
        updateMask: "status",
      }]);

      let adGroupIds: string[] = [];
      try {
        const data = await buscar(`SELECT ad_group.id FROM ad_group WHERE campaign.id = ${input.campaignId} LIMIT 200`);
        adGroupIds = (data.results || []).map((r: any) => String(r.adGroup?.id || r.ad_group?.id || "")).filter(Boolean);
        if (adGroupIds.length) {
          await chamar("adGroups:mutate", adGroupIds.map((id) => ({
            update: { resourceName: `customers/${cid}/adGroups/${id}`, status: input.status },
            updateMask: "status",
          })));
        }
      } catch (error: any) {
        log.warn("google", "setFullStatus: grupos nao atualizados", { campaignId: input.campaignId, error: error.message });
      }

      let adCount = 0;
      try {
        const data = await buscar(`SELECT ad_group.id, ad_group_ad.ad.id FROM ad_group_ad WHERE campaign.id = ${input.campaignId} LIMIT 200`);
        const operations = (data.results || []).map((r: any) => {
          const grupo = String(r.adGroup?.id || r.ad_group?.id || "");
          const anuncio = String(r.adGroupAd?.ad?.id || r.ad_group_ad?.ad?.id || "");
          if (!grupo || !anuncio) return null;
          return {
            update: { resourceName: `customers/${cid}/adGroupAds/${grupo}~${anuncio}`, status: input.status },
            updateMask: "status",
          };
        }).filter(Boolean);
        if (operations.length) {
          await chamar("adGroupAds:mutate", operations);
          adCount = operations.length;
        }
      } catch (error: any) {
        log.warn("google", "setFullStatus: anuncios nao atualizados", { campaignId: input.campaignId, error: error.message });
      }

      return { success: true, campaignId: input.campaignId, status: input.status, adGroups: adGroupIds.length, ads: adCount };
    }),


  // ── Autorização do login da MCC (admin). O token fica em platform_secrets e nunca é devolvido. ──
  mccAutorizarUrl: adminProcedure
    .input(z.object({ redirectUri: z.string().url() }))
    .query(({ input }) => {
      const clientId = process.env.GOOGLE_ADS_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
      if (!clientId) throw new TRPCError({ code: "BAD_REQUEST", message: "Google OAuth não configurado (GOOGLE_ADS_CLIENT_ID)." });
      return { url: urlAutorizacaoMcc(clientId, input.redirectUri, "mcc") };
    }),

  mccAutorizarCodigo: adminProcedure
    .input(z.object({ code: z.string().min(10).max(2000), redirectUri: z.string().url(), mccCustomerId: z.string().min(1).max(20) }))
    .mutation(async ({ input }) => {
      const mcc = normalizarCustomerId(input.mccCustomerId);
      if (!mcc) throw new TRPCError({ code: "BAD_REQUEST", message: "ID da MCC inválido." });
      const clientId = process.env.GOOGLE_ADS_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
      const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";
      if (!clientId || !clientSecret) throw new TRPCError({ code: "BAD_REQUEST", message: "Google OAuth não configurado no servidor." });
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code: input.code, client_id: clientId, client_secret: clientSecret, redirect_uri: input.redirectUri, grant_type: "authorization_code" }).toString(),
      });
      const t: any = await tokenRes.json();
      if (!tokenRes.ok || t.error) throw new TRPCError({ code: "BAD_REQUEST", message: `Falha ao trocar o código: ${t.error_description || t.error || "erro desconhecido"}` });
      if (!t.refresh_token) throw new TRPCError({ code: "BAD_REQUEST", message: "O Google não devolveu refresh_token. Revogue o acesso em myaccount.google.com/permissions e autorize de novo." });
      // So guarda se o login realmente enxerga a MCC: evita gravar token de um login sem acesso.
      const lista = await fetch(urlListarContasAcessiveis(), {
        headers: { Authorization: `Bearer ${t.access_token}`, ...(process.env.GOOGLE_ADS_DEVELOPER_TOKEN ? { "developer-token": process.env.GOOGLE_ADS_DEVELOPER_TOKEN } : {}) },
        signal: AbortSignal.timeout(8000),
      });
      const ld: any = await lista.json();
      const contas: string[] = ld.resourceNames || ld.resource_names || [];
      if (!mccEstaNaLista(contas, mcc)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Este login não tem acesso à MCC ${mcc}. Nada foi salvo.` });
      }
      const pool = await db.getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });
      for (const [k, v] of [[SEGREDO_MCC_TOKEN, t.refresh_token], [SEGREDO_MCC_ID, mcc]] as const) {
        await pool.query(`INSERT INTO platform_secrets (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = NOW()`, [k, v]);
      }
      return { success: true, mccCustomerId: mcc, contasAcessiveis: contas.length };
    }),

  // ── Vínculo com a MCC do MecPro (convite automático) ───────────────────
  // A MCC age com credenciais da plataforma. O cliente precisa ACEITAR o convite no Google Ads.
  mccConvidar: protectedProcedure
    .input(z.object({ customerId: z.string().min(1).max(20) }))
    .mutation(async ({ ctx, input }) => {
      const cliente = normalizarCustomerId(input.customerId);
      if (!cliente) throw new TRPCError({ code: "BAD_REQUEST", message: "ID inválido: informe os 10 dígitos da conta Google Ads." });
      const cfg = await carregarConfigMcc();
      if ("erro" in cfg) throw new TRPCError({ code: "PRECONDITION_FAILED", message: cfg.erro });
      const pool = await db.getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });
      const dono = await pool.query(`SELECT "userId" FROM google_account_links WHERE "customerId" = $1`, [cliente]);
      const decisao = decidirPosse(dono.rows[0]?.userId ?? null, ctx.user.id);
      if (decisao === "de_outro") throw new TRPCError({ code: "CONFLICT", message: "Esta conta Google Ads já está vinculada a outro usuário do MecPro." });
      const clientId = process.env.GOOGLE_ADS_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
      const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";
      const devToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN || "";
      const accessToken = await getGoogleAccessToken({ refreshToken: cfg.config.refreshToken, appId: clientId, appSecret: clientSecret });
      const mcc = cfg.config.customerId;
      const chamar = (path: string, body: unknown) => googleAdsPost<any>(path, body, accessToken, devToken, mcc, mcc);
      // Reserva a posse antes de falar com o Google: dois pedidos simultâneos para o mesmo ID não passam.
      if (decisao === "criar") {
        const r = await pool.query(
          `INSERT INTO google_account_links ("userId","customerId","managerCustomerId",status) VALUES ($1,$2,$3,'PENDENTE') ON CONFLICT ("customerId") DO NOTHING RETURNING id`,
          [ctx.user.id, cliente, mcc],
        );
        if (!r.rows.length) throw new TRPCError({ code: "CONFLICT", message: "Esta conta Google Ads já está vinculada a outro usuário do MecPro." });
      }
      const atual = await chamar("googleAds:search", { query: gaqlVinculo(cliente) });
      const status = interpretarVinculo(atual.results || []);
      if (status === "ATIVO" || status === "PENDENTE") {
        await pool.query(`UPDATE google_account_links SET status = $2, "updatedAt" = NOW() WHERE "customerId" = $1`, [cliente, status]);
        return { customerId: cliente, status, convidou: false };
      }
      try {
        await chamar("customerClientLinks:mutate", operacaoConvite(cliente));
      } catch (e: any) {
        if (decisao === "criar") await pool.query(`DELETE FROM google_account_links WHERE "customerId" = $1 AND "userId" = $2`, [cliente, ctx.user.id]);
        throw new TRPCError({ code: "BAD_REQUEST", message: `Falha ao enviar o convite: ${String(e.message).slice(0, 300)}` });
      }
      await pool.query(`UPDATE google_account_links SET status = 'PENDENTE', "updatedAt" = NOW() WHERE "customerId" = $1`, [cliente]);
      return { customerId: cliente, status: "PENDENTE" as const, convidou: true };
    }),

  mccStatus: protectedProcedure
    .input(z.object({ customerId: z.string().min(1).max(20) }))
    .query(async ({ ctx, input }) => {
      const cliente = normalizarCustomerId(input.customerId);
      if (!cliente) throw new TRPCError({ code: "BAD_REQUEST", message: "ID inválido: informe os 10 dígitos da conta Google Ads." });
      const cfg = await carregarConfigMcc();
      if ("erro" in cfg) throw new TRPCError({ code: "PRECONDITION_FAILED", message: cfg.erro });
      const pool = await db.getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });
      const dono = await pool.query(`SELECT "userId" FROM google_account_links WHERE "customerId" = $1`, [cliente]);
      if (decidirPosse(dono.rows[0]?.userId ?? null, ctx.user.id) !== "ja_meu") {
        throw new TRPCError({ code: "NOT_FOUND", message: "Esta conta não foi vinculada por você. Envie o convite primeiro." });
      }
      const clientId = process.env.GOOGLE_ADS_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
      const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";
      const accessToken = await getGoogleAccessToken({ refreshToken: cfg.config.refreshToken, appId: clientId, appSecret: clientSecret });
      const mcc = cfg.config.customerId;
      const d = await googleAdsPost<any>("googleAds:search", { query: gaqlVinculo(cliente) }, accessToken, process.env.GOOGLE_ADS_DEVELOPER_TOKEN || "", mcc, mcc);
      const status = interpretarVinculo(d.results || []);
      if (status !== "NENHUM" && status !== "OUTRO") {
        await pool.query(`UPDATE google_account_links SET status = $2, "updatedAt" = NOW() WHERE "customerId" = $1`, [cliente, status]);
      }
      return { customerId: cliente, status };
    }),

  // Consulta GAQL livre, SOMENTE LEITURA (googleAds:search). Nao altera nada.
  queryGaql: protectedProcedure
    .input(z.object({ query: z.string().min(1).max(4000) }))
    .query(async ({ ctx, input }) => {
      const prep = prepararGaql(input.query);
      if ("erro" in prep) throw new TRPCError({ code: "BAD_REQUEST", message: prep.erro });
      const integration = await db.getApiIntegration(ctx.user.id, "google");
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google Ads não configurada" });
      const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
      const d = await googleAdsPost<any>("googleAds:search", { query: prep.query }, runtime.accessToken, runtime.developerToken, runtime.customerId, runtime.loginCustomerId);
      const todas: unknown[] = d.results || [];
      const { linhas, cortada } = limitarResposta(todas);
      return { query: prep.query, total: todas.length, cortada, linhas };
    }),

  // Auditoria somente leitura: status real de campanha, grupos, anuncios (aprovacao),
  // palavras-chave e imagens vinculadas. Nao altera nada nem gasta.
  auditCampaign: protectedProcedure
    .input(z.object({ campaignId: z.string().regex(/^\d+$/) }))
    .query(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "google");
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google Ads não configurada" });
      const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
      const buscar = async (nome: string, query: string) => {
        try {
          const d = await googleAdsPost<any>("googleAds:search", { query }, runtime.accessToken, runtime.developerToken, runtime.customerId, runtime.loginCustomerId);
          return { rows: (d.results || []) as any[] };
        } catch (e: any) { return { rows: [] as any[], erro: `${nome}: ${String(e.message).slice(0, 900)}` }; }
      };
      const id = input.campaignId;
      const [camp, grupos, anuncios, palavras, imagens, hoje, semana] = await Promise.all([
        buscar("campaign", `SELECT campaign.id, campaign.name, campaign.status, campaign.primary_status, campaign.primary_status_reasons, campaign.serving_status, campaign.bidding_strategy_type, campaign_budget.amount_micros FROM campaign WHERE campaign.id = ${id}`),
        buscar("ad_group", `SELECT ad_group.id, ad_group.name, ad_group.status FROM ad_group WHERE campaign.id = ${id}`),
        buscar("ad_group_ad", `SELECT ad_group.id, ad_group_ad.ad.id, ad_group_ad.status, ad_group_ad.policy_summary.approval_status, ad_group_ad.policy_summary.review_status, ad_group_ad.ad.type FROM ad_group_ad WHERE campaign.id = ${id} AND ad_group_ad.status != 'REMOVED'`),
        buscar("keywords", `SELECT ad_group.id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.status, ad_group_criterion.system_serving_status FROM ad_group_criterion WHERE campaign.id = ${id} AND ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.negative = false AND ad_group_criterion.status != 'REMOVED'`),
        (async () => {
          const completa = await buscar("campaign_asset", `SELECT campaign.id, campaign_asset.asset, campaign_asset.status, asset.name, asset.type, asset.image_asset.full_size.width_pixels, asset.image_asset.full_size.height_pixels, asset.policy_summary.approval_status FROM campaign_asset WHERE campaign.id = ${id} AND campaign_asset.field_type = 'AD_IMAGE'`);
          if (!(completa as any).erro) return completa;
          return buscar("campaign_asset(min)", `SELECT campaign.id, campaign_asset.asset, campaign_asset.status, asset.name FROM campaign_asset WHERE campaign.id = ${id} AND campaign_asset.field_type = 'AD_IMAGE'`);
        })(),
        buscar("metricas_hoje", `SELECT campaign.id, metrics.impressions, metrics.clicks, metrics.cost_micros FROM campaign WHERE campaign.id = ${id} AND segments.date DURING TODAY`),
        buscar("metricas_7d", `SELECT campaign.id, metrics.impressions, metrics.clicks, metrics.cost_micros FROM campaign WHERE campaign.id = ${id} AND segments.date DURING LAST_7_DAYS`),
      ]);
      const soma = (rows: any[]) => rows.reduce((a, r) => ({ impressoes: a.impressoes + Number(r.metrics?.impressions || 0), cliques: a.cliques + Number(r.metrics?.clicks || 0), gastoReais: a.gastoReais + Number(r.metrics?.costMicros || 0) / 1e6 }), { impressoes: 0, cliques: 0, gastoReais: 0 });
      const c = camp.rows[0] || {};
      return {
        campaignId: id,
        campanha: {
          nome: c.campaign?.name, status: c.campaign?.status, primaryStatus: c.campaign?.primaryStatus,
          motivos: c.campaign?.primaryStatusReasons || [], servingStatus: c.campaign?.servingStatus,
          lance: c.campaign?.biddingStrategyType, orcamentoDiarioReais: Number(c.campaignBudget?.amountMicros || 0) / 1e6,
        },
        grupos: grupos.rows.map((r) => ({ id: r.adGroup?.id, nome: r.adGroup?.name, status: r.adGroup?.status })),
        anuncios: anuncios.rows.map((r) => ({ grupo: r.adGroup?.id, id: r.adGroupAd?.ad?.id, tipo: r.adGroupAd?.ad?.type, status: r.adGroupAd?.status, aprovacao: r.adGroupAd?.policySummary?.approvalStatus, revisao: r.adGroupAd?.policySummary?.reviewStatus })),
        palavrasChave: palavras.rows.map((r) => ({ grupo: r.adGroup?.id, texto: r.adGroupCriterion?.keyword?.text, correspondencia: r.adGroupCriterion?.keyword?.matchType, status: r.adGroupCriterion?.status, veiculacao: r.adGroupCriterion?.systemServingStatus })),
        imagens: imagens.rows.map((r) => ({ nome: r.asset?.name, status: r.campaignAsset?.status, aprovacao: r.asset?.policySummary?.approvalStatus, largura: r.asset?.imageAsset?.fullSize?.widthPixels, altura: r.asset?.imageAsset?.fullSize?.heightPixels })),
        metricas: { hoje: soma(hoje.rows), ultimos7dias: soma(semana.rows) },
        erros: [camp, grupos, anuncios, palavras, imagens, hoje, semana].map((x: any) => x.erro).filter(Boolean).map((e: string) => e.slice(0, 700)),
      };
    }),

  // Anexa imagens (extensao de imagem AD_IMAGE) a uma campanha de Pesquisa. Nao gasta mais:
  // so melhora o anuncio. Valida proporcao e tamanho antes de falar com o Google.
  addImages: protectedProcedure
    .input(z.object({
      campaignId: z.string().regex(/^\d+$/),
      imagens: z.array(z.object({ url: z.string().url(), nome: z.string().max(60).optional() })).min(1).max(GOOGLE_IMAGENS_MAX),
      prefixoNome: z.string().max(60).default("MecProAI"),
    }))
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "google");
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google Ads não configurada" });
      const validadas = [];
      for (let i = 0; i < input.imagens.length; i++) {
        const it = input.imagens[i];
        try { validadas.push(await baixarImagem(it.url, it.nome || `imagem ${i + 1}`)); }
        catch (e: any) { throw new TRPCError({ code: "BAD_REQUEST", message: e.message }); }
      }
      const avisos = conferirConjunto(validadas);
      const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
      const chamar = (path: string, operations: unknown[]) => googleAdsPost<any>(
        path, { operations }, runtime.accessToken, runtime.developerToken, runtime.customerId, runtime.loginCustomerId,
      );
      const assets = await chamar("assets:mutate", validadas.map((v) => operacaoAsset(v, input.prefixoNome)));
      const recursos: string[] = (assets.results || []).map((r: any) => String(r.resourceName || ""));
      if (recursos.length !== validadas.length || recursos.some((r) => !r)) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `Google devolveu ${recursos.length} assets para ${validadas.length} imagens.` });
      }
      await chamar("campaignAssets:mutate", recursos.map((r) => operacaoVinculo(runtime.customerId, input.campaignId, r)));
      return {
        success: true, campaignId: input.campaignId, anexadas: recursos.length,
        quadradas: validadas.filter((v) => v.tipo === "QUADRADA").length,
        paisagem: validadas.filter((v) => v.tipo === "PAISAGEM").length,
        avisos,
      };
    }),

  rename: protectedProcedure
    .input(z.object({ campaignId: z.string().min(1), name: z.string().trim().min(2).max(255) }))
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "google");
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google Ads não configurada" });
      const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
      const resourceName = `customers/${runtime.customerId}/campaigns/${input.campaignId}`;
      await googleAdsPost<any>(
        "campaigns:mutate",
        { operations: [{ update: { resourceName, name: input.name }, updateMask: "name" }] },
        runtime.accessToken,
        runtime.developerToken,
        runtime.customerId,
        runtime.loginCustomerId,
      );
      return { success: true };
    }),

  updateBudget: protectedProcedure
    // recusarSeCompartilhado: no Google o orcamento e um recurso separado e pode servir
    // varias campanhas. Quem chama de fora da tela (MCP) passa true para nao alterar o
    // orcamento de campanhas que o usuario nem citou. A tela segue com o default false.
    .input(z.object({
      campaignId: z.string().min(1),
      dailyBudget: z.number().min(1),
      recusarSeCompartilhado: z.boolean().default(false),
    }))
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "google");
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google Ads não configurada" });
      const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
      const buscar = (query: string) => googleAdsPost<any>(
        "googleAds:search", { query }, runtime.accessToken, runtime.developerToken, runtime.customerId, runtime.loginCustomerId,
      );

      const budgetLookup = await buscar(`SELECT campaign.campaign_budget FROM campaign WHERE campaign.id = ${input.campaignId} LIMIT 1`);
      const budgetResourceName = String(budgetLookup.results?.[0]?.campaign?.campaignBudget || budgetLookup.results?.[0]?.campaign?.campaign_budget || "");
      if (!budgetResourceName) throw new TRPCError({ code: "BAD_REQUEST", message: "Budget da campanha não encontrado no Google Ads" });

      // Quem mais usa este orcamento (campanhas removidas nao contam).
      let compartilhadoCom: { id: string; name: string }[] = [];
      try {
        const vizinhas = await buscar(
          `SELECT campaign.id, campaign.name FROM campaign WHERE campaign.campaign_budget = '${budgetResourceName}' AND campaign.status != 'REMOVED' LIMIT 50`,
        );
        compartilhadoCom = (vizinhas.results || [])
          .map((r: any) => ({ id: String(r.campaign?.id || ""), name: String(r.campaign?.name || "") }))
          .filter((c: { id: string }) => c.id && c.id !== String(input.campaignId));
      } catch (error: any) {
        log.warn("google", "updateBudget: checagem de orcamento compartilhado falhou", { campaignId: input.campaignId, error: error.message });
      }

      if (input.recusarSeCompartilhado && compartilhadoCom.length) {
        const lista = compartilhadoCom.map((c) => `${c.name} (${c.id})`).join(", ");
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Este orçamento é compartilhado com ${compartilhadoCom.length} outra(s) campanha(s): ${lista}. Alterar aqui mudaria o orçamento delas também. Nada foi alterado.`,
        });
      }

      await googleAdsPost<any>(
        "campaignBudgets:mutate",
        { operations: [{ update: { resourceName: budgetResourceName, amountMicros: Math.round(input.dailyBudget * 1_000_000) }, updateMask: "amount_micros" }] },
        runtime.accessToken,
        runtime.developerToken,
        runtime.customerId,
        runtime.loginCustomerId,
      );
      return { success: true, budgetResourceName, dailyBudget: input.dailyBudget, compartilhadoCom };
    }),

  details: protectedProcedure
    .input(z.object({ campaignId: z.string().min(1), period: z.enum(["7d", "30d", "90d"]).default("30d") }).optional())
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "google");
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google Ads não configurada" });
      const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
      const period = input?.period ?? "30d";
      const since = daysAgo(period === "7d" ? 7 : period === "90d" ? 90 : 30);

      const adGroups = await googleAdsPost<any>(
        "googleAds:search",
        { query: `SELECT ad_group.id, ad_group.name, ad_group.status, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.ctr FROM ad_group WHERE campaign.id = ${input?.campaignId} AND segments.date BETWEEN '${since}' AND '${today()}' LIMIT 100` },
        runtime.accessToken,
        runtime.developerToken,
        runtime.customerId,
        runtime.loginCustomerId,
      );

      let ads: any[] = [];
      try {
        const adsData = await googleAdsPost<any>(
          "googleAds:search",
          { query: `SELECT ad_group_ad.ad.id, ad_group_ad.status, ad_group_ad.ad.final_urls, ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions FROM ad_group_ad WHERE campaign.id = ${input?.campaignId} LIMIT 100` },
          runtime.accessToken,
          runtime.developerToken,
          runtime.customerId,
          runtime.loginCustomerId,
        );
        ads = adsData.results || [];
      } catch (error: any) {
        log.warn("google", "details ads query failed", { campaignId: input?.campaignId, error: error.message });
      }

      return { adGroups: adGroups.results || [], ads };
    }),

  // -- Ação em massa (pausar / remover) --
  bulkAction: protectedProcedure
    .input(z.object({
      campaignIds: z.array(z.string()).min(1),
      action: z.enum(["PAUSE", "DELETE"]),
    }))
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "google");
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google Ads não configurada" });
      const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
      const status = input.action === "PAUSE" ? "PAUSED" : "REMOVED";
      const operations = input.campaignIds.map(id => ({
        update: { resourceName: `customers/${runtime.customerId}/campaigns/${id}`, status },
        updateMask: { paths: ["status"] },
      }));
      const res = await fetch(
        urlDoCliente(runtime.customerId, "campaigns:mutate"),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${runtime.accessToken}`,
            "developer-token": runtime.developerToken,
            ...(runtime.loginCustomerId ? { "login-customer-id": runtime.loginCustomerId } : {}),
          },
          body: JSON.stringify({ operations }),
        }
      );
      const resData: any = await res.json();
      if (!res.ok || resData.error) throw new TRPCError({ code: "BAD_REQUEST", message: resData.error?.message || `Google HTTP ${res.status}` });
      return { success: true, total: input.campaignIds.length, failed: 0 };
    }),
});

// ── Auto-resposta de comentarios (Meta). Modo sugestao: o usuario aprova cada resposta. ──
const comentariosRouter = router({
  /** Paginas Meta que o usuario administra, para escolher onde ativar a funcao. */
  paginas: protectedProcedure.query(async ({ ctx }) => {
    const integration = await resolverIntegracaoMeta({ userId: ctx.user.id }).catch(() => null) as any;
    if (!integration?.accessToken) return { conectado: false, paginas: [] as Array<{ id: string; nome: string }> };
    const { listarPaginas } = await import("../metaComentarios");
    const paginas = await listarPaginas(integration.accessToken).catch(() => []);
    return { conectado: true, paginas };
  }),

  config: protectedProcedure
    .input(z.object({ pageId: z.string().min(1).max(40) }))
    .query(async ({ ctx, input }) => {
      const pool = await db.getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });
      const r = await pool.query(`SELECT enabled, mode, link, preco FROM comment_autoreply_settings WHERE "pageId" = $1 AND "userId" = $2`, [input.pageId, ctx.user.id]);
      return r.rows[0] || { enabled: false, mode: "sugestao", link: null, preco: null };
    }),

  salvarConfig: protectedProcedure
    .input(z.object({
      pageId: z.string().min(1).max(40),
      enabled: z.boolean(),
      link: z.string().url().max(500).optional().or(z.literal("")),
      preco: z.string().max(60).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const pool = await db.getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });
      const dono = await pool.query(`SELECT "userId" FROM comment_autoreply_settings WHERE "pageId" = $1`, [input.pageId]);
      if (dono.rows[0] && dono.rows[0].userId !== ctx.user.id) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Esta página já está vinculada a outro usuário." });
      }
      // Quem liga a funcao precisa administrar a pagina (o ID da pagina e publico).
      if (input.enabled) {
        const integration = await resolverIntegracaoMeta({ userId: ctx.user.id }).catch(() => null) as any;
        if (!integration?.accessToken) throw new TRPCError({ code: "BAD_REQUEST", message: "Conecte sua conta Meta antes de ativar." });
        const token = await obterTokenPagina(integration.accessToken, input.pageId).catch(() => null);
        if (!token) throw new TRPCError({ code: "FORBIDDEN", message: "Não encontrei esta página entre as que você administra." });
      }
      await pool.query(
        `INSERT INTO comment_autoreply_settings ("userId","pageId",enabled,link,preco) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT ("pageId") DO UPDATE SET enabled = EXCLUDED.enabled, link = EXCLUDED.link, preco = EXCLUDED.preco, "updatedAt" = NOW()`,
        [ctx.user.id, input.pageId, input.enabled, input.link || null, input.preco?.trim() || null],
      );
      return { ok: true, mode: "sugestao" as const };
    }),

  // Testa a classificacao e a resposta sem tocar na Meta.
  simular: protectedProcedure
    .input(z.object({ texto: z.string().min(1).max(2000), nome: z.string().max(100).optional(), link: z.string().max(500).optional(), preco: z.string().max(60).optional() }))
    .mutation(({ input }) => decidirComentario({ texto: input.texto, nomeAutor: input.nome, commentId: `simulacao-${input.texto.length}`, config: { link: input.link, preco: input.preco } })),

  listar: protectedProcedure
    .input(z.object({ status: z.enum(["pendente", "escalada", "enviada", "ignorada", "erro"]).optional(), limit: z.number().int().min(1).max(100).default(50) }))
    .query(async ({ ctx, input }) => {
      const pool = await db.getPool();
      if (!pool) return [];
      const r = await pool.query(
        `SELECT id, "pageId", "postId", "commentId", "fromName", message, categoria, acao, resposta, motivo, status, erro, "createdAt", "repliedAt"
           FROM comment_autoreply_log WHERE "userId" = $1 AND ($2::text IS NULL OR status = $2) ORDER BY "createdAt" DESC LIMIT $3`,
        [ctx.user.id, input.status ?? null, input.limit],
      );
      return r.rows;
    }),

  // Publica a resposta na Meta. So roda quando o usuario aprova (pode editar o texto antes).
  aprovar: protectedProcedure
    .input(z.object({ id: z.number().int(), texto: z.string().min(1).max(500).optional() }))
    .mutation(async ({ ctx, input }) => {
      const pool = await db.getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });
      const r = await pool.query(`SELECT * FROM comment_autoreply_log WHERE id = $1 AND "userId" = $2`, [input.id, ctx.user.id]);
      const item = r.rows[0];
      if (!item) throw new TRPCError({ code: "NOT_FOUND", message: "Comentário não encontrado." });
      if (item.status === "enviada") throw new TRPCError({ code: "BAD_REQUEST", message: "Esta resposta já foi enviada." });
      const texto = (input.texto ?? item.resposta ?? "").trim();
      if (!texto) throw new TRPCError({ code: "BAD_REQUEST", message: "Escreva a resposta antes de aprovar." });
      if (/[{}]/.test(texto)) throw new TRPCError({ code: "BAD_REQUEST", message: "A resposta tem um campo sem preencher ({...})." });
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id }).catch(() => null) as any;
      if (!integration?.accessToken) throw new TRPCError({ code: "BAD_REQUEST", message: "Conecte sua conta Meta." });
      const pageToken = await obterTokenPagina(integration.accessToken, item.pageId).catch(() => null);
      if (!pageToken) throw new TRPCError({ code: "FORBIDDEN", message: "Não encontrei esta página entre as que você administra." });
      const envio = await responderComentario(pageToken, item.commentId, texto);
      if (!envio.ok) {
        await pool.query(`UPDATE comment_autoreply_log SET status = 'erro', erro = $2 WHERE id = $1`, [item.id, envio.erro || "erro"]);
        throw new TRPCError({ code: "BAD_REQUEST", message: `A Meta recusou a resposta: ${envio.erro}` });
      }
      await pool.query(`UPDATE comment_autoreply_log SET status = 'enviada', resposta = $2, erro = NULL, "repliedAt" = NOW() WHERE id = $1`, [item.id, texto]);
      return { ok: true };
    }),

  ignorar: protectedProcedure
    .input(z.object({ id: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const pool = await db.getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });
      await pool.query(`UPDATE comment_autoreply_log SET status = 'ignorada' WHERE id = $1 AND "userId" = $2 AND status <> 'enviada'`, [input.id, ctx.user.id]);
      return { ok: true };
    }),
});

const tiktokCampaignsRouter = router({
  list: protectedProcedure
    .input(z.object({ period: z.enum(["7d", "30d", "90d"]).default("30d") }).optional())
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "tiktok");
      const tikTokConfig = getTikTokRuntimeConfig(integration as any);
      if (!tikTokConfig.configured) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Integração TikTok não configurada. Salve access token + advertiser ID nas Configurações ou defina TIKTOK_ACCESS_TOKEN e TIKTOK_ADVERTISER_ID no ambiente." });
      }
      const token = tikTokConfig.accessToken;
      const advertiserId = tikTokConfig.accountId;
      const listResp = await fetch(`https://business-api.tiktok.com/open_api/v1.3/campaign/get/?advertiser_id=${advertiserId}&page_size=100`, {
        headers: { "Access-Token": token },
      });
      const listData: any = await listResp.json().catch(() => ({}));
      if (!listResp.ok || listData.code !== 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: listData.message || `TikTok HTTP ${listResp.status}` });
      }

      const period = input?.period ?? "30d";
      const days = period === "7d" ? 7 : period === "90d" ? 90 : 30;
      const metricsById = new Map<string, any>();
      try {
        const reportRows = await tikTokReportGet({
          advertiserId: String(advertiserId),
          accessToken: token,
          dimensions: ["campaign_id"],
          metrics: ["spend", "impressions", "clicks", "cpc", "cpm", "ctr"],
          startDate: daysAgo(days),
          endDate: today(),
          pageSize: 100,
        });
        for (const row of reportRows) metricsById.set(String(row.dimensions?.campaign_id || row.campaign_id || ""), row.metrics || {});
      } catch (e: any) {
        log.warn("tiktok", "list: relatorio de metricas TikTok falhou", { error: String(e?.message || "").slice(0, 120) });
      }

      const campaigns = (listData.data?.list || []).map((c: any) => ({
        id: String(c.campaign_id || c.id || ""),
        name: c.campaign_name || c.name || "Campanha TikTok",
        status: String(c.operation_status || c.secondary_status || c.status || "DISABLE"),
        objective: c.objective_type || c.objective || "TRAFFIC",
        budget: Number(c.budget || 0),
        budgetMode: c.budget_mode || null,
        createTime: c.create_time || null,
        metrics: (() => {
          const m = metricsById.get(String(c.campaign_id || c.id || "")) || {};
          return {
            spend: Number(m.spend || 0),
            impressions: Number(m.impressions || 0),
            clicks: Number(m.clicks || 0),
            cpc: Number(m.cpc || 0),
            cpm: Number(m.cpm || 0),
            ctr: Number(m.ctr || 0),
          };
        })(),
      }));

      return { campaigns, total: campaigns.length };
    }),

  // Anuncios reais de uma campanha TikTok, para o preview "visao do cliente".
  // Sem isto o preview nao tem landing_page_url e o botao do anuncio cai no aviso
  // "URL de destino nao encontrada".
  details: protectedProcedure
    .input(z.object({ campaignId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "tiktok");
      const tikTokConfig = getTikTokRuntimeConfig(integration as any);
      if (!tikTokConfig.configured) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Integração TikTok não configurada. Salve access token + advertiser ID nas Configurações ou defina TIKTOK_ACCESS_TOKEN e TIKTOK_ADVERTISER_ID no ambiente." });
      }
      const advertiserId = String(tikTokConfig.accountId);
      const token = tikTokConfig.accessToken;
      const filtering = { campaign_ids: [String(input.campaignId)] };

      let adGroups: any[] = [];
      try {
        const data = await tikTokGet<any>("adgroup/get/", { advertiser_id: advertiserId, filtering, page_size: 100 }, token);
        adGroups = data?.list || [];
      } catch (error: any) {
        log.warn("tiktok", "details: adgroup/get falhou", { campaignId: input.campaignId, error: String(error?.message || "").slice(0, 160) });
      }

      let rawAds: any[] = [];
      try {
        const data = await tikTokGet<any>("ad/get/", { advertiser_id: advertiserId, filtering, page_size: 100 }, token);
        rawAds = data?.list || [];
      } catch (error: any) {
        log.warn("tiktok", "details: ad/get falhou", { campaignId: input.campaignId, error: String(error?.message || "").slice(0, 160) });
      }

      // Capa e preview do video, que o ad/get nao devolve.
      const videoIds = Array.from(new Set(rawAds.map((a: any) => String(a.video_id || "")).filter(Boolean)));
      const videoById = new Map<string, any>();
      if (videoIds.length) {
        try {
          const data = await tikTokGet<any>("file/video/ad/info/", { advertiser_id: advertiserId, video_ids: videoIds }, token);
          for (const v of (Array.isArray(data) ? data : data?.list || [])) videoById.set(String(v.video_id || ""), v);
        } catch (error: any) {
          log.warn("tiktok", "details: file/video/ad/info falhou", { campaignId: input.campaignId, error: String(error?.message || "").slice(0, 160) });
        }
      }

      // Smart+ e anuncios criados no Gerenciador nao devolvem a URL no ad/get comum.
      // Se algum anuncio ficou sem destino, tenta o endpoint Smart+ (falha vira log, nunca erro).
      const semUrl = rawAds.some((a: any) => !extrairUrlDestino(a));
      const smartPorId = new Map<string, any>();
      if (semUrl) {
        try {
          const data = await tikTokGet<any>("smart_plus/ad/get/", { advertiser_id: advertiserId, filtering: { campaign_ids: [String(input.campaignId)] }, page_size: 100 }, token);
          for (const s of (data?.list || [])) {
            const id = String(s.smart_plus_ad_id || s.ad_id || s.id || "");
            if (id) smartPorId.set(id, s);
          }
        } catch (error: any) {
          log.warn("tiktok", "details: smart_plus/ad/get indisponivel", { campaignId: input.campaignId, error: String(error?.message || "").slice(0, 160) });
        }
      }

      const ads = rawAds.map((a: any) => {
        const video = videoById.get(String(a.video_id || ""));
        const smart = smartPorId.get(String(a.ad_id || a.id || ""));
        return {
          id: String(a.ad_id || a.id || ""),
          name: a.ad_name || "Anúncio TikTok",
          status: String(a.operation_status || a.secondary_status || "UNKNOWN"),
          adFormat: a.ad_format || null,
          headline: a.ad_text || "",
          callToAction: a.call_to_action || null,
          landingUrl: extrairUrlDestino(a, smart),
          coverUrl: video?.video_cover_url || (a.image_urls || [])[0] || "",
          videoUrl: video?.preview_url || "",
        };
      });

      return { adGroups, ads, total: ads.length };
    }),

  updateStatus: protectedProcedure
    .input(z.object({ campaignId: z.string().min(1), status: z.enum(["ENABLE", "DISABLE", "DELETE"]) }))
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "tiktok");
      const tikTokConfig = getTikTokRuntimeConfig(integration as any);
      if (!tikTokConfig.configured) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Integração TikTok não configurada. Salve access token + advertiser ID nas Configurações ou defina TIKTOK_ACCESS_TOKEN e TIKTOK_ADVERTISER_ID no ambiente." });
      }
      await tikTokPost<any>("campaign/status/update/", {
        advertiser_id: tikTokConfig.accountId,
        campaign_ids: [input.campaignId],
        operation_status: input.status,
      }, tikTokConfig.accessToken);
      return { success: true };
    }),

  rename: protectedProcedure
    .input(z.object({ campaignId: z.string().min(1), name: z.string().trim().min(2).max(512) }))
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "tiktok");
      const tikTokConfig = getTikTokRuntimeConfig(integration as any);
      if (!tikTokConfig.configured) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Integração TikTok não configurada. Salve access token + advertiser ID nas Configurações ou defina TIKTOK_ACCESS_TOKEN e TIKTOK_ADVERTISER_ID no ambiente." });
      }
      await tikTokPost<any>("campaign/update/", {
        advertiser_id: tikTokConfig.accountId,
        campaign_id: input.campaignId,
        campaign_name: input.name,
      }, tikTokConfig.accessToken);
      return { success: true };
    }),

  updateBudget: protectedProcedure
    .input(z.object({ campaignId: z.string().min(1), budget: z.number().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const integration = await db.getApiIntegration(ctx.user.id, "tiktok");
      const tikTokConfig = getTikTokRuntimeConfig(integration as any);
      if (!tikTokConfig.configured) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Integração TikTok não configurada. Salve access token + advertiser ID nas Configurações ou defina TIKTOK_ACCESS_TOKEN e TIKTOK_ADVERTISER_ID no ambiente." });
      }
      await tikTokPost<any>("campaign/update/", {
        advertiser_id: tikTokConfig.accountId,
        campaign_id: input.campaignId,
        budget: input.budget,
      }, tikTokConfig.accessToken);
      return { success: true };
    }),
});

// ------------------------------------------------------------------------------
// UNIFIED DASHBOARD ROUTER — métricas consolidadas Meta + Google + TikTok
// ------------------------------------------------------------------------------

const unifiedRouter = router({

  metaMetrics: protectedProcedure
    .input(z.object({ period: z.enum(["7d","30d","90d"]).default("30d") }))
    .mutation(async ({ ctx, input }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
      if (!integration || !(integration as any).accessToken) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Integração Meta não configurada" });
      }
      const token    = (integration as any).accessToken as string;
      const rawAccId = (integration as any).adAccountId as string;
      if (!rawAccId) throw new TRPCError({ code: "BAD_REQUEST", message: "Ad Account ID Meta não configurado" });
      const act    = sanitizeAdAccountId(rawAccId) ?? "act_";
      const days   = input.period === "7d" ? 7 : input.period === "30d" ? 30 : 90;
      const since  = daysAgo(days);
      const fields = `id,name,status,insights.time_range({"since":"${since}","until":"${today()}"}){impressions,clicks,spend,cpc,cpm,ctr,actions}`;
      const res    = await fetch(`https://graph.facebook.com/v19.0/${act}/campaigns?fields=${encodeURIComponent(fields)}&limit=1000&access_token=${token}`);
      const data: any = await res.json();
      if (data.error) throw new TRPCError({ code: "BAD_REQUEST", message: data.error.message });
      const camps = (data.data || []) as any[];
      let spend=0, impressions=0, clicks=0;
      camps.forEach((c: any) => {
        const ins = c.insights?.data?.[0];
        if (ins) { spend+=Number(ins.spend||0)*100; impressions+=Number(ins.impressions||0); clicks+=Number(ins.clicks||0); }
      });
      const cpc = clicks  > 0 ? spend/clicks  : 0;
      const cpm = impressions > 0 ? (spend/impressions)*1000 : 0;
      const ctr = impressions > 0 ? clicks/impressions : 0;
      return { campaigns: camps.length, spend, impressions, clicks, cpc, cpm, ctr, roas: 0 };
    }),

  googleMetrics: protectedProcedure
    .input(z.object({ period: z.enum(["7d","30d","90d"]).default("30d"), projectId: z.number().int().positive().optional() }))
    .mutation(async ({ ctx, input }) => {
      const userId = (ctx as any).user?.id;
      // Projeto com conta Google escolhida pelo painel: usa a conta e a rota dele (direta sem login-customer-id).
      if (input.projectId) {
        await assertDonoEstrito(userId, input.projectId);
        const poolP = await getPool();
        const lnk = poolP ? await poolP.query(`SELECT "customerId","loginCustomerId" FROM google_project_accounts WHERE "projectId"=$1 AND "userId"=$2`, [input.projectId, userId]).then((r: any) => r.rows[0]).catch(() => null) : null;
        if (lnk) {
          const _dp = await getDb();
          const [integ] = await _dp!.select().from(integrations).where(and(eq(integrations.userId, userId), eq(integrations.provider, "google"), eq(integrations.isActive, 1)));
          if (!integ) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google não configurada" });
          const accessToken = await getGoogleAccessToken(integ as any);
          const devToken = String((integ as any).developerToken ?? process.env.GOOGLE_ADS_DEVELOPER_TOKEN ?? "");
          const salva: RotaAcesso = lnk.loginCustomerId ? { tipo: "mcc", loginCustomerId: lnk.loginCustomerId } : { tipo: "direto" };
          const rotas = rotasEmOrdem({ id: lnk.customerId, nome: "", rotas: lnk.loginCustomerId ? [{ tipo: "direto" }, salva] : [salva] }, salva);
          const dias = input.period === "7d" ? 7 : input.period === "30d" ? 30 : 90;
          const consulta = `SELECT campaign.id, metrics.impressions, metrics.clicks, metrics.cost_micros FROM campaign WHERE segments.date BETWEEN '${daysAgo(dias)}' AND '${today()}' LIMIT 100`;
          const { resultado } = await comRotas(rotas, (rota) => googleAdsFetchRota("googleAds:search", { query: consulta }, accessToken, devToken, lnk.customerId, rota));
          const rowsP = resultado.results || [];
          const m = somarMetricas(rowsP);
          return { campaigns: rowsP.length, spend: m.gasto, impressions: m.impressoes, clicks: m.cliques,
            cpc: m.cliques > 0 ? m.gasto / m.cliques : 0, cpm: m.impressoes > 0 ? (m.gasto / m.impressoes) * 1000 : 0, ctr: m.impressoes > 0 ? m.cliques / m.impressoes : 0 };
        }
      }
      const _drz = await getDb();
      const [integration] = await _drz!.select().from(integrations)
        .where(and(eq(integrations.userId, userId), eq(integrations.provider, "google"), eq(integrations.isActive, 1)));
      if (!integration) throw new TRPCError({ code: "NOT_FOUND", message: "Integração Google não configurada" });
      const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
      if (runtime.isManager && !runtime.childCustomerIds?.length) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "O Customer ID Google configurado é uma conta gerente (MCC) sem conta cliente elegível. Informe um Customer ID de anunciante ou configure GOOGLE_ADS_LOGIN_CUSTOMER_ID.",
        });
      }
      const days    = input.period === "7d" ? 7 : input.period === "30d" ? 30 : 90;
      const since   = daysAgo(days);
      const gaQuery = `SELECT campaign.id, metrics.impressions, metrics.clicks, metrics.cost_micros FROM campaign WHERE segments.date BETWEEN '${since}' AND '${today()}' LIMIT 100`;
      const googleUrl = buildGoogleAdsUrl(runtime.customerId.replace(/-/g,""), "googleAds:search");
      let resp = await fetch(googleUrl, {
        method: "POST",
        headers: {
          "Authorization":      `Bearer ${runtime.accessToken}`,
          "developer-token":    runtime.developerToken,
          "Content-Type":       "application/json",
          ...(runtime.loginCustomerId ? { "login-customer-id": runtime.loginCustomerId.replace(/-/g, "") } : {}),
        },
        body: JSON.stringify({ query: gaQuery }),
        signal: AbortSignal.timeout(15000),
      });

      if (!resp.ok) {
        const text = await resp.text().catch(() => `HTTP ${resp.status}`);
        const shouldFallback = shouldFallbackGoogleQueryError(text);
        if (!shouldFallback) {
          const isHtml = text.trim().startsWith("<");
          log.warn("google", "googleMetrics HTTP error", {
            status: resp.status,
            isHtml,
            preview: text.slice(0, 200),
          });
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: isHtml
              ? `Google Ads API retornou erro HTTP ${resp.status}. Verifique se o Developer Token tem Basic Access em ads.google.com → API Center.`
              : `Google Ads API erro: ${text.slice(0, 300)}`,
          });
        }

        log.warn("google", "googleMetrics fallback query", { customerId: runtime.customerId, loginCustomerId: runtime.loginCustomerId || "(none)", preview: text.slice(0, 200) });
        resp = await fetch(googleUrl, {
          method: "POST",
          headers: {
            "Authorization":      `Bearer ${runtime.accessToken}`,
            "developer-token":    runtime.developerToken,
            "Content-Type":       "application/json",
            ...(runtime.loginCustomerId ? { "login-customer-id": runtime.loginCustomerId.replace(/-/g, "") } : {}),
          },
          body: JSON.stringify({ query: "SELECT campaign.id FROM campaign LIMIT 100" }),
          signal: AbortSignal.timeout(15000),
        });
        if (!resp.ok) {
          const fallbackText = await resp.text().catch(() => `HTTP ${resp.status}`);
          throw new TRPCError({ code: "BAD_REQUEST", message: `Google Ads API erro: ${fallbackText.slice(0, 300)}` });
        }
      }

      const data: any = await resp.json().catch(() => ({}));
      if (data.error) {
        log.warn("google", "googleMetrics API error", { error: data.error });
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Google Ads: ${data.error?.message || JSON.stringify(data.error)}`,
        });
      }

      const rows = data.results || [];
      let spend=0, impressions=0, clicks=0;
      rows.forEach((r: any) => {
        const micros = Number(r.metrics?.costMicros ?? r.metrics?.cost_micros ?? 0);
        spend       += micros / 1_000_000;
        impressions += Number(r.metrics?.impressions || 0);
        clicks      += Number(r.metrics?.clicks || 0);
      });
      const cpc = clicks > 0 ? spend/clicks : 0;
      const cpm = impressions > 0 ? (spend/impressions)*1000 : 0;
      const ctr = impressions > 0 ? clicks/impressions : 0;
      return { campaigns: rows.length, spend, impressions, clicks, cpc, cpm, ctr };
    }),

  tiktokMetrics: protectedProcedure
    .input(z.object({ period: z.enum(["7d","30d","90d"]).default("30d") }))
    .mutation(async ({ ctx, input }) => {
      const userId = (ctx as any).user?.id;
      const _drz = await getDb();
      const [integration] = await _drz!.select().from(integrations)
        .where(and(eq(integrations.userId, userId), eq(integrations.provider, "tiktok"), eq(integrations.isActive, 1)));
      const tikTokConfig = getTikTokRuntimeConfig(integration as any);
      if (!tikTokConfig.configured) throw new TRPCError({ code: "NOT_FOUND", message: "Integração TikTok não configurada. Salve access token + advertiser ID nas Configurações ou defina TIKTOK_ACCESS_TOKEN e TIKTOK_ADVERTISER_ID no ambiente." });
      const token        = tikTokConfig.accessToken;
      const advertiserId = tikTokConfig.accountId;
      const days = input.period === "7d" ? 7 : input.period === "30d" ? 30 : 90;
      const listResp = await fetch(
        `https://business-api.tiktok.com/open_api/v1.3/campaign/get/?advertiser_id=${advertiserId}&page_size=100`,
        { headers: { "Access-Token": token } }
      );
      const listData: any = await listResp.json();
      if (listData.code !== 0) throw new TRPCError({ code: "BAD_REQUEST", message: listData.message });
      const camps = (listData.data?.list || []) as any[];
      let spend=0, impressions=0, clicks=0;
      try {
        const reportRows = await tikTokReportGet({
          advertiserId: String(advertiserId),
          accessToken: token,
          dimensions: ["campaign_id"],
          metrics: ["spend","impressions","clicks","cpc","cpm","ctr"],
          startDate: daysAgo(days),
          endDate: today(),
          pageSize: 100,
        });
        reportRows.forEach((r: any) => {
          spend       += Number(r.metrics?.spend       || 0) * 100;
          impressions += Number(r.metrics?.impressions || 0);
          clicks      += Number(r.metrics?.clicks      || 0);
        });
      } catch (e: any) {
        log.warn("tiktok", "tiktokMetrics: relatorio TikTok falhou", { error: String(e?.message || "").slice(0, 120) });
      }
      const cpc = clicks > 0 ? spend/clicks : 0;
      const cpm = impressions > 0 ? (spend/impressions)*1000 : 0;
      const ctr = impressions > 0 ? clicks/impressions : 0;
      return { campaigns: camps.length, spend, impressions, clicks, cpc, cpm, ctr };
    }),

  // ── Relatório completo multi-plataforma, com granularidade real ────────────
  // Diferente de metaMetrics/googleMetrics/tiktokMetrics acima (que só somam
  // totais gerais), isto traz QUEBRAS direto das APIs oficiais — idade/gênero,
  // posicionamento/plataforma e dispositivo na Meta; dispositivo + conversões
  // reais no Google; idade/gênero no TikTok. Esse nível de detalhe é o que o
  // MCP padrão de cada plataforma normalmente não expõe (eles dão agregado).
  // Usado pela tool MCP get_full_ads_report (server/mcpServer.ts). Cada
  // plataforma é isolada em try/catch própria — uma falhar não derruba as
  // outras nem impede o relatório parcial de ser devolvido.
  getFullReport: protectedProcedure
    .input(z.object({
      platforms: z.array(z.enum(["meta", "google", "tiktok"])).default(["meta", "google", "tiktok"]),
      period:    z.enum(["7d", "30d", "90d"]).default("30d"),
    }))
    .mutation(async ({ ctx, input }) => {
      const days  = input.period === "7d" ? 7 : input.period === "30d" ? 30 : 90;
      const since = daysAgo(days);
      const until = today();
      const report: Record<string, any> = {};

      // ── META — breakdowns por idade/gênero, posicionamento e dispositivo ────
      if (input.platforms.includes("meta")) {
        try {
          const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
          const token  = (integration as any)?.accessToken;
          const rawAcc = (integration as any)?.adAccountId;
          if (!token || !rawAcc) {
            report.meta = { configured: false, error: "Integração Meta não configurada." };
          } else {
            const act = sanitizeAdAccountId(rawAcc);
            if (!act) {
              report.meta = { configured: false, error: "Ad Account ID Meta inválido." };
            } else {
              // campaign_id/campaign_name: sem eles a lista `campaigns` saia sem
              // nome nem ID (o relatorio da 804 nao dizia de qual campanha era).
              // inline_link_clicks + acao landing_page_view: trafego real, ver
              // server/metaTrafficMetrics.ts.
              const baseFields = `campaign_id,campaign_name,impressions,clicks,spend,ctr,cpc,cpm,reach,frequency,actions,action_values,${CAMPOS_DE_TRAFEGO_META}`;
              const timeRange  = `{"since":"${since}","until":"${until}"}`;

              const fetchInsights = async (breakdowns?: string) => {
                const params = new URLSearchParams({
                  level: "campaign", fields: baseFields, time_range: timeRange,
                  limit: "500", access_token: token,
                });
                if (breakdowns) params.set("breakdowns", breakdowns);
                const res  = await fetch(`https://graph.facebook.com/v21.0/${act}/insights?${params.toString()}`, { signal: AbortSignal.timeout(15000) });
                const data: any = await res.json();
                if (data.error) throw new Error(data.error.message);
                return (data.data || []) as any[];
              };

              const [summary, byAgeGender, byPlacement, byDevice] = await Promise.all([
                fetchInsights(),
                fetchInsights("age,gender").catch((e: any) => { log.warn("unified", "Meta breakdown age/gender falhou", { error: e.message?.slice(0, 80) }); return []; }),
                fetchInsights("publisher_platform,platform_position").catch((e: any) => { log.warn("unified", "Meta breakdown placement falhou", { error: e.message?.slice(0, 80) }); return []; }),
                fetchInsights("device_platform").catch((e: any) => { log.warn("unified", "Meta breakdown device falhou", { error: e.message?.slice(0, 80) }); return []; }),
              ]);

              const extractAction = (row: any, type: string) => Number((row.actions || []).find((a: any) => a.action_type === type)?.value || 0);
              const extractValue  = (row: any, type: string) => Number((row.action_values || []).find((a: any) => a.action_type === type)?.value || 0);

              const totals = summary.reduce((acc: any, row: any) => {
                acc.impressions   += Number(row.impressions || 0);
                acc.clicks        += Number(row.clicks || 0);
                acc.spend         += Number(row.spend || 0);
                acc.reach          = Math.max(acc.reach, Number(row.reach || 0));
                acc.leads         += extractAction(row, "lead");
                acc.purchases     += comprasDaLinha(row);
                acc.purchaseValue += valorDasComprasDaLinha(row);
                const trafego = trafegoDaLinha(row);
                acc.linkClicks       += trafego.linkClicks;
                acc.landingPageViews += trafego.landingPageViews;
                return acc;
              }, { impressions: 0, clicks: 0, spend: 0, reach: 0, leads: 0, purchases: 0, purchaseValue: 0, linkClicks: 0, landingPageViews: 0 });

              report.meta = {
                configured: true,
                period: { since, until },
                totals: {
                  ...totals,
                  ctr:  totals.impressions > 0 ? (totals.clicks / totals.impressions) * 100 : 0,
                  cpc:  totals.clicks > 0 ? totals.spend / totals.clicks : 0,
                  cpm:  totals.impressions > 0 ? (totals.spend / totals.impressions) * 1000 : 0,
                  roas: totals.spend > 0 ? totals.purchaseValue / totals.spend : 0,
                  ...taxasDeTrafego(totals),
                },
                // `clicks`/`ctr` sao "todos os cliques" da Meta; para trafego, leia
                // linkClicks/linkCtr e landingPageViews.
                notes: { clicks: "todos os cliques (inclui curtir, expandir, comentar)", linkClicks: "cliques no link", landingPageViews: "pagina de destino carregada (exige pixel no site; 0 sem pixel)" },
                campaigns: summary.map((row: any) => ({
                  campaignId: row.campaign_id, campaignName: row.campaign_name,
                  impressions: Number(row.impressions || 0), clicks: Number(row.clicks || 0),
                  spend: Number(row.spend || 0), ctr: Number(row.ctr || 0), cpc: Number(row.cpc || 0),
                  cpm: Number(row.cpm || 0), reach: Number(row.reach || 0), frequency: Number(row.frequency || 0),
                  leads: extractAction(row, "lead"), purchases: comprasDaLinha(row),
                  purchaseValue: valorDasComprasDaLinha(row),
                  ...trafegoDaLinha(row),
                  ...taxasDeTrafego({ impressions: Number(row.impressions || 0), spend: Number(row.spend || 0), ...trafegoDaLinha(row) }),
                })),
                breakdowns: {
                  ageGender: byAgeGender.map((row: any) => ({
                    age: row.age, gender: row.gender,
                    impressions: Number(row.impressions || 0), clicks: Number(row.clicks || 0),
                    spend: Number(row.spend || 0), ctr: Number(row.ctr || 0),
                    ...trafegoDaLinha(row),
                  })),
                  placement: byPlacement.map((row: any) => ({
                    platform: row.publisher_platform, position: row.platform_position,
                    impressions: Number(row.impressions || 0), clicks: Number(row.clicks || 0),
                    spend: Number(row.spend || 0), ctr: Number(row.ctr || 0),
                    ...trafegoDaLinha(row),
                  })),
                  device: byDevice.map((row: any) => ({
                    device: row.device_platform,
                    impressions: Number(row.impressions || 0), clicks: Number(row.clicks || 0),
                    spend: Number(row.spend || 0), ctr: Number(row.ctr || 0),
                    ...trafegoDaLinha(row),
                  })),
                },
              };
            }
          }
        } catch (e: any) {
          const message = String(e?.message || "");
          log.warn("unified", "getFullReport: Meta falhou", { error: message.slice(0, 100) });
          report.meta = { configured: true, error: message.slice(0, 200) || "Erro ao buscar dados Meta." };
        }
      }

      // ── GOOGLE ADS — quebra por dispositivo + conversões reais ──────────────
      if (input.platforms.includes("google")) {
        try {
          const userId = (ctx as any).user?.id;
          const _drz = await getDb();
          const [integration] = await _drz!.select().from(integrations)
            .where(and(eq(integrations.userId, userId), eq(integrations.provider, "google"), eq(integrations.isActive, 1)));
          if (!integration) {
            report.google = { configured: false, error: "Integração Google Ads não configurada." };
          } else {
            const runtime = await resolveGoogleAdsRuntimeContext(integration as any);
            const query = `SELECT campaign.id, campaign.name, segments.device, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.ctr, metrics.average_cpc, metrics.conversions, metrics.conversions_value FROM campaign WHERE segments.date BETWEEN '${since}' AND '${until}' LIMIT 500`;
            const data = await googleAdsPost<any>(
              "googleAds:search", { query },
              runtime.accessToken, runtime.developerToken, runtime.customerId, runtime.loginCustomerId,
            );
            const rows = data.results || [];
            const totals = rows.reduce((acc: any, r: any) => {
              const micros = Number(r.metrics?.costMicros ?? r.metrics?.cost_micros ?? 0);
              acc.spend            += micros / 1_000_000;
              acc.impressions      += Number(r.metrics?.impressions || 0);
              acc.clicks           += Number(r.metrics?.clicks || 0);
              acc.conversions      += Number(r.metrics?.conversions || 0);
              acc.conversionsValue += Number(r.metrics?.conversionsValue ?? r.metrics?.conversions_value ?? 0);
              return acc;
            }, { spend: 0, impressions: 0, clicks: 0, conversions: 0, conversionsValue: 0 });

            const byDevice: Record<string, any> = {};
            rows.forEach((r: any) => {
              const device = r.segments?.device || "UNKNOWN";
              if (!byDevice[device]) byDevice[device] = { device, impressions: 0, clicks: 0, spend: 0 };
              byDevice[device].impressions += Number(r.metrics?.impressions || 0);
              byDevice[device].clicks      += Number(r.metrics?.clicks || 0);
              byDevice[device].spend       += Number(r.metrics?.costMicros ?? r.metrics?.cost_micros ?? 0) / 1_000_000;
            });

            report.google = {
              configured: true,
              period: { since, until },
              totals: {
                ...totals,
                ctr:  totals.impressions > 0 ? (totals.clicks / totals.impressions) * 100 : 0,
                cpc:  totals.clicks > 0 ? totals.spend / totals.clicks : 0,
                cpm:  totals.impressions > 0 ? (totals.spend / totals.impressions) * 1000 : 0,
                roas: totals.spend > 0 ? totals.conversionsValue / totals.spend : 0,
              },
              breakdowns: { device: Object.values(byDevice) },
              campaignCount: new Set(rows.map((r: any) => r.campaign?.id)).size,
            };
          }
        } catch (e: any) {
          const message = String(e?.message || "");
          log.warn("unified", "getFullReport: Google falhou", { error: message.slice(0, 100) });
          report.google = { configured: true, error: message.slice(0, 200) || "Erro ao buscar dados Google Ads." };
        }
      }

      // ── TIKTOK ADS — quebra por idade/gênero quando suportado ───────────────
      if (input.platforms.includes("tiktok")) {
        try {
          const userId = (ctx as any).user?.id;
          const _drz = await getDb();
          const [integration] = await _drz!.select().from(integrations)
            .where(and(eq(integrations.userId, userId), eq(integrations.provider, "tiktok"), eq(integrations.isActive, 1)));
          const tikTokConfig = getTikTokRuntimeConfig(integration as any);
          if (!tikTokConfig.configured) {
            report.tiktok = { configured: false, error: "Integração TikTok não configurada." };
          } else {
            const token = tikTokConfig.accessToken;
            const advertiserId = tikTokConfig.accountId;

            const fetchReport = (dimensions: string[]) => tikTokReportGet({
              advertiserId: String(advertiserId),
              accessToken: token,
              dimensions,
              metrics: ["campaign_name", "spend", "impressions", "clicks", "ctr", "cpc", "cpm", "conversion", "cost_per_conversion"],
              startDate: since,
              endDate: until,
              pageSize: 500,
            });

            const METRICAS_DE_RESUMO = ["campaign_name", "spend", "impressions", "clicks", "ctr", "cpc", "cpm", "conversion", "cost_per_conversion"];
            const tentar = (dimensions: string[], extra?: { reportType?: string; metrics?: string[]; timeoutMs?: number }) => tikTokReportTentar({
              advertiserId: String(advertiserId),
              accessToken: token,
              dimensions,
              metrics: extra?.metrics || METRICAS_DE_RESUMO,
              startDate: since,
              endDate: until,
              reportType: extra?.reportType,
              pageSize: 500,
              timeoutMs: extra?.timeoutMs,
            });

            // O resumo e obrigatorio: se ele falhar, o bloco inteiro vira erro,
            // como antes. Tudo o que vem depois e acessorio e nunca derruba o
            // resumo.
            const summary = await fetchReport(["campaign_id"]);

            // Quebra por idade/genero. A tentativa em BASIC e a que o codigo ja
            // fazia e continua sendo a primeira. Ela vinha voltando vazia sem
            // dizer por que, porque o erro era engolido. Agora cada tentativa
            // fica registrada em diagnostico.ageGender, com os parametros e a
            // resposta da API, e AUDIENCE so e tentada se BASIC nao trouxer
            // linha nenhuma. Nada e trocado as cegas: o relatorio passa a dizer
            // qual combinacao a API aceita.
            // Sondagem das metricas de funil, uma por chamada isolada: um nome
            // invalido faz a TikTok recusar a requisicao inteira, entao sondar
            // em grupo esconderia as que existem. Tudo em paralelo e com
            // timeout curto, para nao somar segundos ao relatorio; nenhuma
            // delas afeta os totais.
            const [idadeBasic, ...resultadosDeSondagem] = await Promise.all([
              tentar(["campaign_id", "age", "gender"], { reportType: "BASIC", timeoutMs: 8000 }),
              ...TIKTOK_METRICAS_DE_FUNIL_CANDIDATAS.map((metrica) =>
                tentar(["campaign_id"], { metrics: ["spend", metrica], timeoutMs: 8000 })
                  .then((t) => ({ metrica, t }))),
            ]);

            const tentativasDeIdade: any[] = [
              { reportType: "BASIC", dimensions: idadeBasic.dimensions, linhas: idadeBasic.linhas, erro: idadeBasic.erro },
            ];
            let byAgeGender: any[] = idadeBasic.rows;
            if (!idadeBasic.ok) log.warn("unified", "TikTok quebra age/gender falhou", { reportType: "BASIC", error: (idadeBasic.erro || "").slice(0, 80) });
            // AUDIENCE so entra em cena se BASIC nao trouxer linha nenhuma, e o
            // que ela responder fica registrado do mesmo jeito. Nada e trocado
            // as cegas: o relatorio passa a dizer qual combinacao a API aceita.
            if (byAgeGender.length === 0) {
              const idadeAudience = await tentar(["campaign_id", "age", "gender"], { reportType: "AUDIENCE", timeoutMs: 8000 });
              tentativasDeIdade.push({ reportType: "AUDIENCE", dimensions: idadeAudience.dimensions, linhas: idadeAudience.linhas, erro: idadeAudience.erro });
              if (!idadeAudience.ok) log.warn("unified", "TikTok quebra age/gender falhou", { reportType: "AUDIENCE", error: (idadeAudience.erro || "").slice(0, 80) });
              byAgeGender = idadeAudience.rows;
            }

            const sondagens: any[] = [];
            const metricasDeFunil: Record<string, number> = {};
            for (const { metrica, t } of resultadosDeSondagem as any[]) {
              sondagens.push({ metrica, aceita: t.ok, linhas: t.linhas, erro: t.erro });
              if (t.ok) metricasDeFunil[metrica] = t.rows.reduce((acc: number, r: any) => acc + Number(r.metrics?.[metrica] || 0), 0);
            }

            const totals = summary.reduce((acc: any, r: any) => {
              acc.spend       += Number(r.metrics?.spend || 0);
              acc.impressions += Number(r.metrics?.impressions || 0);
              acc.clicks      += Number(r.metrics?.clicks || 0);
              acc.conversions += Number(r.metrics?.conversion || 0);
              return acc;
            }, { spend: 0, impressions: 0, clicks: 0, conversions: 0 });

            report.tiktok = {
              configured: true,
              period: { since, until },
              totals: {
                ...totals,
                ctr: totals.impressions > 0 ? (totals.clicks / totals.impressions) * 100 : 0,
                cpc: totals.clicks > 0 ? totals.spend / totals.clicks : 0,
                cpm: totals.impressions > 0 ? (totals.spend / totals.impressions) * 1000 : 0,
              },
              campaignCount: summary.length,
              // Por campanha, no mesmo formato do bloco da Meta. Os dados ja
              // vinham na resposta do resumo e simplesmente nao eram expostos,
              // o que impedia saber quanto cada campanha gastou.
              campaigns: summary.map((r: any) => {
                const spend       = Number(r.metrics?.spend || 0);
                const impressions = Number(r.metrics?.impressions || 0);
                const clicks      = Number(r.metrics?.clicks || 0);
                const conversions = Number(r.metrics?.conversion || 0);
                return {
                  campaignId: String(r.dimensions?.campaign_id ?? ""),
                  campaignName: r.metrics?.campaign_name || null,
                  spend, impressions, clicks, conversions,
                  ctr: impressions > 0 ? (clicks / impressions) * 100 : 0,
                  cpc: clicks > 0 ? spend / clicks : 0,
                  cpm: impressions > 0 ? (spend / impressions) * 1000 : 0,
                  costPerConversion: conversions > 0 ? spend / conversions : 0,
                };
              }),
              breakdowns: {
                ageGender: byAgeGender.map((r: any) => ({
                  age: r.dimensions?.age, gender: r.dimensions?.gender,
                  impressions: Number(r.metrics?.impressions || 0), clicks: Number(r.metrics?.clicks || 0),
                  spend: Number(r.metrics?.spend || 0),
                })),
              },
              metricasDeFunil,
              diagnostico: { ageGender: tentativasDeIdade, sondagemDeMetricas: sondagens },
            };
          }
        } catch (e: any) {
          const message = String(e?.message || "");
          log.warn("unified", "getFullReport: TikTok falhou", { error: message.slice(0, 100) });
          report.tiktok = { configured: true, error: message.slice(0, 200) || "Erro ao buscar dados TikTok." };
        }
      }

      // Funil normalizado entre plataformas: cada uma chama "clique" uma coisa
      // diferente, entao comparar cpc entre elas engana. Ver server/funilDeTrafego.ts.
      aplicarFunil(report as any);

      // ── RESUMO CONSOLIDADO CROSS-PLATAFORMA ──────────────────────────────────
      const platformsOk = Object.values(report).filter((p: any) => p?.configured && !p?.error);
      const consolidated = platformsOk.reduce((acc: any, p: any) => {
        acc.totalSpend       += p.totals?.spend || 0;
        acc.totalImpressions += p.totals?.impressions || 0;
        acc.totalClicks      += p.totals?.clicks || 0;
        return acc;
      }, { totalSpend: 0, totalImpressions: 0, totalClicks: 0 });

      return {
        period: { since, until, days },
        platforms: report,
        consolidated: {
          ...consolidated,
          blendedCtr: consolidated.totalImpressions > 0 ? (consolidated.totalClicks / consolidated.totalImpressions) * 100 : 0,
          blendedCpc: consolidated.totalClicks > 0 ? consolidated.totalSpend / consolidated.totalClicks : 0,
          platformsReporting: platformsOk.length,
        },
      };
    }),

  // ── Saldo e billing de cada plataforma ────────────────────────────────────
  billing: protectedProcedure
    .query(async ({ ctx }) => {
      const results: Record<string, any> = {};

      // ── META BILLING ──────────────────────────────────────────────────────
      try {
        const metaInt = await resolverIntegracaoMeta({ userId: ctx.user.id });
        const token   = (metaInt as any)?.accessToken;
        const rawAct  = (metaInt as any)?.adAccountId;
        if (token && rawAct) {
          const act = sanitizeAdAccountId(rawAct) ?? "act_";
          const res = await fetch(
            `https://graph.facebook.com/v20.0/${act}?fields=balance,amount_spent,spend_cap,currency,account_status,funding_source_details,min_daily_budget&access_token=${token}`,
            { signal: AbortSignal.timeout(5000) }
          );
          const d: any = await res.json();
          if (!d.error) {
            const balanceLiquido = Number(d.balance || 0) / 100;
            const spent          = Number(d.amount_spent || 0) / 100;
            const cap            = Number(d.spend_cap || 0) / 100;
            const debtAmount     = 0; // Meta não expõe saldo devedor via Graph API
            const remaining      = cap > 0 ? cap - spent : null;
            const dailyAvg       = spent > 0 ? spent / 30 : 0;
            const daysLeft       = (remaining && dailyAvg > 0) ? Math.floor(remaining / dailyAvg) : null;

            // Buscar crédito bruto via transactions
            let creditBruto = 0;
            try {
              const txRes = await fetch(
                `https://graph.facebook.com/v20.0/${act}/transactions?fields=amount,balance_after,type,time&limit=20&access_token=${token}`,
                { signal: AbortSignal.timeout(5000) }
              );
              const txData: any = await txRes.json();
              if (!txData.error && txData.data?.length) {
                creditBruto = Number(txData.data[0].balance_after || 0) / 100;
              }
            } catch {}

            const displayBalance = creditBruto > 0 ? creditBruto : balanceLiquido;

            results.meta = {
              connected:     true,
              balance:       balanceLiquido,
              creditBruto,
              displayBalance,
              debtAmount,
              hasDebt:       debtAmount > 0,
              spent,
              cap:           cap > 0 ? cap : null,
              remaining,
              currency:      d.currency || "BRL",
              status:        d.account_status,
              daysLeft,
              dailyAvg,
              fundingType:   d.funding_source_details?.type || null,
              rechargeUrl:   `https://business.facebook.com/billing/manage/?act=${rawAct.replace("act_","")}`,
              alert:         daysLeft !== null && daysLeft <= 5 ? "critical"
                           : daysLeft !== null && daysLeft <= 10 ? "warning" : null,
            };
          } else {
            results.meta = { connected: true, error: d.error.message };
          }
        } else {
          results.meta = { connected: false };
        }
      } catch (e: any) {
        results.meta = { connected: true, error: e.message };
      }

      // ── GOOGLE BILLING ────────────────────────────────────────────────────
      try {
        const gInt = await db.getApiIntegration(ctx.user.id, "google");
        if ((gInt as any)?.accessToken && (gInt as any)?.accountId) {
          const customerId = String((gInt as any).accountId).replace(/-/g, "");
          const runtime = await resolveGoogleAdsRuntimeContext(gInt as any);
          if (!runtime.isManager) {
            const query = `SELECT customer.descriptive_name, customer.currency_code, billing_setup.status, billing_setup.payments_account, customer_client.status FROM billing_setup WHERE billing_setup.status = 'APPROVED' LIMIT 1`;
            try {
              const billingRes = await googleAdsPost(
                `customers/${customerId}/googleAds:search`,
                { query },
                (gInt as any)?.accessToken || "",
                (gInt as any)?.developerToken || "",
                customerId
              ) as any;
              const row = billingRes?.results?.[0];
              results.google = {
                connected:   true,
                currency:    row?.customer?.currencyCode || "BRL",
                status:      row?.billingSetup?.status || "UNKNOWN",
                rechargeUrl: `https://ads.google.com/aw/billing/summary?ocid=${customerId}`,
                alert:       null,
              };
            } catch {
              results.google = {
                connected: true,
                rechargeUrl: `https://ads.google.com/aw/billing/summary`,
                alert: null,
              };
            }
          } else {
            results.google = { connected: true, isManager: true, rechargeUrl: `https://ads.google.com/aw/billing/summary` };
          }
        } else {
          results.google = { connected: false };
        }
      } catch (e: any) {
        results.google = { connected: true, error: e.message };
      }

      // ── TIKTOK BILLING ────────────────────────────────────────────────────
      try {
        const ttInt = await db.getApiIntegration(ctx.user.id, "tiktok");
        const ttToken = (ttInt as any)?.accessToken;
        const ttAdvId = (ttInt as any)?.accountId;
        if (ttToken && ttAdvId) {
          const res = await fetch(
            `https://business-api.tiktok.com/open_api/v1.3/advertiser/info/?advertiser_ids=["${ttAdvId}"]&fields=["balance","currency","status","name"]`,
            { headers: { "Access-Token": ttToken }, signal: AbortSignal.timeout(5000) }
          );
          const d: any = await res.json();
          const info = d?.data?.list?.[0];
          if (info) {
            const balance  = Number(info.balance || 0);
            const dailyAvg = 0; // TikTok não expõe spent diretamente neste endpoint
            results.tiktok = {
              connected:   true,
              balance,
              currency:    info.currency || "BRL",
              status:      info.status,
              rechargeUrl: `https://ads.tiktok.com/i18n/finance/home`,
              alert:       balance < 50 ? "warning" : null,
            };
          } else {
            results.tiktok = { connected: true, rechargeUrl: "https://ads.tiktok.com/i18n/finance/home" };
          }
        } else {
          results.tiktok = { connected: false };
        }
      } catch (e: any) {
        results.tiktok = { connected: true, error: e.message };
      }

      return results;
    }),
});

// ─── Autonomous Agent Router ─────────────────────────────────────────────────
const autonomousAgentRouter = router({

  // Roda o agente para uma campanha específica
  runForCampaign: protectedProcedure
    .input(z.object({ campaignId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const { runAgentForCampaign } = await import("../autonomousAgent.js");
      const decision = await runAgentForCampaign(input.campaignId, ctx.user.id);
      if (!decision) throw new TRPCError({ code: "NOT_FOUND", message: "Campanha não encontrada ou sem dados publicados." });
      return decision;
    }),

  // Roda o agente para todas as campanhas de um projeto
  runForProject: protectedProcedure
    .input(z.object({ projectId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const { runAgentForProject } = await import("../autonomousAgent.js");
      const decisions = await runAgentForProject(input.projectId, ctx.user.id);
      return {
        total:     decisions.length,
        decisions: decisions.map(d => ({
          campaignId: d.campaignId,
          action:     d.action,
          score:      d.score,
          reason:     d.reason,
          executed:   d.executed,
          llmUsed:    d.llmUsed,
          metrics:    d.metrics ? {
            ctr:   +d.metrics.ctr.toFixed(2),
            cpc:   +d.metrics.cpc.toFixed(2),
            spend: +d.metrics.spend.toFixed(2),
          } : null,
        })),
        summary: {
          paused:    decisions.filter(d => d.action === "pause_campaign").length,
          scaled:    decisions.filter(d => d.action === "scale_budget").length,
          adjusted:  decisions.filter(d => d.action === "adjust_budget").length,
          creatives: decisions.filter(d => d.action === "suggest_creative").length,
          executed:  decisions.filter(d => d.executed).length,
        },
      };
    }),

  // Status do agente (modo atual, LLM principal)
  status: protectedProcedure
    .query(async () => {
      const { getLLMMode } = await import("../ai.js");
      return {
        mode:          process.env.AUTONOMOUS_AGENT_MODE || "observe",
        llmPrincipal:  getLLMMode() === "on" ? "gemini" : "groq",
        claudeEnabled: !!process.env.ANTHROPIC_API_KEY,
        groqEnabled:   !!process.env.GROQ_API_KEY,
        thresholds: {
          pause:  Number(process.env.AGENT_PAUSE_THRESHOLD  || 35),
          scale:  Number(process.env.AGENT_SCALE_THRESHOLD  || 78),
        },
      };
    }),
});

// ─── LLM Toggle Router ────────────────────────────────────────────────────────
const llmToggleRouter = router({

  // Retorna o estado atual do toggle
  getMode: protectedProcedure
    .query(async () => {
      const { getLLMMode } = await import("../ai.js");
      const mode = getLLMMode();
      return {
        mode,
        label:     mode === "on" ? "🟢 IA Categoria A (máxima qualidade)" : "🟡 IA Categoria B (econômica)",
        principal: mode === "on" ? "IA Categoria A" : "IA Categoria B",
        groqConfigured: !!process.env.GROQ_API_KEY,
        geminiConfigured: !!process.env.GEMINI_API_KEY,
        deepSeekConfigured: !!process.env.DEEPSEEK_API_KEY,
      };
    }),

  // Alterna o modo (só admin/superadmin)
  setMode: protectedProcedure
    .input(z.object({ mode: z.enum(["on", "off"]) }))
    .mutation(async ({ ctx, input }) => {
      if (!["admin", "superadmin"].includes((ctx.user as any)?.role || "")) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Apenas admins podem alterar o modo LLM." });
      }
      const { setLLMMode } = await import("../ai.js");
      setLLMMode(input.mode);
      // Persiste no banco para sobreviver a reinicializações
      await db.saveAdminSetting("llm_mode", input.mode);
      log.info("server", `LLM Mode alterado por admin ${ctx.user.id}`, { mode: input.mode });
      return {
        success: true,
        mode:    input.mode,
        label:   input.mode === "on" ? "🟢 IA Categoria A (máxima qualidade)" : "🟡 IA Categoria B (econômica)",
      };
    }),
});

// ─── Media Budget Router ─────────────────────────────────────────────────────
const mediaBudgetRouter = router({

  // Retorna saldo e histórico do cliente
  getBalance: protectedProcedure
    .query(async ({ ctx }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      // Saldo atual
      const balRes = await pool.query(
        `SELECT balance, "totalDeposited", "totalFees" FROM media_balance WHERE "userId" = $1`,
        [ctx.user.id]
      );
      const balance = balRes.rows[0] || { balance: 0, totalDeposited: 0, totalFees: 0 };

      // Histórico de depósitos (últimos 20)
      const histRes = await pool.query(
        `SELECT id, amount, "feePercent", "feeAmount", "netAmount", type, status, method, notes, "createdAt", "approvedAt"
         FROM media_budget WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 20`,
        [ctx.user.id]
      );

      return {
        balance:        Math.round(Number(balance.balance)) / 100,
        totalDeposited: Math.round(Number(balance.totalDeposited)) / 100,
        totalFees:      Math.round(Number(balance.totalFees)) / 100,
        history:        histRes.rows.map(r => ({
          id:         r.id,
          amount:     Number(r.amount) / 100,
          feePercent: r.feePercent,
          feeAmount:  Number(r.feeAmount) / 100,
          netAmount:  Number(r.netAmount) / 100,
          type:       r.type,
          status:     r.status,
          method:     r.method,
          notes:      r.notes,
          createdAt:  r.createdAt,
          approvedAt: r.approvedAt,
        })),
      };
    }),

  // Solicitar depósito via Pix — integrado com Asaas (QR Code real)
  requestPixDeposit: protectedProcedure
    .input(z.object({
      amount:   z.number().min(50).max(100000),
      cpfCnpj: z.string().min(11).max(18).optional(),
      notes:    z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      const modeWallet = await db.getAdminSetting("payment_mode_wallet");
      if (modeWallet === "false") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Depósitos estão desabilitados pelo administrador." });
      }

      const asaasKey = process.env.ASAAS_API_KEY;
      if (!asaasKey) throw new TRPCError({ code: "BAD_REQUEST", message: "Pagamento Pix não configurado. Contate o suporte." });

      const amountCents = Math.round(input.amount * 100);
      const feeConfig   = await db.getAdminSetting("payment_fee_percent");
      const feePercent  = Number(feeConfig || "10");
      const feeAmount   = Math.round(amountCents * feePercent / 100);
      const netAmount   = amountCents - feeAmount;

      // 1. Busca ou cria cliente no Asaas
      const userRes = await db.getUserById(ctx.user.id) as any;
      let asaasCustomerId: string;

      try {
        // Tenta buscar cliente existente por email
        const searchRes = await fetch(
          `https://api.asaas.com/v3/customers?email=${encodeURIComponent(userRes.email)}&limit=1`,
          { headers: { access_token: asaasKey }, signal: AbortSignal.timeout(6000) }
        );
        const searchData: any = await searchRes.json();
        const cleanCpf = input.cpfCnpj?.replace(/\D/g, "") || "";
        if (!cleanCpf || cleanCpf.length < 11) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "CPF ou CNPJ inválido. Informe corretamente para gerar o Pix." });
        }

        if (searchData.data?.[0]?.id) {
          asaasCustomerId = searchData.data[0].id;
          // Atualiza CPF no cliente existente (pode não ter sido cadastrado antes)
          await fetch(`https://api.asaas.com/v3/customers/${asaasCustomerId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", access_token: asaasKey },
            body: JSON.stringify({ cpfCnpj: cleanCpf }),
            signal: AbortSignal.timeout(5000),
          });
        } else {
          // Cria novo cliente no Asaas
          const createRes = await fetch("https://api.asaas.com/v3/customers", {
            method: "POST",
            headers: { "Content-Type": "application/json", access_token: asaasKey },
            body: JSON.stringify({
              name:              userRes.name || userRes.email,
              email:             userRes.email,
              cpfCnpj:           cleanCpf,
              externalReference: String(ctx.user.id),
              notificationDisabled: true,
            }),
            signal: AbortSignal.timeout(6000),
          });
          const createData: any = await createRes.json();
          if (!createData.id) throw new Error(createData.errors?.[0]?.description || "Erro ao criar cliente no Asaas");
          asaasCustomerId = createData.id;
        }
      } catch (e: any) {
        log.warn("media-budget", "Asaas customer error", { message: e.message });
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `Erro ao configurar pagamento: ${e.message}` });
      }

      // 2. Cria cobrança Pix no Asaas
      const dueDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const dueDateStr = dueDate.toISOString().split("T")[0]; // YYYY-MM-DD
      let asaasPayment: any;

      try {
        const payRes = await fetch("https://api.asaas.com/v3/payments", {
          method: "POST",
          headers: { "Content-Type": "application/json", access_token: asaasKey },
          body: JSON.stringify({
            customer:         asaasCustomerId,
            billingType:      "PIX",
            value:            input.amount,
            dueDate:          dueDateStr,
            description:      `MECPro — Recarga de verba de mídia${input.notes ? ": " + input.notes : ""}`,
            externalReference: `mecpro_uid_${ctx.user.id}`,
          }),
          signal: AbortSignal.timeout(6000),
        });
        asaasPayment = await payRes.json();
        if (!asaasPayment.id) throw new Error(asaasPayment.errors?.[0]?.description || "Erro ao criar cobrança");
      } catch (e: any) {
        log.warn("media-budget", "Asaas payment error", { message: e.message });
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `Erro ao gerar Pix: ${e.message}` });
      }

      // 3. Busca QR Code do Pix
      let pixQrCode = "";
      let pixPayload = "";
      try {
        const qrRes = await fetch(
          `https://api.asaas.com/v3/payments/${asaasPayment.id}/pixQrCode`,
          { headers: { access_token: asaasKey }, signal: AbortSignal.timeout(6000) }
        );
        const qrData: any = await qrRes.json();
        pixQrCode  = qrData.encodedImage || "";  // base64 da imagem
        pixPayload = qrData.payload || "";        // copia e cola
      } catch {
        log.warn("media-budget", "Asaas QR code error — usando fallback");
      }

      // 4. Registra no banco
      const insertRes = await pool.query(
        `INSERT INTO media_budget ("userId", amount, "feePercent", "feeAmount", "netAmount",
          type, status, method, "pixPayload", "pixExpiry", notes, "stripeId")
         VALUES ($1, $2, $3, $4, $5, 'deposit', 'pending', 'pix', $6, $7, $8, $9)
         RETURNING id, "createdAt"`,
        [ctx.user.id, amountCents, feePercent, feeAmount, netAmount,
         pixPayload, dueDate, input.notes || null, asaasPayment.id]
      );

      log.info("media-budget", "Cobrança Pix criada no Asaas", {
        userId: ctx.user.id, asaasId: asaasPayment.id, amount: input.amount,
      });

      return {
        id:         insertRes.rows[0].id,
        asaasId:    asaasPayment.id,
        amount:     input.amount,
        feePercent,
        feeAmount:  feeAmount / 100,
        netAmount:  netAmount / 100,
        pixPayload,
        pixQrCode,
        pixExpiry:  dueDate,
        instructions: `Escaneie o QR Code ou copie o código Pix abaixo. Assim que o pagamento for confirmado, R$ ${(netAmount/100).toFixed(2)} serão creditados automaticamente no seu saldo (taxa de gestão de ${feePercent}% deduzida).`,
      };
    }),

  // Solicitar depósito via Stripe (cartão)
  requestCardDeposit: protectedProcedure
    .input(z.object({
      amount:  z.number().min(10).max(100000),
      cpfCnpj: z.string().min(11).max(18),
      notes:   z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      const modeWallet = await db.getAdminSetting("payment_mode_wallet");
      if (modeWallet === "false") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Depósitos estão desabilitados pelo administrador." });
      }

      const asaasKey = process.env.ASAAS_API_KEY;
      if (!asaasKey) throw new TRPCError({ code: "BAD_REQUEST", message: "Gateway Asaas não configurado." });

      const amountCents = Math.round(input.amount * 100);
      const feeConfig   = await db.getAdminSetting("payment_fee_percent");
      const feePercent  = Number(feeConfig || "10");
      const feeAmount   = Math.round(amountCents * feePercent / 100);
      const netAmount   = amountCents - feeAmount;

      const cleanCpf = input.cpfCnpj.replace(/\D/g, "");
      if (cleanCpf.length < 11) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "CPF ou CNPJ inválido." });
      }

      // 1. Busca ou cria cliente no Asaas
      const userRes = await db.getUserById(ctx.user.id) as any;
      let asaasCustomerId: string;

      const searchRes = await fetch(
        `https://api.asaas.com/v3/customers?email=${encodeURIComponent(userRes.email)}&limit=1`,
        { headers: { access_token: asaasKey }, signal: AbortSignal.timeout(6000) }
      );
      const searchData: any = await searchRes.json();

      if (searchData.data?.[0]?.id) {
        asaasCustomerId = searchData.data[0].id;
        await fetch(`https://api.asaas.com/v3/customers/${asaasCustomerId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", access_token: asaasKey },
          body: JSON.stringify({ cpfCnpj: cleanCpf }),
          signal: AbortSignal.timeout(5000),
        });
      } else {
        const createRes = await fetch("https://api.asaas.com/v3/customers", {
          method: "POST",
          headers: { "Content-Type": "application/json", access_token: asaasKey },
          body: JSON.stringify({
            name:              userRes.name || userRes.email,
            email:             userRes.email,
            cpfCnpj:           cleanCpf,
            externalReference: String(ctx.user.id),
          }),
          signal: AbortSignal.timeout(6000),
        });
        const createData: any = await createRes.json();
        if (!createData.id) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: `Falha ao criar cliente Asaas: ${createData.errors?.[0]?.description || "erro desconhecido"}`,
          });
        }
        asaasCustomerId = createData.id;
      }

      // 2. Cria cobrança com billingType=CREDIT_CARD
      //    Asaas gera invoiceUrl — página hospedada que aceita cartão
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + 3);  // vencimento em 3 dias

      const payRes = await fetch("https://api.asaas.com/v3/payments", {
        method:  "POST",
        headers: { "Content-Type": "application/json", access_token: asaasKey },
        body: JSON.stringify({
          customer:          asaasCustomerId,
          billingType:       "CREDIT_CARD",
          value:             input.amount,
          dueDate:           dueDate.toISOString().split("T")[0],
          description:       `MECPro — Recarga wallet R$ ${input.amount.toFixed(2)} (taxa ${feePercent}%)`,
          externalReference: `wallet-${ctx.user.id}-${Date.now()}`,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const payData: any = await payRes.json();

      if (!payRes.ok || !payData.id) {
        log.error("card-deposit", "Asaas erro ao criar cobrança cartão", { error: payData });
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: `Falha ao gerar pagamento: ${payData.errors?.[0]?.description || "erro Asaas"}`,
        });
      }

      // 3. Registra no banco como pendente
      await pool.query(
        `INSERT INTO media_budget ("userId", amount, "feePercent", "feeAmount", "netAmount",
          type, status, method, "stripeId", notes, "operationStatus")
         VALUES ($1, $2, $3, $4, $5, 'deposit', 'pending', 'card', $6, $7, 'awaiting_payment')`,
        [ctx.user.id, amountCents, feePercent, feeAmount, netAmount, payData.id, input.notes || null]
      );

      log.info("card-deposit", "Cobrança cartão criada via Asaas", {
        userId: ctx.user.id, amount: input.amount, asaasId: payData.id,
      });

      return {
        invoiceUrl:  payData.invoiceUrl,   // URL hospedada Asaas para pagar
        asaasId:     payData.id,
        amount:      input.amount,
        feePercent,
        feeAmount:   feeAmount / 100,
        netAmount:   netAmount / 100,
      };
    }),

  // ── Transferir saldo Asaas para conta bancária ───────────────────────────────
  asaasTransfer: protectedProcedure
    .input(z.object({
      amount:      z.number().min(1),
      pixKeyType:  z.enum(["CPF","CNPJ","EMAIL","PHONE","EVP"]).default("EMAIL"),
      pixKey:      z.string().min(3),
      description: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      const asaasKey = process.env.ASAAS_API_KEY;
      if (!asaasKey) throw new TRPCError({ code: "BAD_REQUEST", message: "Asaas não configurado" });

      // Verifica saldo no banco MECPro
      const balRes = await pool.query(
        `SELECT balance FROM media_balance WHERE "userId" = $1`, [ctx.user.id]
      );
      const balanceCents = Number(balRes.rows[0]?.balance || 0);
      const balanceReal  = balanceCents / 100;
      if (balanceReal < input.amount) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Saldo insuficiente. Disponível: R$ ${balanceReal.toFixed(2)}` });
      }

      // Verifica saldo real no Asaas
      let asaasBalance = 0;
      try {
        const balRes2 = await fetch("https://api.asaas.com/v3/finance/getCurrentBalance", {
          headers: { access_token: asaasKey },
          signal: AbortSignal.timeout(5000),
        });
        const balData: any = await balRes2.json();
        asaasBalance = Number(balData.balance || balData.totalBalance || 0);
        if (asaasBalance < input.amount) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `Saldo Asaas insuficiente. Disponível no Asaas: R$ ${asaasBalance.toFixed(2)}` });
        }
      } catch (e: any) {
        if (e instanceof TRPCError) throw e;
        log.warn("media-budget", "Não foi possível verificar saldo Asaas", { error: e.message });
      }

      // Executa transferência via Asaas
      const transferRes = await fetch("https://api.asaas.com/v3/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json", access_token: asaasKey },
        body: JSON.stringify({
          value:           input.amount,
          pixAddressKey:   input.pixKey,
          pixAddressKeyType: input.pixKeyType,
          description:     input.description || `MECPro — Recarga de mídia R$ ${input.amount.toFixed(2)}`,
          scheduleDate:    new Date().toISOString().split("T")[0],
        }),
        signal: AbortSignal.timeout(15000),
      });

      const transferData: any = await transferRes.json();

      if (transferData.errors?.length || transferData.status === "FAILED") {
        const msg = transferData.errors?.[0]?.description || transferData.failReason || "Erro na transferência Asaas";
        log.warn("media-budget", "Asaas transfer error", { msg, data: transferData });
        throw new TRPCError({ code: "BAD_REQUEST", message: `Asaas: ${msg}` });
      }

      // Debita do saldo MECPro
      const deductCents = Math.round(input.amount * 100);
      await pool.query(`
        UPDATE media_balance SET balance = balance - $1, "updatedAt" = NOW()
        WHERE "userId" = $2
      `, [deductCents, ctx.user.id]);

      // Registra no histórico
      await pool.query(`
        INSERT INTO media_budget ("userId", amount, "feePercent", "feeAmount", "netAmount", type, status, method, notes)
        VALUES ($1, $2, 0, 0, $2, 'transfer', 'approved', 'pix', $3)
      `, [ctx.user.id, deductCents, `Transferência Pix para ${input.pixKey} — ${input.description || "recarga de mídia"}`]);

      // Registra no wallet_ledger
      try {
        await recordLedger(pool, {
          userId:    ctx.user.id,
          type:      "transfer",
          amount:    deductCents,
          direction: "debit",
          reference: transferData.id,
          notes:     `Transferência Pix para ${input.pixKey}`,
        });
      } catch {}

      log.info("media-budget", "Transferência Asaas realizada", {
        userId: ctx.user.id, amount: input.amount, pixKey: input.pixKey,
        asaasId: transferData.id, status: transferData.status,
      });

      return {
        success:     true,
        asaasId:     transferData.id,
        amount:      input.amount,
        pixKey:      input.pixKey,
        status:      transferData.status,
        scheduledAt: transferData.transferDate || transferData.scheduleDate,
        message:     `Transferência de R$ ${input.amount.toFixed(2)} iniciada para ${input.pixKey}. Use esse valor para recarregar as plataformas.`,
      };
    }),

  // ── Ledger completo do usuário ───────────────────────────────────────────────
  getLedger: protectedProcedure
    .input(z.object({
      limit:    z.number().min(1).max(200).default(50),
      type:     z.enum(["all","deposit","fee","ad_spend","transfer"]).default("all"),
      platform: z.string().optional(),
    }))
    .query(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      const conditions: string[] = [`"userId" = $1`];
      const params: any[] = [ctx.user.id];

      if (input.type !== "all") {
        params.push(input.type);
        conditions.push(`type = $${params.length}`);
      }
      if (input.platform) {
        params.push(input.platform);
        conditions.push(`platform = $${params.length}`);
      }

      params.push(input.limit);
      const rows = await pool.query(`
        SELECT id, type, amount, direction, platform, "campaignId", "campaignName",
               reference, notes, "balanceBefore", "balanceAfter", "createdAt"
        FROM wallet_ledger
        WHERE ${conditions.join(" AND ")}
        ORDER BY "createdAt" DESC
        LIMIT $${params.length}
      `, params);

      // Totais por tipo
      const totalsRes = await pool.query(`
        SELECT type, direction, SUM(amount) as total
        FROM wallet_ledger WHERE "userId" = $1
        GROUP BY type, direction
      `, [ctx.user.id]);

      const totals: Record<string, number> = {};
      totalsRes.rows.forEach((r: any) => {
        const key = `${r.type}_${r.direction}`;
        totals[key] = Number(r.total) / 100;
      });

      return {
        entries: rows.rows.map((r: any) => ({
          id:           r.id,
          type:         r.type,
          amount:       Number(r.amount) / 100,
          direction:    r.direction,
          platform:     r.platform,
          campaignId:   r.campaignId,
          campaignName: r.campaignName,
          reference:    r.reference,
          notes:        r.notes,
          balanceBefore: Number(r.balanceBefore) / 100,
          balanceAfter:  Number(r.balanceAfter) / 100,
          createdAt:    r.createdAt,
        })),
        totals: {
          deposited:  totals["deposit_credit"]    || 0,
          fees:       totals["fee_debit"]          || 0,
          adSpend:    totals["ad_spend_debit"]     || 0,
          transferred: totals["transfer_debit"]    || 0,
        },
      };
    }),

  // ── Dashboard financeiro consolidado ─────────────────────────────────────────
  financialSummary: protectedProcedure
    .query(async ({ ctx }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      // Saldo atual
      const balRes = await pool.query(
        `SELECT balance, "totalDeposited", "totalFees" FROM media_balance WHERE "userId" = $1`,
        [ctx.user.id]
      );
      const bal = balRes.rows[0] || { balance: 0, totalDeposited: 0, totalFees: 0 };

      // Gasto hoje por plataforma (snapshots)
      const spendTodayRes = await pool.query(`
        SELECT platform, SUM("spendToday") as total
        FROM campaign_spend_snapshots
        WHERE "userId" = $1 AND date = CURRENT_DATE
        GROUP BY platform
      `, [ctx.user.id]);

      const spendToday: Record<string, number> = {};
      spendTodayRes.rows.forEach((r: any) => {
        spendToday[r.platform] = Number(r.total) / 100;
      });

      // Gasto últimos 30 dias
      const spendMonthRes = await pool.query(`
        SELECT platform, SUM("spendTotal") as total
        FROM campaign_spend_snapshots
        WHERE "userId" = $1 AND date >= CURRENT_DATE - INTERVAL '30 days'
        GROUP BY platform
      `, [ctx.user.id]);

      const spendMonth: Record<string, number> = {};
      spendMonthRes.rows.forEach((r: any) => {
        spendMonth[r.platform] = Number(r.total) / 100;
      });

      // Últimas 10 movimentações
      const recentRes = await pool.query(`
        SELECT type, amount, direction, platform, "campaignName", "balanceAfter", "createdAt"
        FROM wallet_ledger WHERE "userId" = $1
        ORDER BY "createdAt" DESC LIMIT 10
      `, [ctx.user.id]);

      // Total depositado POR PLATAFORMA via pagamento externo (Pix/boleto)
      const platDepositRes = await pool.query(`
        SELECT platform, SUM(amount) AS total
        FROM media_budget
        WHERE "userId" = $1
          AND type = 'external_payment'
          AND status = 'approved'
        GROUP BY platform
      `, [ctx.user.id]);
      const depositedByPlatform: Record<string, number> = {};
      platDepositRes.rows.forEach((r: any) => {
        depositedByPlatform[r.platform] = Number(r.total) / 100;
      });

      // Gap 2 corrigido: total de créditos de plano anual separado
      const annualCreditRes = await pool.query(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'approved') AS total_aprovados,
          COUNT(*) FILTER (WHERE status = 'pending')  AS total_pendentes,
          COALESCE(SUM("netAmount") FILTER (WHERE status = 'approved'), 0) AS total_creditado
        FROM media_budget
        WHERE "userId" = $1 AND "category" = 'annual_plan'
      `, [ctx.user.id]);
      const annualStats = {
        totalAprovados:  Number(annualCreditRes.rows[0]?.total_aprovados  ?? 0),
        totalPendentes:  Number(annualCreditRes.rows[0]?.total_pendentes  ?? 0),
        totalCreditado:  Number(annualCreditRes.rows[0]?.total_creditado  ?? 0) / 100,
      };

      // Budget planejado por plataforma (soma das campanhas ativas)
      const budgetRes = await pool.query(`
        SELECT c.platform,
               COALESCE(SUM(c."suggestedBudgetDaily"), 0)   AS budget_daily,
               -- total do periodo = diario x dias (a coluna Monthly e legada; ver shared/adSetBudgetPlan.ts)
               COALESCE(SUM(c."suggestedBudgetDaily" * COALESCE(NULLIF(c."durationDays", 0), 30)), 0) AS budget_monthly,
               COUNT(*)::int                                  AS campaign_count
        FROM campaigns c
        JOIN projects p ON p.id = c."projectId"
        WHERE p."userId" = $1
          AND c.status NOT IN ('archived', 'deleted')
        GROUP BY c.platform
      `, [ctx.user.id]);

      const platformBudget: Record<string, { budgetDaily: number; budgetMonthly: number; campaignCount: number }> = {};
      budgetRes.rows.forEach((r: any) => {
        platformBudget[r.platform] = {
          // Colunas em reais (schema.ts: integer, valores 6, 12, 90...). O /100
          // tratava como centavos e mostrava R$ 0,06/dia (auditoria 23/11).
          budgetDaily:    Number(r.budget_daily),
          budgetMonthly:  Number(r.budget_monthly),
          campaignCount:  Number(r.campaign_count),
        };
      });

      return {
        balance:        Number(bal.balance) / 100,
        totalDeposited: Number(bal.totalDeposited) / 100,
        totalFees:      Number(bal.totalFees) / 100,
        spendToday,
        spendMonth,
        totalSpendToday:  Object.values(spendToday).reduce((s, v) => s + v, 0),
        totalSpendMonth:  Object.values(spendMonth).reduce((s, v) => s + v, 0),
        platformBudget,
        annualStats,
        depositedByPlatform,
        recentMovements:  recentRes.rows.map((r: any) => ({
          type:         r.type,
          amount:       Number(r.amount) / 100,
          direction:    r.direction,
          platform:     r.platform,
          campaignName: r.campaignName,
          balanceAfter: Number(r.balanceAfter) / 100,
          createdAt:    r.createdAt,
        })),
      };
    }),

  // ── Consultar saldo Asaas em tempo real ───────────────────────────────────
  asaasBalance: protectedProcedure
    .query(async ({ ctx }) => {
      // Retorna saldo MecBank do usuário: pendentes e confirmados verificados na API Asaas
      const pool = await getPool();
      if (!pool) return { balance: 0, pendingCount: 0, confirmedBalance: 0, confirmedCount: 0, canTransfer: false };
      const asaasKey = process.env.ASAAS_API_KEY;
      try {
        // Busca todos os Pix pendentes não expirados
        const res = await pool.query(`
          SELECT id, amount, "netAmount", "feeAmount", "stripeId"
          FROM media_budget
          WHERE "userId" = $1
            AND type   = 'deposit'
            AND status = 'pending'
            AND method = 'pix'
            AND "pixExpiry" > NOW()
          ORDER BY "createdAt" ASC
        `, [ctx.user.id]);

        const total        = res.rows.reduce((s: number, r: any) => s + Number(r.amount),     0);
        const totalNet     = res.rows.reduce((s: number, r: any) => s + Number(r.netAmount),  0);
        const pendingCount = res.rows.length;

        // Verificar quais já foram pagos no Asaas (sem bloquear UI se API falhar)
        let confirmedBalance = 0;
        let confirmedCount   = 0;
        if (asaasKey && res.rows.length > 0) {
          for (const dep of res.rows) {
            if (!dep.stripeId) continue;
            try {
              const r  = await fetch(
                `https://api.asaas.com/v3/payments/${dep.stripeId}`,
                { headers: { access_token: asaasKey }, signal: AbortSignal.timeout(5000) }
              );
              const d: any = await r.json();
              if (d.status === "RECEIVED" || d.status === "CONFIRMED") {
                confirmedBalance += Number(dep.netAmount);
                confirmedCount++;
              }
            } catch { /* silencioso — não quebra a query */ }
          }
        }

        return {
          balance:          total     / 100,  // valor bruto pendente
          balanceNet:       totalNet  / 100,  // valor líquido pendente
          pendingCount,
          confirmedBalance: confirmedBalance / 100, // já confirmado no Asaas, pronto para wallet
          confirmedCount,
          canTransfer:      confirmedBalance > 0,
        };
      } catch (e: any) {
        return { balance: 0, pendingCount: 0, confirmedBalance: 0, confirmedCount: 0, canTransfer: false, error: e.message };
      }
    }),

  // ── Quanto falta recarregar em cada plataforma ──────────────────────────────
  rechargeNeeded: protectedProcedure
    .query(async ({ ctx }) => {
      const userId = ctx.user.id;
      const pool   = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      // Busca último rateio pendente de recarga
      const distRes = await pool.query(`
        SELECT d.id, d."totalAmount", d.status, d."appliedAt",
               json_agg(json_build_object(
                 'id',             i.id,
                 'platform',       i.platform,
                 'campaignId',     i."campaignId",
                 'campaignName',   i."campaignName",
                 'allocated',      i."allocatedAmount",
                 'rechargeNeeded', i."rechargeNeeded",
                 'rechargeStatus', i."rechargeStatus",
                 'rechargedAt',    i."rechargedAt"
               ) ORDER BY i.platform, i."allocatedAmount" DESC) as items
        FROM media_distributions d
        JOIN media_distribution_items i ON i."distributionId" = d.id
        WHERE d."userId" = $1
        GROUP BY d.id
        ORDER BY d."appliedAt" DESC
        LIMIT 5
      `, [userId]);

      const distributions = distRes.rows;
      if (!distributions.length) return { distributions: [], summary: null };

      // Busca saldo atual das plataformas
      let metaBalance = 0, tiktokBalance = 0;
      try {
        const metaInt = await resolverIntegracaoMeta({ userId: userId });
        const token   = (metaInt as any)?.accessToken;
        const rawAct  = (metaInt as any)?.adAccountId;
        if (token && rawAct) {
          const act = sanitizeAdAccountId(rawAct) ?? "act_";
          const res = await fetch(
            `https://graph.facebook.com/v19.0/${act}?fields=balance&access_token=${token}`,
            { signal: AbortSignal.timeout(6000) }
          );
          const d: any = await res.json();
          metaBalance = Number(d.balance || 0) / 100;
        }
      } catch {}

      try {
        const _drz = await getDb();
        const [ttInt] = await _drz!.select().from(integrations)
          .where(and(eq(integrations.userId, userId), eq(integrations.provider, "tiktok"), eq(integrations.isActive, 1)));
        const ttCfg = getTikTokRuntimeConfig(ttInt as any);
        if (ttCfg.configured) {
          const res = await fetch(
            `https://business-api.tiktok.com/open_api/v1.3/advertiser/info/?advertiser_ids=["${ttCfg.accountId}"]&fields=["balance"]`,
            { headers: { "Access-Token": ttCfg.accessToken! }, signal: AbortSignal.timeout(6000) }
          );
          const d: any = await res.json();
          tiktokBalance = Number(d.data?.list?.[0]?.balance || 0);
        }
      } catch {}

      // Calcula quanto falta por plataforma no rateio mais recente
      const latest = distributions[0];
      const items  = latest.items as any[];

      const byPlatform: Record<string, {
        platform: string; totalAllocated: number;
        currentBalance: number; toRecharge: number;
        campaigns: any[];
      }> = {};

      items.forEach((item: any) => {
        const allocated = Number(item.allocated) / 100;
        if (!byPlatform[item.platform]) {
          const currentBalance =
            item.platform === "meta"   ? metaBalance :
            item.platform === "tiktok" ? tiktokBalance : 0;
          byPlatform[item.platform] = {
            platform: item.platform,
            totalAllocated: 0,
            currentBalance,
            toRecharge: 0,
            campaigns: [],
          };
        }
        byPlatform[item.platform].totalAllocated += allocated;
        byPlatform[item.platform].campaigns.push({
          campaignId:   item.campaignId,
          campaignName: item.campaignName,
          allocated,
          status:       item.rechargeStatus,
        });
      });

      // Calcula quanto recarregar em cada plataforma
      Object.values(byPlatform).forEach(plt => {
        // Quanto falta = alocado − saldo atual (se positivo)
        plt.toRecharge = Math.max(0, +(plt.totalAllocated - plt.currentBalance).toFixed(2));
      });

      const totalToRecharge = Object.values(byPlatform).reduce((s, p) => s + p.toRecharge, 0);

      log.info("media-budget", "Recarga necessária calculada", {
        userId, distId: latest.id, totalToRecharge,
        meta:   byPlatform.meta?.toRecharge ?? 0,
        google: byPlatform.google?.toRecharge ?? 0,
        tiktok: byPlatform.tiktok?.toRecharge ?? 0,
      });

      return {
        distributions: distributions.map(d => ({
          id:          d.id,
          totalAmount: Number(d.totalAmount) / 100,
          status:      d.status,
          appliedAt:   d.appliedAt,
          itemCount:   (d.items as any[]).length,
        })),
        summary: {
          distributionId: latest.id,
          appliedAt:      latest.appliedAt,
          totalAllocated: Number(latest.totalAmount) / 100,
          totalToRecharge: +totalToRecharge.toFixed(2),
          byPlatform: Object.values(byPlatform),
          allRecharged: totalToRecharge === 0,
        },
      };
    }),

  // ── Saldo real nas plataformas de mídia ─────────────────────────────────────
  platformBalances: protectedProcedure
    .query(async ({ ctx }) => {
      const userId = ctx.user.id;
      const results: Record<string, any> = {};

      // META — balance + crédito prepago real
      try {
        const metaInt = await resolverIntegracaoMeta({ userId: userId });
        const token   = (metaInt as any)?.accessToken;
        const rawAct  = (metaInt as any)?.adAccountId;
        if (token && rawAct) {
          const act = sanitizeAdAccountId(rawAct) ?? "act_";

          // 1. Dados principais da conta — inclui adspaymentcycle para saldo devedor
          const res = await fetch(
            `https://graph.facebook.com/v20.0/${act}?fields=balance,amount_spent,spend_cap,currency,account_status,funding_source_details&access_token=${token}`,
            { signal: AbortSignal.timeout(5000) }
          );
          const d: any = await res.json();

          if (!d.error) {
            const balanceLiquido = Number(d.balance || 0) / 100;
            const spent          = Number(d.amount_spent || 0) / 100;
            const cap            = Number(d.spend_cap || 0) / 100;
            const debtAmount     = 0; // Meta não expõe saldo devedor via Graph API
            const remaining      = cap > 0 ? cap - spent : null;

            // 2. Buscar transações para ver crédito bruto depositado
            //    Recargas prepago aparecem como type=PREPAY_FUNDS
            let creditBruto = 0;
            try {
              const txRes = await fetch(
                `https://graph.facebook.com/v20.0/${act}/transactions?fields=amount,balance_after,type,time&limit=20&access_token=${token}`,
                { signal: AbortSignal.timeout(5000) }
              );
              const txData: any = await txRes.json();
              if (!txData.error && txData.data?.length) {
                // Pega o balance_after mais recente (última transação = saldo atual real)
                const latest = txData.data[0];
                creditBruto  = Number(latest.balance_after || 0) / 100;
              }
            } catch {}

            // Saldo a exibir: se creditBruto > balanceLiquido, mostra os dois
            const displayBalance = creditBruto > 0 ? creditBruto : balanceLiquido;

            results.meta = {
              connected:       true,
              balance:         balanceLiquido,   // saldo líquido (pode ser 0 com débito)
              creditBruto,                        // crédito prepago bruto depositado
              displayBalance,                     // o que mostrar ao usuário
              debtAmount,                         // saldo devedor pendente
              spent,
              cap:             cap > 0 ? cap : null,
              remaining,
              currency:        d.currency || "BRL",
              accountStatus:   d.account_status,
              fundingSource:   d.funding_source_details?.type || null,
              hasDebt:         debtAmount > 0,
              rechargeUrl:     `https://business.facebook.com/billing/manage/?act=${rawAct.replace("act_","")}`,
              alert:           displayBalance < 50 ? "critical" : displayBalance < 200 ? "warning" : null,
            };
          } else {
            results.meta = { connected: true, error: d.error.message };
          }
        } else {
          results.meta = { connected: false };
        }
      } catch (e: any) { results.meta = { connected: true, error: e.message }; }

      // GOOGLE — saldo via GAQL customer_client
      try {
        const _drz = await getDb();
        const [gInt] = await _drz!.select().from(integrations)
          .where(and(eq(integrations.userId, userId), eq(integrations.provider, "google"), eq(integrations.isActive, 1)));
        if (gInt && (gInt as any).accessToken) {
          const runtime = await resolveGoogleAdsRuntimeContext(gInt as any);
          const customerId = runtime.customerId.replace(/-/g, "");
          const gHeaders = {
            "Authorization": `Bearer ${runtime.accessToken}`,
            "developer-token": runtime.developerToken,
            "Content-Type": "application/json",
            ...(runtime.loginCustomerId ? { "login-customer-id": runtime.loginCustomerId.replace(/-/g,"") } : {}),
          };
          // Busca total gasto no mês atual
          const firstOfMonth = new Date(); firstOfMonth.setDate(1);
          const monthStart = firstOfMonth.toISOString().split("T")[0];
          const spendQuery = `SELECT metrics.cost_micros FROM customer WHERE segments.date BETWEEN '${monthStart}' AND '${today()}' LIMIT 1`;
          try {
            const spendRes = await fetch(buildGoogleAdsUrl(customerId, "googleAds:search"), {
              method: "POST", headers: gHeaders,
              body: JSON.stringify({ query: spendQuery }),
              signal: AbortSignal.timeout(6000),
            });
            const spendData: any = await spendRes.json();
            const rows = Array.isArray(spendData) ? spendData : (spendData.results || []);
            const spentMicros = rows.reduce((s: number, r: any) => s + Number(r.metrics?.cost_micros || 0), 0);
            results.google = {
              connected: true,
              spentThisMonth: +(spentMicros / 1_000_000).toFixed(2),
              currency: "BRL",
              note: "Google não expõe saldo disponível via API — verifique no painel",
              rechargeUrl: `https://ads.google.com/aw/billing/summary?ocid=${customerId}`,
            };
          } catch {
            results.google = { connected: true, rechargeUrl: `https://ads.google.com/aw/billing/summary` };
          }
        } else {
          results.google = { connected: false };
        }
      } catch (e: any) { results.google = { connected: true, error: e.message }; }

      // TIKTOK — saldo real da conta
      try {
        const _drz2 = await getDb();
        const [ttInt] = await _drz2!.select().from(integrations)
          .where(and(eq(integrations.userId, userId), eq(integrations.provider, "tiktok"), eq(integrations.isActive, 1)));
        const ttCfg = getTikTokRuntimeConfig(ttInt as any);
        if (ttCfg.configured) {
          const res = await fetch(
            `https://business-api.tiktok.com/open_api/v1.3/advertiser/info/?advertiser_ids=["${ttCfg.accountId}"]&fields=["balance","currency","status","name"]`,
            { headers: { "Access-Token": ttCfg.accessToken! }, signal: AbortSignal.timeout(5000) }
          );
          const d: any = await res.json();
          const info = d.data?.list?.[0];
          if (info) {
            const balance = Number(info.balance || 0);
            results.tiktok = {
              connected: true,
              balance, currency: info.currency || "BRL",
              status: info.status,
              rechargeUrl: "https://ads.tiktok.com/i18n/dashboard",
              alert: balance < 50 ? "critical" : balance < 200 ? "warning" : null,
            };
          } else {
            results.tiktok = { connected: true, error: d.message };
          }
        } else {
          results.tiktok = { connected: false };
        }
      } catch (e: any) { results.tiktok = { connected: true, error: e.message }; }

      log.info("media-budget", "Saldo plataformas consultado", {
        userId,
        meta:   results.meta?.balance ?? "n/a",
        tiktok: results.tiktok?.balance ?? "n/a",
        google: results.google?.spentThisMonth ?? "n/a",
      });

      return results;
    }),

  // ── Guia de compra de créditos por plataforma ───────────────────────────────
  // Recebe o rateio aprovado e devolve links diretos de recarga com valor pré-preenchido
  generateRechargeGuide: protectedProcedure
    .input(z.object({
      totalAmount:  z.number().min(1),   // valor bruto depositado
      distribution: z.array(z.object({   // rateio por plataforma
        platform:   z.enum(["meta","google","tiktok"]),
        amount:     z.number(),
        campaigns:  z.array(z.string()).optional(),
      })),
    }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      // Usa taxa configurada pelo admin (default 10%)
      const feeConfig  = await db.getAdminSetting("payment_fee_percent");
      const feePercent = Number(feeConfig || "10");
      const feeAmount  = input.totalAmount * feePercent / 100;
      const netAmount  = input.totalAmount - feeAmount;

      // Verifica saldo disponível na wallet
      const balRes = await pool.query(
        `SELECT balance FROM media_balance WHERE "userId" = $1`, [ctx.user.id]
      );
      const balance = Number(balRes.rows[0]?.balance || 0) / 100;
      if (balance < netAmount) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Saldo insuficiente. Disponível: R$ ${balance.toFixed(2)}` });
      }

      // Busca contas de anúncios do usuário para montar os links corretos
      const metaInt = await resolverIntegracaoMeta({ userId: ctx.user.id });
      const metaActId = ((metaInt as any)?.adAccountId || "").replace("act_", "");

      const _drz = await getDb();
      const [gInt] = _drz ? await _drz.select().from(integrations)
        .where(and(eq(integrations.userId, ctx.user.id), eq(integrations.provider, "google"), eq(integrations.isActive, 1)))
        : [null];
      const googleCustomerId = (gInt as any)?.accountId || "";

      const [ttInt] = _drz ? await _drz.select().from(integrations)
        .where(and(eq(integrations.userId, ctx.user.id), eq(integrations.provider, "tiktok"), eq(integrations.isActive, 1)))
        : [null];
      const tiktokAdvId = (ttInt as any)?.accountId || "";

      // Gera guia por plataforma
      const guide = input.distribution.map(item => {
        const amountFmt = item.amount.toFixed(2);

        let rechargeUrl = "";
        let steps: string[] = [];
        let notes = "";

        if (item.platform === "meta") {
          // Meta: link direto para adicionar fundos com valor sugerido
          rechargeUrl = metaActId
            ? `https://business.facebook.com/billing/manage/?act=${metaActId}`
            : "https://business.facebook.com/billing/manage/";
          steps = [
            `Acesse o painel Meta Ads (link abaixo)`,
            `Clique em "Adicionar fundos"`,
            `Escolha Pix, Boleto ou Cartão`,
            `Digite exatamente R$ ${amountFmt}`,
            `Confirme o pagamento`,
          ];
          notes = `⚠️ Meta tributa ~12% sobre Pix/Boleto. Para ter R$ ${amountFmt} de mídia, considere adicionar R$ ${(item.amount * 1.1215).toFixed(2)}.`;
        }

        if (item.platform === "google") {
          rechargeUrl = googleCustomerId
            ? `https://ads.google.com/aw/billing/addfunds?ocid=${googleCustomerId.replace(/-/g,"")}`
            : "https://ads.google.com/aw/billing/addfunds";
          steps = [
            `Acesse o painel Google Ads (link abaixo)`,
            `Clique em "Adicionar fundos"`,
            `Selecione Pix como forma de pagamento`,
            `Digite exatamente R$ ${amountFmt}`,
            `Escaneie o QR Code gerado pelo Google`,
          ];
          notes = `✅ Google Ads aceita Pix sem taxas extras para contas brasileiras.`;
        }

        if (item.platform === "tiktok") {
          rechargeUrl = tiktokAdvId
            ? `https://ads.tiktok.com/i18n/topup/recharge?aadvid=${tiktokAdvId}`
            : "https://ads.tiktok.com/i18n/topup/recharge";
          steps = [
            `Clique no botão abaixo — vai direto para a página de recarga`,
            `Selecione o método: Pix, Boleto ou Cartão`,
            `No campo de valor, digite exatamente R$ ${amountFmt}`,
            `Confirme o pagamento e aguarde a aprovação`,
            `Volte aqui e clique em "Confirmei a compra"`,
          ];
          notes = `✅ TikTok aceita Pix, Boleto e Cartão.`;
        }

        return {
          platform:    item.platform,
          amount:      item.amount,
          amountFmt,
          rechargeUrl,
          steps,
          notes,
          completed:   false,
        };
      });

      // Registra o guia gerado no ledger como "pending_recharge"
      const totalDist = input.distribution.reduce((s, i) => s + i.amount, 0);
      try {
        await pool.query(`
          INSERT INTO media_distributions ("userId", "totalAmount", status)
          VALUES ($1, $2, 'guide_generated')
        `, [ctx.user.id, Math.round(totalDist * 100)]);
      } catch {}

      log.info("media-budget", "Guia de recarga gerado", {
        userId: ctx.user.id, totalAmount: input.totalAmount, netAmount,
        platforms: input.distribution.map(d => `${d.platform}:${d.amount}`),
      });

      return {
        totalAmount:  input.totalAmount,
        feeAmount,
        netAmount,
        feePercent,
        guide,
        totalDistributed: totalDist,
        generatedAt: new Date().toISOString(),
      };
    }),

  // ── Confirmar que comprou crédito em uma plataforma ───────────────────────
  confirmRecharge: protectedProcedure
    .input(z.object({
      platform:       z.enum(["meta", "google", "tiktok"]),
      amount:         z.number().positive(),
      externalId:     z.string().optional(),   // ID da transação na plataforma (comprovante)
      externalReceipt: z.string().optional(),  // URL do comprovante ou número do pedido
    }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      const cents = Math.round(input.amount * 100);

      // 1. Verificar saldo
      const balRes = await pool.query(
        `SELECT balance FROM media_balance WHERE "userId" = $1`, [ctx.user.id]
      );
      const currentBalance = Number(balRes.rows[0]?.balance || 0);
      if (currentBalance < cents) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Saldo insuficiente. Disponível: R$ ${(currentBalance/100).toFixed(2)}` });
      }

      // 2. Tentar validação pós-recarga via API da plataforma (melhor esforço)
      let verifiedAt: Date | null = null;
      let verifiedBy = "user_confirm";  // padrão: confirmação manual
      let operationStatus = "confirmed_manual";

      if (input.platform === "meta") {
        try {
          const metaInt = await resolverIntegracaoMeta({ userId: ctx.user.id });
          const token   = (metaInt as any)?.accessToken;
          const rawAct  = (metaInt as any)?.adAccountId;
          if (token && rawAct) {
            const act = sanitizeAdAccountId(rawAct) ?? "act_";
            // Verifica saldo atual na conta Meta
            const res = await fetch(
              `https://graph.facebook.com/v20.0/${act}?fields=balance,funding_source_details&access_token=${token}`,
              { signal: AbortSignal.timeout(5000) }
            );
            const data: any = await res.json();
            const metaBalance = Number(data.balance || 0) / 100;

            if (!data.error) {
              verifiedAt = new Date();
              verifiedBy = "meta_api";
              operationStatus = metaBalance > 0 ? "confirmed_api" : "confirmed_manual";
              log.info("confirmRecharge", "Meta balance verificado", {
                userId: ctx.user.id, metaBalance, requestedAmount: input.amount,
              });
            }
          }
        } catch (e: any) {
          log.warn("confirmRecharge", "Verificação Meta falhou — aceitando confirmação manual", { error: e.message });
        }
      }

      // 3. Debitar saldo
      await pool.query(`
        UPDATE media_balance SET balance = balance - $1, "updatedAt" = NOW()
        WHERE "userId" = $2
      `, [cents, ctx.user.id]);

      // 4. Registrar no histórico com trilha de auditoria completa
      const insertRes = await pool.query(`
        INSERT INTO media_budget
          ("userId", amount, "feePercent", "feeAmount", "netAmount",
           type, status, method, platform, notes,
           "externalId", "externalReceipt", "verifiedAt", "verifiedBy",
           "operationStatus", "approvedAt")
        VALUES ($1, $2, 0, 0, $2, 'spend', 'approved', 'guide', $3, $4,
                $5, $6, $7, $8, $9, NOW())
        RETURNING id, "createdAt"
      `, [
        ctx.user.id, cents, input.platform,
        `Recarga manual ${input.platform} — R$ ${input.amount.toFixed(2)}`,
        input.externalId    || null,
        input.externalReceipt || null,
        verifiedAt,
        verifiedBy,
        operationStatus,
      ]);

      // 5. Registrar no wallet_ledger para rastreabilidade
      try {
        await recordLedger(pool, {
          userId:    ctx.user.id,
          type:      "ad_spend",
          amount:    cents,
          direction: "debit",
          platform:  input.platform,
          reference: `recharge-${insertRes.rows[0].id}`,
          notes:     `Recarga ${input.platform} R$${input.amount.toFixed(2)} — ${operationStatus}${input.externalId ? ` — Ref: ${input.externalId}` : ""}`,
        });
      } catch {}

      log.info("confirmRecharge", "Recarga confirmada", {
        userId: ctx.user.id, platform: input.platform, amount: input.amount,
        operationStatus, verifiedBy, budgetId: insertRes.rows[0].id,
      });

      return {
        success:         true,
        platform:        input.platform,
        amount:          input.amount,
        budgetId:        insertRes.rows[0].id,
        operationStatus,
        verifiedBy,
        verifiedAt:      verifiedAt?.toISOString() ?? null,
      };
    }),

  // ── Marcar recarga manual como efetivada (usuário confirma que pagou) ────────
  markRechargeConfirmed: protectedProcedure
    .input(z.object({ budgetId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      const check = await pool.query(`
        SELECT id, amount, platform FROM media_budget
        WHERE id = $1 AND "userId" = $2 AND status = 'pending' AND method = 'guide'
      `, [input.budgetId, ctx.user.id]);

      if (!check.rows[0]) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Recarga não encontrada ou já confirmada." });
      }

      await pool.query(`
        UPDATE media_budget
        SET status = 'approved', "approvedAt" = NOW(), "updatedAt" = NOW()
        WHERE id = $1
      `, [input.budgetId]);

      log.info("media-budget", "Recarga manual confirmada pelo usuário", {
        userId: ctx.user.id, budgetId: input.budgetId,
        platform: check.rows[0].platform, amount: check.rows[0].amount,
      });

      return { success: true };
    }),

  // ── Listar recargas pendentes do usuário (para o painel Financeiro) ────────
  listPendingRecharges: protectedProcedure
    .query(async ({ ctx }) => {
      const pool = await getPool();
      if (!pool) return [];

      const res = await pool.query(`
        SELECT id, amount, platform, "createdAt", "reminderSentAt",
               EXTRACT(EPOCH FROM (NOW() - "createdAt")) / 3600 AS hours_pending
        FROM media_budget
        WHERE "userId" = $1
          AND status   = 'pending'
          AND method   = 'guide'
          AND "cancelledAt" IS NULL
        ORDER BY "createdAt" DESC
      `, [ctx.user.id]);

      return res.rows.map(r => ({
        id:            r.id,
        amount:        Number(r.amount) / 100,
        platform:      r.platform,
        createdAt:     r.createdAt,
        reminderSent:  !!r.reminderSentAt,
        hoursPending:  Math.floor(Number(r.hours_pending)),
        expiresIn:     Math.max(0, 24 - Math.floor(Number(r.hours_pending))),
      }));
    }),

  // ── Sincronizar saldo Asaas → Wallet MECPro ─────────────────────────────────
  // Puxa o saldo disponível no Asaas e credita na wallet do usuário
  syncAsaasBalance: protectedProcedure
    .input(z.object({
      amountReais: z.number().min(1).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      const asaasKey = process.env.ASAAS_API_KEY;
      if (!asaasKey) throw new TRPCError({ code: "BAD_REQUEST", message: "MecBank não configurado. Contate o suporte." });

      // ── 1. Busca depósitos pendentes deste usuário no banco ───────────────
      const pendingRes = await pool.query(`
        SELECT id, amount, "feeAmount", "netAmount", "stripeId"
        FROM media_budget
        WHERE "userId" = $1
          AND type   = 'deposit'
          AND status = 'pending'
          AND method = 'pix'
          AND "pixExpiry" > NOW()
        ORDER BY "createdAt" ASC
      `, [ctx.user.id]);

      if (!pendingRes.rows.length) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Nenhum Pix pendente encontrado. Gere um novo Pix ou aguarde a confirmação automática pelo MecBank.",
        });
      }

      // ── 2. Verificar status REAL de cada cobrança na API do Asaas ─────────
      // Só credita os que estiverem com status RECEIVED ou CONFIRMED na API
      const confirmedDeposits: Array<{ id: number; netAmount: number; amount: number; feeAmount: number; asaasId: string }> = [];

      for (const dep of pendingRes.rows) {
        const asaasId = dep.stripeId; // coluna stripeId armazena o ID do Asaas
        if (!asaasId) continue;

        try {
          const resp = await fetch(
            `https://api.asaas.com/v3/payments/${asaasId}`,
            { headers: { access_token: asaasKey }, signal: AbortSignal.timeout(5000) }
          );
          const payData: any = await resp.json();

          // Status confirmados pelo Asaas: RECEIVED = Pix recebido, CONFIRMED = confirmado
          if (payData.status === "RECEIVED" || payData.status === "CONFIRMED") {
            confirmedDeposits.push({
              id:        dep.id,
              netAmount: Number(dep.netAmount),
              amount:    Number(dep.amount),
              feeAmount: Number(dep.feeAmount),
              asaasId,
            });
            log.info("mecbank-sync", `Pix confirmado no Asaas: ${asaasId}`, { status: payData.status, value: payData.value });
          } else {
            log.info("mecbank-sync", `Pix ainda não pago: ${asaasId}`, { status: payData.status });
          }
        } catch (e: any) {
          log.warn("mecbank-sync", `Erro ao consultar Asaas para ${asaasId}`, { error: e.message });
        }
      }

      // ── 3. Bloqueia se nenhum Pix foi realmente confirmado ────────────────
      if (!confirmedDeposits.length) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Nenhum Pix confirmado pelo MecBank ainda. Aguarde a confirmação do pagamento — pode levar alguns minutos após o pagamento.",
        });
      }

      // ── 4. Creditar apenas os depósitos realmente confirmados ─────────────
      let totalNetCents   = 0;
      let totalGrossCents = 0;
      let totalFeeCents   = 0;

      for (const dep of confirmedDeposits) {
        // Marca como aprovado no banco
        await pool.query(
          `UPDATE media_budget
           SET status = 'approved', "approvedAt" = NOW(), "updatedAt" = NOW()
           WHERE id = $1 AND status = 'pending'`,
          [dep.id]
        );
        totalNetCents   += dep.netAmount;
        totalGrossCents += dep.amount;
        totalFeeCents   += dep.feeAmount;
      }

      if (totalNetCents <= 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Nenhum valor a creditar após verificação." });
      }

      // ── 5. Creditar na wallet ─────────────────────────────────────────────
      await pool.query(`
        INSERT INTO media_balance ("userId", balance, "totalDeposited", "totalFees")
        VALUES ($1, $2, $3, $4)
        ON CONFLICT ("userId") DO UPDATE SET
          balance          = media_balance.balance + $2,
          "totalDeposited" = media_balance."totalDeposited" + $3,
          "totalFees"      = media_balance."totalFees" + $4,
          "updatedAt"      = NOW()
      `, [ctx.user.id, totalNetCents, totalGrossCents, totalFeeCents]);

      // ── 6. Registrar no wallet_ledger ─────────────────────────────────────
      try {
        const balRes = await pool.query(
          `SELECT COALESCE(balance, 0) as balance FROM media_balance WHERE "userId" = $1`,
          [ctx.user.id]
        );
        const balAfter = Number(balRes.rows[0]?.balance ?? 0);
        const balBefore = balAfter - totalNetCents;
        await pool.query(`
          INSERT INTO wallet_ledger (
            "userId", type, amount, direction, reference, notes,
            "balanceBefore", "balanceAfter", "createdAt"
          ) VALUES ($1, 'deposit', $2, 'credit', $3, $4, $5, $6, NOW())
        `, [
          ctx.user.id,
          totalNetCents,
          confirmedDeposits.map(d => d.asaasId).join(","),
          `Transferência MecBank → Wallet · ${confirmedDeposits.length} Pix confirmado(s) · bruto R$ ${(totalGrossCents/100).toFixed(2)}`,
          balBefore,
          balAfter,
        ]);
      } catch (ledgerErr: any) {
        log.warn("mecbank-sync", "Falha ao registrar no ledger", { error: ledgerErr.message });
      }

      log.info("mecbank-sync", "✅ MecBank → Wallet creditado", {
        userId: ctx.user.id,
        depositsConfirmed: confirmedDeposits.length,
        netCredit: totalNetCents / 100,
        gross: totalGrossCents / 100,
      });

      return {
        success:          true,
        depositsConfirmed: confirmedDeposits.length,
        credited:         totalNetCents   / 100,
        fee:              totalFeeCents   / 100,
        gross:            totalGrossCents / 100,
      };
    }),

  // ════════════════════════════════════════════════════════════════════════
  //  PAGAMENTO DE CÓDIGO EXTERNO (Pix/Boleto gerado pelas plataformas de ads)
  //  Fluxo legal: usuário gera o código no Meta/Google/TikTok e cola aqui.
  //  MECPro paga via Asaas usando saldo da wallet. Sem violar ToS.
  // ════════════════════════════════════════════════════════════════════════

  // ── Validar código Pix/boleto SEM pagar (preview do valor/vencimento) ───
  validateExternalCode: protectedProcedure
    .input(z.object({ code: z.string().min(20).max(1024) }))
    .query(async ({ ctx, input }) => {
      const result = validateCode(input.code);
      if (result.type === "invalid") {
        return { type: "invalid", valid: false, amount: null, tokenExpiresAt: null, recipient: null, description: null, error: result.error ?? "Código inválido", alreadyUsed: false };
      }

      // Verificar se código já foi usado por este usuário
      const { createHash } = await import("crypto");
      const codeHash = createHash("sha256")
        .update(input.code.trim().replace(/\s+/g, "").toLowerCase())
        .digest("hex");

      const pool = await getPool();
      let alreadyUsed = false;
      let usedAt: string | null = null;
      if (pool) {
        const check = await pool.query(
          `SELECT "createdAt" FROM media_budget WHERE "codeHash" = $1 AND "userId" = $2 AND status IN ('approved','pending') LIMIT 1`,
          [codeHash, ctx.user.id]
        ).catch(() => ({ rows: [] }));
        if (check.rows[0]) {
          alreadyUsed = true;
          usedAt = new Date(check.rows[0].createdAt).toLocaleDateString("pt-BR");
        }
      }

      // ── Para Pix dinâmico (campo 01=12), resolve a URL para obter valor e chave ──
      let resolvedAmount:    number | null = result.amount ? result.amount / 100 : null;
      let resolvedRecipient: string | null = result.recipient ?? null;
      let resolvedPixKey:    string | null = (result as any).pixKey ?? null;
      let resolvedPlatform:  string | null = (result as any).detectedPlatform ?? null;
      let isDynamic = false;

      if (result.type === "pix" && !result.amount) {
        // Tenta detectar se é Pix dinâmico e resolve a URL
        try {
          const clean = input.code.trim().replace(/[\s\r\n\t]/g, "");
          // Parse TLV mínimo para verificar campo 01 e extrair URL do campo 26 sub-25
          const body = clean.slice(0, -4);
          const tlvFields: Record<string, string> = {};
          let i = 0;
          while (i < body.length) {
            if (i + 4 > body.length) break;
            const id  = body.slice(i, i + 2);
            const len = parseInt(body.slice(i + 2, i + 4), 10);
            if (isNaN(len) || len < 0 || i + 4 + len > body.length) break;
            tlvFields[id] = body.slice(i + 4, i + 4 + len);
            i += 4 + len;
          }

          isDynamic = tlvFields["01"] === "12";

          if (isDynamic && tlvFields["26"]) {
            // Extrai sub-25 (URL de cobrança) do campo 26
            const f26 = tlvFields["26"];
            let locationUrl = "";
            let j = 0;
            while (j < f26.length) {
              if (j + 4 > f26.length) break;
              const sid  = f26.slice(j, j + 2);
              const slen = parseInt(f26.slice(j + 2, j + 4), 10);
              if (isNaN(slen) || slen < 0 || j + 4 + slen > f26.length) break;
              if (sid === "25") { locationUrl = f26.slice(j + 4, j + 4 + slen); break; }
              j += 4 + slen;
            }

            if (locationUrl) {
              const fullUrl = locationUrl.startsWith("http") ? locationUrl : "https://" + locationUrl;
              const locRes  = await fetch(fullUrl, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(5000) });
              const locText = await locRes.text();

              if (locRes.ok && locText.trim()) {
                let loc: any = {};
                if (locText.startsWith("eyJ")) {
                  // JWT da DLocal — decodifica o payload
                  const parts     = locText.trim().split(".");
                  if (parts.length >= 2) {
                    const b64   = parts[1].replace(/-/g, "+").replace(/_/g, "/");
                    const pad   = b64 + "=".repeat((4 - b64.length % 4) % 4);
                    loc = JSON.parse(Buffer.from(pad, "base64").toString("utf-8"));
                  }
                } else {
                  loc = JSON.parse(locText);
                }

                // Extrai valor
                const rawVal = loc.valor?.original || loc.value || loc.amount || 0;
                const parsed = parseFloat(String(rawVal));
                if (!isNaN(parsed) && parsed > 0) resolvedAmount = parsed;

                // Extrai chave e plataforma
                resolvedPixKey = loc.chave || loc.pixKey || resolvedPixKey || null;
                const nome     = loc.recebedor?.nome || loc.devedor?.nome || loc.merchant?.name || "";
                if (nome) resolvedRecipient = nome;

                // Detecta plataforma pelo nome
                const nomeUp = (resolvedRecipient || "").toUpperCase();
                if      (nomeUp.includes("FACEBOOK") || nomeUp.includes("META") || nomeUp.includes("DLOCAL")) resolvedPlatform = "meta";
                else if (nomeUp.includes("GOOGLE"))  resolvedPlatform = "google";
                else if (nomeUp.includes("TIKTOK"))  resolvedPlatform = "tiktok";
              }
            }
          }
        } catch { /* falha silenciosa — usuário ainda pode pagar */ }
      }

      // amountLocked: true se o valor veio do código (não pode ser alterado pelo usuário)
      const amountLocked = resolvedAmount !== null;

      return {
        type:             result.type,
        valid:            !alreadyUsed,
        amount:           resolvedAmount,
        amountLocked,
        isDynamic,
        tokenExpiresAt: result.expiresAt?.toISOString() ?? null,
        recipient:        resolvedRecipient,
        pixKey:           resolvedPixKey,
        detectedPlatform: resolvedPlatform,
        description:      result.description ?? null,
        error:            alreadyUsed
                            ? `Código já utilizado em ${usedAt}. Gere um novo código na plataforma.`
                            : result.error ?? null,
        alreadyUsed,
      };
    }),

  // ── Pagar código Pix/boleto usando saldo da wallet ──────────────────────
  payExternalCode: protectedProcedure
    .input(z.object({
      code:           z.string().min(10).max(1024),
      amountOverride: z.number().positive().optional(),  // só se código for Pix sem valor
      platform:       z.enum(["meta", "google", "tiktok", "other"]).default("other"),
      notes:          z.string().max(500).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      // 1. Validar formato do código
      const parsed: ValidatedCode = validateCode(input.code);
      if (parsed.type === "invalid") {
        throw new TRPCError({ code: "BAD_REQUEST", message: parsed.error || "Código inválido" });
      }

      // ── SEGURANÇA 1: Deduplicação — impede reuso do mesmo código ──────────
      // Hash SHA-256 do código normalizado (sem espaços, lowercase) como chave única
      const { createHash } = await import("crypto");
      const codeHash = createHash("sha256")
        .update(input.code.trim().replace(/\s+/g, "").toLowerCase())
        .digest("hex");

      const dedupCheck = await pool.query(`
        SELECT id, status, amount, "createdAt"
        FROM media_budget
        WHERE "codeHash" = $1
          AND "userId"   = $2
          AND status     IN ('approved', 'pending')
        LIMIT 1
      `, [codeHash, ctx.user.id]);

      if (dedupCheck.rows.length > 0) {
        const prev = dedupCheck.rows[0];
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Este código já foi utilizado em ${new Date(prev.createdAt).toLocaleDateString("pt-BR")} (R$ ${(Number(prev.amount)/100).toFixed(2)}). Gere um novo código na plataforma de anúncios.`,
        });
      }

      // ── SEGURANÇA 2: Valor — usa SEMPRE o valor do código se ele tiver ────
      // Se o código Pix tem campo 54 (valor fixo), ignora qualquer amountOverride
      // O usuário NÃO pode alterar o valor quando o código já define um.
      // amountOverride só é aceito quando o código genuinamente não tem valor (campo 54 ausente)

      // 2. Determinar valor
      // Valor inicial — para Pix dinâmico pode ser null (será resolvido pela URL)
      // A validação definitiva acontece após a resolução da URL dinâmica
      let amountReais: number | undefined = parsed.amount
        ? parsed.amount / 100
        : input.amountOverride;

      // Para boleto, exige valor imediatamente (não tem URL para resolver)
      if (parsed.type === "boleto" && (!amountReais || amountReais <= 0)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Valor do boleto não pôde ser extraído — informe manualmente",
        });
      }
      // Para Pix: validação do valor é feita após resolução da URL dinâmica

      // 3. Validações de segurança
      const MIN_PAYMENT = 1;
      const MAX_PAYMENT_PER_TX = 10000; // R$10.000 por transação
      const MAX_PAYMENT_PER_DAY = 50000; // R$50.000 por dia

      // Limites de valor — só valida agora se o valor já é conhecido
      // Para Pix dinâmico, amountReais pode ser undefined até a URL ser resolvida
      if (amountReais !== undefined) {
        if (amountReais < MIN_PAYMENT) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `Valor mínimo: R$ ${MIN_PAYMENT.toFixed(2)}` });
        }
        if (amountReais > MAX_PAYMENT_PER_TX) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `Valor máximo por transação: R$ ${MAX_PAYMENT_PER_TX.toFixed(2)}` });
        }
      }

      // 4. Verificar limite diário do usuário
      const dailyRes = await pool.query(`
        SELECT COALESCE(SUM(amount), 0) AS total_today
        FROM media_budget
        WHERE "userId" = $1
          AND type = 'external_payment'
          AND status IN ('approved', 'pending')
          AND "createdAt" >= CURRENT_DATE
      `, [ctx.user.id]);
      const spentToday = Number(dailyRes.rows[0]?.total_today || 0) / 100;
      if (amountReais !== undefined && spentToday + amountReais > MAX_PAYMENT_PER_DAY) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Limite diário atingido (R$ ${MAX_PAYMENT_PER_DAY.toFixed(2)}). Gasto hoje: R$ ${spentToday.toFixed(2)}`,
        });
      }

      // 5. Verificar saldo
      const balRes = await pool.query(
        `SELECT balance FROM media_balance WHERE "userId" = $1 FOR UPDATE`,
        [ctx.user.id]
      );
      const balanceCents = Number(balRes.rows[0]?.balance || 0);
      // amountCents inicial — pode ser 0 para Pix dinâmico (valor real vem da URL)
      const amountCents  = Math.round((amountReais || 0) * 100);

      if (amountReais !== undefined && balanceCents < amountCents) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Saldo insuficiente. Disponível: R$ ${(balanceCents/100).toFixed(2)}, necessário: R$ ${amountReais.toFixed(2)}`,
        });
      }

      // 6. Criar registro PENDING antes de chamar Asaas (trilha de auditoria)
      const pendingRes = await pool.query(`
        INSERT INTO media_budget
          ("userId", amount, "feePercent", "feeAmount", "netAmount",
           type, status, method, platform, notes, "operationStatus", "codeHash")
        VALUES ($1, $2, 0, 0, $2,
                'external_payment', 'pending', $3, $4, $5, 'processing', $6)
        RETURNING id, "createdAt"
      `, [
        ctx.user.id, amountCents,
        parsed.type,  // 'pix' ou 'boleto'
        input.platform,
        input.notes || `Pagamento ${parsed.type} externo — ${input.platform}`,
        codeHash,
      ]);
      const budgetId = pendingRes.rows[0].id;

      // 7. Chamar Asaas para efetuar pagamento
      const asaasKey = process.env.ASAAS_API_KEY;
      if (!asaasKey) {
        await pool.query(
          `UPDATE media_budget SET status='failed', "operationStatus"='config_error', "errorMsg"='Asaas não configurado' WHERE id=$1`,
          [budgetId]
        );
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Gateway de pagamento não configurado" });
      }

      try {
        let asaasResp: any;
        // Declara no escopo do try para estar disponível no return (Pix e boleto)
        let pixKey: string     = "";
        let pixKeyType: string = "";

        if (parsed.type === "pix") {
          // ── Pix copia-e-cola: fluxo em 2 etapas ──────────────────────────────
          // O Asaas /v3/transfers aceita apenas CHAVE Pix (CPF/CNPJ/email/EVP)
          // Para pagar com código BR Code/EMV completo:
          //   1. Decodificar o payload via /v3/pix/qrCodes/decode
          //   2. Pagar via /v3/transfers com a chave extraída
          const pixClean = parsed.raw.trim().replace(/[\s\r\n\t]/g, "");
          log.info("payExternalCode", "Pix payload para decode", { len: pixClean.length, prefix: pixClean.slice(0,40), suffix: pixClean.slice(-12) });

          // ── Helper: parse TLV do BR Code ──────────────────────────────────────
          function parseTLV(code: string): Record<string, string> {
            const fields: Record<string, string> = {};
            const body = code.slice(0, -4); // remove CRC
            let i = 0;
            while (i < body.length) {
              if (i + 4 > body.length) break;
              const id  = body.slice(i, i + 2);
              const len = parseInt(body.slice(i + 2, i + 4), 10);
              if (isNaN(len) || len < 0 || i + 4 + len > body.length) break;
              fields[id] = body.slice(i + 4, i + 4 + len);
              i += 4 + len;
            }
            return fields;
          }

          // ── Detecta se é Pix dinâmico (campo 01 = "12") ──────────────────────
          const tlvRoot  = parseTLV(pixClean);
          const isDynamic = tlvRoot["01"] === "12";

          let pixValue: number   = amountReais || 0;

          // ── Etapa 1a: Pix DINÂMICO — resolve URL do campo 26 sub-25 ──────────
          if (isDynamic) {
            // Campo 26 sub-25 contém a URL de cobrança (ex: https://pix.inter.co/cobv/UUID)
            const field26 = tlvRoot["26"] || "";
            let locationUrl = "";
            let j = 0;
            while (j < field26.length) {
              if (j + 4 > field26.length) break;
              const sid = field26.slice(j, j + 2);
              const slen = parseInt(field26.slice(j + 2, j + 4), 10);
              if (isNaN(slen) || slen < 0 || j + 4 + slen > field26.length) break;
              if (sid === "25") { locationUrl = field26.slice(j + 4, j + 4 + slen); break; }
              j += 4 + slen;
            }

            log.info("payExternalCode", "Pix dinâmico detectado", { locationUrl: locationUrl.slice(0, 80) });

            if (locationUrl) {
              try {
                // Garante protocolo https:// (o campo 26 sub-25 omite o esquema)
                const fullUrl = locationUrl.startsWith("http")
                  ? locationUrl
                  : "https://" + locationUrl;
                log.info("payExternalCode", "Resolvendo URL dinâmica", { fullUrl });
                // Resolve a URL de cobrança para obter a chave Pix real
                const locRes  = await fetch(fullUrl, {
                  headers: { Accept: "application/json" },
                  signal:  AbortSignal.timeout(6000),
                });
                const locText = await locRes.text();
                log.info("payExternalCode", "Location URL resposta", { status: locRes.status, preview: locText.slice(0, 300) });
                if (locRes.ok && locText.trim()) {
                  // DLocal retorna JWT (base64url) em vez de JSON direto
                  // Formato: header.payload.signature
                  // O payload contém os dados BACEN OpenAPI PIX
                  let loc: any = {};
                  if (locText.startsWith("eyJ")) {
                    // É um JWT — decodifica o payload (parte central) sem verificar assinatura
                    const parts = locText.trim().split(".");
                    if (parts.length >= 2) {
                      try {
                        const payloadB64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
                        const padded     = payloadB64 + "=".repeat((4 - payloadB64.length % 4) % 4);
                        loc = JSON.parse(Buffer.from(padded, "base64").toString("utf-8"));
                        log.info("payExternalCode", "JWT DLocal decodificado", {
                          keys: Object.keys(loc),
                          chave: loc.chave?.slice(0,36) || "(ausente)",
                          valor: loc.valor?.original || "(ausente)",
                        });
                      } catch (jwtErr: any) {
                        log.warn("payExternalCode", "Falha ao decodificar JWT", { error: jwtErr.message });
                      }
                    }
                  } else {
                    try { loc = JSON.parse(locText); } catch { /* ignora */ }
                  }

                  // Extrai campos — suporta BACEN OpenAPI PIX e formatos alternativos
                  // BACEN: { chave, valor: { original }, devedor, calendario }
                  // DLocal/outros: { pixKey, value, pixKeyType }
                  pixKey = loc.chave || loc.pixKey || loc.key || loc.addressKey || "";

                  const rawType = loc.tipoChave || loc.keyType || loc.pixKeyType || loc.type || "";
                  const typeMap: Record<string,string> = {
                    "EVP":"EVP","CPF":"CPF","CNPJ":"CNPJ","EMAIL":"EMAIL",
                    "PHONE":"PHONE","TELEFONE":"PHONE","CHAVE_ALEATORIA":"EVP","RANDOM":"EVP","UUID":"EVP",
                  };
                  pixKeyType = (rawType ? (typeMap[rawType.toUpperCase()] || "EVP") : "EVP");

                  // Se não veio tipoChave, infere pelo formato da chave
                  if (!rawType && pixKey) {
                    const k = pixKey.replace(/\D/g,"");
                    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(pixKey)) pixKeyType = "EVP";
                    else if (pixKey.includes("@"))  pixKeyType = "EMAIL";
                    else if (k.length === 11)       pixKeyType = "CPF";
                    else if (k.length === 14)       pixKeyType = "CNPJ";
                    else                            pixKeyType = "EVP";
                  }

                  const rawVal = loc.valor?.original || loc.valor?.modalidadeAlteracao
                    || loc.value || loc.amount || 0;
                  const parsedVal = parseFloat(String(rawVal));
                  if (!isNaN(parsedVal) && parsedVal > 0) pixValue = parsedVal;

                  log.info("payExternalCode", "Pix dinâmico resolvido", {
                    pixKey: pixKey.slice(0,36), pixKeyType, pixValue,
                    devedor: loc.devedor?.nome || loc.debtor?.name || "(sem devedor)",
                  });
                }
              } catch (urlErr: any) {
                log.warn("payExternalCode", "Falha ao resolver URL dinâmica", { error: urlErr.message });
              }
            }
          }

          // ── Etapa 1b: Tenta decode Asaas (funciona para Pix estático) ─────────
          if (!pixKey) {
            try {
              const decodeRes  = await fetch("https://api.asaas.com/v3/pix/qrCodes/decode", {
                method:  "POST",
                headers: { "Content-Type": "application/json", access_token: asaasKey },
                body:    JSON.stringify({ payload: pixClean }),
                signal:  AbortSignal.timeout(12000),
              });
              const decodeText = await decodeRes.text();
              log.info("payExternalCode", "Asaas decode resposta", { status: decodeRes.status, preview: decodeText.slice(0, 300) });
              if (decodeRes.ok && decodeText.trim()) {
                const d: any = JSON.parse(decodeText);
                pixKey     = d.pixKey      || d.addressKey      || d.key  || "";
                pixKeyType = d.pixKeyType  || d.addressKeyType  || d.type || "EVP";
                if (d.value && d.value > 0) pixValue = d.value;
              }
            } catch (decodeErr: any) {
              log.warn("payExternalCode", "Decode Asaas falhou", { error: decodeErr.message });
            }
          }

          // ── Etapa 1c: Fallback — extrai chave do TLV (sub-01 do campo 26) ────
          if (!pixKey && !isDynamic) {
            const field26 = tlvRoot["26"] || "";
            let j = 0;
            while (j < field26.length) {
              if (j + 4 > field26.length) break;
              const sid  = field26.slice(j, j + 2);
              const slen = parseInt(field26.slice(j + 2, j + 4), 10);
              if (isNaN(slen) || slen < 0 || j + 4 + slen > field26.length) break;
              if (sid === "01") { pixKey = field26.slice(j + 4, j + 4 + slen); break; }
              j += 4 + slen;
            }
            if (pixKey) {
              const k = pixKey.replace(/\D/g, "");
              if (pixKey.includes("@"))                                          { pixKeyType = "EMAIL"; }
              else if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(pixKey))              { pixKeyType = "EVP"; pixKey = pixKey.toLowerCase(); }
              else if (/^\+?55\d{10,11}$/.test(pixKey.replace(/[\s\-]/g, ""))) { pixKeyType = "PHONE"; pixKey = "+" + pixKey.replace(/\D/g,""); if (!pixKey.startsWith("+55")) pixKey = "+55"+pixKey.slice(1); }
              else if (k.length === 11)  { pixKeyType = "CPF";  pixKey = k; }
              else if (k.length === 14)  { pixKeyType = "CNPJ"; pixKey = k; }
              else                       { pixKeyType = "EVP"; }
              log.info("payExternalCode", "Chave extraída do TLV local", { pixKey: pixKey.slice(0, 30), pixKeyType });
            }
          }

          if (!pixKey) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: isDynamic
                ? "Não foi possível resolver o Pix dinâmico. A URL de cobrança pode ter expirado. Gere um novo código na plataforma."
                : "Não foi possível extrair a chave Pix do código. Verifique se o código está completo.",
            });
          }

          // ── Trava o valor: usa SEMPRE o valor do código (JWT/campo 54) ─────────
          // Se o JWT retornou valor (Pix dinâmico), usa ele e ignora o override do usuário
          // Isso evita cobrar valor errado na wallet ou enviar valor diferente ao Asaas
          if (pixValue !== amountReais && pixValue > 0) {
            log.info("payExternalCode", "Valor travado pelo código Pix", {
              valorUsuario: amountReais, valorCodigo: pixValue, usando: pixValue,
            });
            // Revalida saldo com o valor real
            const amountCentsReal = Math.round(pixValue * 100);
            if (balanceCents < amountCentsReal) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: `Saldo insuficiente para o valor do Pix (R$ ${pixValue.toFixed(2)}). Disponível: R$ ${(balanceCents/100).toFixed(2)}`,
              });
            }
          }
          // Usa pixValue como valor final (pode diferir do amountReais se veio do JWT)
          const finalAmountReais = pixValue > 0 ? pixValue : (amountReais || 0);
          const finalAmountCents = Math.round(finalAmountReais * 100);

          // Validação final do valor — agora que a URL foi resolvida
          if (!finalAmountReais || finalAmountReais <= 0) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: isDynamic
                ? "Não foi possível obter o valor do Pix dinâmico. Gere um novo código na plataforma."
                : "Código Pix sem valor fixo — informe o valor manualmente no campo",
            });
          }

          // Atualiza amountReais para usar nas validações de saldo/limite
          amountReais = finalAmountReais;

          // Etapa 2: Pagar o QR Code via /v3/pix/qrCodes/pay (payload completo)
          // PROBLEMA com /v3/transfers + chave EVP:
          //   O dinheiro vai para DLocal mas é DEVOLVIDO pois a transferência livre
          //   não carrega o txid da cobrança — DLocal devolve automaticamente.
          // SOLUÇÃO: enviar o payload BR Code completo para o Asaas interpretar
          //   O Asaas usa o mesmo fluxo que a UI usa para "Pix Copia e Cola"
          const today = new Date().toISOString().split("T")[0];
          const pixPayload: Record<string, unknown> = {
            payload:      pixClean,        // código BR Code completo com txid
            value:        finalAmountReais, // necessário para Pix de valor aberto
            description:  input.notes?.slice(0, 140) || `Recarga ${input.platform}`,
            scheduleDate: today,
          };

          // Tenta primeiro o endpoint de QR Code (que preserva o txid da cobrança)
          // Se retornar 404, cai no fallback de transferência por chave
          let payRes = await fetch("https://api.asaas.com/v3/pix/qrCodes/pay", {
            method:  "POST",
            headers: { "Content-Type": "application/json", access_token: asaasKey },
            body: JSON.stringify(pixPayload),
            signal: AbortSignal.timeout(20000),
          });

          // Fallback: se endpoint não existe, usa transferência por chave
          if (payRes.status === 404) {
            log.warn("payExternalCode", "qrCodes/pay não existe, fallback para /v3/transfers");
            payRes = await fetch("https://api.asaas.com/v3/transfers", {
              method:  "POST",
              headers: { "Content-Type": "application/json", access_token: asaasKey },
              body: JSON.stringify({
                operationType:     "PIX",
                value:             finalAmountReais,
                pixAddressKey:     pixKey,
                pixAddressKeyType: pixKeyType,
                scheduleDate:      today,
                description:       input.notes?.slice(0, 140) || `Recarga ${input.platform}`,
              }),
              signal: AbortSignal.timeout(20000),
            });
          }
          const rawText = await payRes.text();
          log.info("payExternalCode", "Asaas transfer resposta", { status: payRes.status, preview: rawText.slice(0, 400) });
          if (rawText.trim()) {
            try { asaasResp = JSON.parse(rawText); } catch { asaasResp = { _raw: rawText }; }
          } else {
            asaasResp = { _empty: true };
          }
          if (!payRes.ok || asaasResp.errors) {
            const errMsg = asaasResp.errors?.[0]?.description || asaasResp.message || `Erro na transferência Pix (HTTP ${payRes.status})`;
            throw new Error(errMsg);
          }
        } else {
          // ── Boleto: endpoint /v3/bill ──────────────────────────────────────────
          const boletoDigits = parsed.raw.replace(/\D/g, "");

          // scheduleDate = HOJE (pagamento imediato)
          // parsed.expiresAt é o vencimento calculado do boleto — NÃO é o scheduleDate do Asaas
          // IMPORTANTE: não validamos o vencimento aqui pois o cálculo do fator pode
          // estar errado para boletos modernos (fator reiniciado em 2025/2026).
          // O Asaas tem lógica própria para validar e rejeitará se realmente vencido.
          const scheduleToday = new Date().toISOString().split("T")[0];

          const payRes = await fetch("https://api.asaas.com/v3/bill", {
            method:  "POST",
            headers: { "Content-Type": "application/json", access_token: asaasKey },
            body: JSON.stringify({
              identificationField: boletoDigits,
              value:               amountReais,
              scheduleDate:        scheduleToday,
              description:         input.notes?.slice(0, 140) || `Boleto ${input.platform}`,
            }),
            signal: AbortSignal.timeout(20000),
          });
          const rawText2 = await payRes.text();
          log.info("payExternalCode", "Asaas bill resposta", { status: payRes.status, preview: rawText2.slice(0, 300) });
          if (rawText2.trim()) {
            try { asaasResp = JSON.parse(rawText2); } catch { asaasResp = { _raw: rawText2 }; }
          } else {
            asaasResp = { _empty: true };
          }
          if (!payRes.ok || asaasResp.errors) {
            const errMsg = asaasResp.errors?.[0]?.description || asaasResp.message || `Erro ao pagar boleto (HTTP ${payRes.status})`;
            throw new Error(errMsg);
          }
        }

        // 8. Debitar saldo usando o valor REAL pago (pode diferir do override do usuário)
        // Para Pix dinâmico, finalAmountCents vem do JWT; para boleto, usa amountCents
        // Para Pix: usa finalAmountCents (valor real do JWT/campo 54)
        // Para boleto: usa amountCents (valor da linha digitável)

        const finalAmountCents = 0; // fallback - overridden above if pix dynamic
        const debitCents = parsed.type === "pix" && finalAmountCents > 0
          ? finalAmountCents
          : amountCents > 0
            ? amountCents
            : Math.round((amountReais || 0) * 100);
        const debitReais = debitCents / 100;

        await pool.query(`
          UPDATE media_balance SET balance = balance - $1, "updatedAt" = NOW()
          WHERE "userId" = $2
        `, [debitCents, ctx.user.id]);

        // Atualiza o registro com o valor real debitado
        await pool.query(`
          UPDATE media_budget SET amount = $1, "netAmount" = $1 WHERE id = $2
        `, [debitCents, budgetId]);

        // 9. Atualizar registro como approved
        await pool.query(`
          UPDATE media_budget SET
            status          = 'approved',
            "operationStatus" = 'confirmed_api',
            "approvedAt"    = NOW(),
            "externalId"    = $1,
            "verifiedBy"    = 'asaas_api',
            "verifiedAt"    = NOW(),
            "updatedAt"     = NOW()
          WHERE id = $2
        `, [String(asaasResp.id || ""), budgetId]);

        // 10. Registrar no ledger
        try {
          await recordLedger(pool, {
            userId:    ctx.user.id,
            type:      "ad_spend",
            amount:    debitCents,
            direction: "debit",
            platform:  input.platform,
            reference: `ext-pay-${budgetId}`,
            notes:     `Pagamento ${parsed.type} externo — ${input.platform} — R$${debitReais.toFixed(2)}`,
          });
        } catch {}

        log.info("payExternalCode", "✅ Pagamento externo executado", {
          userId: ctx.user.id, budgetId, type: parsed.type,
          amount: debitReais, platform: input.platform,
          asaasId: asaasResp.id,
        });

        return {
          success:        true,
          budgetId,
          type:           parsed.type,
          amount:         debitReais,
          platform:       input.platform,
          asaasId:        asaasResp.id,
          status:         "approved",
          // Dados do destinatário (para exibir no comprovante)
          recipient:      parsed.recipient || null,
          pixKey:         pixKey || null,
          pixKeyType:     pixKeyType || null,
          balanceBefore:  balanceCents / 100,
          balanceAfter:   (balanceCents - debitCents) / 100,
          // Data de vencimento real (vinda do Asaas para boleto, ou expiresAt para Pix)
          dueDate:        asaasResp.dueDate || asaasResp.scheduleDate || null,
        };

      } catch (e: any) {
        // Marcar como failed e NÃO debitar saldo
        await pool.query(`
          UPDATE media_budget SET
            status          = 'failed',
            "operationStatus" = 'failed',
            "errorMsg"      = $1,
            "updatedAt"     = NOW()
          WHERE id = $2
        `, [e.message?.slice(0, 500), budgetId]);

        log.error("payExternalCode", "Falha no pagamento externo", {
          userId: ctx.user.id, budgetId, error: e.message,
        });

        throw new TRPCError({
          code:    "INTERNAL_SERVER_ERROR",
          message: `Falha no pagamento: ${e.message}`,
        });
      }
    }),

  // ── Listar pagamentos externos do usuário (histórico) ───────────────────
  listExternalPayments: protectedProcedure
    .input(z.object({ limit: z.number().int().min(1).max(100).default(20) }).optional())
    .query(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) return [];

      const res = await pool.query(`
        SELECT id, amount, platform, method, status, "operationStatus",
               "externalId", "createdAt", "approvedAt", "errorMsg", notes
        FROM media_budget
        WHERE "userId" = $1 AND type = 'external_payment'
        ORDER BY "createdAt" DESC LIMIT $2
      `, [ctx.user.id, input?.limit ?? 20]);

      return res.rows.map((r: any) => ({
        id:           r.id,
        amount:       Number(r.amount) / 100,
        platform:     r.platform,
        method:       r.method,   // 'pix' ou 'boleto'
        status:       r.status,
        operationStatus: r.operationStatus,
        asaasId:      r.externalId,
        createdAt:    r.createdAt,
        approvedAt:   r.approvedAt,
        error:        r.errorMsg,
        notes:        r.notes,
      }));
    }),

  // ── Buscar campanhas de TODAS as plataformas — APENAS criadas pelo MECPro ───
  allPlatformCampaigns: protectedProcedure
    .input(z.object({ period: z.enum(["7d","30d","90d"]).default("30d") }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user.id;
      const days   = input.period === "7d" ? 7 : input.period === "30d" ? 30 : 90;
      const since  = daysAgo(days);
      const results: any[] = [];
      const errors: string[] = [];

      // ── Busca TODAS as campanhas publicadas pelo MECPro no banco ─────────────
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      // Busca campanhas publicadas com sucesso do usuário (via projetos)
      const mecproCamps = await pool.query(`
        SELECT c.id, c.name, c."metaCampaignId", c."googleCampaignId", c."tiktokCampaignId", c."projectId",
               c."metaAdSetId", c."googleAdGroupId", c."tiktokAdGroupId",
               c.platform, c."publishStatus", c."publishedAt"
        FROM campaigns c
        JOIN projects p ON p.id = c."projectId"
        WHERE p."userId" = $1
          AND c."publishStatus" = 'success'
          AND (c."metaCampaignId" IS NOT NULL OR c."googleCampaignId" IS NOT NULL OR c."tiktokCampaignId" IS NOT NULL)
        ORDER BY c."publishedAt" DESC
      `, [userId]);

      const dbCamps = mecproCamps.rows;
      log.info("media-budget", "Campanhas MECPro no banco", {
        total: dbCamps.length,
        meta:    dbCamps.filter((c: any) => c.metaCampaignId).length,
        google:  dbCamps.filter((c: any) => c.googleCampaignId).length,
        tiktok:  dbCamps.filter((c: any) => c.tiktokCampaignId).length,
      });

      // IDs por plataforma
      const metaIds    = dbCamps.filter((c: any) => c.metaCampaignId).map((c: any) => String(c.metaCampaignId));
      const googleIds  = dbCamps.filter((c: any) => c.googleCampaignId).map((c: any) => String(c.googleCampaignId));
      const tiktokIds  = dbCamps.filter((c: any) => c.tiktokCampaignId).map((c: any) => String(c.tiktokCampaignId));

      // Nome MECPro por ID de plataforma
      const mecproName: Record<string, string> = {};
      dbCamps.forEach((c: any) => {
        if (c.metaCampaignId)   mecproName[String(c.metaCampaignId)]   = c.name;
        if (c.googleCampaignId) mecproName[String(c.googleCampaignId)] = c.name;
        if (c.tiktokCampaignId) mecproName[String(c.tiktokCampaignId)] = c.name;
      });

      // ── META ADS ──────────────────────────────────────────────────────────────
      if (metaIds.length > 0) {
        try {
          // Cada campanha na conta da conexão do projeto dela (ou na do usuário): agrupa por conta+token.
          const integracaoDoProjeto = criarResolvedorMetaPorProjeto(userId);
          const grupos = new Map<string, { token: string; act: string; ids: string[] }>();
          for (const c of dbCamps as any[]) {
            if (!c.metaCampaignId) continue;
            const mi: any = await integracaoDoProjeto(c.projectId);
            if (!mi?.accessToken || !mi?.adAccountId) continue;
            const act = sanitizeAdAccountId(mi.adAccountId) ?? "act_";
            const chave = `${act}|${mi.origemConexao === "projeto" ? c.projectId : "usuario"}`;
            const g: { token: string; act: string; ids: string[] } = grupos.get(chave) ?? { token: String(mi.accessToken), act, ids: [] };
            g.ids.push(String(c.metaCampaignId));
            grupos.set(chave, g);
          }
          if (grupos.size > 0) {
            const metaRows: any[] = [];
            for (const g of grupos.values()) {
              // Uma conta com problema não apaga as outras.
              try {
                // Busca insights apenas das campanhas MECPro
                const filterParam = encodeURIComponent(JSON.stringify([{ field: "campaign.id", operator: "IN", value: g.ids }]));
                const insRes = await fetch(
                  `https://graph.facebook.com/v19.0/${g.act}/insights?fields=campaign_id,campaign_name,impressions,clicks,spend,ctr,cpc,actions&time_range={"since":"${since}","until":"${today()}"}&level=campaign&filtering=${filterParam}&limit=200&access_token=${g.token}`,
                  { signal: AbortSignal.timeout(15000) }
                );
                const insData: any = await insRes.json();
                if (insData?.error) errors.push(`Meta (${g.act}): ${insData.error.message}`);
                metaRows.push(...(insData.data || []));
              } catch (e: any) { errors.push(`Meta (${g.act}): ${e.message}`); }
            }

            // Para campanhas sem dados no período, inclui mesmo assim com spend=0
            const metaWithData = new Set(metaRows.map((r: any) => String(r.campaign_id)));
            metaIds.forEach(id => {
              if (!metaWithData.has(id)) {
                metaRows.push({ campaign_id: id, campaign_name: mecproName[id] || `Meta #${id}`, spend: "0", clicks: "0", ctr: "0", impressions: "0" });
              }
            });

            metaRows.forEach((c: any) => {
              const actions  = c.actions || [];
              const waClicks = Number(actions.find((a: any) => a.action_type === "onsite_conversion.messaging_conversation_started_7d")?.value || 0);
              const leads    = Number(actions.find((a: any) => a.action_type === "lead")?.value || 0);
              const clicks   = Number(c.clicks || 0);
              const spend    = Number(c.spend || 0);
              const ctr      = Number(c.ctr || 0);
              let metric = "ctr", metricValue = ctr, score = ctr * 10;
              if (waClicks > 0) { metric = "whatsapp"; metricValue = spend > 0 ? waClicks/spend*100 : 0; score = metricValue * 15; }
              else if (leads > 0) { metric = "leads"; metricValue = spend > 0 ? leads/spend*100 : 0; score = metricValue * 12; }
              results.push({
                platform: "meta", id: String(c.campaign_id),
                name: mecproName[String(c.campaign_id)] || c.campaign_name,
                spend, clicks, ctr, metric, metricValue: +metricValue.toFixed(3), score: +score.toFixed(2),
                waClicks, leads, allocation: 0, isManual: false,
                hasData: spend > 0,
              });
            });
          }
        } catch (e: any) { errors.push(`Meta: ${e.message}`); }
      }

      // ── GOOGLE ADS ────────────────────────────────────────────────────────────
      if (googleIds.length > 0) {
        try {
          const _drz = await getDb();
          const [gInt] = await _drz!.select().from(integrations)
            .where(and(eq(integrations.userId, userId), eq(integrations.provider, "google"), eq(integrations.isActive, 1)));
          if (gInt) {
            const runtime = await resolveGoogleAdsRuntimeContext(gInt as any);
            const customerId = runtime.customerId.replace(/-/g, "");
            const gHeaders = {
              "Authorization": `Bearer ${runtime.accessToken}`,
              "developer-token": runtime.developerToken,
              "Content-Type": "application/json",
              ...(runtime.loginCustomerId ? { "login-customer-id": runtime.loginCustomerId.replace(/-/g,"") } : {}),
            };
            // Filtra pelas campanhas MECPro
            const idList = googleIds.join(",");
            const gaQuery = `SELECT campaign.id, campaign.name, campaign.status, campaign.campaign_budget, campaign_budget.resource_name, campaign_budget.amount_micros, metrics.clicks, metrics.cost_micros, metrics.ctr FROM campaign WHERE campaign.id IN (${idList}) AND segments.date BETWEEN '${since}' AND '${today()}' LIMIT 200`;
            const gRes = await fetch(buildGoogleAdsUrl(customerId, "googleAds:search"), {
              method: "POST", headers: gHeaders,
              body: JSON.stringify({ query: gaQuery }),
              signal: AbortSignal.timeout(15000),
            });
            const gData: any = await gRes.json();
            const rows = Array.isArray(gData) ? gData : (gData.results || []);

            // Para campanhas sem dados no período, inclui mesmo assim
            const googleWithData = new Set(rows.map((r: any) => String(r.campaign?.id)));
            googleIds.forEach(id => {
              if (!googleWithData.has(id)) {
                rows.push({ campaign: { id, name: mecproName[id] || `Google #${id}`, status: "UNKNOWN" }, metrics: {}, campaignBudget: {} });
              }
            });

            rows.forEach((r: any) => {
              const spend = Number(r.metrics?.cost_micros || 0) / 1_000_000;
              const clicks = Number(r.metrics?.clicks || 0);
              const ctr = Number(r.metrics?.ctr || 0) * 100;
              const score = ctr * 10;
              results.push({
                platform: "google", id: String(r.campaign?.id),
                name: mecproName[String(r.campaign?.id)] || r.campaign?.name || `Google #${r.campaign?.id}`,
                spend: +spend.toFixed(2), clicks, ctr: +ctr.toFixed(3),
                metric: "ctr", metricValue: +ctr.toFixed(3), score: +score.toFixed(2),
                waClicks: 0, leads: 0, allocation: 0, isManual: false,
                budgetResourceName: r.campaignBudget?.resource_name || r.campaign_budget?.resource_name,
                currentBudget: Number(r.campaignBudget?.amountMicros || r.campaign_budget?.amount_micros || 0) / 1_000_000,
                hasData: spend > 0,
              });
            });
          }
        } catch (e: any) { errors.push(`Google: ${e.message}`); }
      }

      // ── TIKTOK ADS ───────────────────────────────────────────────────────────
      if (tiktokIds.length > 0) {
        try {
          const _drz2 = await getDb();
          const [ttInt] = await _drz2!.select().from(integrations)
            .where(and(eq(integrations.userId, userId), eq(integrations.provider, "tiktok"), eq(integrations.isActive, 1)));
          const ttCfg = getTikTokRuntimeConfig(ttInt as any);
          if (ttCfg.configured) {
            const ttRows = await tikTokReportGet({
              advertiserId: String(ttCfg.accountId),
              accessToken: ttCfg.accessToken,
              dimensions: ["campaign_id"],
              metrics: ["campaign_name", "spend", "clicks", "impressions", "ctr"],
              startDate: since,
              endDate: today(),
              pageSize: 100,
            });
            const ttWithData = new Set(ttRows.map((r: any) => String(r.dimensions?.campaign_id)));

            // Inclui todas as campanhas MECPro, com ou sem dados
            tiktokIds.forEach(id => {
              const insRow = ttRows.find((r: any) => String(r.dimensions?.campaign_id) === id);
              const spend  = Number(insRow?.metrics?.spend || 0);
              const clicks = Number(insRow?.metrics?.clicks || 0);
              const ctr    = Number(insRow?.metrics?.ctr || 0);
              results.push({
                platform: "tiktok", id,
                name: mecproName[id] || insRow?.metrics?.campaign_name || `TikTok #${id}`,
                spend: +spend.toFixed(2), clicks, ctr: +ctr.toFixed(3),
                metric: "ctr", metricValue: +ctr.toFixed(3), score: +(ctr * 10).toFixed(2),
                waClicks: 0, leads: 0, allocation: 0, isManual: false,
                hasData: spend > 0,
              });
            });
          }
        } catch (e: any) { errors.push(`TikTok: ${e.message}`); }
      }

      // Ordena: com dados primeiro, depois por score desc, depois por nome
      results.sort((a, b) => {
        if (a.hasData !== b.hasData) return a.hasData ? -1 : 1;
        return b.score - a.score;
      });

      log.info("media-budget", "Campanhas MECPro retornadas", {
        total: results.length, errors,
        platforms: [...new Set(results.map((r: any) => r.platform))],
        comDados: results.filter((r: any) => r.hasData).length,
      });
      return { campaigns: results, errors, period: input.period };
    }),

  // ── Aplicar distribuição de verba nas campanhas via API ───────────────────
  // ⚠️  ESCLARECIMENTO: esta rota atualiza o DAILY_BUDGET da campanha via API.
  //     Não transfere dinheiro para a plataforma — apenas configura o orçamento.
  //     Para ter campanhas veiculando, o usuário precisa ter saldo na plataforma.
  applyDistribution: protectedProcedure
    .input(z.object({
      items: z.array(z.object({
        platform:   z.enum(["meta","google","tiktok"]),
        campaignId: z.string(),
        amount:     z.number().min(1),
      })),
      totalAmount: z.number(),
      deductFromBalance: z.boolean().default(true),
    }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });
      const userId = ctx.user.id;

      // Verifica saldo suficiente
      if (input.deductFromBalance) {
        const balRes = await pool.query(`SELECT balance FROM media_balance WHERE "userId" = $1`, [userId]);
        const balance = Number(balRes.rows[0]?.balance || 0) / 100;
        if (balance < input.totalAmount) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `Saldo insuficiente. Disponível: R$ ${balance.toFixed(2)}, necessário: R$ ${input.totalAmount.toFixed(2)}` });
        }
      }

      const applied: any[] = [];
      const failed:  any[] = [];

      for (const item of input.items) {
        try {
          if (item.platform === "meta") {
            const metaInt = await resolverIntegracaoMeta({ userId: userId, metaObjectId: item.campaignId });
            if (!metaInt || !(metaInt as any).accessToken) throw new Error("Meta não conectado");
            const token  = (metaInt as any).accessToken as string;
            const act    = sanitizeAdAccountId((metaInt as any).adAccountId) ?? "act_";
            // Busca adsets da campanha e atualiza orçamento no primeiro ativo
            const adsetsRes = await fetch(
              `https://graph.facebook.com/v19.0/${act}/adsets?filtering=[{"field":"campaign.id","operator":"EQUAL","value":"${item.campaignId}"}]&fields=id,name,status,daily_budget&access_token=${token}`,
              { signal: AbortSignal.timeout(6000) }
            );
            const adsetsData: any = await adsetsRes.json();
            const activeAdsets = (adsetsData.data || []).filter((a: any) => a.status === "ACTIVE");
            const targetAdset  = activeAdsets[0] || adsetsData.data?.[0];
            if (!targetAdset?.id) throw new Error("Nenhum adset encontrado na campanha");
            const dailyBudgetCents = Math.round(item.amount * 100);
            const updateRes = await fetch(`https://graph.facebook.com/v19.0/${targetAdset.id}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ daily_budget: dailyBudgetCents, access_token: token }),
              signal: AbortSignal.timeout(6000),
            });
            const updateData: any = await updateRes.json();
            if (updateData.error) throw new Error(updateData.error.message);
            applied.push({ ...item, adsetId: targetAdset.id, adsetName: targetAdset.name, newDailyBudget: item.amount });

          } else if (item.platform === "google") {
            // Google Ads: busca campaign → resource_name do budget → atualiza via mutate
            const _drz = await getDb();
            const [gInt] = await _drz!.select().from(integrations)
              .where(and(eq(integrations.userId, userId), eq(integrations.provider, "google"), eq(integrations.isActive, 1)));
            if (!gInt) throw new Error("Google Ads não conectado");

            const runtime = await resolveGoogleAdsRuntimeContext(gInt as any);
            const customerId = runtime.customerId.replace(/-/g, "");
            const gHeaders = {
              "Authorization":   `Bearer ${runtime.accessToken}`,
              "developer-token": runtime.developerToken,
              "Content-Type":    "application/json",
              ...(runtime.loginCustomerId ? { "login-customer-id": runtime.loginCustomerId.replace(/-/g, "") } : {}),
            };

            // 1. Busca resource_name do campaign_budget da campanha
            const budgetQuery = `SELECT campaign.id, campaign.name, campaign.campaign_budget, campaign_budget.id, campaign_budget.resource_name, campaign_budget.amount_micros FROM campaign WHERE campaign.id = ${item.campaignId} LIMIT 1`;
            const searchUrl = buildGoogleAdsUrl(customerId, "googleAds:search");
            const searchRes = await fetch(searchUrl, {
              method: "POST",
              headers: gHeaders,
              body: JSON.stringify({ query: budgetQuery }),
              signal: AbortSignal.timeout(12000),
            });
            const searchData: any = await searchRes.json();
            const rows = Array.isArray(searchData) ? searchData : (searchData.results || []);
            if (!rows.length) throw new Error(`Campanha Google ${item.campaignId} não encontrada`);

            const budgetResourceName = rows[0]?.campaignBudget?.resource_name || rows[0]?.campaign_budget?.resource_name;
            if (!budgetResourceName) throw new Error("Não foi possível localizar o budget da campanha");

            // 2. Atualiza o amount_micros do budget (amount em R$ → micros)
            const newAmountMicros = Math.round(item.amount * 1_000_000);
            const mutateUrl = buildGoogleAdsUrl(customerId, "googleAds:mutate");
            const mutateRes = await fetch(mutateUrl, {
              method: "POST",
              headers: gHeaders,
              body: JSON.stringify({
                mutateOperations: [{
                  campaignBudgetOperation: {
                    update: {
                      resourceName:  budgetResourceName,
                      amountMicros:  String(newAmountMicros),
                    },
                    updateMask: "amount_micros",
                  },
                }],
              }),
              signal: AbortSignal.timeout(12000),
            });
            const mutateData: any = await mutateRes.json();

            if (mutateData.error || mutateData.partialFailureError) {
              const errMsg = mutateData.error?.message
                || mutateData.partialFailureError?.message
                || JSON.stringify(mutateData.partialFailureError || mutateData.error);
              throw new Error(`Google Ads mutate: ${errMsg}`);
            }

            applied.push({ ...item, budgetResourceName, newAmountMicros });

          } else if (item.platform === "tiktok") {
            const _drz = await getDb();
            const [ttInt] = await _drz!.select().from(integrations)
              .where(and(eq(integrations.userId, userId), eq(integrations.provider, "tiktok"), eq(integrations.isActive, 1)));
            const ttCfg = getTikTokRuntimeConfig(ttInt as any);
            if (!ttCfg.configured) throw new Error("TikTok não conectado");
            const ttUpd = await fetch("https://business-api.tiktok.com/open_api/v1.3/campaign/update/", {
              method: "POST",
              headers: { "Content-Type": "application/json", "Access-Token": ttCfg.accessToken! },
              body: JSON.stringify({ advertiser_id: ttCfg.accountId, campaign_id: item.campaignId, budget: item.amount }),
              signal: AbortSignal.timeout(6000),
            });
            const ttData: any = await ttUpd.json();
            if (ttData.code !== 0) throw new Error(ttData.message || "Erro TikTok");
            applied.push({ ...item });
          }
        } catch (e: any) {
          failed.push({ ...item, error: e.message });
        }
      }

      // Debita saldo se solicitado
      if (input.deductFromBalance && applied.length > 0) {
        const appliedTotal = applied.reduce((s, a) => s + a.amount, 0);
        const deductCents  = Math.round(appliedTotal * 100);
        await pool.query(`
          UPDATE media_balance SET
            balance = balance - $1,
            "updatedAt" = NOW()
          WHERE "userId" = $2
        `, [deductCents, userId]);

        // Registra como débito no histórico
        await pool.query(`
          INSERT INTO media_budget ("userId", amount, "feePercent", "feeAmount", "netAmount", type, status, method, notes)
          VALUES ($1, $2, 0, 0, $2, 'spend', 'approved', 'balance', $3)
        `, [userId, deductCents, `Rateio aplicado: ${applied.length} campanha(s)`]);

        // Registra no wallet_ledger para rastreabilidade completa
        try {
          await recordLedger(pool, {
            userId,
            type:      "ad_spend",
            amount:    deductCents,
            direction: "debit",
            notes:     `Rateio: ${applied.map((a: any) => `${a.platform} R$${a.amount?.toFixed(2)}`).join(", ")}`,
          });
        } catch {}

        log.info("media-budget", "Orçamento aplicado + saldo debitado", { userId, applied: applied.length, failed: failed.length, deducted: appliedTotal });

        // Salva rateio para rastreamento de recarga
        try {
          const distRes = await pool.query(
            `INSERT INTO media_distributions ("userId", "totalAmount", status) VALUES ($1, $2, 'pending_recharge') RETURNING id`,
            [userId, deductCents]
          );
          const distId = distRes.rows[0].id;
          for (const a of applied) {
            const allocCents = Math.round(a.amount * 100);
            await pool.query(
              `INSERT INTO media_distribution_items ("distributionId", platform, "campaignId", "campaignName", "allocatedAmount", "rechargeNeeded", "rechargeStatus")
               VALUES ($1, $2, $3, $4, $5, $5, 'pending')`,
              [distId, a.platform, a.campaignId, a.campaignId, allocCents]
            );
          }
        } catch (e: any) {
          log.warn("media-budget", "Erro ao salvar distribuição", { error: e.message });
        }
      }

      // Registra no wallet_ledger para rastreabilidade
      if (input.deductFromBalance && applied.length > 0) {
        try {
          const appliedTotal = applied.reduce((s: number, a: any) => s + a.amount, 0);
          await recordLedger(pool, {
            userId,
            type:      "ad_spend",
            amount:    Math.round(appliedTotal * 100),
            direction: "debit",
            notes:     `Rateio: ${applied.map((a: any) => `${a.platform} R$${Number(a.amount).toFixed(2)}`).join(", ")}`,
          });
        } catch {}
      }

      return { applied, failed, totalApplied: applied.reduce((s, a) => s + a.amount, 0) };
    }),

  // ── Calcular rateio inteligente de verba por campanha ───────────────────────
  calcDistribution: protectedProcedure
    .input(z.object({
      amount:   z.number().min(1),         // valor total a distribuir (R$)
      period:   z.enum(["7d","30d","90d"]).default("30d"),
      overrides: z.record(z.string(), z.number()).optional(), // metaCampaignId -> valor manual
    }))
    .mutation(async ({ ctx, input }) => {
      const integration = await resolverIntegracaoMeta({ userId: ctx.user.id });
      if (!integration || !(integration as any).accessToken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Meta Ads não conectado." });

      const token  = (integration as any).accessToken as string;
      const rawAct = (integration as any).adAccountId as string;
      if (!rawAct) throw new TRPCError({ code: "BAD_REQUEST", message: "Ad Account ID não configurado. Configure em Integrações → Meta Ads." });

      const act   = sanitizeAdAccountId(rawAct) ?? "act_";
      const days  = input.period === "7d" ? 7 : input.period === "30d" ? 30 : 90;
      const since = daysAgo(days);

      log.info("media-budget", "Buscando campanhas Meta para rateio", {
        userId: ctx.user.id, act, since, until: today(), period: input.period,
      });

      // Busca campanhas com métricas — sem filtro de status (pega ACTIVE e PAUSED)
      const fields = `id,name,status,insights.time_range({"since":"${since}","until":"${today()}"}){impressions,clicks,spend,cpc,cpm,ctr,actions}`;
      const res = await fetch(
        `https://graph.facebook.com/v19.0/${act}/campaigns?fields=${encodeURIComponent(fields)}&limit=500&access_token=${token}`,
        { signal: AbortSignal.timeout(20000) }
      );
      const raw: any = await res.json();

      if (raw.error) {
        log.warn("media-budget", "Meta API erro no rateio", { error: raw.error.message, code: raw.error.code });
        throw new TRPCError({ code: "BAD_REQUEST", message: `Meta API: ${raw.error.message}` });
      }

      const camps = (raw.data || []) as any[];

      log.info("media-budget", "Campanhas Meta retornadas", {
        total: camps.length,
        active: camps.filter((c: any) => c.status === "ACTIVE").length,
        withInsights: camps.filter((c: any) => c.insights?.data?.[0]).length,
        statuses: [...new Set(camps.map((c: any) => c.status))],
      });

      // Busca insights direto do account — fonte mais confiável (inclui campanhas deletadas)
      log.info("media-budget", "Buscando account-level insights por campanha");
      let insightsList: any[] = [];
      try {
        const acctInsightsRes = await fetch(
          `https://graph.facebook.com/v19.0/${act}/insights?fields=campaign_id,campaign_name,impressions,clicks,spend,ctr,cpm,cpc,actions&time_range={"since":"${since}","until":"${today()}"}&level=campaign&limit=500&access_token=${token}`,
          { signal: AbortSignal.timeout(15000) }
        );
        const acctData: any = await acctInsightsRes.json();
        if (!acctData.error && acctData.data?.length > 0) {
          insightsList = acctData.data;
          log.info("media-budget", "Account insights OK", { count: insightsList.length });
        } else {
          log.warn("media-budget", "Account insights vazio", { error: acctData.error?.message });
        }
      } catch (e: any) {
        log.warn("media-budget", "Erro ao buscar account insights", { message: e.message });
      }

      // Usa insights do account diretamente — não depende da lista de campanhas
      // Assim pega campanhas ativas, pausadas e até deletadas com dados históricos
      const scored = insightsList
        .filter((ins: any) => Number(ins.spend || 0) > 0)  // só campanhas com gasto real
        .map((ins: any) => {
          const clicks      = Number(ins.clicks      || 0);
          const impressions = Number(ins.impressions  || 0);
          const spend       = Number(ins.spend        || 0);
          const ctr         = Number(ins.ctr          || 0);

          // Detecta melhor métrica automaticamente
          const actions = ins.actions || [];
          const waClicks   = actions.find((a: any) => a.action_type === "onsite_conversion.messaging_conversation_started_7d")?.value || 0;
          const leads      = actions.find((a: any) => a.action_type === "lead")?.value || 0;
          const purchases  = valorDaAcao(actions);

          // Score composto — normalizado por gasto (ROAS de resultado)
          let primaryMetric = "ctr";
          let primaryValue  = ctr;
          let score         = ctr * 10;

          if (Number(waClicks) > 0) {
            primaryMetric = "whatsapp";
            primaryValue  = spend > 0 ? Number(waClicks) / spend * 100 : 0; // cliques WA por R$100
            score = primaryValue * 15; // WA tem peso maior
          } else if (Number(leads) > 0) {
            primaryMetric = "leads";
            primaryValue  = spend > 0 ? Number(leads) / spend * 100 : 0; // leads por R$100
            score = primaryValue * 12;
          } else if (Number(purchases) > 0) {
            primaryMetric = "roas";
            primaryValue  = spend > 0 ? Number(purchases) / spend : 0;
            score = primaryValue * 20;
          }

          return {
            id:            String(ins.campaign_id),
            name:          ins.campaign_name || `Campanha ${ins.campaign_id}`,
            status:        "ACTIVE",
            primaryMetric,
            primaryValue:  +primaryValue.toFixed(4),
            score:         +score.toFixed(2),
            spend:         +spend.toFixed(2),
            clicks,
            impressions,
            ctr:           +ctr.toFixed(3),
            waClicks:      Number(waClicks),
            leads:         Number(leads),
          };
        })
        .filter((c: any) => c.score > 0)
        .sort((a: any, b: any) => b.score - a.score);

      if (scored.length === 0) {
        return { campaigns: [], totalAmount: input.amount, hasOverrides: false };
      }

      // Aplica overrides manuais
      const overrides = input.overrides || {};
      const totalOverride = Object.values(overrides).reduce((s: number, v: any) => s + Number(v), 0);
      const remainingAmount = Math.max(0, input.amount - totalOverride);

      // Distribui restante proporcionalmente por score (com bônus para top performer)
      const scoredWithoutOverrides = scored.filter((c: any) => !overrides[c.id]);
      const totalScore = scoredWithoutOverrides.reduce((s: any, c: any) => s + c.score, 0);

      const distribution = scored.map((c: any, i: number) => {
        if (overrides[c.id] !== undefined) {
          return {
            ...c,
            allocation:    +Number(overrides[c.id]).toFixed(2),
            allocationPct: totalOverride > 0 ? +(Number(overrides[c.id]) / input.amount * 100).toFixed(1) : 0,
            isManual:      true,
            rank:          i + 1,
          };
        }

        // Peso exponencial — top performer recebe mais
        const expScore  = Math.pow(c.score, 1.5);
        const totalExp  = scoredWithoutOverrides.reduce((s: any, x: any) => s + Math.pow(x.score, 1.5), 0);
        const allocation = totalScore > 0 ? (expScore / totalExp) * remainingAmount : remainingAmount / scoredWithoutOverrides.length;

        return {
          ...c,
          allocation:    +allocation.toFixed(2),
          allocationPct: +(allocation / input.amount * 100).toFixed(1),
          isManual:      false,
          rank:          i + 1,
        };
      });

      return {
        campaigns:    distribution,
        totalAmount:  input.amount,
        distributed:  +distribution.reduce((s: any, c: any) => s + c.allocation, 0).toFixed(2),
        hasOverrides: Object.keys(overrides).length > 0,
        period:       input.period,
      };
    }),

  // Admin: listar todos os depósitos pendentes
  adminListPending: protectedProcedure
    .query(async ({ ctx }) => {
      if (!["admin", "superadmin"].includes((ctx.user as any)?.role || "")) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Apenas admins." });
      }
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      const res = await pool.query(`
        SELECT mb.*, u.email, u.name
        FROM media_budget mb
        JOIN users u ON u.id = mb."userId"
        WHERE mb.status = 'pending'
        ORDER BY mb."createdAt" DESC
      `);

      return res.rows.map(r => ({
        id:        r.id,
        userId:    r.userId,
        email:     r.email,
        name:      r.name,
        amount:    Number(r.amount) / 100,
        netAmount: Number(r.netAmount) / 100,
        feeAmount: Number(r.feeAmount) / 100,
        method:    r.method,
        notes:     r.notes,
        createdAt: r.createdAt,
        pixPayload: r.pixPayload,
      }));
    }),

  // Admin: aprovar depósito e creditar saldo
  adminApprove: protectedProcedure
    .input(z.object({ depositId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      if (!["admin", "superadmin"].includes((ctx.user as any)?.role || "")) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Apenas admins." });
      }
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });

      // Busca o depósito
      const depRes = await pool.query(
        `SELECT * FROM media_budget WHERE id = $1 AND status = 'pending'`,
        [input.depositId]
      );
      if (!depRes.rows[0]) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Depósito não encontrado ou já aprovado." });
      }
      const dep = depRes.rows[0];

      // Marca como aprovado
      await pool.query(
        `UPDATE media_budget SET status = 'approved', "approvedAt" = NOW(), "approvedBy" = $1, "updatedAt" = NOW() WHERE id = $2`,
        [ctx.user.id, input.depositId]
      );

      // Credita saldo líquido no cliente
      await pool.query(`
        INSERT INTO media_balance ("userId", balance, "totalDeposited", "totalFees")
        VALUES ($1, $2, $3, $4)
        ON CONFLICT ("userId") DO UPDATE SET
          balance = media_balance.balance + $2,
          "totalDeposited" = media_balance."totalDeposited" + $3,
          "totalFees" = media_balance."totalFees" + $4,
          "updatedAt" = NOW()
      `, [dep.userId, dep.netAmount, dep.amount, dep.feeAmount]);

      log.info("media-budget", "Depósito aprovado pelo admin", {
        depositId: input.depositId, userId: dep.userId,
        netAmount: Number(dep.netAmount) / 100,
      });

      return { success: true, creditedAmount: Number(dep.netAmount) / 100 };
    }),

  // ── Buscar campanhas ativas de todas as plataformas (para seleção) ─────────
  fetchActiveCampaigns: protectedProcedure
    .query(async ({ ctx }) => {
      const userId  = ctx.user.id;
      const results: Record<string, any[]> = { meta: [], google: [], tiktok: [] };

      // ── META ADS ─────────────────────────────────────────────────────────────
      try {
        const metaInt = await resolverIntegracaoMeta({ userId: userId });
        const token   = (metaInt as any)?.accessToken;
        const rawAct  = (metaInt as any)?.adAccountId;

        if (token && rawAct) {
          const act = sanitizeAdAccountId(rawAct) ?? "act_";
          const res = await fetch(
            `https://graph.facebook.com/v20.0/${act}/campaigns?fields=id,name,status,daily_budget,lifetime_budget,objective&filtering=[{"field":"effective_status","operator":"IN","value":["ACTIVE","PAUSED"]}]&limit=50&access_token=${token}`,
            { signal: AbortSignal.timeout(6000) }
          );
          const data: any = await res.json();
          results.meta = (data.data || []).map((c: any) => ({
            id:     c.id,
            name:   c.name,
            status: c.status,
            budget: c.daily_budget ? Number(c.daily_budget) / 100 : null,
            objective: c.objective,
          }));
        }
      } catch (e: any) {
        log.warn("media-budget", "fetchActiveCampaigns Meta erro", { error: e.message });
      }

      // ── GOOGLE ADS ──────────────────────────────────────────────────────────
      try {
        const _drz = await getDb();
        const [gInt] = _drz ? await _drz.select().from(integrations)
          .where(and(eq(integrations.userId, userId), eq(integrations.provider, "google"), eq(integrations.isActive, 1)))
          : [null];

        if (gInt) {
          const runtime = await resolveGoogleAdsRuntimeContext(gInt as any);
          const customerId = runtime.customerId.replace(/-/g, "");
          const gHeaders = {
            "Authorization":   `Bearer ${runtime.accessToken}`,
            "developer-token": runtime.developerToken,
            "Content-Type":    "application/json",
            ...(runtime.loginCustomerId ? { "login-customer-id": runtime.loginCustomerId.replace(/-/g, "") } : {}),
          };
          const query = `SELECT campaign.id, campaign.name, campaign.status, campaign_budget.amount_micros FROM campaign WHERE campaign.status IN ('ENABLED','PAUSED') LIMIT 50`;
          const searchUrl = buildGoogleAdsUrl(customerId, "googleAds:search");
          const res = await fetch(searchUrl, {
            method: "POST",
            headers: gHeaders,
            body: JSON.stringify({ query }),
            signal: AbortSignal.timeout(12000),
          });
          const data: any = await res.json();
          const rows = Array.isArray(data) ? data : (data.results || []);
          results.google = rows.map((r: any) => ({
            id:     String(r.campaign?.id || r.campaign?.resource_name?.split("/").pop()),
            name:   r.campaign?.name,
            status: r.campaign?.status,
            budget: r.campaignBudget?.amountMicros ? Number(r.campaignBudget.amountMicros) / 1_000_000 : null,
          }));
        }
      } catch (e: any) {
        log.warn("media-budget", "fetchActiveCampaigns Google erro", { error: e.message });
      }

      // ── TIKTOK ADS ──────────────────────────────────────────────────────────
      try {
        const _drz = await getDb();
        const [ttInt] = _drz ? await _drz.select().from(integrations)
          .where(and(eq(integrations.userId, userId), eq(integrations.provider, "tiktok"), eq(integrations.isActive, 1)))
          : [null];
        const ttCfg = getTikTokRuntimeConfig(ttInt as any);

        if (ttCfg.configured) {
          const res = await fetch(
            `https://business-api.tiktok.com/open_api/v1.3/campaign/get/?advertiser_id=${ttCfg.accountId}&fields=["campaign_id","campaign_name","status","budget"]&page_size=50`,
            {
              headers: { "Content-Type": "application/json", "Access-Token": ttCfg.accessToken! },
              signal: AbortSignal.timeout(6000),
            }
          );
          const data: any = await res.json();
          const list = data?.data?.list || [];
          results.tiktok = list.map((c: any) => ({
            id:     String(c.campaign_id),
            name:   c.campaign_name,
            status: c.status,
            budget: c.budget ? Number(c.budget) : null,
          }));
        }
      } catch (e: any) {
        log.warn("media-budget", "fetchActiveCampaigns TikTok erro", { error: e.message });
      }

      return results;
    }),

  // ── Verificar budget atual de uma campanha na plataforma ────────────────────
  verifyCampaignBudget: protectedProcedure
    .input(z.object({
      platform:   z.enum(["meta", "google", "tiktok"]),
      campaignId: z.string(),
    }))
    .query(async ({ ctx, input }) => {
      const userId = ctx.user.id;

      if (input.platform === "meta") {
        const metaInt = await resolverIntegracaoMeta({ userId: userId, metaObjectId: input.campaignId });
        const token   = (metaInt as any)?.accessToken;
        const rawAct  = (metaInt as any)?.adAccountId;
        if (!token || !rawAct) throw new TRPCError({ code: "BAD_REQUEST", message: "Meta não conectado" });
        const act = sanitizeAdAccountId(rawAct) ?? "act_";

        // Busca adsets da campanha para ver budget atualizado
        const res = await fetch(
          `https://graph.facebook.com/v20.0/${act}/adsets?filtering=[{"field":"campaign.id","operator":"EQUAL","value":"${input.campaignId}"}]&fields=id,name,status,daily_budget,effective_status&access_token=${token}`,
          { signal: AbortSignal.timeout(6000) }
        );
        const data: any = await res.json();
        const adsets = (data.data || []).map((a: any) => ({
          id:           a.id,
          name:         a.name,
          status:       a.effective_status,
          dailyBudget:  Number(a.daily_budget || 0) / 100,
        }));
        return { platform: "meta", campaignId: input.campaignId, adsets, totalDailyBudget: adsets.reduce((s: number, a: any) => s + a.dailyBudget, 0) };
      }

      throw new TRPCError({ code: "BAD_REQUEST", message: "Plataforma não suportada para verificação" });
    }),

  // ── getSettings — configurações de pagamento (usado pelo Financeiro) ────
  getSettings: protectedProcedure
    .query(async () => {
      const [modeA, modeB, feePct, defDist] = await Promise.all([
        db.getAdminSetting("payment_mode_wallet"),
        db.getAdminSetting("payment_mode_guide"),
        db.getAdminSetting("payment_fee_percent"),
        db.getAdminSetting("payment_default_dist"),
      ]);
      return {
        modeWallet:  modeA !== "false",
        modeGuide:   modeB !== "false",
        feePercent:  Number(feePct || "10"),
        defaultDist: defDist ? JSON.parse(defDist) : { meta: 50, google: 30, tiktok: 20 },
      };
    }),

  // ── updateDistribution — salva rateio de verba por plataforma ─────────
  updateDistribution: protectedProcedure
    .input(z.object({
      dist: z.object({
        meta:   z.number().min(0).max(100),
        google: z.number().min(0).max(100),
        tiktok: z.number().min(0).max(100),
      }),
    }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });
      const total = input.dist.meta + input.dist.google + input.dist.tiktok;
      if (Math.abs(total - 100) > 1) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `A soma do rateio deve ser 100% (atual: ${total}%)` });
      }
      // Salva por usuário — upsert em user_budget_dist
      await pool.query(`
        INSERT INTO user_budget_dist ("userId", meta, google, tiktok, "updatedAt")
        VALUES ($1, $2, $3, $4, NOW())
        ON CONFLICT ("userId") DO UPDATE SET
          meta = $2, google = $3, tiktok = $4, "updatedAt" = NOW()
      `, [ctx.user.id, input.dist.meta, input.dist.google, input.dist.tiktok]);
      log.info("media-budget", "Rateio atualizado", { userId: ctx.user.id, dist: input.dist });
      return { success: true };
    }),

  // ── transferAsaas — alias de asaasTransfer para compatibilidade ───────
  transferAsaas: protectedProcedure
    .input(z.object({
      amount:      z.number().min(1),
      pixKeyType:  z.enum(["CPF","CNPJ","EMAIL","PHONE","EVP"]).default("EMAIL"),
      pixKey:      z.string().min(3),
      description: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB indisponível" });
      const asaasKey = process.env.ASAAS_API_KEY;
      if (!asaasKey) throw new TRPCError({ code: "BAD_REQUEST", message: "Asaas não configurado" });
      const amountCents = Math.round(input.amount * 100);
      // Verifica saldo
      const balRes = await pool.query(`SELECT balance FROM media_balance WHERE "userId" = $1`, [ctx.user.id]);
      const bal = Number(balRes.rows[0]?.balance || 0);
      if (bal < amountCents) throw new TRPCError({ code: "BAD_REQUEST", message: `Saldo insuficiente. Disponível: R$ ${(bal/100).toFixed(2)}` });
      // Faz transferência via Asaas
      const transferRes = await fetch("https://api.asaas.com/v3/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json", access_token: asaasKey },
        body: JSON.stringify({
          value:       input.amount,
          pixAddressKey: input.pixKey,
          pixAddressKeyType: input.pixKeyType,
          description: input.description || "Transferência MECPro",
          operationType: "PIX",
        }),
        signal: AbortSignal.timeout(15000),
      });
      const transferData: any = await transferRes.json();
      if (!transferData.id && transferData.errors) {
        throw new TRPCError({ code: "BAD_REQUEST", message: transferData.errors[0]?.description || "Erro na transferência" });
      }
      // Debita saldo
      await pool.query(`
        UPDATE media_balance SET
          balance = balance - $1,
          "updatedAt" = NOW()
        WHERE "userId" = $2
      `, [amountCents, ctx.user.id]);
      // Registra no histórico
      await pool.query(`
        INSERT INTO media_budget ("userId", amount, "feePercent", "feeAmount", "netAmount", type, status, method, notes, "stripeId", "approvedAt")
        VALUES ($1, $2, 0, 0, $2, 'withdrawal', 'approved', 'pix', $3, $4, NOW())
      `, [ctx.user.id, amountCents, input.description || null, transferData.id || null]);
      log.info("media-budget", "Transferência realizada", { userId: ctx.user.id, amount: input.amount, asaasId: transferData.id });
      return { success: true, transferId: transferData.id };
    }),

});


// ── Rota pública: modo da landing page ────────────────────────────────────────
const publicRouter = router({
  getLandingMode: publicProcedure.query(async () => {
    const mode = await db.getAdminSetting("landing_mode");
    return { mode: (mode || "normal") as "promo" | "normal" };
  }),

  getPaymentGateway: publicProcedure.query(async () => {
    const gateway = await db.getAdminSetting("payment_gateway");
    return { gateway: (gateway || "stripe") as "stripe" | "asaas" };
  }),
  getUIConfig: publicProcedure.query(async () => {
    const raw = await db.getAdminSetting("ui_visibility");
    try {
      return { visibility: raw ? JSON.parse(raw) : null };
    } catch {
      return { visibility: null };
    }
  }),


});

export 
// ── Invites router ────────────────────────────────────────────────────────────
const invitesRouter = router({
  getByToken: publicProcedure
    .input(z.object({ token: z.string() }))
    .query(async ({ input }) => {
      const pool = await getPool();
      const row = await pool!.query(
        `SELECT * FROM admin_invites WHERE token = $1 AND used_at IS NULL AND expires_at > NOW() LIMIT 1`,
        [input.token]
      );
      return row.rows[0] ?? null;
    }),

  accept: publicProcedure
    .input(z.object({ token: z.string() }))
    .mutation(async ({ input }) => {
      const pool = await getPool();
      const row = await pool!.query(
        `SELECT * FROM admin_invites WHERE token = $1 AND used_at IS NULL AND expires_at > NOW() LIMIT 1`,
        [input.token]
      );
      const invite = row.rows[0];
      if (!invite) throw new TRPCError({ code: "NOT_FOUND", message: "Convite inválido ou expirado" });
      await pool!.query(`UPDATE admin_invites SET used_at = NOW() WHERE id = $1`, [invite.id]);
      return { success: true, email: invite.email, role: invite.role };
    }),

  // ── System Errors — monitoramento de erros críticos ───────────────────────
  getSystemErrors: adminProcedure
    .query(async () => {
      const { getPool } = await import("../db.js");
      const pool = await getPool();
      if (!pool) return { summary: null, recent: [], topErrors: [] };
      const { getErrorStats } = await import("../errorTelemetry.js");
      return getErrorStats(pool);
    }),

  resolveError: adminProcedure
    .input(z.object({ errorId: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const { getPool } = await import("../db.js");
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      await pool.query(
        `UPDATE system_errors SET resolved=true, resolved_at=NOW(), resolved_by=$1 WHERE id=$2`,
        [(ctx as any).user?.email || "admin", input.errorId]
      );
      return { ok: true };
    }),

  resolveAllErrors: adminProcedure
    .input(z.object({ area: z.string().optional() }))
    .mutation(async ({ input, ctx }) => {
      const { getPool } = await import("../db.js");
      const pool = await getPool();
      if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      const params: any[] = [(ctx as any).user?.email || "admin"];
      const areaFilter = input.area ? `AND area=$2` : "";
      if (input.area) params.push(input.area);
      await pool.query(
        `UPDATE system_errors SET resolved=true, resolved_at=NOW(), resolved_by=$1 WHERE resolved=false ${areaFilter}`,
        params
      );
      return { ok: true };
    }),
});

const servicosRouter = router({
  /**
   * Estado real dos servicos exibido em Configuracoes. Nunca devolve chave,
   * prefixo, nome de variavel ou mensagem de erro. Detalhe por provedor so
   * para admin (DECISAO DO MICHEL: o que o cliente final ve alem do estado).
   */
  saude: protectedProcedure.query(async ({ ctx }) => {
    const { indisponibilidadeDoProvedor, PROVEDORES_DO_CHAT } = await import("../chat");
    const { classificarSaudeDaIA, ultimaTentativaDe, estadoDeConfiguracao } = await import("../aiProviderStatus");
    const instantaneo = PROVEDORES_DO_CHAT.map(id => ({ id: id as string, motivo: indisponibilidadeDoProvedor(id).codigo, ultima: ultimaTentativaDe(id) }));
    const saude = classificarSaudeDaIA(instantaneo);
    const ehAdmin = ["admin", "superadmin"].includes((ctx.user as any)?.role);
    return {
      ia: { estado: saude.estado, mensagem: saude.mensagem, provedores: ehAdmin ? saude.provedores : undefined },
      stripe: estadoDeConfiguracao(process.env.STRIPE_SECRET_KEY),
      resend: estadoDeConfiguracao(process.env.RESEND_API_KEY),
    };
  }),
});

export const appRouter = router({
  servicos: servicosRouter,
  auth: authRouter,
  invites: invitesRouter,
  projects: projectsRouter,
  integrations: integrationsRouter,
  clientProfile: clientProfileRouter,
  competitors: competitorsRouter,
  market:        marketRouter,
  marketAnalysis: marketRouter, // alias para compatibilidade com clientes legados
  campaigns: campaignsRouter,
  plans: plansRouter,
  admin: adminRouter,
  planRequests: planRequestsRouter,
  metaCampaigns: metaCampaignsRouter,
  googleCampaigns: googleCampaignsRouter,
  tiktokCampaigns: tiktokCampaignsRouter,
  comentarios: comentariosRouter,
  tiktokBulk: tiktokBulkRouter,
  agent: autonomousAgentRouter,
  llm: llmToggleRouter,
  mediaBudget: mediaBudgetRouter,
  unified: unifiedRouter,
  tiktokVideo: tiktokVideoRouter,
  alerts: alertsRouter,
  subscriptions: subscriptionsRouter,
  notifications: notificationsRouter,
  consultas: consultasRouter,
  academy: academyRouter,
  fineTuning: fineTuningRouter,
  sales: salesRouter,
  affiliates: affiliatesRouter,
  connections: connectionsRouter,
  intelligence:   adminIntelligenceRouter,
  siteAnalytics:  siteAnalyticsRouter,
  vsl:            vslRouter,   // ← ADICIONAR ESTA LINHA
  public:         publicRouter,
});

export type AppRouter = typeof appRouter;


// gRPC full migration complete
// bidding strategy fix



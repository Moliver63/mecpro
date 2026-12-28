import { resolverIntegracaoMeta } from "./connections/resolver";
import "dotenv/config";
import crypto from "crypto";
import { log } from "./logger";
import { totalDoPeriodoDaCampanha, PISO_DIARIO_POR_CONJUNTO } from "../shared/adSetBudgetPlan";
import { verificarOrcamentoDoRascunho, rebalancearConjuntos, ajustarConjuntosAoDiario } from "../shared/orcamentoDoRascunho";
import { callOpenRouterFallback, OPENROUTER_FALLBACK_MODEL } from "./openRouterFallback";
import { urlDoCliente, urlDoClienteComMetodo } from "./googleAdsApi";
import { GeminiCredentialHealth, redactProviderSecrets } from "./providerSafety";
import { sanearMetricas, numeroDaMetrica } from "../shared/campaignMetrics";
import { publicoDoSegmento } from "../shared/publicoPorSegmento";
import { ajustarFormatoSemVideo } from "../shared/avisosDoCriativo";
import { gerarComUmaRetentativa, limparFalhaDeImagem, marcarFalhaDeImagem } from "./imagemDoCriativo";
import { logTokens, estimateTokens } from "./tokenTelemetry";
import { buildCacheKey, getCachedResponse, setCachedResponse, cleanExpiredCache, type CacheMeta } from "./aiCache";

// Type stub for Meta API fetch results
type MetaFetchResult = {
  id?: string;
  name?: string;
  data?: any[];
  error?: { message?: string; code?: number };
  [key: string]: any;
};
import * as db from "./db";
import type { CampaignCreative } from "../shared/campaignCreative.schema";
import { syncCreativeTextToV2, syncCreativeImageToV2 } from "../shared/campaignCreative.sync";
import { isAbsenceAnswer } from "../shared/pendencyQuestions";
import { resolveCampaignProfile } from "./campaignProfile";
import { deriveNicheFromProfile, nicheToHumanLabel } from "./nicheResolver";
// inferSubsegment, SUBSEGMENTS, inferOfferType: Migrados para campaignProfile.ts
import { scoreCreativeList, scoreCreative, aplicarFlagDeUrgencia } from "./creativeScoringEngine";
import { marcarPromessasParaRevisao, factsDaCampanha } from "./creativeReview";
import { generateAdImage, generateVideoFromImage, getImageGenerationDiagnostics, type CreativeImageFormat, type ImageProvider } from "./imageGeneration";
import { hasUsefulLearningMetrics, normalizeLearningNiche } from "./campaignIntelligenceEngine";
import { chamarCloudflareWorkersAI, cloudflareWorkersAIConfigurado } from "./ai-providers/cloudflareWorkersAI";
import { ctasSemPromessaNaoConfirmada, REGRA_OFERTA_PARA_PROMPT } from "./campaignOfferGuard";
import { buildCampaignFacts, formatCampaignFactsForPrompt, validateCampaignFactIntegrity, resolveIsRealEstate, type CampaignFacts } from "./campaignFactGuard";
import { reconciliarMetricas, benchmarkDaPlataforma, planoSemanalDeOrcamento, brl } from "../shared/metricasDaCampanha";
import { exigeVideoNoTikTok, garantirVideoNosCriativos, erroTikTokSemVideo } from "./videoDoTikTok";
import { alinharObjetivosAninhados, formatoDeMidiaParaAuditoria } from "./campaignRuleRetrieval";
import { preencherCard } from "../shared/textoExibido";
import { acceptCreativeRewrite, CREATIVE_REWRITE_RESPONSE_SCHEMA, parseCreativeRewrite, creativeRewriteFeedback, repairCreativeFields, duplicateCreativeFields, criarOrcamentoDeIA, mensagemLimiteDeRoteiro, type OrcamentoDeIA, creativeTextIssues, repararRoteiros, gravarMidiaDosCards, roteiroFaltando, erroDeEnriquecimentoDeveSubir, truncarCamposNoLimite, escolherMelhorReescrita, avaliarReescrita, reescritaSuficiente, camposComErroObjetivo, extrairJsonDeResposta, motivoParaRecusarConserto, manterMelhorVersao, textoDeFatosConfirmados, CREATIVE_TEXT_LIMITS, type CandidatoReescrita, type CreativeTextField } from "./creativeRewriteGuard";
import { completeGeminiText } from "./geminiResponse";
import { buildOperationalLessonsContext } from "./systemMemory";
import { evaluateCampaignQualityGates } from "../shared/campaignQualityGate";
import { detectRealEstateSegment, matchesNicheKeyword, pickMostSpecificSegmentMatch } from "../shared/segmentConfig";
import {
  normalizeCopyText,
  trimCopyField as trimMetaField,
  isWeakGeneratedCopy,
  getCarouselEditorialIssues,
  getCreativeEditorialIssues,
  isRedundantHookText,
} from "../shared/campaignCopyQuality";
import { buildRealEstateCarouselAngles } from "./carouselCopy";
import { inferirSegmento } from "../shared/segmentInference";
import { RECOMENDACAO_COMERCIAL_BRL_POR_CONJUNTO_DIA } from "../shared/metaBudgetRules";

// ── Google Ads API — busca keywords e insights do concorrente ────────────────
async function fetchGoogleCompetitorInsights(
  competitorId: number,
  projectId:    number,
  compName:     string,
  websiteUrl:   string | null | undefined,
  userId:       number | null | undefined,
): Promise<boolean> {
  try {
    // Busca integração Google Ads do usuário
    const googleInt = userId ? await db.getApiIntegration(userId, "google") : null;
    if (!googleInt) {
      log.info("ai", "[Google] Sem integração Google Ads — pulando", { competitorId });
      return false;
    }

    const developerToken = (googleInt as any).developerToken || process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    const customerId     = ((googleInt as any).accountId || process.env.GOOGLE_ADS_CUSTOMER_ID || "").replace(/-/g, "");
    const refreshToken   = (googleInt as any).refreshToken;
    const clientId       = (googleInt as any).appId       || process.env.GOOGLE_ADS_CLIENT_ID;
    const clientSecret   = (googleInt as any).appSecret   || process.env.GOOGLE_ADS_CLIENT_SECRET;

    if (!developerToken || !customerId) {
      log.info("ai", "[Google] Credenciais incompletas — pulando", { competitorId });
      return false;
    }

    // Obtém access token via refresh
    let accessToken = (googleInt as any).accessToken || "";
    if (refreshToken && clientId && clientSecret) {
      try {
        const params = new URLSearchParams({
          client_id:     clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
          grant_type:    "refresh_token",
        });
        const tokenRes  = await fetch("https://oauth2.googleapis.com/token", {
          method:  "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body:   params,
          signal:  AbortSignal.timeout(10000),
        });
        const tokenData: any = await tokenRes.json();
        if (tokenData.access_token) accessToken = tokenData.access_token;
      } catch (e: any) {
        log.warn("ai", "[Google] Falha ao renovar token", { message: e?.message });
      }
    }

    if (!accessToken) {
      log.warn("ai", "[Google] Sem access token válido", {
        competitorId,
        hasRefreshToken: !!refreshToken,
        hasClientId:     !!clientId,
        hasClientSecret: !!clientSecret,
        tip: !refreshToken ? "Configure Refresh Token em Configurações → Google Ads"
           : !clientId ? "Configure Client ID em Configurações → Google Ads"
           : "Falha ao renovar token — verifique Client Secret",
      });
      return false;
    }

    // ── Keyword Planner — busca palavras-chave relacionadas ao concorrente ──
    // Usa o nome do concorrente e o site (se disponível) como seed
    const seeds: any[] = [];
    if (websiteUrl) seeds.push({ url: websiteUrl.replace(/^https?:\/\//, "") });
    seeds.push({ keyword: compName });
    if (seeds.length === 0) return false;

    const kpUrl = urlDoClienteComMetodo(customerId, "generateKeywordIdeas");
    const kpBody = {
      keywordSeed:        { keywords: [compName] },
      urlSeed:            websiteUrl ? { url: websiteUrl } : undefined,
      language:           "languageConstants/1014", // Português
      geoTargetConstants: ["geoTargetConstants/2076"], // Brasil
      includeAdultKeywords: false,
      keywordPlanNetwork: "GOOGLE_SEARCH",
      pageSize: 20,
    };

    log.info("ai", "[Google] Keyword Planner iniciado", { competitorId, compName, websiteUrl });

    const kpRes = await fetch(kpUrl, {
      method:  "POST",
      headers: {
        "Content-Type":    "application/json",
        "Authorization":   `Bearer ${accessToken}`,
        "developer-token": developerToken,
        "login-customer-id": customerId,
      },
      body:   JSON.stringify(kpBody),
      signal: AbortSignal.timeout(15000),
    });

    // ── Safe JSON parsing — evita "Unexpected token '<'" se API retornar HTML ──
    const contentType = kpRes.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      const text = await kpRes.text().catch(() => "");
      log.warn("ai", "[Google] Keyword Planner retornou não-JSON", {
        status:      kpRes.status,
        contentType,
        preview:     text.slice(0, 200),
        tip:         kpRes.status === 401 ? "Token expirado — reconecte Google Ads em Configurações"
                   : kpRes.status === 403 ? "Developer Token sem permissão — solicite Basic Access no API Center"
                   : `HTTP ${kpRes.status}`,
      });
      return false;
    }

    const kpData: any = await kpRes.json().catch(() => ({}));

    if (!kpRes.ok || kpData.error) {
      const errMsg = kpData.error?.message || kpData.error?.details?.[0]?.message || JSON.stringify(kpData).slice(0, 300);
      log.warn("ai", "[Google] Keyword Planner erro", {
        status:  kpRes.status,
        message: errMsg,
        code:    kpData.error?.code,
      });
      return false;
    }

    const results = kpData.results || [];
    if (results.length === 0) {
      log.info("ai", "[Google] Keyword Planner sem resultados", { competitorId });
      return false;
    }

    // Converte os resultados em "anúncios" para o banco
    // Cada keyword vira um registro com fonte "google_keyword_planner"
    let saved = 0;
    for (const kw of results.slice(0, 15)) {
      const text    = kw.text || "";
      const avgMCpc = kw.keywordIdeaMetrics?.averageCpc?.value;
      const monthly = kw.keywordIdeaMetrics?.avgMonthlySearches;
      const comp    = kw.keywordIdeaMetrics?.competition; // LOW/MEDIUM/HIGH

      if (!text) continue;

      const cpcBRL = avgMCpc ? `R$ ${(Number(avgMCpc) / 1_000_000).toFixed(2)}` : "N/A";
      const vol    = monthly ? `${Number(monthly).toLocaleString("pt-BR")} buscas/mês` : "";
      const compLabel = comp === "HIGH" ? "🔴 Alta" : comp === "MEDIUM" ? "🟡 Média" : "🟢 Baixa";

      try {
        await db.upsertScrapedAd({
          competitorId,
          projectId,
          headline:    text,
          bodyText:    `Volume: ${vol} | CPC médio: ${cpcBRL} | Competição: ${compLabel}`,
          imageUrl:    null,
          videoUrl:    null,
          landingPageUrl:  `https://ads.google.com/aw/keywordplanner/ideas/list`,
          adType:      "google_keyword_planner",
          platform:    "google",
          isActive:    true,
          startDate: new Date(),
          rawData:     JSON.stringify({ text, avgCpc: avgMCpc, monthlySearches: monthly, competition: comp }),
        });
        saved++;
      } catch (e: any) {
        log.warn("ai", "[Google] Erro ao salvar keyword", { text, message: e?.message });
      }
    }

    log.info("ai", "[Google] Keyword Planner OK", { competitorId, saved, total: results.length });
    if (saved > 0) return true;

    // ── Fallback: Google Ads Transparency (sem Keyword Planner) ──────────────
    return await fetchGoogleTransparencyInsights(competitorId, projectId, compName, websiteUrl, accessToken, developerToken, customerId);

  } catch (e: any) {
    log.warn("ai", "[Google] fetchGoogleCompetitorInsights erro", { competitorId, message: e?.message });
    // Tenta Google Transparency mesmo sem Keyword Planner
    try {
      const googleInt2 = userId ? await db.getApiIntegration(userId, "google") : null;
      if (googleInt2) {
        const at2 = (googleInt2 as any).accessToken || "";
        const dt2 = (googleInt2 as any).developerToken || process.env.GOOGLE_ADS_DEVELOPER_TOKEN || "";
        const cid2 = ((googleInt2 as any).accountId || process.env.GOOGLE_ADS_CUSTOMER_ID || "").replace(/-/g, "");
        return await fetchGoogleTransparencyInsights(competitorId, projectId, compName, websiteUrl, at2, dt2, cid2);
      }
    } catch {}
    return false;
  }
}

// ── Google Transparency + Search API — insights sem Keyword Planner ──────────
async function fetchGoogleTransparencyInsights(
  competitorId: number,
  projectId:    number,
  compName:     string,
  websiteUrl:   string | null | undefined,
  accessToken:  string,
  developerToken: string,
  customerId:   string,
): Promise<boolean> {
  let saved = 0;

  // ── 1. Google Ads Transparency Center API ──────────────────────────────────
  // Busca anúncios reais veiculados pelo concorrente no Google
  try {
    log.info("ai", "[Google] Transparency Center iniciado", { competitorId, compName });
    const domain = websiteUrl
      ? (() => { try { return new URL(websiteUrl).hostname.replace(/^www\./, ""); } catch { return null; } })()
      : null;

    const searchTerm = domain || compName;
    const transUrl = `https://adstransparency.google.com/api/advertiser/search?query=${encodeURIComponent(searchTerm)}&region=BR&format=json`;

    const transRes = await fetch(transUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)",
        "Accept": "application/json",
      },
      signal: AbortSignal.timeout(10000),
    });

    if (transRes.ok) {
      const text = await transRes.text();
      // Ads Transparency retorna JSONP ou JSON com advertisers
      const jsonMatch = text.match(/\{[\s\S]+\}/);
      if (jsonMatch) {
        try {
          const transData = JSON.parse(jsonMatch[0]);
          const advertisers = transData?.advertisers || transData?.results || [];
          const nameSlug = compName.toLowerCase().replace(/[^a-z0-9]/g, "");

          for (const adv of advertisers.slice(0, 5)) {
            const advName = adv.displayName || adv.name || "";
            const advSlug = advName.toLowerCase().replace(/[^a-z0-9]/g, "");
            if (!advSlug.includes(nameSlug.slice(0, 5)) && !nameSlug.includes(advSlug.slice(0, 5))) continue;

            await db.upsertScrapedAd({
              competitorId, projectId,
              headline:   advName,
              bodyText:   `Anunciante verificado no Google Ads Transparency | Domínio: ${domain || compName}`,
              imageUrl:   null, videoUrl: null,
              landingPageUrl: `https://adstransparency.google.com/advertiser/${adv.advertiserId || ""}`,
              adType:     "google_transparency",
              platform:   "google",
              isActive:   true,
              startDate: new Date(),
              rawData:    JSON.stringify({ advertiserId: adv.advertiserId, verified: true, source: "google_transparency" }),
            });
            saved++;
            log.info("ai", "[Google] Transparency advertiser encontrado", { competitorId, advName, advertiserId: adv.advertiserId });
          }
        } catch {}
      }
    }
  } catch (e: any) {
    log.info("ai", "[Google] Transparency erro", { message: e?.message?.slice(0, 80) });
  }

  // ── 2. Google Custom Search API — busca pública de anúncios ───────────────
  // Usa GOOGLE_API_KEY + GOOGLE_CSE_ID se configurados, ou busca pública
  try {
    const googleApiKey = process.env.GOOGLE_API_KEY || process.env.GOOGLE_CLIENT_ID;
    const cseId = process.env.GOOGLE_CSE_ID;
    const domain = websiteUrl ? (() => { try { return new URL(websiteUrl).hostname; } catch { return null; } })() : null;
    const queries = [
      `site:${domain} anúncio`,
      `"${compName}" publicidade Google`,
      `"${compName}" imóveis comprar alugar`,
    ].filter(Boolean).slice(0, 2);

    for (const q of queries) {
      if (saved >= 5) break;
      let searchUrl = "";
      if (googleApiKey && cseId) {
        searchUrl = `https://www.googleapis.com/customsearch/v1?key=${googleApiKey}&cx=${cseId}&q=${encodeURIComponent(q)}&num=5&lr=lang_pt`;
      } else {
        // Busca pública via scraping leve do Google
        searchUrl = `https://www.google.com/search?q=${encodeURIComponent(q)}&num=5&hl=pt-BR`;
      }

      try {
        const sRes = await fetch(searchUrl, {
          headers: { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)", "Accept-Language": "pt-BR" },
          signal: AbortSignal.timeout(8000),
        });

        if (googleApiKey && cseId && sRes.ok) {
          const sData: any = await sRes.json().catch(() => ({}));
          const items = sData.items || [];
          for (const item of items.slice(0, 3)) {
            await db.upsertScrapedAd({
              competitorId, projectId,
              headline:   item.title || q,
              bodyText:   item.snippet || "",
              imageUrl:   item.pagemap?.cse_image?.[0]?.src || null,
              videoUrl:   null,
              landingPageUrl: item.link || searchUrl,
              adType:     "google_search",
              platform:   "google",
              isActive:   true,
              startDate: new Date(),
              rawData:    JSON.stringify({ query: q, source: "google_custom_search" }),
            });
            saved++;
          }
          log.info("ai", "[Google] Custom Search OK", { competitorId, q, count: items.length });
        }
      } catch (e2: any) {
        log.info("ai", "[Google] Search query erro", { q, message: e2?.message?.slice(0, 60) });
      }
    }
  } catch (e: any) {
    log.info("ai", "[Google] Custom Search erro", { message: e?.message?.slice(0, 80) });
  }

  // ── 3. Google Ads API — Auction Insights (concorrentes do usuário) ─────────
  // Lista quais domínios competem com o usuário nos leilões do Google Ads
  if (accessToken && developerToken && customerId) {
    try {
      log.info("ai", "[Google] Auction Insights iniciado", { competitorId, compName });
      const auctionQuery = `SELECT auction_insight.display_name, auction_insight.impression_share, auction_insight.overlap_rate, auction_insight.outranking_share FROM auction_insight_campaign WHERE segments.date DURING LAST_30_DAYS LIMIT 20`;

      const auctionRes = await fetch(
        urlDoCliente(customerId, "googleAds:search"),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${accessToken}`,
            "developer-token": developerToken,
            "login-customer-id": customerId,
          },
          body: JSON.stringify({ query: auctionQuery }),
          signal: AbortSignal.timeout(15000),
        }
      );

      if (auctionRes.ok) {
        const aData: any = await auctionRes.json().catch(() => ({}));
        const rows = aData.results || [];
        const nameSlug = compName.toLowerCase().replace(/[^a-z0-9]/g, "");

        for (const row of rows) {
          const displayName = row.auctionInsight?.displayName || "";
          const dSlug = displayName.toLowerCase().replace(/[^a-z0-9]/g, "");
          if (!dSlug.includes(nameSlug.slice(0, 4)) && !nameSlug.includes(dSlug.slice(0, 4))) continue;

          const impShare = row.auctionInsight?.impressionShare;
          const overlapRate = row.auctionInsight?.overlapRate;
          const outrankShare = row.auctionInsight?.outrankingShare;

          await db.upsertScrapedAd({
            competitorId, projectId,
            headline:   `${displayName} — Google Ads Auction Insights`,
            bodyText:   `Impression Share: ${impShare ? (Number(impShare)*100).toFixed(1)+"%" : "N/A"} | Overlap Rate: ${overlapRate ? (Number(overlapRate)*100).toFixed(1)+"%" : "N/A"} | Outranking Share: ${outrankShare ? (Number(outrankShare)*100).toFixed(1)+"%" : "N/A"}`,
            imageUrl:   null, videoUrl: null,
            landingPageUrl: `https://ads.google.com/aw/campaigns`,
            adType:     "google_auction_insights",
            platform:   "google",
            isActive:   true,
            startDate: new Date(),
            rawData:    JSON.stringify({ displayName, impShare, overlapRate, outrankShare, source: "google_auction_insights" }),
          });
          saved++;
          log.info("ai", "[Google] Auction Insights match", { competitorId, displayName });
        }

        if (rows.length > 0) {
          log.info("ai", "[Google] Auction Insights OK", { competitorId, rows: rows.length, matched: saved });
        }
      } else {
        const errText = await auctionRes.text().catch(() => "");
        log.info("ai", "[Google] Auction Insights HTTP erro", { status: auctionRes.status, preview: errText.slice(0, 150) });
      }
    } catch (e: any) {
      log.info("ai", "[Google] Auction Insights erro", { message: e?.message?.slice(0, 80) });
    }
  }

  // ── 4. Google Knowledge Graph API — dados públicos da empresa ─────────────
  try {
    const kgKey = process.env.GOOGLE_API_KEY;
    if (kgKey) {
      const kgUrl = `https://kgsearch.googleapis.com/v1/entities:search?query=${encodeURIComponent(compName)}&key=${kgKey}&limit=3&indent=True&languages=pt`;
      const kgRes = await fetch(kgUrl, { signal: AbortSignal.timeout(8000) });
      if (kgRes.ok) {
        const kgData: any = await kgRes.json().catch(() => ({}));
        const items = kgData.itemListElement || [];
        for (const item of items.slice(0, 2)) {
          const entity = item.result || {};
          const desc = entity.description || entity.detailedDescription?.articleBody || "";
          if (!desc) continue;

          await db.upsertScrapedAd({
            competitorId, projectId,
            headline:   entity.name || compName,
            bodyText:   desc.slice(0, 500),
            imageUrl:   entity.image?.contentUrl || null,
            videoUrl:   null,
            landingPageUrl: entity.url || entity.detailedDescription?.url || "",
            adType:     "google_knowledge_graph",
            platform:   "google",
            isActive:   true,
            startDate: new Date(),
            rawData:    JSON.stringify({ entityId: entity["@id"], types: entity["@type"], source: "google_knowledge_graph" }),
          });
          saved++;
          log.info("ai", "[Google] Knowledge Graph OK", { competitorId, name: entity.name, desc: desc.slice(0, 60) });
        }
      }
    }
  } catch (e: any) {
    log.info("ai", "[Google] Knowledge Graph erro", { message: e?.message?.slice(0, 80) });
  }

  log.info("ai", "[Google] fetchGoogleTransparencyInsights concluído", { competitorId, saved });
  return saved > 0;
}

const GEMINI_API_KEY  = process.env.GEMINI_API_KEY;
const GEMINI_API_KEY2 = process.env.GEMINI_API_KEY_2;  // chave de fallback (opcional)
const GEMINI_API_KEY3 = process.env.GEMINI_API_KEY_3;  // chave adicional (opcional)
const GEMINI_API_KEY4 = process.env.GEMINI_API_KEY_4;  // chave adicional (opcional)
const GEMINI_API_KEY5 = process.env.GEMINI_API_KEY_5;  // chave adicional (opcional)
// Achado real (07/09): o ambiente de producao tem GEMINI_API_KEY_07,
// GEMINI_API_KEY_08 e GEMINI_API_KEY_10 configuradas, mas o codigo so lia
// ate _5 — 3 chaves prontas pra uso ficavam fora do pool de rotacao,
// justamente na hora que mais importa (log real: "Todas as chaves Gemini
// esgotadas — indo direto para fallbacks").
const GEMINI_API_KEY6 = process.env.GEMINI_API_KEY_07; // chave adicional (opcional)
const GEMINI_API_KEY7 = process.env.GEMINI_API_KEY_08; // chave adicional (opcional)
const GEMINI_API_KEY8 = process.env.GEMINI_API_KEY_10; // chave adicional (opcional)
// Achado real (Michel criou mais uma chave, 24/09): o pool so lia 8 nomes
// especificos — uma chave nova adicionada com qualquer outro nome seria
// ignorada em SILENCIO, exatamente o que ja aconteceu antes com as
// _07/_08/_10 (ver comentario acima). Aceita tambem GEMINI_API_KEY_11 pra
// que a chave nova entre na rotacao de fato.
const GEMINI_API_KEY9 = process.env.GEMINI_API_KEY_11; // chave adicional (opcional)
// Fonte unica do pool de chaves — a lista literal das 5 (agora 8)
// constantes estava duplicada em varios pontos deste arquivo (cada copia
// podendo divergir das outras se so uma fosse atualizada — foi assim que
// as 3 chaves acima ficaram de fora por tanto tempo) E numa terceira
// copia independente em server/chat.ts (mesma lacuna, chaves _07/_08/_10
// tambem ausentes ali). Exportada pra chat.ts reaproveitar em vez de
// manter seu proprio pool incompleto.
export const ALL_GEMINI_KEYS = [
  GEMINI_API_KEY, GEMINI_API_KEY2, GEMINI_API_KEY3, GEMINI_API_KEY4, GEMINI_API_KEY5,
  GEMINI_API_KEY6, GEMINI_API_KEY7, GEMINI_API_KEY8, GEMINI_API_KEY9,
].filter(Boolean) as string[];
const DEEPSEEK_DEFAULT_MODEL = "deepseek-v4-flash";
const DEEPSEEK_DEFAULT_BASE_URL = "https://api.deepseek.com";

// ── Semáforo para limitar chamadas Gemini simultâneas ───────────────────────
// Evita estourar a quota quando muitas análises rodam ao mesmo tempo
let _geminiConcurrent = 0;
const GEMINI_MAX_CONCURRENT = 2; // máximo 2 chamadas simultâneas — preserva quota

async function withGeminiSemaphore<T>(fn: () => Promise<T>): Promise<T> {
  const MAX_WAIT = 30000; // espera no máximo 30s para entrar
  const start = Date.now();
  while (_geminiConcurrent >= GEMINI_MAX_CONCURRENT) {
    if (Date.now() - start > MAX_WAIT) throw new Error("Gemini semaphore timeout");
    await new Promise(r => setTimeout(r, 500));
  }
  _geminiConcurrent++;
  try {
    return await fn();
  } finally {
    _geminiConcurrent--;
  }
}

// ── Rotação inteligente de chaves Gemini ─────────────────────────────────
// Rastreia chaves com quota esgotada e evita reutilizá-las até reset
const _exhaustedKeys = new Set<string>();
// Exportado — server/chat.ts reaproveita esta MESMA instância (não cria a
// sua própria) pra que uma chave rejeitada permanentemente por um caminho
// (geração de campanha principal) também fique conhecida pelo outro
// (chat), em vez de cada um aprender isso de forma independente e ter
// que redescobrir com uma chamada de API desperdiçada.
export const geminiCredentialHealth = new GeminiCredentialHealth();
const _exhaustedAt   = new Map<string, number>();
const QUOTA_RESET_MS = 60 * 60 * 1000; // 60 min — evita tentar chave esgotada (quota RPM reseta em ~1min, RPD em 24h mas marcamos 60min para balance entre retry e economia)

// ── Cache de resultados Gemini para evitar chamadas repetidas ────────────────
// Evita que o mesmo concorrente/prompt seja analisado várias vezes em sequência
const _geminiCache = new Map<string, [string, number]>(); // [result, ts]
const GEMINI_CACHE_TTL = 60 * 60 * 1000; // 60 minutos (⬆️ de 15min para aumentar hit rate)

function getCachedGemini(key: string): string | null {
  const entry = _geminiCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry[1] > GEMINI_CACHE_TTL) {
    _geminiCache.delete(key);
    return null;
  }
  return entry[0];
}

/**
 * Chave do cache RAM: hash SHA-256 do prompt INTEIRO + temperature.
 * ANTES: usava só prompt.slice(0, 200), que colidia entre clientes/nichos
 * diferentes quando o prefixo do prompt (ex: recomendações genéricas de score)
 * era igual, fazendo o conteúdo específico de um cliente (JSON do criativo)
 * nunca entrar na chave. Hash do prompt inteiro elimina essa colisão.
 */
function buildRamCacheKey(prompt: string, temperature: number): string {
  return crypto.createHash("sha256").update(`${prompt}::${temperature}`).digest("hex");
}

function setCachedGemini(key: string, result: string) {
  // Limita cache a 500 entradas (~5MB estimado — seguro para 512MB RAM do Render)
  if (_geminiCache.size >= 500) {
    // Remove as 50 entradas mais antigas de uma vez (batch cleanup)
    const keys = [..._geminiCache.keys()].slice(0, 50);
    keys.forEach(k => _geminiCache.delete(k));
  }
  if (_geminiCache.size >= 500) {
    const firstKey = _geminiCache.keys().next().value;
    if (firstKey) _geminiCache.delete(firstKey);
  }
  _geminiCache.set(key, [result, Date.now()]);
}

function getGeminiKey(attempt = 0): string | undefined {
  const allKeys = ALL_GEMINI_KEYS.filter(key => geminiCredentialHealth.available(key));
  if (allKeys.length === 0) return undefined;

  // Limpa chaves que já passaram do tempo de reset
  const now = Date.now();
  for (const [key, ts] of _exhaustedAt.entries()) {
    if (now - ts > QUOTA_RESET_MS) {
      _exhaustedKeys.delete(key);
      _exhaustedAt.delete(key);
      log.info("ai", "Gemini key quota reset — reativando chave", { keyPrefix: key.slice(0, 8) });
    }
  }

  // Filtra chaves disponíveis (não esgotadas)
  const availableKeys = allKeys.filter(k => !_exhaustedKeys.has(k));

  if (availableKeys.length === 0) {
    log.warn("ai", "Nenhuma chave Gemini disponivel; usando outros provedores");
    return undefined;
  }

  return availableKeys[attempt % availableKeys.length];
}

function markGeminiKeyExhausted(key: string) {
  if (!key) return;
  _exhaustedKeys.add(key);
  _exhaustedAt.set(key, Date.now());
  log.warn("ai", "Gemini key marcada como esgotada", {
    keyPrefix: key.slice(0, 8),
    totalExhausted: _exhaustedKeys.size,
    availableKeys: ALL_GEMINI_KEYS
      .filter(k => !_exhaustedKeys.has(k!)).length,
  });
}

// ── Circuit breaker leve por MODELO (sobrecarga transitória, não quota) ──────
// _exhaustedKeys/_exhaustedAt acima rastreiam quota (429) por CHAVE, com reset
// de 60min. Isto é diferente: rastreia sobrecarga momentânea (503/"high demand")
// por MODELO — um erro que não tem relação com sua chave, é o modelo em si sob
// rajada de tráfego global do Google naquele instante. Sem isso, toda nova
// requisição (retryCount sempre reinicia em 0) batia de novo no mesmo modelo
// que tinha acabado de devolver 503 pra outra chamada concorrente segundos
// antes, desperdiçando ~500ms-2s por requisição em alta concorrência.
// Padrão: circuit breaker por provedor de gateways multi-modelo (ver
// docs/reference-patterns/omniroute-patterns.md), adaptado à cascata GEMINI_MODELS
// já existente — só decide o ÍNDICE INICIAL da cascata, não muda o resto da lógica.
const _overloadedModels = new Map<string, number>(); // model -> timestamp da última sobrecarga
const MODEL_OVERLOAD_COOLDOWN_MS = 20 * 1000; // 20s — sobrecarga do Gemini costuma ser rajada curta

function markModelOverloaded(model: string) {
  _overloadedModels.set(model, Date.now());
}

function isModelOverloaded(model: string): boolean {
  const ts = _overloadedModels.get(model);
  if (!ts) return false;
  if (Date.now() - ts > MODEL_OVERLOAD_COOLDOWN_MS) {
    _overloadedModels.delete(model); // cooldown expirou — libera o modelo de novo
    return false;
  }
  return true;
}


// ══════════════════════════════════════════════════════════════════════════
// META ADS COMPLIANCE ENGINE — Políticas Meta 2025/2026
// Atualizado: Mar/2026 | Fonte: https://www.facebook.com/policies/ads/
// ══════════════════════════════════════════════════════════════════════════

const META_PROHIBITED_WORDS: string[] = [
  // Saúde / Claims médicos proibidos
  "cure","cura","milagre","miracle","garantido","100% eficaz","elimina definitivamente",
  "tratamento definitivo","elimina para sempre",
  "queima gordura","detox milagroso",
  // Financeiro
  "renda garantida","ganhe dinheiro fácil","fique rico","enriqueça rápido",
  "retorno garantido","sem risco","lucro garantido","dinheiro fácil",
  "renda extra garantida","investimento seguro 100%",
  // Clickbait proibido
  "você não vai acreditar","chocante","inacreditável","segredo revelado",
  "médicos odeiam","eles não querem que você saiba",
];

const META_SENSITIVE_WORDS: string[] = [
  "emagrecimento","perda de peso","dieta","antes e depois",
  "crédito","empréstimo","financiamento","ganho","lucro",
  "criptomoeda","bitcoin","forex","trading","investimento",
  "cirurgia","procedimento estético","botox","lipoaspiração",
];

export const META_POLICY_RULES_2026 = [
  "POLÍTICAS META ADS 2026 — REGRAS CRÍTICAS:",
  "",
  "1. CLAIMS PROIBIDOS: Nunca prometer resultados específicos de dinheiro.",
  "   Nunca usar 'antes e depois' em saúde/beleza. Nunca claims médicos.",
  "",
  "2. SEGMENTAÇÃO: Proibido segmentar por condição de saúde, etnia ou religião.",
  "   Crédito/Emprego/Imóveis têm restrições especiais de faixa etária.",
  "",
  "3. IMAGENS: Proibido 'antes e depois' de procedimentos estéticos.",
  "   Proibido imagens enganosas ou editadas para parecer conteúdo real.",
  "",
  "4. COPY: Proibido CAPS LOCK excessivo. Proibido emojis excessivos.",
  "   Proibido falsa urgência. Proibido clickbait e linguagem pessoal implícita.",
  "",
  "5. LANDING PAGE: Página deve corresponder ao anúncio. Sem popups abusivos.",
  "   URL exibida deve ser a URL real.",
  "",
  "6. CATEGORIAS ESPECIAIS (requerem declaração prévia na Meta):",
  "   Crédito, Habitação, Emprego, Saúde, Medicamentos, Produtos Financeiros.",
  "",
  "7. OBJETIVOS: OUTCOME_LEADS requer política de privacidade clara.",
  "   OUTCOME_SALES: pixel de conversão obrigatório para melhor performance.",
].join("\n");

// Achado real (relato de Michel): o validador acusou "cura" num anúncio
// que só tinha "procura" ("O que você procura..." — texto real gerado por
// buildRealEstateCarouselAngles em carouselCopy.ts). "cura" é substring
// literal de "procura"/"escura", e a checagem original usava
// String.includes(), que casa qualquer substring. Mesmo fix aplicado em
// creativeScoringEngine.ts: cada termo vira \bterm\b (limite de palavra
// nos dois lados). Nota: isso deixa de casar formas com sufixo colado
// (ex.: "garantidos" não bate mais com "garantido") — se isso importar
// pra algum termo específico, o certo é adicionar a forma flexionada como
// item separado na lista, não voltar pra substring solta.
function containsComplianceTerm(lowerText: string, term: string): boolean {
  const escaped = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(lowerText);
}

// ── Validador de compliance ───────────────────────────────────────────────
export function validateMetaCompliance(text: string): {
  score: "safe" | "warning" | "danger";
  issues: string[];
  suggestions: string[];
} {
  const lower = text.toLowerCase();
  const issues: string[] = [];
  const suggestions: string[] = [];

  for (const word of META_PROHIBITED_WORDS) {
    if (containsComplianceTerm(lower, word)) {
      issues.push(`Palavra/frase proibida pela Meta: "${word}"`);
      suggestions.push(`Substitua "${word}" por linguagem de benefício real`);
    }
  }
  for (const word of META_SENSITIVE_WORDS) {
    if (containsComplianceTerm(lower, word)) {
      suggestions.push(`Termo sensível: "${word}" — pode requerer revisão manual da Meta`);
    }
  }
  const capsRatio = (text.match(/[A-ZÁÉÍÓÚÀÈÌÒÙÂÊÎÔÛÃÕÇ]/g) || []).length / (text.length || 1);
  if (capsRatio > 0.3) {
    issues.push("Uso excessivo de CAPS LOCK (>30% do texto)");
    suggestions.push("Reduza maiúsculas — use apenas para ênfase pontual");
  }
  const urgencyTest = /últimas?\s+\d+\s+(vagas?|horas?|dias?|unidades?|lugares?)|apenas\s+\d+\s+(vagas?|unidades?|lugares?)|expira\s+em\s+\d+|apenas\s+(hoje|agora)|somente\s+(hoje|at[ée]\s+\w+)|restam?\s+(apenas\s+)?\d+|esgot(a|e|ando|ar)\b/i;
  if (urgencyTest.test(text)) {
    issues.push("Falsa urgência detectada — proibida pela Meta");
    suggestions.push("Use datas reais ao invés de urgência artificial");
  }
  const score = issues.length === 0 ? "safe" : issues.length <= 2 ? "warning" : "danger";
  return { score, issues, suggestions };
}

// ── Benchmarks reais por nicho — fontes: Meta Business Insights, WordStream, Google Ads BR 2025 ──
import { MARKET_NICHE_BENCHMARKS, type NicheBenchmarkEntry } from "../shared/nicheBenchmarks";

// ── Meta Insights API — busca métricas reais da conta do usuário ──
// Aceita token e accountId do projeto/usuário (multi-tenant)
export async function fetchMetaInsightsBenchmarks(
  tokenOverride?: string,
  accountIdOverride?: string
): Promise<{
  cpc: number; cpl: number; cpm: number; ctr: number; roas: number;
  spend: number; impressions: number; clicks: number; leads: number;
  updatedAt: string; source: string;
} | null> {
  // Prioriza credenciais do projeto/usuário, cai para .env como fallback de dev
  const token     = tokenOverride     || process.env.META_ACCESS_TOKEN;
  const accountId = accountIdOverride || process.env.META_AD_ACCOUNT_ID;
  if (!token || !accountId) return null;

  try {
    // Busca insights dos últimos 30 dias da conta
    const fields = [
      "spend", "impressions", "clicks", "cpc", "cpm", "ctr",
      "cost_per_unique_click", "actions", "action_values", "purchase_roas"
    ].join(",");

    const url = `https://graph.facebook.com/v19.0/${accountId}/insights` +
      `?fields=${fields}&date_preset=last_30d&level=account&access_token=${token}`;

    const res  = await fetch(url);
    const data = await res.json() as any;

    if (data.error) {
      log.warn("ai", "Meta Insights API error", { error: data.error.message });
      return null;
    }

    const d = data.data?.[0];
    if (!d) return null;

    // Extrai CPL das actions (lead = formulário preenchido)
    const leadAction = d.actions?.find((a: any) =>
      ["lead", "offsite_conversion.fb_pixel_lead", "onsite_conversion.lead_grouped"].includes(a.action_type)
    );
    const leadCount = leadAction ? Number(leadAction.value) : 0;
    const spend     = Number(d.spend || 0);
    const cpl       = leadCount > 0 ? spend / leadCount : 0;

    // Extrai ROAS das purchase_roas
    const roas = d.purchase_roas?.[0]?.value ? Number(d.purchase_roas[0].value) : 0;

    log.info("ai", "Meta Insights fetched", {
      spend, cpc: d.cpc, cpm: d.cpm, ctr: d.ctr, cpl, roas
    });

    return {
      cpc:         Number(d.cpc  || 0),
      cpl:         cpl,
      cpm:         Number(d.cpm  || 0),
      ctr:         Number(d.ctr  || 0),
      roas:        roas,
      spend:       spend,
      impressions: Number(d.impressions || 0),
      clicks:      Number(d.clicks || 0),
      leads:       leadCount,
      updatedAt:   new Date().toISOString(),
      source:      "Meta Ads Insights API — últimos 30 dias",
    };
  } catch (e: any) {
    log.warn("ai", "Meta Insights fetch error", { message: e.message });
    return null;
  }
}

function resolveNicheBenchmarks(niche: string) {
  if (!niche) return MARKET_NICHE_BENCHMARKS["default"];
  const n = niche.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  // Tenta match exato primeiro
  for (const key of Object.keys(MARKET_NICHE_BENCHMARKS)) {
    if (n.includes(key)) return MARKET_NICHE_BENCHMARKS[key];
  }
  return MARKET_NICHE_BENCHMARKS["default"];
}

// ── Motor de Estimativa de Gasto do Concorrente ───────────────────────────────
// Baseado em dados públicos da Meta Ads Library:
// - Número de anúncios ativos
// - Tempo de veiculação (dias no ar)
// - Formato dos criativos (vídeo = CPM maior)
// - Faixa de impressões reportada pela Meta
// - CPM médio do nicho

export function estimateCompetitorSpend(ads: any[], niche: string): {
  monthlyMin:    number;
  monthlyMax:    number;
  monthlyMid:    number;
  confidence:    "alta" | "media" | "baixa";
  methodology:   string;
  breakdown: {
    activeAds:       number;
    avgDaysRunning:  number;
    dominantFormat:  string;
    impressionRange: string;
    cpmUsed:         [number, number];
    estimatedImpressions: [number, number];
  };
} {
  const benchmarks = resolveNicheBenchmarks(niche);
  const now = Date.now();

  // 1. Filtra anúncios ativos
  const activeAds = ads.filter(a => a.isActive || a.isActive === 1);
  const totalAds  = activeAds.length || ads.length;

  // 2. Calcula dias médios de veiculação
  const daysRunning = ads
    .filter(a => a.startDate)
    .map(a => Math.max(1, Math.round((now - new Date(a.startDate).getTime()) / (1000 * 60 * 60 * 24))));
  const avgDays = daysRunning.length > 0
    ? Math.round(daysRunning.reduce((s, d) => s + d, 0) / daysRunning.length)
    : 30;

  // 3. Formato dominante (vídeo = CPM 30-50% maior)
  const formats = ads.map(a => a.adType || a.format || "image");
  const videoCount = formats.filter(f => f.toLowerCase().includes("video") || f === "VIDEO").length;
  const dominantFormat = videoCount > formats.length * 0.5 ? "video" : "image";
  const formatMultiplier = dominantFormat === "video" ? 1.4 : 1.0;

  // 4. Estima impressões por faixa reportada pela Meta
  // Meta reporta: "<1K", "1K-4.9K", "5K-9.9K", "10K-49.9K", "50K-199.9K", "200K-499.9K", "500K+"
  const impressionRanges: Record<string, [number, number]> = {
    "< 1000":    [100,    999],
    "1000-4999": [1000,   4999],
    "5000-9999": [5000,   9999],
    "10000-49999": [10000, 49999],
    "50000-199999": [50000, 199999],
    "200000-499999": [200000, 499999],
    "500000+":   [500000, 2000000],
  };

  // Pega a faixa de impressões mais comum nos anúncios
  const impressionFaixas = ads
    .map(a => a.impressions || a.impressionRange || "")
    .filter(Boolean);

  let estImpMin = 0;
  let estImpMax = 0;
  let impressionLabel = "Não informado";

  if (impressionFaixas.length > 0) {
    // Soma os ranges de impressões de todos os anúncios
    for (const faixa of impressionFaixas) {
      for (const [key, [min, max]] of Object.entries(impressionRanges)) {
        if (faixa.includes(key) || (typeof faixa === "string" && faixa.replace(/[^0-9]/g, "") >= String(min))) {
          estImpMin += min;
          estImpMax += max;
          break;
        }
      }
    }
    impressionLabel = `~${(estImpMin / 1000).toFixed(0)}K – ${(estImpMax / 1000).toFixed(0)}K impressões`;
  } else {
    // Fallback: estima por número de anúncios ativos × dias × impressões médias diárias por formato
    const dailyImprPerAd = dominantFormat === "video" ? 800 : 500;
    estImpMin = totalAds * avgDays * dailyImprPerAd * 0.7;
    estImpMax = totalAds * avgDays * dailyImprPerAd * 1.3;
    impressionLabel = "Estimado por volume de anúncios";
  }

  // 5. Calcula gasto estimado: Impressões × CPM / 1000
  const [cpmMin, cpmMax] = benchmarks.cpm;
  const cpmAdjMin = cpmMin * formatMultiplier;
  const cpmAdjMax = cpmMax * formatMultiplier;

  const spendMin = Math.round((estImpMin * cpmAdjMin) / 1000);
  const spendMax = Math.round((estImpMax * cpmAdjMax) / 1000);
  const spendMid = Math.round((spendMin + spendMax) / 2);

  // 6. Normaliza para mensal (30 dias)
  const monthlyFactor = avgDays > 0 ? 30 / Math.min(avgDays, 90) : 1;
  const monthlyMin = Math.round(spendMin * monthlyFactor);
  const monthlyMax = Math.round(spendMax * monthlyFactor);
  const monthlyMid = Math.round(spendMid * monthlyFactor);

  // 7. Confiança baseada na quantidade de dados
  const confidence: "alta" | "media" | "baixa" =
    totalAds >= 10 && daysRunning.length >= 5 ? "alta" :
    totalAds >= 3  && daysRunning.length >= 2 ? "media" : "baixa";

  return {
    monthlyMin,
    monthlyMax,
    monthlyMid,
    confidence,
    methodology: `Estimativa baseada em ${totalAds} anúncios (${activeAds.length} ativos), ` +
      `média de ${avgDays} dias no ar, formato dominante: ${dominantFormat}, ` +
      `CPM do nicho ${benchmarks.label}: R$ ${cpmAdjMin.toFixed(0)}-${cpmAdjMax.toFixed(0)}/mil impressões.`,
    breakdown: {
      activeAds:            activeAds.length,
      avgDaysRunning:       avgDays,
      dominantFormat,
      impressionRange:      impressionLabel,
      cpmUsed:              [Math.round(cpmAdjMin), Math.round(cpmAdjMax)],
      estimatedImpressions: [Math.round(estImpMin), Math.round(estImpMax)],
    },
  };
}

function fmtRange(range: [number, number], prefix = "R$ "): string {
  return `${prefix}${range[0].toFixed(2).replace(".", ",")} — ${prefix}${range[1].toFixed(2).replace(".", ",")}`;
}
// Cascata de modelos — evita previews expirados/inválidos em produção
const GEMINI_MODELS = [
  "gemini-2.5-flash-lite",   // 🥇 primary — 1.000 RPD/projeto, mais leve
  "gemini-2.5-flash",        // 🥈 fallback — 250 RPD/projeto, mais capaz
  // gemini-2.0-flash removido — quota separada causa erros frequentes
  // gemini-2.5-pro removido — pago, não usar no free tier
];
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

// ── Toggle LLM Principal — controlado pelo painel Admin ──────────────────────
// "on"  = Gemini (melhor qualidade)
// "off" = Groq/Llama (fallback gratuito)
// ─────────────────────────────────────────────────────────────────────────────
// REGRAS DE COPY POR SEGMENTO — usadas no Groq e no motor híbrido
// ─────────────────────────────────────────────────────────────────────────────
interface SegmentRule {
  ctaLeads:   string[];
  ctaSales:   string[];
  copyHook:   string;
  forbidden:  string[];
  compliance: string;
  nicheKeys:  string[];
}

export const SEGMENT_COPY_RULES: Record<string, SegmentRule> = {
  imoveis_venda: {
    ctaLeads:   ["Agendar visita", "Quero saber as condições", "Falar com corretor", "Ver o imóvel", "Solicitar proposta"],
    ctaSales:   ["Garantir minha unidade", "Ver condição especial", "Falar agora", "Quero reservar"],
    copyHook:   "dor de não ter o imóvel ideal / sonho de ter imóvel próprio",
    forbidden:  ["guia grátis", "ebook", "baixar", "download", "material gratuito", "curso", "aula"],
    compliance: "Sem claims de valorização garantida. Sem 'melhor preço' sem comprovação.",
    nicheKeys:  ["imob", "corretor", "corretag", "imóvel", "imovel", "apartamento", "casa", "terreno", "lote"],
  },
  imoveis_locacao: {
    ctaLeads:   ["Ver disponibilidade", "Agendar visita", "Consultar valores", "Quero alugar"],
    ctaSales:   ["Garantir meu imóvel", "Fazer proposta", "Reservar agora"],
    copyHook:   "disponibilidade imediata / facilidade de mudança / localização ideal",
    forbidden:  ["guia grátis", "ebook", "baixar", "download", "comprar", "financiar"],
    compliance: "Não discriminar por raça, família, religião. Fotos reais do imóvel.",
    nicheKeys:  ["locação", "locacao", "aluguel", "alugar", "alugando", "locar", "locando", "temporada", "airbnb"],
  },
  ecommerce: {
    ctaLeads:   ["Cadastrar e ganhar desconto", "Quero receber ofertas", "Entrar na lista VIP"],
    ctaSales:   ["Comprar agora", "Ver oferta", "Garantir com desconto", "Comprar com frete grátis", "Aproveitar"],
    copyHook:   "produto + preço + frete grátis + prazo de entrega rápido",
    forbidden:  ["agendar visita", "falar com corretor", "avaliação gratuita", "guia"],
    compliance: "Preço exato. Desconto real. Fotos reais do produto.",
    nicheKeys:  ["ecommerce", "loja", "produto", "varejo", "e-commerce", "shopify"],
  },
  servicos_locais: {
    ctaLeads:   ["Agendar agora", "Ligar agora", "Ver horários disponíveis", "Reservar meu horário", "Quero marcar"],
    ctaSales:   ["Contratar serviço", "Solicitar orçamento", "Falar no WhatsApp"],
    copyHook:   "localização próxima + horário disponível + benefício da primeira visita",
    forbidden:  ["comprar online", "frete grátis", "entrega", "baixar guia", "ebook"],
    compliance: "Fotos reais do estabelecimento. Horários corretos. Preços reais.",
    nicheKeys:  ["serviço", "local", "clínica", "salão", "oficina", "consultório", "studio"],
  },
  infoprodutos: {
    ctaLeads:   ["Quero minha vaga gratuita", "Acessar aula grátis", "Entrar para a lista VIP", "Baixar agora", "Acessar material grátis"],
    ctaSales:   ["Garantir minha vaga", "Quero me inscrever", "Acessar agora com desconto", "Quero o curso"],
    copyHook:   "transformação prometida + prova social + baixo atrito para começar",
    forbidden:  ["agendar visita", "falar com corretor", "entrega em 2 dias", "frete grátis"],
    compliance: "Sem promessas de ganho específico. 'Resultados variam' obrigatório.",
    nicheKeys:  ["curso", "info", "ead", "mentoria", "ebook", "digital", "online", "treinamento"],
  },
  saude_estetica: {
    ctaLeads:   ["Agendar avaliação gratuita", "Quero minha avaliação", "Falar com especialista", "Marcar consulta"],
    ctaSales:   ["Agendar procedimento", "Solicitar proposta", "Ver disponibilidade"],
    copyHook:   "autoestima + bem-estar + resultados sem claims médicos proibidos",
    forbidden:  ["cura", "elimina", "trata", "guia", "ebook", "baixar", "before/after", "antes/depois"],
    compliance: "PROIBIDO: before/after, claims médicos, exposição de corpo. Use 'pode ajudar', 'favorece'.",
    nicheKeys:  ["saúde", "saude", "estética", "estetica", "clínica", "clinica", "procedimento", "beleza"],
  },
  alimentacao: {
    ctaLeads:   ["Ver cardápio", "Pedir no WhatsApp"],
    ctaSales:   ["Pedir agora", "Fazer meu pedido", "Pedir delivery", "Pedir com desconto"],
    copyHook:   "foto apetitosa + velocidade de entrega + preço especial do dia",
    forbidden:  ["agendar visita", "guia grátis", "ebook", "curso", "avaliação"],
    compliance: "Foto real do produto. Preço exato. Álcool: configurar restrição de idade.",
    nicheKeys:  ["restaurante", "alimentação", "alimentacao", "alimentício", "alimenticio", "alimentar", "delivery", "lanche", "comida", "gastronomia", "bar", "culinária", "culinaria", "pizza", "pizzaria", "confeiteiro", "confeiteira", "doce", "doceria", "docinho", "padaria", "confeitaria", "bolo", "brigadeiro", "sobremesa", "salgado", "encomendas", "presentes", "cafeteria", "hamburgueria"],
  },
  moda_varejo: {
    ctaLeads:   ["Ver nova coleção", "Cadastrar para receber novidades"],
    ctaSales:   ["Comprar agora", "Ver coleção", "Garantir o meu", "Aproveitar oferta", "Comprar com frete grátis"],
    copyHook:   "estilo + ocasião + preço com frete grátis + estoque limitado",
    forbidden:  ["agendar visita", "avaliação gratuita", "guia", "curso", "ebook"],
    compliance: "Fotos reais. Preço exato. Sem discriminação de tamanho/corpo.",
    nicheKeys:  ["moda", "roupa", "vestuário", "vestuario", "calçado", "calcado", "acessório"],
  },
  b2b: {
    ctaLeads:   ["Solicitar demo gratuita", "Falar com especialista", "Ver case de sucesso", "Calcular meu ROI", "Agendar reunião"],
    ctaSales:   ["Contratar agora", "Solicitar proposta", "Iniciar período de teste"],
    copyHook:   "ROI específico + problema que resolve + credibilidade com número de clientes",
    forbidden:  ["comprar agora", "frete grátis", "entrega rápida", "guia para iniciantes"],
    compliance: "Sem promessas de resultado garantido. Use 'pode', 'ajuda a', 'contribui para'.",
    nicheKeys:  ["b2b", "empresa", "saas", "software", "tecnologia", "gestão", "gestao", "corporativo"],
  },
  financeiro: {
    ctaLeads:   ["Falar com especialista", "Solicitar análise", "Receber orientação", "Entender o método", "Tirar dúvidas"],
    ctaSales:   ["Conhecer o método", "Solicitar proposta", "Falar com consultor"],
    copyHook:   "educação financeira + clareza + próximo passo sem promessa de ganho",
    forbidden:  ["renda garantida", "retorno garantido", "lucro garantido", "multiplicar dinheiro", "fique rico", "sem risco", "ganho certo", "patrimônio garantido"],
    compliance: "Sem promessas de retorno, lucro, renda, enriquecimento ou investimento sem risco. Use linguagem educativa e deixe claro que resultados dependem do perfil e das decisões do cliente.",
    nicheKeys:  ["financeiro", "finanças", "financas", "educação financeira", "educacao financeira", "investimento", "investimentos", "investidor", "dinheiro", "patrimônio", "patrimonio", "renda", "planejamento financeiro", "consultoria financeira", "mercado financeiro", "método 10x", "metodo 10x"],
  },


  veiculos: {
    ctaLeads:   ["Agendar visita", "Falar com vendedor", "Simular financiamento", "Ver estoque", "Solicitar proposta"],
    ctaSales:   ["Comprar agora", "Fechar negócio", "Garantir meu carro", "Aproveitar oferta"],
    copyHook:   "condição do veículo + preço + financiamento facilitado + garantia",
    forbidden:  ["agendar consulta", "aula grátis", "download", "ebook", "curso"],
    compliance: "Fotos reais do veículo. Preço exato. Sem promessas de lucro ou valorização.",
    nicheKeys:  ["carro", "automóvel", "automovel", "veículo", "veiculo", "moto", "caminhão", "caminhao", "frota", "seminovo", "0km", "concessionária", "concessionaria", "revenda", "mecânica", "mecanica", "autoelétrica", "autoeletrica", "funilaria", "pintura", "pneu", "oficina mecânica", "auto peças", "autopeças", "carros usados"],
  },

  construcao: {
    ctaLeads:   ["Fazer orçamento", "Consultar preço", "Falar com especialista", "Solicitar visita técnica", "Ver catálogo"],
    ctaSales:   ["Comprar agora", "Fechar pedido", "Garantir entrega", "Aproveitar condição"],
    copyHook:   "qualidade do material + preço justo + entrega rápida + atendimento técnico",
    forbidden:  ["agendar consulta", "aula grátis", "download", "ebook", "curso", "avaliação gratuita"],
    compliance: "Fotos reais dos produtos. Preço exato. Especificações técnicas corretas.",
    nicheKeys:  ["construção", "construcao", "material", "obra", "cimento", "tijolo", "telha", "madeira", "ferragem", "elétrica", "eletrica", "hidráulica", "hidraulica", "acabamento", "revestimento", "piso", "porcelanato", "tinta", "ferramenta", "depot", "home center", "reforma", "pedreiro", "arquiteto", "engenheiro", "construtora", "gesso", "drywall", "azulejo", "cerâmica", "ceramica"],
  },

  educacao: {
    ctaLeads:   ["Agendar visita", "Saber mais sobre o curso", "Falar com coordenador", "Solicitar informações", "Ver grade curricular"],
    ctaSales:   ["Matricular agora", "Garantir minha vaga", "Aproveitar turma", "Fazer matrícula"],
    copyHook:   "metodologia diferenciada + corpo docente qualificado + resultados de alunos + infraestrutura",
    forbidden:  ["comprar agora", "frete grátis", "entrega rápida", "desconto relâmpago"],
    compliance: "Sem promessas de aprovação garantida. Use 'pode ajudar', 'contribui para'.",
    nicheKeys:  ["escola", "faculdade", "universidade", "curso presencial", "aula particular", "reforço", "reforco", "idioma", "inglês", "ingles", "espanhol", "preparatório", "preparatorio", "enem", "vestibular", "colegio", "colégio", "berçário", "bercario", "creche", "ensino", "educação", "educacao", "professor particular", "tutor", "intercâmbio", "intercambio"],
  },

  eventos: {
    ctaLeads:   ["Agendar visita", "Ver portfolio", "Solicitar orçamento", "Conhecer pacotes", "Falar com cerimonialista"],
    ctaSales:   ["Contratar agora", "Garantir minha data", "Fechar pacote", "Reservar serviço"],
    copyHook:   "experiência única + personalização + portfolio de eventos + depoimentos de clientes",
    forbidden:  ["comprar agora", "frete grátis", "entrega rápida", "desconto relâmpago", "só hoje"],
    compliance: "Fotos reais de eventos realizados. Preço do pacote claro. Sem promessas irreais.",
    nicheKeys:  ["festa", "casamento", "debutante", "aniversário", "aniversario", "evento", "buffet", "decoração", "decoracao", "dj", "som", "iluminação", "iluminacao", "cerimonial", "fotografia", "filmagem", "noiva", "noivo", "festa de 15", "festa infantil", "chá de bebê", "chá de cozinha", "formatura"],
  },

  turismo: {
    ctaLeads:   ["Reservar agora", "Ver disponibilidade", "Falar com consultor", "Solicitar pacote", "Ver fotos do local"],
    ctaSales:   ["Reservar agora", "Garantir minha reserva", "Aproveitar temporada", "Fechar pacote"],
    copyHook:   "experiência única + localização privilegiada + diferenciais do local + avaliações de hóspedes",
    forbidden:  ["comprar agora", "agendar consulta", "download", "ebook", "curso"],
    compliance: "Fotos reais do local. Preço da diária claro. Disponibilidade atualizada.",
    nicheKeys:  ["hotel", "pousada", "hostel", "turismo", "viagem", "passeio", "tour", "resort", "agência de viagens", "agencia de viagens", "pacote turístico", "pacote turistico", "hospedagem", "quarto", "diária", "diaria", "praia", "montanha", "serra", "cachoeira", "ecoturismo", "cruzeiro"],
  },

  pet: {
    ctaLeads:   ["Agendar banho e tosa", "Falar com veterinário", "Ver produtos", "Solicitar adestramento", "Agendar consulta"],
    ctaSales:   ["Comprar agora", "Agendar serviço", "Garantir meu horário", "Aproveitar pacote"],
    copyHook:   "bem-estar do pet + qualidade do serviço + ambiente seguro + produtos especializados",
    forbidden:  ["aula grátis", "download", "ebook", "curso", "guia para iniciantes"],
    compliance: "Fotos reais do ambiente. Serviços descritos com clareza. Sem promessas médicas.",
    nicheKeys:  ["pet", "animal", "cachorro", "gato", "veterinário", "veterinario", "petshop", "ração", "racao", "adestramento", "banho e tosa", "clínica veterinária", "clinica veterinaria", "cuidado animal", "hotel para cachorro", "creche canina", "passeador de cães"],
  },
};

// Detecta segmento pelo nicho (usado quando segment não é passado explicitamente)
export function detectSegmentFromNiche(niche: string): string {
  if (!niche) return "outro";
  const realEstate = detectRealEstateSegment(niche);
  if (realEstate) return realEstate;
  const n = niche.toLowerCase();
  const entries: Array<[string, string[]]> = Object.entries(SEGMENT_COPY_RULES).map(
    ([seg, rules]) => [seg, rules.nicheKeys],
  );
  return pickMostSpecificSegmentMatch(n, entries) ?? "outro";
}

function resolveSegmentFromCampaignContext(...parts: Array<unknown>): string {
  const explicit = String(parts[0] || "").trim();
  if (explicit && SEGMENT_COPY_RULES[explicit]) return explicit;
  const text = parts
    .filter(Boolean)
    .map((part) => String(part))
    .join(" ");
  return detectSegmentFromNiche(text);
}

// Segmento inicial da geração: perfil do cliente primeiro, texto livre depois.
// Achado real (campanha Shadia Hasan, out/2026): o extraContext é briefing
// livre e costuma trazer direção de arte. "fotografia editorial" batia na
// nicheKey "fotografia" de eventos (chave mais longa vence em
// pickMostSpecificSegmentMatch) e a campanha de autoconhecimento virava
// "eventos": a auditoria cobrava "festa/evento" na copy e todos os criativos
// caíam em campaign_segment_conflict. Texto livre só decide o segmento
// quando o perfil não identifica nenhum (fallback antigo preservado).
export function resolveInitialCampaignSegment(
  explicitSegment: unknown,
  clientProfile: { niche?: unknown; productService?: unknown; productName?: unknown } | null | undefined,
  extraContext?: unknown,
  campaignName?: unknown,
): string {
  const profileParts = [clientProfile?.niche, clientProfile?.productService, clientProfile?.productName];
  const fromProfile = resolveSegmentFromCampaignContext(explicitSegment, ...profileParts);
  if (fromProfile !== "outro") return fromProfile;
  const fromAll = resolveSegmentFromCampaignContext(explicitSegment, ...profileParts, extraContext, campaignName);
  if (fromAll !== "outro") return fromAll;
  // Auditoria 23/11 (F2): medico, dermatologista, psicologa, incorporadora e
  // similares caiam em "outro" por falta de acento/palavra-chave no campo nicho.
  const inferido = inferirSegmento({
    niche: clientProfile?.niche, productService: clientProfile?.productService, productName: clientProfile?.productName,
    extraContext, name: campaignName,
  });
  return inferido.segment !== "outro" && SEGMENT_COPY_RULES[inferido.segment] ? inferido.segment : "outro";
}

type SegmentAlignmentRule = {
  requiredAny: RegExp[];
  foreignTerms: RegExp[];
  fallbackCta: string;
};

const SEGMENT_ALIGNMENT_RULES: Record<string, SegmentAlignmentRule> = {
  alimentacao: {
    requiredAny: [
      /\b(card[aá]pio|pedido|pedir|delivery|whatsapp)\b/i,
      /\b(comida|sabor|doce|brigadeiro|sobremesa|confeitaria|bolo|salgado|caixa|encomenda)\b/i,
    ],
    foreignTerms: [
      /\b(im[oó]vel|apartamento|cobertura|triplex|su[ií]te|mobiliad|loca[cç][aã]o|corretor|visita)\b/i,
      /\b(treino|academia|muscula[cç][aã]o|aula experimental|personal)\b/i,
      /\b(curso|mentoria|aula gr[aá]tis|certifica[cç][aã]o)\b/i,
    ],
    fallbackCta: "Pedir no WhatsApp",
  },
  servicos_locais: {
    requiredAny: [/\b(agendar|marcar|or[cç]amento|hor[aá]rio|whatsapp|atendimento|servi[cç]o)\b/i],
    foreignTerms: [/\b(frete gr[aá]tis|carrinho|checkout|unidade imobili[aá]ria|su[ií]te)\b/i],
    fallbackCta: "Solicitar orçamento",
  },
  imoveis_venda: {
    requiredAny: [/\b(im[oó]vel|apartamento|casa|cobertura|terreno|empreendimento|unidade|visita|corretor)\b/i],
    foreignTerms: [/\b(card[aá]pio|pedido|delivery|brigadeiro|treino|academia|curso|aula gr[aá]tis)\b/i],
    fallbackCta: "Falar com corretor",
  },
  imoveis_locacao: {
    requiredAny: [/\b(im[oó]vel|apartamento|casa|cobertura|aluguel|loca[cç][aã]o|disponibilidade|visita)\b/i],
    foreignTerms: [/\b(card[aá]pio|pedido|delivery|brigadeiro|treino|academia|curso|aula gr[aá]tis)\b/i],
    fallbackCta: "Agendar visita",
  },
  saude_estetica: {
    requiredAny: [/\b(avalia[cç][aã]o|consulta|tratamento|procedimento|cl[ií]nica|especialista|agendar)\b/i],
    foreignTerms: [/\b(card[aá]pio|delivery|brigadeiro|corretor|su[ií]te|frete gr[aá]tis)\b/i],
    fallbackCta: "Agendar avaliação",
  },
  infoprodutos: {
    requiredAny: [/\b(curso|aula|treinamento|mentoria|inscri[cç][aã]o|material|vaga|aprender)\b/i],
    foreignTerms: [/\b(card[aá]pio|delivery|brigadeiro|corretor|su[ií]te|frete gr[aá]tis)\b/i],
    fallbackCta: "Quero me inscrever",
  },
  ecommerce: {
    requiredAny: [/\b(produto|comprar|oferta|cole[cç][aã]o|pedido|frete|loja|entrega)\b/i],
    foreignTerms: [/\b(corretor|visita ao im[oó]vel|aula experimental|consulta cl[ií]nica)\b/i],
    fallbackCta: "Ver oferta",
  },
  moda_varejo: {
    requiredAny: [/\b(cole[cç][aã]o|look|estilo|pe[cç]a|roupa|cal[cç]ado|acess[oó]rio|loja|comprar)\b/i],
    foreignTerms: [/\b(corretor|su[ií]te|brigadeiro|card[aá]pio|treino|consulta cl[ií]nica)\b/i],
    fallbackCta: "Ver coleção",
  },
  b2b: {
    requiredAny: [/\b(empresa|neg[oó]cio|opera[cç][aã]o|equipe|gest[aã]o|demo|especialista|proposta)\b/i],
    foreignTerms: [/\b(card[aá]pio|brigadeiro|su[ií]te|agendar visita|frete gr[aá]tis|petshop)\b/i],
    fallbackCta: "Falar com especialista",
  },
  financeiro: {
    requiredAny: [/\b(financeir|finan[cç]as|dinheiro|investiment|planejamento|m[eé]todo|orienta[cç][aã]o|an[aá]lise|consultor|especialista)\b/i],
    foreignTerms: [
      /\b(card[aá]pio|brigadeiro|docinho|delivery|pedido|frete gr[aá]tis)\b/i,
      /\b(im[oó]vel|apartamento|cobertura|su[ií]te|aluguel|loca[cç][aã]o|corretor|visita)\b/i,
      /\b(treino|academia|muscula[cç][aã]o|petshop|banho e tosa)\b/i,
    ],
    fallbackCta: "Receber orientação",
  },
  veiculos: {
    requiredAny: [/\b(ve[ií]culo|carro|moto|seminovo|0km|financiamento|vendedor|estoque|oficina|revis[aã]o)\b/i],
    foreignTerms: [/\b(card[aá]pio|brigadeiro|su[ií]te|consulta cl[ií]nica|aula gr[aá]tis)\b/i],
    fallbackCta: "Falar com vendedor",
  },
  construcao: {
    requiredAny: [/\b(obra|constru[cç][aã]o|material|reforma|or[cç]amento|estoque|entrega|t[eé]cnico|cat[aá]logo)\b/i],
    foreignTerms: [/\b(card[aá]pio|brigadeiro|corretor|su[ií]te|treino|consulta cl[ií]nica)\b/i],
    fallbackCta: "Fazer orçamento",
  },
  educacao: {
    requiredAny: [/\b(educa[cç][aã]o|curso|aula|matr[ií]cula|ensino|metodologia|coordenador|turma|aprender)\b/i],
    foreignTerms: [/\b(card[aá]pio|brigadeiro|corretor|su[ií]te|frete gr[aá]tis|banho e tosa)\b/i],
    fallbackCta: "Saber mais",
  },
  eventos: {
    requiredAny: [/\b(evento|festa|casamento|buffet|decora[cç][aã]o|data|pacote|cerimonial|or[cç]amento)\b/i],
    foreignTerms: [/\b(corretor|su[ií]te|treino|consulta cl[ií]nica|frete gr[aá]tis|investimento garantido)\b/i],
    fallbackCta: "Solicitar orçamento",
  },
  turismo: {
    requiredAny: [/\b(turismo|viagem|hotel|pousada|reserva|hospedagem|di[aá]ria|pacote|disponibilidade)\b/i],
    foreignTerms: [/\b(card[aá]pio|brigadeiro|corretor|su[ií]te|treino|consulta cl[ií]nica)\b/i],
    fallbackCta: "Ver disponibilidade",
  },
  pet: {
    requiredAny: [/\b(pet|animal|cachorro|gato|veterin[aá]rio|banho e tosa|petshop|ra[cç][aã]o|consulta)\b/i],
    foreignTerms: [/\b(card[aá]pio|brigadeiro|corretor|su[ií]te|aula gr[aá]tis|investimento)\b/i],
    fallbackCta: "Agendar atendimento",
  },
};

/** Plurais regulares do portugues -> singular, palavra a palavra ("aulas" -> "aula", "inscricoes" -> "inscricao", "materiais" -> "material"). Aproximado de proposito: so serve para casar regras escritas no singular. */
export function singularizarPlurais(texto: string): string {
  return String(texto || "").replace(/[A-Za-zÀ-ÿ]{3,}/g, (w) => {
    if (/[õo]es$/i.test(w)) return w.replace(/[õo]es$/i, (m) => (m[0] === "õ" ? "ão" : m[0] === "Õ" ? "ÃO" : "ao"));
    if (/[ãa]es$/i.test(w)) return w.replace(/es$/i, "");
    if (/ais$/i.test(w)) return w.replace(/is$/i, "l");
    if (/eis$/i.test(w)) return w.replace(/is$/i, "l");
    if (/(r|z)es$/i.test(w)) return w.replace(/es$/i, "");
    if (/[aeiou]s$/i.test(w) && !/ss$/i.test(w)) return w.slice(0, -1);
    return w;
  });
}

/**
 * Separa os criativos que tem conflito de fato dos limpos, pelo indice no campo
 * do conflito ("creatives[1].script", "creatives.1.segmentAlignmentIssues").
 * Conflito sem indice (campo da campanha) vai em `semIndice` e bloqueia tudo.
 */
export function separarCriativosComConflito<T>(lista: T[], conflitos: Array<{ field: string; reason: string }>): { limpos: T[]; descartados: Array<{ index: number; motivos: string[] }>; semIndice: string[] } {
  const porIndice = new Map<number, Set<string>>();
  const semIndice: string[] = [];
  for (const c of conflitos) {
    const m = String(c.field || "").match(/^creatives(?:\[(\d+)\]|\.(\d+))/);
    const motivo = String(c.reason || "").replace(/_R\$.*$/, "").replace(/[^a-z_]/gi, "");
    if (!m) { semIndice.push(c.field); continue; }
    const i = Number(m[1] ?? m[2]);
    if (!porIndice.has(i)) porIndice.set(i, new Set());
    porIndice.get(i)!.add(motivo);
  }
  const limpos = lista.filter((_, i) => !porIndice.has(i));
  const descartados = [...porIndice.entries()].sort((a, b) => a[0] - b[0]).map(([index, motivos]) => ({ index, motivos: [...motivos] }));
  return { limpos, descartados, semIndice };
}

export function auditCreativeSegmentAlignment(creative: any, segment: string): string[] {
  const rule = SEGMENT_ALIGNMENT_RULES[segment];
  if (!rule) return [];
  const text = [
    creative?.headline,
    creative?.description,
    creative?.shortDescription,
    creative?.copy,
    creative?.bodyText,
    creative?.hook,
    creative?.pain,
    creative?.solution,
    creative?.cta,
  ].filter(Boolean).join(" ");
  const issues: string[] = [];
  // As regras listam a palavra no singular ("aula", "curso", "evento"); a copy
  // costuma usar o plural ("24 aulas"). Achado real (Shadia, 24/11): criativo
  // de curso com "aulas" foi marcado "sem sinais do segmento infoprodutos".
  const textoNoSingular = singularizarPlurais(text);
  if (!rule.requiredAny.some((re) => re.test(text) || re.test(textoNoSingular))) {
    issues.push(`Criativo sem sinais claros do segmento ${segment}`);
  }
  const foreignHits = rule.foreignTerms
    .filter((re) => re.test(text))
    .map((re) => String(re));
  if (foreignHits.length) {
    issues.push(`Criativo parece misturar termos de outro segmento: ${foreignHits.join(", ")}`);
  }
  return issues;
}

// ─────────────────────────────────────────────────────────────────────────────
// INFERÊNCIA DE TIPO DE OFERTA — determinística (regex de alto sinal)
// A variável de maior impacto na segmentação: dela decorrem CTA, vocabulário
// proibido e hook. Resolve a mistura mais cara (venda↔aluguel) vista em produção.
// NÃO plugado no fluxo ainda — função isolada, validada por casos-teste abaixo.
// ─────────────────────────────────────────────────────────────────────────────
export type OfferType =
  | "locacao" | "venda" | "lancamento" | "temporada" | "leilao"
  | "servico" | "produto" | "consulta" | "delivery" | "curso"
  | "desconhecido";

export interface OfferInference {
  offerType:  OfferType;
  confidence: "alta" | "media" | "baixa";
  matched:    string[];   // sinais que dispararam (rastreabilidade)
}

// Regras por prioridade — a primeira com sinal forte vence.
// Cada regra: [tipo, regex, peso]. Peso "alto" → confiança alta se sozinho.
const OFFER_SIGNALS: Array<{ type: OfferType; re: RegExp; strong: boolean; label: string }> = [
  // ── Imobiliário ──
  { type: "locacao",    re: /\bR\$\s?[\d.,]+\s?\/\s?m[êe]s\b/i,           strong: true,  label: "preço/mês" },
  { type: "locacao",    re: /\b(aluguel|aluga(r|-se)?|loca[çc][ãa]o|locar)\b/i, strong: true,  label: "aluguel/locação" },
  { type: "temporada",  re: /\b(temporada|di[áa]ria|airbnb|por noite|fim de semana)\b/i, strong: true, label: "temporada" },
  { type: "lancamento", re: /\b(lan[çc]amento|na planta|pr[ée]-lan[çc]amento|breve lan[çc]amento|stand de vendas)\b/i, strong: true, label: "lançamento" },
  { type: "leilao",     re: /\b(leil[ãa]o|arremat|hasta p[úu]blica)\b/i,       strong: true,  label: "leilão" },
  { type: "venda",      re: /\b(entrada facilitada|financiamento|financi(ar|ado)|à vista|parcelamento|minha casa minha vida|mcmv|escritura|à venda|vende-se|comprar? (seu|sua|o|a) (im[óo]vel|casa|apartamento))\b/i, strong: true, label: "venda/financiamento" },
  // ── Serviços / saúde ──
  { type: "consulta",   re: /\b(agende sua (consulta|avalia[çc][ãa]o)|marcar consulta|primeira consulta|avalia[çc][ãa]o gratuita)\b/i, strong: true, label: "consulta/avaliação" },
  { type: "servico",    re: /\b(agende|agendar|or[çc]amento|marcar hor[áa]rio|atendimento|contrat(e|ar) (o|nosso)? servi[çc]o)\b/i, strong: false, label: "agendamento/serviço" },
  // ── Alimentação ──
  { type: "delivery",   re: /\b(delivery|pe[çc]a (agora|j[áa]|no whats)|entrega r[áa]pida|card[áa]pio|ifood)\b/i, strong: true, label: "delivery" },
  // ── Educação ──
  { type: "curso",      re: /\b(curso|matr[íi]cul|inscri[çc][ãa]o|aula gratuita|mentoria|workshop|p[óo]s-gradua[çc][ãa]o|ead|turma)\b/i, strong: true, label: "curso/educação" },
  // ── E-commerce / produto ──
  { type: "produto",    re: /\b(comprar? agora|frete gr[áa]tis|adicione ao carrinho|em at[ée] \d+x|cupom|promo[çc][ãa]o|liquida[çc][ãa]o|estoque limitado)\b/i, strong: false, label: "produto/e-commerce" },
];

export function inferOfferType(text: string, segment?: string): OfferInference {
  const t = (text || "").toLowerCase();
  if (!t.trim()) return { offerType: "desconhecido", confidence: "baixa", matched: [] };

  const hits: Array<{ type: OfferType; strong: boolean; label: string }> = [];
  for (const sig of OFFER_SIGNALS) {
    if (sig.re.test(t)) hits.push({ type: sig.type, strong: sig.strong, label: sig.label });
  }

  if (hits.length === 0) {
    return { offerType: "desconhecido", confidence: "baixa", matched: [] };
  }

  // Conta por tipo, priorizando sinais fortes
  const byType = new Map<OfferType, { score: number; labels: string[] }>();
  for (const h of hits) {
    const entry = byType.get(h.type) || { score: 0, labels: [] };
    entry.score += h.strong ? 2 : 1;
    entry.labels.push(h.label);
    byType.set(h.type, entry);
  }

  // Escolhe o tipo de maior score
  let best: OfferType = "desconhecido";
  let bestScore = 0;
  let bestLabels: string[] = [];
  for (const [type, { score, labels }] of byType.entries()) {
    if (score > bestScore) { best = type; bestScore = score; bestLabels = labels; }
  }

  // Confiança: alta se sinal forte único ou score dominante; média se há competição
  const distinctTypes = byType.size;
  const hasStrong = hits.some(h => h.type === best && h.strong);
  let confidence: OfferInference["confidence"];
  if (hasStrong && distinctTypes === 1) confidence = "alta";
  else if (hasStrong && bestScore >= 4) confidence = "alta";
  else if (hasStrong || bestScore >= 2) confidence = "media";
  else confidence = "baixa";

  // Conflito venda↔locação no mesmo texto → rebaixa confiança (ambíguo)
  const mentionsBuy = /\b(compra|comprar|adquirir)\b/i.test(t);
  const mentionsRent = byType.has("locacao") || byType.has("temporada");
  if ((byType.has("venda") || mentionsBuy) && mentionsRent) {
    confidence = "baixa";
  }

  return { offerType: best, confidence, matched: [...new Set(bestLabels)] };
}

// Gera instrução de CTA para o Groq/motor híbrido
export function getSegmentInstruction(
  segment: string,
  niche: string,
  objective: string,
  // Fatos confirmados do rascunho. Sem eles, CTAs que prometem gratuidade,
  // desconto ou urgencia sao descartados (padrao seguro).
  offer: { confirmedClaimsRaw: string; price?: string } = { confirmedClaimsRaw: "" },
): string {
  const seg = segment && SEGMENT_COPY_RULES[segment]
    ? segment
    : detectSegmentFromNiche(niche);
  const rules = SEGMENT_COPY_RULES[seg];
  if (!rules) return "";

  const ctas = ctasSemPromessaNaoConfirmada(objective === "sales" ? rules.ctaSales : rules.ctaLeads, offer);
  const forbidden = rules.forbidden.slice(0, 4).join(", ");

  // Usa promptContext do shared/segmentConfig se disponível (mais detalhado)
  // Fallback para regras locais caso import falhe
  let promptCtx = "";
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const shared = require("../../shared/segmentConfig");
    const def = shared.SEGMENT_CONFIG[seg];
    if (def?.detection?.promptContext) {
      promptCtx = def.detection.promptContext;
    }
  } catch { /* usa fallback abaixo */ }

  if (promptCtx) {
    const lines = [
      promptCtx,
      "CTAs PARA USAR: " + ctas.slice(0, 3).join(" | "),
      "PALAVRAS PROIBIDAS: " + forbidden,
      REGRA_OFERTA_PARA_PROMPT,
    ];
    return "\n" + lines.join("\n");
  }

  // Fallback — regras locais SEGMENT_COPY_RULES
  const lines = [
    "REGRAS DO SEGMENTO (" + seg + "):",
    "CTAs OBRIGATÓRIOS: " + ctas.slice(0, 3).join(" | "),
    "PROIBIDO usar: " + forbidden,
    "HOOK: foque em " + rules.copyHook,
    "COMPLIANCE: " + rules.compliance,
    REGRA_OFERTA_PARA_PROMPT,
  ];
  return "\n" + lines.join("\n");
}


let _llmMode: "on" | "off" = "on";  // padrão: Gemini ligado

export function getLLMMode(): "on" | "off" { return _llmMode; }
export function setLLMMode(mode: "on" | "off") {
  _llmMode = mode;
  log.info("ai", `🔀 MECPro AI: ${mode === "on" ? "🟢 IA Categoria A ativada" : "🟡 IA Categoria B ativada"}`);
}

// Carrega configuração salva no banco na inicialização
export async function loadLLMModeFromDB() {
  try {
    const { getAdminSettings } = await import("./_core/../db.js");
    const settings = await getAdminSettings();
    if (settings["llm_mode"] === "off") {
      _llmMode = "off";
      log.info("ai", "MECPro AI: Categoria B carregada do banco");
    } else {
      log.info("ai", "MECPro AI: Categoria A carregada do banco");
    }
  } catch {
    log.info("ai", "MECPro AI: usando padrão (Categoria A)");
  }
}

// ── Toggle de Engine de Copy — controlado pelo painel Admin ─────────────────
// "gemini"  = Gemini 2.5 Flash (qualidade máxima, default)
// "groq"    = Groq/Llama 3.3 70B puro (mais criativo/direto, sem filtros Gemini)
// "ml_first"= ML learning_base domina o prompt (mais baseado em dados históricos)
let _copyEngine: "gemini" | "groq" | "ml_first" = "gemini";

export function getCopyEngine() { return _copyEngine; }
export function setCopyEngine(mode: "gemini" | "groq" | "ml_first") {
  _copyEngine = mode;
  const labels = { gemini: "🟢 Gemini (qualidade máxima)", groq: "🟡 Groq/Llama (direto e criativo)", ml_first: "🔵 ML-First (dados históricos)" };
  log.info("ai", `✍️ Copy Engine: ${labels[mode]}`);
}

// Carrega copy_engine do banco na inicialização
export async function loadCopyEngineFromDB() {
  try {
    const { getAdminSettings } = await import("./_core/../db.js");
    const settings = await getAdminSettings();
    const saved = settings["copy_engine"];
    if (saved === "groq" || saved === "ml_first") {
      _copyEngine = saved;
    }
    const labels: Record<string, string> = {
      gemini:   "🟢 Gemini",
      groq:     "🟡 Groq/Llama",
      ml_first: "🔵 ML-First",
    };
    log.info("ai", `[BOOT] Copy Engine ativo: ${labels[_copyEngine] || _copyEngine}`);
  } catch {
    log.info("ai", "[BOOT] Copy Engine: padrão (gemini)");
  }
}

// ── MECPro AI Service (Python/Groq) — motor externo gratuito ──
const MECPRO_AI_URL = process.env.MECPRO_AI_URL?.replace(/\/$/, "");

// Flag: HF Space confirma que DNS do Facebook está bloqueado naquele ambiente
// Setado automaticamente quando /scrape-ads-library retorna source="dns_blocked_hf"
// Reseta a cada 30 minutos para tentar novamente
let _hfDnsBlocked   = false;
let _hfDnsBlockedAt = 0;
const HF_DNS_RESET_MS = 30 * 60 * 1000;

function isHfDnsBlocked(): boolean {
  if (!_hfDnsBlocked) return false;
  if (Date.now() - _hfDnsBlockedAt > HF_DNS_RESET_MS) {
    _hfDnsBlocked = false;
    log.info("ai", "HF DNS block reset — tentando novamente após 30min");
    return false;
  }
  return true;
}

// ── Circuit Breaker para Meta Ads Library API ────────────────────────────────
// Quando Meta retorna code=10 (sem permissão), não faz sentido continuar tentando
// na mesma sessão. O CB abre e vai direto pro fallback por 60 minutos.
const _metaCB = {
  failures:      0,
  state:         "CLOSED" as "CLOSED" | "OPEN" | "HALF_OPEN",
  openedAt:      0,
  THRESHOLD:     2,          // abre após 2 falhas de keyword search por permissão
  RESET_MS:      30 * 60 * 1000, // 30min (era 60min — reduzido para retentar mais cedo)
  // Nota: o CB só bloqueia busca por keyword/nome (que requer Ads Library permission)
  // Busca por pageId via ads_archive ainda é tentada mesmo com CB aberto
};

function metaCBisOpen(): boolean {
  if (_metaCB.state === "CLOSED") return false;
  if (_metaCB.state === "OPEN") {
    if (Date.now() - _metaCB.openedAt > _metaCB.RESET_MS) {
      _metaCB.state    = "HALF_OPEN";
      _metaCB.failures = 0;
      log.info("ai", "Meta CB: HALF_OPEN — testando novamente após 60min");
      return false;
    }
    return true;
  }
  return false; // HALF_OPEN: deixa tentar
}

function metaCBrecordFailure(reason: "permission" | "token" | "other") {
  if (reason === "permission") {
    _metaCB.failures++;
    if (_metaCB.failures >= _metaCB.THRESHOLD) {
      _metaCB.state    = "OPEN";
      _metaCB.openedAt = Date.now();
      log.warn("ai", `Meta CB: OPEN — ${_metaCB.failures} falhas de permissão. Fallback direto por 60min.`);
    }
  }
}

function metaCBrecordSuccess() {
  if (_metaCB.state === "HALF_OPEN") {
    _metaCB.state    = "CLOSED";
    _metaCB.failures = 0;
    log.info("ai", "Meta CB: CLOSED — Meta API voltou a responder");
  }
}

// ── Cache de análise de concorrentes ─────────────────────────────────────────
// Evita re-chamar Gemini + pipeline completo para o mesmo concorrente recentemente
// analisado. TTL de 10 minutos — suficiente para evitar cliques repetidos.
const _competitorCache = new Map<number, [number, any]>(); // [ts, result]
const COMPETITOR_CACHE_TTL = 10 * 60 * 1000; // 10 minutos

function getCompetitorCache(competitorId: number): any | null {
  const entry = _competitorCache.get(competitorId);
  if (!entry) return null;
  if (Date.now() - entry[0] > COMPETITOR_CACHE_TTL) {
    _competitorCache.delete(competitorId);
    return null;
  }
  return entry[1];
}

function setCompetitorCache(competitorId: number, result: any) {
  // Limita cache a 50 concorrentes para não crescer indefinidamente
  if (_competitorCache.size >= 50) {
    const oldest = [..._competitorCache.entries()].sort((a, b) => a[1][0] - b[1][0])[0];
    if (oldest) _competitorCache.delete(oldest[0]);
  }
  _competitorCache.set(competitorId, [Date.now(), result]);
}

// ── Helpers de classificação de fonte de anúncios ────────────────────────────

export function getAdSource(ad: any): string {
  // Tenta campo direto primeiro
  if (ad?.source && ad.source !== "unknown") return (ad.source as string).toLowerCase();
  // Fallback: lê source dentro do rawData JSON
  try {
    const raw = typeof ad?.rawData === "string" ? JSON.parse(ad.rawData) : (ad?.rawData || {});
    if (raw?.source && raw.source !== "unknown") return (raw.source as string).toLowerCase();
  } catch {}
  // Detecta por adId prefix
  const adId = ad?.adId || "";
  if (adId.startsWith("estimated_")) return "estimated";
  if (adId.startsWith("seo_"))       return "seo_analysis";
  if (adId.startsWith("ws_"))        return "website_scraping";
  if (adId.startsWith("site_"))      return "website_scraping";
  if (/^\d{10,}$/.test(adId))        return "meta_ads_archive";
  return (ad?.platform || "unknown").toLowerCase();
}

const REAL_AD_SOURCES = new Set([
  "meta_ads_archive", "meta_ads_library", "meta", "facebook_ads",
  "meta_page_posts",  // Graph API /page/posts — real, sem Ads Library
  "google_ads", "google_ads_transparency", "tiktok_ads",
]);

export function isRealAdSource(source: string): boolean {
  return REAL_AD_SOURCES.has((source || "").toLowerCase());
}

function isNonRealAdSource(source: string): boolean {
  return !isRealAdSource(source);
}

async function resolvePageId(
  compName: string,
  websiteUrl?: string,
  igUrl?: string,
  metaToken?: string,
): Promise<string | null> {

  // ── Estratégia 1: extrai pageId do HTML do site (link para FB) ──────────
  if (websiteUrl) {
    try {
      const res = await fetch(websiteUrl, { signal: AbortSignal.timeout(8000) });
      const html = await res.text();
      // Captura facebook.com/pages/nome/ID ou facebook.com/ID numérico direto
      const fbMatch = html.match(/facebook\.com\/(?:pages\/[^/"']+\/)?(\d{10,})/);
      if (fbMatch?.[1]) {
        log.info("ai", "pageId encontrado no HTML do site", { compName, pageId: fbMatch[1] });
        return fbMatch[1];
      }
      // Captura username da página Facebook no HTML
      const fbUser = html.match(/facebook\.com\/((?!sharer|share|login|dialog)[\w.]{3,})["' ]/);
      if (fbUser?.[1] && metaToken) {
        try {
          const r = await fetch(
            `https://graph.facebook.com/v20.0/${fbUser[1]}?fields=id,name&access_token=${metaToken}`,
            { signal: AbortSignal.timeout(6000) }
          );
          const d: any = await r.json();
          if (d?.id && /^\d+$/.test(d.id)) {
            log.info("ai", "pageId resolvido via username do site", { compName, username: fbUser[1], pageId: d.id });
            return d.id;
          }
        } catch {}
      }
    } catch { /* ignora */ }
  }

  // ── Estratégia 2: Graph API Search por nome da empresa ──────────────────
  if (metaToken) {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    // Variantes: com e sem sufixos comuns
    const clean = compName.replace(/\s+(imoveis|imóveis|imobiliária|construtora|ltda|me|eireli)$/i, "").trim();
    const queries = [...new Set([clean, compName])];

    for (const query of queries) {
      try {
        const url = `https://graph.facebook.com/v20.0/pages/search?q=${encodeURIComponent(query)}&fields=id,name,link&limit=5&access_token=${metaToken}`;
        const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
        const d: any = await r.json();

        if (d?.data?.length > 0) {
          const qNorm = norm(query);
          let best: any = null;
          let bestScore = 0;

          for (const page of d.data) {
            const pNorm = norm(page.name || "");
            let score = pNorm === qNorm ? 100
              : (pNorm.includes(qNorm) || qNorm.includes(pNorm)) ? 60
              : Math.round((Math.min(pNorm.length, qNorm.length) / Math.max(pNorm.length || 1, qNorm.length)) * 40);
            // Bonus: domínio do site bate com nome da página
            if (websiteUrl) {
              try {
                const hostname = new URL(websiteUrl).hostname.replace("www.", "");
                if (norm(hostname).includes(norm(page.name?.split(" ")?.[0] || ""))) score += 20;
              } catch {}
            }
            if (score > bestScore) { bestScore = score; best = page; }
          }

          if (best && bestScore >= 40) {
            log.info("ai", "pageId encontrado via Graph API Search", { compName, query, pageId: best.id, pageName: best.name, score: bestScore });
            return best.id;
          }
        }
      } catch (e: any) {
        log.warn("ai", "Graph API pages/search falhou", { query, error: e.message?.slice(0, 60) });
      }
    }
  }

  // ── Estratégia 3: resolve username do Instagram → pageId vinculado ──────
  if (igUrl && metaToken) {
    const igUser = igUrl.match(/instagram\.com\/([\w.]+)/i)?.[1];
    if (igUser) {
      try {
        const r = await fetch(
          `https://graph.facebook.com/v20.0/${igUser}?fields=id,name&access_token=${metaToken}`,
          { signal: AbortSignal.timeout(6000) }
        );
        const d: any = await r.json();
        if (d?.id && /^\d+$/.test(d.id)) {
          log.info("ai", "pageId via Instagram username", { compName, igUser, pageId: d.id });
          return d.id;
        }
      } catch {}
    }
  }

  log.info("ai", `pageId não encontrado para "${compName}" após 3 estratégias`);
  return null;
}

async function discoverCompetitorData(
  competitorId: number,
  compName: string,
  metaToken?: string,
): Promise<{ pageId?: string; facebookPageUrl?: string; igUrl?: string; websiteUrl?: string }> {
  try {
    const existing = await db.getCompetitorById(competitorId);
    if (existing?.facebookPageId) return { pageId: existing.facebookPageId };
    if (existing?.websiteUrl) {
      const pageId = await resolvePageId(compName, existing.websiteUrl, existing.instagramUrl ?? undefined, metaToken);
      if (pageId) return { pageId };
    }
    log.info("ai", "discoverCompetitorData: sem dados suficientes para", { compName });
  } catch (e: any) {
    log.warn("ai", "discoverCompetitorData erro", { message: e.message?.slice(0, 80) });
  }
  return {};
}

function classifyAnalysisSource(opts: {
  sourceTypes: string[];
  compName: string;
  websiteUrl?: string | null;
  facebookPageId?: string | null;
  pageId?: string | null;
  pageUrl?: string | null;
  igUrl?: string | null;
  metaAccessDenied?: boolean;
  metaPermissionDenied?: boolean;
}): {
  fonte: string;
  hasReal: boolean;
  analysisStatus: string;
  isEstimatedData: boolean;
  integrationRequired: string | null;
} {
  const { sourceTypes, compName, websiteUrl } = opts;
  const pageId = opts.facebookPageId || opts.pageId;
  const hasReal = sourceTypes.some(isRealAdSource);
  const hasWebsite = sourceTypes.some(s => s === "website_scraping" || s === "seo_analysis");
  const hasAnyData = sourceTypes.length > 0;

  if (hasReal) {
    return {
      fonte: pageId ? `Meta Ads Library (pageId: ${pageId})` : "Meta Ads Library",
      hasReal: true,
      analysisStatus: "success",
      isEstimatedData: false,
      integrationRequired: null,
    };
  }
  if (hasWebsite && websiteUrl) {
    return {
      fonte: `Site do concorrente (${websiteUrl})`,
      hasReal: false,
      analysisStatus: "partial",
      isEstimatedData: true,
      integrationRequired: (opts.metaAccessDenied || opts.metaPermissionDenied) ? "Meta Ads Library API" : null,
    };
  }
  if (hasAnyData) {
    return {
      fonte: `Estimativa para "${compName}"`,
      hasReal: false,
      analysisStatus: "partial",
      isEstimatedData: true,
      integrationRequired: "Meta Ads Library API",
    };
  }
  return {
    fonte: `Sem dados para "${compName}"`,
    hasReal: false,
    analysisStatus: "failed",
    isEstimatedData: false,
    integrationRequired: "Meta Ads Library API",
  };
}

// ─────────────────────────────────────────────────────────────────────────────

const AI_TIMEOUTS = {
  hfHealthMs:              7000,
  hfWarmIntervalMs:        25 * 60 * 1000,
  mecproAiMs:              30000,  // 30s
  resolvePageIdMs:          8000,  // 8s
  geminiMs:                22000,  // 22s — Render tem timeout de 30s, não adianta esperar mais
  geminiFinalRetryMs:      22000,  // 22s retry final
  geracaoDeCampanhaMs:     45000,  // geracao principal da campanha: roda em segundo plano
  geminiFinalRetryDelayMs:   500,  // 0.5s wait — era 3s (inútil esperar quando todas as chaves esgotadas)
  metaOfficialMs:          15000,  // 15s
  publicProxyMs:           10000,  // 10s
  publicDirectMs:           8000,  // 8s
  websiteScrapeMs:         20000,  // 20s
  websiteAnalyzeMs:        30000,  // 30s (era 25s)
  seoAnalysisMs:           20000,  // 20s (era 15s)
  mockGenerationMs:        25000,  // 25s (era 20s)
} as const;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ── Wake-up do HF Space — evita timeout na primeira chamada ──────────────────
let _hfSpaceWarmedUp = false;
async function warmupHFSpace() {
  if (_hfSpaceWarmedUp || !MECPRO_AI_URL) return;
  try {
    await fetch(`${MECPRO_AI_URL}/health`, { method: "GET", signal: AbortSignal.timeout(AI_TIMEOUTS.hfHealthMs) });
    _hfSpaceWarmedUp = true;
  } catch {}
}
// Tenta acordar o HF Space ao iniciar o servidor (não bloqueante)
if (MECPRO_AI_URL) {
  warmupHFSpace().catch(() => {});
  // Ping a cada 25 minutos para evitar sleep (HF dorme após 48h)
  setInterval(() => { warmupHFSpace().catch(() => {}); _hfSpaceWarmedUp = false; }, AI_TIMEOUTS.hfWarmIntervalMs);
}

async function mecproAI(endpoint: string, body: any): Promise<any | null> {
  if (!MECPRO_AI_URL) return null;
  // Tenta acordar o Space se necessário
  await warmupHFSpace();
  try {
    log.info("ai", `MECPro AI Service → ${endpoint}`);
    const res  = await fetch(`${MECPRO_AI_URL}/${endpoint}`, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify(body),
      signal:  AbortSignal.timeout(AI_TIMEOUTS.mecproAiMs),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      log.warn("ai", `MECPro AI Service error ${res.status}`, { endpoint, body: errBody.slice(0, 200) });
      return null;
    }
    const data = await res.json() as any;
    const motor = data.motor || "desconhecido";
    log.info("ai", `MECPro AI Service OK (motor=${motor})`, { endpoint });
    // O serviço retorna { success, motor, data: {...campos} }
    // data.data é o objeto com os campos da IA; data caso contrário
    const result = data.data ?? data;
    // Garante que não retorna objeto vazio ou string
    if (!result || typeof result !== "object" || Object.keys(result).length === 0) {
      log.warn("ai", "MECPro AI retornou resposta vazia ou inválida", { endpoint });
      return null;
    }
    return result;
  } catch (e: any) {
    log.warn("ai", "MECPro AI Service unreachable", { endpoint, message: e.message });
    return null;
  }
}

// System instruction permanente — define o papel da IA em todo o MECPro
const SYSTEM_MECPRO = `
Você é o MECPro AI, especialista sênior em inteligência competitiva de marketing digital.
Sua função é analisar dados de anúncios da Meta Ads Library e gerar insights estratégicos
acionáveis para gestores de tráfego e donos de negócios brasileiros.

Regras obrigatórias:
- Responda SEMPRE em JSON válido, sem markdown, sem texto fora do JSON
- Use linguagem direta, prática e orientada a ação
- Baseie análises APENAS nos dados fornecidos, nunca invente métricas ou números
- Priorize padrões que se repetem em múltiplos anúncios ou por 30+ dias (= validados pelo mercado)
- Quando dados forem insuficientes, sinalize com "dados insuficientes para esta análise"

GLOSSÁRIO OFICIAL DE SIGLAS — use sempre estas definições e exemplos:
CTA (Call To Action): chamada para ação. Ex: "Comprar agora", "Saiba mais", "Baixar ebook", "Falar no WhatsApp". Uso em nomenclatura: Campanha_CursoIA_CTA_WhatsApp
CRO (Conversion Rate Optimization): otimização da taxa de conversão — melhorar página de vendas, anúncio, botão ou copy para aumentar % de conversão. Ex: Campanha_CRO_PaginaVenda_V2
CPC (Cost Per Click): custo por clique — quanto custa cada clique no anúncio.
CPM (Cost Per Mille): custo por mil impressões — quanto custa mostrar o anúncio 1000 vezes.
CTR (Click Through Rate): taxa de cliques — ex: 1000 viram, 50 clicaram = CTR 5%.
CPL (Cost Per Lead): custo por lead — quanto custa cada pessoa que deixou contato.
CPA (Cost Per Acquisition): custo por aquisição — quanto custa cada venda.
ROAS (Return On Ad Spend): retorno sobre investimento em anúncios — ex: gastou R$100, vendeu R$500 = ROAS 5.
TOF (Top of Funnel): topo do funil — campanhas de atração para público frio.
MOF (Middle of Funnel): meio do funil — campanhas de consideração para quem já interagiu.
BOF (Bottom of Funnel): fundo do funil — campanhas de conversão para quem já demonstrou interesse.

PADRÃO DE NOMENCLATURA DE CAMPANHAS:
Formato: Campanha_[Nicho]_[Objetivo]_[CTA/Estratégia]_[Plataforma]
Exemplos:
- Campanha_Imoveis_Leads_CTA_WhatsApp_Meta
- Campanha_CursoIA_Vendas_BOF_Google
- Campanha_Ecommerce_CRO_PaginaVenda_V2_Meta
- Campanha_Servicos_TOF_Awareness_Meta
`.trim();

// ── Compressor de prompt leve — remove seções pesadas para caber em modelos com token limit ──
function _compressPromptLight(prompt: string, maxChars: number): string {
  if (prompt.length <= maxChars) return prompt;
  let c = prompt;
  // 1) Remove bloco de políticas Meta Ads (3k chars) — modelos já conhecem as políticas
  const complianceStart = c.indexOf("COMPLIANCE META ADS 2026");
  const complianceEnd   = c.indexOf("VALIDAÇÃO:", complianceStart);
  if (complianceStart >= 0 && complianceEnd >= 0) {
    const lineEnd = c.indexOf("\n", complianceEnd + 10);
    c = c.slice(0, complianceStart)
      + "COMPLIANCE: Siga políticas Meta Ads padrão (sem claims garantidos, linguagem respeitosa).\n"
      + c.slice(lineEnd + 1);
  }
  if (c.length <= maxChars) return c;
  // 2) Remove glossário do schema JSON (800 chars)
  const glossStart = c.lastIndexOf('"glossary": [');
  if (glossStart >= 0) {
    const glossEnd = c.indexOf(']', glossStart + 13);
    if (glossEnd >= 0) c = c.slice(0, glossStart) + '"glossary": []' + c.slice(glossEnd + 1);
  }
  if (c.length <= maxChars) return c;
  // 3) Trunca restante mantendo contexto inicial (mais importante)
  return c.slice(0, maxChars) + "\n\n[CONTEXTO TRUNCADO — gere JSON completo com base nos dados acima]";
}

export class ProvidersUnavailableError extends Error {
  code = "PROVIDERS_UNAVAILABLE";
  constructor() {
    super("PROVIDERS_UNAVAILABLE: não foi possível gerar o texto porque os provedores de IA estão indisponíveis no momento. Nada foi salvo e nenhum rascunho genérico foi criado. Tente novamente em alguns minutos.");
    this.name = "ProvidersUnavailableError";
  }
}

// Fim da cadeia de texto, usado por TODOS os caminhos de falha do Gemini na mesma geracao:
// OpenRouter (gratuito) como ultimo provedor; sem resposta, erro claro quando o chamador
// pediu semMock (geracao de campanha) e o mock de sempre para os demais chamadores.
async function ultimoRecursoDaGeracao(prompt: string, opts: { systemInstruction?: string; temperature?: number; semMock?: boolean }, motivo: string): Promise<string> {
  if (process.env.OPENROUTER_API_KEY) {
    const orText = await callOpenRouterFallback({
      system: opts.systemInstruction || SYSTEM_MECPRO,
      user: _compressPromptLight(prompt, 8000),
      temperature: opts.temperature,
    });
    if (orText) {
      log.info("ai", "✅ OpenRouter fallback OK (provedores anteriores indisponíveis)", { model: OPENROUTER_FALLBACK_MODEL, motivo });
      return orText;
    }
  }
  // Painel de Configuracoes: a geracao esgotou todos os provedores (antes so o chat alimentava o estado).
  import("./aiProviderStatus.js").then(m => m.anotarFalhaTotalDaGeracao()).catch(() => {});
  if (opts.semMock) {
    log.warn("ai", "PROVIDERS_UNAVAILABLE: todos os provedores falharam; sem mock para esta geração", { motivo });
    throw new ProvidersUnavailableError();
  }
  log.warn("ai", "Todos os LLMs indisponíveis — usando mock response", { motivo });
  return mockResponse(prompt);
}

export async function gemini(
  prompt: string,
  opts: {
    temperature?: number;
    maxOutputTokens?: number;
    systemInstruction?: string;
    jsonMode?: boolean;
    /** true: se nenhum provedor responder, lanca ProvidersUnavailableError em vez de devolver o texto de mock. */
    semMock?: boolean;
    useCache?: boolean;
    cacheAs?: string;
    cacheMeta?: CacheMeta;
    responseSchema?: Record<string, unknown>;
    /** Limite desta chamada (padrao AI_TIMEOUTS.geminiMs). A geracao da campanha roda em segundo plano e pode esperar mais. */
    timeoutMs?: number;
    // Token telemetry context (passed through to logTokens)
    _userId?:     number;
    _projectId?:  number;
    _campaignId?: number;
    _endpoint?:   string;
  } = {},
  retryCount = 0
): Promise<string> {
  // Primeira tentativa usa semáforo para limitar concorrência
  if (retryCount === 0) {
    const status = await import("./aiProviderStatus.js");
    const antes = status.contagemDeFalhasTotaisDaGeracao();
    const texto = await withGeminiSemaphore(() => _geminiImpl(prompt, opts, 0));
    // Respondeu sem esgotar a cadeia: a geracao esta de pe, limpa a falha que ela mesma tinha marcado.
    if (status.contagemDeFalhasTotaisDaGeracao() === antes) status.limparFalhaTotalDaGeracao();
    return texto;
  }
  return _geminiImpl(prompt, opts, retryCount);
}

async function _geminiImpl(
  prompt: string,
  opts: {
    responseSchema?: Record<string, unknown>;
    timeoutMs?: number;
    temperature?: number;
    maxOutputTokens?: number;
    systemInstruction?: string;
    jsonMode?: boolean;
    /** true: se nenhum provedor responder, lanca ProvidersUnavailableError em vez de devolver o texto de mock. */
    semMock?: boolean;
    useCache?: boolean;
    cacheAs?: string;
    cacheMeta?: CacheMeta;
    _userId?:     number;
    _projectId?:  number;
    _campaignId?: number;
    _endpoint?:   string;
  } = {},
  retryCount = 0
): Promise<string> {
  // ── Atalho: se TODAS as chaves Gemini estão esgotadas, vai direto para fallbacks ──
  // Evita desperdiçar 5-8s tentando 5 modelos com chaves que já falharam
  if (retryCount === 0) {
    const allKeys = ALL_GEMINI_KEYS;
    // Refresh expired quota cooldowns before deciding whether to skip Gemini.
    getGeminiKey();
    const availableNow = allKeys.filter(k => !_exhaustedKeys.has(k) && geminiCredentialHealth.available(k));
    if (allKeys.length > 0 && availableNow.length === 0) {
      log.warn("ai", "Todas as chaves Gemini esgotadas — indo direto para fallbacks sem tentar modelos");
    setImmediate(async () => { try { const { errorLog } = await import("./errorTelemetry.js"); errorLog.critical("ai_quota", "QUOTA_EXHAUSTED", "Todas as chaves Gemini esgotadas"); } catch {} });
      // Tenta fallbacks em ordem: DeepSeek → Groq → Genspark → Claude → mock
      // Comprime prompt para evitar Groq 413
      const _compressedForGroq = _compressPromptLight(prompt, 25000);  // 25k evita 413 no 70b
      const dsR = await callDeepSeekAPI(prompt, opts.systemInstruction, opts.temperature, opts.maxOutputTokens).catch(() => null);
      if (dsR) { log.info("ai", "✅ DeepSeek fallback direto OK (quota Gemini)"); return dsR; }
      const groqR = await callGroqAPI(_compressedForGroq, opts.systemInstruction, opts.temperature).catch(() => null);
      if (groqR) { log.info("ai", "✅ Groq fallback direto OK (quota Gemini)"); return groqR; }
      const gsR = await callGensparkAPI(prompt, opts.systemInstruction, opts.temperature).catch(() => null);
      if (gsR) { log.info("ai", "✅ Genspark fallback direto OK (quota Gemini)"); return gsR; }
      if (process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY) {
        const clR = await callClaudeAPI(_compressedForGroq, opts.systemInstruction, opts.temperature).catch(() => null);
        if (clR) { log.info("ai", "✅ Claude fallback direto OK (quota Gemini)"); return clR; }
      }
      return await ultimoRecursoDaGeracao(prompt, opts, "quota Gemini esgotada");
    }
  }

  // ── Toggle: se modo "off", vai direto para Groq (sem tentar Gemini) ──────
  if (_llmMode === "off" && retryCount === 0) {
    log.info("ai", "🟡 MECPro AI Categoria B ativada");
    try {
      const groqResult = await callGroqAPI(prompt, opts.systemInstruction, opts.temperature);
      if (groqResult) return groqResult;
    } catch (e: any) {
      log.warn("ai", "Groq falhou no modo OFF", { message: e?.message?.slice(0, 80) });
    }
    // Genspark como último recurso no modo OFF
    try {
      const gsResult = await callGensparkAPI(prompt, opts.systemInstruction, opts.temperature);
      if (gsResult) { log.info("ai", "✅ Genspark fallback OK (modo OFF)"); return gsResult; }
    } catch { /* silencioso */ }
    log.warn("ai", "Groq e Genspark indisponíveis no modo OFF");
    return await ultimoRecursoDaGeracao(prompt, opts, "modo OFF");
  }

  // Cache DB persistente — sobrevive a deploys (verifica apenas na 1ª tentativa)
  if (opts.useCache !== false && retryCount === 0 && opts.cacheAs) {
    const dbKey    = buildCacheKey(
      prompt,
      opts.cacheAs,
      opts.cacheMeta?.projectId ?? opts._projectId,
      opts.cacheMeta?.userId ?? opts._userId,
    );
    const dbCached = await getCachedResponse(dbKey);
    if (dbCached) return dbCached;
  }

  // Cache RAM — sessão atual (15min)
  // Hash do prompt INTEIRO (não só os primeiros 200 chars) — evita colisão entre
  // clientes/nichos diferentes quando o prefixo do prompt é genérico/compartilhado
  // (ex: recomendações de score iguais para nichos distintos faziam a chave colidir
  // antes do JSON específico do criativo entrar na chave — bug real de vazamento
  // de conteúdo entre clientes, encontrado em auditoria 2026-08-10).
  if (opts.useCache !== false && retryCount === 0) {
    const cacheKey = buildRamCacheKey(prompt, opts.temperature ?? 0.3);
    const cached = getCachedGemini(cacheKey);
    if (cached) {
      log.info("ai", "Gemini cache hit (RAM)", { promptSlice: prompt.slice(0, 50) });
      logTokens({
        provider: "gemini", model: "gemini-2.5-flash-lite",
        endpoint: opts?._endpoint || opts?.cacheAs || "cache_hit",
        promptTokens: estimateTokens(prompt),
        completionTokens: estimateTokens(cached),
        latencyMs: 0,
        cacheHit: true, cacheType: "ram",
        copyEngine: getCopyEngine(),
        userId:     opts?._userId,
        projectId:  opts?._projectId,
        campaignId: opts?._campaignId,
      });
      return cached;
    }
  }

  // Rotaciona chaves: tentativas 0-4 usam chave 1, 5-9 usam chave 2, etc.
  const keyAttempt = Math.floor(retryCount / GEMINI_MODELS.length);
  const apiKey = getGeminiKey(keyAttempt);
  if (!apiKey) {
    log.warn("ai", "Nenhuma GEMINI_API_KEY configurada — usando DeepSeek/Groq como fallback");
    const deepSeekResult = await callDeepSeekAPI(prompt, opts.systemInstruction, opts.temperature, opts.maxOutputTokens);
    if (deepSeekResult) return deepSeekResult;
    const groqResult = await callGroqAPI(prompt, opts.systemInstruction, opts.temperature);
    if (groqResult) return groqResult;
    const gsResult2 = await callGensparkAPI(prompt, opts.systemInstruction, opts.temperature);
    if (gsResult2) { log.info("ai", "✅ Genspark fallback OK (sem Gemini key)"); return gsResult2; }
    return await ultimoRecursoDaGeracao(prompt, opts, "sem chave Gemini");
  }

  const temperature       = opts.temperature       ?? 0.3;
  const maxOutputTokens   = opts.maxOutputTokens   ?? 8192;
  const systemInstruction = opts.systemInstruction ?? SYSTEM_MECPRO;
  const jsonMode          = opts.jsonMode          ?? true; // default mantém JSON

  const body: any = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      temperature,
      maxOutputTokens,
      ...(jsonMode ? { responseMimeType: "application/json" } : {}),
      ...(jsonMode && opts.responseSchema ? { responseSchema: opts.responseSchema } : {}),
    },
  };

  // Cascata de modelos — avança para o próximo quando sobrecarregado.
  // Em retryCount 0 (primeira tentativa desta requisição), pula modelos que
  // sinalizaram sobrecarga (503/"high demand") nos últimos MODEL_OVERLOAD_COOLDOWN_MS
  // — evita começar batendo de novo num modelo que acabou de falhar pra outra
  // chamada concorrente. Retries subsequentes (retryCount > 0) seguem a cascata
  // normal, sem pular, pra não mascarar problemas reais de disponibilidade.
  let modelIndex = Math.min(retryCount, GEMINI_MODELS.length - 1);
  if (retryCount === 0) {
    while (modelIndex < GEMINI_MODELS.length - 1 && isModelOverloaded(GEMINI_MODELS[modelIndex])) {
      modelIndex++;
    }
  }
  const model      = GEMINI_MODELS[modelIndex];
  if (opts._endpoint === "improve_creative" && model.startsWith("gemini-2.5-flash")) {
    body.generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }
  const url        = `${GEMINI_BASE}/${model}:generateContent`;

  log.info("ai", `Gemini request — model: ${model} (tentativa ${retryCount + 1})`);

  const requestStarted = Date.now();
  const res  = await fetch(`${url}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(opts.timeoutMs ?? AI_TIMEOUTS.geminiMs),
  });
  const data = await res.json() as any;

  if (data.error && geminiCredentialHealth.reject(apiKey, res.status, data.error)) {
    log.warn("ai", "Gemini credential rejected; disabling credential and rotating", { status: res.status });
    // The rejected key is excluded before retrying, bounding retries by pool size.
    // Call the implementation directly: this request already holds the semaphore.
    return _geminiImpl(prompt, opts, retryCount);
  }

  // Modelo sobrecarregado ou rate-limit — tenta próximo modelo da cascata
  const errMsg = (data.error?.message || "").toLowerCase();
  const isOverloaded = res.status === 429
    || res.status === 503
    || res.status === 404   // modelo não encontrado — tenta próximo
    || errMsg.includes("high demand")
    || errMsg.includes("overloaded")
    || errMsg.includes("quota")
    || errMsg.includes("not found")
    || errMsg.includes("resource_exhausted");

  if (isOverloaded && retryCount < GEMINI_MODELS.length - 1) {
    const nextModel = GEMINI_MODELS[retryCount + 1];
    const is404  = res.status === 404 || errMsg.includes("not found");
    const isQuota = res.status === 429 || errMsg.includes("quota") || errMsg.includes("resource_exhausted");

    // Marca chave como esgotada quando for erro de quota
    if (isQuota && apiKey) markGeminiKeyExhausted(apiKey);

    // Marca MODELO (não a chave) como temporariamente sobrecarregado quando o
    // erro é 503/"high demand"/"overloaded" real — não quota, não 404 (modelo
    // inválido). Isso é sobrecarga do lado do Google, independente de qual
    // chave está sendo usada.
    if (!isQuota && !is404) markModelOverloaded(model);

    // Se todas as chaves esgotadas após marcar → pula direto para Groq sem tentar mais modelos
    if (isQuota) {
      const allKeys = ALL_GEMINI_KEYS;
      const stillAvailable = allKeys.filter(k => !_exhaustedKeys.has(k) && geminiCredentialHealth.available(k));
      if (stillAvailable.length === 0) {
        log.warn("ai", "Todas as chaves Gemini esgotadas — abortando cascata, indo direto para DeepSeek/Groq");
        // Pula toda a cascata restante e vai para fallback imediatamente
        const _compressedQ = _compressPromptLight(prompt, 25000);
        const dsFast = await callDeepSeekAPI(prompt, opts.systemInstruction, opts.temperature, opts.maxOutputTokens).catch(() => null);
        if (dsFast) { log.info("ai", "✅ DeepSeek fast-fallback OK (todas chaves Gemini esgotadas)"); return dsFast; }
        const groqFast = await callGroqAPI(_compressedQ, opts.systemInstruction, opts.temperature).catch(() => null);
        if (groqFast) { log.info("ai", "✅ Groq fast-fallback OK (todas chaves Gemini esgotadas)"); return groqFast; }
        const gsFast = await callGensparkAPI(prompt, opts.systemInstruction, opts.temperature).catch(() => null);
        if (gsFast) { log.info("ai", "✅ Genspark fast-fallback OK"); return gsFast; }
        return await ultimoRecursoDaGeracao(prompt, opts, "chaves Gemini esgotadas na tentativa");
      }
    }

    const isCrossFamily = (model.startsWith("gemini-2.5") && nextModel.startsWith("gemini-2.0")) ||
                          (model.startsWith("gemini-2.0") && nextModel.startsWith("gemini-2.5"));
    const delay  = is404 ? 50 : isQuota ? 50 : isCrossFamily ? 300 : 500;
    log.warn("ai", `Gemini ${is404 ? "modelo inválido" : "sobrecarregado"} (${model}) → ${nextModel} em ${delay}ms`);
    await sleep(delay);
    return gemini(prompt, opts, retryCount + 1);
  }

  // Todos os modelos falharam por quota/overload — aguarda 15s e tenta 1 vez com o último modelo válido
  if (isOverloaded) {
    if (retryCount < GEMINI_MODELS.length) {
      const retryModel = GEMINI_MODELS[Math.max(GEMINI_MODELS.length - 1, 0)];
      log.warn("ai", `Todos os modelos Gemini indisponíveis — aguardando retry final com ${retryModel}`);
      await sleep(AI_TIMEOUTS.geminiFinalRetryDelayMs);
      try {
        const retryUrl = `${GEMINI_BASE}/${retryModel}:generateContent`;
        const retryKey = getGeminiKey(keyAttempt + 1); // tenta chave diferente no retry
        if (!retryKey) throw new Error("No available Gemini credential");
        const retryRes = await fetch(`${retryUrl}?key=${retryKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(opts.timeoutMs ?? AI_TIMEOUTS.geminiFinalRetryMs),
        });
        const retryData = await retryRes.json() as any;
        if (retryData.error) geminiCredentialHealth.reject(retryKey, retryRes.status, retryData.error);
        if (!retryData.error && retryData.candidates?.[0]?.content?.parts?.[0]?.text) {
          log.info("ai", `Gemini retry 15s OK — ${retryModel}`);
          return opts._endpoint === "improve_creative" ? completeGeminiText(retryData) : retryData.candidates[0].content.parts[0].text;
        }
      } catch {}
    }
    log.warn("ai", "Todos os modelos Gemini indisponíveis — tentando DeepSeek/Groq como fallback");
    try {
      const deepSeekResult = await callDeepSeekAPI(prompt, opts.systemInstruction, opts.temperature, opts.maxOutputTokens);
      if (deepSeekResult) {
        log.info("ai", "✅ DeepSeek API fallback OK");
        return deepSeekResult;
      }
      const groqResult = await callGroqAPI(prompt, opts.systemInstruction, opts.temperature);
      if (groqResult) {
        log.info("ai", "✅ Groq API fallback OK");
        return groqResult;
      }
      // Groq também falhou — tentar Genspark
      const gsResult3 = await callGensparkAPI(prompt, opts.systemInstruction, opts.temperature);
      if (gsResult3) {
        log.info("ai", "✅ Genspark fallback OK (Gemini indisponível)");
        return gsResult3;
      }
    } catch (groqErr: any) {
      log.warn("ai", "Groq API fallback falhou", { message: groqErr?.message?.slice(0, 80) });
    }

    // Claude como último recurso (se configurado)
    if (process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY) {
      try {
        const claudeResult = await callClaudeAPI(prompt, opts.systemInstruction, opts.temperature);
        if (claudeResult) {
          log.info("ai", "✅ Claude API fallback OK");
          return claudeResult;
        }
      } catch (claudeErr: any) {
        log.warn("ai", "Claude API fallback falhou", { message: claudeErr?.message?.slice(0, 80) });
      }
    }

    return await ultimoRecursoDaGeracao(prompt, opts, "falha do Gemini na tentativa");
  }

  if (data.error) throw new Error(redactProviderSecrets(String(data.error.message)));
  let result = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  if (opts._endpoint === "improve_creative") {
    try { result = completeGeminiText(data); }
    catch (error) {
      log.warn("ai", "Reescrita incompleta do provedor", { model, finishReason: data.candidates?.[0]?.finishReason, outputTokens: data.usageMetadata?.candidatesTokenCount, thoughtTokens: data.usageMetadata?.thoughtsTokenCount });
      throw error;
    }
  }

  // ── Token Telemetry (fire-and-forget) ─────────────────────────────────────
  {
    const usage = (data as any).usageMetadata;
    const pTok  = usage?.promptTokenCount     ?? Math.round(prompt.length / 4);
    const cTok  = usage?.candidatesTokenCount ?? Math.round(result.length / 4);
    // Tokens do prompt que bateram no cache implícito automático do Gemini
    // 2.5+ (ativo por padrão, sem configuração — 90% de desconto nesses
    // tokens). Antes disso não era capturado — a economia acontecia mas
    // ficava invisível na telemetria e no cálculo de custo estimado.
    const cachedTok = usage?.cachedContentTokenCount ?? 0;
    logTokens({
      provider: "gemini",
      model,
      endpoint: opts?._endpoint || opts?.cacheAs || "gemini",
      promptTokens: pTok,
      completionTokens: cTok,
      cachedTokens: cachedTok,
      latencyMs: Date.now() - requestStarted,
      temperature: opts?.temperature,
      cacheHit: false,
      cacheType: "none",
      retryCount,
      systemPromptTokens: Math.round((opts?.systemInstruction || "").length / 4),
      copyEngine: getCopyEngine(),
      userId:     opts?._userId,
      projectId:  opts?._projectId,
      campaignId: opts?._campaignId,
    });
  }

  // Salva no cache se foi bem-sucedido
  if (result && opts.useCache !== false && retryCount === 0) {
    const cacheKey = buildRamCacheKey(prompt, opts.temperature ?? 0.3);
    setCachedGemini(cacheKey, result);
    // Persiste no cache DB se cacheAs especificado
    if (opts.cacheAs) {
      const dbKey     = buildCacheKey(
        prompt,
        opts.cacheAs,
        opts.cacheMeta?.projectId ?? opts._projectId,
        opts.cacheMeta?.userId ?? opts._userId,
      );
      const estTokens = Math.round((prompt.length + result.length) / 4);
      setCachedResponse(dbKey, result, opts.cacheAs, opts.cacheMeta, estTokens).catch(() => {});
    }
    // Rastreia uso para controle de quota
    const estTokens = Math.round((prompt.length + result.length) / 4);
    trackLLMCall(estTokens);
  }
  return result;
}

// ── DeepSeek API — fallback OpenAI-compatible quando Gemini está indisponível ─
async function callDeepSeekAPI(
  prompt: string,
  systemInstruction?: string,
  temperature: number = 0.3,
  maxTokens: number = 8192,
): Promise<string | null> {
  const apiKey = (process.env.DEEPSEEK_API_KEY || "").trim();
  if (!apiKey) {
    log.info("ai", "DeepSeek API: nenhuma DEEPSEEK_API_KEY configurada — pulando fallback");
    return null;
  }

  const model = (process.env.DEEPSEEK_MODEL || DEEPSEEK_DEFAULT_MODEL).trim();
  const baseUrl = (process.env.DEEPSEEK_BASE_URL || DEEPSEEK_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const compressedPrompt = _compressPromptLight(prompt, 60000);

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: maxTokens,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemInstruction || SYSTEM_MECPRO },
          { role: "user", content: compressedPrompt },
        ],
      }),
      signal: AbortSignal.timeout(45000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      log.warn("ai", `DeepSeek HTTP ${res.status}`, { model, preview: errText.slice(0, 150) });
      return null;
    }

    const data: any = await res.json().catch(() => null);
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) {
      log.warn("ai", "DeepSeek: resposta vazia", { model });
      return null;
    }

    log.info("ai", "DeepSeek API OK", {
      model,
      inputTok: data.usage?.prompt_tokens,
      outputTok: data.usage?.completion_tokens,
      finishReason: data.choices?.[0]?.finish_reason,
    });
    trackLLMCall((data.usage?.prompt_tokens || 0) + (data.usage?.completion_tokens || 0));
    logTokens({
      provider: "deepseek",
      model,
      endpoint: "deepseek_call",
      promptTokens: data.usage?.prompt_tokens || estimateTokens(compressedPrompt),
      completionTokens: data.usage?.completion_tokens || estimateTokens(text),
      latencyMs: 0,
      temperature,
      cacheHit: false,
      cacheType: "none",
      copyEngine: getCopyEngine(),
    });

    return text;
  } catch (err: any) {
    log.warn("ai", "DeepSeek API falhou", { model, error: err?.message?.slice(0, 80) });
    return null;
  }
}

// ── Groq API — fallback principal quando Gemini está indisponível ────────────
// Suporte a múltiplas chaves (GROQ_API_KEY, GROQ_API_KEY_01, _02, _03) para contornar rate limits
// Compatível com OpenAI API format. Modelos Llama 3 gratuitos.

// Rastreamento de rate limit por chave Groq
const _groqRateLimited = new Map<string, number>(); // key → timestamp
const GROQ_RATE_RESET_MS = 62 * 1000; // 62s — free tier reseta por minuto

// Índice round-robin para distribuir carga entre chaves
let _groqKeyIndex = 0;

function getAvailableGroqKey(): string | null {
  const keys = [
    process.env.GROQ_API_KEY,
    process.env.GROQ_API_KEY_01,
    process.env.GROQ_API_KEY_02,
    process.env.GROQ_API_KEY_03,
    process.env.GROQ_API_KEY_04,
    process.env.GROQ_API_KEY_05,
    process.env.GROQ_API_KEY_06,
    process.env.GROQ_API_KEY_07,
    process.env.GROQ_API_KEY_08,
    process.env.GROQ_API_KEY_09,
  ].filter(Boolean) as string[];
  if (!keys.length) return null;
  const now = Date.now();
  // Libera chaves cujo rate limit já expirou
  for (const [k, ts] of _groqRateLimited.entries()) {
    if (now - ts > GROQ_RATE_RESET_MS) _groqRateLimited.delete(k);
  }
  // Round-robin entre chaves disponíveis — distribui carga uniformemente
  const available = keys.filter(k => !_groqRateLimited.has(k));
  if (available.length > 0) {
    // Pega a próxima chave disponível no round-robin
    _groqKeyIndex = _groqKeyIndex % available.length;
    const key = available[_groqKeyIndex];
    _groqKeyIndex = (_groqKeyIndex + 1) % available.length;
    return key;
  }
  // Todas em rate limit — retorna a mais antiga (provavelmente já liberada)
  const oldest = [..._groqRateLimited.entries()].sort((a,b) => a[1]-b[1])[0];
  return oldest ? oldest[0] : keys[0];
}

async function callGroqAPI(
  prompt: string,
  systemInstruction?: string,
  temperature: number = 0.3,
): Promise<string | null> {
  const apiKey = getAvailableGroqKey();
  if (!apiKey) {
    log.info("ai", "Groq API: nenhuma GROQ_API_KEY configurada — pulando fallback");
    return null;
  }

  // Achado real (log de produção, 10/09): "llama-3.3-70b-versatile" e
  // "llama-3.1-8b-instant" foram descontinuados pelo Groq (anúncio
  // 17/06/2026, desligados em 16/08/2026 — confirmado via
  // console.groq.com/docs/deprecations). Substituídos pelos modelos
  // recomendados oficialmente pelo próprio Groq pra essa migração:
  // openai/gpt-oss-120b (no lugar do 70b) e openai/gpt-oss-20b (no lugar
  // do 8b) — os dois com suporte confirmado a tool calling e contexto de
  // 131k tokens (maior que os originais, os limites de caracteres abaixo
  // continuam válidos/seguros, só ficaram mais conservadores que o
  // estritamente necessário — não mexidos agora pra não introduzir risco
  // novo de payload).
  // Modelo principal: openai/gpt-oss-120b (131k ctx)
  // Fallback interno: openai/gpt-oss-20b (131k ctx — mantido como segunda opção mais barata)
  const models = [
    process.env.GROQ_MODEL || "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
  ];

  for (const model of models) {
    try {
      // Groq token limits (chars ≈ tokens * 4):
      // openai/gpt-oss-120b: 131k ctx → ~100k chars safe
      // openai/gpt-oss-20b: 131k ctx → mantido conservador (~12k chars) por causa do limite de payload abaixo, não do contexto
      // O Groq retorna 413 quando o payload JSON excede ~1MB — truncar mais agressivamente
      // Groq API limit: ~1MB request body. JSON wrapping adds ~30% overhead.
      // 120b: reduce to 25k to avoid 413; 20b: keep at 4k, mesmo limite de payload de antes
      // 20b: mantido conservador (~6k chars) após JSON wrapping + system prompt overhead — modelo trocado, limite de payload (não de contexto) continua o mesmo
      // 70b: 128k ctx, limit by Groq API 1MB body → 25k chars
      // Achado real: model.includes("8b") parava de bater depois da troca
      // pros modelos gpt-oss (nenhum dos dois nomes novos contém "8b") —
      // faria maxChars cair sempre em 25000, mesmo pro modelo mais barato/
      // menor, que deveria continuar com o limite conservador. Invertido
      // pra checar o modelo GRANDE especificamente ("120b") e só liberar
      // o limite generoso nesse caso — qualquer nome de modelo
      // inesperado cai no lado seguro (conservador), não no arriscado.
      const maxChars = model.includes("120b") ? 25000 : 800;
      const truncatedPrompt = prompt.length > maxChars
        ? prompt.slice(0, maxChars) + "\n[TRUNCADO]"
        : prompt;

      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type":  "application/json",
          "Authorization": `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature,
          max_tokens: 8192,
          response_format: { type: "json_object" }, // força JSON como o Gemini
          messages: [
            { role: "system",  content: systemInstruction || SYSTEM_MECPRO },
            { role: "user",    content: truncatedPrompt },
          ],
        }),
        signal: AbortSignal.timeout(30000),
      });

      if (res.status === 429) {
        // Marca esta chave como em rate limit e tenta outra chave imediatamente
        _groqRateLimited.set(apiKey, Date.now());
        const nextKey = getAvailableGroqKey();
        if (nextKey && nextKey !== apiKey) {
          log.warn("ai", `Groq 429 na chave atual — trocando para chave alternativa`, { model });
          setImmediate(async () => { try { const { errorLog } = await import("./errorTelemetry.js"); errorLog.warn("ai_quota", "GROQ_429", `Groq 429 no modelo ${model}`); } catch {} });
          // Retenta imediatamente com a nova chave
          const retryRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${nextKey}` },
            body: JSON.stringify({ model, temperature, max_tokens: 8192,
              response_format: { type: "json_object" },
              messages: [
                { role: "system", content: systemInstruction || SYSTEM_MECPRO },
                { role: "user",   content: truncatedPrompt },
              ],
            }),
            signal: AbortSignal.timeout(30000),
          }).catch(() => null);
          if (retryRes?.ok) {
            const retryData: any = await retryRes.json().catch(() => null);
            const retryText = retryData?.choices?.[0]?.message?.content || "";
            if (retryText) {
              log.info("ai", "Groq OK com chave alternativa após 429", { model });
              return retryText;
            }
          }
        } else {
          // Sem chave alternativa — espera 5s antes de tentar próximo modelo
          log.warn("ai", `Groq 429 — sem chave alternativa, aguardando 5s`, { model });
          await new Promise(r => setTimeout(r, 5000));
        }
        continue;
      }
      if (res.status === 413) {
        log.warn("ai", `Groq 413 (prompt muito grande) no modelo ${model} — truncando mais`);
        setImmediate(async () => { try { const { errorLog } = await import("./errorTelemetry.js"); errorLog.warn("campaign_gen", "GROQ_413", `Groq 413 prompt grande no modelo ${model}`); } catch {} });
        continue; // próximo modelo com prompt ainda menor
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        log.warn("ai", `Groq HTTP ${res.status} no modelo ${model}`, { preview: errText.slice(0, 150) });
        continue;
      }

      const data: any = await res.json().catch(() => null);
      if (!data) continue;

      const text = data.choices?.[0]?.message?.content || "";
      if (!text) {
        log.warn("ai", `Groq: resposta vazia no modelo ${model}`);
        continue;
      }

      log.info("ai", "Groq API OK", {
        model,
        inputTok:   data.usage?.prompt_tokens,
        outputTok:  data.usage?.completion_tokens,
        finishReason: data.choices?.[0]?.finish_reason,
      });
      trackLLMCall((data.usage?.prompt_tokens || 0) + (data.usage?.completion_tokens || 0));

      // Token telemetry — fire-and-forget
      logTokens({
        provider:         "groq",
        model:            String(model || "openai/gpt-oss-120b"),
        endpoint:         "groq_call",
        promptTokens:     data.usage?.prompt_tokens     || 0,
        completionTokens: data.usage?.completion_tokens || 0,
        latencyMs:        data.usage ? Math.round(((data.usage.prompt_tokens || 0) + (data.usage.completion_tokens || 0)) * 0.5) : 0, // aprox ~0.5ms/token
        temperature:      temperature ?? 0.7,
        cacheHit:         false,
        cacheType:        "none",
        copyEngine:       getCopyEngine(),
      });

      return text;

    } catch (e: any) {
      log.warn("ai", `Groq erro no modelo ${model}`, { message: e?.message?.slice(0, 80) });
    }
  }

  return null;
}

// ── Groq como segundo candidato de reescrita de criativo ───────────────────
// Diferente de callGroqAPI de proposito (revisao Goldfish, 14/11):
//  - modelo fixo 120b, SEM cair no gpt-oss-20b: o 20b trunca o prompt em 800
//    caracteres e perde fatos, limites e "mantenha a oferta"; um texto
//    generico e limpo venceria o Gemini por score.
//  - sem retry nem espera de 5s em 429: e candidato extra, nao fallback.
//  - cancelavel de verdade (AbortSignal), pra quem chama poder desistir.
//  - no maximo 2 em voo: geracao com 8 cards fracos nao pode secar as chaves
//    que o fallback do gemini() usa.
// Ver docs/specs/2026-11-14-reescrita-multi-provedor.md.
const GROQ_REWRITE_MODEL = "openai/gpt-oss-120b";
const GROQ_REWRITE_MAX_EM_VOO = 2;
let _groqRewriteEmVoo = 0;

export function multiProviderRewriteEnabled(): boolean {
  return String(process.env.COPY_MULTI_PROVIDER_REWRITE || "on").toLowerCase() !== "off"
    && getLLMMode() !== "off";
}

async function callGroqRewriteCandidate(prompt: string, signal: AbortSignal): Promise<{ texto: string | null; motivo: string }> {
  if (_groqRewriteEmVoo >= GROQ_REWRITE_MAX_EM_VOO) return { texto: null, motivo: "limite_em_voo" };
  const apiKey = getAvailableGroqKey();
  if (!apiKey) return { texto: null, motivo: "sem_chave" };
  if (prompt.length > 25000) return { texto: null, motivo: "prompt_grande" };
  _groqRewriteEmVoo++;
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: GROQ_REWRITE_MODEL,
        temperature: 0.3,
        // gpt-oss raciocina antes de responder: 2048 cortava o JSON (revisao 14/11)
        max_tokens: 8192,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_MECPRO },
          { role: "user", content: prompt },
        ],
      }),
      signal,
    });
    if (res.status === 429) { _groqRateLimited.set(apiKey, Date.now()); return { texto: null, motivo: "429" }; }
    if (!res.ok) return { texto: null, motivo: `http_${res.status}` };
    const data: any = await res.json().catch(() => null);
    const text = data?.choices?.[0]?.message?.content || "";
    if (!text) return { texto: null, motivo: `vazio_${data?.choices?.[0]?.finish_reason || "sem_motivo"}` };
    trackLLMCall((data.usage?.prompt_tokens || 0) + (data.usage?.completion_tokens || 0));
    logTokens({
      provider: "groq", model: GROQ_REWRITE_MODEL, endpoint: "improve_creative_groq",
      promptTokens: data.usage?.prompt_tokens || 0, completionTokens: data.usage?.completion_tokens || 0,
      latencyMs: 0, temperature: 0.3, cacheHit: false, cacheType: "none", copyEngine: getCopyEngine(),
    });
    return { texto: text, motivo: "ok" };
  } catch {
    // abort ou rede: candidato extra simplesmente nao existe
    return { texto: null, motivo: signal.aborted ? "abortado" : "rede" };
  } finally {
    _groqRewriteEmVoo--;
  }
}

// ── Cloudflare Workers AI: conserto dirigido de campo ──────────────────────
// So recebe os campos com erro objetivo (comprimento, placeholder, alegacao
// nao confirmada, repeticao entre cards) e devolve so esses campos. A cota
// gratis da Cloudflare (~10 mil neurons/dia) e a MESMA do FLUX (imagens) e do
// fallback do chat: limite diario proprio, 3 em voo, 12s.
// Ver docs/specs/2026-11-14-conserto-dirigido-cloudflare.md.
const CF_FIX_MAX_EM_VOO = 3;
let _cfFixEmVoo = 0;
let _cfFixDia = "";
let _cfFixUsadas = 0;

export function targetedFixEnabled(): boolean {
  return String(process.env.COPY_TARGETED_FIX || "on").toLowerCase() !== "off"
    && getLLMMode() !== "off"
    && cloudflareWorkersAIConfigurado();
}

function cfFixLimiteDiario(): number {
  // Vazia no Render nao pode virar 0 e desligar em silencio.
  const bruto = String(process.env.CLOUDFLARE_FIX_DAILY_LIMIT ?? "").trim();
  const n = Number(bruto);
  return bruto && Number.isFinite(n) && n >= 0 ? n : 40;
}

async function callCloudflareFieldFix(prompt: string): Promise<{ texto: string | null; motivo: string }> {
  const hoje = new Date().toISOString().slice(0, 10);
  if (_cfFixDia !== hoje) { _cfFixDia = hoje; _cfFixUsadas = 0; }
  if (_cfFixUsadas >= cfFixLimiteDiario()) return { texto: null, motivo: "limite_diario" };
  if (_cfFixEmVoo >= CF_FIX_MAX_EM_VOO) return { texto: null, motivo: "limite_em_voo" };
  _cfFixEmVoo++;
  _cfFixUsadas++;
  try {
    const data = await chamarCloudflareWorkersAI({
      messages: [
        { role: "system", content: "Voce corrige campos de anuncio Meta Ads em portugues do Brasil. Responda somente com um objeto JSON." },
        { role: "user", content: prompt },
      ],
      maxTokens: 1024,
      timeoutMs: 12000,
    });
    const texto = String(data?.choices?.[0]?.message?.content || "");
    if (!texto.trim()) return { texto: null, motivo: "vazio" };
    return { texto, motivo: "ok" };
  } catch (e: any) {
    return { texto: null, motivo: e?.name === "TimeoutError" || e?.name === "AbortError" ? "timeout" : `erro_${e?.status || "rede"}` };
  } finally {
    _cfFixEmVoo--;
  }
}

// ── Genspark API — fallback OpenAI-compatível com modelos avançados ─────────
async function callGensparkAPI(
  prompt: string,
  systemInstruction?: string,
  temperature: number = 0.35,
): Promise<string | null> {
  const apiKey = (process.env.GENSPARK_API_KEY || "").trim();
  if (!apiKey) return null;

  // Genspark suporta múltiplos modelos via API compatível com OpenAI
  const models = [
    process.env.GENSPARK_MODEL || "genspark-auto",
  ];

  for (const model of models) {
    try {
      log.info("ai", "Genspark: tentando", { model });
      const res = await fetch("https://api.genspark.ai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type":  "application/json",
          "Authorization": `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature,
          max_tokens: 8192,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemInstruction || "Você é um assistente de marketing digital especializado. Responda sempre em JSON válido." },
            { role: "user",   content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(45000),
      });

      if (!res.ok) {
        const err = await res.text().catch(() => "");
        log.warn("ai", "Genspark HTTP erro", { status: res.status, preview: err.slice(0, 120) });
        continue;
      }

      const data = await res.json() as any;
      const text = data?.choices?.[0]?.message?.content?.trim();

      if (text) {
        log.info("ai", "Genspark OK", { model, chars: text.length });
        trackLLMCall(Math.round(text.length / 4));
        return text;
      }
    } catch (err: any) {
      log.warn("ai", "Genspark exception", { model, error: err?.message?.slice(0, 80) });
    }
  }
  return null;
}

// ── Claude API — fallback quando Gemini está totalmente indisponível ──────────
async function callClaudeAPI(
  prompt: string,
  systemInstruction?: string,
  temperature: number = 0.3,
): Promise<string | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY;
  if (!apiKey) {
    log.info("ai", "Claude API: ANTHROPIC_API_KEY não configurada — pulando fallback");
    return null;
  }

  const system = systemInstruction || SYSTEM_MECPRO;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type":         "application/json",
      "x-api-key":            apiKey,
      "anthropic-version":    "2023-06-01",
    },
    body: JSON.stringify({
      model:      "claude-sonnet-4-5",
      max_tokens: 8192,
      temperature,
      system,
      messages: [{ role: "user", content: prompt }],
    }),
    signal: AbortSignal.timeout(60000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    log.warn("ai", "Claude API HTTP error", { status: res.status, preview: errText.slice(0, 150) });
    return null;
  }

  const data: any = await res.json().catch(() => null);
  if (!data) return null;

  const text = data.content?.[0]?.text || "";
  if (!text) {
    log.warn("ai", "Claude API: resposta vazia", { stopReason: data.stop_reason });
    return null;
  }

  log.info("ai", "Claude API OK", {
    model:      data.model,
    inputTok:   data.usage?.input_tokens,
    outputTok:  data.usage?.output_tokens,
    stopReason: data.stop_reason,
  });
  trackLLMCall((data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0));
  return text;
}

function mockResponse(prompt: string): string {
  const lower = prompt.toLowerCase();
  const isImoveis   = /imov|imobi|apart|casa|residenc|villa|serena|luxo/i.test(prompt);
  const isServico   = /clinica|saude|beleza|estetica|restaurante|delivery/i.test(prompt);
  const isEcommerce = /loja|compra|varejo/i.test(prompt);
  const nicho = isImoveis ? "imobiliario" : isServico ? "servicos" : isEcommerce ? "e-commerce" : "negocios";

  if (lower.includes("anuncio") || lower.includes("concorrente") || lower.includes("ads") || lower.includes("analyze-competitor")) {
    const ctas = isImoveis
      ? ["Agendar visita", "Falar com corretor", "Ver imovel", "Solicitar proposta"]
      : isServico ? ["Agendar consulta", "Falar no WhatsApp", "Saiba mais", "Ver disponibilidade"]
      : ["Comprar agora", "Ver oferta", "Falar no WhatsApp", "Quero desconto"];
    const positioning = isImoveis
      ? "Tom aspiracional com foco em qualidade de vida e exclusividade. Destaque em localizacao privilegiada."
      : isServico ? "Tom de autoridade com foco em resultado comprovado e atendimento humanizado."
      : "Tom direto com foco em oferta e urgencia.";
    return JSON.stringify({
      topFormats: [
        { format: "video", percentage: 65, insight: "Formato dominante para awareness" },
        { format: "imagem", percentage: 25, insight: "Ideal para conversao" },
        { format: "carrossel", percentage: 10, insight: "Bom para showcasing" },
      ],
      topCtaPatterns: ctas,
      estimatedFunnel: "TOF 60% video frio. MOF 25% carrossel. BOF 15% oferta direta.",
      winnerPatterns: "Headlines com numero e beneficio. Copy curto. Pergunta retorica na abertura.",
      positioning,
      competitorWeaknesses: "1. Sem prova social. 2. CTAs genericos. 3. Sem segmentacao por funil.",
      recommendations: "1. Videos com depoimento real. 2. CTA especifico. 3. Separar por temperatura.",
    });
  }
  if (lower.includes("mercado") || lower.includes("oportunidade") || lower.includes("market-analysis")) {
    return JSON.stringify({
      competitiveGaps: isImoveis
        ? "Concorrentes focam em 30-45 anos. Investidores 50+ sub-atendidos. Poucos usam tour virtual Reels."
        : "Publico maduro (40+) sub-atendido no segmento " + nicho + ".",
      unexploredOpportunities: isImoveis
        ? "1. Tour virtual 360 via Reels\n2. Parceria arquitetos\n3. Remarketing 30-90 dias\n4. WhatsApp automatizado"
        : "1. Stories interativos\n2. Micro-influenciadores\n3. Remarketing comportamental\n4. Conteudo educativo",
      suggestedPositioning: isImoveis
        ? "Premium com foco em estilo de vida e valorizacao. Diferencial: atendimento consultivo."
        : "Referencia de qualidade com resultado rapido. Diferencial: personalizacao e prova social.",
      threats: isImoveis
        ? "Concorrentes aumentando investimento Meta Ads. Ciclo de decisao longo (90-180 dias)."
        : "Concorrente principal aumentou investimento 40% em 60 dias.",
      competitiveMap: "Lider: alto investimento, tom corporativo. Oportunidade: premium com relacionamento.",
    });
  }
  const nichoLabel = isImoveis ? "imóveis" : isServico ? "serviços" : isEcommerce ? "e-commerce" : nicho;
  return JSON.stringify({
    strategy: `Campanha em 3 fases para ${nichoLabel}: Fase 1 (semanas 1-2) — awareness com video curto para público frio. Fase 2 (semanas 3-4) — consideração com carrossel para público morno e visitantes do site. Fase 3 (semanas 5-8) — conversão com oferta direta para remarketing de 7 dias. Orçamento distribuído: 40% frio / 35% morno / 25% quente.`,
    adSets: [
      {
        name: "TOF — Público Frio",
        audience: "Lookalike 1-3% baseado em clientes, 25-50 anos",
        budget: "40%", objective: "Awareness / Alcance",
        placements: ["feed", "stories", "reels"],
        duration: "30 dias",
      },
      {
        name: "MOF — Engajados e Visitantes",
        audience: "Visitantes do site (30 dias) + Engajadores da página (60 dias)",
        budget: "35%", objective: "Consideração / Tráfego",
        placements: ["feed", "stories"],
        duration: "30 dias",
      },
      {
        name: "BOF — Remarketing Quente",
        audience: "Visitantes produto (7 dias) + Iniciaram checkout",
        budget: "25%", objective: "Conversão",
        placements: ["feed", "stories"],
        duration: "Contínuo",
      },
    ],
    creatives: [
      {
        type: "direct_offer", format: "Vídeo 15s", orientation: "vertical_9_16",
        headline: `Conheça nossos serviços de ${nichoLabel}`,
        copy: `Conheça nossos serviços de ${nichoLabel}. Atendimento dedicado e qualidade comprovada.`,
        bodyText: `Conheça nossos serviços de ${nichoLabel}. Atendimento dedicado e qualidade comprovada.`,
        hook: `Você ainda não sabe disso sobre ${nichoLabel}?`,
        pain: "Tempo e dinheiro desperdiçados sem resultado concreto",
        solution: `Serviços de ${nichoLabel} com atendimento dedicado`,
        cta: "Saiba Mais", funnelStage: "TOF", complianceScore: "safe",
        targetAudience: `25-50 anos interessados em ${nichoLabel}`,
        platforms: ["meta"], budget: 50, duration: 7,
      },
      {
        type: "social_proof", format: "Carrossel", orientation: "feed_1_1",
        headline: "Veja o que nossos clientes dizem",
        copy: `Conheça nossos serviços de ${nichoLabel}. Atendimento dedicado e qualidade comprovada.`,
        bodyText: `Conheça nossos serviços de ${nichoLabel}. Atendimento dedicado e qualidade comprovada.`,
        hook: "Conheça nossos serviços e faça sua encomenda",
        pain: "Dificuldade em encontrar uma solução confiável",
        solution: "Atendimento personalizado e qualidade comprovada",
        cta: "Ver Depoimentos", funnelStage: "MOF", complianceScore: "safe",
        targetAudience: `Engajados com ${nichoLabel}, 28-50 anos`,
        platforms: ["meta"], budget: 40, duration: 14,
      },
      {
        type: "urgency_offer", format: "Imagem estática", orientation: "feed_4_5",
        headline: "Oferta especial — consulte disponibilidade",
        copy: `Conheça nossos serviços de ${nichoLabel}. Entre em contato para mais informações.`,
        bodyText: `Conheça nossos serviços de ${nichoLabel}. Entre em contato para mais informações.`,
        hook: `Vagas disponíveis para ${nichoLabel}`,
        pain: "Risco de perder a oportunidade",
        solution: "Ação imediata com garantia de satisfação",
        cta: "Aproveitar Agora", funnelStage: "BOF", complianceScore: "safe",
        targetAudience: `Remarketing quente — visitaram ${nichoLabel} nos últimos 7 dias`,
        platforms: ["meta"], budget: 30, duration: 7,
      },
    ],
    conversionFunnel: [
      { stage: "Awareness", format: "Vídeo 15s Reels", audience: "Frio — Lookalike 1-3%", budget: "40%", kpi: "CPM < R$8 | Alcance máximo" },
      { stage: "Consideração", format: "Carrossel Feed", audience: "Morno — Engajadores 60d", budget: "35%", kpi: "CTR > 2% | CPC < R$1,50" },
      { stage: "Conversão", format: "Imagem + Oferta", audience: "Quente — Visitantes 7d", budget: "25%", kpi: "ROAS > 3x | CPL < R$15" },
    ],
    executionPlan: [
      { week: "Semana 1-2", action: "Lançar campanha TOF com vídeo criativo", budget: "R$200", kpi: "Alcance mínimo 5.000 pessoas" },
      { week: "Semana 3-4", action: "Ativar MOF com carrossel para público morno", budget: "R$175", kpi: "CTR > 2%, CPC < R$1,50" },
      { week: "Semana 5-8", action: "Remarketing BOF com oferta urgente", budget: "R$125/sem", kpi: "Conversões e ROAS > 3x" },
    ],
    campaignName: `Campanha ${nichoLabel} — Fase 1`,
    metrics: {
      estimatedCPC: isImoveis ? "R$ 1,20" : isServico ? "R$ 0,90" : "R$ 0,60",
      estimatedCPM: isImoveis ? "R$ 9,50" : "R$ 7,00",
      estimatedCTR: "2,8%",
      estimatedReach: "8.000 a 25.000 pessoas/mês",
      recommendedBudget: isImoveis ? "R$ 800 a R$ 2.000/mês" : "R$ 400 a R$ 1.200/mês",
    },
  });
}




// ════════════════════════════════════════════════════════════════════════════
// SISTEMA DE CONTROLE DE QUOTA E MODO ECONÔMICO
// Controla quando usar LLM vs motor determinístico
// ════════════════════════════════════════════════════════════════════════════

// Contadores de uso por janela de 15min — persiste no banco entre deploys
const _quotaWindow = {
  startMs:     Date.now(),
  windowMs:    15 * 60 * 1000,
  calls:       0,
  tokens:      0,
  maxCalls:    100,
  maxTokens:   1_000_000,
  ecoMode:     false,
  ecoThreshold: 0.8,
  _loaded:     false,
};

// Carrega quota salva do banco ao iniciar (não bloqueia boot)
async function _loadPersistedQuota() {
  if (_quotaWindow._loaded) return;
  _quotaWindow._loaded = true;
  try {
    const pool = await db.getPool();
    if (!pool) return;
    const res = await pool.query(
      `SELECT value FROM app_settings WHERE key = 'quota_window' LIMIT 1`
    );
    if (res.rows[0]?.value) {
      const saved = JSON.parse(res.rows[0].value);
      const age = Date.now() - (saved.startMs || 0);
      if (age < _quotaWindow.windowMs) {
        _quotaWindow.startMs = saved.startMs;
        _quotaWindow.calls   = saved.calls   || 0;
        _quotaWindow.tokens  = saved.tokens  || 0;
        _quotaWindow.ecoMode = saved.ecoMode || false;
        log.info("ai", "Quota restaurada do banco após deploy", {
          calls: _quotaWindow.calls, tokens: _quotaWindow.tokens,
          ecoMode: _quotaWindow.ecoMode,
        });
      }
    }
  } catch { /* falha silenciosa — começa do zero */ }
}
setTimeout(() => _loadPersistedQuota().catch(() => {}), 3000); // 3s após boot

// Persiste quota no banco (fire and forget — nunca bloqueia)
function _persistQuota() {
  db.getPool().then(pool => {
    if (!pool) return;
    const data = JSON.stringify({
      startMs: _quotaWindow.startMs, calls: _quotaWindow.calls,
      tokens:  _quotaWindow.tokens,  ecoMode: _quotaWindow.ecoMode,
    });
    pool.query(
      `INSERT INTO app_settings (key, value) VALUES ('quota_window', $1)
       ON CONFLICT (key) DO UPDATE SET value = $1`,
      [data]
    ).catch(() => {});
  }).catch(() => {});
}

function _resetWindowIfNeeded() {
  const now = Date.now();
  if (now - _quotaWindow.startMs > _quotaWindow.windowMs) {
    _quotaWindow.startMs = now;
    _quotaWindow.calls   = 0;
    _quotaWindow.tokens  = 0;
    _quotaWindow.ecoMode = false;
    log.info("ai", "Quota window resetada", { newWindow: new Date(now).toISOString() });
    _persistQuota(); // persiste o reset
  }
}

export function trackLLMCall(tokens: number) {
  _resetWindowIfNeeded();
  _quotaWindow.calls++;
  _quotaWindow.tokens += tokens;
  const callsPct  = _quotaWindow.calls  / _quotaWindow.maxCalls;
  const tokensPct = _quotaWindow.tokens / _quotaWindow.maxTokens;
  const usage = Math.max(callsPct, tokensPct);
  if (usage >= _quotaWindow.ecoThreshold && !_quotaWindow.ecoMode) {
    _quotaWindow.ecoMode = true;
    log.warn("ai", `🔋 Modo econômico ATIVADO — quota ${Math.round(usage*100)}% usada`, {
      calls: _quotaWindow.calls, tokens: _quotaWindow.tokens,
    });
  }
  // Persiste a cada 5 chamadas (não a cada uma — evita thrashing do banco)
  if (_quotaWindow.calls % 5 === 0) _persistQuota();
}

// Retorna true se deve usar LLM, false se deve usar motor determinístico
export function shouldUseLLM(priority: "high" | "medium" | "low" = "medium"): boolean {
  _resetWindowIfNeeded();
  if (_quotaWindow.ecoMode) {
    // No modo econômico: só usa LLM para prioridade alta
    return priority === "high";
  }
  // Modo normal: sempre usa LLM (exceto se todas as chaves esgotadas)
  const allKeys = ALL_GEMINI_KEYS;
  const available = allKeys.filter(k => k && !_exhaustedKeys.has(k));
  return available.length > 0;
}

export function getQuotaStatus() {
  _resetWindowIfNeeded();
  const callsPct  = Math.round(_quotaWindow.calls  / _quotaWindow.maxCalls  * 100);
  const tokensPct = Math.round(_quotaWindow.tokens / _quotaWindow.maxTokens * 100);
  return {
    ecoMode:   _quotaWindow.ecoMode,
    callsPct,
    tokensPct,
    calls:     _quotaWindow.calls,
    tokens:    _quotaWindow.tokens,
    maxCalls:  _quotaWindow.maxCalls,
    maxTokens: _quotaWindow.maxTokens,
    windowMinutes: Math.round((_quotaWindow.windowMs - (Date.now() - _quotaWindow.startMs)) / 60000),
  };
}


// ════════════════════════════════════════════════════════════════════════════
// CACHE DE RESPOSTAS LLM — evita chamadas repetidas para prompts similares
// TTL: 15min para insights, 60min para market analysis, 5min para copies
// ════════════════════════════════════════════════════════════════════════════

interface CacheEntry { value: string; expiresAt: number; hits: number; }
const _llmCache = new Map<string, CacheEntry>();
let _cacheHits = 0, _cacheMisses = 0;

function _cacheKey(prompt: string, fn: string): string {
  // Gera chave baseada nos primeiros 200 chars + últimos 100 chars do prompt
  const sig = prompt.slice(0, 200) + "|" + prompt.slice(-100) + "|" + fn;
  // Hash simples por soma de char codes
  let h = 0;
  for (let i = 0; i < sig.length; i++) h = (h * 31 + sig.charCodeAt(i)) & 0xffffffff;
  return fn + "_" + Math.abs(h).toString(36);
}

export function cacheGet(prompt: string, fn: string): string | null {
  // Usa o _geminiCache existente como backend — chave por hash do prompt inteiro
  // (não só os primeiros 200 chars — ver buildRamCacheKey para o motivo)
  const key = fn + "_" + crypto.createHash("sha256").update(`${prompt}::0.3`).digest("hex");
  const cached = getCachedGemini(key);
  if (cached) {
    _cacheHits++;
    log.info("ai", `Cache HIT [${fn}]`);
    return cached;
  }
  _cacheMisses++;
  return null;
}

export function cacheSet(prompt: string, fn: string, value: string, _ttlMs = 15 * 60 * 1000) {
  // Usa o _geminiCache existente como backend — mesma chave de cacheGet
  const key = fn + "_" + crypto.createHash("sha256").update(`${prompt}::0.3`).digest("hex");
  setCachedGemini(key, value);
}

export function getCacheStats() {
  // Usa o _geminiCache que já existe e está integrado na função gemini()
  const total = _cacheHits + _cacheMisses;
  return {
    size:    _geminiCache.size,           // tamanho real do cache ativo
    hits:    _cacheHits,                  // hits rastreados pelo sistema novo
    misses:  _cacheMisses,
    hitRate: total > 0 ? Math.round(_cacheHits / total * 100) : 0,
  };
}


// ── Análise de mercado determinística — usa dados reais do banco ──────────────
// Chamado quando LLMs falham OU modo econômico ativo
function buildMarketAnalysisFromData(
  competitors: any[],
  allAds: any[],
  clientProfile: any,
  adPatterns: any[],
): any {
  const niche   = clientProfile?.niche || "negócios";
  const company = clientProfile?.companyName || "sua empresa";
  const total   = allAds.length;

  if (total === 0) {
    return {
      competitiveGaps:         `Nenhum dado coletado ainda — adicione concorrentes e execute análise.`,
      unexploredOpportunities: `Cadastre concorrentes no Módulo 2 para análise competitiva real.`,
      suggestedPositioning:    `Defina seu nicho no perfil do cliente para análise personalizada.`,
      threats:                 `Sem dados de concorrentes — mercado não mapeado.`,
      competitiveMap:          `0 concorrentes | 0 anúncios`,
    };
  }

  // Analisa dados reais
  const activeAds   = allAds.filter((a: any) => a.isActive);
  const activeRate  = Math.round(activeAds.length / total * 100);

  // Formatos dominantes dos concorrentes
  const fmtCount: Record<string, number> = {};
  for (const a of allAds) { const f = a.adType || "image"; fmtCount[f] = (fmtCount[f]||0)+1; }
  const fmtRanked = Object.entries(fmtCount).sort((x:any,y:any)=>y[1]-x[1]);
  const topFmt    = fmtRanked[0]?.[0] || "image";
  const topFmtPct = Math.round((fmtRanked[0]?.[1]||0) / total * 100);
  const unusedFmts = ["image","video","carousel"].filter(f => !fmtCount[f] || fmtCount[f] < 2);

  // CTAs dominantes
  const ctaCount: Record<string, number> = {};
  for (const a of allAds) { if (a.cta) ctaCount[a.cta] = (ctaCount[a.cta]||0)+1; }
  const topCtas = Object.entries(ctaCount).sort((x:any,y:any)=>y[1]-x[1]).slice(0,3).map(([k])=>k);

  // Padrões de copy (da tabela ad_patterns)
  const patternTones = adPatterns.reduce((acc:any, p:any)=>{acc[p.tone]=(acc[p.tone]||0)+1;return acc;},{});
  const dominantTone = Object.entries(patternTones).sort((x:any,y:any)=>y[1]-x[1])[0]?.[0] || "rational";
  const hasUrgency   = adPatterns.some((p:any) => p.tone === "urgent");
  const hasEmotional = adPatterns.some((p:any) => p.tone === "emotional");
  const hasPremium   = adPatterns.some((p:any) => p.tone === "premium");

  // Concorrente mais ativo
  const compActivity: Record<string, number> = {};
  for (const a of activeAds) { const n = a.competitorName || "?"; compActivity[n] = (compActivity[n]||0)+1; }
  const mostActive = Object.entries(compActivity).sort((x:any,y:any)=>y[1]-x[1])[0];

  // Análise de longevidade (ads mais antigos = mais testados)
  const longRunning = allAds.filter((a:any) => {
    if (!a.startDate) return false;
    const days = (Date.now() - new Date(a.startDate).getTime()) / 86400000;
    return days > 14;
  });

  // Gaps reais baseados nos dados
  const gaps: string[] = [];
  if (unusedFmts.length > 0) gaps.push(`Formatos ${unusedFmts.join("/")} pouco explorados pelos concorrentes (< 2 ads)`);
  if (!hasEmotional) gaps.push("Copy emocional ausente nos concorrentes — oportunidade para diferenciação por identidade");
  if (!hasPremium)   gaps.push("Posicionamento premium não explorado — espaço para oferta de alto valor");
  if (topCtas.length <= 2) gaps.push("Pouca variação de CTA — mercado testando pouco WhatsApp vs formulário vs agendamento");
  if (activeRate < 40) gaps.push("Concorrentes com baixa atividade atual — janela favorável para aumentar pressão");

  // Oportunidades
  const opps: string[] = [];
  if (longRunning.length > 3) opps.push(`${longRunning.length} anúncios rodando há mais de 14 dias — padrões vencedores identificados para replicar`);
  if (!hasEmotional) opps.push("Mercado focado em racional — copy emocional terá baixa competição e maior recall");
  if (unusedFmts.includes("video")) opps.push("Vídeo curto (15-30s) pouco usado pelos concorrentes — alto potencial de engajamento");
  if (unusedFmts.includes("carousel")) opps.push("Carrossel pouco explorado — ideal para mostrar múltiplos produtos/benefícios");

  return {
    competitiveGaps: gaps.length > 0 ? gaps.map((g,i)=>`${i+1}. ${g}`).join("\n") : `Concorrentes bem distribuídos — diferenciação por qualidade de copy e frequência.`,
    unexploredOpportunities: opps.length > 0 ? opps.map((o,i)=>`${i+1}. ${o}`).join("\n") : `Continue monitorando — banco de padrões crescendo com cada análise.`,
    suggestedPositioning: `Diferencie ${company} pelo tom ${dominantTone === "rational" ? "emocional" : "racional"} e formato ${unusedFmts[0]||"vídeo"}. Concorrentes dominam ${topFmt} (${topFmtPct}%) com CTAs ${topCtas.join("/")} — explore o gap.`,
    threats: mostActive ? `${mostActive[0]} mais ativo (${mostActive[1]} anúncios rodando). ${activeRate}% dos anúncios dos concorrentes estão ativos — mercado ${activeRate > 60 ? "aquecido" : "moderado"}.` : `${competitors.length} concorrentes monitorados. ${total} anúncios na base.`,
    competitiveMap: `${competitors.length} concorrentes | ${total} anúncios | ${activeAds.length} ativos (${activeRate}%) | Formato líder: ${topFmt} ${topFmtPct}% | Tom dominante: ${dominantTone} | Padrões salvos: ${adPatterns.length}`,
  };
}

// ════════════════════════════════════════════════════════════════════════════
// MOTOR HÍBRIDO — geração de anúncios sem LLM + refinamento opcional
// Etapas: 1) extrai padrões dos scraped_ads  2) recombina  3) gera variações
//          4) usa LLM APENAS para humanização final (prompt <500 tokens)
// Redução estimada de tokens: 70-80% vs geração 100% via IA
// ════════════════════════════════════════════════════════════════════════════

// ── Classifica estrutura de copy pelo texto ──────────────────────────────────
function detectCopyStructure(headline: string, body: string): "AIDA" | "PAS" | "FAB" | "direct" {
  const h = (headline + " " + body).toLowerCase();
  if (/problema|dor|sofrendo|cansado|difícil/i.test(h)) return "PAS";
  if (/benefício|vantagem|característica|feature/i.test(h))  return "FAB";
  if (/atenção|interesse|desejo|ação/i.test(h))              return "AIDA";
  return "direct";
}

// ── Detecta tom predominante do anúncio ─────────────────────────────────────
function detectTone(headline: string, body: string): "urgent" | "emotional" | "rational" | "premium" {
  const t = (headline + " " + body).toLowerCase();
  if (/agora|hoje|últimas|vagas|limite|expira|acabando/i.test(t))      return "urgent";
  if (/sonho|amor|família|feliz|realiz|transforma|vida/i.test(t))       return "emotional";
  if (/comprove|dado|resultado|garantia|prova|estudos/i.test(t))        return "rational";
  if (/exclusiv|premium|luxo|seleto|único|vip|alto padrão/i.test(t))   return "premium";
  return "rational";
}

// ── Substitui placeholders do template com dados reais do cliente ────────────
function fillTemplate(tpl: string, vars: Record<string, string>): string {
  let out = tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] || "");
  // Limpa resíduos de placeholders vazios: espaços duplos, preposições órfãs,
  // pontuação solta — evita "Seu imóvel em  por " quando a var não existe.
  out = out
    .replace(/\s{2,}/g, " ")                                   // espaços duplos
    .replace(/\s+(em|por|de|com|para|na|no)\s+([,.!?]|$)/gi, "$2") // preposição órfã antes de pontuação/fim
    .replace(/\s+([,.!?])/g, "$1")                             // espaço antes de pontuação
    .replace(/([,;])\s*([,;.])/g, "$2")                        // pontuação duplicada
    .trim();
  return out;
}

// ── Gera variações de tom sem LLM ────────────────────────────────────────────
function applyToneVariation(
  headline: string, body: string, cta: string,
  targetTone: "urgent" | "emotional" | "rational" | "premium"
): { headline: string; body: string; cta: string } {
  // NOTA: prefixos NÃO fazem afirmações factuais (comprovado/garantido/dados reais)
  // para evitar alucinação de claims — apenas ajustam o tom emocional.
  const prefixes: Record<string, string[]> = {
    urgent:    ["Últimas unidades:", "Por tempo limitado:", "Não perca:"],
    emotional: ["Realize seu sonho:", "Você merece:", "Um novo começo:"],
    rational:  ["Vale a pena conferir:", "Pensado para você:", "A escolha certa:"],
    premium:   ["Exclusivo:", "Alto padrão:", "Para quem exige mais:"],
  };
  const ctaSuffix: Record<string, string> = {
    urgent:    " — Fale agora",
    emotional: " — Saiba como",
    rational:  " — Conheça",
    premium:   " — Consulte",
  };
  const prefix = prefixes[targetTone][Math.floor(Math.random() * prefixes[targetTone].length)];
  return {
    headline: `${prefix} ${headline}`,
    body,
    cta: cta + ctaSuffix[targetTone],
  };
}

// ── Extrai e salva padrões de scraped_ads automaticamente ────────────────────
export async function extractAndSavePatterns(
  ads: any[], niche: string
): Promise<number> {
  let saved = 0;
  for (const ad of ads) {
    // Só ads reais e longevos viram padrão
    if (!ad.headline || ad.headline.length < 10) continue;
    const source = (ad.source || "").toLowerCase();
    if (source.includes("estimated") || source.includes("mock")) continue;

    const longevityDays = ad.startDate
      ? Math.round((Date.now() - new Date(ad.startDate).getTime()) / 86400000)
      : 0;

    // Mínimo 7 dias ativo para virar padrão
    if (longevityDays < 7 && !ad.isActive) continue;

    const structure = detectCopyStructure(ad.headline, ad.bodyText || "");
    const tone      = detectTone(ad.headline, ad.bodyText || "");

    // Converte headline em template: substitui nome da empresa por {empresa}
    // e números específicos por {numero}
    const headline_tpl = ad.headline
      .replace(/\d{4,}/g, "{numero}")
      .trim();

    const tags: string[] = [];
    if (/exclusiv|premium|luxo/i.test(ad.headline))   tags.push("exclusividade");
    if (/agora|hoje|limite/i.test(ad.headline))        tags.push("urgência");
    if (/resultado|prova|garantia/i.test(ad.headline)) tags.push("prova_social");
    if (/sonho|família|vida/i.test(ad.headline))       tags.push("emocional");
    if (/\d/.test(ad.headline))                        tags.push("numeros");

    try {
      await db.upsertAdPattern({
        niche, structure, tone,
        headline_tpl,
        body_tpl:      ad.bodyText?.slice(0, 300) || undefined,
        cta_tpl:       ad.cta || undefined,
        tags,
        longevity_days: longevityDays,
        source_ad_id:  ad.id || undefined,
      });
      saved++;
    } catch {}
  }
  if (saved > 0) log.info("ai", "Padrões extraídos e salvos", { niche, saved });
  return saved;
}

// ── Motor principal: gera anúncios sem LLM (ou com LLM mínimo) ──────────────
interface HybridGenerateAdsOpts {
  niche:          string;
  clientName:     string;
  product:        string;
  targetAudience?: string;
  tones?:         Array<"urgent" | "emotional" | "rational" | "premium">;
  useLLMRefine?:  boolean;
  count?:         number;
}
interface HybridGenerateAdsResult {
  ads: Array<{ headline: string; body: string; cta: string; tone: string; structure: string; source: "pattern"|"llm" }>;
  tokensUsed: number;
  source: "hybrid"|"llm_only";
}
export async function hybridGenerateAds(opts: HybridGenerateAdsOpts): Promise<HybridGenerateAdsResult> {
  const { niche, clientName, product, targetAudience, tones = ["urgent","emotional","rational","premium"], useLLMRefine = false, count = 4 } = opts;

  const vars = { empresa: clientName, produto: product, publico: targetAudience || "seu público" };
  const patternAds: any[] = [];
  let tokensUsed = 0;

  // Busca padrões do banco para este nicho
  for (const tone of tones.slice(0, count)) {
    const patterns = await db.getAdPatterns(niche, tone, 3);

    if (patterns.length > 0) {
      // Usa padrão do banco — sem LLM
      const p = patterns[Math.floor(Math.random() * patterns.length)];
      const varied = applyToneVariation(
        fillTemplate(p.headline_tpl, vars),
        fillTemplate(p.body_tpl || "", vars),
        fillTemplate(p.cta_tpl || "Saiba mais", vars),
        tone
      );
      patternAds.push({ ...varied, tone, structure: p.structure, source: "pattern", patternId: p.id });
      await db.incrementPatternUsage(p.id);
    } else {
      // Sem padrão no banco — gera localmente com template base por nicho
      const base = buildBaseTemplate(niche, tone, vars);
      patternAds.push({ ...base, tone, structure: "direct", source: "pattern" });
    }
  }

  // LLM usado APENAS para humanização — prompt <500 tokens
  if (useLLMRefine && patternAds.length > 0) {
    if (!shouldUseLLM("low")) {
      log.info("ai", "hybridGenerateAds: ecoMode ativo — retornando templates sem refinamento LLM");
      return { ads: patternAds, tokensUsed: 0, source: "hybrid" };
    }
    const refinePrompt = `Humanize e melhore estes anúncios mantendo a estrutura. Responda em JSON array com os mesmos campos (headline, body, cta):
${JSON.stringify(patternAds.map(a => ({ headline: a.headline, body: a.body, cta: a.cta })))}
Contexto: empresa="${clientName}", produto="${product}", nicho="${niche}".
Regra: não mude o tom, apenas torne mais natural e persuasivo. Máx 10 palavras por headline.`;

    tokensUsed = Math.round(refinePrompt.length / 4); // estimativa

    try {
      const raw = await gemini(refinePrompt, { temperature: 0.4, maxOutputTokens: 1000 });
      const refined = JSON.parse(raw.replace(/```json|```/g, "").trim());
      if (Array.isArray(refined)) {
        return {
          ads: refined.map((r: any, i: number) => ({
            headline:  r.headline  || patternAds[i].headline,
            body:      r.body      || patternAds[i].body,
            cta:       r.cta       || patternAds[i].cta,
            tone:      patternAds[i].tone,
            structure: patternAds[i].structure,
            source:    "llm" as const,
          })),
          tokensUsed,
          source: "hybrid",
        };
      }
    } catch {
      log.warn("ai", "LLM refinamento falhou — retornando padrões sem refinamento");
    }
  }

  return { ads: patternAds, tokensUsed, source: "hybrid" };
}

// ── Templates base por nicho (fallback quando banco vazio) ───────────────────
export function buildBaseTemplate(
  niche: string, tone: string, vars: Record<string, string>
): { headline: string; body: string; cta: string } {
  const isImoveis  = /imov|imobi|apart|casa/i.test(niche);
  const segment = detectSegmentFromNiche([niche, vars.produto, vars.empresa].filter(Boolean).join(" "));
  const isFood = segment === "alimentacao";
  const isServico  = /clinica|saude|beleza|estetica|restaurante/i.test(niche);
  const isTech     = /tech|software|app|saas|digital/i.test(niche);

  type HBC = { h: string; b: string; c: string };
  // Achado real (campanha 747): os templates "imoveis" abaixo inventavam
  // escassez ("Última unidade disponível"), moradia/compra própria ("O lar
  // que você sempre sonhou", "sonho da casa própria") e exclusividade/alto
  // padrão sem nenhuma base no briefing — para QUALQUER imóvel, incluindo
  // sala comercial para locação. Corrigido (campo 2026-09-05): removidas as
  // alegações não verificáveis; o Fact Guard (server/campaignFactGuard.ts)
  // roda depois da geração para os dois motores (eco e LLM) e bloquearia
  // essas frases mesmo que voltassem aqui — mas o texto correto já nasce
  // neutro. Para segmento imobiliário identificado, buildCampaignFromAds usa
  // buildRealEstateCarouselAngles (server/carouselCopy.ts) com fatos
  // canônicos em vez destes templates; eles ficam como fallback só para o
  // endpoint standalone hybridGenerate, que não tem acesso a campaignFacts.
  const bases: Record<string, Record<string, HBC>> = {
    urgent: {
      imoveis:  { h: `Conheça ${vars.produto}`, b: `${vars.empresa} apresenta ${vars.produto}. Fale agora para saber disponibilidade e condições.`, c: "Falar agora" },
      alimentacao: { h: `Pedir docinhos da ${vars.empresa}`, b: `${vars.empresa} prepara ${vars.produto} com capricho para encomendas, presentes e momentos especiais. Chame no WhatsApp e veja as opções disponíveis.`, c: "Pedir no WhatsApp" },
      financeiro: { h: `Entenda ${vars.produto}`, b: `${vars.empresa} apresenta ${vars.produto} com uma conversa objetiva sobre organização financeira, sem promessa de resultado financeiro.`, c: "Receber orientação" },
      servico:  { h: `Agenda quase cheia — ${vars.produto}`, b: `Poucos horários disponíveis esta semana em ${vars.empresa}.`, c: "Garantir vaga" },
      default:  { h: `${vars.produto} — disponível para encomenda`, b: `${vars.empresa} — atendimento personalizado. Fale conosco para mais informações.`, c: "Aproveitar agora" },
    },
    emotional: {
      imoveis:  { h: `Conheça de perto ${vars.produto}`, b: `${vars.empresa} apresenta ${vars.produto}. Agende uma visita e veja se combina com você.`, c: "Agendar visita" },
      alimentacao: { h: `Presente doce da ${vars.empresa}`, b: `Tem ocasião que pede um doce bonito, gostoso e bem apresentado. ${vars.empresa} ajuda você a escolher ${vars.produto} para presentear, comemorar ou servir.`, c: "Ver cardápio" },
      financeiro: { h: `Mais clareza financeira`, b: `Decisões financeiras pedem calma, contexto e orientação. ${vars.empresa} mostra como ${vars.produto} pode ajudar você a organizar o próximo passo.`, c: "Tirar dúvidas" },
      servico:  { h: `Cuide de quem você ama com ${vars.produto}`, b: `${vars.empresa} — porque você merece o melhor cuidado.`, c: "Agendar consulta" },
      // Achado real (auditoria 03/09): os 3 templates abaixo tinham numeros
      // e estatisticas fabricadas (nao vem de nenhum dado real do cliente).
      default:  { h: `${vars.produto} — feito com cuidado para você`, b: `${vars.empresa} — ${niche} com qualidade. Entre em contato.`, c: "Quero mudar" },
    },
    rational: {
      imoveis:  { h: `${vars.produto}: avalie os detalhes`, b: `Conheça os detalhes de ${vars.empresa} e tire suas dúvidas.`, c: "Ver detalhes" },
      alimentacao: { h: `Sabores para montar sua caixa`, b: `Escolha sabores, quantidades e formato do pedido com atendimento direto. ${vars.empresa} facilita a encomenda para você combinar tudo pelo WhatsApp.`, c: "Consultar opções" },
      financeiro: { h: `${vars.produto}: entenda a proposta`, b: `Conheça a proposta, tire dúvidas e avalie se o método faz sentido para seu momento financeiro. Sem promessa de ganho financeiro.`, c: "Solicitar análise" },
      servico:  { h: `Resultado que você pode conferir`, b: `${vars.empresa} com atendimento avaliado pelos próprios clientes.`, c: "Ver resultados" },
      default:  { h: `Dados reais: ${vars.produto} funciona`, b: `${vars.empresa} — resultados mensuráveis em 30 dias.`, c: "Ver dados" },
    },
    premium: {
      imoveis:  { h: `${vars.produto} com atendimento consultivo`, b: `${vars.empresa} oferece atendimento personalizado para apresentar ${vars.produto}.`, c: "Solicitar atendimento" },
      alimentacao: { h: `Doces bem apresentados`, b: `A apresentação também faz parte da experiência. ${vars.empresa} entrega ${vars.produto} com cuidado visual para festas, lembranças e encomendas especiais.`, c: "Fazer encomenda" },
      financeiro: { h: `Orientação financeira personalizada`, b: `${vars.empresa} oferece uma conversa consultiva sobre ${vars.produto}, com foco em clareza, perfil e tomada de decisão responsável.`, c: "Falar com consultor" },
      servico:  { h: `Experiência premium em ${vars.produto}`, b: `Atendimento VIP em ${vars.empresa}. Seleto por natureza.`, c: "Agendar VIP" },
      default:  { h: `${vars.produto} — nível executivo`, b: `${vars.empresa} para quem não aceita menos que o melhor.`, c: "Quero o premium" },
    },
  };

  const category = isImoveis ? "imoveis" : isFood ? "alimentacao" : segment === "financeiro" ? "financeiro" : isServico ? "servico" : "default";
  const tpl = bases[tone]?.[category] || bases["rational"]["default"];
  return { headline: tpl.h, body: tpl.b, cta: tpl.c };
}


// ── Gemini com Google Search grounding ────────────────────────────────────────
// Achado real (pedido de Michel, 16/09): o chat precisa de capacidade de
// pesquisa pra informacoes que exigem dado atual/externo (ex: preco de
// mercado, novidade recente, algo que o modelo nao sabe de cor) — o
// unico grounding com busca real ja existente (geminiWithGrounding, logo
// abaixo) forca resposta em JSON, pensado pra extracao de dados
// estruturados de analise de concorrente, nao pra uma resposta em texto
// natural de conversa. Reaproveita a MESMA chamada de API comprovada
// (tools: [{google_search:{}}], mesmo pool de chaves/fallback) mas sem
// forcar JSON — devolve texto corrido + as buscas que o modelo fez
// (transparencia/log), pra uso especifico do chat.
export async function pesquisarWebParaChat(pergunta: string): Promise<{ resposta: string; buscas: string[] } | null> {
  const availableKeys = ALL_GEMINI_KEYS.filter(k => !_exhaustedKeys.has(k) && geminiCredentialHealth.available(k));
  const apiKey = availableKeys[0];
  if (!apiKey) return null;

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text:
          `Pesquise e responda em portugues do Brasil, de forma direta e objetiva (max 4 frases). ` +
          `Se a busca nao trouxer informacao confiavel, diga isso claramente em vez de inventar.\n\nPergunta: ${pergunta}` }] }],
        tools: [{ google_search: {} }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 400 },
      }),
    });
    const data: any = await res.json();
    if (data.error) {
      log.warn("ai", "pesquisarWebParaChat erro", { error: String(data.error.message ?? "").slice(0, 100) });
      return null;
    }
    const resposta = (data.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || "").join("").trim();
    const buscas = data.candidates?.[0]?.groundingMetadata?.webSearchQueries || [];
    if (!resposta) return null;
    log.info("ai", "pesquisarWebParaChat OK", { buscas });
    return { resposta, buscas };
  } catch (e: any) {
    log.warn("ai", "pesquisarWebParaChat falhou", { erro: String(e?.message ?? "").slice(0, 100) });
    return null;
  }
}

export async function geminiWithGrounding(prompt: string): Promise<any | null> {
  const allKeys = ALL_GEMINI_KEYS;
  const availableKeys = allKeys.filter(k => !_exhaustedKeys.has(k));

  // Se todas as chaves esgotadas, pula Gemini e vai direto para Groq fallback
  if (allKeys.length > 0 && availableKeys.length === 0) {
    log.warn("ai", "geminiWithGrounding: todas chaves esgotadas — pulando para Groq");
    // Groq fallback direto (sem Google Search)
    try {
      const groqDirect = await callGroqAPI(
        prompt + "\n\nResponda APENAS com JSON válido, sem markdown.",
        "Você é um assistente de pesquisa de mercado brasileiro. Responda sempre em JSON válido.",
        0
      );
      if (groqDirect) {
        const c = groqDirect.replace(/```json|```/g, "").trim();
        try { return JSON.parse(c); } catch {}
      }
    } catch {}
    return null;
  }

  const apiKey = availableKeys[0];
  if (!apiKey) return null;

  // gemini-2.0-flash removido — quota esgota frequentemente e desperdiça request
  // gemini-2.5-flash suporta Google Search grounding corretamente
  for (const model of ["gemini-2.5-flash"]) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
          generationConfig: { temperature: 0, maxOutputTokens: 512 },
        }),
      });
      const data: any = await res.json();
      if (data.error) { log.warn("ai", "geminiWithGrounding erro", { model, error: data.error.message?.slice(0, 60) }); continue; }

      const text = (data.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || "").join("").trim();
      const queries = data.candidates?.[0]?.groundingMetadata?.webSearchQueries || [];
      if (queries.length > 0) log.info("ai", "geminiWithGrounding buscas", { model, queries });
      if (!text) continue;

      let cleaned = text.replace(/```json|```/g, "").trim();
      // Tenta parse direto
      try { return JSON.parse(cleaned); } catch {}
      // Repara JSON truncado (Unterminated string)
      const opens  = (cleaned.match(/[{]/g) || []).length;
      const closes = (cleaned.match(/[}]/g) || []).length;
      if (opens > closes) cleaned += "}".repeat(opens - closes);
      const aopens  = (cleaned.match(/[\[]/g) || []).length;
      const acloses = (cleaned.match(/[\]]/g) || []).length;
      if (aopens > acloses) cleaned += "]".repeat(aopens - acloses);
      try { return JSON.parse(cleaned); } catch {}
      // Extrai pageId direto se disponível
      const m = text.match(/"pageId"\s*:\s*"?(\d{10,16})"?/);
      if (m?.[1]) return { pageId: m[1], confidence: "medium" };
    } catch {}
  }

  // Fallback: Groq quando Gemini indisponível (sem Google Search, mas responde com conhecimento)
  try {
    const groqText = await callGroqAPI(
      prompt + "\n\nIMPORTANTE: Responda APENAS com JSON válido, sem markdown.",
      "Você é um assistente de pesquisa de mercado brasileiro. Responda sempre em JSON válido.",
      0
    );
    if (groqText) {
      const clean = groqText.replace(/```json|```/g, "").trim();
      try { return JSON.parse(clean); } catch {}
      // Tenta reparar JSON truncado
      const opens  = (clean.match(/[{]/g) || []).length;
      const closes = (clean.match(/[}]/g) || []).length;
      const repaired = opens > closes ? clean + "}".repeat(opens - closes) : clean;
      try { return JSON.parse(repaired); } catch {}
    }
  } catch {}

  return null;
}


// ── Parser HTML determinístico — extrai ads do site sem LLM ─────────────────
function parseHtmlIntoAds(html: string, competitorId: number, websiteUrl: string): any[] {
  const ads: any[] = [];
  if (!html || html.length < 50) return ads;
  const title   = html.match(/<title[^>]*>([^<]{3,120})<\/title>/i)?.[1]?.trim() || "";
  const metaDesc= html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{10,300})["']/i)?.[1]?.trim()
    || html.match(/<meta[^>]+content=["']([^"']{10,300})["'][^>]+name=["']description["']/i)?.[1]?.trim() || "";
  const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']{3,120})["']/i)?.[1]?.trim() || "";
  const ogDesc  = html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']{10,300})["']/i)?.[1]?.trim() || "";
  const h1s = [...html.matchAll(/<h1[^>]*>([^<]{5,120})<\/h1>/gi)].map(m => m[1].replace(/<[^>]+>/g,"").trim()).filter(Boolean);
  const h2s = [...html.matchAll(/<h2[^>]*>([^<]{5,100})<\/h2>/gi)].map(m => m[1].replace(/<[^>]+>/g,"").trim()).filter(Boolean).slice(0,5);
  const ctaRx  = /saiba mais|fale conosco|entre em contato|agendar|comprar|ver mais|solicitar|whatsapp|contato|orçamento/i;
  const ctas   = [...html.matchAll(/<a[^>]*>([^<]{3,40})<\/a>/gi)].map(m=>m[1].replace(/<[^>]+>/g,"").trim()).filter(t=>ctaRx.test(t)).slice(0,5);
  const best   = ogTitle || h1s[0] || title.split("|")[0].trim() || title.split("-")[0].trim() || "";
  const desc   = ogDesc  || metaDesc || h2s[0] || "";
  const cta    = ctas[0] || "Saiba mais";
  if (best.length > 5) {
    ads.push({ competitorId, adType:"image", isActive:1, headline:best.slice(0,120), bodyText:desc.slice(0,300)||null, cta, landingPageUrl:websiteUrl, source:"website_scraping", rawData:JSON.stringify({source:"website_scraping",via:"html_parser",url:websiteUrl}) });
  }
  for (const h2 of h2s.slice(0,3)) {
    if (h2===best||h2.length<10) continue;
    ads.push({ competitorId, adType:"image", isActive:1, headline:h2.slice(0,120), bodyText:desc.slice(0,300)||null, cta:ctas[ads.length]||cta, landingPageUrl:websiteUrl, source:"website_scraping", rawData:JSON.stringify({source:"website_scraping",via:"html_parser_h2",url:websiteUrl}) });
  }
  return ads;
}

function cleanFinancialProductLabel(product: unknown, company: unknown): string {
  let text = normalizeCopyText(product || "método financeiro");
  const companyName = normalizeCopyText(company);
  if (companyName) {
    const escaped = companyName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(`^${escaped}\\s+(?:para|de|sobre)?\\s*`, "i"), "").trim();
  }
  text = text
    .replace(/\s+(?:e\s+)?investimentos?\b/gi, "")
    .replace(/\s+para\s+organiza[cç][aã]o financeira\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (companyName && /^organiza[cç][aã]o financeira$/i.test(text)) {
    text = companyName;
  }
  return text || companyName || "método financeiro";
}

function buildFinancialCarouselAngles(company: string, product: string, total = 4): Array<{
  headline: string;
  description: string;
  copy: string;
  hook: string;
  pain: string;
  solution: string;
  cta: string;
}> {
  const companyName = trimMetaField(company || "a equipe", 28);
  const productLabel = trimMetaField(cleanFinancialProductLabel(product, companyName), 28);
  const cards = [
    {
      headline: trimMetaField(`Entenda ${productLabel}`, 40),
      description: "Clareza antes de decidir",
      copy: `${companyName} apresenta uma proposta para quem quer organizar decisões financeiras com mais critério. Fale agora pelo WhatsApp, tire dúvidas e veja se o método combina com seu momento.`,
      hook: `Você quer entender ${productLabel} com clareza?`,
      pain: "Querer avançar nas finanças sem cair em promessa exagerada.",
      solution: "Uma conversa objetiva para explicar a proposta e alinhar expectativas.",
      cta: "Receber orientação",
    },
    {
      headline: "Organize o próximo passo",
      description: "Perfil e objetivo",
      copy: `Antes de decidir, vale olhar objetivo, perfil e tolerância a risco. O atendimento do ${companyName} ajuda você a entender o método com linguagem simples. Chame no WhatsApp.`,
      hook: "Você sabe qual próximo passo financeiro faz sentido para o seu perfil?",
      pain: "Ter interesse em melhorar a organização financeira, mas faltar direção.",
      solution: "Orientação consultiva para avaliar cenário, dúvidas e próximos passos.",
      cta: "Solicitar análise",
    },
    {
      headline: "Método com transparência",
      description: "Sem exagero",
      copy: `${companyName} trabalha com educação financeira, disciplina e decisão consciente. Fale agora com a equipe e entenda a proposta antes de assumir qualquer compromisso.`,
      hook: "Você prefere entender o método antes de decidir?",
      pain: "Ver anúncios financeiros exagerados e precisar de informação confiável.",
      solution: "Copy clara, sem promessa absoluta e com atendimento para tirar dúvidas.",
      cta: "Tirar dúvidas",
    },
    {
      headline: `Fale com ${companyName}`,
      description: "Atendimento direto",
      copy: `Converse com ${companyName} para receber as informações principais, entender como o método é conduzido e decidir com calma. O primeiro passo é uma conversa pelo WhatsApp.`,
      hook: "Você pode falar agora com a equipe e entender a proposta.",
      pain: "Gostar da ideia, mas precisar confirmar detalhes antes de seguir.",
      solution: "Contato direto para explicar o método, o formato e o próximo passo.",
      cta: "Falar com especialista",
    },
  ];
  return Array.from({ length: Math.max(total, 1) }, (_, index) => cards[index % cards.length]);
}

function isFinanceCreativeSafeWithoutGenericReview(creative: any, finalScore: { finalScore: number; complianceRisk?: string }): boolean {
  const segment = String(creative?.segmentAlignment || "").toLowerCase();
  if (segment !== "financeiro") return false;
  if (finalScore.finalScore < 65 || finalScore.complianceRisk !== "Baixo") return false;
  if (creative?.hasPlaceholder) return false;
  if (Array.isArray(creative?.segmentAlignmentIssues) && creative.segmentAlignmentIssues.length > 0) return false;
  if (getCreativeEditorialIssues(creative).length > 0) return false;

  const text = normalizeCopyText([
    creative?.headline,
    creative?.description,
    creative?.shortDescription,
    creative?.copy,
    creative?.bodyText,
    creative?.hook,
    creative?.cta,
  ].filter(Boolean).join(" "));
  return /\b(financeir|m[eé]todo|perfil|orienta[cç][aã]o|an[aá]lise|whatsapp|especialista)\b/i.test(text)
    && !/\b(renda garantida|retorno garantido|lucro garantido|multiplicar dinheiro|fique rico|sem risco|ganho certo|patrim[oô]nio garantido)\b/i.test(text);
}

// ── Gera campanha a partir dos ads coletados — sem LLM ──────────────────────
export async function buildCampaignFromAds(
  projectId: number,
  objective: string,
  clientProfile: any,
  ads: any[],
  opts?: {
    desiredCreatives?: number;
    // Orçamento e duração REALMENTE solicitados pelo cliente (input.budget/
    // input.duration do briefing atual). Achado real (campanha 747): antes
    // deste campo existir, esta função usava só clientProfile.monthlyBudget
    // (ou 1500 fixo), ignorando o valor que o cliente efetivamente enviou
    // para esta campanha — nunca substituir silenciosamente por outro valor.
    requestedBudget?: number;
    campaignDurationDays?: number;
    // Faixa etária REALMENTE solicitada (input.ageMin/ageMax). Sem isso, o
    // público exibido/salvo usava uma faixa fixa (25-50 anos) mesmo quando
    // o cliente pedia outra (ex.: aberto 30-60 anos).
    ageMin?: number;
    ageMax?: number;
    // Quando o segmento é imobiliário e os fatos canônicos já foram
    // extraídos (buildCampaignFacts, no fluxo principal de generateCampaign),
    // usa o mesmo gerador fact-safe do caminho com IA (buildRealEstateCarou-
    // selAngles) em vez do template genérico por tom — nunca cria um segundo
    // conjunto de regras de copy imobiliária independente.
    isRealEstate?: boolean;
    campaignFacts?: CampaignFacts;
    // Achado real (campanhas #750/#751): regenerar com os mesmos fatos
    // sempre devolvia os mesmos 4 cards. Um valor diferente aqui (ex.: o
    // número de tentativas já feitas para este projeto) faz o gerador girar
    // para outro subconjunto dos 10 ângulos, sem alterar nenhum fato. Sem
    // valor explícito, usa o relógio — ainda dá variedade real entre
    // cliques de "regenerar", só não garante nunca repetir um ângulo já
    // visto (isso exigiria guardar histórico por projeto).
    regenerationSeed?: number;
  },
): Promise<any> {
  const niche   = clientProfile?.niche || "negócios";
  const company = clientProfile?.companyName || "sua empresa";
  const product = clientProfile?.productService || "seu produto";
  // Prioridade: orçamento pedido nesta campanha > orçamento cadastrado no
  // perfil do cliente > default. Nunca inventa nem arredonda pra cima sem
  // avisar — ver comentário de `opts.requestedBudget` acima.
  const budget  = opts?.requestedBudget ?? clientProfile?.monthlyBudget ?? 1500;
  const campaignDurationDays = opts?.campaignDurationDays && opts.campaignDurationDays > 0 ? opts.campaignDurationDays : 30;
  const ageMin = opts?.ageMin ?? 18;
  const ageMax = opts?.ageMax ?? 65;
  const audienceLabel = `${ageMin}-${ageMax} anos`;
  const platform = clientProfile?.platform || "meta";

  const formats = ads.reduce((acc:any,a:any)=>{acc[a.adType||"image"]=(acc[a.adType||"image"]||0)+1;return acc;},{});
  let topFmt  = Object.entries(formats).sort((x:any,y:any)=>y[1]-x[1])[0]?.[0]||"image";
  const realCtas= [...new Set(ads.map((a:any)=>a.cta).filter(Boolean))].slice(0,4) as string[];

  // Usar CTAs do segmento — previne "Baixar guia" em imobiliária, etc.
  const detectedSeg = detectSegmentFromNiche(niche);
  const segRulesHybrid = SEGMENT_COPY_RULES[detectedSeg] || null;
  const segCtas = segRulesHybrid
    ? ctasSemPromessaNaoConfirmada(
        objective === "sales" ? segRulesHybrid.ctaSales : segRulesHybrid.ctaLeads,
        { confirmedClaimsRaw: opts?.campaignFacts?.confirmedClaimsRaw ?? "", price: opts?.campaignFacts?.realEstate?.price || opts?.campaignFacts?.genericProductPrice },
      )
    : realCtas.length > 0 ? realCtas : ["Saiba mais", "Entre em contato"];
  let topCta  = segCtas[0] || realCtas[0] || "Saiba mais";
  const activeAds = ads.filter((a:any) => a.isActive);
  const avgActivity = ads.length > 0 ? Math.round(activeAds.length / ads.length * 100) : 50;

  // ── Consulta learning_base e winner_patterns ──────────────────────────────
  let mlData: any = null;
  let winnerPattern: any = null;
  let usingML = false;
  try {
    const { getPool } = await import("./db");
    const pool = await getPool();
    if (pool) {
      // 1. learning_base: busca por engine ativo primeiro, fallback para geral
      const currentEngine = getCopyEngine();
      const lbEngine = await pool.query(
        `SELECT m.feature_copy_engine, COUNT(*) as samples,
                AVG(m.label_ctr) as avg_ctr, AVG(m.label_cpc) as avg_cpc,
                AVG(m.label_score) as avg_score, AVG(m.label_roas) as avg_roas,
                MAX(m.label_score) as best_score
         FROM ml_dataset m
         WHERE m.feature_platform=$1 AND m.feature_objective=$2
           AND m.feature_niche=$3 AND m.feature_copy_engine=$4
           AND m.label_is_winner=1
           AND COALESCE(m.label_score, 0) BETWEEN 1 AND 94.999
           AND (COALESCE(m.label_ctr, 0) > 0 OR COALESCE(m.real_ctr, 0) > 0 OR COALESCE(m.label_cpc, 0) > 0 OR COALESCE(m.real_cpc, 0) > 0 OR COALESCE(m.label_roas, 0) > 0 OR COALESCE(m.real_roas, 0) > 0)
         GROUP BY m.feature_copy_engine
         HAVING COUNT(*) >= 2`,
        [platform, objective, niche, currentEngine]
      );
      const lb = await pool.query(
        `SELECT * FROM learning_base
         WHERE platform=$1 AND objective=$2 AND niche=$3
           AND NOT (avg_score >= 95 AND COALESCE(avg_ctr,0) <= 0 AND COALESCE(avg_roas,0) <= 0)
           AND NOT (sample_count > 5 AND COALESCE(avg_ctr,0) <= 0 AND COALESCE(avg_roas,0) <= 0 AND COALESCE(avg_cpc,0) <= 0)
         LIMIT 1`,
        [platform, objective, niche]
      );
      if (hasUsefulLearningMetrics(lb.rows[0])) {
        mlData = lb.rows[0];
        // Sobrescreve métricas com dados específicos do engine se disponíveis
        if (lbEngine.rows[0]) {
          mlData.avg_ctr     = lbEngine.rows[0].avg_ctr     || mlData.avg_ctr;
          mlData.avg_cpc     = lbEngine.rows[0].avg_cpc     || mlData.avg_cpc;
          mlData.avg_score   = lbEngine.rows[0].avg_score   || mlData.avg_score;
          mlData.engine_samples = Number(lbEngine.rows[0].samples);
          mlData.engine_best_score = lbEngine.rows[0].best_score;
        }
        log.info("ai", "ML: learning_base encontrada", {
          niche, objective, platform,
          samples: mlData.sample_count,
          engine: currentEngine,
          engineSamples: mlData.engine_samples || 0,
          avgCtr: mlData.avg_ctr, avgCpc: mlData.avg_cpc,
        });
        usingML = true;
      }

      // 2. winner_patterns: prioriza padrões do engine atual
      const wp = await pool.query(
        `SELECT wp.*, m.feature_copy_engine
         FROM winner_patterns wp
         LEFT JOIN ml_dataset m ON m.campaign_id = wp.campaign_id
         WHERE wp.platform=$1 AND wp.objective=$2 AND wp.niche=$3
           AND wp.status='active'
           AND wp.score < 95
           AND (COALESCE(m.real_ctr, 0) > 0 OR COALESCE(m.label_ctr, 0) > 0 OR COALESCE(m.real_cpc, 0) > 0 OR COALESCE(m.label_cpc, 0) > 0)
         ORDER BY
           CASE WHEN m.feature_copy_engine=$4 THEN 0 ELSE 1 END,
           wp.score DESC
         LIMIT 3`,
        [platform, objective, niche, currentEngine]
      );
      if (wp.rows[0]) {
        winnerPattern = wp.rows[0];
        // Usa formato e CTA do padrão vencedor se disponíveis
        const wFmt = winnerPattern.ad_format;
        const wCta = winnerPattern.cta_type;
        if (wFmt) { topFmt = wFmt; }
        if (wCta) { topCta = wCta; }
        log.info("ai", "ML: winner_pattern aplicado", {
          patternId: winnerPattern.id, score: winnerPattern.score,
          adFormat: wFmt, ctaType: wCta,
        });
      }
    }
  } catch (mlErr: any) {
    log.warn("ai", "ML lookup falhou — usando benchmarks padrão", { error: mlErr.message });
  }

  const tones: Array<"urgent"|"emotional"|"rational"|"premium"> = ["urgent","emotional","rational","premium"];
  const desiredCreatives = Math.min(Math.max(Math.round(opts?.desiredCreatives || 4), 2), 10);

  // Segmento imobiliário: usa o mesmo gerador fact-safe do caminho com IA
  // (server/carouselCopy.ts + fatos canônicos do Fact Guard) em vez do
  // motor genérico hybridGenerateAds/buildBaseTemplate — que não distingue
  // venda/locação nem imóvel comercial/residencial e por isso já produziu
  // "casa própria"/"última unidade" para uma sala comercial em locação
  // (campanha 747). Fora de imóveis, mantém o motor híbrido original.
  const isRealEstateCampaign = !!(opts?.isRealEstate && opts?.campaignFacts);
  const rotationSeed = opts?.regenerationSeed ?? Math.floor(Date.now() / 1000);
  const realEstateAngles = isRealEstateCampaign
    ? buildRealEstateCarouselAngles(opts!.campaignFacts!, (clientProfile as any)?.city || "", { rotate: rotationSeed }).slice(0, desiredCreatives)
    : null;
  const financialAngles = !realEstateAngles && detectedSeg === "financeiro"
    ? buildFinancialCarouselAngles(company, product, desiredCreatives)
    : null;
  const hybrid = realEstateAngles
    ? null
    : financialAngles
      ? null
    : await hybridGenerateAds({ niche, clientName: company, product, tones, useLLMRefine: false, count: desiredCreatives });

  // Métricas: usa learning_base se disponível, senão estimativas por nicho
  const isImoveis = /imov|imobi|apart|casa/i.test(niche);
  const isServico = /clinica|saude|beleza|academia|restaurante/i.test(niche);
  const estimatedCPC = mlData?.avg_cpc > 0
    ? +Number(mlData.avg_cpc).toFixed(2)
    : isImoveis ? 1.80 : isServico ? 0.90 : 1.20;
  const estimatedCTR = mlData?.avg_ctr > 0
    ? +Number(mlData.avg_ctr).toFixed(2)
    : isImoveis ? 2.8  : isServico ? 3.5  : 2.5;
  const estimatedCPM = mlData?.avg_cpm > 0
    ? +Number(mlData.avg_cpm).toFixed(2)
    : Math.round(estimatedCPC * estimatedCTR * 10) / 10;
  if (usingML) {
    log.info("ai", "buildCampaignFromAds: usando métricas reais do ML", {
      cpc: estimatedCPC, ctr: estimatedCTR, cpm: estimatedCPM, samples: mlData?.sample_count,
    });
  }
  const monthlyLeads = budget > 0 ? Math.round((budget * 0.7) / (estimatedCPC * 15)) : 0;

  // Funil de conversão baseado no objetivo
  const funnelByObjective: Record<string, any[]> = {
    leads: [
      { stage: "Awareness",     format: topFmt === "video" ? "Vídeo 15s" : "Imagem", audience: `Lookalike 1-3%, ${niche}`, budget: "40%", kpi: `CPM < R$${estimatedCPM.toFixed(2)}` },
      { stage: "Consideração",  format: "Carrossel",                                  audience: "Engajados 30 dias",         budget: "35%", kpi: `CTR > ${estimatedCTR}%` },
      { stage: "Conversão",     format: "Imagem c/ CTA",                              audience: "Remarketing 7 dias",        budget: "25%", kpi: `CPL < R$${(estimatedCPC * 15).toFixed(2)}` },
    ],
    sales: [
      { stage: "Descoberta",    format: topFmt === "video" ? "Vídeo 30s" : "Imagem", audience: `Lookalike 1-3%, ${niche}`, budget: "35%", kpi: `Alcance > 10.000/semana` },
      { stage: "Engajamento",   format: "Carrossel",                                  audience: "Visitantes 14 dias",        budget: "35%", kpi: `CPC < R$${estimatedCPC.toFixed(2)}` },
      { stage: "Compra",        format: "Imagem produto",                             audience: "Carrinho abandonado 3 dias",budget: "30%", kpi: `ROAS > 3x` },
    ],
    traffic: [
      { stage: "Alcance",       format: "Imagem",                                     audience: `Interesses ${niche}`,      budget: "60%", kpi: `CPC < R$${(estimatedCPC * 0.7).toFixed(2)}` },
      { stage: "Retargeting",   format: "Vídeo curto",                                audience: "Visitantes 7 dias",         budget: "40%", kpi: `CTR > ${(estimatedCTR + 1).toFixed(1)}%` },
    ],
  };
  const conversionFunnel = funnelByObjective[objective] || funnelByObjective["leads"];

  // Plano de execução semanal
  const executionPlan = [
    { week: "Semana 1", action: `Configurar públicos: Lookalike 1-3% de clientes atuais + Interesses ${niche}. Subir 2 criativos TOF (${topFmt}).`, budget: `R$${Math.round(budget*0.25)}`, kpi: `CPM < R$${estimatedCPM.toFixed(2)}, alcance > 5.000` },
    { week: "Semana 2", action: `Analisar CTR dos criativos TOF. Pausar CTR < 1.5%. Ativar carrossel MOF para engajados.`,                           budget: `R$${Math.round(budget*0.25)}`, kpi: `CTR > ${estimatedCTR}%, CPC < R$${(estimatedCPC*1.2).toFixed(2)}` },
    { week: "Semana 3", action: `Escalar criativo vencedor (+30% budget). Ativar remarketing BOF 7 dias. Testar novo hook.`,                          budget: `R$${Math.round(budget*0.28)}`, kpi: `CPL < R$${(estimatedCPC*12).toFixed(2)}, conversão > 2%` },
    { week: "Semana 4", action: `Consolidar: manter top 2 conjuntos, pausar resto. Planejar ciclo seguinte com novos criativos.`,                      budget: `R$${Math.round(budget*0.22)}`, kpi: `ROAS > 2.5x, leads mensais: ${monthlyLeads}` },
  ];

  // aiResponse com métricas para a auditoria
  const metrics = {
    estimatedCPC: `R$${estimatedCPC.toFixed(2)}`,
    estimatedCTR: `${estimatedCTR}%`,
    estimatedCPM: `R$${estimatedCPM.toFixed(2)}`,
    estimatedLeads: monthlyLeads,
    insight: usingML
      ? `Baseado em ${ads.length} anúncios + ${mlData?.sample_count || 0} campanhas reais do nicho ${niche} (ML). CPC médio real: R$${estimatedCPC.toFixed(2)} · CTR médio: ${estimatedCTR.toFixed(2)}%.${winnerPattern ? ` Padrão vencedor score ${winnerPattern.score}/100 aplicado.` : ""}`
      : `Baseado em ${ads.length} anúncios de concorrentes (${avgActivity}% ativos). Formato dominante: ${topFmt}. Benchmark estimado do nicho ${niche}.`,
    mlEnriched: usingML,
    mlSamples:  mlData?.sample_count || 0,
  };

  const typeCycle = ["direct_offer","emotional","social_proof","educational","direct_offer","storytelling","social_proof","direct_offer","educational","direct_offer"];
  const funnelStageCycle = ["TOF","MOF","MOF","BOF","BOF","TOF","MOF","BOF","TOF","BOF"];

  const creatives = realEstateAngles
    ? realEstateAngles.map((angle, i) => ({
        type: typeCycle[i % typeCycle.length],
        format: "Carrossel", orientation: "vertical_9_16",
        headline: angle.headline, bodyText: angle.copy, copy: angle.copy,
        cta: angle.cta,
        hook: angle.hook, pain: angle.pain, solution: angle.solution,
        funnelStage: funnelStageCycle[i % funnelStageCycle.length], complianceScore: "safe",
        targetAudience: audienceLabel, platforms: ["meta"],
        budget: Math.round(budget / desiredCreatives), duration: campaignDurationDays,
        tone: "rational", source: "hybrid_real_estate",
      }))
    : financialAngles
      ? financialAngles.map((angle, i) => ({
          type: typeCycle[i % typeCycle.length],
          format: "Carrossel", orientation: "vertical_9_16",
          headline: angle.headline, bodyText: angle.copy, copy: angle.copy,
          cta: angle.cta,
          hook: angle.hook, pain: angle.pain, solution: angle.solution,
          funnelStage: funnelStageCycle[i % funnelStageCycle.length], complianceScore: "safe",
          targetAudience: audienceLabel, platforms: ["meta"],
          budget: Math.round(budget / desiredCreatives), duration: campaignDurationDays,
          tone: "rational", source: "hybrid_finance",
          segmentAlignment: "financeiro",
          needsReview: false,
        }))
    : hybrid!.ads.map((ad, i) => {
        // Hook precisa ser distinto da headline (achado real, campanha 747:
        // "headline e hook idênticos, exibidos repetidamente na interface").
        const bodyFirstSentence = String(ad.body || "").split(/[.!?](?:\s|$)/)[0]?.trim();
        return {
          type: typeCycle[i % typeCycle.length],
          format: topFmt === "video" ? "Video 15s" : "Imagem Feed", orientation: "vertical_9_16",
          headline: ad.headline, bodyText: ad.body, copy: ad.body,
          cta: ad.cta && !segRulesHybrid?.forbidden?.some((f: string) => containsComplianceTerm(ad.cta?.toLowerCase() || "", f))
            ? ad.cta
            : segCtas[i % segCtas.length] || topCta,
          hook: bodyFirstSentence && bodyFirstSentence.toLowerCase() !== ad.headline.toLowerCase() ? bodyFirstSentence : ad.headline,
          pain: "Dificuldade em encontrar solução", solution: `${company} — ${product}`,
          funnelStage: funnelStageCycle[i % funnelStageCycle.length], complianceScore: "safe",
          targetAudience: audienceLabel, platforms: ["meta"],
          budget: Math.round(budget / desiredCreatives), duration: campaignDurationDays,
          tone: ad.tone, source: "hybrid",
        };
      });

  return {
    strategy: `Campanha ${objective} — análise de ${ads.length} anúncios de concorrentes. Formato dominante: ${topFmt}. CTAs mais usados: ${realCtas.join(", ")||topCta}. ${avgActivity}% dos anúncios dos concorrentes estão ativos — mercado ${avgActivity > 60 ? "aquecido" : "moderado"}.`,
    // Divisão fixa 40/35/25 (soma 100%) — achado real (campanha 747): antes
    // multiplicava por `total`, um número de orçamento por objetivo (ex.:
    // 40 para "leads"), não por 100; o resultado real observado foi
    // 16%+14%+10%=40% em vez de 100%. "Lookalike" também foi removido do
    // texto do público frio porque nenhuma lookalike audience é de fato
    // configurada aqui — a faixa etária usa o que o cliente pediu.
    adSets:[
      { name:"Público Frio",    audience:`Público amplo, ${audienceLabel}, ${niche}`, budget:"40%", objective:"Alcance",       funnelStage:"TOF" },
      { name:"Público Morno",   audience:"Visitantes 30 dias",                        budget:"35%", objective:"Consideração", funnelStage:"MOF" },
      { name:"Remarketing Hot", audience:"Engajamento 7 dias",                        budget:"25%", objective:"Conversão",     funnelStage:"BOF" },
    ],
    creatives,
    conversionFunnel,
    executionPlan,
    metrics,
    generatedBy: "hybrid_engine",
    usingML: usingML,
    mlSamples: mlData?.sample_count || 0,
    mlEngine: mlData?.engine_samples ? getCopyEngine() : null,
};
}

// ── Geração local de insights a partir dos ads coletados (sem LLM) ────────────
// Usado quando todos os LLMs estão indisponíveis mas há dados reais coletados
function generateLocalInsights(ads: any[], competitorName: string, isEstimated: boolean, clientProfile?: any): string {
  const total  = ads.length;
  const ativos = ads.filter((a: any) => a.isActive).length;

  // Contagem de formatos
  const fmtCount: Record<string, number> = {};
  for (const a of ads) {
    const f = (a.adType || "image").toLowerCase();
    fmtCount[f] = (fmtCount[f] || 0) + 1;
  }
  const fmtSorted = Object.entries(fmtCount).sort((x, y) => y[1] - x[1]);
  const fmtStr = fmtSorted.map(([f, n]) => `${f} (${Math.round(n / total * 100)}%)`).join(" | ") || "—";

  // CTAs únicos coletados
  const ctas = [...new Set(ads.map((a: any) => a.cta).filter(Boolean))].slice(0, 5);
  const ctaStr = ctas.length ? ctas.join(", ") : "—";

  // Headlines — extrai padrões reais
  const headlines = ads.map((a: any) => a.headline).filter(Boolean);
  const hasNumeros    = headlines.filter((h: string) => /\d/.test(h)).length;
  const hasPerguntas  = headlines.filter((h: string) => h.includes("?")).length;
  const hasExclamacao = headlines.filter((h: string) => h.includes("!")).length;
  const temExclusivo  = headlines.filter((h: string) => /exclusiv|premium|único|especial/i.test(h)).length;
  const temUrgencia   = headlines.filter((h: string) => /agora|hoje|último|limite|vagas/i.test(h)).length;

  const padroes: string[] = [];
  if (hasNumeros > total * 0.3)    padroes.push(`Headlines com números (${hasNumeros}/${total})`);
  if (hasPerguntas > total * 0.2)  padroes.push(`Perguntas retóricas (${hasPerguntas}/${total})`);
  if (hasExclamacao > total * 0.3) padroes.push(`Chamadas urgentes (${hasExclamacao}/${total})`);
  if (temExclusivo > 0)            padroes.push(`Tom de exclusividade (${temExclusivo} ads)`);
  if (temUrgencia > 0)             padroes.push(`Gatilho de urgência (${temUrgencia} ads)`);
  const padroesStr = padroes.length ? padroes.join(". ") : "Copy direto e objetivo";

  // Funil por taxa ativo/inativo
  const taxaAtivo = total > 0 ? Math.round(ativos / total * 100) : 0;
  const funil = taxaAtivo > 60
    ? `Alta atividade (${taxaAtivo}% ativos) — foco em tráfego e conversão contínua`
    : taxaAtivo > 30
    ? `Atividade moderada (${taxaAtivo}% ativos) — mix de awareness e conversão`
    : `Baixa atividade atual (${taxaAtivo}% ativos) — possível pausa estratégica ou teste`;

  // Amostras reais de headlines (máx 3)
  const sampleHeadlines = headlines.slice(0, 3).map((h: string) => `"${h}"`).join("; ");

  // Pontos fracos inferidos
  const fracos: string[] = [];
  if (ctas.length <= 2)     fracos.push("CTAs pouco variados — poucas variações testadas");
  if (hasNumeros < 2)       fracos.push("Poucas headlines com dados numéricos — menor credibilidade");
  if (ativos < 3)           fracos.push("Poucos anúncios ativos — baixa pressão competitiva agora");
  if (fmtSorted.length < 2) fracos.push("Pouca diversidade de formatos — vulnerável a fadiga criativa");
  if (fracos.length === 0)  fracos.push("Volume de anúncios limitado para análise de fraquezas");
  const fracosStr = fracos.map((f, i) => `${i + 1}. ${f}`).join(". ");

  // Recomendações específicas
  const recs: string[] = [];
  if (ctas.length <= 2)               recs.push("Teste CTAs diferentes: WhatsApp, agendamento, formulário — variando tom e urgência");
  if (hasNumeros < 2)                 recs.push("Inclua números concretos nas headlines: metragem, preço, prazo, ROI");
  if (ativos < 3)                     recs.push(`Momento favorável — concorrente com apenas ${ativos} anúncio(s) ativo(s) agora`);
  if (fmtSorted[0]?.[0] === "image") recs.push("Invista em vídeo curto (15-30s) — formato menos explorado pelo concorrente");
  if (recs.length < 3)                recs.push("Crie variações de copy baseadas nos padrões identificados e faça A/B estruturado");
  const recsStr = recs.slice(0, 3).map((r, i) => `${i + 1}. ${r}`).join(". ");

  // Contexto do cliente
  const clientCtx = clientProfile
    ? `\n\n📊 Gap para ${(clientProfile as any).companyName}: posicione-se explorando os pontos fracos acima em ${(clientProfile as any).productService || "seu segmento"}.`
    : "";

  const prefix = isEstimated
    ? `⚠️ Dados inferidos do site — padrões típicos do nicho para ${competitorName}.\n\n`
    : `✅ Análise de ${total} anúncio(s) coletado(s) de ${competitorName} (${ativos} ativo(s)).\n\n`;

  return (
    prefix +
    `🎨 Formatos: ${fmtStr}\n\n` +
    `📢 CTAs predominantes: ${ctaStr}\n\n` +
    `🔀 Atividade / Funil: ${funil}\n\n` +
    `🏆 Padrões vencedores: ${padroesStr}${sampleHeadlines ? `\nExemplos coletados: ${sampleHeadlines}` : ""}\n\n` +
    `⚠️ Pontos fracos detectados: ${fracosStr}\n\n` +
    `💡 Recomendações para o cliente: ${recsStr}` +
    clientCtx
  );
}

// ── Lock global para evitar análises simultâneas do mesmo concorrente ────────
const _analyzingLock = new Map<number, Promise<any>>();


// ═══════════════════════════════════════════════════════════════════
// AUTO-DESCOBERTA DE CONCORRENTES com base no perfil do cliente
// ═══════════════════════════════════════════════════════════════════
interface DiscoverCompetitorsProfile {
  companyName: string;
  niche: string;
  productService: string;
  websiteUrl?: string | null;
  targetAudience?: string | null;
  businessScope?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  averageTicket?: number | null;
}
interface DiscoverCompetitorsResult {
  name: string;
  websiteUrl?: string;
  facebookPageUrl?: string;
  instagramUrl?: string;
  description?: string;
  confidence: "high" | "medium" | "low";
  /** Cidade/UF onde o concorrente atua, quando a IA sabe (usado para marcar quem esta fora da regiao do cliente). */
  city?: string;
  state?: string;
}
export async function discoverCompetitors(profile: DiscoverCompetitorsProfile): Promise<DiscoverCompetitorsResult[]> {
  const { companyName, niche, productService, websiteUrl, targetAudience } = profile;
  // Campos de localização — usados para buscar concorrentes na região correta
  const scope   = profile.businessScope || "";
  const city    = profile.city  || "";
  const state   = profile.state || "";
  const country = profile.country || "Brasil";

  const avgTicket = (profile as any).averageTicket || 0;

  const regionHint = city && state ? `${city}, ${state}`
    : city  ? city
    : state ? state
    : targetAudience?.match(/(norte|sul|sudeste|nordeste|centro-oeste|brasil|são paulo|rio|sc|rs|pr|ba|mg|rj|sp|ceará|pernambuco|amazonas)/gi)?.[0]
    || country;

  // Labels de escopo para o prompt
  const scopeLabel = scope === "local"    ? `negócio local em ${regionHint}`
    : scope === "regional" ? `negócio regional (${state || country})`
    : scope === "national" ? "negócio nacional (Brasil)"
    : "negócio global";

  const scopeGeoTargeting = scope === "local"    ? `Segmentação: raio de 20-50km de ${city || regionHint}`
    : scope === "regional" ? `Segmentação: estado ${state || regionHint} e limítrofes`
    : scope === "national" ? "Segmentação: Brasil inteiro"
    : "Segmentação: internacional";

  const scopeCopyHint = scope === "local"
    ? `Mencione a cidade/região (${regionHint}) no copy para criar conexão local. Use "aqui em ${city || regionHint}", "na sua cidade", etc.`
    : scope === "regional"
    ? `Use referências regionais (${state || regionHint}). Tom de "a empresa da sua região".`
    : "Copy sem referências geográficas específicas — apele para identidade nacional ou universal.";

  const ticketHint = avgTicket > 0
    ? `Ticket médio: R$ ${avgTicket.toLocaleString("pt-BR")} — ${avgTicket < 200 ? "produto de impulso, foco em volume" : avgTicket < 2000 ? "ticket médio, equilíbrio volume/valor" : "ticket alto, foco em qualidade do lead"}`
    : "";

  const prompt = `Você é um especialista em inteligência competitiva de mercado brasileiro.

Dado o perfil abaixo, liste os 5 principais CONCORRENTES DIRETOS que mais provavelmente competem por atenção nos anúncios digitais:

Empresa: ${companyName}
Nicho: ${niche}
Produto/Serviço: ${productService}
Região: ${regionHint}
${websiteUrl ? `Website: ${websiteUrl}` : ""}

INSTRUÇÕES:
- Foque em empresas que anunciam no Meta Ads (Facebook/Instagram) no mesmo nicho
- ${scope === "national" || scope === "global" || !["local", "regional"].includes(scope) ? "Venda online/atendimento nacional: traga concorrentes de QUALQUER região do país, priorizando os do MESMO segmento e produto que a empresa vende" : `SOMENTE empresas que atuam em ${regionHint}${scope === "regional" ? "" : " (mesma cidade ou região metropolitana)"}. NUNCA traga empresas de outro estado. Se não souber de nenhuma ali, devolva uma lista vazia []`}
- Informe city e state (sigla UF) de cada empresa só se souber, nunca invente
- Inclua tanto grandes players quanto concorrentes locais relevantes
- NÃO inclua a própria empresa "${companyName}"
- Para cada concorrente, forneça nome, site e URL do Facebook/Instagram se souber

Responda APENAS com JSON válido neste formato exato:
[
  {
    "name": "Nome do Concorrente",
    "websiteUrl": "https://site.com.br",
    "facebookPageUrl": "https://facebook.com/pagina",
    "instagramUrl": "https://instagram.com/handle",
    "description": "O que fazem e por que competem com ${companyName}",
    "city": "Cidade onde atua (ou null se nao souber)",
    "state": "UF (ou null se nao souber)",
    "confidence": "high"
  }
]

confidence: "high" = certeza alta | "medium" = provável | "low" = possível`;

  // Extrai site do bio do Instagram (sem token)
  async function extractSiteFromInstagram(igUrl: string): Promise<string | null> {
    try {
      const handle = igUrl.replace(/\/+$/, "").split("/").pop()?.replace("@", "");
      if (!handle) return null;
      const res = await fetch(`https://www.instagram.com/${handle}/`, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return null;
      const html = await res.text();
      // Extrai URL do bio — aparece em og:description ou "website":"https://..."
      const ogMatch  = html.match(/"website":"(https?:\/\/[^"]+)"/);
      const bioMatch = html.match(/external_url":"(https?:\/\/[^"]+)"/);
      const url = ogMatch?.[1] || bioMatch?.[1] || null;
      if (url) log.info("ai", "discoverCompetitors: site extraído do Instagram", { handle, url });
      return url;
    } catch { return null; }
  }

  // Extrai site da página do Facebook (sem token, via scraping)
  async function extractSiteFromFacebook(fbUrl: string): Promise<string | null> {
    try {
      const res = await fetch(fbUrl, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)", "Accept-Language": "pt-BR" },
        signal: AbortSignal.timeout(6000),
        redirect: "follow",
      });
      if (!res.ok) return null;
      const html = await res.text();
      // Procura website na seção "Sobre" da página FB
      const match = html.match(/"website":"(https?:\/\/[^"\\]+)"/)
                 || html.match(/\"website\":\"(https?:\/\/[^\"]+)\"/)
                 || html.match(/rel="nofollow noopener"[^>]*href="(https?:\/\/(?!www\.facebook)[^"]+)"/);
      const url = match?.[1]?.replace(/\\u[0-9a-f]{4}/gi, "")?.trim() || null;
      if (url && !url.includes("facebook.com") && !url.includes("l.facebook.com")) {
        log.info("ai", "discoverCompetitors: site extraído do Facebook", { fbUrl, url });
        return url;
      }
      return null;
    } catch { return null; }
  }

  // Função auxiliar: tenta encontrar o site a partir de FB/IG e depois via Gemini
  async function enrichWithWebsite(suggestion: any): Promise<any> {
    if (suggestion.websiteUrl) return suggestion;

    // ESTRATÉGIA 1: extrai do Instagram (bio público, sem token)
    if (suggestion.instagramUrl) {
      const igSite = await extractSiteFromInstagram(suggestion.instagramUrl);
      if (igSite) return { ...suggestion, websiteUrl: igSite };
    }

    // ESTRATÉGIA 2: extrai do Facebook (scraping da página)
    if (suggestion.facebookPageUrl) {
      const fbSite = await extractSiteFromFacebook(suggestion.facebookPageUrl);
      if (fbSite) return { ...suggestion, websiteUrl: fbSite };
    }

    // ESTRATÉGIA 3: Gemini grounding busca site oficial
    try {
      const result = await geminiWithGrounding(
        `Qual é o site oficial da empresa brasileira "${suggestion.name}"?
Retorne APENAS JSON: {"websiteUrl":"https://..."} ou {"websiteUrl":null}`
      );
      const siteUrl = result?.websiteUrl;
      if (siteUrl && typeof siteUrl === "string" && siteUrl.startsWith("http")) {
        log.info("ai", "discoverCompetitors: site encontrado via Gemini", { name: suggestion.name, url: siteUrl });
        return { ...suggestion, websiteUrl: siteUrl };
      }
    } catch { /* ignora */ }

    return suggestion;
  }

  try {
    // Usa Gemini com Grounding (busca real na web)
    const raw = await geminiWithGrounding(prompt);
    if (Array.isArray(raw) && raw.length > 0) {
      log.info("ai", "discoverCompetitors: Grounding OK", { niche, count: raw.length });
      const base = raw.slice(0, 5).map((r: any) => ({
        name:            String(r.name || "").slice(0, 255),
        websiteUrl:      r.websiteUrl      || undefined,
        facebookPageUrl: r.facebookPageUrl || undefined,
        instagramUrl:    r.instagramUrl    || undefined,
        description:     r.description     || undefined,
        city:            typeof r.city  === "string" && r.city.trim()  ? r.city.trim().slice(0, 120)  : undefined,
        state:           typeof r.state === "string" && r.state.trim() ? r.state.trim().slice(0, 60) : undefined,
        confidence:      (["high","medium","low"].includes(r.confidence) ? r.confidence : "medium") as "high"|"medium"|"low",
      }));

      // Enriquece em paralelo: busca site para quem não tem
      const enriched = await Promise.all(base.map(s => enrichWithWebsite(s)));
      return enriched;
    }

    // Fallback: Gemini sem grounding
    const fallbackPrompt = prompt + "\n\nImportante: mesmo sem acesso à web, use seu conhecimento sobre o mercado brasileiro para sugerir concorrentes plausíveis.";
    const text = await gemini(fallbackPrompt, { maxOutputTokens: 800, temperature: 0.3 });
    if (text) {
      const clean = text.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(clean);
      if (Array.isArray(parsed)) {
        log.info("ai", "discoverCompetitors: fallback Gemini OK", { niche, count: parsed.length });
        // Enriquece sites no fallback também
        const enriched = await Promise.all(parsed.slice(0, 5).map((s: any) => enrichWithWebsite(s)));
        return enriched;
      }
    }
  } catch (e: any) {
    log.warn("ai", "discoverCompetitors erro", { error: e.message?.slice(0, 80) });
  }

  // Fallback local: sugere concorrentes conhecidos por nicho quando todas as IAs falham
  log.info("ai", "discoverCompetitors: usando fallback local por nicho", { niche });
  const nicheLC = (niche || "").toLowerCase();
  const localFallbacks: Record<string, Array<{ name: string; websiteUrl: string; description: string; confidence: "low" }>> = {
    cosmeticos:   [{ name: "Natura",        websiteUrl: "https://www.natura.com.br",     description: "Maior player de cosméticos do Brasil",            confidence: "low" },
                   { name: "O Boticário",    websiteUrl: "https://www.boticario.com.br",  description: "Franquia líder em cosméticos e perfumaria",       confidence: "low" },
                   { name: "Avon",           websiteUrl: "https://www.avon.com.br",       description: "Venda direta de cosméticos",                     confidence: "low" }],
    beleza:       [{ name: "Quem Disse, Berenice?", websiteUrl: "https://www.quemdisseberenice.com.br", description: "Marca de cosméticos coloridos", confidence: "low" },
                   { name: "MAC Cosmetics", websiteUrl: "https://www.maccosmetics.com.br", description: "Maquiagem profissional internacional", confidence: "low" }],
    imoveis:      [{ name: "QuintoAndar",   websiteUrl: "https://www.quintoandar.com.br", description: "Plataforma líder de aluguel e venda",            confidence: "low" },
                   { name: "Loft",          websiteUrl: "https://www.loft.com.br",        description: "Compra e venda de imóveis digitais",             confidence: "low" }],
    academia:     [{ name: "Smart Fit",     websiteUrl: "https://www.smartfit.com.br",    description: "Maior rede de academias da América Latina",       confidence: "low" },
                   { name: "Bio Ritmo",     websiteUrl: "https://www.bioritmo.com.br",    description: "Rede premium de academias",                      confidence: "low" }],
    restaurante:  [{ name: "iFood",         websiteUrl: "https://www.ifood.com.br",       description: "Maior plataforma de delivery do Brasil",         confidence: "low" }],
    clinica:      [{ name: "Hapvida",       websiteUrl: "https://www.hapvida.com.br",     description: "Rede de saúde integrada",                        confidence: "low" },
                   { name: "NotreDame",     websiteUrl: "https://www.intermedica.com.br", description: "Plano de saúde e rede médica",                   confidence: "low" }],
    marketing:    [{ name: "RD Station",    websiteUrl: "https://www.rdstation.com",      description: "Plataforma de marketing digital líder no Brasil", confidence: "low" },
                   { name: "Resultados Digitais", websiteUrl: "https://resultadosdigitais.com.br", description: "Agência e software de marketing",        confidence: "low" }],
    saude:        [{ name: "Drogasil",      websiteUrl: "https://www.drogasil.com.br",    description: "Maior rede de farmácias do Brasil",              confidence: "low" },
                   { name: "Ultrafarma",    websiteUrl: "https://www.ultrafarma.com.br",  description: "Farmácia online com menores preços",             confidence: "low" }],
    "auto eletrica": [{ name: "Auto Elétrica Nacional", websiteUrl: "", description: "Serviços elétricos automotivos", confidence: "low" }],
    automoveis:   [{ name: "OLX Autos",     websiteUrl: "https://autos.olx.com.br",       description: "Maior marketplace de veículos",                  confidence: "low" },
                   { name: "Webmotors",     websiteUrl: "https://www.webmotors.com.br",   description: "Busca e venda de veículos usados e novos",       confidence: "low" }],
    politico:     [{ name: "Instituto Paraná Pesquisas", websiteUrl: "https://www.paranápesquisas.com.br", description: "Pesquisas e consultoria política", confidence: "low" },
                   { name: "PoderData",     websiteUrl: "https://poderdata.com.br",       description: "Pesquisas de opinião e análise política",        confidence: "low" }],
    educacao:     [{ name: "Hotmart",       websiteUrl: "https://www.hotmart.com",        description: "Plataforma de cursos online líder no Brasil",    confidence: "low" },
                   { name: "Udemy",         websiteUrl: "https://www.udemy.com",          description: "Maior plataforma global de cursos online",       confidence: "low" }],
    tecnologia:   [{ name: "Totvs",        websiteUrl: "https://www.totvs.com",          description: "Maior empresa de software de gestão do Brasil",  confidence: "low" },
                   { name: "Sankhya",       websiteUrl: "https://www.sankhya.com.br",     description: "ERP para médias e grandes empresas",             confidence: "low" }],
    moda:         [{ name: "Renner",        websiteUrl: "https://www.lojasrenner.com.br", description: "Maior varejista de moda do Brasil",              confidence: "low" },
                   { name: "Riachuelo",     websiteUrl: "https://www.riachuelo.com.br",   description: "Moda acessível, rede de lojas nacional",         confidence: "low" }],
    alimentacao:  [{ name: "iFood",         websiteUrl: "https://www.ifood.com.br",       description: "Maior delivery de comida do Brasil",             confidence: "low" },
                   { name: "Rappi",         websiteUrl: "https://www.rappi.com.br",       description: "Super app de delivery",                         confidence: "low" }],
    advocacia:    [{ name: "Advogados Brasil", websiteUrl: "https://www.advogadosbrasil.com.br", description: "Portal de serviços jurídicos",            confidence: "low" }],
    financeiro:   [{ name: "Nubank",        websiteUrl: "https://nubank.com.br",          description: "Maior banco digital do Brasil",                  confidence: "low" },
                   { name: "Inter",         websiteUrl: "https://www.inter.co",           description: "Banco digital completo",                        confidence: "low" }],
    seguro:       [{ name: "Porto Seguro",  websiteUrl: "https://www.portoseguro.com.br", description: "Maior seguradora do Brasil",                     confidence: "low" },
                   { name: "Bradesco Seguros", websiteUrl: "https://www.bradescoseguros.com.br", description: "Seguros de vida e veículo",               confidence: "low" }],
    "agencia":    [{ name: "WMcCann",       websiteUrl: "https://www.wundermanthompson.com", description: "Agência de publicidade global",               confidence: "low" },
                   { name: "Ogilvy Brasil", websiteUrl: "https://www.ogilvy.com/brasil",   description: "Agência criativa global",                      confidence: "low" }],
  };

  // Encontra o nicho mais próximo (fuzzy match)
  // Normaliza acentos para matching consistente
  const removeAccents = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const nicheNorm  = removeAccents(nicheLC);
  const nicheWords = nicheNorm.trim().split(/\s+/).filter(w => w.length > 3);
  
  // Sinonimos e variações para nichos complexos
  const nicheAliases: Record<string, string> = {
    "digital": "marketing", "anuncio": "marketing", "publicidade": "marketing",
    "trafego": "marketing", "social": "marketing", "midia": "marketing",
    "saas": "tecnologia", "software": "tecnologia", "app": "tecnologia", "sistema": "tecnologia",
    "comida": "alimentacao", "delivery": "alimentacao", "gastronomia": "alimentacao",
    "roupa": "moda", "vestuario": "moda", "calcado": "moda",
    "juridico": "advocacia", "direito": "advocacia", "advogad": "advocacia",
    "invest": "financeiro", "banco": "financeiro", "credito": "financeiro",
    "imob": "imoveis", "apart": "imoveis", "casa": "imoveis", "loteam": "imoveis",
    "incorpor": "imoveis", "constru": "imoveis", "corretor": "imoveis", "terreno": "imoveis",
    "veiculo": "automoveis", "carro": "automoveis", "moto": "automoveis",
    "curso": "educacao", "escola": "educacao", "treinamento": "educacao",
    "medic": "saude", "hospital": "saude", "odonto": "saude", "dentist": "saude",
    "farmac": "saude", "droga": "saude", "suplemento": "saude",
  };

  // Resolve alias: se uma palavra do nicho tem alias, usa o nicho mapeado
  const resolvedNiche = nicheWords
    .map(w => Object.entries(nicheAliases).find(([alias]) => removeAccents(w).startsWith(alias))?.[1])
    .find(Boolean);

  const matchedNiche = resolvedNiche || Object.keys(localFallbacks).find(k => {
    const kNorm = removeAccents(k);
    if (nicheNorm.includes(kNorm) || kNorm.includes(nicheNorm.trim())) return true;
    return nicheWords.some(w => kNorm.includes(w) || w.includes(kNorm.split(" ")[0]));
  });

  if (matchedNiche) {
    const fallbackResults = localFallbacks[matchedNiche].map(f => ({ ...f, facebookPageUrl: undefined, instagramUrl: undefined }));
    log.info("ai", "discoverCompetitors: fallback local retornou resultados", { niche, matched: matchedNiche, count: fallbackResults.length });
    return fallbackResults as any;
  }

  return [];
}

export async function analyzeCompetitor(competitorId: number, projectId: number, force = false) {
  // Se já está analisando este concorrente, aguarda e retorna o mesmo resultado
  // force=true pula o lock para garantir nova análise imediata
  if (!force) {
    const existing = _analyzingLock.get(competitorId);
    if (existing) {
      log.info("ai", "[M2] analyzeCompetitor já em andamento — aguardando", { competitorId });
      try { return await existing; } catch { /* ignora erro da análise anterior */ }
    }
  }

  const promise = _analyzeCompetitorImpl(competitorId, projectId, force);
  _analyzingLock.set(competitorId, promise);
  try {
    return await promise;
  } finally {
    _analyzingLock.delete(competitorId);
  }
}

// ── Exporta status interno para o health check ───────────────────────────────
export function getHealthStatus() {
  return {
    metaCircuitBreaker: {
      state:    _metaCB.state,
      failures: _metaCB.failures,
      openedAt: _metaCB.openedAt ? new Date(_metaCB.openedAt).toISOString() : null,
      resetsIn: _metaCB.state === "OPEN"
        ? Math.max(0, Math.round((_metaCB.openedAt + _metaCB.RESET_MS - Date.now()) / 60000)) + "min"
        : null,
    },
    hfDnsBlocked: {
      blocked:  _hfDnsBlocked,
      blockedAt: _hfDnsBlockedAt ? new Date(_hfDnsBlockedAt).toISOString() : null,
    },
    competitorCache: {
      size: _competitorCache.size,
    },
    geminiKeys: {
      exhausted: _exhaustedKeys.size,
    },
    llmMode: {
      current:    _llmMode,
      label:      _llmMode === "on" ? "🟢 IA Categoria A" : "🟡 IA Categoria B",
      principal:  _llmMode === "on" ? "IA Categoria A" : "IA Categoria B",
    },
    groqFallback: {
      configured: !!process.env.GROQ_API_KEY,
      model:      process.env.GROQ_MODEL || "openai/gpt-oss-120b",
    },
    deepSeekFallback: {
      configured: !!process.env.DEEPSEEK_API_KEY,
      model:      process.env.DEEPSEEK_MODEL || DEEPSEEK_DEFAULT_MODEL,
      baseUrl:    process.env.DEEPSEEK_BASE_URL || DEEPSEEK_DEFAULT_BASE_URL,
    },
    claudeFallback: {
      configured: !!(process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY),
    },
  };
}

async function _analyzeCompetitorImpl(competitorId: number, projectId: number, force = false) {
  log.info("ai", "[M2] analyzeCompetitor start", { competitorId, projectId });

  const competitor    = await db.getCompetitorById(competitorId);
  if (!competitor) throw new Error("Concorrente não encontrado");

  const clientProfile = await db.getClientProfile(projectId);

  // ── Busca token Meta do usuário dono do projeto (multi-tenant) ────────────
  const project          = await db.getProjectById(projectId);
  const userId           = (project as any)?.userId;
  const metaIntegration  = userId ? await resolverIntegracaoMeta({ userId, projectId }) : null;
  const userMetaToken    = (metaIntegration as any)?.accessToken  || process.env.META_ACCESS_TOKEN || undefined;
  const tokenExpiresAt   = (metaIntegration as any)?.tokenExpiresAt;

  // Verifica se o token está expirado
  const tokenExpired = tokenExpiresAt && new Date() > new Date(tokenExpiresAt);
  const effectiveToken = tokenExpired ? (process.env.META_ACCESS_TOKEN || undefined) : userMetaToken;

  if (userMetaToken && !tokenExpired) {
    log.info("ai", "Usando token Meta do usuário", { userId, expiresAt: tokenExpiresAt });
  } else if (tokenExpired) {
    log.warn("ai", "⚠️ Token Meta EXPIRADO — vá em Configurações → Meta Ads → atualizar token", { userId, tokenExpiresAt });
  } else if (process.env.META_ACCESS_TOKEN) {
    log.info("ai", "Usando token Meta global (.env)");
  } else {
    log.warn("ai", "⚠️ Nenhum token Meta disponível — configure em Configurações → Meta Ads para dados reais");
  }

  // ── Limpa anúncios estimados antigos para re-tentar coleta real ──────────
  const existingAds = await db.getScrapedAdsByCompetitor(competitorId);

  // Considera "apenas estimado" quando TODOS os ads são de fontes não-reais
  const isNonReal = (a: any) => isNonRealAdSource(getAdSource(a));

  const hasRealAds   = existingAds.some((a: any) => isRealAdSource(getAdSource(a)));
  const onlyEstimated = existingAds.length > 0 && existingAds.every(isNonReal);

  // Só limpa e re-coleta se:
  // (a) não há ads ainda, OU
  // (b) TODOS os ads são estimados/SEO — nunca apaga dados reais
  if (onlyEstimated && !hasRealAds) {
    log.info("ai", "Limpando dados estimados/SEO para nova tentativa real", { competitorId, count: existingAds.length });
    for (const ad of existingAds) {
      try { await db.deleteScrapedAd((ad as any).id); } catch {}
    }
  }

  // Re-coleta se: force=true, sem ads, OU todos estimados/SEO (nunca derruba dados reais)
  const shouldFetch = force || existingAds.length === 0 || (onlyEstimated && !hasRealAds);
  if (force) {
    log.info("ai", "Re-análise forçada — coletando novamente independente de dados existentes", { competitorId, existingCount: existingAds.length });
  }

  // ── Pula regeneração de insights se já existem e são recentes (< 24h) ─────
  // Economiza 1-4 chamadas LLM por concorrente quando o usuário reanalisar no mesmo dia
  const insightsAge = (competitor as any).aiGeneratedAt
    ? Date.now() - new Date((competitor as any).aiGeneratedAt).getTime()
    : Infinity;
  const insightsAreRecent = insightsAge < 24 * 60 * 60 * 1000; // 24 horas
  const hasValidInsights   = !!(competitor as any).aiInsights && (competitor as any).aiInsights.length > 100;
  const skipInsightsRegen  = !force && hasValidInsights && insightsAreRecent && hasRealAds;
  if (skipInsightsRegen) {
    log.info("ai", "[M2] insights recentes — pulando regeneração via LLM", {
      competitorId, ageHours: Math.round(insightsAge / 3600000),
    });
  }

  let pageId       = (competitor as any).facebookPageId;
  const pageUrl    = (competitor as any).facebookPageUrl;
  const igUrl      = (competitor as any).instagramUrl;
  let websiteUrl = (competitor as any).websiteUrl as string | null | undefined;
  const compName   = (competitor as any).name || "";

  // ── Auto-descoberta de dados quando concorrente só tem o nome ───────────────
  if (shouldFetch && !pageId && !pageUrl && !igUrl && !websiteUrl) {
    log.info("ai", "Concorrente sem dados — tentando descoberta automática", { compName });
    const discovered = await discoverCompetitorData(competitorId, compName, effectiveToken);
    if (discovered.pageId) pageId = discovered.pageId;
    if (discovered.facebookPageUrl && !pageUrl) (competitor as any).facebookPageUrl = discovered.facebookPageUrl;
    if (discovered.igUrl    && !igUrl)    (competitor as any).instagramUrl = discovered.igUrl;
    if (discovered.websiteUrl && !websiteUrl) {
      websiteUrl = discovered.websiteUrl;
      (competitor as any).websiteUrl = discovered.websiteUrl;
      // Persiste no banco imediatamente para próximas análises
      try { await db.updateCompetitor(competitorId, { websiteUrl: websiteUrl }); } catch {}
    }
  }

  // ── Extrai pageId da pageUrl quando disponível ──────────────────────────────
  if (shouldFetch && !pageId && pageUrl) {
    // Tenta extrair ID numérico direto da URL (view_all_page_id=NUMERO)
    const urlIdMatch = pageUrl.match(/view_all_page_id=(\d{10,})/);
    if (urlIdMatch?.[1]) {
      pageId = urlIdMatch[1];
      await db.updateCompetitor(competitorId, { facebookPageId: pageId }).catch(() => {});
      log.info("ai", `pageId ${pageId} extraído da pageUrl para "${compName}"`);
    } else {
      // pageUrl pode ser facebook.com/NomeEmpresa — resolve via Graph API
      const fbHandleMatch = pageUrl.match(/facebook\.com\/(?!ads\/|pages\/|sharer)([\w.]+)/);
      if (fbHandleMatch?.[1] && effectiveToken) {
        const resolved = await resolvePageId(compName, undefined, undefined, effectiveToken);
        if (resolved) {
          pageId = resolved;
          await db.updateCompetitor(competitorId, { facebookPageId: resolved }).catch(() => {});
          log.info("ai", `pageId ${resolved} resolvido do handle da pageUrl para "${compName}"`);
        }
      }
    }
  }

  // ── Auto-resolve pageId se não foi cadastrado ─────────────────────────────
  if (shouldFetch && !pageId && !pageUrl) {
    const resolved = await resolvePageId(compName, websiteUrl, igUrl, effectiveToken);
    if (resolved) {
      pageId = resolved;
      try {
        await db.updateCompetitor(competitorId, { facebookPageId: resolved });
        log.info("ai", `pageId ${resolved} salvo automaticamente para "${compName}"`);
      } catch {}
    }
  }

  // ── Tenta resolver pageId via igUrl se ainda não temos ───────────────────
  if (shouldFetch && !pageId && igUrl && effectiveToken) {
    const resolved = await resolvePageId(compName, websiteUrl, igUrl, effectiveToken);
    if (resolved) {
      pageId = resolved;
      await db.updateCompetitor(competitorId, { facebookPageId: resolved }).catch(() => {});
      log.info("ai", `pageId ${resolved} resolvido via Instagram para "${compName}"`);
    }
  }

  // ── Último recurso: Gemini com Google Search para descobrir pageId ─────────
  if (shouldFetch && !pageId && effectiveToken) {
    try {
      const searchPrompt = `Encontre o Facebook Page ID numérico (10-16 dígitos) da empresa:
Nome: "${compName}"
${websiteUrl ? `Site: ${websiteUrl}` : ""}
${igUrl ? `Instagram: ${igUrl}` : ""}
País: Brasil

Retorne APENAS JSON: {"pageId":"NUMERO_OU_null","confidence":"high|medium|low"}
REGRA: só retorne pageId se tiver certeza absoluta. Nunca invente.`;

      const grounded = await geminiWithGrounding(searchPrompt);
      if (grounded?.pageId && /^\d{10,16}$/.test(String(grounded.pageId))) {
        pageId = String(grounded.pageId);
        await db.updateCompetitor(competitorId, { facebookPageId: pageId }).catch(() => {});
        log.info("ai", `pageId ${pageId} encontrado via Gemini grounding para "${compName}"`,
          { confidence: grounded.confidence });
      }
    } catch {}
  }

  // ── Pipeline de coleta em cascata ────────────────────────────────────────
  //
  //  ①  Google Ads Keyword Planner             → keywords reais do nicho/concorrente
  //  ②  Meta Ads Archive API (token oficial)   → dados 100% reais
  //  ③  Ads Library pública via HF proxy       → dados reais sem token
  //  ④  Ads Library direto do Render            → dados reais (às vezes bloqueado)
  //  ⑤  Scraping do site do concorrente         → anúncios INFERIDOS do site
  //  ⑥  Análise SEO via IA                     → anúncios estimados c/ contexto
  //  ⑦  generateMockAds                         → estimativas genéricas de nicho
  //

  // ── Cache check — evita re-análise completa em menos de 10 min ──────────
  if (!shouldFetch) {
    const cached = getCompetitorCache(competitorId);
    if (cached) {
      log.info("ai", "[Cache] Resultado recente encontrado — retornando sem re-análise", {
        competitorId, adsCount: cached.adsCount, fonte: cached.fonte,
      });
      return cached;
    }
  }

  // ── Status do Circuit Breaker Meta ──────────────────────────────────────
  if (metaCBisOpen() && shouldFetch) {
    log.info("ai", "Meta CB: OPEN — pulando Meta API, indo direto para fallback SEO", { competitorId });
  }

  // ① Google Ads Keyword Planner — keywords do concorrente
  // Roda SEMPRE (independe de shouldFetch) pois keywords enriquecem qualquer análise
  // Só pula se já tiver keywords Google salvas recentemente
  const hasGoogleKeywords = existingAds.some((a: any) =>
    a.source === "google_keyword_planner" || a.platform === "google"
  );
  if (!hasGoogleKeywords) {
    log.info("ai", "[Google] Iniciando busca de keywords do concorrente", { competitorId, compName });
    const googleOk = await fetchGoogleCompetitorInsights(
      competitorId, projectId, compName, websiteUrl, userId
    );
    if (googleOk) {
      log.info("ai", "✅ Google Keyword Planner OK", { competitorId });
    }
  } else {
    log.info("ai", "[Google] Keywords já coletadas — pulando", { competitorId, count: existingAds.filter((a: any) => a.platform === "google").length });
  }

  let metaOk = false;
  let metaAccessDenied = false;
  let metaTokenInvalid = false;
  let metaPermissionDenied = false;

  if (shouldFetch) {
    log.info("ai", "Pipeline coleta iniciado", {
      competitorId, compName,
      hasPageId: !!pageId, hasPageUrl: !!pageUrl, hasIgUrl: !!igUrl,
      hasWebsite: !!websiteUrl, hasToken: !!effectiveToken,
    });

    // ① + ② + ③: tentativas Meta (pageId → pageUrl → igUrl → nome)
    // Circuit Breaker: se Meta está falhando por permissão, pula direto pro SEO
    // Token inválido (190): não tenta mais — vai direto para scraping
    let pipelineShortCircuited = false;

    // Early exit: se token já sabemos inválido, pula todo bloco Meta
    const tokenKnownBad = effectiveToken && await (async () => {
      try {
        const testRes = await fetch(
          `https://graph.facebook.com/v21.0/me?access_token=${effectiveToken}`,
          { signal: AbortSignal.timeout(3000) }
        );
        const testData: any = await testRes.json();
        return testData?.error?.code === 190;
      } catch { return false; }
    })();

    if (tokenKnownBad) {
      log.warn("ai", "Token Meta inválido detectado no início — pulando toda tentativa Meta", { competitorId });
      metaTokenInvalid = true;
      pipelineShortCircuited = false; // ainda precisa tentar scraping
    }

    if (!tokenKnownBad && metaCBisOpen()) {
      log.info("ai", "Meta CB OPEN — priorizando web scraping e /posts", { competitorId, hasPageId: !!pageId, hasWebsite: !!websiteUrl });
      metaPermissionDenied = true;

      // PRIORIDADE 1: Web scraping do site (mais rápido e independente do Meta)
      if (websiteUrl && !pipelineShortCircuited) {
        const websiteOk = await fetchViaWebsiteScraping(competitorId, projectId, websiteUrl, compName);
        if (websiteOk) {
          log.info("ai", "✅ Site scraping OK (CB aberto — prioridade 1)", { competitorId });
          pipelineShortCircuited = true;
        }
      }

      // PRIORIDADE 2: Graph API /posts com pageId (não usa Ads Library)
      if (!pipelineShortCircuited && pageId && effectiveToken) {
        const postsOk = await fetchViaGraphAPIPosts(competitorId, projectId, pageId, effectiveToken);
        if (postsOk) {
          metaOk = true;
          pipelineShortCircuited = true;
          log.info("ai", "✅ Graph API /posts OK (CB aberto — prioridade 2)", { competitorId });
        }
      }
    }

    // Token inválido (190): pula Meta, vai direto para scraping
    if (tokenKnownBad && !pipelineShortCircuited && websiteUrl) {
      const websiteOk = await fetchViaWebsiteScraping(competitorId, projectId, websiteUrl, compName);
      if (websiteOk) {
        log.info("ai", "✅ Scraping OK (token inválido, pulou Meta)", { competitorId });
        pipelineShortCircuited = true;
      }
    }

    // Mesmo com CB aberto, tenta com pageId — code=10 só afeta keyword search
    if (!pipelineShortCircuited && pageId) {
      const result = await fetchMetaAdsById(competitorId, projectId, pageId, effectiveToken);
      metaOk = result.ok;
      metaAccessDenied = metaAccessDenied || !!result.accessDenied;
      metaTokenInvalid = metaTokenInvalid || !!result.tokenInvalid;
      metaPermissionDenied = metaPermissionDenied || !!result.permissionDenied;

      // Se Ads Archive falhou por permissão mas temos token, tenta /posts da página
      // /posts não requer Ads Library API — retorna dados reais da página pública
      if (!metaOk && result.permissionDenied && effectiveToken) {
        log.info("ai", "[M2] Ads Archive negado — tentando Graph API /posts como camada real", { competitorId, pageId });
        const postsOk = await fetchViaGraphAPIPosts(competitorId, projectId, pageId, effectiveToken);
        if (postsOk) {
          metaOk = true;
          metaPermissionDenied = false; // posts funcionou — não é falha total
          log.info("ai", "✅ Camada 4 (Graph API posts) OK — dados reais sem Ads Library", { competitorId });
        }
      }
    } else if (!pipelineShortCircuited && pageUrl) {
      const result = await fetchMetaAdsByUrl(competitorId, projectId, pageUrl, effectiveToken);
      metaOk = result.ok;
      metaAccessDenied = metaAccessDenied || !!result.accessDenied;
      metaTokenInvalid = metaTokenInvalid || !!result.tokenInvalid;
      metaPermissionDenied = metaPermissionDenied || !!result.permissionDenied;
      if (!metaOk && compName) {
        log.info("ai", "pageUrl não retornou ads — tentando pelo nome", { compName });
        const found = await fetchMetaAdsByName(competitorId, projectId, compName, effectiveToken);
        metaOk = found.ok;
        metaAccessDenied = metaAccessDenied || !!found.accessDenied;
        metaTokenInvalid = metaTokenInvalid || !!found.tokenInvalid;
        metaPermissionDenied = metaPermissionDenied || !!found.permissionDenied;
      }
      // Se pageUrl falhou por permissão e temos pageId (extraído acima), tenta /posts
      if (!metaOk && (result.permissionDenied || metaPermissionDenied) && pageId && effectiveToken) {
        log.info("ai", "[M2] pageUrl negada — tentando Graph API /posts com pageId", { competitorId, pageId });
        const postsOk = await fetchViaGraphAPIPosts(competitorId, projectId, pageId, effectiveToken);
        if (postsOk) {
          metaOk = true;
          metaPermissionDenied = false;
          log.info("ai", "✅ /posts OK via pageUrl path", { competitorId, pageId });
        }
      }
    } else if (!pipelineShortCircuited && igUrl) {
      const result = await fetchMetaAdsByInstagram(competitorId, projectId, igUrl, effectiveToken);
      metaOk = result.ok;
      metaAccessDenied = metaAccessDenied || !!result.accessDenied;
      metaTokenInvalid = metaTokenInvalid || !!result.tokenInvalid;
      metaPermissionDenied = metaPermissionDenied || !!result.permissionDenied;
      if (!metaOk && compName) {
        log.info("ai", "Instagram não retornou ads — tentando pelo nome", { igUrl, compName });
        const found = await fetchMetaAdsByName(competitorId, projectId, compName, effectiveToken);
        metaOk = found.ok;
        metaAccessDenied = metaAccessDenied || !!found.accessDenied;
        metaTokenInvalid = metaTokenInvalid || !!found.tokenInvalid;
        metaPermissionDenied = metaPermissionDenied || !!found.permissionDenied;
      }
      // Se igUrl falhou e resolvemos pageId via Instagram, tenta /posts
      if (!metaOk && (result.permissionDenied || metaPermissionDenied) && pageId && effectiveToken) {
        log.info("ai", "[M2] igUrl negada — tentando Graph API /posts com pageId", { competitorId, pageId });
        const postsOk = await fetchViaGraphAPIPosts(competitorId, projectId, pageId, effectiveToken);
        if (postsOk) {
          metaOk = true;
          metaPermissionDenied = false;
          log.info("ai", "✅ /posts OK via igUrl path", { competitorId, pageId });
        }
      }
    } else if (compName) {
      const found = await fetchMetaAdsByName(competitorId, projectId, compName, effectiveToken);
      metaOk = found.ok;
      metaAccessDenied = metaAccessDenied || !!found.accessDenied;
      metaTokenInvalid = metaTokenInvalid || !!found.tokenInvalid;
      metaPermissionDenied = metaPermissionDenied || !!found.permissionDenied;
    }
    // fim bloco pipeline Meta

    if (!metaOk && !pipelineShortCircuited) {
      log.info("ai", "Meta Ads Library sem resultado — tentando fallback site/SEO", { compName, websiteUrl });

      // websiteUrl já foi atualizado no início da função (via descoberta automática se necessário)
      let websiteOk = false;
      if (websiteUrl) {
        log.info("ai", "[M2] Tentando web scraping", { competitorId, url: websiteUrl });
        websiteOk = await fetchViaWebsiteScraping(competitorId, projectId, websiteUrl, compName);
        if (websiteOk) log.info("ai", "✅ Web Scraping OK", { competitorId, url: websiteUrl });
      }

      if (!websiteOk) {
        const seoOk = await fetchViaSEOAnalysis(competitorId, projectId, compName, websiteUrl, igUrl);
        if (seoOk) {
          log.info("ai", "✅ Fallback SEO OK", { competitorId });
        } else {
          // Sempre gera mock como último recurso — o usuário precisa de dados para trabalhar
          // O badge ⚠️ "Estimado" nos cards deixa claro que não são dados reais
          log.warn("ai", "Todos os fallbacks falharam — gerando mock por nicho", {
            compName, metaAccessDenied, metaPermissionDenied,
          });
          await generateMockAds(competitorId, projectId, compName);
        }
      }
    }

  }

  const updatedAds = await db.getScrapedAdsByCompetitor(competitorId);
  const sourceTypes = updatedAds.map((a: any) => getAdSource(a));
    const sourceMeta = classifyAnalysisSource({
      sourceTypes,
      compName,
      websiteUrl,
      pageId,
      pageUrl,
      igUrl,
      metaAccessDenied,
      metaPermissionDenied,
    });

    const { fonte, hasReal, analysisStatus, isEstimatedData } = sourceMeta;

    if (metaTokenInvalid) {
      log.warn("ai", "Token Meta inválido/expirado durante a análise do concorrente", { competitorId, userId });
    }

    if (sourceMeta.integrationRequired) {
      log.warn("ai", "Integração Meta Ads Library pendente — sem dados oficiais para este concorrente", { competitorId, compName, pageId });
    }

  const clientContext = clientProfile ? `
CONTEXTO DO CLIENTE (use para identificar gaps competitivos):
- Empresa: ${(clientProfile as any).companyName}
- Nicho: ${(clientProfile as any).niche}
- Produto/Serviço: ${(clientProfile as any).productService}
- Público-alvo: ${(clientProfile as any).targetAudience || "não informado"}
- Escopo do negócio: ${(clientProfile as any).businessScope || "local"}
- Localização: ${[(clientProfile as any).city, (clientProfile as any).state, (clientProfile as any).country || "Brasil"].filter(Boolean).join(", ") || "Brasil"}
- Ticket médio: ${(clientProfile as any).averageTicket ? `R$ ${(clientProfile as any).averageTicket}` : "não informado"}
- Dor principal: ${(clientProfile as any).mainPain || "não informado"}
- Proposta de valor: ${(clientProfile as any).uniqueValueProposition || "não informado"}
- Objeções dos clientes: ${(clientProfile as any).mainObjections || "não informado"}
- Budget mensal: R$ ${(clientProfile as any).monthlyBudget || "não informado"}
` : "";

  const prompt = `
CONCORRENTE: ${(competitor as any).name}
FONTE DOS DADOS: ${fonte}
${isEstimatedData ? "⚠️ ATENÇÃO: Os dados abaixo são inferidos/parciais e não devem ser tratados como anúncios oficiais confirmados deste concorrente." : "✅ Dados reais coletados da Meta Ads Library."}
TOTAL DE ANÚNCIOS: ${updatedAds.length} (${updatedAds.filter((a: any) => a.isActive).length} ativos)
${clientContext}
ANÚNCIOS ${isEstimatedData ? "DE REFERÊNCIA DO NICHO" : "COLETADOS"}:
${updatedAds.slice(0, 25).map((a: any, i: number) => `
[${i + 1}] Formato: ${a.adType || "image"} | Status: ${a.isActive ? "ATIVO" : "inativo"} | Desde: ${a.startDate ? new Date(a.startDate).toLocaleDateString("pt-BR") : "?"}
Headline: ${a.headline || "—"}
Copy: ${a.bodyText?.slice(0, 250) || "—"}
CTA: ${a.cta || "—"}
`).join("")}

${isEstimatedData
  ? `IMPORTANTE: Como os dados são estimados para o nicho, suas respostas devem:
- Usar linguagem como "empresas do setor costumam..." em vez de "${(competitor as any).name} usa..."
- Focar em padrões típicos do nicho, não em afirmações diretas sobre o concorrente
- Nas recomendações, focar em oportunidades de diferenciação no nicho`
  : ""}

Responda OBRIGATORIAMENTE em JSON com TODOS estes campos:
{
  "resumo": "resumo executivo em 2-3 linhas do que o concorrente está fazendo",
  "topFormats": [{"format": "string", "percentage": 0, "insight": "insight acionável sobre este formato"}],
  "topCtaPatterns": ["CTA mais usado com contexto"],
  "estimatedFunnel": "mapa TOF→MOF→BOF com formatos por etapa",
  "winnerPatterns": "padrões validados pelo mercado nos anúncios ativos",
  "positioning": "posicionamento: tom de voz, promessa central, diferencial percebido",
  "competitorWeaknesses": "3 pontos fracos identificados e exploráveis",
  "recommendations": "3 ações concretas para o cliente superar o concorrente em 30 dias",
  "interpretacao": {
    "nicho": "nicho identificado",
    "produto": "produto/serviço principal",
    "publico": "público-alvo com perfil e dor",
    "funil": "TOF | MOF | BOF",
    "objetivo": "awareness | leads | conversão | remarketing",
    "nivelConsciencia": "inconsciente | com problema | com solução | com produto | pronto para comprar"
  },
  "avaliacao": {
    "clareza": 7,
    "persuasao": 6,
    "oferta": 7,
    "diferenciacao": 5,
    "conversao": 6,
    "justificativa": "explicação baseada nos anúncios"
  },
  "falhas": ["falha 1", "falha 2", "falha 3"],
  "oportunidades": ["oportunidade 1", "oportunidade 2", "oportunidade 3"],
  "gatilhos": [
    {"nome": "Urgência / Escassez", "status": "forte", "observacao": "como aparece ou por que está fraco"},
    {"nome": "Prova Social", "status": "fraco", "observacao": "como aparece ou deveria aparecer"},
    {"nome": "Autoridade", "status": "ausente", "observacao": "como aparece ou deveria aparecer"},
    {"nome": "Reciprocidade", "status": "fraco", "observacao": "como aparece ou deveria aparecer"},
    {"nome": "Curiosidade", "status": "forte", "observacao": "como aparece ou deveria aparecer"}
  ],
  "estrategia": {
    "promessa": "promessa central",
    "oferta": "tipo de oferta usada",
    "posicionamento": "posicionamento no mercado",
    "angulo": "ângulo de venda principal",
    "emocao": "emoção dominante explorada",
    "logica": "estrutura lógica do anúncio"
  },
  "score_final": 7,
  "conclusao": "como ganhar desse concorrente em 3-4 linhas práticas"
}
`;

  let insights = "";
  if (updatedAds.length === 0) {
    insights = sourceMeta.integrationRequired
      ? "Não foi possível concluir a análise oficial porque o app Meta ainda não possui acesso válido à Ads Library API para este fluxo."
      : "Não foi possível coletar dados suficientes do concorrente nesta tentativa. Verifique page ID, URL da página, site e integrações configuradas.";
  } else try {
    // Tenta MECPro AI Service (Groq gratuito) primeiro
    // Nota: mecproAI retorna data.data ou data — normaliza para garantir campos no nível raiz
    let p: any = await mecproAI("analyze-competitor", {
      competitorName: (competitor as any).name,
      fonte,
      ads: updatedAds.slice(0, 25).map((a: any) => ({
        adType:   a.adType,
        isActive: a.isActive,
        startDate: a.startDate ? new Date(a.startDate).toLocaleDateString("pt-BR") : null,
        headline: a.headline,
        bodyText: a.bodyText?.slice(0, 250),
        cta:      a.cta,
      })),
      clientProfile: clientProfile || undefined,
    });

    // Fallback para Gemini direto se o serviço HF estiver fora
    if (!p) {
      log.info("ai", "HF Space indisponível — usando Gemini direto para insights", { competitorId });
      const raw = await gemini(prompt, { temperature: 0.3, cacheAs: "competitor_insights", cacheMeta: undefined });
      const clean = raw.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(clean);
      // Se gemini retornou mock (sem LLM real), usa análise local dos dados reais
      const isMock = !parsed.topFormats || (Array.isArray(parsed.topFormats) && parsed.topFormats[0]?.insight === "Formato dominante para awareness");
      if (isMock) {
        log.info("ai", "LLMs indisponíveis — gerando insights locais dos dados coletados", { competitorId, adsCount: updatedAds.length });
        insights = generateLocalInsights(updatedAds, (competitor as any).name, isEstimatedData, clientProfile);
        await db.updateCompetitorInsights(competitorId, insights, updatedAds.length);
        log.info("ai", "[M2] analyzeCompetitor done (insights locais)", { competitorId, adsCount: updatedAds.length, fonte, status: analysisStatus });
        return {
          success:     analysisStatus === "success" || analysisStatus === "partial",
          adsCount:    updatedAds.length,
          insights,
          fonte,
          status:      analysisStatus,
          isEstimatedData,
          integrationRequired: sourceMeta.integrationRequired,
        };
      }
      p = parsed;
    }

    // Normaliza resposta: se veio aninhada em data/result/response, extrai nível raiz
    if (p && !p.topFormats && (p.data || p.result || p.response)) {
      p = p.data ?? p.result ?? p.response;
    }

    // Serializa o JSON completo como aiInsights para o frontend poder reutilizar
    // Monta também string legível como fallback para exibição textual
    const insightsJson = JSON.stringify(p);
    const insightsText =
      `## 🎨 Formatos\n${p?.topFormats?.map((f: any) => `**${f.format}** (${f.percentage}%): ${f.insight || ""}`).join("\n") || "—"}\n\n` +
      `## 📢 CTAs predominantes\n${p?.topCtaPatterns?.join("\n") || "—"}\n\n` +
      `## 🔀 Funil estimado\n${p?.estimatedFunnel || "—"}\n\n` +
      `## 🏆 Padrões vencedores\n${p?.winnerPatterns || "—"}\n\n` +
      `## 🎯 Posicionamento\n${p?.positioning || "—"}\n\n` +
      `## ⚠️ Pontos fracos\n${p?.competitorWeaknesses || "—"}\n\n` +
      `## 💡 Recomendações\n${p?.recommendations || "—"}\n\n` +
      `## 🔬 Análise detalhada\n${p?.conclusao || ""}`;

    // Salva tanto o JSON estruturado quanto o texto — o frontend detecta qual usar
    insights = `__JSON__${insightsJson}__ENDjson__\n\n${insightsText}`;
  } catch (e: any) {
    log.warn("ai", "Failed to parse AI response — gerando insights locais", { error: e.message });
    insights = generateLocalInsights(updatedAds, (competitor as any).name, isEstimatedData, clientProfile);
  }

  await db.updateCompetitorInsights(competitorId, insights, updatedAds.length);

  // ── Motor Híbrido: extrai padrões automaticamente dos ads reais coletados ──
  const niche = (clientProfile as any)?.niche || "geral";
  const realAdsForPatterns = updatedAds.filter((a: any) => {
    const src = (a.source || "").toLowerCase();
    return !src.includes("estimated") && !src.includes("mock") && a.headline;
  });
  if (realAdsForPatterns.length > 0) {
    extractAndSavePatterns(realAdsForPatterns, niche).catch(() => {});
  }

  log.info("ai", "[M2] analyzeCompetitor done", { competitorId, adsCount: updatedAds.length, fonte, status: analysisStatus });

  const result = {
    success:     analysisStatus === "success" || analysisStatus === "partial",
    adsCount:    updatedAds.length,
    insights,
    fonte,
    status:      analysisStatus,
    isEstimated: isEstimatedData,
    integrationRequired: sourceMeta.integrationRequired,
  };

  // Só cacheia se tiver dados reais ou SEO (não cacheia falha total)
  if (result.adsCount > 0) {
    setCompetitorCache(competitorId, result);
  }

  return result;
}

// ── 1. Meta Ads Library API oficial — paginada, multi-estratégia ──
//
//  Hierarquia de tentativas (em ordem de qualidade):
//  A) Token disponível + pageId  → ads_archive (Graph API v20 — oficial)
//  B) Token disponível + keyword → ads_archive search_terms
//  C) Sem token + pageId          → endpoint público /ads/library/async (scraping leve)
//  D) Sem token + keyword         → mesmo endpoint público por keyword
//  E) Tudo falhou                 → generateMockAds()
//
async function fetchMetaAdsById(competitorId: number, projectId: number, pageId: string, tokenOverride?: string): Promise<MetaFetchResult> {
  const metaToken = tokenOverride || process.env.META_ACCESS_TOKEN;

  log.info("ai", "fetchMetaAdsById", {
    competitorId,
    pageId,
    hasToken: !!metaToken,
    tokenSource: tokenOverride ? "user_integration" : process.env.META_ACCESS_TOKEN ? "env" : "none",
  });

  const result: MetaFetchResult = { ok: false };

  if (metaToken) {
    const official = await fetchViaOfficialAPI(competitorId, projectId, { pageId, token: metaToken });
    if (official.ok) {
      log.info("ai", "✅ Camada 1 — Meta API Oficial OK", { competitorId, pageId });
      return official;
    }
    result.accessDenied = official.accessDenied;
    result.tokenInvalid = official.tokenInvalid;
    result.permissionDenied = official.permissionDenied;
    log.warn("ai", "❌ Camada 1 — Meta API falhou mesmo com token", { competitorId, pageId, ...official });
  } else {
    log.warn("ai", "❌ Camada 1 — sem token Meta, pulando para endpoint público", { competitorId });
  }

  const ok = await fetchViaPublicEndpoint(competitorId, projectId, { pageId });
  return { ...result, ok };
}

// ── Função central: Meta Graph API v20 ads_archive ──────────────────────────
async function fetchViaOfficialAPI(
  competitorId: number,
  projectId: number,
  opts: { pageId?: string; keyword?: string; token: string }
): Promise<MetaFetchResult> {

  const BASE = "https://graph.facebook.com/v20.0/ads_archive";
  log.info("ai", "[M2] fetchViaOfficialAPI iniciado", {
    competitorId,
    strategy: opts.pageId ? "page_id" : "keyword",
    hasToken: !!opts.token,
  });

  // Campos que a API retorna (sem campos que precisam de permissão adicional)
  const FIELDS = [
    "id",
    "ad_creation_time",
    "ad_creative_bodies",
    "ad_creative_link_titles",
    "ad_creative_link_captions",
    "ad_creative_link_descriptions",
    "ad_creative_media",           // imagens/vídeos do criativo
    "ad_snapshot_url",             // URL pública do snapshot
    "impressions",                 // faixa: e.g. "1000-4999"
    "spend",                       // faixa: e.g. "100-199"
    "page_name",
    "page_id",
    "publisher_platforms",         // ["facebook","instagram",...]
    "demographic_distribution",    // [{percentage,age,gender}]
    "delivery_by_region",          // [{percentage,region}]
    "target_ages",
    "target_gender",
    "target_locations",
    "languages",
    "content_delivery_stops",      // data de término (se agendado)
  ].join(",");

  let totalSaved = 0;
  let hasError   = false;

  const fetchPage = async (activeStatus: "ACTIVE" | "INACTIVE", after?: string) => {
    const params = new URLSearchParams({
      access_token:        opts.token,
      ad_reached_countries: "BR",
      ad_active_status:    activeStatus,
      fields:              FIELDS,
      limit:               "200",
    });

    if (opts.pageId)  params.set("search_page_ids", opts.pageId);
    if (opts.keyword) params.set("search_terms",    opts.keyword);
    if (after)        params.set("after",            after);

    const res = await fetch(`${BASE}?${params}`, {
      headers: { "User-Agent": "MECPro/2.0 (ads-library-integration)" },
      signal: AbortSignal.timeout(AI_TIMEOUTS.metaOfficialMs),
    });

    // Circuit Breaker: registra sucesso se chegarmos até aqui
    if (_metaCB.state === "HALF_OPEN") metaCBrecordSuccess();

    log.info("ai", `[M2] Meta API ${activeStatus}`, {
      status: res.status,
      hasPageId: !!opts.pageId,
      hasKeyword: !!opts.keyword,
      cursor: !!after,
    });

    if (res.status === 401 || res.status === 403) {
      log.warn("ai", `Meta API auth error ${res.status} — token inválido ou sem permissão ads_read`, { activeStatus });
      hasError = true;
      return { accessDenied: res.status === 403, tokenInvalid: res.status === 401, permissionDenied: res.status === 403 } as any;
    }

    const data = await res.json() as any;

    if (data.error) {
      const code = data.error?.code;
      const msg  = data.error?.message || "";
      const type = data.error?.type    || "";

      // Log completo do erro para diagnóstico
      log.warn("ai", `Meta API error — code=${code} type=${type}`, { msg, pageId: opts.pageId });

      if (code === 190) {
        log.warn("ai", "META ERRO 190: Token expirado/inválido. Vá em Configurações → Meta Ads → atualizar token.");
        hasError = true;
        return { tokenInvalid: true } as any;
      }
      if (code === 10 || code === 200) {
        log.warn("ai", "META ERRO 10: App não tem acesso à Ads Library API. Solicite em developers.facebook.com → seu App → Ads Library API.");
        metaCBrecordFailure("permission"); // Circuit Breaker
        hasError = true;
        return { accessDenied: true, permissionDenied: true } as any;
      }
      if (code === 368 || code === 100) {
        log.warn("ai", `META ERRO ${code}: Permissão insuficiente. Verifique escopo ads_read no token.`);
        hasError = true;
        return { permissionDenied: true } as any;
      }
      log.warn("ai", "Meta ads_archive API error", { code, msg, type });
      return null;
    }

    log.info("ai", `Meta API OK — ${data.data?.length || 0} anúncios retornados`, { activeStatus });

    const ads: any[] = data.data || [];
    for (const ad of ads) {
      await upsertScrapedAd({
        competitorId,
        projectId,
        platform: "meta",
        adId:     ad.id,
        adType:   detectAdType(ad),
        headline: ad.ad_creative_link_titles?.[0]
               || ad.ad_creative_link_captions?.[0]
               || null,
        bodyText: ad.ad_creative_bodies?.[0] || null,
        cta:      ad.ad_creative_link_descriptions?.[0] || null,
        startDate: ad.ad_creation_time ? new Date(ad.ad_creation_time) : null,
        isActive:  activeStatus === "ACTIVE" ? 1 : 0,
        rawData:   JSON.stringify({
          source:      "meta_ads_archive",
          pageName:    ad.page_name,
          pageId:      ad.page_id,
          platforms:   ad.publisher_platforms,
          demographic: ad.demographic_distribution,
          regions:     ad.delivery_by_region,
          spend:       ad.spend,
          impressions: ad.impressions,
          targetAges:  ad.target_ages,
          targetGender:ad.target_gender,
          snapshotUrl: ad.ad_snapshot_url,
          media:       ad.ad_creative_media?.slice(0, 2),
          stopDate:    ad.content_delivery_stops,
        }).slice(0, 3000),
        // Campos dedicados para queries e insights
        pageName:           ad.page_name    || null,
        pageId:             ad.page_id      || null,
        publisherPlatforms: ad.publisher_platforms ? JSON.stringify(ad.publisher_platforms) : null,
        demographicData:    ad.demographic_distribution ? JSON.stringify(ad.demographic_distribution) : null,
        regionData:         ad.delivery_by_region ? JSON.stringify(ad.delivery_by_region) : null,
        spendRange:         ad.spend?.range     || (typeof ad.spend === "string" ? ad.spend : null),
        reachEstimate:      ad.impressions?.range || (typeof ad.impressions === "string" ? ad.impressions : null),
      });
    }

    totalSaved += ads.length;
    return data.paging?.cursors?.after || null;
  };

  try {
    // ACTIVE — até 10 páginas (2.000 anúncios ativos)
    let afterActive: string | undefined;
    for (let p = 0; p < 10; p++) {
      const next = await fetchPage("ACTIVE", afterActive);
      if (next && typeof next === "object") return { ok: false, ...next };
      if (!next || hasError) break;
      afterActive = next as string;
      await new Promise(r => setTimeout(r, 120)); // rate-limit gentil
    }

    if (hasError) return { ok: false };

    log.info("ai", "Meta API ACTIVE done", { competitorId, totalSaved });

    // INACTIVE — só busca se encontrou ativos (contexto histórico)
    if (totalSaved > 0) {
      let afterInactive: string | undefined;
      for (let p = 0; p < 5; p++) {
        const next = await fetchPage("INACTIVE", afterInactive);
        if (next && typeof next === "object") return { ok: false, ...next };
        if (!next || hasError) break;
        afterInactive = next as string;
        await new Promise(r => setTimeout(r, 120));
      }
      log.info("ai", "Meta API INACTIVE done", { competitorId });
    }

    return { ok: totalSaved > 0 };
  } catch (e: any) {
    log.error("ai", "fetchViaOfficialAPI error", { message: e.message });
    return { ok: false };
  }
}

// ── Endpoint público da Ads Library (sem autenticação) ──────────────────────
//
//  Facebook mantém um endpoint interno para o feed da Ads Library que pode
//  responder sem login — mas pode ser bloqueado por rate-limit ou em servidores
//  sem cabeçalhos de browser. Tentamos múltiplas variantes.
//
async function fetchViaPublicEndpoint(
  competitorId: number,
  projectId: number,
  opts: { pageId?: string; keyword?: string }
): Promise<boolean> {

  // ── Estratégia 0: Proxy via MECPro AI (pula se DNS confirmado bloqueado) ─────
  if (MECPRO_AI_URL && !isHfDnsBlocked()) {
    try {
      log.info("ai", "[M2] fetchViaPublicEndpoint proxy iniciado", { hasPageId: !!opts.pageId, hasKeyword: !!opts.keyword });
      const res = await fetch(`${MECPRO_AI_URL}/scrape-ads-library`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        signal:  AbortSignal.timeout(AI_TIMEOUTS.publicProxyMs),
        body: JSON.stringify({
          pageId:    opts.pageId   || null,
          keyword:   opts.keyword  || null,
          country:   "BR",
          count:     50,
          activeOnly: true,
        }),
      });

      if (res.ok) {
        const data = await res.json() as any;

        // DNS bloqueado no HF Space — setar flag e pular para tentativa direta
        if (data.source === "dns_blocked_hf") {
          _hfDnsBlocked = true;
          _hfDnsBlockedAt = Date.now();
          log.warn("ai", "HF Space: DNS facebook.com BLOQUEADO — tentará novamente em 30min");
          // Cai para tentativa direta do Render abaixo
        } else if (data.success && Array.isArray(data.ads) && data.ads.length > 0) {
          for (const ad of data.ads) {
            await db.upsertScrapedAd({
              competitorId, projectId, platform: "meta",
              adId:     ad.adId      || `hf_${Date.now()}_${Math.random().toString(36).slice(2)}`,
              adType:   ad.adType    || "image",
              headline: ad.headline  || null,
              bodyText: ad.bodyText  || null,
              cta:      ad.cta       || null,
              startDate: ad.startDate ? new Date(ad.startDate) : null,
              isActive: ad.isActive  ?? 1,
              rawData:  ad.rawData   || JSON.stringify({ source: "ads_library_public", via: "mecpro-hf-proxy" }),
            });
          }
          log.info("ai", `MECPro proxy retornou ${data.ads.length} anúncios reais`, { competitorId });
          return true;
        } else {
          log.info("ai", "MECPro proxy HF: sem anúncios encontrados para este concorrente", {
            success: data.success, adsCount: data.ads?.length ?? 0, source: data.source || "—",
          });
        }
      } else {
        const errText = await res.text().catch(() => "");
        log.warn("ai", `MECPro proxy HF HTTP ${res.status}`, { body: errText.slice(0, 200) });
      }
    } catch (e: any) {
      log.warn("ai", "MECPro proxy /scrape-ads-library falhou — tentando direto", { message: e.message });
    }
  }

  // Tentativa direta do Render (pode ser bloqueado pelo Facebook com 302/403)
  if (isHfDnsBlocked()) {
    log.info("ai", "HF DNS bloqueado (temporário) — tentando Ads Library direto do servidor Render", { ...opts });
  }

  const UA_LIST = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  ];

  const HEADERS_BASE = (ua: string) => ({
    "User-Agent":         ua,
    "Accept":             "application/json, text/javascript, */*; q=0.01",
    "Accept-Language":    "pt-BR,pt;q=0.9,en-US;q=0.7,en;q=0.5",
    "Accept-Encoding":    "gzip, deflate, br",
    "Referer":            "https://www.facebook.com/ads/library/",
    "X-Requested-With":  "XMLHttpRequest",
    "sec-fetch-dest":    "empty",
    "sec-fetch-mode":    "cors",
    "sec-fetch-site":    "same-origin",
    "Connection":        "keep-alive",
  });

  const tryFetch = async (url: string): Promise<any[] | null> => {
    for (const ua of UA_LIST) {
      try {
        const res = await fetch(url, { headers: HEADERS_BASE(ua), signal: AbortSignal.timeout(AI_TIMEOUTS.publicDirectMs) });
        if (!res.ok) continue;
        const text = await res.text();
        if (!text || text.length < 20) continue;

        const ads = parseAdsLibraryResponse(text);
        if (ads.length > 0) return ads;
      } catch {}
    }
    return null;
  };

  let saved = 0;

  // Estratégia A: busca por pageId
  if (opts.pageId) {
    const url = "https://www.facebook.com/ads/library/async/search_ads/?" +
      new URLSearchParams({
        q:                       "",
        count:                   "50",
        active_status:           "active",
        ad_type:                 "all",
        "countries[0]":          "BR",
        search_type:             "page",
        view_all_page_id:        opts.pageId,
        "content_languages[0]": "br",
      });

    const ads = await tryFetch(url);
    if (ads && ads.length > 0) {
      for (const ad of ads) {
        await db.upsertScrapedAd({ competitorId, projectId, platform: "meta", ...ad });
      }
      saved += ads.length;
      log.info("ai", "Public endpoint pageId OK", { competitorId, count: ads.length });
    }
  }

  // Estratégia B: busca por keyword (nome do concorrente)
  // Usa os mesmos parâmetros do link público da Ads Library no navegador
  if (opts.keyword && saved === 0) {
    const variants = [
      opts.keyword,
      `@${opts.keyword.replace(/^@/, "")}`,   // tenta com @handle
    ];

    for (const q of variants) {
      if (saved > 0) break;

      // Params idênticos ao link do navegador para maximizar chance de resultado
      const url = "https://www.facebook.com/ads/library/async/search_ads/?" +
        new URLSearchParams({
          q,
          count:                    "50",
          active_status:            "active",
          ad_type:                  "all",
          "countries[0]":           "BR",
          is_targeted_country:      "false",
          media_type:               "all",
          search_type:              "keyword_unordered",
          "sort_data[mode]":        "total_impressions",
          "sort_data[direction]":   "desc",
          "content_languages[0]":   "br",
        });

      const ads = await tryFetch(url);
      if (ads && ads.length > 0) {
        for (const ad of ads) {
          await db.upsertScrapedAd({ competitorId, projectId, platform: "meta", ...ad });
        }
        saved += ads.length;
        log.info("ai", "Public endpoint keyword OK", { competitorId, count: ads.length, q });
      }
    }
  }

  // Estratégia C: busca alternativa por page_id via URL diferente
  if (opts.pageId && saved === 0) {
    const altUrl = `https://www.facebook.com/ads/library/async/search_ads/?` +
      `q=&count=30&active_status=all&ad_type=political_and_issue_ads&countries%5B0%5D=BR` +
      `&search_type=page&view_all_page_id=${opts.pageId}`;
    const ads = await tryFetch(altUrl);
    if (ads && ads.length > 0) {
      for (const ad of ads) {
        await db.upsertScrapedAd({ competitorId, projectId, platform: "meta", ...ad });
      }
      saved += ads.length;
      log.info("ai", "Public endpoint alt OK", { competitorId, count: ads.length });
    }
  }

  // Estratégia D: Graph API — posts públicos da página (não precisa de permissão Ads Library)
  if (opts.pageId && saved === 0) {
    try {
      // Busca posts e conteúdo público da página via Graph API
      // Este endpoint usa apenas 'pages_read_engagement' que é mais comum
      const token = process.env.META_ACCESS_TOKEN;
      if (token) {
        const fields = "message,story,attachments{title,description,media,subattachments},created_time,permalink_url";
        const postsUrl = `https://graph.facebook.com/v20.0/${opts.pageId}/posts?` +
          `fields=${encodeURIComponent(fields)}&limit=25&access_token=${token}`;

        const postsRes = await fetch(postsUrl, {
          signal: AbortSignal.timeout(8000),
          headers: { "User-Agent": "MECPro/2.0" },
        });

        if (postsRes.ok) {
          const postsData: any = await postsRes.json();
          if (!postsData.error && Array.isArray(postsData.data)) {
            const posts = postsData.data;
            for (const post of posts.slice(0, 20)) {
              const attachment = post.attachments?.data?.[0];
              const entry: any = {
                adId:      post.id || `page_post_${Date.now()}_${Math.random().toString(36).slice(2)}`,
                adType:    attachment?.media?.image ? "image" : attachment?.subattachments ? "carousel" : "text",
                headline:  attachment?.title || null,
                bodyText:  post.message || post.story || null,
                cta:       null,
                startDate: post.created_time ? new Date(post.created_time) : null,
                isActive:  1,
                rawData:   JSON.stringify({
                  source:      "page_posts",
                  pageId:      opts.pageId,
                  permalink:   post.permalink_url,
                  description: attachment?.description,
                  mediaUrl:    attachment?.media?.image?.src,
                }).slice(0, 2000),
              };
              if (entry.headline || entry.bodyText) {
                await db.upsertScrapedAd({ competitorId, projectId, platform: "meta", ...entry });
                saved++;
              }
            }
            if (saved > 0) log.info("ai", "Page posts API OK", { competitorId, count: saved, pageId: opts.pageId });
          }
        }
      }
    } catch (e: any) {
      log.warn("ai", "Page posts API falhou", { message: e.message });
    }
  }

  return saved > 0;
}

// ── 2. Entry point por URL da Ads Library ───────────────────────────────────
async function fetchMetaAdsByUrl(competitorId: number, projectId: number, adsLibraryUrl: string, tokenOverride?: string): Promise<MetaFetchResult> {
  try {
    log.info("ai", "fetchMetaAdsByUrl", { url: adsLibraryUrl.slice(0, 100) });

    const pageIdMatch  = adsLibraryUrl.match(/view_all_page_id=(\d+)/);
    const keywordMatch = adsLibraryUrl.match(/[?&]q=([^&]+)/);
    const pageId       = pageIdMatch?.[1];
    const keyword      = keywordMatch ? decodeURIComponent(keywordMatch[1]) : null;

    const metaToken = tokenOverride || process.env.META_ACCESS_TOKEN;

    const result: MetaFetchResult = { ok: false };

    if (metaToken) {
      if (pageId) {
        const official = await fetchViaOfficialAPI(competitorId, projectId, { pageId, token: metaToken });
        if (official.ok) return official;
        result.accessDenied = result.accessDenied || official.accessDenied;
        result.tokenInvalid = result.tokenInvalid || official.tokenInvalid;
        result.permissionDenied = result.permissionDenied || official.permissionDenied;
      }
      if (keyword) {
        const official = await fetchViaOfficialAPI(competitorId, projectId, { keyword, token: metaToken });
        if (official.ok) return official;
        result.accessDenied = result.accessDenied || official.accessDenied;
        result.tokenInvalid = result.tokenInvalid || official.tokenInvalid;
        result.permissionDenied = result.permissionDenied || official.permissionDenied;
      }
    }

    const ok = await fetchViaPublicEndpoint(competitorId, projectId, {
      pageId:  pageId   || undefined,
      keyword: keyword  || undefined,
    });
    return { ...result, ok };

  } catch (e: any) {
    log.error("ai", "fetchMetaAdsByUrl error", { message: e.message });
    return { ok: false };
  }
}

// ── 3. Busca por Instagram handle ───────────────────────────────────────────
async function fetchMetaAdsByInstagram(competitorId: number, projectId: number, igUrl: string, tokenOverride?: string): Promise<MetaFetchResult> {
  const handle = igUrl
    .replace(/.*instagram\.com\//, "")
    .replace(/^@/, "")
    .split("/")[0]
    .split("?")[0]
    .trim();

  log.info("ai", "fetchMetaAdsByInstagram", { handle });

  const metaToken = tokenOverride || process.env.META_ACCESS_TOKEN;

  const result: MetaFetchResult = { ok: false };

  if (metaToken) {
    const official = await fetchViaOfficialAPI(competitorId, projectId, { keyword: handle, token: metaToken });
    if (official.ok) return official;
    result.accessDenied = official.accessDenied;
    result.tokenInvalid = official.tokenInvalid;
    result.permissionDenied = official.permissionDenied;
  }

  const ok = await fetchViaPublicEndpoint(competitorId, projectId, { keyword: handle });
  return { ...result, ok };
}

// ── 4. Busca automática por nome (sem nenhum identificador) ─────────────────
async function fetchMetaAdsByName(competitorId: number, projectId: number, name: string, tokenOverride?: string): Promise<MetaFetchResult> {
  log.info("ai", "fetchMetaAdsByName", { name });

  const metaToken = tokenOverride || process.env.META_ACCESS_TOKEN;

  // Gera variantes inteligentes do nome para aumentar chances de match
  const variants: string[] = [];

  // 1. Nome original
  variants.push(name);

  // 2. Capitalizado (embraed → Embraed)
  const cap = name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
  if (cap !== name) variants.push(cap);

  // 3. Uppercase (embraed → EMBRAED)
  const upper = name.toUpperCase();
  if (upper !== name && upper !== cap) variants.push(upper);

  // 4. Palavras individuais (se nome composto)
  const words = name.trim().split(/\s+/);
  if (words.length > 1) {
    variants.push(words[0]);
    variants.push(words[0].charAt(0).toUpperCase() + words[0].slice(1).toLowerCase());
    if (words.length > 2) variants.push(words.slice(0, 2).join(" "));
  }

  // 5. Remove acentos e caracteres especiais
  const normalized = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (normalized !== name.toLowerCase()) variants.push(normalized);

  // Deduplica mantendo ordem
  const seen = new Set<string>();
  const uniqueVariants = variants.filter(v => { if (seen.has(v)) return false; seen.add(v); return true; });

  log.info("ai", "fetchMetaAdsByName variantes", { variants: uniqueVariants });

  const result: MetaFetchResult = { ok: false };

  for (const variant of uniqueVariants) {
    if (metaToken) {
      const official = await fetchViaOfficialAPI(competitorId, projectId, { keyword: variant, token: metaToken });
      if (official.ok) {
        log.info("ai", "fetchMetaAdsByName: API oficial OK", { variant });
        return official;
      }
      result.accessDenied = result.accessDenied || official.accessDenied;
      result.tokenInvalid = result.tokenInvalid || official.tokenInvalid;
      result.permissionDenied = result.permissionDenied || official.permissionDenied;
      // Se code=10, não adianta tentar outras variantes com token
      if (result.permissionDenied) break;
    }

    const ok = await fetchViaPublicEndpoint(competitorId, projectId, { keyword: variant });
    if (ok) {
      log.info("ai", "fetchMetaAdsByName: público OK", { variant });
      return { ...result, ok: true };
    }
  }

  return result;
}

// ── Parser de resposta da Ads Library (endpoint público) ────────────────────
function parseAdsLibraryResponse(text: string): any[] {
  const ads: any[] = [];

  // Tenta 1: JSON com prefixo de segurança do FB
  try {
    const clean = text.replace(/^for\s*\(;;\);/, "").trim();
    const data  = JSON.parse(clean);

    // Navega pelas estruturas conhecidas da Ads Library
    const cards =
      data?.payload?.results           ||
      data?.data?.ad_cards             ||
      data?.results                    ||
      data?.payload?.ad_cards          ||
      [];

    for (const card of (Array.isArray(cards) ? cards : []).slice(0, 50)) {
      const snapshot  = card?.snapshot || card?.ad_snapshot || card;
      const archiveId = card?.adArchiveID || card?.ad_archive_id || card?.id;

      const entry: any = {
        adId:      archiveId || `pub_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        adType:    detectAdTypeFromSnapshot(snapshot),
        headline:  snapshot?.title      || snapshot?.link_title || snapshot?.caption || null,
        bodyText:  snapshot?.body?.markup?.__html?.replace(/<[^>]+>/g, "")
                || snapshot?.body_text  || snapshot?.message || null,
        cta:       snapshot?.cta_text   || snapshot?.call_to_action?.value || null,
        startDate: card.startDate       ? new Date(card.startDate * 1000)
                 : card.ad_creation_time ? new Date(card.ad_creation_time)
                 : null,
        isActive:  1,
        rawData:   JSON.stringify({
          source:   "ads_library_public",
          pageName: card?.page_name || snapshot?.page_name,
          pageId:   card?.page_id,
          spend:    card?.spend,
          reach:    card?.reach,
          snapshot: card?.ad_snapshot_url,
        }).slice(0, 2000),
      };

      // Só inclui se tem ao menos headline ou bodyText
      if (entry.headline || entry.bodyText) ads.push(entry);
    }

    if (ads.length > 0) return ads;
  } catch {}

  // Tenta 2: parsing com regex (HTML/formato desconhecido)
  try {
    const patterns = {
      headlines: [
        /\"title\":\s*\"((?:[^"\\]|\\.)*)\"/, // title
        /\"link_title\":\s*\"((?:[^"\\]|\\.)*)\"/,
        /\"caption\":\s*\"((?:[^"\\]|\\.)*)\"/,
      ],
      bodies: [
        /\"body_text\":\s*\"((?:[^"\\]|\\.)*)\"/, 
        /\"message\":\s*\"((?:[^"\\]|\\.)*)\"/,
      ],
      ctas: [
        /\"cta_text\":\s*\"((?:[^"\\]|\\.)*)\"/,
      ],
    };

    const extractAll = (text: string, pats: RegExp[]) => {
      const results: string[] = [];
      for (const p of pats) {
        const matches = [...text.matchAll(new RegExp(p.source, "g"))];
        matches.forEach(m => m[1] && results.push(m[1]));
      }
      return [...new Set(results)]; // deduplica
    };

    const headlines = extractAll(text, patterns.headlines);
    const bodies    = extractAll(text, patterns.bodies);
    const ctas      = extractAll(text, patterns.ctas);

    const max = Math.min(Math.max(headlines.length, bodies.length), 20);
    for (let i = 0; i < max; i++) {
      const h = headlines[i] || null;
      const b = bodies[i]    || null;
      if (!h && !b) continue;
      ads.push({
        adId:     `regex_${Date.now()}_${i}`,
        adType:   "image",
        headline: h,
        bodyText: b,
        cta:      ctas[i] || null,
        startDate: null,
        isActive: 1,
        rawData:  JSON.stringify({ source: "ads_library_public_regex" }),
      });
    }
  } catch {}

  return ads;
}

// ── detectAdType: Graph API (ads_archive) ────────────────────────────────────
function detectAdType(ad: any): string {
  const mediaType = ad?.ad_creative_media?.[0]?.type?.toLowerCase();
  if (mediaType?.includes("video"))    return "video";
  if (mediaType?.includes("carousel")) return "carousel";
  if (mediaType?.includes("image"))    return "image";
  // Fallbacks
  const media = ad.ad_creative_media?.[0];
  if (media?.video_sd_url || media?.video_hd_url) return "video";
  if (ad.ad_creative_media?.length > 1) return "carousel";
  if ((ad.ad_creative_link_titles?.length ?? 0) > 1) return "carousel";
  return ad?.adType || "image";
}

// ── detectAdTypeFromSnapshot: endpoint público ───────────────────────────────
function detectAdTypeFromSnapshot(snapshot: any): string {
  if (!snapshot) return "image";
  if (snapshot.videos?.length > 0)                               return "video";
  if (snapshot.cards?.length  > 1 || snapshot.images?.length > 1) return "carousel";
  if (snapshot.video_hd_url || snapshot.video_sd_url)            return "video";
  return "image";
}

// ── upsertScrapedAd: evita duplicatas por adId ──────────────────────────────
async function upsertScrapedAd(data: any) {
  // Delega para db.upsertScrapedAd que tem a lógica completa de upsert
  // incluindo os campos novos: pageName, pageId, publisherPlatforms, etc.
  return db.upsertScrapedAd(data);
}


// ── Fallback ⑤: scraping do site do concorrente → anúncios inferidos ────────
//
// Quando todas as tentativas da Meta Ads Library falham, raspa o site do
// concorrente para extrair sinais de marketing (headings, CTAs, preços)
// e usa a IA para inferir os anúncios prováveis.
// source: "website_scraping" (mais confiável que estimado puro)
//

// ── Graph API /page/posts — dados reais da página sem precisar Ads Library ──
// Camada 4: extrai posts públicos da página como anúncios (fonte real)
async function fetchViaGraphAPIPosts(
  competitorId: number,
  projectId: number,
  pageId: string,
  token: string,
): Promise<boolean> {
  try {
    log.info("ai", "[M2] fetchViaGraphAPIPosts iniciado", { competitorId, pageId });
    const fields = "id,message,story,full_picture,permalink_url,created_time,attachments";
    const url = `https://graph.facebook.com/v20.0/${pageId}/posts?fields=${fields}&limit=20&access_token=${token}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    const data = await res.json();

    const d2 = data as any;
    if (d2?.error) {
      log.warn("ai", "[M2] Graph API /posts erro", { code: d2.error.code, msg: d2.error.message?.slice(0, 80) });
      return false;
    }

    const posts: any[] = d2?.data || [];
    if (posts.length === 0) {
      log.info("ai", "[M2] Graph API /posts: sem posts públicos", { competitorId, pageId });
      return false;
    }

    let saved = 0;
    for (const post of posts) {
      const text = post.message || post.story || "";
      if (!text && !post.attachments) continue;

      // Extrai headline do attachment se disponível
      const attachment = post.attachments?.data?.[0];
      const headline = attachment?.title || attachment?.name ||
        (text.split("\n")[0]?.slice(0, 120)) || "Post orgânico";
      const bodyText = text.slice(0, 500) || null;
      const imageUrl = post.full_picture || attachment?.media?.image?.src || null;
      const landingUrl = attachment?.url || post.permalink_url || null;

      // CTA inferido do texto
      const cta = /link na bio|saiba mais|clique|acesse|veja mais/i.test(text) ? "Saiba mais"
        : /whatsapp|chame|fale/i.test(text) ? "Falar no WhatsApp"
        : /agende|marque|reserve/i.test(text) ? "Agendar"
        : /compre|adquira|garanta/i.test(text) ? "Comprar agora"
        : "Ver mais";

      await db.upsertScrapedAd({
        competitorId, projectId,
        platform: "meta",
        adId: `fbpost_${post.id}`,
        adType: imageUrl ? "image" : "text",
        headline,
        bodyText,
        cta,
        imageUrl,
        landingPageUrl: landingUrl,
        isActive: 1,
        startDate: post.created_time ? new Date(post.created_time) : new Date(),
        source: "meta_page_posts",
        rawData: JSON.stringify({ source: "meta_page_posts", postId: post.id, pageId }),
      });
      saved++;
    }

    if (saved > 0) {
      log.info("ai", "✅ Graph API /posts OK — posts como anúncios", { competitorId, pageId, saved });
      return true;
    }
    return false;
  } catch (e: any) {
    log.warn("ai", "[M2] fetchViaGraphAPIPosts erro", { message: e.message?.slice(0, 80) });
    return false;
  }
}

async function fetchViaWebsiteScraping(
  competitorId: number,
  projectId:    number,
  websiteUrl:   string,
  compName:     string,
): Promise<boolean> {
  if (!MECPRO_AI_URL || !websiteUrl) return false;

  try {
    log.info("ai", "[M2] fetchViaWebsiteScraping start", { websiteUrl, compName });
    // Tenta direto antes do HF Space para economizar tempo
    try {
      const directRes = await fetch(websiteUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/123.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
        },
        signal: AbortSignal.timeout(8000),
      });
      if (directRes.ok) {
        const html = await directRes.text();
        // Extrai título, meta description, headings e parágrafos do HTML
        const title    = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() || "";
        const desc     = html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)/i)?.[1]?.trim() || "";
        const ogDesc   = html.match(/<meta[^>]*property=["']og:description["'][^>]*content=["']([^"']+)/i)?.[1]?.trim() || "";
        const h1s      = [...html.matchAll(/<h1[^>]*>([^<]{3,})<\/h1>/gi)].map(m => m[1].replace(/<[^>]+>/g,"").trim()).filter(Boolean).slice(0, 4);
        const h2s      = [...html.matchAll(/<h2[^>]*>([^<]{3,})<\/h2>/gi)].map(m => m[1].replace(/<[^>]+>/g,"").trim()).filter(Boolean).slice(0, 6);
        const h3s      = [...html.matchAll(/<h3[^>]*>([^<]{3,})<\/h3>/gi)].map(m => m[1].replace(/<[^>]+>/g,"").trim()).filter(Boolean).slice(0, 4);
        const paras    = [...html.matchAll(/<p[^>]*>([^<]{20,})<\/p>/gi)].map(m => m[1].replace(/<[^>]+>/g,"").trim()).filter(t => t.length > 20 && !t.includes("©")).slice(0, 4);
        const siteText = [title, desc || ogDesc, ...h1s, ...h2s, ...h3s, ...paras].filter(Boolean).join(" | ");
        if (siteText.length > 30) {
          log.info("ai", "Website scraping direto OK", { competitorId, chars: siteText.length });
          // Usa Gemini para inferir anúncios a partir do conteúdo do site
          const sitePrompt = `Com base no conteúdo do site "${compName}" (${websiteUrl}):
"${siteText.slice(0, 1500)}"

Gere 8 anúncios variados para Meta Ads que esta empresa provavelmente usa.
Baseie-se no negócio real detectado: produto, público, diferenciais.
Responda SOMENTE em JSON:
{"ads": [{"adType":"image|video|carousel","headline":"max 40 chars","bodyText":"max 125 chars","cta":"Saiba Mais|Falar no WhatsApp|Ver opções|Agendar|Comprar Agora","daysAgo":20,"isActive":1}]}`;
          const siteRaw  = await gemini(sitePrompt, { temperature: 0.4 });
          const siteParsed = JSON.parse(siteRaw.replace(/```json|```/g, "").trim());
          let siteAds = siteParsed?.ads;
          const isMockSite = !Array.isArray(siteAds)||siteAds.length===0||/resultado|metodo|validado|5.000|3 fases/i.test(siteAds[0]?.headline||"");
          if (isMockSite) {
            log.info("ai","LLM retornou mock para site — parser HTML local",{competitorId});
            siteAds = parseHtmlIntoAds(siteText, competitorId, websiteUrl);
          }
          if (Array.isArray(siteAds) && siteAds.length > 0) {
            for (const ad of siteAds) {
              await db.upsertScrapedAd({
                competitorId, projectId, platform: "meta",
                adId:      `site_direct_${Date.now()}_${Math.random().toString(36).slice(2)}`,
                adType:    ad.adType   || "image",
                headline:  ad.headline || null,
                bodyText:  ad.bodyText || null,
                cta:       ad.cta      || null,
                startDate: ad.daysAgo ? new Date(Date.now() - ad.daysAgo * 24 * 60 * 60 * 1000) : new Date(),
                isActive:  ad.isActive ?? 1,
                rawData: JSON.stringify({ source: "website_scraping", via: "direct+gemini", url: websiteUrl }),
              });
            }
            log.info("ai", "fetchViaWebsiteScraping direto+Gemini OK", { competitorId, count: siteAds.length });
            return true;
          }
        }
      }
    } catch (e: any) {
      log.info("ai", "Website scraping direto falhou — tentando HF Space", { message: e.message?.slice(0, 60) });
    }

    // ① Raspa o site — timeout curto para não bloquear o pipeline
    let scrapeData: any = null;
    if (MECPRO_AI_URL) {
      try {
        const scrapeRes = await fetch(`${MECPRO_AI_URL}/scrape-website`, {
          method:  "POST",
          headers: { "Content-Type": "application/json" },
          signal:  AbortSignal.timeout(Math.min(AI_TIMEOUTS.websiteScrapeMs, 8000)),
          body: JSON.stringify({ url: websiteUrl, competitorName: compName, maxPages: 2 }),
        });
        if (scrapeRes.ok) {
          const sd = await scrapeRes.json() as any;
          if (sd.success && sd.data?.title) scrapeData = sd;
          else log.warn("ai", "scrape-website retornou vazio", { success: sd.success });
        } else {
          log.warn("ai", "scrape-website HTTP falhou", { status: scrapeRes.status });
        }
      } catch (e: any) {
        log.warn("ai", "scrape-website timeout/unreachable", { message: e.message?.slice(0, 50) });
      }
    }

    // Se HF Space falhou, tenta scraping direto simplificado via Gemini grounding
    if (!scrapeData) {
      log.info("ai", "[M2] HF Space indisponível — usando Gemini grounding como substituto de scraping", { compName, websiteUrl });
      return false; // Deixa o pipeline continuar para fetchViaSEOAnalysis
    }

    log.info("ai", "scrape-website OK", {
      pages: scrapeData.pagesScraped,
      title: scrapeData.data.title?.slice(0, 40),
    });

    // ② Busca o perfil do cliente para contexto do nicho
    const clientProfile = await db.getClientProfile(projectId) as any;
    const niche = clientProfile?.niche || "";

    // ③ Pede à IA para inferir anúncios a partir dos dados do site
    const adsRes = await fetch(`${MECPRO_AI_URL}/analyze-website-ads`, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      signal:  AbortSignal.timeout(AI_TIMEOUTS.websiteAnalyzeMs),
      body: JSON.stringify({
        competitorName: compName,
        niche,
        websiteData:    scrapeData.data,
        count:          7,
        mode:           "fast",
      }),
    });

    if (!adsRes.ok) {
      log.warn("ai", "analyze-website-ads falhou", { status: adsRes.status });
      return false;
    }

    const adsData = await adsRes.json() as any;
    const ads     = adsData?.data?.ads || adsData?.ads;

    if (!Array.isArray(ads) || ads.length === 0) {
      log.warn("ai", "analyze-website-ads sem anúncios", {});
      return false;
    }

    // ④ Persiste no banco com source = "website_scraping"
    const siteTitle = scrapeData.data.title || websiteUrl;
    for (const ad of ads) {
      await db.upsertScrapedAd({
        competitorId, projectId, platform: "meta",
        adId:      `ws_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        adType:    ad.adType   || "image",
        headline:  ad.headline || null,
        bodyText:  ad.bodyText || null,
        cta:       ad.cta      || null,
        startDate: ad.daysAgo
          ? new Date(Date.now() - ad.daysAgo * 24 * 60 * 60 * 1000)
          : new Date(Date.now() - Math.floor(Math.random() * 45) * 24 * 60 * 60 * 1000),
        isActive:  (ad.isActive ?? ((ad.daysAgo ?? 30) < 45 ? 1 : 0)),
        rawData: JSON.stringify({
          source:      "website_scraping",
          confidence:  ad.confidence || "medium",
          siteTitle,
          pagesScraped: scrapeData.pagesScraped,
          motor:       adsData.motor,
          note:        "Inferido do site do concorrente — mais preciso que estimado por nicho",
        }),
      });
    }

    log.info("ai", "fetchViaWebsiteScraping OK", {
      competitorId, count: ads.length, niche, pagesScraped: scrapeData.pagesScraped,
    });
    return true;

  } catch (e: any) {
    log.warn("ai", "fetchViaWebsiteScraping erro", { message: e.message });
    return false;
  }
}

// ── Fallback ⑥: análise SEO via IA ─────────────────────────────────────────
//
// Usa Gemini diretamente para inferir anúncios e estratégia digital baseado
// no nome da empresa, URL, nicho e perfil do cliente.
// source: "seo_analysis"
//
async function fetchViaSEOAnalysis(
  competitorId: number,
  projectId:    number,
  compName:     string,
  websiteUrl?:  string,
  igUrl?:       string,
): Promise<boolean> {

  // Tenta MECPro AI primeiro se disponível
  if (MECPRO_AI_URL) {
    try {
      log.info("ai", "[M2] fetchViaSEOAnalysis via MECPro AI start", { compName });
      const clientProfile = await db.getClientProfile(projectId) as any;
      const niche         = clientProfile?.niche || "";
      const res = await fetch(`${MECPRO_AI_URL}/seo-analysis`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ competitorName: compName, websiteUrl: websiteUrl || null, instagramUrl: igUrl || null, niche, clientProfile: clientProfile || null, mode: "fast" }),
        signal: AbortSignal.timeout(AI_TIMEOUTS.seoAnalysisMs),
      });
      if (res.ok) {
        const data = await res.json() as any;
        const ads  = data?.data?.ads;
        if (!data.success && data.error?.includes?.("503")) {
          log.warn("ai", "HF Space retornou 503 no /seo-analysis — usando Gemini direto");
        }
        if (Array.isArray(ads) && ads.length > 0) {
          for (const ad of ads) {
            await db.upsertScrapedAd({
              competitorId, projectId, platform: "meta",
              adId:      `seo_${Date.now()}_${Math.random().toString(36).slice(2)}`,
              adType:    ad.adType   || "image",
              headline:  ad.headline || null,
              bodyText:  ad.bodyText || null,
              cta:       ad.cta      || null,
              startDate: ad.daysAgo ? new Date(Date.now() - ad.daysAgo * 24 * 60 * 60 * 1000) : new Date(),
              isActive:  ad.isActive ?? 1,
              rawData: JSON.stringify({ source: "seo_analysis", via: "mecpro-ai", motor: data.motor }),
            });
          }
          log.info("ai", "fetchViaSEOAnalysis via MECPro AI OK", { competitorId, count: ads.length });
          return true;
        }
      }
    } catch (e: any) {
      const isTimeout = e.message?.includes("timeout") || e.message?.includes("aborted");
      log.warn("ai", `seo-analysis HF ${isTimeout ? "timeout" : "falhou"} — tentando Gemini direto`, { message: e.message });
    }
  }

  // Fallback: Gemini direto (independente do serviço externo)
  if (!GEMINI_API_KEY) {
    log.warn("ai", "Camada 6 indisponível — GEMINI_API_KEY não configurado");
    return false;
  }

  let niche = "marketing digital";
  let prompt = "";

  try {
    log.info("ai", "[M2] fetchViaSEOAnalysis via Gemini start", { compName });
    const clientProfile = await db.getClientProfile(projectId) as any;
    niche               = clientProfile?.niche || "marketing digital";
    const product       = clientProfile?.productService || "";
    const audience      = clientProfile?.targetAudience || "";
    const pain          = clientProfile?.mainPain || "";
    const uvp           = clientProfile?.uniqueValueProposition || "";

    prompt = `Você é um analista sênior de inteligência competitiva especializado em Meta Ads.

Sua tarefa é inferir os anúncios REAIS que a empresa "${compName}" está provavelmente veiculando no Facebook e Instagram Ads.

CONTEXTO DO MERCADO:
- Nicho: ${niche}
- Produto/Serviço concorrente ao cliente: ${product}
- Público-alvo do mercado: ${audience}
- Dor principal do público: ${pain}
- Proposta de valor do mercado: ${uvp}
${websiteUrl ? `- Site do concorrente: ${websiteUrl}` : ""}
${igUrl ? `- Instagram do concorrente: ${igUrl}` : ""}

INSTRUÇÕES:
1. Analise o nome "${compName}" e infira o posicionamento provável desta empresa
2. Gere 8 anúncios variados que representem a estratégia real de uma empresa deste porte neste nicho
3. Varie os formatos (image, video, carousel), CTAs e abordagens criativas
4. Use linguagem natural e persuasiva como apareceria num anúncio real do Facebook
5. Headlines com no máximo 40 caracteres e bodyText com no máximo 125 caracteres
6. Distribua entre diferentes estágios do funil: TOF (frio), MOF (morno), BOF (quente)

Responda SOMENTE com JSON válido:
{
  "ads": [
    {
      "adType": "image|video|carousel",
      "headline": "título persuasivo (máx 40 chars)",
      "bodyText": "texto principal real (máx 125 chars)",
      "cta": "Saiba Mais|Falar no WhatsApp|Agendar visita|Ver opções|Garantir vaga",
      "hook": "frase de gancho dos primeiros 3 segundos",
      "funnelStage": "TOF|MOF|BOF",
      "angle": "exclusividade|urgência|prova_social|educação|oferta|dor|transformação",
      "daysAgo": 15,
      "isActive": 1
    }
  ]
}`;

    const raw   = await gemini(prompt, { temperature: 0.5, cacheAs: "seo", cacheMeta: { niche: clientProfile?.niche, projectId } });
    const clean = raw.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(clean);
    const ads = parsed?.ads;

    if (!Array.isArray(ads) || ads.length === 0) return false;

    for (const ad of ads) {
      await db.upsertScrapedAd({
        competitorId, projectId, platform: "meta",
        adId:      `seo_gemini_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        adType:    ad.adType   || "image",
        headline:  ad.headline || null,
        bodyText:  ad.bodyText || null,
        cta:       ad.cta      || null,
        startDate: ad.daysAgo ? new Date(Date.now() - ad.daysAgo * 24 * 60 * 60 * 1000) : new Date(),
        isActive:  ad.isActive ?? 1,
        rawData: JSON.stringify({
          source:      "seo_analysis",
          via:         "gemini-direct",
          niche,
          hook:        ad.hook        || null,
          funnelStage: ad.funnelStage || null,
          angle:       ad.angle       || null,
          note:        "Inferido por IA com base no nome/nicho/contexto do concorrente",
        }),
      });
    }

    log.info("ai", "fetchViaSEOAnalysis via Gemini OK", { competitorId, count: ads.length });
    return true;

  } catch (e: any) {
    const msg = e.message || "";
    // Se foi quota (429), aguardar 8s e tentar uma última vez com modelo diferente
    if (msg.includes("429") || msg.includes("quota") || msg.includes("overloaded")) {
      try {
        log.info("ai", "[M2] fetchViaSEOAnalysis quota esgotada; aguardando retry", { compName });
        await sleep(8000);
        const retryRaw = await gemini(prompt, { temperature: 0.5 }, 2); // começa do modelo 3
        const retryClean = retryRaw.replace(/```json|```/g, "").trim();
        const retryParsed = JSON.parse(retryClean);
        const retryAds = retryParsed?.ads;
        if (Array.isArray(retryAds) && retryAds.length > 0) {
          for (const ad of retryAds) {
            await db.upsertScrapedAd({
              competitorId, projectId, platform: "meta",
              adId:      `seo_retry_${Date.now()}_${Math.random().toString(36).slice(2)}`,
              adType:    ad.adType   || "image",
              headline:  ad.headline || null,
              bodyText:  ad.bodyText || null,
              cta:       ad.cta      || null,
              startDate: ad.daysAgo ? new Date(Date.now() - ad.daysAgo * 24 * 60 * 60 * 1000) : new Date(),
              isActive:  ad.isActive ?? 1,
              rawData: JSON.stringify({ source: "seo_analysis", via: "gemini-retry", niche }),
            });
          }
          log.info("ai", "fetchViaSEOAnalysis retry OK", { competitorId, count: retryAds.length });
          return true;
        }
      } catch (retryErr: any) {
        log.warn("ai", "fetchViaSEOAnalysis retry também falhou", { message: retryErr.message });
      }
    }
    log.warn("ai", "fetchViaSEOAnalysis Gemini falhou", { message: e.message });
    return false;
  }
}
// ── generateMockAds: fallback com dados estimados POR NICHO ─────────────────
// 1º tenta MECPro AI /generate-mock-ads (qualquer nicho via IA)
// 2º fallback estático com 13 nichos cobertos
async function generateMockAds(competitorId: number, projectId: number, competitorName?: string) {
  // Busca nome real do concorrente no banco se não fornecido — evita usar "Concorrente" genérico
  let name = competitorName;
  if (!name) {
    try {
      const comp = await db.getCompetitorById(competitorId) as any;
      name = comp?.name || "Concorrente";
    } catch { name = "Concorrente"; }
  }

  // Antes de salvar, limpar mocks/SEO anteriores para evitar duplicatas
  // NUNCA apaga anúncios com fonte real (meta_ads_archive, ads_library_public, etc.)
  try {
    const existing = await db.getScrapedAdsByCompetitor(competitorId);
    const NON_REAL = new Set(["estimated", "estimated_ai", "seo_analysis", "website_scraping"]);
    const estimatedIds = existing
      .filter((a: any) => {
        try {
          const src = JSON.parse(a.rawData || "{}").source || "";
          return NON_REAL.has(src) || src.startsWith("estimated") || !src;
        } catch { return false; }
      })
      .map((a: any) => (a as any).id);
    for (const id of estimatedIds) {
      try { await db.deleteScrapedAd(id); } catch {}
    }
  } catch {}

  const clientProfile = await db.getClientProfile(projectId) as any;
  const niche         = clientProfile?.niche          || "";
  const product       = clientProfile?.productService  || "";
  const audience      = clientProfile?.targetAudience  || "";
  const pain          = clientProfile?.mainPain         || "";

  // ── 1. Tenta MECPro AI para gerar anúncios específicos do nicho ──────────
  let selectedAds: any[] | null = null;
  let generator = "static";

  // Eco mode: pula MECPro AI e Gemini, vai direto para motor híbrido local
  const useExternalLLM = shouldUseLLM("low");
  if (!useExternalLLM) {
    log.info("ai", "generateMockAds: ecoMode — usando motor híbrido local", { name, niche });
  }

  if (useExternalLLM && MECPRO_AI_URL) {
    try {
      log.info("ai", "[M2] generateMockAds via MECPro AI start", { name, niche });
      const res = await fetch(`${MECPRO_AI_URL}/generate-mock-ads`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        signal:  AbortSignal.timeout(AI_TIMEOUTS.mockGenerationMs),
        body: JSON.stringify({
          competitorName: name,
          niche,
          productService: product,
          targetAudience: audience,
          mainPain:       pain,
          count:          7,
          mode:           "fast",
        }),
      });
      if (res.ok) {
        const data = await res.json() as any;
        const ads  = data?.data?.ads || data?.ads;
        if (Array.isArray(ads) && ads.length > 0) {
          selectedAds = ads;
          generator   = `mecpro-ai (motor: ${data.motor || "?"})`;
          log.info("ai", `MECPro AI gerou ${ads.length} mock ads para nicho="${niche}"`, { motor: data.motor });
        }
      }
    } catch (e: any) {
      log.warn("ai", "MECPro AI /generate-mock-ads falhou — usando estático", { message: e.message });
    }
  }

  // ── 2. Fallback estático com 13 nichos ────────────────────────────────────
  if (!selectedAds) {
    selectedAds = _staticMockAds((name || "") as string, (niche || "") as string);
  }

  // ── 3. Persiste no banco ──────────────────────────────────────────────────
  for (const ad of selectedAds) {
    await db.upsertScrapedAd({
      competitorId, projectId, platform: "meta",
      adId:     `estimated_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      adType:   ad.adType   || "image",
      headline: ad.headline || null,
      bodyText: ad.bodyText || null,
      cta:      ad.cta      || null,
      startDate: ad.daysAgo
        ? new Date(Date.now() - ad.daysAgo * 24 * 60 * 60 * 1000)
        : new Date(Date.now() - Math.floor(Math.random() * 60) * 24 * 60 * 60 * 1000),
      isActive: (ad.daysAgo ?? 30) < 60 ? 1 : 0,
      rawData: JSON.stringify({
        source:    "estimated",
        niche,
        generator,
        note: "Dados estimados — configure META_ACCESS_TOKEN para anúncios reais",
      }),
    });
  }
  log.info("ai", "Mock ads saved", { count: selectedAds.length, competitorId, niche, generator });
}

// ── Templates estáticos — 13 nichos + genérico universal ──────────────────────
function _staticMockAds(name: string, rawNiche: string): any[] {
  const n = rawNiche.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  const detect = (): string => {
    if (n.includes("imov") || n.includes("imobil") || n.includes("aparta") || n.includes("real estate") || n.includes("loft") || n.includes("studio") || n.includes("empreend")) return "imoveis";
    if (n.includes("educa") || n.includes("curso") || n.includes("escola") || n.includes("ensino") || n.includes("infoprod")) return "educacao";
    if (n.includes("saude") || n.includes("medic") || n.includes("clinica") || n.includes("estetica") || n.includes("beleza")) return "saude";
    if (n.includes("ecomm") || n.includes("loja") || n.includes("varejo") || n.includes("moda") || n.includes("produto")) return "ecommerce";
    if (n.includes("financ") || n.includes("invest") || n.includes("banco") || n.includes("credit") || n.includes("seguro")) return "financeiro";
    if (n.includes("restaur") || n.includes("aliment") || n.includes("comida") || n.includes("food")) return "alimentacao";
    if (n.includes("academia") || n.includes("fitness") || n.includes("treino") || n.includes("esporte")) return "fitness";
    if (n.includes("advoca") || n.includes("juridic") || n.includes("direito")) return "juridico";
    if (n.includes("pet") || n.includes("animal") || n.includes("veterinar")) return "pet";
    if (n.includes("construc") || n.includes("reforma") || n.includes("arquitet")) return "construcao";
    if (n.includes("turismo") || n.includes("viagem") || n.includes("hotel") || n.includes("travel")) return "turismo";
    if (n.includes("tecnolog") || n.includes("software") || n.includes("saas") || n.includes("app") || n.includes("b2b")) return "tech";
    // Fallback: tenta detectar pelo nome do concorrente
    const nl = name.toLowerCase();
    if (nl.includes("imov") || nl.includes("imobil") || nl.includes("aparta")) return "imoveis";
    if (nl.includes("edu") || nl.includes("escola") || nl.includes("coleg"))   return "educacao";
    if (nl.includes("saude") || nl.includes("medic") || nl.includes("clinic")) return "saude";
    if (nl.includes("financ") || nl.includes("invest") || nl.includes("bank")) return "financeiro";
    return "generico";
  };

  const key = detect();

  const templates: Record<string, any[]> = {
    imoveis: [
      { adType: "video",    headline: `${name}: Apartamento frente mar em Balneário Camboriú`,  bodyText: "Vista permanente para o mar, 2 e 3 suítes. Pronto para morar.",             cta: "Ver imóvel",        daysAgo: 10 },
      { adType: "image",    headline: `${name}: Alto padrão com localização privilegiada`,      bodyText: "Empreendimento de luxo no centro. 4 vagas, lazer completo.",                 cta: "Agendar visita",    daysAgo: 21 },
      { adType: "carousel", headline: `${name}: 5 imóveis de alto padrão disponíveis agora`,   bodyText: "De studios a coberturas. Financiamento facilitado.",                         cta: "Ver opções",        daysAgo: 35 },
      { adType: "video",    headline: `${name}: Invista no metro mais valorizado do Brasil`,    bodyText: "Valoriza acima da média nacional. Rentabilidade comprovada.",                cta: "Quero investir",    daysAgo: 18 },
      { adType: "image",    headline: `${name}: Oportunidade — últimas unidades`,              bodyText: "Últimas unidades. Condições exclusivas para fechar.",                        cta: "Garantir agora",    daysAgo: 7  },
      { adType: "carousel", headline: `${name}: Apartamentos com lazer completo`,              bodyText: "Piscina, academia, salão de festas, spa. Conheça o projeto.",               cta: "Conhecer projeto",  daysAgo: 45 },
      { adType: "video",    headline: `${name}: Depoimento de cliente satisfeito`,             bodyText: "Valorizou 32% em 18 meses. Veja histórias reais de quem investiu.",         cta: "Ver depoimentos",   daysAgo: 60 },
    ],
    educacao: [
      { adType: "video",    headline: `${name}: Certificação reconhecida em 6 semanas`,        bodyText: "Aulas ao vivo + gravadas. Suporte individual. Certificado válido.",          cta: "Quero me inscrever", daysAgo: 12 },
      { adType: "image",    headline: `${name}: Bolsa de 50% para novos alunos`,               bodyText: "Última turma com desconto. Parcele em até 12x sem juros.",                   cta: "Garantir bolsa",    daysAgo: 5  },
      { adType: "carousel", headline: `${name}: O que você vai aprender`,                      bodyText: "Módulo 1 ao 8 — do básico ao avançado. Material atualizado.",                cta: "Ver grade",         daysAgo: 30 },
      { adType: "video",    headline: `${name}: Aluno empregado em 3 meses`,                   bodyText: "Nossos alunos conseguem emprego 3x mais rápido.",                            cta: "Saiba mais",        daysAgo: 20 },
      { adType: "image",    headline: `${name}: Mentoria incluída no plano`,                   bodyText: "Acesso direto ao professor. Dúvidas respondidas em até 24h.",               cta: "Começar agora",     daysAgo: 45 },
    ],
    saude: [
      { adType: "video",    headline: `${name}: Transforme seu corpo em 90 dias`,              bodyText: "Protocolo personalizado. Acompanhamento diário. +3.000 resultados.",         cta: "Quero começar",     daysAgo: 15 },
      { adType: "image",    headline: `${name}: Consulta online no mesmo dia`,                 bodyText: "Sem fila de espera. Atendimento humanizado. Planos a partir de R$ 79/mês.", cta: "Agendar agora",     daysAgo: 8  },
      { adType: "carousel", headline: `${name}: Tratamentos que realmente funcionam`,          bodyText: "Antes e depois reais. Mais de 2.000 pacientes satisfeitos.",                 cta: "Ver resultados",    daysAgo: 22 },
      { adType: "video",    headline: `${name}: Procedimento sem dor e resultado rápido`,      bodyText: "Tecnologia de última geração. Resultado em 1 sessão.",                       cta: "Agendar avaliação", daysAgo: 45 },
    ],
    ecommerce: [
      { adType: "image",    headline: `${name}: Frete grátis para todo o Brasil`,             bodyText: "Compre hoje, receba amanhã em capitais. Parcele em até 10x.",                cta: "Comprar agora",     daysAgo: 3  },
      { adType: "carousel", headline: `${name}: Coleção nova chegou`,                          bodyText: "Mais de 200 novidades. Preços de lançamento por 48h.",                       cta: "Ver coleção",       daysAgo: 7  },
      { adType: "video",    headline: `${name}: Mais de 4.500 avaliações 5 estrelas`,          bodyText: "Veja por que é o favorito dos clientes.",                                    cta: "Ver produto",       daysAgo: 18 },
      { adType: "image",    headline: `${name}: Encomende com antecedência`,                 bodyText: "Até 50% off em produtos selecionados. Estoque limitado.",                    cta: "Consultar",        daysAgo: 4  },
    ],
    financeiro: [
      { adType: "video",    headline: `${name}: Seu dinheiro rendendo mais`,                   bodyText: "Rentabilidade acima do CDI. Zero taxa de administração. Resgate diário.",    cta: "Simular agora",     daysAgo: 10 },
      { adType: "image",    headline: `${name}: Crédito aprovado em minutos`,                 bodyText: "Taxa a partir de 1,49% ao mês. Sem consulta ao SPC.",                        cta: "Solicitar crédito", daysAgo: 6  },
      { adType: "carousel", headline: `${name}: Invista com segurança`,                       bodyText: "CDB, LCI, Fundos e mais. Garantia do FGC.",                                  cta: "Abrir conta",       daysAgo: 25 },
      { adType: "video",    headline: `${name}: Proteja seu patrimônio`,                       bodyText: "Seguros e previdência para você e sua família. Cotação grátis.",             cta: "Cotar agora",       daysAgo: 14 },
    ],
    alimentacao: [
      { adType: "image",    headline: `${name}: Sabor de verdade, entrega rápida`,             bodyText: "Ingredientes frescos. Entrega em 30 minutos.",                               cta: "Pedir agora",       daysAgo: 4  },
      { adType: "video",    headline: `${name}: O prato favorito de quem ama comer bem`,       bodyText: "Mais de 5.000 pedidos no mês. Veja o que os clientes falam.",               cta: "Ver cardápio",      daysAgo: 12 },
      { adType: "carousel", headline: `${name}: 5 pratos que você precisa experimentar`,       bodyText: "Feitos na hora, com ingredientes selecionados.",                             cta: "Pedir já",          daysAgo: 8  },
      { adType: "image",    headline: `${name}: Combo especial com 20% de desconto`,           bodyText: "Válido até domingo. Retire ou receba em casa.",                              cta: "Pegar oferta",      daysAgo: 3  },
    ],
    fitness: [
      { adType: "video",    headline: `${name}: Treino personalizado para seus objetivos`,       bodyText: "Treino personalizado + nutrição. Consulte nossos planos.",         cta: "Começar agora",     daysAgo: 15 },
      { adType: "image",    headline: `${name}: Primeira semana grátis`,                       bodyText: "Sem fidelidade. Cancele quando quiser. Venha conhecer.",                     cta: "Agendar aula",      daysAgo: 5  },
      { adType: "carousel", headline: `${name}: Estrutura completa para seu treino`,           bodyText: "Musculação, cardio, funcional e mais. Tudo em um lugar.",                    cta: "Conhecer",          daysAgo: 20 },
      { adType: "video",    headline: `${name}: Resultados reais de alunos reais`,             bodyText: "Veja as transformações dos nossos alunos em 3 meses.",                       cta: "Ver histórias",     daysAgo: 30 },
    ],
    juridico: [
      { adType: "image",    headline: `${name}: Seus direitos protegidos sem burocracia`,      bodyText: "Atendimento online em todo o Brasil. Primeira consulta gratuita.",           cta: "Falar com advogado", daysAgo: 10 },
      { adType: "video",    headline: `${name}: Você sabia que tem direito a isso?`,           bodyText: "Milhares de pessoas não conhecem seus direitos. Consulte agora.",            cta: "Quero saber mais",  daysAgo: 20 },
      { adType: "carousel", headline: `${name}: Casos resolvidos em menos de 30 dias`,         bodyText: "Trabalhista, cível, família. Especialistas em cada área.",                   cta: "Consultar agora",   daysAgo: 35 },
      { adType: "image",    headline: `${name}: Honorários só com resultado`,                  bodyText: "Sem cobrança antecipada. Você paga apenas se ganharmos.",                    cta: "Consultar grátis",  daysAgo: 7  },
    ],
    pet: [
      { adType: "image",    headline: `${name}: Seu pet merece o melhor cuidado`,              bodyText: "Banho e tosa, veterinário e hotel. Tudo em um lugar.",                       cta: "Agendar agora",     daysAgo: 7  },
      { adType: "video",    headline: `${name}: Ração premium com entrega em casa`,            bodyText: "Marcas top com frete grátis. Seu pet vai adorar.",                           cta: "Comprar agora",     daysAgo: 14 },
      { adType: "carousel", headline: `${name}: Cuidado completo para seu melhor amigo`,       bodyText: "Vacinas, consultas, petshop. Especialistas certificados.",                   cta: "Conhecer",          daysAgo: 25 },
      { adType: "video",    headline: `${name}: Veterinário online 24h`,                       bodyText: "Tire dúvidas sobre seu pet a qualquer hora. Planos a partir de R$ 29/mês.", cta: "Assinar agora",     daysAgo: 18 },
    ],
    construcao: [
      { adType: "video",    headline: `${name}: Reforma sem dor de cabeça`,                    bodyText: "Orçamento grátis em 24h. Material + mão de obra. Garantia de 5 anos.",      cta: "Pedir orçamento",   daysAgo: 12 },
      { adType: "image",    headline: `${name}: Sua casa nova sem obra interminável`,           bodyText: "Prazo garantido no contrato. Mais de 500 projetos entregues.",               cta: "Falar agora",       daysAgo: 22 },
      { adType: "carousel", headline: `${name}: Antes e depois — projetos reais`,              bodyText: "Veja a transformação que fizemos na casa dos nossos clientes.",               cta: "Ver projetos",      daysAgo: 40 },
      { adType: "video",    headline: `${name}: Construção do zero com preço justo`,           bodyText: "Do projeto à entrega. Engenheiros e arquitetos dedicados.",                  cta: "Solicitar visita",  daysAgo: 15 },
    ],
    turismo: [
      { adType: "carousel", headline: `${name}: Pacotes incríveis com tudo incluído`,          bodyText: "Voos, hotel e passeios. Parcele em até 12x sem juros.",                      cta: "Ver pacotes",       daysAgo: 8  },
      { adType: "video",    headline: `${name}: A viagem dos seus sonhos pelo melhor preço`,   bodyText: "Mais de 10.000 viajantes satisfeitos. Nacionais e internacionais.",           cta: "Quero viajar",      daysAgo: 18 },
      { adType: "image",    headline: `${name}: Reserve com antecedência`,                     bodyText: "Passagens + hotel com condições especiais. Consulte disponibilidade.",                        cta: "Garantir agora",    daysAgo: 3  },
      { adType: "video",    headline: `${name}: Lua de mel inesquecível`,                      bodyText: "Roteiros exclusivos para casais. Resorts e experiências únicas.",             cta: "Planejar viagem",   daysAgo: 30 },
    ],
    tech: [
      { adType: "video",    headline: `${name}: Automatize e escale seu negócio`,              bodyText: "Software que integra, automatiza e cresce com você. Teste 14 dias grátis.",  cta: "Testar grátis",     daysAgo: 10 },
      { adType: "image",    headline: `${name}: Reduza custos em 40% com IA`,                  bodyText: "Empresas economizam em média 40% em operações com nossa solução.",            cta: "Ver demonstração",  daysAgo: 20 },
      { adType: "carousel", headline: `${name}: Do caos à produtividade em 1 semana`,          bodyText: "Gestão de tarefas, CRM e relatórios em um único lugar.",                     cta: "Começar agora",     daysAgo: 30 },
      { adType: "video",    headline: `${name}: Integração com todas as ferramentas`,          bodyText: "Conecta com WhatsApp, CRM, ERP e mais. Setup em 1 hora.",                    cta: "Ver integrações",   daysAgo: 14 },
    ],
    generico: [
      { adType: "video",    headline: `${name}: A solução que você procurava`,                 bodyText: "Descubra como centenas de clientes transformaram seus resultados.",           cta: "Saiba mais",        daysAgo: 45 },
      { adType: "image",    headline: `${name}: Consulte disponibilidade`,                    bodyText: "Informe-se sobre condições para novos clientes. Consulte vagas disponíveis.",                  cta: "Consultar",        daysAgo: 12 },
      { adType: "carousel", headline: `${name}: 5 razões para nos escolher`,                   bodyText: "Qualidade, atendimento, resultado, suporte e preço justo.",                  cta: "Conhecer",          daysAgo: 67 },
      { adType: "video",    headline: `${name}: Depoimentos reais de clientes`,                bodyText: "Veja o que nossos clientes falam sobre os resultados obtidos.",               cta: "Ver depoimentos",   daysAgo: 8  },
      { adType: "image",    headline: `${name}: Comece hoje mesmo`,                            bodyText: "Processo simples e rápido. Suporte completo desde o primeiro dia.",           cta: "Começar agora",     daysAgo: 23 },
      { adType: "carousel", headline: `${name}: Conheça nossas soluções`,                      bodyText: "Opções para todos os perfis e orçamentos.",                                  cta: "Ver mais",          daysAgo: 35 },
      { adType: "video",    headline: `${name}: O diferencial que muda tudo`,                  bodyText: "Descubra a estratégia que nos coloca à frente do mercado.",                  cta: "Descobrir",         daysAgo: 91 },
    ],
  };

  return templates[key] || templates.generico;
}



// ── Módulo 3: Market Intelligence ──
// ── Lock para evitar generateMarketAnalysis simultâneas do mesmo projeto ─────
const _marketAnalysisLock = new Map<number, Promise<any>>();

export async function generateMarketAnalysis(projectId: number) {
  const existing = _marketAnalysisLock.get(projectId);
  if (existing) {
    log.info("ai", "generateMarketAnalysis já em andamento — aguardando", { projectId });
    try { return await existing; } catch { /* ignora */ }
  }
  const promise = _generateMarketAnalysisImpl(projectId);
  _marketAnalysisLock.set(projectId, promise);
  try {
    return await promise;
  } finally {
    _marketAnalysisLock.delete(projectId);
  }
}

async function _generateMarketAnalysisImpl(projectId: number) {
  // Verifica se análise existente tem menos de 7 dias — evita regenerar sem necessidade
  // Os dados de concorrentes raramente mudam de um dia para o outro
  const existing = await db.getMarketAnalysis(projectId);
  if (existing) {
    const ageMs = Date.now() - new Date((existing as any).updatedAt || (existing as any).createdAt || 0).getTime();
    const ageDays = ageMs / (1000 * 60 * 60 * 24);
    if (ageDays < 7) {
      log.info("ai", "generateMarketAnalysis: análise recente reutilizada", {
        projectId, ageDays: Math.round(ageDays * 10) / 10,
      });
      return existing;
    }
    log.info("ai", "generateMarketAnalysis: análise com mais de 7 dias — regenerando", {
      projectId, ageDays: Math.round(ageDays),
    });
  }
  log.info("ai", "generateMarketAnalysis start", { projectId });

  const project       = await db.getProjectById(projectId);
  const clientProfile = await db.getClientProfile(projectId);
  const competitors   = await db.getCompetitorsByProjectId(projectId);
  const allAds: any[] = [];
  for (const comp of competitors) {
    const ads = await db.getScrapedAdsByCompetitor((comp as any).id);
    allAds.push(...ads.map((a: any) => ({ ...a, competitorName: (comp as any).name })));
  }

  // Monta seção detalhada com textos reais de cada concorrente
  const competitorsDetail = competitors.map((c: any) => {
    const compAds    = allAds.filter((a: any) => a.competitorName === c.name);
    const activeAds  = compAds.filter((a: any) => a.isActive);
    const ctaFreq    = compAds.reduce((acc: any, a: any) => { if (a.cta) acc[a.cta] = (acc[a.cta] || 0) + 1; return acc; }, {});
    const topCtas    = Object.entries(ctaFreq).sort((a: any, b: any) => b[1] - a[1]).slice(0, 3).map(([cta]) => cta);
    const fmtFreq    = compAds.reduce((acc: any, a: any) => { if (a.adType) acc[a.adType] = (acc[a.adType] || 0) + 1; return acc; }, {});
    const topFmts    = Object.entries(fmtFreq).sort((a: any, b: any) => b[1] - a[1]).map(([fmt, n]) => `${fmt}(${n})`).join(", ");

    // Headlines deduplicadas (max 3 para reduzir tamanho do prompt)
    const headlines  = [...new Set(compAds.map((a: any) => a.headline).filter(Boolean))].slice(0, 3);
    // Copies deduplicadas, primeiros 100 chars para caber no Groq
    const copies     = [...new Set(compAds.filter((a: any) => a.bodyText).map((a: any) => (a.bodyText as string).slice(0, 100)))].slice(0, 2);
    // Faixas de investimento
    const spends     = compAds.map((a: any) => { try { return JSON.parse(a.rawData || "{}").spend; } catch { return null; } }).filter(Boolean).slice(0, 5);

    return `CONCORRENTE: ${c.name}
  Website: ${(c as any).website || "n/a"}
  Total de anúncios: ${compAds.length} | Ativos: ${activeAds.length} | Formatos: ${topFmts || "n/a"}
  CTAs mais usados: ${topCtas.join(", ") || "n/a"}
  Investimento (faixas Meta): ${spends.join(", ") || "n/a"}

  Top headlines:
${headlines.map((h: any, i: number) => `    [${i + 1}] ${h}`).join("\n") || "    (sem headlines)"}

  Top copies:
${copies.map((cp: any, i: number) => `    [${i + 1}] ${cp}`).join("\n") || "    (sem copies)"}

  CTAs: ${topCtas.join(" | ") || "n/a"}`;
  }).join("\n\n");

  const prompt = `
PROJETO: ${(project as any)?.name || "Sem nome"}

PERFIL DO CLIENTE:
- Empresa: ${(clientProfile as any)?.companyName || "—"}
${(clientProfile as any)?.productName ? `- PRODUTO ANUNCIADO: "${(clientProfile as any)?.productName}" ← USE ESTE NOME` : ""}
- Nicho: ${(clientProfile as any)?.niche || "—"}
- Produto/Serviço: ${(clientProfile as any)?.productService || "—"}
${(clientProfile as any)?.productPrice ? `- Preço/Oferta: ${(clientProfile as any)?.productPrice}` : ""}
${(clientProfile as any)?.productDifferentials && !isAbsenceAnswer((clientProfile as any).productDifferentials) ? `- Diferenciais do produto: ${(clientProfile as any)?.productDifferentials}` : ""}
${(clientProfile as any)?.productProofPoints && !isAbsenceAnswer((clientProfile as any).productProofPoints) ? `- PROVAS SOCIAIS: ${(clientProfile as any)?.productProofPoints}` : ""}
${(clientProfile as any)?.productCTA ? `- CTA preferido: "${(clientProfile as any)?.productCTA}"` : ""}
- Público-alvo: ${(clientProfile as any)?.targetAudience || "—"}
- Dor principal: ${(clientProfile as any)?.mainPain || "—"}
- Proposta de valor: ${(clientProfile as any)?.uniqueValueProposition || "—"}
- Transformação desejada: ${(clientProfile as any)?.desiredTransformation || "—"}
- Objeções dos clientes: ${(clientProfile as any)?.mainObjections || "—"}
${(clientProfile as any)?.city ? `- Cidade/Região: ${(clientProfile as any)?.city}` : ""}
${(clientProfile as any)?.averageTicket ? `- Ticket médio: R$ ${(clientProfile as any)?.averageTicket}` : ""}
- Objetivo da campanha: ${(clientProfile as any)?.campaignObjective || "leads"}
- Budget mensal: R$ ${(clientProfile as any)?.monthlyBudget || "não informado"}
${(clientProfile as any)?.copyStructure && (clientProfile as any)?.copyStructure !== "mixed" ? `- Estrutura de copy: ${(clientProfile as any)?.copyStructure}` : ""}

CENÁRIO COMPETITIVO (${competitors.length} concorrentes | ${allAds.length} anúncios analisados):
${competitorsDetail || "Nenhum concorrente cadastrado ainda."}

Gere uma análise de mercado completa em JSON:
{
  "competitiveGaps": "string: lacunas que os concorrentes deixam abertas — seja específico com base nos anúncios reais",
  "unexploredOpportunities": "string: oportunidades inexploradas identificadas nos dados",
  "suggestedPositioning": "string: posicionamento recomendado com base nas fraquezas dos concorrentes",
  "threats": "string: ameaças concretas identificadas (quem está mais ativo, o que está escalando)",
  "competitiveMap": "string: mapa do cenário atual — quem lidera, quem é nicho, onde há espaço"
}
`;

  let result: any;
  try {
    // Monta payload para o MECPro AI Service
    const competitorsPayload = competitors.map((c: any) => ({
      name: c.name,
      ads:  allAds
        .filter((a: any) => a.competitorName === c.name)
        .slice(0, 8)
        .map((a: any) => ({
          adType:   a.adType,
          isActive: a.isActive,
          headline: a.headline,
          bodyText: a.bodyText?.slice(0, 200),
          cta:      a.cta,
        })),
    }));

    // Tenta MECPro AI Service (Groq gratuito) primeiro
    result = await mecproAI("market-analysis", {
      projectName:   (project as any)?.name || "Projeto",
      clientProfile: clientProfile || undefined,
      competitors:   competitorsPayload,
    });

    // Fallback para Gemini direto (com controle de quota)
    if (!result) {
      if (shouldUseLLM("medium")) {
        const raw = await gemini(prompt, { temperature: 0.3, cacheAs: "market_analysis", cacheMeta: { projectId: projectId } });
        result = JSON.parse(raw);
      } else {
        log.info("ai", "Market analysis: modo econômico ativo — usando dados locais do banco");
        result = null; // força fallback local abaixo
        throw new Error("eco_mode");
      }
    }

    // Normaliza resposta aninhada (ex: { data: { competitiveGaps: ... } })
    if (result && !result.competitiveGaps && (result.data || result.result || result.response)) {
      result = result.data ?? result.result ?? result.response;
    }
  } catch (e: any) {
    const isEcoMode = e.message === "eco_mode";
    log.warn("ai", isEcoMode ? "Market analysis: modo econômico — usando dados locais" : "Market analysis parse error", { error: e.message });
    // Usa dados REAIS do banco em vez de mensagens genéricas
    const adPatterns = await db.getAdPatterns(clientProfile?.niche || "geral", undefined, 50).catch(() => [] as any[]);
    result = buildMarketAnalysisFromData(competitors, allAds, clientProfile, adPatterns);
  }

  const aiModel = MECPRO_AI_URL ? "mecpro-ai/groq" : GEMINI_API_KEY ? "gemini-2.5-flash" : "mock";
  const analysis = await db.upsertMarketAnalysis({
    projectId,
    ...result,
    aiModel,
  });

  log.info("ai", "generateMarketAnalysis done", { projectId });
  return analysis;
}

// ── Geração automática de personas a partir do targetAudience ──────────────
export async function generatePersonasFromAudience(
  targetAudience: string,
  niche: string,
  companyName: string,
): Promise<string | null> {
  if (!targetAudience || targetAudience.length < 10) return null;
  try {
    const prompt = `Você é especialista em segmentação de público para Meta Ads.
Dado este público-alvo: "${targetAudience}"
Nicho: "${niche}" | Empresa: "${companyName}"

Gere 3 personas detalhadas e específicas. Responda APENAS em JSON:
{
  "personas": [
    {
      "name": "Nome fictício representativo",
      "age": "faixa etária exata",
      "occupation": "profissão específica",
      "income": "renda mensal aproximada",
      "pain": "dor específica que este produto resolve PARA ELA",
      "desire": "desejo emocional real (não genérico)",
      "objection": "objeção principal antes de comprar",
      "trigger": "gatilho que a faz agir agora",
      "language": "como ela fala e se comunica (formal/informal/gírias)",
      "whereFinds": "onde ela passa tempo online (Instagram, TikTok, Google etc)"
    }
  ]
}`;
    const raw = await gemini(prompt, { temperature: 0.4, cacheAs: "personas" });
    const clean = raw.replace(/\`\`\`json|\`\`\`/g, "").trim();
    const parsed = JSON.parse(clean);
    return JSON.stringify(parsed.personas);
  } catch {
    return null;
  }
}

// ── Módulo 4: Gerar campanha ──
// Achado real (Gra Kau Delícias, campanha #762): headline/description já
// distinguiam card com conteúdo real (index < baseCards.length) de card
// "extra" além do conjunto disponível (usa o rótulo genérico de ângulo) —
// mas copy/hook não seguiam a mesma regra e SEMPRE levavam o rótulo
// interno de organização ("Oferta principal: ", "Variedade e escolha da
// campanha"), mesmo quando já existia copy/hook reais e prontos pra
// aquele card. O rótulo é uma etiqueta de organização interna, não texto
// pensado pro cliente final ler. Função pura de nível de módulo (não
// pode ficar dentro de generateCampaign — export só é válido no topo do
// arquivo) pra dar pra testar isolada.
export function applyAngleLabelsToFallbackCards(baseCards: any[], total: number): any[] {
  const angleLabels = [
    "Oferta principal",
    "Variedade e escolha",
    "Como funciona",
    "Diferencial real",
    "Proximo passo",
    "Atendimento direto",
  ];
  return Array.from({ length: Math.max(total, 1) }, (_, index) => {
    const base = baseCards[index % Math.max(baseCards.length, 1)] || baseCards[0];
    const label = angleLabels[index] || `Ponto ${index + 1}`;
    const hasRealCard = index < baseCards.length;
    return {
      ...base,
      headline: trimMetaField(hasRealCard ? base.headline : label, 40),
      description: trimMetaField(hasRealCard ? base.description : "Card distinto", 30),
      copy: hasRealCard ? base.copy : `${label}: ${base.copy}`,
      hook: hasRealCard ? base.hook : trimMetaField(`${label} da campanha`, 80),
      solution: trimMetaField(base.solution || label, 220),
    };
  });
}

export async function generateCampaign(input: {
  projectId: number; userId?: number; name: string; objective: string;
  platform: string; budget: number; duration: number; extraContext?: string;
  /** P2-1: avisa a etapa real da geracao (nunca recebe texto do usuario). */
  onEtapa?: (etapa: "briefing" | "concorrentes" | "textos" | "criativos" | "salvando") => void;
  segment?: string;
  ageMin?: number; ageMax?: number; regions?: string[]; countries?: string[];
  locationMode?: "brasil" | "paises" | "raio"; geoCity?: string; geoRadius?: number;
  mediaFormat?: string; audienceProfile?: string; leadForm?: any;
  realImages?: string[];  // fotos reais do cliente (modo upload)
  photoInsights?: Array<{
    url: string;
    originalIndex: number;
    fileName?: string;
    role: string;
    copyAngle: string;
    labels?: string[];
    objects?: string[];
    textFound?: string;
    hasText?: boolean;
    qualityScore?: number | null;
    isFeatured?: boolean;
  }>;
  // (sessão 34, 13/08) — rótulos do Google Vision extraídos das fotos reais
  // (ex: "piscina", "varanda"), já deduplicados e limitados a poucos itens
  // pelo chamador. Usado como sinal visual SUTIL na copy — nunca como fato
  // confirmado (ver ressalva no prompt abaixo).
  visualLabels?: string[];
  numCreatives?: number;  // quantidade de criativos a gerar (2-10) — default: 1 por foto real, ou 4 se não houver fotos
}) {
  log.info("ai", "generateCampaign start", {
    projectId: input.projectId, objective: input.objective,
    realImages: input.realImages?.length || 0,
  });

  input.onEtapa?.("briefing");
  const clientProfile = await db.getClientProfile(input.projectId);
  input.onEtapa?.("concorrentes");
  const competitors   = await db.getCompetitorsByProjectId(input.projectId);
  const marketAnalysis = await db.getMarketAnalysis(input.projectId);

  // ── AUDITORIA: logar o que chegou de cada módulo ──────────────────────────
  // Sanitiza productService — remove endereço/horário que contamina a copy
  const sanitizeService = (raw: string | undefined | null): string => {
    if (!raw) return "";
    return String(raw)
      .replace(/endere[cç]o[^\n]*/gi, "")
      .replace(/hor[aá]rio[^\n]*/gi, "")
      .replace(/segunda[^\n]*/gi, "")
      .replace(/cep[^\n]*/gi, "")
      .replace(/rodovia[^\n]*/gi, "")
      .replace(/br-?\d+[^\n]*/gi, "")
      .replace(/\n{2,}/g, "\n")
      .trim()
      .slice(0, 120);
  };

  log.info("ai", "📋 Módulo 1 — clientProfile carregado", {
    projectId: input.projectId,
    found: !!clientProfile,
    companyName:           (clientProfile as any)?.companyName          || "❌ VAZIO",
    niche:                 (clientProfile as any)?.niche                || "❌ VAZIO",
    productService:        (clientProfile as any)?.productService       || "❌ VAZIO",
    productName:           (clientProfile as any)?.productName          || "⚠️ não preenchido",
    productDifferentials:  (clientProfile as any)?.productDifferentials ? "✅ " + String((clientProfile as any).productDifferentials).slice(0, 60) : "❌ VAZIO",
    productProofPoints:    (clientProfile as any)?.productProofPoints   ? "✅ presente" : "⚠️ não preenchido",
    uniqueValueProposition:(clientProfile as any)?.uniqueValueProposition ? "✅ " + String((clientProfile as any).uniqueValueProposition).slice(0, 60) : "❌ VAZIO",
    mainPain:              (clientProfile as any)?.mainPain             ? "✅ presente" : "❌ VAZIO",
    targetAudience:        (clientProfile as any)?.targetAudience       ? "✅ presente" : "❌ VAZIO",
    personas:              (clientProfile as any)?.personas             ? "✅ geradas" : "⚠️ não geradas",
    city:                  (clientProfile as any)?.city                 || "—",
  });
  log.info("ai", "📊 Módulo 2/3 — dados competitivos", {
    competitors:      competitors.length,
    marketAnalysis:   !!marketAnalysis,
    competitorNames:  competitors.map((c: any) => c.name).join(", ") || "nenhum",
  });
  const allAds: any[] = [];
  for (const comp of competitors) {
    const ads = await db.getScrapedAdsByCompetitor((comp as any).id);
    allAds.push(...ads.map((a: any) => ({ ...a, competitorName: (comp as any).name })));
  }

  // Piso real de viabilidade do Meta: ~R$5,11/dia por ad set.
  // Achado real (campanha 747): esta função SUBSTITUÍA silenciosamente o
  // orçamento pedido pelo cliente (R$180 para 30 dias = R$6/dia) por
  // R$675/mês sempre que ficava abaixo do piso — sem avisar o cliente e
  // assumindo 4 ad sets fixos quando a estrutura real gerada (ver
  // buildCampaignFromAds/funnelByObjective) usa 3 (ou 2 em "traffic"). Isso
  // também deixava o próprio prompt da IA com números contraditórios
  // ("R$180/mês (R$23/dia)"). Regra corrigida: o orçamento solicitado é
  // sempre o valor canônico salvo e usado no prompt/estratégia/criativos —
  // nunca ajustado aqui. A viabilidade real (baseada na contagem de ad sets
  // efetivamente gerada) vira só um dado informativo (budgetViability,
  // anexado ao aiResponse mais abaixo) e uma pendência de PUBLICAÇÃO em
  // shared/campaignQualityGate.ts, nunca uma reescrita automática do valor.
  // F6 (23/11): referencia COMERCIAL do MecProAI em reais, nao regra da Meta
  // (shared/metaBudgetRules.ts). O piso real vem da conta de anuncios.
  const META_MIN_DAILY_PER_ADSET = RECOMENDACAO_COMERCIAL_BRL_POR_CONJUNTO_DIA;
  const DEFAULT_ADSETS_FOR_VIABILITY = 3; // estrutura real (Frio/Morno/Remarketing)
  const campaignDurationDays = input.duration && input.duration > 0 ? input.duration : 30;
  const requestedBudget = input.budget;
  const budgetDaily = Math.round(requestedBudget / campaignDurationDays);
  // Achado real (Shadia 820-823, 24/11): R$ 70 em 7 dias = R$ 10/dia, e o gerador
  // criava 2 conjuntos escritos "R$ 35/dia". Quantos conjuntos cabem no diario
  // com o minimo interno por conjunto vai no prompt e e aplicado depois.
  const maxConjuntosNoOrcamento = Math.max(1, Math.floor(budgetDaily / PISO_DIARIO_POR_CONJUNTO));
  const recommendedMinimumMonthly = Math.ceil(META_MIN_DAILY_PER_ADSET * DEFAULT_ADSETS_FOR_VIABILITY * campaignDurationDays * 1.1);
  const recommendedMinimumDaily = Math.ceil(META_MIN_DAILY_PER_ADSET * DEFAULT_ADSETS_FOR_VIABILITY * 1.1);
  const meetsMetaBudgetMinimum = requestedBudget >= recommendedMinimumMonthly;
  if (!meetsMetaBudgetMinimum) {
    log.warn("ai", "Orçamento solicitado abaixo da recomendação comercial do MecProAI (não é exigência da Meta) — mantido como pedido, sinalizado para o cliente decidir", {
      solicitado: requestedBudget,
      recomendadoMinimo: recommendedMinimumMonthly,
      adSetsConsiderados: DEFAULT_ADSETS_FOR_VIABILITY,
    });
  }
  const budgetViability = {
    requestedBudget,
    requestedDailyBudget: budgetDaily,
    campaignDurationDays,
    adSetsConsidered: DEFAULT_ADSETS_FOR_VIABILITY,
    recommendedMinimumMonthly,
    recommendedMinimumDaily,
    meetsMetaBudgetMinimum,
    // Origem: referencia comercial em reais, nao minimo da API da Meta.
    origem: "recomendacao_comercial" as const,
  };

  // Helper: personas block para o prompt
  function buildPersonasBlock(personasJson: string | null | undefined): string {
    if (!personasJson) return "";
    try {
      const parsed = JSON.parse(personasJson);
      if (!Array.isArray(parsed) || parsed.length === 0) return "";
      const lines = parsed.map((p: any, i: number) =>
        "Persona " + (i+1) + ": " + p.name + ", " + p.age + ", " + p.occupation +
        ". Dor: " + p.pain + ". Desejo: " + p.desire +
        ". Objeção: " + p.objection + ". Gatilho: " + p.trigger + "."
      );
      return "\nPERSONAS DO PÚBLICO (use como base para copies):\n" + lines.join("\n");
    } catch { return ""; }
  }

  // Contexto temporal automático
  const now = new Date();
  const monthNames = ["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
  const weekdays = ["domingo","segunda-feira","terça-feira","quarta-feira","quinta-feira","sexta-feira","sábado"];
  const currentMonth = now.getMonth() + 1;
  const seasonBR = currentMonth >= 12 || currentMonth <= 2 ? "Verão (férias, praias, viagens)" :
                   currentMonth <= 5 ? "Outono (volta às aulas, rotina)" :
                   currentMonth <= 8 ? "Inverno (festas juninas, conforto)" : "Primavera (Dia das Crianças, festas)";
  const seasonalEvents: Record<number, string> = {
    1: "Pós-réveillon — público em modo resolução e planejamento",
    2: "Carnaval — foco em entretenimento; pós-carnaval = foco em produtividade",
    3: "Dia da Mulher (8/3) — presente, beleza, empoderamento",
    4: "Páscoa — alimentação, família, viagens curtas",
    5: "Dia das Mães (2º domingo) — maior data do varejo após Black Friday",
    6: "Dia dos Namorados (12/6) — presentes, experiências, restaurantes",
    7: "Férias escolares — turismo, cursos, entretenimento infantil",
    8: "Dia dos Pais (2º domingo) — eletrônicos, experiências, moda masculina",
    9: "Volta ao normal — foco em produtividade e planejamento Q4",
    10: "Dia das Crianças (12/10) — brinquedos, passeios; início Black Friday awareness",
    11: "Black Friday (última sexta) — maior volume de vendas do ano",
    12: "Natal e Ano Novo — presentes, viagens, retrospectiva e metas",
  };
  const temporalContext = `CONTEXTO TEMPORAL:
- Hoje: ${weekdays[now.getDay()]}, ${now.getDate()} de ${monthNames[now.getMonth()]} de ${now.getFullYear()}
- Estação no Brasil: ${seasonBR}
- Evento/momento próximo: ${seasonalEvents[currentMonth] || "Sem data especial — foco em demanda orgânica"}
INSTRUÇÃO: quando relevante para o nicho, adapte hooks e copies ao contexto temporal acima.`;
  const objectiveLabels: Record<string, string> = {
    leads: "captação de leads", sales: "vendas diretas", branding: "branding e alcance",
    traffic: "tráfego para site", engagement: "engajamento"
  };

  // ── Benchmarks: Meta Insights API (real) + fallback por nicho ──
  const niche      = (clientProfile as any)?.niche || "";
  // TikTok recebe benchmark proprio no prompt; as demais plataformas seguem a referencia do segmento.
  const benchmarks = benchmarkDaPlataforma(resolveNicheBenchmarks(niche), input.platform);

  // Busca integração Meta do usuário dono do projeto — multi-tenant
  const project        = await db.getProjectById(input.projectId);
  const userId         = (project as any)?.userId;
  const metaIntegration = userId ? await resolverIntegracaoMeta({ userId, projectId: input.projectId }) : null;
  const userMetaToken     = (metaIntegration as any)?.accessToken  || undefined;
  const userMetaAccountId = (metaIntegration as any)?.adAccountId  || undefined;

  // Cache de Meta Insights — válido por 4h (dados mudam pouco ao longo do dia)
  const metaInsightsCacheKey = `meta_insights_${userId || 'global'}_${userMetaAccountId || 'none'}`;
  let metaInsights = getCachedGemini(metaInsightsCacheKey);
  if (!metaInsights) {
    const freshInsights = await fetchMetaInsightsBenchmarks(userMetaToken, userMetaAccountId);
    if (freshInsights && Object.keys(freshInsights).length > 0) {
      setCachedGemini(metaInsightsCacheKey, JSON.stringify(freshInsights));
      (metaInsights as any) = freshInsights;
    } else {
      (metaInsights as any) = freshInsights;
    }
  } else {
    try { (metaInsights as any) = JSON.parse(metaInsights as string); } catch {}
    log.info("ai", "Meta Insights: usando cache (sem chamada API)", { userId });
  }
  // ── Consulta learning_base para enriquecer o prompt ────────────────────
  let mlLearning: any = null;
  try {
    const { getPool } = await import("./db");
    const pool = await getPool();
    if (pool) {
      const niche    = normalizeLearningNiche((clientProfile as any)?.niche || "geral");
      const platform = input.platform === "both" || input.platform === "all" ? "meta" : input.platform;
      const nicheKey = normalizeLearningNiche(niche);

      // Tenta match exato primeiro, depois match parcial
      let lbRows = await pool.query(
        `SELECT * FROM learning_base
         WHERE platform=$1 AND objective=$2 AND niche=$3
           AND NOT (avg_score >= 95 AND COALESCE(avg_ctr,0) <= 0 AND COALESCE(avg_roas,0) <= 0)
           AND NOT (sample_count > 5 AND COALESCE(avg_ctr,0) <= 0 AND COALESCE(avg_roas,0) <= 0 AND COALESCE(avg_cpc,0) <= 0)
         LIMIT 1`,
        [platform, input.objective, nicheKey]
      );
      if (!lbRows.rows[0]) {
        // Fallback: match parcial com ILIKE
        lbRows = await pool.query(
          `SELECT * FROM learning_base WHERE platform=$1 AND objective=$2
           AND (niche ILIKE $3 OR $3 ILIKE '%' || niche || '%')
           AND NOT (avg_score >= 95 AND COALESCE(avg_ctr,0) <= 0 AND COALESCE(avg_roas,0) <= 0)
           AND NOT (sample_count > 5 AND COALESCE(avg_ctr,0) <= 0 AND COALESCE(avg_roas,0) <= 0 AND COALESCE(avg_cpc,0) <= 0)
           LIMIT 1`,
          [platform, input.objective, `%${nicheKey.split(" ")[0]}%`]
        );
      }
      const rows = lbRows;

      if (hasUsefulLearningMetrics(rows.rows[0])) {
        mlLearning = rows.rows[0];
        const hasRealMLMetrics = Number(mlLearning.avg_ctr || 0) > 0;
        log.info("ai", "ML learning_base enriquecendo prompt", {
          niche: nicheKey, platform, objective: input.objective,
          samples: mlLearning.sample_count, avgScore: mlLearning.avg_score,
          scoreType: hasRealMLMetrics ? "performance" : "copy_quality",
        });
        if (Number(mlLearning.avg_score || 0) >= 95 && !hasRealMLMetrics) {
          log.warn("ai", "ML avgScore=100 sem CTR real — score reflete qualidade de copy gerada, não performance de campanha", {
            note: "Execute syncMetaCampaignMetrics para atualizar com dados reais",
          });
        }
      }
    }
  } catch { /* falha silenciosa — prompt continua sem ML */ }

  const activeAds      = allAds.filter((a: any) => a.isActive);
  const longRunningAds = allAds.filter((a: any) => {
    if (!a.startDate) return false;
    const days = (Date.now() - new Date(a.startDate).getTime()) / (1000 * 60 * 60 * 24);
    return days >= 30;
  });
  const ctaFreq = allAds.reduce((acc: any, a: any) => {
    if (a.cta) acc[a.cta] = (acc[a.cta] || 0) + 1;
    return acc;
  }, {});
  const topCtas = Object.entries(ctaFreq).sort((a: any, b: any) => b[1] - a[1]).slice(0, 3).map(([cta]) => cta);
  const fmtFreq = allAds.reduce((acc: any, a: any) => {
    if (a.adType) acc[a.adType] = (acc[a.adType] || 0) + 1;
    return acc;
  }, {});
  const dominantFormat = Object.entries(fmtFreq).sort((a: any, b: any) => (b[1] as number) - (a[1] as number))[0]?.[0] || "image";
  const monthlyBudget  = (clientProfile as any)?.monthlyBudget || input.budget;
  const campaignObjective = (clientProfile as any)?.campaignObjective || input.objective;
  const targetingConfig = {
    ageMin: input.ageMin ?? 18,
    ageMax: input.ageMax ?? 65,
    locationMode: input.locationMode || (input.countries?.length ? "paises" : input.geoCity ? "raio" : "brasil"),
    regions: Array.isArray(input.regions) ? input.regions : [],
    countries: Array.isArray(input.countries) ? input.countries : [],
    geoCity: input.geoCity?.trim() || "",
    geoRadius: input.geoRadius ?? 15,
  };
  const normalizedLeadFormDraft = input.leadForm
    ? {
        name: String(input.leadForm?.name || `Leads - ${input.name}`).trim(),
        fields: Array.isArray(input.leadForm?.fields) && input.leadForm.fields.length > 0
          ? input.leadForm.fields
          : ["FULL_NAME", "EMAIL", "PHONE"],
        customQuestion: typeof input.leadForm?.customQuestion === "string" ? input.leadForm.customQuestion.trim() : "",
        thankYouMessage: typeof input.leadForm?.thankYouMessage === "string" ? input.leadForm.thankYouMessage.trim() : "",
        privacyUrl: typeof input.leadForm?.privacyUrl === "string" ? input.leadForm.privacyUrl.trim() : "",
      }
    : null;
  const publishPreferences = {
    destination: input.objective === "leads" || !!normalizedLeadFormDraft ? "lead_form" : "website",
    mediaFormat: input.mediaFormat || null,
    audienceProfile: input.audienceProfile || null,
  };

  // ── Módulo 4b — inferOfferType + SUBSEGMENTS ────────────────────────────
  // Antes: as duas funções existiam prontas e testadas (12/12 e 15/15 nos
  // casos de teste documentados), mas nunca eram chamadas em nenhum fluxo
  // real — learning_base só gravava niche="geral" por causa disso.
  //
  // Mesma resolução de segmento que getSegmentInstruction já faz por dentro
  // (input.segment se for uma chave válida de SEGMENT_COPY_RULES, senão
  // detecta a partir do nicho) — não duplica lógica nova, só expõe o mesmo
  // resultado pra alimentar a inferência de subsegmento.
  // Perfil do cliente primeiro: ver resolveInitialCampaignSegment.
  const initialSegment = resolveInitialCampaignSegment(
    input.segment,
    clientProfile as any,
    input.extraContext,
    input.name,
  );

  const campaignFacts = buildCampaignFacts({
    input,
    clientProfile: clientProfile as any,
    campaignName: input.name,
    segment: initialSegment,
  });
  // Achado real (Gra Kau Delícias, campanha #754): ver resolveIsRealEstate
  // em server/campaignFactGuard.ts pra causa raiz e correção completas.
  const isRealEstate = resolveIsRealEstate(initialSegment, campaignFacts);
  const resolvedSegment = isRealEstate && ["locacao", "temporada"].includes(campaignFacts.realEstate.purpose || "")
    ? "imoveis_locacao"
    : isRealEstate && campaignFacts.realEstate.purpose === "venda" ? "imoveis_venda" : initialSegment;
  const ctaRule = getSegmentInstruction(
    resolvedSegment,
    [(clientProfile as any)?.niche, (clientProfile as any)?.productService, input.extraContext, input.name].filter(Boolean).join(" "),
    input.objective,
    { confirmedClaimsRaw: campaignFacts.confirmedClaimsRaw, price: campaignFacts.realEstate.price || campaignFacts.genericProductPrice },
  );
  campaignFacts.intent = { segment: resolvedSegment, objective: input.objective === "branding" ? "awareness" : input.objective };
  const isGenericCommercialRoom =
    campaignFacts.realEstate.propertyType === "sala comercial"
    && !/\b(consult[oó]rio|cl[ií]nica|escrit[oó]rio|sal[aã]o|studio|est[uú]dio)\b/i.test([
      (clientProfile as any)?.productService,
      (clientProfile as any)?.productDifferentials,
      (clientProfile as any)?.uniqueValueProposition,
      input.extraContext,
    ].filter(Boolean).join(" "));
  const commercialRoomGenericUsageRule = isGenericCommercialRoom
    ? "\nREGRA PARA SALA COMERCIAL AMPLA: o briefing nao confirmou consultorio, clinica, escritorio, salao, studio ou outra operacao especifica. Use somente termos amplos como atividade profissional, negocio, operacao, atendimento profissional, rotina profissional ou espaco comercial. Nao cite exemplos de segmentos como se fossem o uso do imovel."
    : "";
  const campaignFactsPrompt = formatCampaignFactsForPrompt(campaignFacts);
  const operationalLessonsPrompt = await buildOperationalLessonsContext({
    modules: ["campaigns", "creative", "media", "mcp", "meta", "quality"],
    scopes: ["generation", "media", "publish", "quality"],
    segment: resolvedSegment,
    objective: input.objective,
    limit: 6,
  });

  // ── Módulo 4b (PR1+PR2): resolveCampaignProfile + deriveNicheFromProfile ──
  // PR1: detecção centralizada de segmento + offerType + subsegmento em
  //      server/campaignProfile.ts. Substitui a lógica inline que existia
  //      aqui (12/12 e 15/15 testes documentados antes do refator).
  // PR2: derivação do nicho estruturado para learning_base gravar chave
  //      real em vez de 'geral' puro.
  const campaignProfile = resolveCampaignProfile({
    segment:                 input.segment,
    extraContext:            input.extraContext,
    name:                    input.name,
    clientNiche:             (clientProfile as any)?.niche ?? null,
    clientProductService:    (clientProfile as any)?.productService ?? null,
    clientProductName:       (clientProfile as any)?.productName ?? null,
    clientMainPain:          (clientProfile as any)?.mainPain ?? null,
    clientUVP:               (clientProfile as any)?.uniqueValueProposition ?? null,
    clientDifferentials:     (clientProfile as any)?.productDifferentials ?? null,
    preResolvedSegment:      resolvedSegment,
    preResolvedFacts:        campaignFacts,
  });
  const subsegmentInstruction = campaignProfile.subsegmentInstruction;
  const derivedNiche           = deriveNicheFromProfile(campaignProfile);
  const nicheLabel             = nicheToHumanLabel(derivedNiche);
  if (derivedNiche !== "geral") {
    log.info("ai", "nicho estruturado derivado (PR2)", {
      resolvedSegment:       campaignProfile.resolvedSegment,
      derivedNiche,
      nicheLabel,
      offerType:             campaignProfile.offerType,
      subsegmentKey:         campaignProfile.subsegmentKey,
      subsegmentConfidence:  campaignProfile.subsegmentConfidence,
    });
  }

  // ── Quantidade de criativos: dinâmica, não mais fixa em 4 ────────────────
  // ANTES: o prompt sempre pedia "EXATAMENTE 4 criativos", hardcoded, não
  // importava quantas fotos reais o cliente enviasse. Resultado: com "modo
  // fotos reais" (realImages), fotos além da 4ª nunca eram referenciadas em
  // nenhum criativo, e um carrossel publicado nunca passava de 4 copies
  // distintas (cards extras repetiam texto de um dos 4 criativos, só com uma
  // variação de ângulo colada — ver getCardCopy em router.ts).
  // AGORA: se numCreatives vier explícito, usa (clamped 2-10). Senão, se
  // houver fotos reais do cliente, usa 1 criativo por foto (clamped 2-10) —
  // assim toda foto ganha copy própria e nenhuma sobra sem uso. Sem nenhum
  // dos dois, mantém o padrão histórico de 4 (retrocompatível).
  const MIN_CREATIVES = 2;
  const MAX_CREATIVES = 10; // teto do carrossel usado hoje no publish_campaign (coleta até 10 cardAssetIds)
  const requestedCreatives = input.numCreatives ?? input.realImages?.length ?? 4;
  const effectiveNumCreatives = Math.min(Math.max(Math.round(requestedCreatives), MIN_CREATIVES), MAX_CREATIVES);
  if (effectiveNumCreatives !== requestedCreatives) {
    log.info("ai", "numCreatives ajustado pro intervalo permitido", {
      solicitado: requestedCreatives, ajustado: effectiveNumCreatives, min: MIN_CREATIVES, max: MAX_CREATIVES,
    });
  }

  // ── Carrossel só entra na pool quando faz sentido pro negócio ────────────
  // ANTES: "Carrossel" ocupava os slots 3 e 7 da pool por posição fixa,
  // sem checar se o cliente TEM conteúdo pra sustentar múltiplos cards
  // distintos. Resultado visto na prática (Shadia Hasan, 1 produto único,
  // sem depoimento real): o card de carrossel "inventou" 2 depoimentos
  // fictícios pra preencher os slides — risco de compliance e copy fraca.
  // AGORA: carrossel só é oferecido quando há sinal real de conteúdo
  // múltiplo — senão o slot vira imagem/vídeo (formato que sustenta 1 oferta).
  // Achado real (28/09): "academia" e "automotivo" NAO existem em
  // shared/segmentConfig.ts. Os segmentos reais sao 16 e nenhum tem esses
  // dois nomes — o de veiculos chama "veiculos". Ou seja, uma concessionaria,
  // que e o caso mais natural de carrossel que existe, nunca batia nesta
  // lista e nunca ganhava carrossel. As duas entradas mortas ficam por
  // compatibilidade caso algum dado antigo ainda as use; as corretas foram
  // acrescentadas ao lado.
  const MULTI_ITEM_SEGMENTS = [
    "imoveis_venda", "imoveis_locacao", "ecommerce", "moda_varejo",
    "academia", "alimentacao", "automotivo",
    "veiculos", "pet", "turismo",
  ];
  const diffsRaw = String((clientProfile as any)?.productDifferentials || "");
  const diffCount = (diffsRaw.match(/\n|;|·|^\d+[.)]/gm) || []).length + (diffsRaw.trim() ? 1 : 0);
  const hasMultipleRealPhotos = (input.realImages?.length ?? 0) >= 3;
  const hasMultiItemSegment = MULTI_ITEM_SEGMENTS.includes(resolvedSegment);
  const hasEnoughDifferentials = diffCount >= 3 && !isAbsenceAnswer(diffsRaw);
  const carouselMakesSense = hasMultipleRealPhotos || hasMultiItemSegment || hasEnoughDifferentials;
  if (!carouselMakesSense) {
    log.info("ai", "Carrossel desabilitado nesta geração — sem sinal de conteúdo múltiplo", {
      resolvedSegment, diffCount, realPhotos: input.realImages?.length ?? 0,
    });
  }

  // Pool de combinações formato+funil pra distribuir entre os N criativos
  // sem repetir a mesma combinação (regra que o prompt já cobrava: "NUNCA
  // repita o mesmo format+funnelStage"). Só cresce em variedade — os 4
  // primeiros itens são EXATAMENTE os 4 originais, pra não mudar o
  // comportamento de quem não usa mais de 4 criativos.
  const CREATIVE_SLOT_POOL_BASE: Array<{ format: string; funnel: string }> = [
    { format: "Imagem Feed (4:5)",              funnel: "TOF (público frio)" },
    { format: "Vídeo 15s Reels/Stories (9:16)", funnel: "TOF ou MOF" },
    { format: "Carrossel",                      funnel: "MOF (consideração)" },
    { format: "Imagem ou Vídeo",                funnel: "BOF (conversão/fundo de funil)" },
    { format: "Vídeo 30s",                      funnel: "MOF (consideração)" },
    { format: "Stories 9:16",                   funnel: "TOF (público frio)" },
    { format: "Carrossel",                      funnel: "BOF (conversão/fundo de funil)" },
    { format: "Imagem Feed (4:5)",              funnel: "MOF (consideração)" },
    { format: "Vídeo 15s",                      funnel: "BOF (conversão/fundo de funil)" },
    { format: "Imagem Square (1:1)",            funnel: "TOF (público frio)" },
  ];
  const CREATIVE_SLOT_POOL: Array<{ format: string; funnel: string }> = carouselMakesSense
    ? CREATIVE_SLOT_POOL_BASE
    : CREATIVE_SLOT_POOL_BASE.map(slot =>
        slot.format === "Carrossel" ? { format: "Imagem Feed (4:5)", funnel: slot.funnel } : slot
      );
  const creativeSlotInstructions = Array.from({ length: effectiveNumCreatives }, (_, i) => {
    const slot = CREATIVE_SLOT_POOL[i % CREATIVE_SLOT_POOL.length];
    return `    criativo ${i + 1}: ${slot.format} — ${slot.funnel}`;
  }).join("\n");
  const photoInsightLines = input.photoInsights?.length
    ? input.photoInsights.slice(0, MAX_CREATIVES).map((photo, idx) => {
        const visual = [
          ...(photo.labels || []).slice(0, 4),
          ...(photo.objects || []).slice(0, 3),
        ].filter(Boolean).join(", ") || "sem labels confiaveis";
        const textFound = photo.hasText && photo.textFound ? ` texto detectado: ${String(photo.textFound).replace(/\s+/g, " ").slice(0, 80)}.` : "";
        return `- Card ${idx + 1}: foto original ${photo.originalIndex + 1}${photo.isFeatured ? " (DESTAQUE/CAPA)" : ""}; papel=${photo.role}; angulo de copy=${photo.copyAngle}; sinais visuais=${visual}.${textFound}`;
      }).join("\n")
    : "";
  const segmentCarouselCopyGuidance = (() => {
    const segmentText = [
      resolvedSegment,
      (clientProfile as any)?.niche,
      (clientProfile as any)?.productName,
      (clientProfile as any)?.productService,
      input.extraContext,
    ].filter(Boolean).join(" ").toLowerCase();

    if (/im[oó]v|imobili|apartamento|cobertura|loca[cç][aã]o|aluguel|condom/i.test(segmentText)) {
      if (isGenericCommercialRoom) {
        return `Para sala comercial ampla, transforme os dados confirmados em argumentos comerciais sem especializar o uso: fale em espaco comercial, atividade profissional, rotina do negocio, atendimento profissional, localizacao, metragem, valor e diferenciais reais. Nao use consultorio, clinica, escritorio, salao, studio ou outra operacao especifica sem confirmacao literal no briefing.`;
      }
      return `Para imóveis, transforme ambientes em argumentos comerciais: destaque localização, metragem, suítes, mobília, lazer, vista, valor, disponibilidade e CTA de visita apenas quando esses dados estiverem confirmados no briefing. Se a foto mostrar piscina, cozinha, sala, suíte, closet, fachada ou vista, conecte o ambiente a uma razão concreta para o lead chamar no WhatsApp ou preencher formulário.`;
    }
    if (/aliment|food|delivery|restaurante|doce|bolo|brigadeiro|confeito|doceria|sobremesa/i.test(segmentText)) {
      return `Para alimentação/doces, cada card deve vender uma sensação e uma ocasião: sabor, variedade, capricho, embalagem, encomenda, presente, evento, pronta-entrega ou pedido pelo WhatsApp. Não use dados de imóvel. Se houver foto com cardápio, telefone ou marca, use como prova e chamada para pedido.`;
    }
    if (/moda|fashion|roupa|look|vestido|cal[cç]ado|bolsa|acess[oó]rio/i.test(segmentText)) {
      return `Para moda, organize os cards por desejo de uso: look principal, variações, detalhe de material/acabamento, combinações e CTA para consultar tamanho ou disponibilidade. Não invente preço, tecido ou estoque sem briefing.`;
    }
    if (/sa[uú]de|clin|dent|est[eé]tica|procedimento|tratamento|beauty/i.test(segmentText)) {
      return `Para saúde/estética, priorize confiança: benefício, segurança, autoridade, acolhimento, tecnologia e consulta. Evite promessas absolutas de resultado e não use antes/depois sem confirmação explícita.`;
    }
    if (/auto|carro|ve[ií]culo|moto|oficina|automot/i.test(segmentText)) {
      return `Para automotivo, ordene por impacto do veículo/serviço, estado de conservação, detalhes relevantes, confiança e CTA para cotação ou visita. Não invente ano, quilometragem ou garantia sem briefing.`;
    }
    if (/fitness|academia|treino|personal|muscula/i.test(segmentText)) {
      return `Para fitness, crie narrativa de transformação: ambiente, estrutura, acompanhamento, modalidade, rotina e CTA para aula experimental ou conversa. Não prometa resultado garantido.`;
    }
    return `Use o papel visual de cada foto para montar uma narrativa comercial própria do segmento do cliente. Card 1 vende o principal motivo de atenção; cards intermediários sustentam desejo, prova e diferenciais; último card fecha com CTA claro.`;
  })();
  const segmentPrimaryCta = SEGMENT_ALIGNMENT_RULES[resolvedSegment]?.fallbackCta
    || (String(input.objective || "").toLowerCase() === "leads" ? "Falar no WhatsApp" : "Ver detalhes");
  const carouselPhotoBrief = input.realImages?.length
    ? `\n========================
MOTOR DE COPY ROBUSTA — META ADS / CARROSSEL COM FOTOS REAIS
========================
Há ${input.realImages.length} foto(s) real(is) do cliente e elas serão usadas em ordem no carrossel. Trate cada criativo como o card correspondente à foto do mesmo índice.
${photoInsightLines ? `\nCLASSIFICACAO VISUAL E ORDEM NARRATIVA DAS FOTOS:\n${photoInsightLines}\n` : ""}

Antes de escrever cada criativo:
1. Use a classificacao visual de cada card como guia, mas só declare fatos confirmados no briefing.
2. Gere headline e description específicas para aquele card, nunca genéricas.
3. Crie uma sequência narrativa: card 1 destaque/impacto, cards intermediários desejo/prova/valor, último card conversão.
4. Não invente características não confirmadas. Use apenas dados do briefing/produto/campanha.
5. Se não souber interpretar a foto, use um diferencial confirmado compatível e marque needsReview=true.

GUIA DO SEGMENTO:
${segmentCarouselCopyGuidance}

Texto principal do anúncio: robusto, com gancho + diferencial + benefícios + informações objetivas + CTA. Não entregue texto principal curto.

Cada criativo DEVE incluir:
- headline: título do card, max 40 caracteres, específico para a foto/card.
- description ou shortDescription: complemento curto, max 30 caracteres, específico e diferente do headline.
- copy/bodyText: texto principal mais completo, 180-450 caracteres, aproveitando dados confirmados.
- hook: gancho específico, sem clichês.
- cta: use um CTA compatível com o segmento. CTA principal sugerido: "${segmentPrimaryCta}".

Checklist obrigatório antes de responder:
- Cada foto recebeu copy própria?
- Headlines repetidas foram reescritas?
- Descrições genéricas foram reescritas?
- Último card tem CTA claro?
- A narrativa do carrossel evolui de impacto para conversão?
`
    : "";

  const prompt = `
Você é um estrategista de marketing digital sênior especializado em performance.
Crie uma campanha completa e detalhada para o seguinte briefing:

⚡ INSTRUÇÃO CRÍTICA: Use os dados do PRODUTO abaixo como âncora de todas as copies.

PERFIL DO CLIENTE (ÂNCORA PRINCIPAL):
- Empresa: ${String((clientProfile as any)?.companyName || "—").slice(0, 60)}
${(clientProfile as any)?.productName ? `- PRODUTO: "${String((clientProfile as any).productName).slice(0, 80)}" ← USE ESTE NOME` : ""}
- Nicho: ${String((clientProfile as any)?.niche || "—").slice(0, 40)}
- Produto/Serviço: ${String((clientProfile as any)?.productService || "—").slice(0, 80)}
${(clientProfile as any)?.productPrice ? `- Preço: ${String((clientProfile as any).productPrice).slice(0, 40)}` : ""}
${(clientProfile as any)?.productDifferentials && !isAbsenceAnswer((clientProfile as any).productDifferentials) ? `- ⭐ DIFERENCIAIS: ${String((clientProfile as any).productDifferentials).slice(0, 200)}` : ""}
${(clientProfile as any)?.productProofPoints && !isAbsenceAnswer((clientProfile as any).productProofPoints) ? `- 🏆 PROVAS SOCIAIS: ${String((clientProfile as any).productProofPoints).slice(0, 150)}` : ""}
${(clientProfile as any)?.productCTA ? `- 🎯 CTA PREFERIDO: "${String((clientProfile as any).productCTA).slice(0, 50)}"` : ""}
- Público: ${String((clientProfile as any)?.targetAudience || "—").slice(0, 120)}
- Dor: ${String((clientProfile as any)?.mainPain || "—").slice(0, 120)}
- Proposta de valor: ${String((clientProfile as any)?.uniqueValueProposition || "—").slice(0, 150)}
- Objeções: ${String((clientProfile as any)?.mainObjections || "—").slice(0, 100)}
${(clientProfile as any)?.city ? `- Cidade: ${(clientProfile as any).city}` : ""}
${buildPersonasBlock((clientProfile as any)?.personas)}
${(clientProfile as any)?.averageTicket ? `- Ticket médio: R$ ${(clientProfile as any).averageTicket}` : ""}
${ctaRule}
${subsegmentInstruction}
${campaignFactsPrompt}
${commercialRoomGenericUsageRule}
${operationalLessonsPrompt}

CAMPANHA: ${input.name}
OBJETIVO: ${objectiveLabels[input.objective] || input.objective}
PLATAFORMA: ${
  input.platform === "both"   ? "Meta Ads + Google Ads" :
  input.platform === "meta"   ? "Meta Ads (Facebook + Instagram)" :
  input.platform === "tiktok" ? "TikTok Ads (vídeos curtos, In-Feed Ads, TopView)" :
  input.platform === "all"    ? "Meta Ads + Google Ads + TikTok Ads" :
  "Google Ads"
}${input.platform === "tiktok" || input.platform === "all" ? `
DIRETRIZES TIKTOK:
- Formato principal: vídeo vertical 9:16, 15-60 segundos
- Hook nos primeiros 3 segundos (essencial para retenção)
- Texto na tela + narração + música trending
- CTA claro e direto
- Tom: autêntico, dinâmico, menos "publicitário"
- Hashtags relevantes (#fyp + nicho)
- Considerar TikTok In-Feed Ads, TopView e Branded Hashtag Challenge` : ""}
ORÇAMENTO: R$ ${input.budget} no TOTAL do período de ${campaignDurationDays} dias = R$ ${budgetDaily}/dia (não é mensal). Crie no máximo ${maxConjuntosNoOrcamento} conjunto(s) de anúncios: cada um precisa de pelo menos R$ ${PISO_DIARIO_POR_CONJUNTO}/dia, e a soma dos conjuntos é R$ ${budgetDaily}/dia.
DURAÇÃO: ${input.duration} dias

- Budget mensal: R$ ${monthlyBudget}
- Objetivo principal: ${campaignObjective}

INTELIGÊNCIA COMPETITIVA (use para DIFERENCIAR, não para copiar):
⚠️ Os dados abaixo mostram o que os concorrentes fazem. Sua missão é criar
algo que se DESTAQUE deles, usando os diferenciais do cliente acima como vantagem.
- Concorrentes analisados: ${competitors.map((c: any) => c.name).join(", ") || "nenhum"}
- Total de anúncios coletados: ${allAds.length}
- Anúncios ativos agora: ${activeAds.length}
- Anúncios rodando há 30+ dias (validados): ${longRunningAds.length}
- CTAs mais usados pelos concorrentes: ${topCtas.join(", ") || "não disponível"}
- Formato dominante nos anúncios: ${dominantFormat}
- Taxa de sobrevivência (ativos/total): ${allAds.length > 0 ? Math.round((activeAds.length / allAds.length) * 100) : 0}%
${marketAnalysis ? `
- Posicionamento recomendado: ${(marketAnalysis as any).suggestedPositioning || "—"}
- Gaps competitivos: ${(marketAnalysis as any).competitiveGaps || "—"}
- Oportunidades: ${(marketAnalysis as any).unexploredOpportunities || "—"}
- Ameaças: ${(marketAnalysis as any).threats || "—"}
` : ""}
${input.extraContext ? `CONTEXTO ADICIONAL DO CLIENTE:
${input.extraContext}
` : ""}
${carouselPhotoBrief}
${temporalContext}

DADOS REAIS DE PERFORMANCE — META ADS INSIGHTS API (últimos 30 dias da conta):
${metaInsights! ? `
✅ Fonte: ${(metaInsights as any)?.source}
- Investimento real (30d): R$ ${(metaInsights as any)?.spend?.toFixed(2)}
- Impressões: ${(metaInsights as any)?.impressions?.toLocaleString("pt-BR")}
- Cliques: ${(metaInsights as any)?.clicks?.toLocaleString("pt-BR")}
- CPC real da conta: R$ ${(metaInsights as any)?.cpc?.toFixed(2)}
- CPM real da conta: R$ ${(metaInsights as any)?.cpm?.toFixed(2)}
- CTR real da conta: ${(metaInsights as any)?.ctr?.toFixed(2)}%
- CPL real da conta: ${((metaInsights as any)?.cpl ?? 0) > 0 ? "R$ " + ((metaInsights as any)?.cpl ?? 0).toFixed(2) : "sem dados de lead"}
- ROAS real da conta: ${(metaInsights as any)?.roas > 0 ? (metaInsights as any)?.roas?.toFixed(2) + "x" : "sem dados de compra"}
- Leads gerados (30d): ${(metaInsights as any)?.leads}
USE ESSES VALORES REAIS como base principal para as métricas estimadas da campanha.
` : `⚠️ Meta Insights indisponível — usando benchmarks do nicho como referência.`}

${mlLearning ? `
DADOS DE APRENDIZADO HISTÓRICO (ML interno — campanhas reais da plataforma):
⭐ Baseado em ${mlLearning.sample_count} campanhas reais para ${input.platform}/${input.objective}/${clientProfile?.niche || "geral"}
- CPC médio histórico: R$ ${Number(mlLearning.avg_cpc).toFixed(2)}
- CTR médio histórico: ${Number(mlLearning.avg_ctr).toFixed(2)}%
- CPM médio histórico: R$ ${Number(mlLearning.avg_cpm).toFixed(2)}
- Score médio das campanhas: ${Number(mlLearning.avg_score).toFixed(0)}/100
- Formato que mais converte: ${(() => { try { const t = JSON.parse(mlLearning.top_ad_formats || "{}"); return Object.entries(t).sort((a:any,b:any)=>b[1]-a[1])[0]?.[0]||"image"; } catch { return "image"; } })()}
- CTAs que mais performam: ${(() => { try { const t = JSON.parse(mlLearning.top_cta_types || "{}"); return Object.entries(t).sort((a:any,b:any)=>b[1]-a[1]).slice(0,3).map(([k])=>k).join(", "); } catch { return "—"; } })()}
- Gatilhos mais eficazes: ${(() => { try { const t = JSON.parse(mlLearning.top_triggers || "{}"); return Object.entries(t).sort((a:any,b:any)=>b[1]-a[1]).slice(0,3).map(([k])=>k).join(", "); } catch { return "—"; } })()}
${mlLearning.engine_data ? `
🔬 APRENDIZADO ESPECÍFICO DO ENGINE "${getCopyEngine().toUpperCase()}" neste nicho:
- Campanhas vencedoras com este engine: ${mlLearning.engine_data.samples}
- Score médio: ${Number(mlLearning.engine_data.avg_score).toFixed(0)}/100
- CTR médio: ${Number(mlLearning.engine_data.avg_ctr).toFixed(2)}%
- Estruturas de copy que mais venceram: ${mlLearning.engine_data.copy_types || "variadas"}
INSTRUÇÃO CRÍTICA: Este engine já gerou campanhas vencedoras aqui — REPLIQUE e SUPERE esses padrões.` : `
📊 Engine "${getCopyEngine().toUpperCase()}" ainda sem histórico neste nicho — gere com qualidade máxima para criar os primeiros padrões de referência.`}
INSTRUÇÃO: PRIORIZE esses dados históricos reais sobre os benchmarks gerais abaixo.
` : ""}
BENCHMARKS DO NICHO "${benchmarks.label}" (${benchmarks.origem === "tiktok" ? "referência TikTok Ads, premissa de mercado" : "referência secundária — WordStream BR 2025"}):
- CPC referência: ${fmtRange(benchmarks.cpc)}
- CPL referência: ${fmtRange(benchmarks.cpl)}
- CPA referência: ${fmtRange(benchmarks.cpa)}
- CPM referência: ${fmtRange(benchmarks.cpm)}
- CTR referência: ${fmtRange(benchmarks.ctr, "")}%
- ROAS referência: ${benchmarks.roas[0]}x — ${benchmarks.roas[1]}x

INSTRUÇÃO PARA MÉTRICAS:
- Priorize os dados reais da Meta Insights API se disponíveis
- Budget desta campanha: R$ ${input.budget} no total de ${campaignDurationDays} dias (R$ ${budgetDaily}/dia)
- ${longRunningAds.length} anúncios dos concorrentes rodando 30+ dias = mercado ativo
- Formato dominante dos concorrentes: "${dominantFormat}" → ajuste CPM (vídeo +20%, imagem = base)
- Leads estimados = R$ ${input.budget} ÷ CPL ${(((metaInsights as any)?.cpl ?? 0) > 0) ? "real R$ " + ((metaInsights as any)?.cpl ?? 0).toFixed(2) : "referência do nicho"}
- breakEvenROAS baseado no produto: "${(clientProfile as any)?.productService || "não informado"}"
- O insight deve mencionar se os dados são reais (Meta API) ou estimados (benchmark)

COMPLIANCE META ADS 2026 — APLIQUE OBRIGATORIAMENTE:
${META_POLICY_RULES_2026}

VALIDAÇÃO: Antes de gerar cada criativo, verifique conformidade com as regras acima.
Gere campo "complianceScore": "safe"|"warning"|"danger" e "complianceNotes" em cada criativo.
Se warning/danger, gere versão alternativa segura no campo "safeAlternative".


REGRAS DE COPY — PROIBIÇÕES ABSOLUTAS (obrigatoriamente aplicadas em TODOS os criativos):

1. NUNCA INVENTE PROMOÇÕES, DESCONTOS OU URGÊNCIA:
   - PROIBIDO: "só hoje", "condições especiais", "por tempo limitado", "últimas vagas", 
     "vagas limitadas", "unidades limitadas", "desconto de X%", "aproveite agora", 
     "não perca", "corre que acaba", "exclusivo", "exclusiva", "exclusivos", "exclusivas",
     "exclusividade", "sabores exclusivos", "acesso exclusivo"
   - SÓ USE termos de urgência OU exclusividade se o briefing EXPLICITAMENTE confirmar isso
     (ex.: o cliente disse que o produto é literalmente exclusivo/só ele vende). Sem essa
     confirmação clara, NÃO USE — mesmo que pareça só um elogio genérico, "exclusivo" é uma
     alegação de escassez que precisa de prova, exatamente como preço ou prazo.
   - Se o cliente não informou preço promocional, NÃO INVENTE um.

2. NUNCA USE FRASES GENÉRICAS DE AUTOAJUDA OU TRANSFORMAÇÃO DE VIDA:
   - PROIBIDO: "transforme sua vida", "mude sua realidade", "próximo passo da sua mudança",
     "realize seus sonhos", "a melhor versão de você", "sua vida nunca mais será a mesma",
     "descubra o segredo", "o segredo para", "a chave do sucesso"
   - Essas frases são clichês de nicho fitness/coaching e NÃO se aplicam a docinhos, 
     confeitaria, alimentação, imóveis ou serviços locais. São consideradas genéricas 
     e reduzem o score de qualidade.
   - Foque no PRODUTO/SERVIÇO concreto: o que ele é, o que entrega, para quem serve.

3. NUNCA INVENTE DADOS NÃO CONFIRMADOS NO BRIEFING:
   - PROIBIDO inventar: preços, prazos de entrega, garantias, certificações, 
     número de clientes, anos de mercado, premiações, parcerias, ingredientes 
     específicos, procedimentos técnicos.
   - Se o briefing não mencionou "ingredientes orgânicos", NÃO diga "feito com 
     ingredientes orgânicos".
   - Se o briefing não mencionou "entrega em 24h", NÃO diga "entrega em 24h".
   - Se não há provas sociais no briefing, NÃO INVENTE depoimentos ou números.

4. NUNCA USE LINGUAGEM DE NICHO ERRADO:
   - Se o segmento é alimentação/confeitaria, NÃO use tom de coaching/empreendedorismo.
   - Se o segmento é imóveis, NÃO use tom de produto de consumo massivo.
   - Ajuste o tom ao nicho real do cliente, não a um template genérico de "transformação".

5. NUNCA TROQUE O TIPO DE IMÓVEL/PRODUTO CONFIRMADO POR UM SINÔNIMO PRÓXIMO:
   - Use EXATAMENTE o termo que o briefing confirmou (ex.: "sala comercial"), nunca
     um sinônimo aparentemente equivalente como "escritório", "consultório", "loja"
     ou "ponto comercial" — mesmo que pareçam a mesma coisa, o cliente pode ter um
     motivo pra ter escolhido aquele termo específico, e um termo errado pode
     descrever mal o imóvel/produto real.
   - Isso vale pra qualquer fato confirmado no briefing, não só tipo de imóvel:
     preço, área, endereço — use o valor exato informado, nunca uma aproximação
     ou um sinônimo.

VALIDAÇÃO FINAL: Antes de retornar cada criativo, verifique:
- Alguma palavra da lista PROIBIDA aparece? → Substitua por fato concreto do briefing.
- Algum dado numérico ou claim não veio do briefing? → Remova.
- A frase poderia ser usada em QUALQUER outro produto? → Reescreva com especificidade 
  do produto/serviço real do cliente.


========================
🧠 INTELIGÊNCIA DE MERCADO (execute ANTES de gerar)
========================
1. NÍVEL DE CONSCIÊNCIA DO PÚBLICO:
   - Avalie: inconsciente | problema consciente | solução consciente | produto consciente
   - Adapte hooks e copies para o nível identificado

2. DESEJO EMOCIONAL PRINCIPAL:
   - Identifique o desejo oculto por trás da compra (status, segurança, pertencimento, prazer, alívio)
   - Use-o como motor emocional de TODAS as copies

3. MAIOR OBJEÇÃO À CONVERSÃO:
   - Identifique e quebre a objeção principal dentro da copy

4. MECANISMO ÚNICO:
   - Defina por que ESTE produto é diferente — torne-o o herói da campanha

========================
🔥 REGRAS CRÍTICAS DE COPY
========================
PROIBIDO:
- "melhor da região", "qualidade garantida", "não perca", "oportunidade única"
- Copy vaga ou institucional
- Ignorar contexto local (cidade, perfil do público)

OBRIGATÓRIO em cada copy:
✔ Especificidade: dados reais, números, localização
✔ Estrutura: dor + desejo + ação
✔ Linguagem: parecer um anúncio real que rodaria hoje
✔ Tom: baseado no perfil do público identificado acima

========================
🚀 OUTPUT OBRIGATÓRIO — ESTRUTURA EXPANDIDA
========================
Além dos criativos, gere obrigatoriamente:
- 3 ângulos de campanha (urgência | prova social | oportunidade | dor oculta)
- 5 hooks otimizados (primeira frase que para o scroll — máx 12 palavras)
  Tipos obrigatórios: curiosidade | dor real | contra-intuitivo | prova social | oportunidade
- 2 copies completas estruturadas:
  Hook → Desenvolvimento emocional → Prova/lógica → CTA direto
- 2 headlines agressivas (máx 40 chars)
- Ideia de criativo: cena inicial obrigatória nos primeiros 3 segundos
- Métricas estimadas baseadas nos dados reais da conta (CTR, CPC, conversão)

Crie uma campanha COMPLETA como Campaign Intelligence System. Responda APENAS em JSON válido:
{
  "strategy": "estratégia geral da campanha em 3-4 parágrafos baseada nos dados dos concorrentes",
  "campaignName": "nomenclatura padrão: Campanha_[Nicho]_[Objetivo]_[CTA]_[Plataforma]",
  "audienceConsciousness": "inconsciente|problema_consciente|solucao_consciente|produto_consciente",
  "emotionalDesire": "desejo emocional principal identificado (ex: status, segurança, alívio, pertencimento)",
  "mainObjection": "maior objeção à conversão e como a campanha a quebra",
  "uniqueMechanism": "o mecanismo único — por que este produto é diferente",
  "angles": [
    {"type": "urgencia|prova_social|oportunidade|dor_oculta|contra_intuitivo", "title": "nome do ângulo", "description": "como usar este ângulo nesta campanha específica"}
  ],
  "headlines": [
    {"text": "headline curta e agressiva (máx 40 chars)", "angle": "tipo de ângulo usado"}
  ],
  "adSets": [
    {"name": "...", "audience": "descrição detalhada do público", "budget": "R$ X/dia (Y% do total)", "objective": "...", "funnelStage": "TOF|MOF|BOF|SCALE"}
  ],
  "creatives": [
    {
      "type": "testimonial|storytelling|authority|lead_magnet|social_proof|direct_offer",
      "format": "Vídeo 15s|Vídeo 30s|Carrossel|Imagem estática|Stories 9:16|Reels 9:16",
      "orientation": "vertical_9_16|quadrado_1_1|feed_4_5|horizontal_16_9",
      "headline": "headline REAL max 40 chars — específica para o nicho, NUNCA use [placeholder]",
      "description": "descrição curta do card, max 30 chars, específica da imagem e diferente da headline",
      "shortDescription": "mesmo valor de description — campo opcional de compatibilidade",
      "copy": "copy REAL 150-400 chars — texto persuasivo com QUEBRA DE LINHA entre parágrafos. ESTRUTURA: (1) Hook/dor do cliente. (2) Solução/diferencial. (3) Prova social ou especificidade. (4) CTA urgente. EXEMPLO BONS: Você passa horas criando anúncios que não convertem?\\n\\nO MecProAI usa IA para criar e publicar campanhas em minutos — com copies testadas, imagens geradas e publicação direta no Meta e Google.\\n\\nMais de 500 campanhas publicadas. Assine agora e receba 60% em créditos. | Cansado de pagar agência e não ver resultado?\\n\\nCrie campanhas profissionais sozinho com IA. Anúncios, copies e imagens em minutos.\\n\\nPrimeiro mês com 60% de cashback em créditos. Garanta agora.",
      "bodyText": "MESMO valor de copy — campo obrigatório para compatibilidade",
      "cta": "para LEADS: Quero meu guia grátis|Cadastrar grátis. Para SALES: Comprar agora|Garantir desconto. NUNCA apenas Saiba mais",
      "hook": "gancho real dos primeiros 3 segundos que para o scroll",
      "pain": "dor específica do público deste nicho",
      "solution": "solução que o produto oferece",
      "script": "roteiro de 30s para vídeo (se format for vídeo) — cenas, narração e CTA",
      "funnelStage": "TOF|MOF|BOF",
      "complianceScore": "safe|warning|danger",
      "complianceNotes": "notas de conformidade Meta",
      "safeAlternative": "versão alternativa segura se warning ou danger"
    }
  ],
  INSTRUÇÃO CRÍTICA: Gere EXATAMENTE ${effectiveNumCreatives} criativos com formatos DIFERENTES entre si:
${creativeSlotInstructions}
  ${input.realImages?.length ? `Este número de criativos foi calculado a partir das ${input.realImages.length} foto(s) real(is) enviada(s) pelo cliente — CADA criativo corresponde a UMA foto, então cada um precisa de headline/copy/hook PRÓPRIOS e distintos entre si (nunca repita texto entre criativos, mesmo que o produto seja o mesmo).` : ""}
  NUNCA repita o mesmo format+funnelStage. NUNCA use [placeholder] em nenhum campo.
  TODOS os campos são obrigatórios — especialmente headline, copy, bodyText, hook, pain, solution, cta.
  "hooks": [
    {"type": "curiosidade", "text": "..."},
    {"type": "dor", "text": "..."},
    {"type": "choque", "text": "..."},
    {"type": "identificação", "text": "..."},
    {"type": "promessa", "text": "..."}
  ],
  "abTests": [
    {"test": "hook", "variationA": "...", "variationB": "...", "metric": "CTR"},
    {"test": "criativo", "variationA": "...", "variationB": "...", "metric": "CPL"},
    {"test": "público", "variationA": "...", "variationB": "...", "metric": "CPA"},
    {"test": "copy", "variationA": "...", "variationB": "...", "metric": "CTR"},
    {"test": "landing_page", "variationA": "...", "variationB": "...", "metric": "conversão"}
  ],
  "tracking": {
    "pixel": {"events": ["ViewContent", "Lead", "InitiateCheckout", "Purchase"], "priority": "instalar pixel antes de ativar campanha"},
    "ga4": "configurar evento de conversão principal",
    "recommendation": "..."
  },
  "optimization": [
    {"condition": "CTR < 1.5%", "action": "trocar criativo", "priority": "alta"},
    {"condition": "CPC > referência do nicho", "action": "revisar segmentação de público", "priority": "média"},
    {"condition": "CPL alto", "action": "otimizar landing page com CRO", "priority": "alta"}
  ],
  "scaling": {
    "lookalike": [
      {"audience": "1% leads", "budget": "+20%"},
      {"audience": "3% visitantes", "budget": "+30%"},
      {"audience": "5% compradores", "budget": "+50%"}
    ],
    "strategy": "aumentar budget 20% a cada 3 dias nos conjuntos vencedores"
  },
  "conversionFunnel": [
    {"stage": "TOF | MOF | BOF | RETENÇÃO", "action": "...", "format": "..."}
  ],
  "executionPlan": [
    {"week": "...", "title": "...", "description": "..."}
  ],
  "metrics": {
    "estimatedCPC": "R$ X,XX — baseado no nicho ${(clientProfile as any)?.niche || ''} e formato ${dominantFormat}",
    "estimatedCPL": "R$ X,XX — baseado no budget R$ ${input.budget} e objetivo ${input.objective}",
    "estimatedCPA": "R$ X,XX — estimativa para conversão no nicho",
    "estimatedCTR": "X,X% — referência: ${longRunningAds.length} anúncios validados (30+ dias) dos concorrentes",
    "estimatedCPM": "R$ X,XX — baseado no formato ${dominantFormat} no mercado brasileiro",
    "expectedROAS": "X,X — calculado para objetivo ${input.objective} com budget R$ ${input.budget}",
    "breakEvenROAS": "X,X — mínimo para cobrir investimento de R$ ${input.budget}",
    "leadsPerMonth": "XX leads estimados com R$ ${input.budget} no período de ${campaignDurationDays} dias",
    "insight": "recomendação prática baseada nos ${allAds.length} anúncios coletados e budget de R$ ${input.budget}"
  },
  "negativeKeywords": [
    "palavra ou frase que traz tráfego irrelevante para este nicho/objetivo",
    "exemplo: 'grátis' para campanha de vendas pagas",
    "exemplo: 'emprego' para loja de produtos",
    "exemplo: 'tutorial' para campanha de conversão imobiliária",
    "5 a 10 keywords negativas específicas para ${niche} + objetivo ${input.objective}"
  ],
  "glossary": [
    {"term": "CTA", "meaning": "Call To Action — chamada para ação", "example": "${topCtas[0] || 'Falar no WhatsApp'}"},
    {"term": "CPC", "meaning": "Custo por Clique", "example": "valor calculado acima para este nicho"},
    {"term": "CPL", "meaning": "Custo por Lead", "example": "valor calculado acima para este objetivo"},
    {"term": "CPA", "meaning": "Custo por Aquisição", "example": "valor calculado acima"},
    {"term": "ROAS", "meaning": "Retorno sobre investimento em anúncios", "example": "ROAS ${Math.round(input.budget > 0 ? 3 : 5)} = meta mínima para este budget"},
    {"term": "CTR", "meaning": "Taxa de cliques", "example": "referência dos ${longRunningAds.length} anúncios validados dos concorrentes"},
    {"term": "CPM", "meaning": "Custo por mil impressões", "example": "varia por formato: vídeo > imagem > carrossel"},
    {"term": "TOF", "meaning": "Top of Funnel — topo do funil", "example": "atração de público frio — R$ ${Math.round(budgetDaily * 0.4)}/dia (40%)"},
    {"term": "MOF", "meaning": "Middle of Funnel — meio do funil", "example": "consideração — R$ ${Math.round(budgetDaily * 0.35)}/dia (35%)"},
    {"term": "BOF", "meaning": "Bottom of Funnel — fundo do funil", "example": "conversão — R$ ${Math.round(budgetDaily * 0.25)}/dia (25%)"},
    {"term": "CRO", "meaning": "Conversion Rate Optimization", "example": "melhorar página de vendas para aumentar % de conversão"}
  ]
}
`;

  let adSets, creatives, conversionFunnel, executionPlan, strategy = "";
  let aiResponse: string | null = null;
  let campaignName: string | null = null;

  // Usa o helper global para comprimir prompts grandes antes de enviar ao Groq
  const compressPromptForGroq = (p: string, maxChars: number) => _compressPromptLight(p, maxChars);


  // Tenta reparar JSON truncado fechando chaves/colchetes abertos e strings
  function repairJson(raw: string): string {
    let s = raw.replace(/```json|```/g, "").trim();

    // Remove trailing vírgulas antes de fechar colchete/chave
    s = s.replace(/,\s*([}\]])/g, "$1");

    // Padrão específico: "chave":] → "chave":[] (array vazio malformado)
    s = s.replace(/"([^"]+)":\s*\]/g, '"$1":[]');

    // Padrão: "chave": sem valor no final → remove
    s = s.replace(/,?\s*"[^"]*"\s*:\s*$/, "");
    s = s.replace(/,?\s*"[^"]*"\s*$/, "");

    // Detecta string truncada: termina sem fechar aspas
    const lastQuote = s.lastIndexOf('"');
    if (lastQuote > 0) {
      const afterLastQuote = s.slice(lastQuote + 1).trim();
      if (!afterLastQuote.match(/^[\s]*[:,}\]]/)) {
        s = s.slice(0, lastQuote) + '"';
      }
    }

    // Remove vírgula no final antes de fechar (segunda passagem)
    s = s.replace(/,\s*([}\]])/g, "$1");

    // Conta e fecha colchetes/chaves abertas
    const opens  = (s.match(/\[/g) || []).length - (s.match(/\]/g) || []).length;
    const braces = (s.match(/\{/g) || []).length - (s.match(/\}/g) || []).length;
    for (let i = 0; i < opens;  i++) s += "]";
    for (let i = 0; i < braces; i++) s += "}";
    return s;
  }

  function confirmedOfferFacts(): string[] {
    const p = clientProfile as any;
    return [
      p?.productName,
      p?.productService,
      p?.productPrice ? `Preço: ${p.productPrice}` : "",
      p?.productDifferentials,
      input.extraContext,
    ].filter(Boolean).map((item) => String(item));
  }

  function fallbackCardsForSegment(segment: string) {
    if (segment === "alimentacao") {
      const p = clientProfile as any;
      const company = trimMetaField(p?.companyName || input.name || "a doceria", 28);
      const product = trimMetaField(p?.productService || p?.productName || "doces por encomenda", 32);
      return [
        {
          headline: trimMetaField(`Pedir ${product}`, 40),
          description: "Sabor e capricho",
          copy: `${company} prepara ${product} com capricho, variedade e visual pronto para despertar desejo.\n\nIdeal para presentear, servir em eventos ou garantir uma sobremesa especial.\n\nChame no WhatsApp e veja opções.`,
          hook: `${company}: doces sob encomenda`,
          pain: "Encontrar doces bonitos, confiáveis e fáceis de encomendar.",
          solution: `${company} facilita o pedido direto com fotos reais e atendimento pelo WhatsApp.`,
          cta: "Pedir no WhatsApp",
        },
        {
          headline: "Sabores para montar sua caixa",
          description: "Opções para todos",
          copy: "Sabores diferentes na mesma caixa, para você imaginar chegando na mesa, no presente ou na comemoração.\n\nA escolha fica mais simples quando o capricho já aparece no visual.\n\nPeça o cardápio.",
          hook: "Uma caixa, vários sabores",
          pain: "Escolher doces sem saber quais sabores combinam melhor.",
          solution: "Variedade visual para facilitar a decisão do pedido.",
          cta: "Ver cardápio",
        },
        {
          headline: trimMetaField(`Encomendas ${company}`, 40),
          description: "Feito para ocasião",
          copy: `Para eventos, lembranças ou uma entrega especial, o que conta é confiança: doces bem montados, acabamento cuidadoso e contato rápido pra combinar os detalhes.\n\nUse o WhatsApp da ${company} para consultar disponibilidade.\n\nFaça sua encomenda.`,
          hook: "Encomende para sua ocasião",
          pain: "Precisar de doces para uma data e não querer arriscar.",
          solution: "Atendimento direto para combinar sabores, quantidade e entrega.",
          cta: "Fazer encomenda",
        },
      ];
    }
    if (segment === "servicos_locais" || segment === "saude_estetica") {
      return [
        {
          headline: "Atendimento perto de você",
          description: "Agende pelo WhatsApp",
          copy: "Serviço com informação clara: o que oferecemos, a região atendida e como marcar sem complicação.\n\nResposta rápida e orientação objetiva para quem está procurando solução local.\n\nChame no WhatsApp.",
          hook: "Atendimento local e direto",
          pain: "Encontrar um serviço confiável e conseguir horário com facilidade.",
          solution: "Contato rápido para tirar dúvidas e agendar atendimento.",
          cta: "Agendar agora",
        },
      ];
    }
    if (segment === "infoprodutos") {
      return [
        {
          headline: "Aprenda com direção clara",
          description: "Comece com método",
          copy: "A transformação que você busca, sem exagero: o que você aprende, por que isso importa e qual é o próximo passo.\n\nInscreva-se ou agende uma aula.\n\nVeja como começar.",
          hook: "Aprenda com um caminho claro",
          pain: "Querer evoluir, mas não saber por onde começar.",
          solution: "Conteúdo organizado com próximo passo simples.",
          cta: "Quero me inscrever",
        },
      ];
    }
    if (segment === "financeiro") {
      const p = clientProfile as any;
      return buildFinancialCarouselAngles(
        p?.companyName || input.name || "a equipe",
        p?.productService || p?.productName || "método financeiro",
        4,
      );
    }
    if (segment === "ecommerce" || segment === "moda_varejo") {
      return [
        {
          headline: "Produto em destaque",
          description: "Veja os detalhes",
          copy: "O produto que você precisa, com benefício, uso e caminho de compra claros.\n\nEntenda rápido por que vale a pena — e garanta o seu.\n\nVeja a oferta.",
          hook: "Veja o produto em detalhes",
          pain: "Comprar sem entender bem o benefício do produto.",
          solution: "Imagem real, informação objetiva e caminho de compra claro.",
          cta: "Ver oferta",
        },
      ];
    }
    if (segment === "imoveis_venda" || segment === "imoveis_locacao") {
      return buildRealEstateCarouselAngles(campaignFacts, (clientProfile as any)?.city || "");
    }
    return [
      {
        headline: "Conheça a proposta",
        description: "Veja os detalhes",
        copy: "Conheça os principais diferenciais desta oferta com informações claras, imagens reais e um próximo passo simples para falar com a equipe.\n\nConfira os detalhes e solicite atendimento.",
        hook: "Veja os diferenciais",
        pain: "Entender se a oferta faz sentido antes de chamar a equipe.",
        solution: "Informação objetiva e CTA claro para atendimento.",
        cta: "Falar com a equipe",
      },
      {
        headline: "Detalhes que importam",
        description: "Informação objetiva",
        copy: "Cada card com um ponto concreto da oferta para facilitar sua decisão: benefícios, características confirmadas e um caminho direto de contato.\n\nFale com a equipe para saber mais.",
        hook: "Informação para decidir",
        pain: "Comparar opções sem detalhes claros.",
        solution: "Cards organizados com benefício e próximo passo.",
        cta: "Ver detalhes",
      },
    ];
  }

  function carouselFallbackForIndex(index: number, total: number): any {
    const facts = confirmedOfferFacts().join(". ").toLowerCase();
    const segment = resolveSegmentFromCampaignContext(
      resolvedSegment,
      (clientProfile as any)?.niche,
      (clientProfile as any)?.productService,
      (clientProfile as any)?.productName,
      facts,
      input.name,
    );
    const cards = fallbackCardsForSegment(segment);
    const insight = input.photoInsights?.[index];
    const used = new Set<number>();
    let cardIndex = index % cards.length;
    for (let photoIndex = 0; photoIndex <= index; photoIndex++) {
      const role = input.photoInsights?.[photoIndex]?.role || "";
      const preferred = photoIndex === 0 ? 0
        : /offer/.test(role) ? 3
        : /detail|gourmet/.test(role) ? 2
        : /living|suite/.test(role) ? 4
        : photoIndex % cards.length;
      const available = cards.map((_, cardIndex) => cardIndex).filter((cardIndex) => !used.has(cardIndex));
      cardIndex = available.includes(preferred) ? preferred : (available[0] ?? photoIndex % cards.length);
      used.add(cardIndex);
    }
    const card = cards[cardIndex];
    const lastLead = String(input.objective || "").toLowerCase() === "leads" && index === total - 1;
    const cta = lastLead ? card.cta : (card.cta || SEGMENT_ALIGNMENT_RULES[segment]?.fallbackCta || "Ver detalhes");
    return {
      type: lastLead ? "direct_offer" : "social_proof",
      format: "Carrossel",
      orientation: "quadrado_1_1",
      headline: trimMetaField(card.headline, 40),
      description: trimMetaField(card.description, 30),
      shortDescription: trimMetaField(card.description, 30),
      bodyText: card.copy,
      copy: card.copy,
      cta,
      hook: card.hook,
      pain: card.pain,
      solution: card.solution || confirmedOfferFacts().join(". ").slice(0, 240),
      script: null,
      funnelStage: lastLead ? "BOF" : ["TOF", "MOF", "MOF", "BOF"][index % 4],
      complianceScore: "safe",
      needsReview: false,
      segmentAlignment: segment,
      photoRole: insight?.role || null,
      photoCopyAngle: insight?.copyAngle || null,
      visualSignals: [
        ...(insight?.labels || []).slice(0, 4),
        ...(insight?.objects || []).slice(0, 3),
      ],
      source: "carousel_real_photo_fallback",
    };
  }

  function normalizeRealPhotoCreatives(raw: any[]): any[] {
    const targetCount = input.realImages?.length ? Math.min(input.realImages.length, MAX_CREATIVES) : effectiveNumCreatives;
    const normalized = Array.isArray(raw) ? raw.slice(0, targetCount) : [];
    while (input.realImages?.length && normalized.length < targetCount) {
      normalized.push(carouselFallbackForIndex(normalized.length, targetCount));
    }
    if (!input.realImages?.length) return normalized;
    return normalized.map((creative, index) => {
      const fallback = carouselFallbackForIndex(index, targetCount);
      const headline = isWeakGeneratedCopy(creative?.headline, "headline") ? fallback.headline : creative.headline;
      const description = isWeakGeneratedCopy(creative?.description || creative?.shortDescription, "description")
        ? fallback.description
        : (creative.description || creative.shortDescription);
      const replaceCopy = isWeakGeneratedCopy(creative?.copy || creative?.bodyText);
      const copy = replaceCopy ? fallback.copy : (creative.copy || creative.bodyText);
      const hook = isWeakGeneratedCopy(creative?.hook, "hook") ? fallback.hook : creative.hook;
      const isLastLead = String(input.objective || "").toLowerCase() === "leads" && index === targetCount - 1;
      const mergedCreative = {
        ...fallback,
        ...creative,
        format: "Carrossel",
        headline: trimMetaField(headline, 40),
        description: trimMetaField(description, 30),
        shortDescription: trimMetaField(description, 30),
        copy,
        bodyText: copy,
        hook,
        cta: isLastLead || replaceCopy ? fallback.cta : (creative?.cta || fallback.cta),
        creativeIndex: index,
        isFeaturedPhoto: index === 0,
        photoRole: fallback.photoRole,
        photoCopyAngle: fallback.photoCopyAngle,
        visualSignals: fallback.visualSignals,
      };
      const segment = resolveSegmentFromCampaignContext(
        resolvedSegment,
        (clientProfile as any)?.niche,
        (clientProfile as any)?.productService,
        (clientProfile as any)?.productName,
        input.extraContext,
        input.name,
      );
      const alignmentIssues = auditCreativeSegmentAlignment(mergedCreative, segment);
      if (alignmentIssues.length) {
        log.warn("ai", "Criativo real desalinhado com segmento — usando fallback do segmento", {
          index,
          segment,
          issues: alignmentIssues,
          headline: String(mergedCreative.headline || "").slice(0, 50),
        });
        return {
          ...fallback,
          creativeIndex: index,
          isFeaturedPhoto: index === 0,
          segmentAlignment: segment,
          segmentAlignmentIssues: alignmentIssues,
          needsReview: false,
        };
      }
      return {
        ...mergedCreative,
        segmentAlignment: segment,
        segmentAlignmentIssues: [],
      };
    });
  }

  const carouselVarietySignature = (value: unknown) => normalizeCopyText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  function carouselHasWeakVariety(items: any[]): boolean {
    if (!Array.isArray(items) || items.length < 2) return false;
    const expectedVariety = Math.min(items.length, 5);
    const headlineSignatures = new Set<string>();
    const bodySignatures = new Set<string>();
    const cardSignatures = new Set<string>();

    for (const item of items) {
      const headline = carouselVarietySignature(item?.headline || item?.title || item?.name);
      const body = carouselVarietySignature(item?.copy || item?.bodyText || item?.description || item?.shortDescription);
      if (headline) headlineSignatures.add(headline);
      if (body) bodySignatures.add(body.slice(0, 220));
      if (headline || body) cardSignatures.add(`${headline}|${body.slice(0, 220)}`);
    }

    return cardSignatures.size < expectedVariety
      || headlineSignatures.size < Math.min(expectedVariety, 3)
      || bodySignatures.size < Math.min(expectedVariety, 3);
  }

  function buildConfirmedCarouselAngles(total: number): any[] {
    const segment = resolveSegmentFromCampaignContext(
      resolvedSegment,
      (clientProfile as any)?.niche,
      (clientProfile as any)?.productService,
      (clientProfile as any)?.productName,
      input.extraContext,
      input.name,
    );
    if (!(segment === "imoveis_venda" || segment === "imoveis_locacao")) {
      const baseCards = fallbackCardsForSegment(segment);
      return applyAngleLabelsToFallbackCards(baseCards, total);
    }

    return buildRealEstateCarouselAngles(campaignFacts, (clientProfile as any)?.city || "").slice(0, total);
  }

  function repairRepeatedCarouselCreatives(items: any[]): any[] {
    const shouldRepairCarousel = Array.isArray(items)
      && items.length >= 2
      && ((input.realImages?.length || 0) > 1 || /carousel|carrossel/i.test(String(input.mediaFormat || "")));
    if (!shouldRepairCarousel || (!carouselHasWeakVariety(items) && !getCarouselEditorialIssues(items).length)) return items;

    const angles = buildConfirmedCarouselAngles(items.length);
    const headlineCounts = new Map<string, number>();
    const bodyCounts = new Map<string, number>();
    for (const item of items) {
      const headline = carouselVarietySignature(item?.headline || item?.title || item?.name);
      const body = carouselVarietySignature(item?.copy || item?.bodyText || item?.description || item?.shortDescription).slice(0, 220);
      if (headline) headlineCounts.set(headline, (headlineCounts.get(headline) || 0) + 1);
      if (body) bodyCounts.set(body, (bodyCounts.get(body) || 0) + 1);
    }
    log.warn("ai", "Carrossel repetido detectado — reescrevendo cards com angulos confirmados", {
      projectId: input.projectId,
      campaignName: input.name,
      cards: items.length,
    });

    return items.map((creative, index) => {
      const angle = angles[index] || carouselFallbackForIndex(index, items.length);
      const currentHeadline = creative?.headline || creative?.title || creative?.name;
      const currentDescription = creative?.description || creative?.shortDescription;
      const currentCopy = creative?.copy || creative?.bodyText;
      const currentHook = creative?.hook;
      const headlineSig = carouselVarietySignature(currentHeadline);
      const bodySig = carouselVarietySignature(currentCopy || currentDescription).slice(0, 220);
      const editorialIssues = getCreativeEditorialIssues(creative);
      const replaceHeadline = isWeakGeneratedCopy(currentHeadline, "headline") || (headlineSig && (headlineCounts.get(headlineSig) || 0) > 1);
      const replaceDescription = isWeakGeneratedCopy(currentDescription, "description");
      const replaceCopy = isWeakGeneratedCopy(currentCopy) || (bodySig && (bodyCounts.get(bodySig) || 0) > 1) || editorialIssues.length > 0;
      const replaceHook = isWeakGeneratedCopy(currentHook, "hook") || isRedundantHookText(currentHeadline, currentHook);
      const copy = trimMetaField(replaceCopy ? angle.copy : currentCopy, 900);
      const repaired = replaceHeadline || replaceDescription || replaceCopy || replaceHook;
      return {
        ...creative,
        type: creative?.type || (index === items.length - 1 ? "direct_offer" : "social_proof"),
        format: "Carrossel",
        headline: trimMetaField(replaceHeadline ? angle.headline : currentHeadline, 40),
        description: trimMetaField(replaceDescription ? angle.description : currentDescription, 30),
        shortDescription: trimMetaField(replaceDescription ? angle.description : currentDescription, 30),
        copy,
        bodyText: copy,
        hook: trimMetaField(replaceHook ? angle.hook : currentHook, 80),
        pain: trimMetaField(creative?.pain || angle.pain, 160),
        solution: trimMetaField(creative?.solution || angle.solution, 220),
        cta: index === items.length - 1 ? (angle.cta || "Chamar no WhatsApp") : (angle.cta || creative?.cta || "Ver detalhes"),
        creativeIndex: index,
        isFeaturedPhoto: index === 0,
        source: repaired
          ? (creative?.source ? `${creative.source}_variety_repaired` : "carousel_variety_repaired")
          : creative?.source,
      };
    });
  }

  // Eco mode shares final validation, without adding paid AI calls.
  const useEcoEngine = !shouldUseLLM("high");
  if (useEcoEngine) {
    log.info("ai", "generateCampaign: ecoMode HIGH — usando buildCampaignFromAds diretamente", {
      projectId: input.projectId, adsCount: allAds.length,
    });
    try {
      const hybrid = await buildCampaignFromAds(input.projectId, input.objective, clientProfile, allAds, {
        desiredCreatives: effectiveNumCreatives,
        requestedBudget: input.budget,
        campaignDurationDays,
        ageMin: input.ageMin,
        ageMax: input.ageMax,
        isRealEstate,
        campaignFacts: isRealEstate ? campaignFacts : undefined,
      });
      strategy         = hybrid.strategy;
      adSets           = JSON.stringify(hybrid.adSets);
      creatives        = JSON.stringify(hybrid.creatives);
      conversionFunnel = JSON.stringify(hybrid.conversionFunnel || []);
      executionPlan    = JSON.stringify(hybrid.executionPlan    || []);
      aiResponse       = JSON.stringify({ metrics: hybrid.metrics, generatedBy: "hybrid_engine_eco", _isMock: false });
      log.info("ai", "✅ Campanha híbrida (ecoMode) gerada", { projectId: input.projectId });
    } catch (ecoErr: any) {
      log.warn("ai", "buildCampaignFromAds falhou no ecoMode", { error: ecoErr.message });
      // Não interrompe — deixa cair no try/catch principal abaixo
    }
  }

  if (!strategy) {
  try {
    // ── Engine de copy selecionado pelo painel Admin ──────────────────────
    input.onEtapa?.("textos");
    const copyEngine = getCopyEngine();
    let raw: string;
    // Resposta cresce com o número de criativos (cada um tem headline/copy/
    // bodyText/hook/pain/solution/script) — acima de 4, dá folga extra no
    // teto de tokens de saída pra não truncar o JSON no meio de um criativo.
    // Base 8192 (default histórico) + ~450 tokens por criativo extra, com
    // teto conservador de 12000 (não testado acima disso neste projeto).
    const dynamicMaxOutputTokens = effectiveNumCreatives > 4
      ? Math.min(8192 + (effectiveNumCreatives - 4) * 450, 12000)
      : undefined; // undefined = usa o default de 8192 do helper gemini()

    if (copyEngine === "groq") {
      log.info("ai", "✍️ Copy Engine: Groq/Llama (campanha principal)", { projectId: input.projectId });
      const groqRaw = await callGroqAPI(prompt, SYSTEM_MECPRO, 0.85).catch(() => null);
      if (groqRaw) {
        raw = groqRaw;
      } else {
        log.warn("ai", "Groq falhou na campanha principal — fallback Gemini");
        raw = await gemini(prompt, { temperature: 0.8, semMock: true,
          _endpoint: "generateCampaign_groq_fallback",
          _projectId: input.projectId,
          _userId: input.userId,
        });
      }
    } else if (copyEngine === "ml_first") {
      log.info("ai", "✍️ Copy Engine: ML-First (campanha principal)", { projectId: input.projectId });
      raw = await gemini(prompt, { temperature: 0.5, maxOutputTokens: dynamicMaxOutputTokens, semMock: true });
    } else {
      raw = await gemini(prompt, { temperature: 0.6, semMock: true,
      // Achado real (Shadia, 24/11): 2 de 5 geracoes passaram de 22s (as boas levaram
      // 12-15s) e cairam no Groq, que errou tamanho e preco. A geracao roda em segundo
      // plano (o MCP devolve antes), entao esperar mais o Gemini custa so tempo.
      timeoutMs: AI_TIMEOUTS.geracaoDeCampanhaMs,
      _endpoint: "generateCampaign",
      _projectId: input.projectId,
      _userId: input.userId,
      maxOutputTokens: dynamicMaxOutputTokens,
    });
    }

    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // Tenta reparar e parsear novamente
      parsed = JSON.parse(repairJson(raw));
      log.warn("ai", "Campaign JSON reparado automaticamente");
    }
    // Valida que o Gemini retornou dados de campanha reais (não mock de concorrente)
    // Achado real (log de producao real, 19/09): a mensagem de erro aqui
    // dizia "Gemini retornou resposta sem campos" mesmo quando o motivo
    // real era TODOS os provedores internos (Gemini, DeepSeek, Groq,
    // Genspark) terem falhado — a funcao gemini() ja cascade por esses
    // provedores por dentro antes de cair no mock. Chamar isso de
    // "Gemini" especificamente confundia o diagnostico (Michel via essa
    // mensagem sem saber que o problema real era DeepSeek sem saldo +
    // Gemini com cota esgotada + Genspark com endpoint que nao responde).
    if (!parsed.strategy && !parsed.adSets && !parsed.creatives) {
      log.warn("ai", "Resposta sem campos de campanha (todos os provedores internos podem ter falhado — Gemini, DeepSeek, Groq ou Genspark) — pode ser mock interno de ultimo recurso");
      throw new Error("Generation response missing campaign fields — triggering Groq fallback");
    }
    strategy         = parsed.strategy || "";
    adSets           = JSON.stringify(parsed.adSets || []);
    // Normalizar criativos — garantir bodyText + campos obrigatórios
    const rawCreatives = parsed.creatives || [];
    const normalizedCreatives = rawCreatives.map((cr: any) => ({
      ...cr,
      // bodyText = copy (compatibilidade com frontend)
      bodyText: cr.bodyText || cr.copy || cr.description || "",
      copy:     cr.copy     || cr.bodyText || cr.description || "",
      // Garantir campos obrigatórios
      headline:    cr.headline    || cr.hook || "Confira agora",
      hook:        cr.hook        || cr.headline || "",
      pain:        cr.pain        || "",
      solution:    cr.solution    || "",
      cta:         cr.cta         || "Saiba Mais",
      funnelStage: cr.funnelStage || "TOF",
      format:      cr.format      || "Imagem estática",
      type:        cr.type        || "direct_offer",
      orientation: cr.orientation || "feed_4_5",
    }));
    creatives = JSON.stringify(normalizedCreatives);
    conversionFunnel = JSON.stringify(parsed.conversionFunnel || []);
    executionPlan    = JSON.stringify(parsed.executionPlan || []);
    aiResponse = JSON.stringify({
      campaignName: parsed.campaignName || null,
      metrics:      parsed.metrics      || null,
      negativeKeywords: parsed.negativeKeywords || null,
      glossary:     parsed.glossary     || null,
      hooks:        parsed.hooks        || null,
      angles:       parsed.angles       || null,
      headlines:    parsed.headlines    || null,
      audienceConsciousness: parsed.audienceConsciousness || null,
      emotionalDesire:       parsed.emotionalDesire       || null,
      mainObjection:         parsed.mainObjection         || null,
      uniqueMechanism:       parsed.uniqueMechanism       || null,
      abTests:      parsed.abTests      || null,
      tracking:     parsed.tracking     || null,
      optimization: parsed.optimization || null,
      scaling:      parsed.scaling      || null,
      targetingConfig,
      leadFormDraft: normalizedLeadFormDraft,
      publishPreferences,
    });
  } catch (e: any) {
    log.warn("ai", "Campaign parse error — tentando Groq como fallback", { error: e.message });
    // Telemetria de erro crítico
    setImmediate(async () => { try { const { errorLog } = await import("./errorTelemetry.js"); errorLog.error("campaign_gen", "CAMPAIGN_PARSE_ERROR", e.message?.slice(0,200) || "Campaign parse error", { projectId: input.projectId, endpoint: "generateCampaign" }); } catch {} });

    // Tenta Groq quando Gemini retorna JSON truncado
    // Para Groq: usa prompt mínimo focado nos dados essenciais — evita 413
    const groqMinimalPrompt = (() => {
      const p = (clientProfile as any);
      const compSummary = competitors.slice(0, 3).map((c: any) => {
        const cAds = allAds.filter((a: any) => a.competitorName === (c as any).name);
        const cHeadlines = cAds.map((a: any) => a.headline).filter(Boolean).slice(0, 2).join("; ");
        const cCtas = [...new Set(cAds.map((a: any) => a.cta).filter(Boolean))].slice(0, 3).join(", ");
        return `${(c as any).name}: ${cAds.length} ads, CTAs: ${cCtas || "n/a"}, headlines: ${cHeadlines || "n/a"}`;
      }).join("\n");

      // Contexto do segmento — limita a 300 chars para não estourar Groq 8b
      const segmentCtx = input.extraContext
        ? `\nDiretrizes do segmento: ${String(input.extraContext).slice(0, 300)}`
        : "";

      // Regras de segmento centralizadas — cobre todos os 10 segmentos
      const ctaRule = getSegmentInstruction(
        resolvedSegment,
        [p?.niche, p?.productService, p?.productName, input.extraContext, input.name].filter(Boolean).join(" "),
        input.objective,
        (() => {
          const f = buildCampaignFacts({ input: input as any, clientProfile: (p || {}) as any, segment: resolvedSegment });
          return { confirmedClaimsRaw: f.confirmedClaimsRaw, price: f.realEstate.price || f.genericProductPrice };
        })(),
      );

      // Ancora do produto (Modulo 1) para alinhamento das copies
      const hasDifferentials = !!p?.productDifferentials && !isAbsenceAnswer(p.productDifferentials);
      const hasProofPoints   = !!p?.productProofPoints   && !isAbsenceAnswer(p.productProofPoints);
      const prodAnchor = [
        p?.productName   ? `PRODUTO: "${p.productName}" <- use este nome exato nas copies` : "",
        hasDifferentials ? `DIFERENCIAIS REAIS: ${String(p.productDifferentials).slice(0,200)}` : "",
        hasProofPoints   ? `PROVAS SOCIAIS (use nas copies): ${String(p.productProofPoints).slice(0,200)}` : "",
        p?.productCTA           ? `CTA PREFERIDO DO CLIENTE: "${p.productCTA}"` : "",
        p?.mainObjections       ? `OBJEÇÕES A QUEBRAR: ${String(p.mainObjections).slice(0,150)}` : "",
        p?.targetAudience       ? `PÚBLICO-ALVO: ${String(p.targetAudience).slice(0,100)}` : "",
        p?.city                 ? `CIDADE: ${p.city}` : "",
        // Avisa IA quando campos críticos estão vazios — NUNCA inventar dado factual
        !hasDifferentials ? "ATENÇÃO: diferenciais não preenchidos — crie copies baseadas no nome e nicho do produto, sem inventar um diferencial específico" : "",
        !hasProofPoints   ? "ATENÇÃO: sem prova social real cadastrada — NÃO invente depoimento, número, estatística ou citação de cliente. Não use aspas simulando fala de cliente nem crie \"resultado\" numérico. Escreva a copy sem esse elemento." : "",
        // (sessão 33, 13/08) — guarda SEMPRE ativa, não condicionada a campo vazio.
        // Achado real: em campanha imobiliária, a IA inventou "Visite o decorado"
        // (apartamento modelo/showroom) sem essa informação existir em nenhum
        // lugar do briefing — clichê comum do gênero "copy imobiliária" que o
        // modelo reproduz por padrão de linguagem, não por dado real fornecido.
        // As duas guardas acima só cobrem diferenciais/prova social; esta cobre
        // qualquer amenidade, característica física ou serviço específico
        // (decorado, elevador, portaria 24h, vaga coberta, academia, etc.)
        // que não esteja EXPLICITAMENTE em DIFERENCIAIS REAIS acima.
        "ATENÇÃO CRÍTICA: NÃO mencione nenhuma amenidade, característica física ou serviço específico (ex: apartamento decorado, elevador, portaria 24h, vaga coberta, academia, salão de festas) que não esteja EXPLICITAMENTE listado em DIFERENCIAIS REAIS acima ou no nome/briefing do produto. Se não foi informado, não existe pra fins desta copy — não assuma, não infira, não use como clichê do nicho.",
        // (sessão 34, 13/08) — sinal visual sutil das fotos reais (Google Vision).
        // Propositalmente framed como NÃO-CONFIRMADO: é inferência automática
        // sobre a imagem, não dado que o cliente informou. Só deve influenciar
        // tom/ângulo/ambientação da copy, nunca virar uma afirmação factual
        // (ex: Vision detecta "piscina" numa foto — pode ser piscina do prédio,
        // não necessariamente privativa do imóvel anunciado; a copy não pode
        // declarar isso como fato sem confirmação em DIFERENCIAIS REAIS).
        input.visualLabels?.length
          ? `ELEMENTOS VISUAIS DETECTADOS NAS FOTOS (automático, NÃO confirmado pelo cliente — use apenas para calibrar tom/ambientação da copy, NUNCA declare como fato ou diferencial confirmado; só cite se também estiver em DIFERENCIAIS REAIS): ${input.visualLabels.slice(0, 8).join(", ")}`
          : "",
      ].filter(Boolean).join("\n");

      const productSlug = (p?.companyName || input.name || "produto").split(" ")[0].replace(/[^a-zA-Z]/g,"");

      return `Crie uma campanha de ${input.objective} para "${p?.companyName || input.name}" (nicho: ${p?.niche || "geral"}).

ANCORA OBRIGATORIA - use estes dados em TODAS as copies E nomes de adSets:
Empresa: ${p?.companyName || input.name}
Produto/Servico: ${p?.productService || "nao informado"}
${prodAnchor}
Publico-alvo: ${p?.targetAudience || "nao definido"}
Dor principal: ${p?.mainPain || "-"}
Proposta de valor: ${p?.uniqueValueProposition || "-"}

CAMPANHA: Budget R$${input.budget}/mes. Plataforma: ${input.platform}. Objetivo: ${input.objective}.

CONCORRENTES (diferenciar, nao copiar):
${compSummary || "Nenhum cadastrado."}
${(metaInsights as any)?.cpc ? `Performance real: CPC R$${(metaInsights as any).cpc.toFixed(2)}, CTR ${(metaInsights as any).ctr.toFixed(2)}%` : ""}
${marketAnalysis ? `Gap: ${(marketAnalysis as any).competitiveGaps?.slice(0,150) || ""}` : ""}
${marketAnalysis ? `Oportunidade: ${(marketAnalysis as any).unexploredOpportunities?.slice(0,150) || ""}` : ""}${segmentCtx}${ctaRule}

REGRAS CRÍTICAS:
- NUNCA use o mesmo texto de copy em dois criativos
- NUNCA inclua endereço, CEP ou horário de funcionamento nas copies
- Cada criativo DEVE ter ângulo, hook e CTA completamente diferentes
- Criativo 1 (TOF): ângulo DESCOBERTA — problema/dor do cliente, sem mencionar a empresa logo
- Criativo 2 (MOF): ângulo DIFERENCIAL — por que escolher esta empresa vs concorrentes
- Criativo 3 (MOF): ângulo PROVA/VALOR — dado concreto, ambiente, benefício ou característica confirmada
- Último criativo (BOF): ângulo CONVERSÃO — CTA direto para contato/lead

Gere JSON com:
- strategy: estrategia baseada nos diferenciais do cliente
- campaignName: string
- adSets: array {name, audience, budget(%), objective, funnelStage}. O texto de audience segue o segmento do cliente: carrinho e checkout só em loja e infoproduto; em imóveis e serviços use visitou a página, clicou no WhatsApp, pediu informações.
  REGRA adSets: name deve refletir o produto "${p?.companyName}" — ex: "TOF_${productSlug}_Interesse", "MOF_Remarketing_${productSlug}"
  PROIBIDO: nomes genéricos como "TOF_InteressesFin", "AppBancario" que não relacionam ao produto
- creatives: EXATAMENTE ${effectiveNumCreatives} itens com copies COMPLETAMENTE DIFERENTES entre si
  {type, format, orientation, headline, description, copy, hook, cta, funnelStage, complianceScore, targetAudience, angle}
  COPY OBRIGATÓRIO: 150-400 chars com quebras de linha (\n\n entre parágrafos)
  ESTRUTURA DA COPY: (1) dor/problema do cliente (2) solução/diferencial da empresa (3) CTA direto com urgência
  EXEMPLO COPY BOA (adapte para o produto): "Você ainda perde horas criando anúncios manualmente?\n\nCom MecProAI, gere campanhas completas em minutos — copies, imagens e publicação automática.\n\nAssine agora e receba 60% em créditos."
  COPY RUIM (PROIBIDO): "Transforme seus anúncios com IA" — muito curto, sem dor, sem prova, sem urgência
  HEADLINE OBRIGATÓRIO: entre 25 e 40 caracteres, impactante e específica para o produto
  DESCRIPTION OBRIGATÓRIO: máx 30 chars — frase ultra-curta impactante e DIFERENTE entre criativos
  (ex: card1="Vista Mar • Locação Anual", card2="2.500m² de Lazer", card3="Acesso à Praia", card4="R$15k+taxas")
  HEADLINE OBRIGATÓRIO: cada criativo com headline ÚNICO e diferente dos outros 3 — é o título de cada card do carrossel
  EXEMPLOS RUINS (muito curtas/genéricas): "Saiba mais", "Clique aqui", "Nova coleção"
  EXEMPLOS BONS: "Notting Hill: Vista Mar com Entrada Acessível", "Academia Prime: Planos a partir de R$89"
  OBRIGATÓRIO: headline de cada criativo deve ser única, diferente e ter entre 25-40 chars
PROIBIDO: headlines com menos de 20 chars ou genéricas como "Saiba mais", "Clique aqui"
  PROIBIDO: repetir frases, horários de funcionamento, endereços nas copies
- conversionFunnel: array {stage, format, audience, budget, kpi}
- executionPlan: 4 itens {week, title, action, budget, kpi, decision}
- metrics: {estimatedCPC, estimatedCPM, estimatedCTR, estimatedLeads, estimatedROAS, estimatedCPL, insight}
- hooks: 5 variacoes de hook para ${p?.niche || "o niche"}
- abTests: array {test, variationA, variationB, metric}`;
    })();
    try {
      // Sistema mínimo para Groq — evita 413 com prompt+sistema muito grande
      const groqSystem = "Você é um especialista em campanhas de marketing digital. Responda APENAS em JSON válido, sem texto adicional.";
      const groqRaw = await callGroqAPI(groqMinimalPrompt, groqSystem, 0.6);
      if (groqRaw) {
        let groqParsed: any;
        try { groqParsed = JSON.parse(groqRaw); }
        catch { groqParsed = JSON.parse(repairJson(groqRaw)); }
        strategy         = groqParsed.strategy || "";
        adSets           = JSON.stringify(groqParsed.adSets || []);
        const groqRawCreatives = groqParsed.creatives || [];
        creatives = JSON.stringify(groqRawCreatives.map((cr: any) => ({
          ...cr,
          bodyText: cr.bodyText || cr.copy || "",
          copy:     cr.copy     || cr.bodyText || "",
          headline:    cr.headline    || cr.hook || "Confira agora",
          hook:        cr.hook        || cr.headline || "",
          pain:        cr.pain        || "",
          solution:    cr.solution    || "",
          cta:         cr.cta         || "Saiba Mais",
          funnelStage: cr.funnelStage || "TOF",
          format:      cr.format      || "Imagem estática",
          type:        cr.type        || "direct_offer",
          orientation: cr.orientation || "feed_4_5",
        })));
        conversionFunnel = JSON.stringify(groqParsed.conversionFunnel || []);
        executionPlan    = JSON.stringify(groqParsed.executionPlan || []);
        // Salva dados extras do Groq no aiResponse imediatamente
        campaignName = groqParsed.campaignName || input.name;
        aiResponse = JSON.stringify({
          campaignName,
          metrics:      groqParsed.metrics      || null,
          negativeKeywords: groqParsed.negativeKeywords || null,
          glossary:     groqParsed.glossary      || null,
          hooks:        groqParsed.hooks         || null,
          abTests:      groqParsed.abTests       || null,
          tracking:     groqParsed.tracking      || null,
          optimization: groqParsed.optimization  || null,
          scaling:      groqParsed.scaling       || null,
          targetingConfig,
          leadFormDraft: normalizedLeadFormDraft,
          publishPreferences,
        });
        log.info("ai", "Campaign gerada via Groq fallback — todos os campos salvos", {
          hasMetrics: !!groqParsed.metrics,
          hasHooks: !!groqParsed.hooks,
          creativesCount: groqParsed.creatives?.length || 0,
        });
      } else {
        throw new Error("Groq sem resposta");
      }
    } catch (groqErr: any) {
      log.warn("ai", "Groq fallback falhou — tentando MECPro AI Service antes do mock", { error: groqErr.message });
      // Última tentativa: MECPro AI Service com prompt comprimido
      try {
        const miniPrompt = compressPromptForGroq(prompt, 10000); // mini para MECPro
        const mecResult: any = await mecproAI("generate-campaign", {
          prompt: miniPrompt,
          projectId: input.projectId,
          objective: input.objective,
          budget: input.budget,
          niche: (clientProfile as any)?.niche || "",
          companyName: (clientProfile as any)?.companyName || "",
        });
        if (mecResult && mecResult.strategy) {
          strategy         = mecResult.strategy || "";
          adSets           = JSON.stringify(mecResult.adSets || []);
          const mcRaw = mecResult.creatives || [];
          creatives = JSON.stringify(mcRaw.map((cr: any) => ({
            ...cr,
            bodyText: cr.bodyText || cr.copy || "",
            copy: cr.copy || cr.bodyText || "",
            headline: cr.headline || cr.hook || "Confira agora",
            hook: cr.hook || cr.headline || "",
            pain: cr.pain || "",
            solution: cr.solution || "",
            cta: cr.cta || "Saiba Mais",
            funnelStage: cr.funnelStage || "TOF",
            format: cr.format || "Imagem estática",
            type: cr.type || "direct_offer",
            orientation: cr.orientation || "feed_4_5",
          })));
          conversionFunnel = JSON.stringify(mecResult.conversionFunnel || []);
          executionPlan    = JSON.stringify(mecResult.executionPlan || []);
          campaignName = mecResult.campaignName || input.name;
          aiResponse = JSON.stringify({
            campaignName,
            metrics:      mecResult.metrics      || null,
            glossary:     mecResult.glossary      || null,
            hooks:        mecResult.hooks         || null,
            abTests:      mecResult.abTests       || null,
            tracking:     mecResult.tracking      || null,
            optimization: mecResult.optimization  || null,
            scaling:      mecResult.scaling       || null,
            targetingConfig,
            leadFormDraft: normalizedLeadFormDraft,
            publishPreferences,
          });
          log.info("ai", "Campaign gerada via MECPro AI Service (fallback final) — campos salvos");
        } else {
          throw new Error("MECPro AI retornou resposta inválida");
        }
      } catch (mecErr: any) {
        setImmediate(async () => { try { const { errorLog } = await import("./errorTelemetry.js"); errorLog.warn("campaign_gen", "HYBRID_MODE_ACTIVE", "Todos os LLMs falharam — motor híbrido ativado", { projectId: input.projectId, endpoint: "generateCampaign" }); } catch {} });
    log.warn("ai", "Todos os LLMs falharam — usando motor híbrido", { error: mecErr.message });
        try {
          const [scrapedAds, profile] = await Promise.all([
            db.getScrapedAdsByProject(input.projectId).catch(()=>[] as any[]),
            db.getClientProfile(input.projectId).catch(()=>null),
          ]);
          const hybrid = await buildCampaignFromAds(input.projectId, input.objective, profile, scrapedAds, {
            desiredCreatives: effectiveNumCreatives,
            requestedBudget: input.budget,
            campaignDurationDays,
            ageMin: input.ageMin,
            ageMax: input.ageMax,
            isRealEstate,
            campaignFacts: isRealEstate ? campaignFacts : undefined,
          });
          strategy         = hybrid.strategy;
          adSets           = JSON.stringify(hybrid.adSets);
          creatives        = JSON.stringify(hybrid.creatives);
          conversionFunnel = JSON.stringify(hybrid.conversionFunnel || []);
          executionPlan    = JSON.stringify(hybrid.executionPlan    || []);
          aiResponse       = JSON.stringify({ metrics: hybrid.metrics, generatedBy: "hybrid_engine", _isMock: false });
          log.info("ai", "✅ Motor híbrido gerou campanha completa", { projectId: input.projectId, creatives: hybrid.creatives.length, hasFunnel: !!(hybrid.conversionFunnel?.length), hasPlan: !!(hybrid.executionPlan?.length) });
        } catch {
          // Sem provedor de IA e sem motor hibrido: erro claro, nunca um rascunho generico de mock.
          log.error("ai", "PROVIDERS_UNAVAILABLE: geração de campanha sem nenhum provedor disponível", { projectId: input.projectId });
          throw new ProvidersUnavailableError();
        }
      }
    } // fim catchch groqErr
    // aiResponse já foi setado em cada branch (Groq/MECPro/mock) — apenas garante fallback
    if (!aiResponse) {
      aiResponse = JSON.stringify({
        campaignName: campaignName || input.name,
        metrics: null, glossary: null, hooks: null, abTests: null,
        tracking: null, optimization: null, scaling: null,
        targetingConfig, leadFormDraft: normalizedLeadFormDraft, publishPreferences,
      });
    }
  }

  }

  let criativosDescartadosNaGeracao: Array<{ index: number; motivos: string[] }> = [];
  try {
    const parsedCreativesRaw = JSON.parse(creatives || "[]");
    const parsedCreatives = normalizeRealPhotoCreatives(parsedCreativesRaw);
    if (input.realImages?.length && Array.isArray(parsedCreativesRaw) && parsedCreatives.length !== parsedCreativesRaw.length) {
      log.info("ai", "Criativos de fotos reais normalizados para quantidade de fotos", {
        before: parsedCreativesRaw.length,
        after: parsedCreatives.length,
        realImages: input.realImages.length,
      });
    }
    if (Array.isArray(parsedCreatives) && parsedCreatives.length > 0) {
      input.onEtapa?.("criativos");
      const contextoDeEnriquecimento: Parameters<typeof enrichCreativesWithScoresAndImages>[1] = {
        campaignFacts,
        objective:      input.objective,
        segment:        resolvedSegment,
        productName:    (clientProfile as any)?.productName    || "",
        productService: (clientProfile as any)?.productService || "",
        niche:          (clientProfile as any)?.niche          || "",
        city:           (clientProfile as any)?.city           || "",
        realImages:     input.realImages,          // fotos reais do cliente (modo upload)
        photoInsights:  input.photoInsights,
        skipAIGeneration: useEcoEngine,
        mediaFormat:    input.mediaFormat,
      };
      const enrichedCreatives = await enrichCreativesWithScoresAndImages(parsedCreatives, contextoDeEnriquecimento);
      criativosDescartadosNaGeracao = contextoDeEnriquecimento.criativosDescartados || [];
      const variedCreatives = repairRepeatedCarouselCreatives(enrichedCreatives);
      const creativesWithV2 = variedCreatives.map((rawCreative: any) => {
        let creative = rawCreative as CampaignCreative;
        creative = ajustarFormatoSemVideo(creative as any) as CampaignCreative;
      creative = syncCreativeTextToV2(creative);
        if (creative.feedImageUrl || creative.feedImageHash) {
          creative = syncCreativeImageToV2(creative, "feed", {
            imageUrl: creative.feedImageUrl ?? null,
            imageHash: creative.feedImageHash ?? null,
          });
        }
        if (creative.storyImageUrl || creative.storyImageHash) {
          creative = syncCreativeImageToV2(creative, "stories", {
            imageUrl: creative.storyImageUrl ?? null,
            imageHash: creative.storyImageHash ?? null,
          });
        }
        if (creative.squareImageUrl || creative.squareImageHash) {
          creative = syncCreativeImageToV2(creative, "square", {
            imageUrl: creative.squareImageUrl ?? null,
            imageHash: creative.squareImageHash ?? null,
          });
        }
        const finalScore = scoreCreative(creative);
        const financeSafe = isFinanceCreativeSafeWithoutGenericReview(creative, finalScore);
        return {
          ...creative,
          ...finalScore,
          needsReview: !!creative.needsReview || (!financeSafe && finalScore.finalScore < 75) || !!creative.hasPlaceholder
            || (Array.isArray(creative.segmentAlignmentIssues) && creative.segmentAlignmentIssues.length > 0),
        };
      });
      creatives = JSON.stringify(creativesWithV2);
    }
  } catch (error: any) {
    log.warn("ai", "Falha ao enriquecer criativos com score/imagem", { error: error?.message });
    // CREATIVE_REPAIR_REQUIRED passou a subir junto com FACT_CONFLICT. Engolido,
    // ele descartava a lista reparada INTEIRA por causa de um card so, e a
    // campanha morria depois num FACT_CONFLICT que culpava outro criativo — o
    // que ja tinha sido consertado. Ver erroDeEnriquecimentoDeveSubir.
    if (erroDeEnriquecimentoDeveSubir(error)) throw error;
  }

  // TikTok: todo criativo sai com video, ou a geracao para com aviso claro (nada salvo).
  if (exigeVideoNoTikTok(input.platform)) {
    const lista = JSON.parse(creatives || "[]");
    if (lista.length > 0) {
      if (!getImageGenerationDiagnostics().videoReady) throw erroTikTokSemVideo(lista.map((_: any, i: number) => i), "provedor");
      const { criativos, falhas } = await garantirVideoNosCriativos(lista, (c) => {
        const imagem = c.storyImageUrl || c.feedImageUrl || c.squareImageUrl || c.imageUrl;
        if (!imagem) return Promise.resolve(null);
        const voz = [String(c.hook || "").replace(/^["']|["']$/g, "").trim(), String(c.copy || c.description || "").trim()].filter(Boolean).join(". ").slice(0, 280);
        return generateVideoFromImage(imagem, c.headline || "", c.cta || "", "stories", voz || undefined);
      });
      if (falhas.length) {
        log.warn("ai", "TikTok: criativos sem video, geracao parada", { projectId: input.projectId, falhas });
        throw erroTikTokSemVideo(falhas, "falha");
      }
      creatives = JSON.stringify(criativos);
    }
  }

  // Achado real (28/09, projeto 49): a campanha inteira foi bloqueada por
  // `creatives.4.adSets.2.objective: "sales"` numa campanha `leads`. Nenhum
  // fato inventado, nenhum texto reprovado — so metadado estrutural de um ad
  // set. No Meta o objetivo pertence a campanha e o ad set herda, entao o
  // aninhado e alinhado ao objetivo confirmado antes da auditoria. Cada
  // divergencia vai pro log: alinhar nao e silenciar.
  const { dados: conteudoAuditado, divergencias: objetivosDivergentes } = alinharObjetivosAninhados(
    [
      ...JSON.parse(creatives || "[]"),
      { adSets: JSON.parse(adSets || "[]") },
    ],
    campaignFacts.intent?.objective || input.objective,
  );
  if (objetivosDivergentes.length) {
    log.warn("ai", "Objetivo de ad set divergente alinhado ao objetivo confirmado da campanha", {
      projectId: input.projectId,
      objetivoCampanha: campaignFacts.intent?.objective || input.objective,
      divergencias: objetivosDivergentes.slice(0, 12),
    });
  }

  const factValidation = validateCampaignFactIntegrity(conteudoAuditado, campaignFacts);
  if (factValidation.status === "failed") {
    log.error("ai", "FACT_CONFLICT — campanha bloqueada antes de salvar", {
      projectId: input.projectId,
      campaignName: input.name,
      conflicts: factValidation.conflicts.slice(0, 12),
      verifiedFacts: campaignFacts.verifiedFacts,
    });
    const preview = factValidation.conflicts
      .slice(0, 5)
      .map((conflict) => `${conflict.field}: ${conflict.value} (${conflict.reason})`)
      .join("; ");
    throw new Error(`FACT_CONFLICT: criativos contém informações não confirmadas ou conflitantes. ${preview}`);
  }

  // Persist the audited content, not the original conflicting metadata.
  creatives = JSON.stringify(conteudoAuditado.slice(0, -1));
  // Publico segue o segmento do perfil: sem "carrinho"/"checkout" onde nao ha carrinho (teste 28/12, campanha 839).
  adSets = JSON.stringify(
    ((conteudoAuditado[conteudoAuditado.length - 1].adSets as any[]) || []).map((a: any) =>
      a && typeof a.audience === "string" ? { ...a, audience: publicoDoSegmento(a.audience, resolvedSegment) } : a),
  );

  // Revisao final 23/11: a soma dos conjuntos so era conferida na publicacao. Aqui o
  // rascunho ja nasce coerente: se os conjuntos divergem do diario aprovado, o diario
  // aprovado e REDISTRIBUIDO entre eles (o total nunca muda nem sobe). Quando nao da
  // (aprovado menor que o piso x conjuntos), o rascunho sai marcado e a publicacao
  // continua bloqueada ate o usuario decidir.
  let budgetPlan: Record<string, unknown> = {};
  {
    const rascunho = { adSets, suggestedBudgetDaily: budgetDaily, suggestedBudgetMonthly: requestedBudget, durationDays: campaignDurationDays };
    const antes = verificarOrcamentoDoRascunho(rascunho);
    budgetPlan = { situacao: antes.situacao, aprovadoDiario: antes.aprovadoDiario, somaDiaria: antes.somaDiaria };
    if (antes.situacao === "divergente") {
      const r = rebalancearConjuntos(rascunho);
      if (r.ok === true) {
        adSets = JSON.stringify(r.adSets);
        const depois = verificarOrcamentoDoRascunho({ ...rascunho, adSets });
        budgetPlan = { ...budgetPlan, rebalanceado: true, antes: r.antes, depois: r.depois, situacaoFinal: depois.situacao, somaDiaria: depois.somaDiaria };
        log.info("ai", "Conjuntos redistribuidos para fechar no diario aprovado (total inalterado)", { antes: r.antes, depois: r.depois, aprovado: budgetDaily });
      } else if (ajustarConjuntosAoDiario({ ...rascunho }, maxConjuntosNoOrcamento).ok) {
        // Mais conjuntos do que o diario comporta: ficam os primeiros (o gerador
        // poe o publico frio primeiro); o total aprovado nao muda; o que saiu fica
        // registrado no budgetPlan para a tela/chat/MCP mostrarem.
        const r2 = ajustarConjuntosAoDiario({ ...rascunho }, maxConjuntosNoOrcamento) as Extract<ReturnType<typeof ajustarConjuntosAoDiario>, { ok: true }>;
        adSets = JSON.stringify(r2.adSets);
        const depois = verificarOrcamentoDoRascunho({ ...rascunho, adSets });
        budgetPlan = { ...budgetPlan, rebalanceado: true, conjuntosRemovidos: r2.removidos, antes: r2.antes, depois: r2.depois, situacaoFinal: depois.situacao, somaDiaria: depois.somaDiaria };
        log.warn("ai", "Mais conjuntos do que o diario comporta — mantidos os primeiros, total inalterado", { aprovado: budgetDaily, removidos: r2.removidos });
      } else {
        budgetPlan = { ...budgetPlan, rebalanceado: false, motivo: r.erro, situacaoFinal: "divergente" };
        log.warn("ai", "Conjuntos divergem do diario aprovado e nao cabem no piso — publicacao fica bloqueada", { motivo: r.erro });
      }
    }
  }

  const parsedForQualityGate = (() => {
    try { return JSON.parse(creatives || "[]"); } catch { return []; }
  })();
  // Achado real (log de producao, 28/09, projeto 49): campanha bloqueada com
  // "carousel_media: Carrossel sem midias suficientes", logo depois do
  // proprio gerador ter registrado "Carrossel desabilitado nesta geracao —
  // sem sinal de conteudo multiplo {diffCount: 0, realPhotos: 0}".
  //
  // O gate estava julgando o formato PEDIDO, nao o PRODUZIDO. Quando
  // carouselMakesSense e falso, CREATIVE_SLOT_POOL troca todo slot
  // "Carrossel" por "Imagem Feed (4:5)" e nenhum criativo de carrossel chega
  // a existir — mas `input.mediaFormat` continua "carousel"/"mixed", entao a
  // regra exigia 2+ midias pra um carrossel que nao foi gerado.
  //
  // Agora o formato vem do que saiu de verdade. Nao e afrouxar a regra: se o
  // gerador PRODUZIU carrossel, ela continua valendo igual. O downgrade e
  // registrado em log, porque o usuario pediu carrossel e nao vai receber um
  // — isso precisa ficar visivel, nao sumir.
  const formatoPedido = input.mediaFormat || ((input.realImages?.length || 0) > 1 ? "carousel" : input.mediaFormat);
  const { formato: formatoAuditado, downgradeDeCarrossel } = formatoDeMidiaParaAuditoria(
    formatoPedido,
    Array.isArray(parsedForQualityGate) ? parsedForQualityGate : [],
  );
  if (downgradeDeCarrossel) {
    log.warn("ai", "Carrossel pedido mas nao gerado — regra de midia de carrossel nao se aplica a esta campanha", {
      projectId: input.projectId,
      formatoPedido,
      midiasReais: input.realImages?.length || 0,
    });
  }

  const postGenerationGate = evaluateCampaignQualityGates({
    ...input,
    action: "generate",
    mediaFormat: formatoAuditado,
    creatives: Array.isArray(parsedForQualityGate) ? parsedForQualityGate : [],
    creativesCount: Array.isArray(parsedForQualityGate) ? parsedForQualityGate.length : 0,
    mediaUrls: input.realImages || [],
    hasImages: (input.realImages?.length || 0) > 0,
    factValidationStatus: factValidation.status,
    adSets: adSets,
  }, clientProfile, { name: input.name });
  if (postGenerationGate.status === "blocked") {
    const blocking = postGenerationGate.blockedGates
      .flatMap((gate) => gate.blockingIssues)
      .slice(0, 6)
      .map((issue) => `${issue.field}: ${issue.reason}`)
      .join("; ");
    log.error("ai", "QUALITY_GATE_CONFLICT — campanha bloqueada antes de salvar", {
      projectId: input.projectId,
      campaignName: input.name,
      blocking,
    });
    throw new Error(`QUALITY_GATE_CONFLICT: criativos insuficientes para salvar campanha. ${blocking}`);
  }

  try {
    const responseObj = aiResponse ? JSON.parse(aiResponse) : {};
    // Metricas estimadas implausiveis (ex.: CPC maior que o CPL) nao sao gravadas.
    // Numeros de uma fonte so: benchmark da plataforma (TikTok tem o proprio), CPC = CPM / (10 x CTR), mesmo CPL no
    // resumo e na projecao, plano semanal somando exatamente o orcamento.
    if (responseObj?.metrics) {
      const benchBase = resolveNicheBenchmarks((clientProfile as any)?.niche || "");
      responseObj.metrics = reconciliarMetricas(responseObj.metrics, {
        plataforma: input.platform,
        benchmark: benchmarkDaPlataforma(benchBase, input.platform),
        orcamentoTotal: Number(requestedBudget) || Number(input.budget) || 0,
        objetivo: input.objective,
      });
      try {
        const plano = JSON.parse(executionPlan || "[]");
        const semanas = planoSemanalDeOrcamento(Number(requestedBudget) || Number(input.budget) || 0, input.duration);
        if (Array.isArray(plano) && plano.length > 0 && plano.length === semanas.length) {
          executionPlan = JSON.stringify(plano.map((it: any, i: number) => ({ ...it, budget: brl(semanas[i].valor) })));
        }
      } catch { /* plano ilegivel: mantem como veio */ }
    }
    const saneadas = responseObj?.metrics ? sanearMetricas(responseObj.metrics) : null;
    if (saneadas?.avisos.length) log.warn("ai", "Metricas estimadas implausiveis descartadas", { projectId: input.projectId, avisos: saneadas.avisos });
    aiResponse = JSON.stringify({
      ...responseObj,
      ...(saneadas ? { metrics: saneadas.metrics, ...(saneadas.avisos.length ? { avisosDeMetrica: saneadas.avisos } : {}) } : {}),
      factValidation,
      postGenerationQualityGate: postGenerationGate,
      budgetViability,
      budgetPlan,
      ...(criativosDescartadosNaGeracao.length ? { criativosDescartados: criativosDescartadosNaGeracao } : {}),
      campaignFacts: {
        ...campaignFacts,
      },
    });
  } catch {
    aiResponse = JSON.stringify({ factValidation });
  }

  input.onEtapa?.("salvando");
  const campaign = await db.createCampaign({
    projectId: input.projectId,
    name: input.name,
    objective: input.objective as any,
    platform: input.platform,
    suggestedBudgetDaily: budgetDaily,
    suggestedBudgetMonthly: requestedBudget,
    durationDays: input.duration,
    strategy,
    adSets,
    creatives,
    conversionFunnel,
    executionPlan,
    aiPromptUsed: prompt.slice(0, 500),
    aiResponse,
    status: "draft",
  });

  log.info("ai", "generateCampaign done", { campaignId: (campaign as any).id });

  // ── Fine-tuning dataset — captura não-bloqueante da geração já aprovada
  // pelo Fact Guard (factValidation.status === "passed" nesse ponto, senão
  // a função já teria lançado FACT_CONFLICT acima e nunca chegaria aqui).
  // Apenas registra o exemplo como candidato (status "generated"); NUNCA
  // aprova/usa para treino sozinho, e uma falha aqui nunca afeta a resposta
  // desta função. Ver server/fineTuningService.ts.
  setImmediate(async () => {
    try {
      const { captureExample } = await import("./fineTuningService");
      await captureExample({
        projectId: input.projectId,
        campaignId: (campaign as any).id,
        segment: resolvedSegment,
        taskType: "campaign_creatives",
        inputContext: {
          objective: input.objective,
          platform: input.platform,
          niche: (clientProfile as any)?.niche,
          extraContext: input.extraContext,
        },
        originalOutput: creatives,
        modelSource: getCopyEngine(),
      });
    } catch (e: any) {
      log.warn("fine-tuning", "captureExample falhou (não crítico)", { error: e?.message?.slice(0, 200) });
    }
  });

  // ── Score ML automático — roda em background sem bloquear resposta ────────
  setImmediate(async () => {
    try {
      const { calculateScore, buildMLFeatures } = await import("./campaignIntelligenceEngine");
      const { getPool: _getPool } = await import("./db");
      const pool = await _getPool();
      if (!pool || !campaign) return;

      const campaignId  = (campaign as any).id;
      const userId      = (campaign as any).userId;
      const projectId   = input.projectId;

      let aiResp: any = {};
      let creativesArr: any[] = [];
      try { aiResp       = JSON.parse((campaign as any).aiResponse || "{}"); } catch {}
      try { creativesArr = JSON.parse((campaign as any).creatives  || "[]"); } catch {}

      const niche = normalizeLearningNiche((clientProfile as any)?.niche || aiResp?.niche || "geral");

      const context: any = {
        userId, projectId, campaignId,
        platform:   input.platform   || "meta",
        objective:  input.objective  || "traffic",
        niche,
        segment:    input.segment    || "",           // ← segmento módulo 4
        productName:    (clientProfile as any)?.productName    || "",
        productService: sanitizeService((clientProfile as any)?.productService) || "",
        city:           (clientProfile as any)?.city           || "",
        budget:     input.budget     || 0,
        duration:   input.duration   || 30,
        creatives:  creativesArr.map((cr: any) => ({
          type:     cr.type || cr.format || "image",
          headline: cr.headline || "",
          hook:     cr.hook     || "",
          copy:     cr.copy     || "",
          angle:    cr.angle    || "",
          formats:  cr.formats  || [],
        })),
        targeting: aiResp?.targeting || {},
        strategy:  aiResp?.strategy  || {},
      };

      const m = aiResp?.metrics || {};
      const metrics: any = {
        impressions: 0, clicks: 0, spend: 0, roas: 0, conversions: 0, leads: 0,
        // numeroDaMetrica le "R$ 1,20" como 1,2 (antes a virgula sumia e virava 120).
        ctr: numeroDaMetrica(m.estimatedCTR) ?? 2.5,
        cpc: numeroDaMetrica(m.estimatedCPC) ?? 0.80,
        cpm: numeroDaMetrica(m.estimatedCPM) ?? 15,
      };

      const score    = calculateScore(context, metrics);
      // buildMLFeatures requer WinnerParameters, não CampaignMetrics
      // extractWinnerParameters constrói os parâmetros corretos
      const { extractWinnerParameters } = await import("./campaignIntelligenceEngine");
      const winnerParams = extractWinnerParameters(context as any, score, metrics);
      const features = buildMLFeatures(context as any, winnerParams as any, score);

      // Upsert em campaign_scores
      // Se userId não veio do projeto, busca diretamente pelo projectId
      let effectiveUserId = userId;
      if (!effectiveUserId && projectId && pool) {
        const pRow = await pool.query(`SELECT "userId" FROM projects WHERE id = $1 LIMIT 1`, [projectId]).catch(() => null);
        effectiveUserId = pRow?.rows?.[0]?.userId || null;
      }
      if (!effectiveUserId || !projectId) {
        log.warn("intelligence", "Score automático pulado — userId ou projectId nulo", { campaignId, userId: effectiveUserId, projectId });
        return;
      }
      // effectiveUserId disponível para uso no INSERT abaixo
      await pool.query(`DELETE FROM campaign_scores WHERE campaign_id = $1`, [campaignId]).catch(() => {});
      await pool.query(`
        INSERT INTO campaign_scores (
          campaign_id, user_id, project_id, score_total,
          score_ctr, score_cpc, score_cpm, score_roas,
          score_creative, score_consistency, score_scalability,
          platform, objective, niche,
          metric_impressions, metric_clicks, metric_ctr, metric_cpc,
          metric_cpm, metric_spend, metric_roas,
          is_winner, statistical_conf, volume_weight,
          is_false_winner, false_winner_reason,
          score_explanation, key_insights, engine_version
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29)
ON CONFLICT DO NOTHING`,
        [
          campaignId, effectiveUserId, projectId, score.total,
          score.ctr ?? 0, score.cpc ?? 0, score.cpm ?? 0, score.roas ?? 0,
          score.creative ?? 0, score.consistency ?? 0, score.scalability ?? 0,
          context.platform, context.objective, niche,
          0, 0, metrics.ctr, metrics.cpc, metrics.cpm, 0, 0,
          (!score.isFalseWinner && score.total >= 70) ? 1 : 0,
          score.statisticalConf ?? 0, score.volumeWeight ?? 0,
          score.isFalseWinner ? 1 : 0, score.falseWinnerReason || null,
          score.explanation || "", JSON.stringify(score.keyInsights || []), "2.0",
        ]
      );

      // Extrai estratégia/hook/ângulo do aiResponse para treinar o ML
      let featureStrategyType  = "geral";
      let featureHookType      = "generico";
      let featureAngle         = "neutro";
      let featureCopyStructure = "mixed";
      let featureHasPersonas   = 0;
      let featureHasMarketData = 0;
      try {
        const aiR = JSON.parse((campaign as any).aiResponse || "{}");
        // Estratégia: primeira palavra da audienceConsciousness
        if (aiR.audienceConsciousness) featureStrategyType = String(aiR.audienceConsciousness).split("_")[0];
        // Hook: tipo do primeiro hook gerado
        const firstHook = JSON.parse((campaign as any).hooks || "[]")?.[0];
        if (firstHook?.type) featureHookType = String(firstHook.type).slice(0, 30);
        // Ângulo: tipo do primeiro angle
        const firstAngle = aiR.angles?.[0];
        if (firstAngle?.type) featureAngle = String(firstAngle.type).slice(0, 30);
        // Estrutura de copy
        if (aiR.copyStructure) featureCopyStructure = String(aiR.copyStructure).slice(0, 20);
        // Personas e dados de mercado
        const profile = await db.getClientProfile(context.projectId).catch(() => null);
        featureHasPersonas   = (profile as any)?.personas ? 1 : 0;
        featureHasMarketData = aiR.audienceConsciousness ? 1 : 0;
      } catch { /* não crítico */ }

      // Upsert em ml_dataset — colunas individuais (schema real da tabela)
      await pool.query(`DELETE FROM ml_dataset WHERE campaign_id = $1`, [campaignId]).catch(() => {});
      await pool.query(`
        INSERT INTO ml_dataset (
          campaign_id, feature_platform, feature_objective, feature_niche,
          feature_ad_format, feature_budget_range, feature_duration,
          feature_has_video, feature_has_carousel,
          feature_used_urgency, feature_used_social_proof,
          feature_copy_type, feature_creative_type,
          feature_statistical_conf, feature_volume_weight, feature_is_false_winner,
          feature_copy_engine,
          feature_strategy_type, feature_hook_type, feature_angle,
          feature_copy_structure, feature_has_personas, feature_has_market_data,
          label_score, label_ctr, label_cpc, label_roas,
          label_is_winner, label_success_probability, split_group
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30)
ON CONFLICT DO NOTHING`,
        [
          campaignId,
          (features as any).feature_platform     || context.platform,
          (features as any).feature_objective    || context.objective,
          (features as any).feature_niche        || niche,
          (features as any).feature_ad_format    || "image",
          (features as any).feature_budget_range || "low",
          (features as any).feature_duration     || "medium",
          (features as any).feature_has_video    ?? 0,
          (features as any).feature_has_carousel ?? 0,
          (features as any).feature_used_urgency ?? 0,
          (features as any).feature_used_social_proof ?? 0,
          (features as any).feature_copy_type    || "curta_direta",
          (features as any).feature_creative_type || "imagem_produto",
          score.statisticalConf ?? 0,
          score.volumeWeight    ?? 0,
          score.isFalseWinner ? 1 : 0,
          getCopyEngine(),
          featureStrategyType, featureHookType, featureAngle,
          featureCopyStructure, featureHasPersonas, featureHasMarketData,
          score.total,
          metrics.ctr, metrics.cpc, metrics.roas ?? 0,
          (!score.isFalseWinner && score.total >= 70) ? 1 : 0,
          0,
          Math.random() < 0.8 ? "train" : "test",
        ]
      );

      log.info("intelligence", "Score ML calculado automaticamente", {
        campaignId, score: score.total, niche, platform: context.platform,
      });
    } catch (e: any) {
      log.warn("intelligence", "Score automático falhou (não crítico)", {
        error: e.message?.slice(0, 100),
      });
    }
  });

  // PR2: devolve nicho estruturado junto com a campanha. Callers
  // existentes (adminIntelligenceRouter.updateLearning) usam derivados
  // desses campos em vez de cair em niche='geral'. saveCampaignToDb
  // ignora silenciosamente chaves extras (forward-compatible).
  return {
    ...campaign,
    niche: derivedNiche,
    nicheLabel,
  };
}

// ── generateCampaignPart — regenera apenas uma parte da campanha ────────────

// ── Motor de Copy por Nicho — ângulos, personas e regras específicas ──────────
function getNicheContext(niche: string, product: string): {
  hooksGuide: string;
  copiesGuide: string;
  segmentGuide: string;
} {
  const n = (niche + " " + product).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  // IMÓVEIS
  if (n.match(/imov|imobil|aparta|loft|studio|empreend|constru.*resid/)) return {
    hooksGuide: `ÂNGULOS OBRIGATÓRIOS para imóveis (escolha os mais relevantes):
- ROI/Airbnb: "esse loft pode se pagar sozinho com locação por temporada"
- Escassez real: "últimas X unidades com ticket abaixo de R$ Y"
- Contra-intuitivo: "por que investidores de BC estão comprando em Itajaí agora"
- Valorização: "X% de valorização nos últimos 24 meses nessa região"
NUNCA USE: "realize o sonho da casa própria" | "venha morar bem" | "qualidade de vida"
REGRA: max 12 palavras, começa com tensão ou curiosidade, nunca com nome da empresa`,
    copiesGuide: `3 PERSONAS OBRIGATÓRIAS:
1. INVESTIDOR: foco em ROI, Airbnb, renda passiva, valorização — use números concretos
2. COMPRADOR FINAL: lifestyle, localização, diferencial do produto
3. REMARKETING: urgência + prova social ("X famílias já garantiram") + CTA WhatsApp direto
NUNCA USE clichês de construtora. CTA de BOF = sempre WhatsApp.`,
    segmentGuide: `4 PÚBLICOS ESPECÍFICOS:
1. TOF Investidor: interesses "FII", "Airbnb host", "renda passiva", "independência financeira" — idade 28-55
2. TOF Comprador: interesses "decoração", "Beach lifestyle", "segunda residência" + comportamento viagem frequente
3. BOF Remarketing 7 dias: visitantes site + engajados vídeo + salvaram post → objective=MESSAGES→WhatsApp
4. SCALE Lookalike 1-3%: baseado em leads qualificados após validação`
  };

  // EDUCAÇÃO / CURSOS / INFOPRODUTOS
  if (n.match(/educa|curso|escola|ensino|infoprod|capacit|treinament|mentoria|coach/)) return {
    hooksGuide: `ÂNGULOS OBRIGATÓRIOS para educação:
- Transformação: "de X para Y em Z semanas — a história real de [persona]"
- Mercado: "essa habilidade triplicou o salário de X pessoas em 2024"
- Urgência: "vagas encerram em 72h — próxima turma só em 6 meses"
- Dor: "você ainda aceita ser mal pago por não ter essa certificação?"
- Prova social: "X alunos formados — Y% empregados em 30 dias"
NUNCA USE: "invista no seu futuro" | "o conhecimento é o melhor investimento"`,
    copiesGuide: `3 PERSONAS:
1. ASPIRANTE: quer mudar de carreira — foco em possibilidade e transformação real
2. PROFISSIONAL: quer crescer/aumentar salário — foco em ROI da educação e mercado
3. RETARGETING: já pesquisou, precisa de nudge — use urgência + garantia + prova social
CTA principal: "Garantir vaga" / "Começar agora" / "Teste grátis 7 dias"`,
    segmentGuide: `4 PÚBLICOS:
1. TOF: interesses na área do curso + cargo/profissão relacionada
2. MOF: visitantes da página de vendas (3-7 dias) + engajados com conteúdo
3. BOF Remarketing: abandonaram checkout (1-3 dias) → urgência máxima
4. SCALE: Lookalike de alunos convertidos`
  };

  // SAÚDE / CLÍNICA / ESTÉTICA / BELEZA
  if (n.match(/saude|medic|clinica|estetica|beleza|dermato|nutri|psicolog|odont|ortoped|fisio/)) return {
    hooksGuide: `ÂNGULOS OBRIGATÓRIOS para saúde/estética:
- Resultado específico: "X pacientes eliminaram [problema] sem cirurgia"
- Dor específica: "você já tentou de tudo e [problema] continua?"
- Credibilidade: "protocolo usado por X clínicas — agora disponível aqui"
- Urgência sazonal: "prepare [área do corpo] para [verão/evento]"
NUNCA USE: "cuide da sua saúde" | "você merece se sentir bem" | "qualidade de vida"`,
    copiesGuide: `3 PERSONAS:
1. PACIENTE COM DOR AGUDA: quer solução rápida — foco em resultado e prazo
2. PACIENTE ESTÉTICO: vaidade/autoestima — foco em transformação visual e confiança
3. RETARGETING: já pesquisou — use prova social (fotos reais, depoimentos) + avaliação gratuita
CTA: "Agendar avaliação gratuita" / "WhatsApp" — nunca "Comprar"`,
    segmentGuide: `4 PÚBLICOS:
1. TOF: interesses em saúde/beleza + comportamentos de busca por tratamentos específicos
2. MOF: engajados com conteúdo educativo sobre o problema
3. BOF: visitantes (raio 5-15km da clínica) → geo-targeting obrigatório
4. SCALE: Lookalike de pacientes + exclusão de clientes atuais`
  };

  // FITNESS / ACADEMIA / PERSONAL
  if (n.match(/academia|fitness|treino|esporte|muscula|crossfit|personal|pilates|yoga|emagre/)) return {
    hooksGuide: `ÂNGULOS OBRIGATÓRIOS para fitness:
- Resultado específico: "X kg em Y semanas — protocolo real, sem milagre"
- Identidade: "de sedentário total a completar minha primeira corrida de 5km"
- Anti-clichê: "academia não resolve. descubra o que realmente funciona para [biotipo]"
- Praticidade: "X minutos por dia — sem dieta radical, sem sofrimento"
NUNCA USE: "transforme seu corpo" | "comece hoje" | "você consegue"`,
    copiesGuide: `3 PERSONAS:
1. INICIANTE: nunca treinou ou tem vergonha — foco em acolhimento + resultado possível
2. RETORNANTE: já tentou e desistiu — foco em o que será diferente dessa vez
3. AVANÇADO: quer resultado específico (hipertrofia/emagrecer X kg) — foco em método
CTA: "Aula experimental grátis" / "Avaliação física gratuita"`,
    segmentGuide: `4 PÚBLICOS:
1. TOF: interesses saúde + comportamento sedentário + faixa 25-45 anos
2. MOF: engajados com vídeos de treino + visitantes do site
3. BOF: iniciaram cadastro mas não finalizaram (remarketing 2-5 dias)
4. LOCAL: geo-targeting raio 3-8km da unidade`
  };

  // E-COMMERCE / LOJA / VAREJO / MODA
  if (n.match(/ecomm|loja|varejo|moda|produto|roupa|acessor|joias|calcado|cosmet/)) return {
    hooksGuide: `ÂNGULOS OBRIGATÓRIOS para e-commerce:
- Escassez real: "últimas X unidades — sem previsão de reposição"
- Prova social: "X avaliações ⭐⭐⭐⭐⭐ — veja o que estão falando"
- Oferta temporal: "frete grátis só até meia-noite de hoje"
- Visual: "o produto que esgotou 3 vezes esse mês — chegou de volta"
NUNCA USE: "produtos de qualidade" | "os melhores preços" | "compre agora"`,
    copiesGuide: `3 PERSONAS:
1. DESCOBERTA: nunca comprou — foco em proposta única + prova social + garantia
2. CARRINHO ABANDONADO: remarketing agressivo com desconto ou frete grátis
3. CLIENTE RECORRENTE: upsell/cross-sell — "clientes que compraram X também adoram Y"
CTA: "Aproveitar oferta" / "Comprar agora" / "Ver coleção completa"`,
    segmentGuide: `4 PÚBLICOS:
1. TOF: interesses na categoria + comportamento de compra online
2. MOF: visitaram produto mas não compraram (1-3 dias)
3. BOF Abandono de Carrinho: (24h) urgência máxima com oferta
4. SCALE: Lookalike de compradores — excluir clientes dos últimos 60 dias`
  };

  // FINANCEIRO / INVESTIMENTO / FINTECH
  if (n.match(/financ|invest|banco|credit|seguro|previdenc|consorcio|emprestim|fintech/)) return {
    hooksGuide: `ÂNGULOS OBRIGATÓRIOS para finanças:
- Medo de perder: "seu dinheiro na poupança perde para a inflação todo mês"
- Simplicidade: "comece a investir com R$ 50 — sem precisar entender de economia"
- Resultado concreto: "como X pessoas chegaram a R$ Y investindo R$ Z/mês"
- Urgência regulatória: "essa janela de oportunidade fecha em [data]"
NUNCA USE: "invista no seu futuro" | "faça seu dinheiro trabalhar" | "segurança financeira"`,
    copiesGuide: `3 PERSONAS:
1. DESINFORMADO: nunca investiu — foco em simplicidade + segurança + passo a passo
2. INSATISFEITO COM BANCO: mal atendido — foco em comparação + vantagens concretas
3. AVANÇADO: busca diversificação — foco em diferenciais técnicos + rentabilidade
CTA: "Simular gratuitamente" / "Abrir conta em 5 min" / "Falar com consultor"`,
    segmentGuide: `4 PÚBLICOS:
1. TOF: interesses finanças pessoais + comportamento uso de app bancário
2. MOF: buscou por termos financeiros específicos (retargeting pixel)
3. BOF: acessou página de abertura de conta mas não finalizou
4. B2B: cargo financeiro/RH para produtos corporativos`
  };

  // ALIMENTAÇÃO / RESTAURANTE / DELIVERY
  if (n.match(/restaur|aliment|comida|food|lanche|pizza|sushi|padaria|cafe|deliver|culin|doce|brigadeiro|sobremesa|confeit|bolo|salgado/)) return {
    hooksGuide: `ÂNGULOS OBRIGATÓRIOS para alimentação:
- Sensorial: descreva a experiência — cheiro, textura, sabor específico
- Conveniência: "X minutos da nossa cozinha até a sua mesa"
- Ocasião: "o jantar que vai fazer ela pedir bis"
- Escassez por horário: "prato disponível só às sextas — reserve o seu"
NUNCA USE: "o melhor da cidade" | "sabor incomparável" | "venha nos visitar"`,
    copiesGuide: `3 PERSONAS:
1. IMPULSO/FOME AGUDA: decisão rápida — copy curta, visual forte, CTA imediato
2. PLANEJADOR: busca para evento/ocasião especial — foco em experiência e reserva
3. FREQUENTE: fidelização — programa de pontos, vantagens exclusivas
CTA: "Pedir agora" / "Ver cardápio" / "Reservar mesa no WhatsApp"`,
    segmentGuide: `4 PÚBLICOS:
1. LOCAL: geo-targeting raio 3-10km obrigatório + horários de pico (11h-13h, 18h-21h)
2. OCASIONAL: interesses gastronomia + comportamento delivery + renda média+
3. EVENTO: datas comemorativas — segmentação por aniversário/relacionamento
4. RETARGETING: visitou cardápio online mas não pediu (24-48h)`
  };

  // JURÍDICO / ADVOCACIA
  if (n.match(/advoca|juridic|direito|advogad|tributar|trabalhis|previdenciar/)) return {
    hooksGuide: `ÂNGULOS OBRIGATÓRIOS para jurídico:
- Direito desconhecido: "você sabia que tem direito a X e nunca cobrou?"
- Urgência legal: "prazo de X anos para entrar com esse processo — verifique o seu"
- Prova social: "X casos ganhos em [área] — veja os resultados reais"
- Acessibilidade: "consulta gratuita — sem surpresas no honorário depois"
NUNCA USE: "defenda seus direitos" | "justiça para todos" | "advogado de confiança"`,
    copiesGuide: `3 PERSONAS:
1. PESSOA FÍSICA: problema pontual e urgente — foco em solução rápida + consulta grátis
2. EMPRESA: necessidade recorrente (trabalhista/tributário) — foco em prevenção e custo
3. RETARGETING: pesquisou pelo problema — prova social + facilidade de contato
CTA: "Consulta gratuita" / "WhatsApp agora" / "Analisar meu caso"`,
    segmentGuide: `4 PÚBLICOS:
1. PF: comportamentos de busca por termos jurídicos específicos da área
2. B2B Empresa: cargo RH/financeiro/diretor + tamanho empresa 10-500 funcionários
3. RETARGETING: visitou página de área específica (3-7 dias)
4. LOOKALIKE: baseado em clientes convertidos por área do direito`
  };

  // PET / ANIMAIS
  if (n.match(/pet|animal|cachorro|gato|veterinar|petshop|racao|banho.*tosa/)) return {
    hooksGuide: `ÂNGULOS OBRIGATÓRIOS para pet:
- Amor incondicional: "o que seu pet sente quando você sai e como resolver"
- Saúde urgente: "X sintomas que parecem normais mas precisam de atenção veterinária"
- Culpa/solução: "você trabalha o dia todo — ele merece isso quando você chega"
- Produto: "por que X tutores trocaram a ração e nunca voltaram atrás"
NUNCA USE: "seu pet merece o melhor" | "amor em cada produto"`,
    copiesGuide: `3 PERSONAS:
1. TUTOR NOVO: primeiro pet — foco em orientação, segurança e praticidade
2. TUTOR EXPERIENTE: busca qualidade e saúde — foco em ingredientes, benefícios
3. TUTOR CULPADO: ausente por trabalho — foco em compensação afetiva + comodidade
CTA: "Agendar banho e tosa" / "Ver produtos" / "Consulta veterinária"`,
    segmentGuide: `4 PÚBLICOS:
1. LOCAL: donos de animais (comportamento Facebook) + geo-targeting para serviços físicos
2. RAÇA: interesses em raças específicas para produtos segmentados
3. PREMIUM: tutores de rações premium — renda média+ + interesses em saúde animal
4. RETARGETING: visitou produto/serviço mas não converteu (2-5 dias)`
  };

  // TECNOLOGIA / SAAS / B2B
  if (n.match(/tecnolog|software|saas|app|b2b|automac|sistema|plataforma|startup/)) return {
    hooksGuide: `ÂNGULOS OBRIGATÓRIOS para tech/SaaS:
- ROI direto: "X horas economizadas por semana — quanto vale o seu tempo?"
- Dor operacional: "sua equipe ainda faz isso manualmente em 2025?"
- Comparação: "de X planilhas para 1 dashboard — em menos de 48h"
- Prova social B2B: "X empresas do setor Y já automatizaram esse processo"
NUNCA USE: "solução completa" | "tecnologia de ponta" | "plataforma robusta"`,
    copiesGuide: `3 PERSONAS:
1. DECISOR (CEO/gestor): vê custo/ROI — foco em economia, payback e risco zero
2. USUÁRIO FINAL (operacional): vê produtividade — foco em facilidade e tempo ganho
3. RETARGETING pós-trial: não converteu — foco em remoção de objeções + caso de sucesso
CTA: "Testar 14 dias grátis" / "Agendar demo" / "Ver planos e preços"`,
    segmentGuide: `4 PÚBLICOS:
1. B2B Decisor: cargo CEO/diretor/gerente + tamanho empresa 10-500 + setor específico
2. B2B Usuário: cargo operacional + interesses em ferramentas de produtividade
3. RETARGETING: trial iniciado mas não converteu (3-7 dias) → case de sucesso
4. COMPETIDOR: usuários de ferramentas concorrentes (comportamento/interesse)`
  };

  // TURISMO / VIAGEM / HOSPEDAGEM
  if (n.match(/turismo|viagem|hotel|pousada|travel|hospedagem|resort|pacote/)) return {
    hooksGuide: `ÂNGULOS OBRIGATÓRIOS para turismo:
- Sonho com urgência: "aquela viagem que você adiou — X% mais barata essa semana"
- FOMO: "X pessoas já reservaram — X vagas restantes para essa data"
- Visual/sensorial: "acorde com essa vista todo dia por X dias"
- Ocasião: "feriado de X — o que sua família vai lembrar daqui a 10 anos"
NUNCA USE: "realize o sonho da viagem" | "experiências inesquecíveis" | "conheça lugares incríveis"`,
    copiesGuide: `3 PERSONAS:
1. CASAL/LUA DE MEL: foco em romance, exclusividade e momentos únicos
2. FAMÍLIA: foco em segurança, diversão para crianças e comodidade
3. VIAJANTE SOLO/AVENTURA: foco em liberdade, experiência autêntica e networking
CTA: "Reservar agora" / "Ver disponibilidade" / "Montar meu pacote"`,
    segmentGuide: `4 PÚBLICOS:
1. INTERESSE: viajou nos últimos 6 meses + interesses no destino específico
2. OCASIÃO: datas comemorativas + comportamento viagem em casal/família
3. GEO: cidades distantes do destino (viagem de longa distância)
4. RETARGETING: visitou página de destino/pacote (1-5 dias) → urgência de datas`
  };

  // CONSTRUÇÃO / REFORMA / ARQUITETURA
  if (n.match(/construc|reforma|arquitet|engenharia|piso|revestimento|marcenaria|decorac/)) return {
    hooksGuide: `ÂNGULOS OBRIGATÓRIOS para construção/reforma:
- Resultado visual: "como ficou essa cozinha depois de 15 dias de reforma"
- Dor do processo: "quanto você perdeu por contratar a empresa errada? calcule"
- Garantia: "X anos de garantia por escrito — o que a concorrência tem medo de assinar"
- Investimento: "cada R$ 1 investido em reforma valoriza R$ X no imóvel"
NUNCA USE: "qualidade e preço justo" | "atendimento personalizado" | "sua satisfação é nossa meta"`,
    copiesGuide: `3 PERSONAS:
1. PROPRIETÁRIO DE IMÓVEL: quer valorizar para vender/alugar — foco em ROI da reforma
2. NOVO COMPRADOR: quer adaptar o imóvel — foco em prazo, custo e resultado final
3. EMPRESA/CONDOMÍNIO: manutenção recorrente — foco em confiabilidade e contrato
CTA: "Solicitar orçamento gratuito" / "Ver portfólio completo" / "WhatsApp agora"`,
    segmentGuide: `4 PÚBLICOS:
1. PROPRIETÁRIO: interesses decoração/reforma + comportamento novo endereço recente
2. ALTO PADRÃO: renda presumida alta + interesses em arquitetura e design de interiores
3. RETARGETING: visitou portfólio ou pediu orçamento mas não fechou (3-10 dias)
4. B2B: administradores de condomínio + síndicos (cargo/grupo Facebook)`
  };

  // GENÉRICO — funciona para qualquer nicho sem personalização específica
  return {
    hooksGuide: `REGRAS UNIVERSAIS DE HOOK:
- Primeiros 3 segundos decidem tudo — comece com TENSÃO ou CURIOSIDADE
- Nunca comece com nome da empresa ou produto
- Use números reais, percentuais, prazos específicos
- Provoque emoção: medo de perder, curiosidade, choque, identificação
- Máximo 12 palavras por hook
EVITE: "conheça nossa empresa" | "somos especialistas" | "atendimento diferenciado"`,
    copiesGuide: `3 PERSONAS UNIVERSAIS:
1. TOF (público frio): educação + problema + solução — sem pressão de venda
2. MOF (consideração): benefícios concretos + prova social + diferencial
3. BOF (conversão): urgência real + garantia + CTA sem atrito
CTA deve ser específico: diga exatamente o que acontece ao clicar`,
    segmentGuide: `4 PÚBLICOS UNIVERSAIS:
1. TOF Interesse: público amplo por interesse no problema/nicho
2. MOF Engajado: interagiu com conteúdo/site
3. BOF Retargeting: visitou página chave (1-7 dias) — urgência
4. SCALE Lookalike 1-3%: baseado nos melhores conversores`
  };
}

export async function generateCampaignPart(input: {
  campaignId:   number;
  projectId:    number;
  part:         "creatives" | "adSets" | "hooks" | "abTests" | "copies";
  campaign:     any;
  extraContext?: string;
}) {
  const clientProfile  = await db.getClientProfile(input.projectId) as any;
  const competitors    = await db.getCompetitorsByProjectId(input.projectId);
  const allAds: any[]  = [];
  for (const comp of competitors) {
    const ads = await db.getScrapedAdsByCompetitor((comp as any).id);
    allAds.push(...ads.map((a: any) => ({ ...a, competitorName: (comp as any).name })));
  }

  const c          = input.campaign;
  const objective  = c.objective  || "leads";
  const platform   = c.platform   || "meta";
  // Total do periodo e diario aprovado (auditoria 23/11): o prompt dizia
  // "Budget mensal" com o total do periodo, e a IA dividia esse total entre
  // os conjuntos como se fosse diario ("R$ 42/dia" com R$ 6/dia aprovados).
  const periodoAprovado = totalDoPeriodoDaCampanha(c);
  const budget     = periodoAprovado?.total || c.suggestedBudgetMonthly || 1000;
  const orcamentoTexto = periodoAprovado
    ? `R$ ${periodoAprovado.diario}/dia aprovado (total do período R$ ${periodoAprovado.total} em ${periodoAprovado.dias} dias). Os conjuntos devem somar R$ ${periodoAprovado.diario}/dia.`
    : `R$ ${budget} no período`;
  const niche      = clientProfile?.niche      || "";
  const product    = clientProfile?.productService || "";
  const audience   = clientProfile?.targetAudience  || "";
  const pain       = clientProfile?.mainPain         || "";
  const uvp        = clientProfile?.uniqueValueProposition || "";

  // Campos de produto específico — aparecem em DESTAQUE no prompt
  const productName   = (clientProfile as any)?.productName          || "";
  const productPrice  = (clientProfile as any)?.productPrice         || "";
  const productDiffsRaw = (clientProfile as any)?.productDifferentials || "";
  const proofPointsRaw  = (clientProfile as any)?.productProofPoints   || "";
  const productDiffs  = isAbsenceAnswer(productDiffsRaw) ? "" : productDiffsRaw;
  const proofPoints   = isAbsenceAnswer(proofPointsRaw)  ? "" : proofPointsRaw;
  const preferredCTA  = (clientProfile as any)?.productCTA           || "";
  const copyStructure = (clientProfile as any)?.copyStructure        || "mixed";
  const companyName   = (clientProfile as any)?.companyName          || "";
  const city          = (clientProfile as any)?.city                 || "";
  const mainObjections= (clientProfile as any)?.mainObjections       || "";
  const transformation= (clientProfile as any)?.desiredTransformation|| "";
  const averageTicket = (clientProfile as any)?.averageTicket        || "";
  const topCtas    = [...new Set(allAds.map((a: any) => a.cta).filter(Boolean))].slice(0, 3).join(", ");
  // Motor de copy por nicho — guias específicos por segmento
  const nicheCtx = getNicheContext(niche, product);

  const partPrompts: Record<string, string> = {
    creatives: `
Você é um especialista em criativos de alta performance para ${platform === "both" ? "Meta Ads + Google Ads" : platform === "meta" ? "Meta Ads" : "Google Ads"}.

⚡ PRODUTO/EMPRESA - ANCORA PRINCIPAL (use em todos os criativos):
- Empresa: ${companyName || "—"}
- Produto: ${productName || product}${productName ? " <- USE ESTE NOME EXATO" : ""}
${productPrice ? "- Preço: " + productPrice + " <- mencione" : ""}
${productDiffs ? "- DIFERENCIAIS: " + productDiffs : ""}
${proofPoints ? "- PROVAS SOCIAIS: " + proofPoints : ""}
${preferredCTA ? "- CTA PREFERIDO: \"" + preferredCTA + "\"" : ""}
${city ? "- Cidade: " + city : ""}
${transformation ? "- Transformação: " + transformation : ""}
${mainObjections ? "- Objeções: " + mainObjections : ""}

Campanha: ${c.name}
Objetivo: ${objective}
Nicho: ${niche}
Público: ${audience}
Dor principal: ${pain}
Proposta de valor: ${uvp}
CTAs dos concorrentes: ${topCtas || "Saiba Mais, Falar no WhatsApp"}
Anúncios coletados: ${allAds.length}
${input.extraContext ? `\\nContexto adicional: ${input.extraContext}` : ""}

Gere 5 criativos NOVOS e DIFERENTES dos anteriores. Responda SOMENTE em JSON:
{
  "INSTRUCAO_CRIATIVOS": "IMPORTANTE: O objetivo desta campanha e ${objective}. Para LEADS: copies focados em cadastro e conversa, CTA de baixo atrito; leads NAO significa oferta gratuita, so cite gratuidade, desconto, bonus, garantia ou prazo se estiver nos fatos verificados. Para SALES: copies focados em oferta, preco, urgencia, garantia, CTA de compra direta. NUNCA use placeholders como [problema], [resultado], [marca] — use textos REAIS baseados no nicho e perfil do cliente.",
  "creatives": [
    {
      "type": "testimonial|storytelling|authority|lead_magnet|social_proof|direct_offer",
      "format": "image|video|carousel|stories",
      "headline": "título persuasivo (máx 40 chars)",
      "copy": "texto principal 150-400 chars com quebras de linha — hook + diferencial + CTA",
      "cta": "botão de ação",
      "hook": "frase de gancho para os primeiros 3 segundos",
      "pain": "dor que este criativo endereça",
      "solution": "solução apresentada"
    }
  ]
}`,

    adSets: `
Você é um especialista em segmentação de públicos para ${platform === "both" ? "Meta Ads + Google Ads" : platform === "meta" ? "Meta Ads" : "Google Ads"}.

PRODUTO/EMPRESA:
- Empresa: ${companyName || "—"}
- Produto: ${productName || product}
${productDiffs ? "- Diferenciais: " + productDiffs : ""}
${city ? "- Localização: " + city : ""}
${averageTicket ? "- Ticket médio: R$ " + averageTicket : ""}

Campanha: ${c.name}
Objetivo: ${objective}
Nicho: ${niche}
Público-alvo: ${audience}
Orçamento: ${orcamentoTexto}
${input.extraContext ? `\nContexto adicional: ${input.extraContext}` : ""}

${nicheCtx.hooksGuide ? `\n\n${nicheCtx.hooksGuide}\n` : ""}

${false ? `
SEGMENTAÇÃO IMOBILIÁRIA — NUNCA use apenas "mercado imobiliário".
Crie públicos específicos com INTENÇÃO de compra/investimento:

Conjunto 1 — INVESTIDOR (TOF): interesses: "investimento imobiliário", "renda passiva", "Airbnb", "fundos imobiliários FII", "independência financeira"; idade 28-55; renda presumida alta
Conjunto 2 — COMPRADOR FINAL (TOF/MOF): interesses: "decoração de interiores", "arquitetura", "Beach lifestyle", "segunda residência"; comportamentos: "Pessoas que viajam frequentemente", "Engajados com conteúdo de imóveis"
Conjunto 3 — REMARKETING 7 DIAS (BOF): visitantes do site + engajados com vídeos + salvaram posts; objetivo MENSAGENS para WhatsApp
Conjunto 4 — LOOKALIKE 1-3% (SCALE): baseado em leads qualificados; budget de escala após validação

IMPORTANTE: Conjunto 3 deve ter objective=MESSAGES e CTA direto para WhatsApp.
` : ""}

${nicheCtx.segmentGuide}

Gere 4 conjuntos com segmentações detalhadas e estratégicas. Responda SOMENTE em JSON:
{
  "adSets": [
    {
      "name": "nome do conjunto",
      "audience": "descrição DETALHADA: idade exata, interesses específicos, comportamentos, exclusões",
      "budget": "R$ X/dia (Y% do total)",
      "objective": "objetivo específico: AWARENESS|TRAFFIC|ENGAGEMENT|LEADS|MESSAGES|CONVERSIONS",
      "funnelStage": "TOF|MOF|BOF|SCALE",
      "cta": "CTA principal: Saiba Mais|Enviar Mensagem|Baixar|Cadastre-se|Ver mais"
    }
  ]
}`,

    hooks: `
Você é um especialista em copy para Meta Ads focado em conversão.
Objetivo: gerar anúncios específicos e direcionados — NUNCA genérico.

Inputs da campanha:
Segmento: ${niche}
Objetivo: ${objective}
Situação do cliente: ${pain}
Desejo: ${transformation || uvp}
Oferta: ${product}${productPrice ? " — " + productPrice : ""}
Diferencial: ${productDiffs || uvp}
Prova: ${proofPoints || "não informada"}
Tom: direto e persuasivo, linguagem natural
${productName ? "Produto/Marca: \"" + productName + "\"\n" : ""}${companyName ? "Empresa: " + companyName + "\n" : ""}${city ? "Localidade: " + city + "\n" : ""}${preferredCTA ? "CTA preferido: \"" + preferredCTA + "\"\n" : ""}${input.extraContext ? "Contexto adicional: " + input.extraContext + "\n" : ""}

Regras OBRIGATÓRIAS:
- Usar situação real, desejo concreto, diferencial e prova
- Ser específico — evitar frases vagas como "mude sua vida" ou "transforme sua rotina"
- PROIBIDO: "não perca", "imperdível", "oportunidade única", "aproveite agora", "transforme sua vida"
- Linguagem natural — não pode parecer escrito por IA
- Máximo 12 palavras por hook
- Nunca começar com o nome da empresa

${nicheCtx.hooksGuide}

Gere exatamente:
- 3 hooks por tipo obrigatório (curiosidade, dor, oportunidade) + variações
- 2 copies curtas estruturadas
- 1 CTA direto (máx 5 palavras)

Responda SOMENTE em JSON:
{
  "hooks": [
    { "type": "curiosidade",  "text": "hook específico (máx 12 palavras)" },
    { "type": "dor",          "text": "hook de dor real do cliente (máx 12 palavras)" },
    { "type": "oportunidade", "text": "hook de oportunidade concreta (máx 12 palavras)" },
    { "type": "curiosidade",  "text": "variação 2 curiosidade" },
    { "type": "dor",          "text": "variação 2 dor" },
    { "type": "oportunidade", "text": "variação 2 oportunidade" }
  ],
  "shortCopies": [
    { "headline": "headline direto", "body": "situação → desejo → solução (2 linhas máx)", "cta": "CTA direto" },
    { "headline": "headline ângulo 2", "body": "foco diferente — prova ou diferencial", "cta": "CTA direto" }
  ],
  "primaryCTA": "CTA principal (máx 5 palavras)"
}`,

    abTests: `
Você é um especialista em testes A/B para campanhas de performance.

Campanha: ${c.name}
Objetivo: ${objective}
Nicho: ${niche}
Orçamento: ${orcamentoTexto}
${input.extraContext ? `\nContexto adicional: ${input.extraContext}` : ""}

Gere 6 hipóteses de teste A/B priorizadas por impacto. Responda SOMENTE em JSON:
{
  "abTests": [
    {
      "test": "hook|criativo|público|copy|cta|landing_page|formato|oferta",
      "hypothesis": "se mudarmos X, esperamos Y porque Z",
      "variationA": "controle (atual)",
      "variationB": "variação a testar",
      "metric": "CTR|CPL|CPA|ROAS|conversão",
      "priority": "alta|média|baixa",
      "estimatedImpact": "estimativa de melhoria"
    }
  ]
}`,

    copies: `
Você é um copywriter especialista em anúncios de alta conversão para o mercado brasileiro.

${productName ? `PRODUTO ANUNCIADO: "${productName}" — MENCIONE ESTE NOME nas copies
` : ""}${companyName ? `Empresa anunciante: ${companyName}
` : ""}Nicho: ${niche}
Produto/Serviço: ${product}
${productPrice ? `Preço/Oferta: ${productPrice} — mencione quando relevante
` : ""}${proofPoints ? `PROVAS SOCIAIS (USE ESTES NÚMEROS): ${proofPoints}
` : ""}${productDiffs ? `DIFERENCIAIS DO PRODUTO: ${productDiffs}
` : ""}Público-alvo: ${audience}
Dor principal: ${pain}
${transformation ? `Transformação desejada: ${transformation}
` : ""}${mainObjections ? `Objeções a quebrar: ${mainObjections}
` : ""}Proposta de valor: ${uvp}
Objetivo da campanha: ${objective}
${preferredCTA ? `CTA preferido: "${preferredCTA}"
` : ""}${averageTicket ? `Ticket médio: R$ ${averageTicket}
` : ""}${city ? `Localidade: ${city}
` : ""}${copyStructure !== "mixed" ? `\nESTRUTURA OBRIGATÓRIA: ${copyStructure} — use esta estrutura narrativa em TODOS os criativos
` : ""}${input.extraContext ? `\nContexto adicional: ${input.extraContext}` : ""}

${(niche||"").toLowerCase().includes("imob") || (niche||"").toLowerCase().includes("loft") || (niche||"").toLowerCase().includes("aparta") ? `
ESTRATÉGIA IMOBILIÁRIA — gere copies para 3 personas distintas:
1. INVESTIDOR: foco em ROI, Airbnb, valorização, renda passiva
2. COMPRADOR FINAL: foco em lifestyle, localização, diferencial do produto
3. REMARKETING: urgência, escassez, prova social ("X famílias já garantiram")

Regras de copy imobiliário:
- NUNCA use "realize seu sonho", "venha morar bem" ou "qualidade de vida"
- USE dados concretos: metragem, rendimento estimado, % valorização, número de unidades restantes
- Mencione WhatsApp como CTA principal (mercado imobiliário converte no WhatsApp)
- Para BOF: prova social + escassez real + facilitador de contato
` : `
Regras de copy:
- Primeira linha = continuação do hook (não repita o hook, continue a história)
- Segundo parágrafo = benefício concreto com prova
- Terceiro parágrafo = CTA claro e sem atrito
`}

${nicheCtx.copiesGuide}

Gere copies para 3 estágios do funil com linguagem humana e persuasiva. Responda SOMENTE em JSON:
{
  "copies": [
    {
      "funnelStage": "TOF|MOF|BOF",
      "format": "image|video|carousel",
      "primaryText": "texto principal do anúncio (máx 125 chars)",
      "headline": "título (máx 40 chars)",
      "description": "descrição secundária (máx 30 chars)",
      "cta": "botão de ação",
      "angle": "ângulo persuasivo usado"
    }
  ]
}`,
  };

  const prompt = partPrompts[input.part];
  if (!prompt) throw new Error(`Parte inválida: ${input.part}`);

  log.info("ai", `generateCampaignPart start`, { campaignId: input.campaignId, part: input.part });

  if (!shouldUseLLM("medium")) {
    log.info("ai", "generateCampaignPart: ecoMode — usando buildCampaignFromAds");
    return null; // caller vai usar motor híbrido
  }
  // ── Engine de copy selecionado pelo painel Admin ─────────────────────────
  const copyEngine = getCopyEngine();
  let raw: string;

  if (copyEngine === "groq") {
    log.info("ai", "✍️ Copy Engine: Groq/Llama 3.3 70B (admin)", { part: input.part });
    const groqRaw = await callGroqAPI(prompt, SYSTEM_MECPRO, 0.85).catch(() => null);
    if (groqRaw) {
      raw = groqRaw;
    } else {
      log.warn("ai", "Groq copy engine falhou — fallback Gemini");
      raw = await gemini(prompt, { temperature: 0.8, cacheAs: "campaign", cacheMeta: { niche: (input.campaign as any)?.niche, platform: (input.campaign as any)?.platform, objective: (input.campaign as any)?.objective, projectId: input.projectId } });
    }
  } else if (copyEngine === "ml_first") {
    log.info("ai", "✍️ Copy Engine: ML-First (admin)", { part: input.part });
    // ML-First: lê winner_patterns de AMBOS engines (Gemini + Groq) e injeta no system
    let mlWinnerContext = "";
    try {
      const { getPool } = await import("./db");
      const pool = await getPool();
      if (pool) {
        // Busca tops por engine — aprende separadamente o que cada um gerou de bom
        const winners = await pool.query(`
          SELECT
            d.feature_copy_engine,
            d.feature_strategy_type,
            d.feature_hook_type,
            d.feature_angle,
            d.feature_copy_structure,
            d.real_ctr,
            d.real_cpl,
            d.label_score,
            c.hooks,
            c.strategy
          FROM ml_dataset d
          JOIN campaigns c ON c.id = d.campaign_id
          WHERE d.label_is_winner = 1
          AND d.feature_niche = $1
          AND d.feature_platform = $2
          AND d.feature_copy_engine IN ('gemini', 'groq')
          AND COALESCE(d.label_score, 0) BETWEEN 1 AND 94.999
          AND (COALESCE(d.real_ctr, 0) > 0 OR COALESCE(d.label_ctr, 0) > 0 OR COALESCE(d.real_cpc, 0) > 0 OR COALESCE(d.label_cpc, 0) > 0)
          ORDER BY
            CASE WHEN d.real_ctr IS NOT NULL THEN 0 ELSE 1 END, -- dados reais primeiro
            d.real_ctr DESC NULLS LAST,
            d.label_score DESC
          LIMIT 8
        `, [normalizeLearningNiche((input.campaign as any)?.niche || "geral"), (input.campaign as any)?.platform || "meta"]).catch(() => null);

        if (winners?.rows?.length) {
          const byEngine: Record<string, any[]> = { gemini: [], groq: [] };
          for (const row of winners.rows) {
            const eng = row.feature_copy_engine || "gemini";
            if (byEngine[eng]) byEngine[eng].push(row);
          }

          const parts: string[] = [];
          if (byEngine.gemini.length) {
            const geminiLines = byEngine.gemini.slice(0,3)
              .map((r: any, i: number) => `[${i+1}] Score ${r.label_score} — ${String(r.strategy || "").slice(0, 80)}`)
              .join("\n");
            parts.push("WINNERS GEMINI (estrutura e compliance):\n" + geminiLines);
          }
          if (byEngine.groq.length) {
            const groqLines = byEngine.groq.slice(0,3)
              .map((r: any, i: number) => `[${i+1}] Score ${r.label_score} — ${String(r.strategy || "").slice(0, 80)}`)
              .join("\n");
            parts.push("WINNERS GROQ/LLAMA (linguagem e criatividade):\n" + groqLines);
          }

          if (parts.length) {
            mlWinnerContext = "\n\nML LEARNING — PADRÕES VENCEDORES (use como referência de qualidade):\n" +
              parts.join("\n\n") +
              "\nAPLIQUE: estrutura dos winners Gemini e linguagem direta dos winners Groq.";
            log.info("ai", "ML-First: winners injetados", {
              gemini: byEngine.gemini.length,
              groq:   byEngine.groq.length,
            });
          }
        }
      }
    } catch (e: any) {
      log.warn("ai", "ML-First: falha ao buscar winners (não crítico)", { error: e.message?.slice(0, 60) });
    }

    const mlSystem = mlWinnerContext
      ? SYSTEM_MECPRO + mlWinnerContext
      : SYSTEM_MECPRO;

    raw = await gemini(prompt, {
      temperature: 0.5,
      systemInstruction: mlSystem,
      cacheAs: "campaign",
      cacheMeta: { niche: (input.campaign as any)?.niche, platform: (input.campaign as any)?.platform, objective: (input.campaign as any)?.objective, projectId: input.projectId },
      _endpoint:   "generateCampaignPart_ml",
      _projectId:  input.projectId,
      _campaignId: input.campaignId,
    });
  } else {
    // Gemini padrão
    raw = await gemini(prompt, { temperature: 0.7, cacheAs: "campaign", cacheMeta: { niche: (input.campaign as any)?.niche, platform: (input.campaign as any)?.platform, objective: (input.campaign as any)?.objective, projectId: input.projectId } });
  }

  const clean  = raw.replace(/```json|```/g, "").trim();
  let parsed: any;
  try {
    parsed = JSON.parse(clean);
  } catch {
    // Tenta reparar JSON truncado
    const match = clean.match(/\{[\s\S]+\}/);
    if (match) {
      try { parsed = JSON.parse(match[0]); } catch {
        log.error("ai", "generateCampaignPart: JSON inválido", { part: input.part, preview: clean.slice(0, 100) });
        throw new Error("A IA retornou resposta inválida. Tente regenerar novamente.");
      }
    } else {
      log.error("ai", "generateCampaignPart: sem JSON na resposta", { part: input.part });
      throw new Error("A IA retornou resposta inválida. Tente regenerar novamente.");
    }
  }

  // Salva no banco o campo correspondente
  if (input.part === "creatives" && parsed.creatives) {
    const enrichedCreatives = await enrichCreativesWithScoresAndImages(parsed.creatives, {
      objective,
      segment: input.extraContext || niche || c.name || "segmento geral",
      // So para urgencia e promessa com prazo (nao liga o Fact Guard aqui, que
      // mudaria o comportamento da regeneracao). Sem isso a regeneracao perdia
      // o flag de urgencia e marcava promessa ja confirmada pelo cliente.
      reviewFacts: factsDaCampanha(c) || undefined,
    });
    const creativesWithV2 = enrichedCreatives.map((rawCreative: any) => {
      let creative = rawCreative as CampaignCreative;
      creative = ajustarFormatoSemVideo(creative as any) as CampaignCreative;
      creative = syncCreativeTextToV2(creative);
      if (creative.feedImageUrl || creative.feedImageHash) {
        creative = syncCreativeImageToV2(creative, "feed", {
          imageUrl: creative.feedImageUrl ?? null,
          imageHash: creative.feedImageHash ?? null,
        });
      }
      if (creative.storyImageUrl || creative.storyImageHash) {
        creative = syncCreativeImageToV2(creative, "stories", {
          imageUrl: creative.storyImageUrl ?? null,
          imageHash: creative.storyImageHash ?? null,
        });
      }
      if (creative.squareImageUrl || creative.squareImageHash) {
        creative = syncCreativeImageToV2(creative, "square", {
          imageUrl: creative.squareImageUrl ?? null,
          imageHash: creative.squareImageHash ?? null,
        });
      }
      return creative;
    });
    await db.updateCampaignField(input.campaignId, "creatives", JSON.stringify(creativesWithV2));
  } else if (input.part === "adSets" && parsed.adSets) {
    await db.updateCampaignField(input.campaignId, "adSets", JSON.stringify(parsed.adSets));
  } else if (["hooks", "abTests", "copies"].includes(input.part)) {
    // Salva dentro do aiResponse
    const existing = JSON.parse(c.aiResponse || "{}");
    if (input.part === "hooks") {
      existing.hooks        = parsed.hooks;
      if (parsed.shortCopies) existing.shortCopies = parsed.shortCopies;
      if (parsed.primaryCTA)  existing.primaryCTA  = parsed.primaryCTA;
    }
    if (input.part === "abTests") existing.abTests = parsed.abTests;
    if (input.part === "copies")  existing.copies  = parsed.copies;
    await db.updateCampaignField(input.campaignId, "aiResponse", JSON.stringify(existing));
  }

  log.info("ai", `generateCampaignPart done`, { campaignId: input.campaignId, part: input.part });
  return { ok: true, part: input.part, data: parsed };
}

// ═══════════════════════════════════════════════════════════════════════════
// MECPro Analyzer — análise de anúncio por input manual
// Não depende de API Meta, HF, DNS — usa Gemini direto
// ═══════════════════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════════════════════
// MECPro Analyzer — lógica idêntica ao MECPro AI (HF Space main.py)
// Usa: SYSTEM_MECPRO, fmt_ads, fmt_client, fmt_benchmarks, super_ai cascata
// ═══════════════════════════════════════════════════════════════════════════════

// Reutiliza MARKET_NICHE_BENCHMARKS/resolveNicheBenchmarks definidos no topo do arquivo.

function fmtBenchmarks(niche: string): string {
  const b = resolveNicheBenchmarks(niche);
  return (
    `BENCHMARKS DO NICHO '${b.label}' (WordStream BR 2025):\n` +
    `  CPC: R$ ${b.cpc[0].toFixed(2)}–${b.cpc[1].toFixed(2)} | ` +
    `CPL: R$ ${b.cpl[0]}–${b.cpl[1]} | ` +
    `CPA: R$ ${b.cpa[0]}–${b.cpa[1]}\n` +
    `  CPM: R$ ${b.cpm[0]}–${b.cpm[1]} | ` +
    `CTR: ${b.ctr[0]}%–${b.ctr[1]}% | ` +
    `ROAS: ${b.roas[0]}x–${b.roas[1]}x`
  );
}

function resolveCreativeImageFormat(creative: any): CreativeImageFormat {
  const format = String(creative?.format || creative?.type || creative?.orientation || "").toLowerCase();
  if (/(story|stories|reels|9:16)/i.test(format)) return "stories";
  if (/(1:1|square|quadrado)/i.test(format)) return "square";
  return "feed";
}

function resolveImageProviderConfig(): { provider: ImageProvider; apiKey: string } {
  const explicitProvider = String(process.env.IMAGE_PROVIDER || "").toLowerCase();
  const hfKey     = (process.env.HUGGINGFACE_API_KEY || "").trim();
  const heygenKey = (process.env.HEYGEN_API_KEY      || "").trim();

  const gsKey = (process.env.GENSPARK_API_KEY || "").trim();

  // Prioridade: IMAGE_PROVIDER explícito > HeyGen > Genspark > HuggingFace > mock
  if (explicitProvider === "heygen" || (!explicitProvider && heygenKey)) {
    return { provider: "heygen", apiKey: heygenKey };
  }
  if (explicitProvider === "genspark" || (!explicitProvider && gsKey && !heygenKey)) {
    return { provider: "genspark" as any, apiKey: gsKey };
  }
  if (explicitProvider === "huggingface" || (!explicitProvider && hfKey)) {
    return { provider: "huggingface", apiKey: hfKey };
  }
  if (explicitProvider === "heygen") {
    return { provider: "heygen", apiKey: heygenKey };
  }
  return { provider: "mock", apiKey: "" };
}

async function enrichCreativesWithScoresAndImages(creatives: any[], context: {
  campaignFacts?: CampaignFacts;
  /** Preenchido aqui quando criativos com conflito sao descartados e os limpos seguem. */
  criativosDescartados?: Array<{ index: number; motivos: string[] }>;
  /** Fatos usados SO para urgencia e promessa com prazo, sem ligar a auditoria do Fact Guard. */
  reviewFacts?: CampaignFacts;
  objective: string;
  segment: string;
  productName?: string;
  productService?: string;
  niche?: string;
  city?: string;
  skipAIGeneration?: boolean;
  /** Formato pedido pelo usuario (video, image, carousel, mixed). So decide a midia do card quando o proprio card nao diz. */
  mediaFormat?: string;
  realImages?: string[];  // fotos reais do cliente — quando presentes, substituem FLUX
  photoInsights?: Array<{
    role?: string;
    copyAngle?: string;
    labels?: string[];
    objects?: string[];
    originalIndex?: number;
    isFeatured?: boolean;
  }>;
}) {
  // Todo card sai com `mediaType` (video | image | carousel) gravado: a regra do roteiro de video
  // (P0-4) nao pode depender de a IA ter escrito o formato por extenso.
  // Fotos reais enviadas pelo cliente decidem a midia: card de foto nunca exige roteiro, mesmo rotulado "Reels" pela IA.
  creatives = gravarMidiaDosCards(creatives, context?.mediaFormat, context?.realImages?.length ? "image" : null);
  // P1-3: variaveis de template ([cidade], [produto]...) preenchidas com os dados do perfil ANTES de pontuar e
  // validar. O que os dados nao cobrem (ex.: [preço] sem preco no perfil) segue marcado e o gate de placeholder
  // continua valendo; a tela nunca mostra colchetes (shared/textoExibido.ts).
  creatives = creatives.map((c) => preencherCard(c, { cidade: context?.city, produto: context?.productName || context?.productService }).card);
  // ── Validação de compliance e segmento nas copies geradas ──────────────────
  const segment = resolveSegmentFromCampaignContext(
    context?.segment,
    context?.niche,
    context?.productService,
    context?.productName,
  );
  const segRule  = (SEGMENT_COPY_RULES as any)[segment];

  function auditCopy(creative: any): { complianceIssues: string[]; forbiddenFound: string[]; hasPlaceholder: boolean; segmentAlignmentIssues: string[] } {
    const texts = [creative.headline, creative.copy, creative.hook, creative.cta]
      .filter(Boolean).join(" ").toLowerCase();
    // Meta compliance
    const metaCheck = validateMetaCompliance(texts);
    const complianceIssues = metaCheck.issues;
    // Segment forbidden words
    const forbiddenFound: string[] = [];
    if (segRule?.forbidden) {
      for (const fw of segRule.forbidden) {
        if (containsComplianceTerm(texts, fw)) forbiddenFound.push(fw);
      }
    }
    // Placeholder check — detecta [cidade], {preço}, EMPRESA_AQUI, etc.
    const placeholderRe = /\[[^\]]*?\]|\{[^}]*?\}|placeholder|EMPRESA_AQUI|PRODUTO_AQUI|\bXXX+\b/i;
    const hasPlaceholder = placeholderRe.test(texts);
    const segmentAlignmentIssues = auditCreativeSegmentAlignment(creative, segment);
    return { complianceIssues, forbiddenFound, hasPlaceholder, segmentAlignmentIssues };
  }

  // Remove placeholders residuais de um texto (sanitização anti-alucinação).
  // Um [cidade] ou {preço} não substituído JAMAIS pode ir para o Meta.
  function stripPlaceholders(text: string): string {
    if (!text) return text;
    let out = String(text)
      .replace(/\[[^\]]*?\]/g, "")                    // [qualquer coisa]
      .replace(/\{[^}]*?\}/g, "")                       // {qualquer coisa}
      .replace(/\b(EMPRESA_AQUI|PRODUTO_AQUI|XXX+)\b/gi, "");
    // Limpa fragmentos gramaticais deixados pelo placeholder removido:
    const prep = "em|por|de|do|da|com|para|na|no|a partir de|até|entre";
    out = out
      .replace(new RegExp(`\\s+(${prep})\\s+(?=[,.!?]|$)`, "gi"), "")   // prep. antes de pontuação/fim
      .replace(new RegExp(`^(${prep})\\s+`, "gi"), "")                     // prep. no início
      .replace(new RegExp(`\\s+(${prep})\\s+(?=(${prep})\\s)`, "gi"), " ") // prep. duplicada
      .replace(/\s+(m²|m2|metros|x)\s+(de|por)\s+/gi, " ")             // "m² de" órfão
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.!?;:])/g, "$1")
      .replace(/([,;:])\s*([,.!?;:])/g, "$2")
      .replace(/^[\s,;:.!?-]+|[\s,;:-]+$/g, "")        // pontuação solta nas pontas
      .trim();
    return out;
  }

  // ── Gate de qualidade: score < 75 → tenta melhorar via LLM (máx 2 tentativas) ──
  // Usa as recommendations do scoring engine como brief de melhoria.
  // Falha na melhoria não bloqueia: mantém o original e marca needsReview.
  const SCORE_THRESHOLD = 75;
  const MAX_IMPROVE_ATTEMPTS = 2;

  function hasResidualPlaceholder(cr: any): boolean {
    const t = [cr.headline, cr.copy, cr.hook, cr.description, cr.cta].filter(Boolean).join(" ");
    return /\[[^\]]*?\]|\{[^}]*?\}|EMPRESA_AQUI|PRODUTO_AQUI|\bXXX+\b/i.test(t);
  }

  async function improveCreativeIfWeak(creative: any, index: number, fields?: CreativeTextField[], feedback = "", siblings: any[] = [], orcamento?: OrcamentoDeIA): Promise<any> {
    let current = creative;
    const facts = context.campaignFacts || buildCampaignFacts({ input: {}, clientProfile: {}, segment });
    let attempts = 0;
    let repairFeedback = feedback;
    let pendingFields: CreativeTextField[] | undefined = fields;
    const pontuar = (cand: any) => scoreCreative(cand).finalScore;
    const extrasDe = (cand: any) =>
      duplicateCreativeFields([...siblings, cand], siblings.length).length
      + auditCreativeSegmentAlignment(cand, segment).length
      + (hasResidualPlaceholder(cand) ? 1 : 0);
    // Melhor versao entre tentativas (log real, campanha 810, 14/11: o card
    // chegou a 73 na tentativa 1 e terminou em 65 porque a ultima versao
    // sempre vencia). Mesma ordem da escolha entre provedores; pendentes no
    // lugar de "rejeitados"; empate fica com a versao ja guardada.
    // Ver docs/specs/2026-11-14-conserto-dirigido-cloudflare.md.
    let melhor: { criativo: any; pendentes?: CreativeTextField[] } = { criativo: current, pendentes: pendingFields };
    const registrarVersao = (cand: any, pend?: CreativeTextField[]) => {
      melhor = manterMelhorVersao(melhor, { criativo: cand, pendentes: pend }, facts, pontuar, extrasDe);
    };
    // ── Conserto dirigido: so os campos com erro objetivo, via Cloudflare ──
    // No maximo 2 por card (cota da Cloudflare e dividida com o FLUX).
    const CONSERTOS_POR_CARD = 2;
    let consertosUsados = 0;
    const fatosTexto = formatCampaignFactsForPrompt(facts);
    const fatosConfirmados = textoDeFatosConfirmados(facts);
    const consertoDirigido = async (etapa: string | number) => {
      if (consertosUsados >= CONSERTOS_POR_CARD || !targetedFixEnabled()) return;
      const dups = duplicateCreativeFields([...siblings, current], siblings.length);
      const erros = camposComErroObjetivo(current, facts, dups);
      if (!erros.length) return;
      const campos = erros.map(e => e.campo);
      const outrosCards = dups.length
        ? `Nao repita estes textos de outros cards: ${JSON.stringify(siblings.map(c => ({ headline: c.headline, description: c.description })))}\n`
        : "";
      const promptConserto =
        `Corrija SOMENTE os campos abaixo de um anuncio Meta Ads. Mantenha o produto, a oferta, o sentido e o tom.\n` +
        `CAMPOS COM ERRO:\n` +
        erros.map(e => `- ${e.campo} (max ${CREATIVE_TEXT_LIMITS[e.campo]} caracteres): ${JSON.stringify(String(current[e.campo] ?? ""))} -> problema: ${e.motivos.join("; ")}`).join("\n") + "\n\n" +
        `FATOS CONFIRMADOS (unica fonte de fatos):\n${fatosTexto}\n` +
        `REGRAS: nunca invente numeros, vagas, unidades, prazos ("ate sexta", "ultimas 48 horas"), escassez, exclusividade ou prova social. ` +
        `Nao use numero que nao esteja no texto atual ou nos fatos. Se o texto atual tem negacao ("nao", "nunca", "sem"), mantenha. ` +
        `Para remover uma alegacao, reescreva sem ela.\n` +
        outrosCards +
        `Retorne APENAS um objeto JSON com exatamente estas chaves: ${campos.join(", ")}. Cada valor e o texto corrigido, dentro do limite.\n/no_think`;
      if (orcamento && !orcamento.tomar()) return; // limite de chamadas de IA do reparo de roteiro
      const cf = await callCloudflareFieldFix(promptConserto);
      // So conta chamada que aconteceu: recusa por limite nao gasta a vez do card.
      if (!["limite_diario", "limite_em_voo"].includes(cf.motivo)) consertosUsados++;
      let aceitos: string[] = [];
      let rejeitados: string[] = campos;
      const travados: string[] = [];
      let desfecho = cf.motivo;
      if (cf.texto) {
        try {
          const bruto = parseCreativeRewrite(extrairJsonDeResposta(cf.texto)) as Record<string, unknown>;
          const soPedidos: Record<string, unknown> = {};
          for (const c of campos) {
            if (typeof bruto?.[c] !== "string") continue;
            const recusa = motivoParaRecusarConserto(String(current[c] ?? ""), String(bruto[c]), fatosConfirmados);
            if (recusa) { travados.push(`${c}:${recusa}`); continue; }
            soPedidos[c] = bruto[c];
          }
          const r = repairCreativeFields(current, soPedidos, facts, campos, campos.includes("script" as any) && roteiroFaltando(current) ? ["script" as any] : []);
          aceitos = r.accepted; rejeitados = r.rejected;
          if (r.accepted.length) {
            current = r.candidate;
            current.segmentAlignmentIssues = auditCreativeSegmentAlignment(current, segment);
            // Pendentes de antes ficam, menos os que o conserto resolveu; campo
            // que o conserto nao resolveu NAO entra (restringiria a reescrita a
            // ele e jogaria fora a melhora de score; o erro segue nas
            // recomendacoes). Duplicatas restantes entram.
            const dupsRestantes = duplicateCreativeFields([...siblings, current], siblings.length);
            const restantes = [...new Set([...(pendingFields || []).filter(f => !r.accepted.includes(f)), ...dupsRestantes])];
            pendingFields = restantes.length ? restantes : undefined;
            registrarVersao(current, pendingFields);
          }
        } catch (e) {
          desfecho = `invalido: ${String((e as Error)?.message || e).slice(0, 120)}`;
        }
      }
      log.info("ai", "Conserto dirigido", { index, etapa, campos, cloudflare: desfecho, aceitos, rejeitados, travados });
    };
    for (let attempt = 1; attempt <= MAX_IMPROVE_ATTEMPTS; attempt++) {
      await consertoDirigido(attempt);
      const score = scoreCreative(current);
      const placeholder = hasResidualPlaceholder(current);
      // Placeholder é bloqueante: mesmo com score alto, precisa regenerar
      // (um [cidade] não substituído é alucinação que não pode publicar)
      const factAudit = validateCampaignFactIntegrity([current], facts);
      if (score.finalScore >= SCORE_THRESHOLD && !placeholder && factAudit.status === "passed" && !pendingFields?.length && !creativeTextIssues(current).length) {
        return { ...current, ...score, needsReview: false };
      }
      const recs = [
        placeholder ? "REMOVA todos os placeholders como [cidade], {preço}, EMPRESA_AQUI — use texto real ou omita o trecho" : "",
        ...auditCreativeSegmentAlignment(current, segment),
        ...creativeTextIssues(current),
        ...factAudit.conflicts.map(c => `Remova alegacao nao confirmada: ${c.value} (${c.reason})`),
        (score.recommendations || []).join("; "),
      ].filter(Boolean).join("; ") || "melhore clareza e relevancia sem acrescentar fatos";
      attempts = attempt;
      log.info("ai", `Revisando criativo (tentativa ${attempt}/${MAX_IMPROVE_ATTEMPTS})`, {
        index, score: score.finalScore, factConflicts: factAudit.conflicts.length, placeholder,
      });
      // Achado real (log de produção, 14/09): as 4 tentativas de melhorar
      // criativo falharam com respostas de só ~19-20 tokens de
      // completion — curto demais pra ser o JSON esperado (headline+
      // copy+hook+cta+description). O bug real, independente da causa
      // exata da resposta curta: o catch chamava `break`, saindo do
      // laço INTEIRO na primeira falha — mesmo o log dizendo "tentativa
      // 1/2" e MAX_IMPROVE_ATTEMPTS sendo 2, a segunda tentativa nunca
      // rodava. Removido o break (deixa o for continuar naturalmente
      // pra tentativa 2) e adicionado o começo da resposta bruta no log
      // de erro — sem isso, não dava pra saber SE era JSON malformado,
      // resposta vazia, ou outra coisa, da próxima vez que acontecer.
      try {
        // Card de video sem roteiro: o script deixa de ser "so se o atual tiver" e passa a ser obrigatorio.
        const exigeRoteiro = roteiroFaltando(current);
        const rewritePrompt =
          `Melhore este criativo de anúncio Meta Ads seguindo EXATAMENTE as recomendações.\n` +
          `RECOMENDAÇÕES: ${recs}\n\n` +
          repairFeedback +
          `CRIATIVO ATUAL (JSON): ${JSON.stringify({ headline: current.headline, copy: current.copy, hook: current.hook, cta: current.cta, description: current.description, pain: current.pain, solution: current.solution, script: current.script })}\n\n` +
          `REGRAS ABSOLUTAS:\n` +
          formatCampaignFactsForPrompt(facts) + "\n" +
          `O criativo atual pode conter erros: NAO e uma fonte de fatos. Nunca acrescente exclusividade, prova social ou entrega hoje sem confirmacao.\n` +
          `Observacoes visuais (nao comprovam preco, prazo ou exclusividade): ${JSON.stringify(context.photoInsights?.[index] || {})}\n` +
          `- Segmento correto da campanha: ${segment}. Mantenha vocabulário e CTA compatíveis com esse segmento.\n` +
          `- headline: máx 40 caracteres — mire em até 34 pra ter folga (conte antes de responder), específica, sem CTA embutido\n` +
          `- description: máx 30 caracteres — mire em até 24 pra ter folga (conte antes de responder), complementar à headline (NÃO repetir)\n` +
          `- copy: máx 500 caracteres, sem frases repetidas\n` +
          `- hook: de 1 a 200 caracteres; cta: de 1 a 80 caracteres\n` +
          `- pain: máx 160 caracteres — mire em até 140 pra ter folga (conte antes de responder). A dor/desejo específico que este criativo endereça. Mesma regra dos outros campos: nunca invente urgência, escassez ou exclusividade não confirmada aqui também.\n` +
          `- solution: máx 220 caracteres — mire em até 190 pra ter folga (conte antes de responder). A solução que o produto/serviço oferece pra essa dor. Mesma regra: nunca invente urgência, escassez ou exclusividade não confirmada.\n` +
          (exigeRoteiro
            ? `- script: OBRIGATÓRIO. Este é um anúncio de vídeo e o roteiro está vazio. Escreva as cenas, a narração e o CTA — máx 900 caracteres, mire em até 780 pra ter folga.`
            : `- script: SÓ se o criativo atual já tiver esse campo (roteiro de vídeo) — máx 900 caracteres, mire em até 780 pra ter folga.`) +
          ` Mesma regra: nunca invente urgência, escassez ou exclusividade não confirmada aqui também.\n` +
          `- Mantenha o mesmo produto/oferta, apenas melhore a execução\n` +
          `- NUNCA invente números de vagas, unidades, contagens ou prazos específicos (ex: "apenas 50 vagas", "somente até sexta-feira", "últimas 48 horas") que não foram fornecidos pelo cliente. Se a recomendação pedir mais urgência, use gatilhos legítimos SEM dados numéricos inventados (benefício concreto, especificidade real da oferta, clareza do próximo passo) — jamais fabrique escassez ou prazo.\n` +
          (exigeRoteiro
            ? `Retorne APENAS um objeto JSON com headline, description, copy, hook, cta, pain, solution e script: todos strings nao vazias. Nenhum outro campo, sem markdown.`
            : `Retorne APENAS um objeto JSON com headline, description, copy, hook, cta, pain e solution (mais script SE o criativo atual tiver esse campo): todos strings nao vazias. Nenhum outro campo, sem markdown.`);
        // Dois provedores, mesma base, mesma validacao; vence o melhor por
        // criterio deterministico. Ver docs/specs/2026-11-14-reescrita-multi-provedor.md.
        const base = current;
        const montar = (provedor: string, raw: string): CandidatoReescrita => {
          const r = repairCreativeFields(base, parseCreativeRewrite(String(raw)), facts, pendingFields, exigeRoteiro ? ["script" as any] : []);
          return { provedor, ...r };
        };
        const groqAbort = new AbortController();
        const groqTeto = setTimeout(() => groqAbort.abort(), 12000);
        const multi = multiProviderRewriteEnabled();
        const groqPromise = multi && (!orcamento || orcamento.tomar())
          ? callGroqRewriteCandidate(rewritePrompt, groqAbort.signal).catch(() => ({ texto: null, motivo: "erro" }))
          : Promise.resolve({ texto: null as string | null, motivo: "desligado" });
        const candidatos: CandidatoReescrita[] = [];
        let erroGemini: unknown = null;
        let groqMotivo = "nao_esperado";
        let escolhido: ReturnType<typeof escolherMelhorReescrita> = null;
        try {
          try {
            if (orcamento && !orcamento.tomar()) throw new Error("LIMITE_DE_CHAMADAS_DE_IA");
            const raw = await gemini(rewritePrompt,
              { temperature: 0.3, jsonMode: true, maxOutputTokens: 1600, useCache: false, responseSchema: CREATIVE_REWRITE_RESPONSE_SCHEMA, _endpoint: "improve_creative" },
            );
            candidatos.push(montar("gemini", raw));
          } catch (e) { erroGemini = e; }
          // Gemini ja resolveu tudo: cancela o Groq e nao espera por ele. A
          // requisicao ja enviada ainda pode ser cobrada pelo Groq.
          if (candidatos.length && reescritaSuficiente(avaliarReescrita(candidatos[0], facts, pontuar, extrasDe), SCORE_THRESHOLD)) {
            groqAbort.abort();
            groqMotivo = "cancelado_gemini_suficiente";
          } else {
            const groq = await groqPromise;
            groqMotivo = groq.motivo;
            if (groq.texto) {
              try { candidatos.push(montar("groq", groq.texto)); }
              catch (e) { groqMotivo = `invalido: ${String((e as Error)?.message || e).slice(0, 120)}`; }
            }
          }
          escolhido = escolherMelhorReescrita(candidatos, facts, pontuar, extrasDe);
        } finally {
          clearTimeout(groqTeto);
        }
        if (multi) {
          // Sem texto de criativo no log. E a medicao da spec: quem venceu,
          // e por que o Groq nao participou quando nao participou.
          log.info("ai", "Reescrita escolhida", {
            index, attempt, provedor: escolhido?.provedor || "nenhum", groq: groqMotivo,
            gemini: erroGemini ? "falhou" : "ok",
            candidatos: candidatos.map(c => ({ provedor: c.provedor, rejeitados: c.rejected.length, score: pontuar(c.candidate) })),
          });
        }
        if (!escolhido) throw erroGemini ?? new Error("rewrite_invalid_json: nenhum provedor devolveu resposta");
        const repair = escolhido;
        current = repair.candidate;
        current.segmentAlignmentIssues = auditCreativeSegmentAlignment(current, segment);
        const duplicateFields = duplicateCreativeFields([...siblings, current], siblings.length);
        pendingFields = [...new Set([...repair.rejected, ...duplicateFields])];
        if (!pendingFields.length) pendingFields = undefined;
        registrarVersao(current, pendingFields);
        repairFeedback = feedback + (repair.issues.length
          ? `Corrija SOMENTE estes campos: ${repair.issues.join("; ")}. Os demais campos foram aprovados e serao preservados. Retorne o JSON completo, sem inventar fatos.\n`
          : "");
        if (repair.rejected.length) log.warn("ai", "Reescrita parcialmente aceita; preservando campos validos", {
          index, attempt, accepted: repair.accepted, rejected: repair.rejected,
        });
      } catch (e) {
        repairFeedback = creativeRewriteFeedback(e);
        log.warn("ai", "Reescrita recusada — mantendo ultima versao e tentando dentro do limite", {
          index, attempt, reason: redactProviderSecrets(e instanceof Error ? e.message : String(e)).slice(0, 400),
        });
        continue;
      }
    }
    // A saida da ultima reescrita tambem pode ter erro objetivo (ex: headline
    // com 43 caracteres): um conserto final antes de cair no corte.
    await consertoDirigido("final");
    if (melhor.criativo !== current) {
      log.info("ai", "Melhor versão mantida", {
        index, scoreUltima: pontuar(current), scoreMelhor: pontuar(melhor.criativo),
        pendentesUltima: pendingFields?.length || 0, pendentesMelhor: melhor.pendentes?.length || 0,
      });
      current = melhor.criativo;
      pendingFields = melhor.pendentes;
    }
    // Último recurso: se AINDA há placeholder após os retries, remove por sanitização
    // (regenerar falhou — melhor uma frase enxuta que um [cidade] visível no anúncio)
    if (hasResidualPlaceholder(current)) {
      log.warn("ai", "Placeholder persistiu após retries — sanitizando como último recurso", { index });
      current = {
        ...current,
        headline:    stripPlaceholders(current.headline),
        copy:        stripPlaceholders(current.copy),
        hook:        stripPlaceholders(current.hook),
        description: stripPlaceholders(current.description),
        cta:         stripPlaceholders(current.cta),
      };
    }
    // Último recurso de COMPRIMENTO. Mesma lógica da sanitização acima: as
    // tentativas de reescrita acabaram e ainda há campo fora do limite, porque
    // `repairCreativeFields` preserva o campo ORIGINAL quando rejeita a
    // reescrita — e às vezes o original é justamente o longo demais. Daí em
    // diante não existe terceira tentativa: ou corta, ou a campanha inteira
    // morre por contagem de caractere. Ver truncarCamposNoLimite.
    let truncados: string[] = [];
    if (creativeTextIssues(current).length) {
      const corte = truncarCamposNoLimite(current, facts);
      if (corte.truncados.length) {
        current = corte.candidate;
        truncados = corte.truncados;
        log.warn("ai", "Campo acima do limite truncado como último recurso — marcado para revisão", {
          index, campos: corte.truncados, naoResolvidos: corte.naoResolvidos,
        });
      } else if (corte.naoResolvidos.length) {
        log.warn("ai", "Campo acima do limite NÃO truncado (corte alteraria sentido)", { index, naoResolvidos: corte.naoResolvidos });
      }
    }
    const finalScoreResult = scoreCreative(current);
    const finalPlaceholder = hasResidualPlaceholder(current);
    const stillWeak = finalScoreResult.finalScore < SCORE_THRESHOLD;
    if (stillWeak) {
      log.warn("ai", `Criativo permanece com score ${finalScoreResult.finalScore} após ${attempts} tentativas — marcado para revisão`, { index });
    }
    return { ...current, ...finalScoreResult, needsReview: stillWeak || finalPlaceholder || !!truncados.length || !!pendingFields?.length || validateCampaignFactIntegrity([current], facts).status !== "passed" };
  }

  // Urgencia so conta se o cliente informou condicao real (prazo, desconto,
  // lote...). O flag vai no criativo e vale em toda repontuacao depois.
  // Ver docs/specs/2026-11-14-urgencia-e-resultado-com-prazo.md.
  // Sem campaignFacts (ex.: regeneracao parcial) o flag e removido, nunca
  // herdado do JSON do modelo.
  const fatosDeRevisao = context.campaignFacts || context.reviewFacts;
  const rawList = aplicarFlagDeUrgencia(creatives, fatosDeRevisao ? (fatosDeRevisao.confirmedClaimsRaw || "") : undefined);
  const improvedList = context.skipAIGeneration
    ? rawList
    : await Promise.all(rawList.map((cr, i) => improveCreativeIfWeak(cr, i)));

  if (!context.skipAIGeneration) {
    // Sequential repair sees siblings already fixed; media and ordering are untouched.
    const isCarousel = (context.realImages?.length || 0) > 1 || improvedList.some(c => /carousel|carrossel/i.test(String(c.format || c.type || "")));
    for (let index = 1; index < improvedList.length; index++) {
      if (!isCarousel) break;
      const fields = duplicateCreativeFields(improvedList, index);
      if (!fields.length) continue;
      const siblings = improvedList.filter((_, i) => i !== index);
      const feedback = `Repare somente ${fields.join(", ")}, repetidos em outro card. Nao repita estes textos: ${JSON.stringify(siblings.map(c => ({ headline: c.headline, description: c.description })))}. Use apenas fatos confirmados.\n`;
      improvedList[index] = await improveCreativeIfWeak(improvedList[index], index, fields, feedback, siblings);
    }
    // Card de video sem roteiro: repara so aquele card (campo script), no maximo REPAROS_DE_ROTEIRO_MAX vezes,
    // em vez de derrubar a campanha inteira. O que sobrar sai em `issues` com o numero do card e o motivo.
    const orcamentoDeRoteiro = criarOrcamentoDeIA(); // limite global de chamadas de IA do reparo, por campanha
    const reparoRoteiro = await repararRoteiros(improvedList, (card, i, tentativa) => improveCreativeIfWeak(
      card, i, ["script"],
      `O campo script (roteiro do video) deste card esta vazio (tentativa ${tentativa}). Escreva somente o roteiro, em ate ${CREATIVE_TEXT_LIMITS.script} caracteres, sem inventar fatos que nao estejam nos dados confirmados.`,
      [], orcamentoDeRoteiro,
    ), undefined, () => !orcamentoDeRoteiro.esgotado);
    if (reparoRoteiro.reparados.length || reparoRoteiro.falhas.length) {
      log.warn("ai", "Reparo de roteiro por card", { reparados: reparoRoteiro.reparados.map(i => i + 1), semRoteiro: reparoRoteiro.falhas.map(i => i + 1) });
    }
    reparoRoteiro.lista.forEach((c, i) => { improvedList[i] = c; });
    // Limite global de chamadas de IA do reparo de roteiro: falha clara dizendo quais cards ficaram sem roteiro.
    if (orcamentoDeRoteiro.esgotado) {
      const semRoteiro = improvedList.map((c, i) => (roteiroFaltando(c) ? i : -1)).filter(i => i >= 0);
      if (semRoteiro.length) {
        log.warn("ai", "Limite de chamadas de IA do reparo de roteiro atingido", { limite: orcamentoDeRoteiro.max, usadas: orcamentoDeRoteiro.usadas, cardsSemRoteiro: semRoteiro.map(i => i + 1) });
        throw new Error(`CREATIVE_REPAIR_REQUIRED: ${mensagemLimiteDeRoteiro(orcamentoDeRoteiro.max, semRoteiro)}`);
      }
    }
    const issues = improvedList.flatMap((c, index) => [
      ...creativeTextIssues(c).map(issue => `card ${index + 1}: ${issue}`),
      ...(isCarousel ? duplicateCreativeFields(improvedList, index).map(field => `card ${index + 1}: ${field} repetido`) : []),
    ]);
    if (issues.length) throw new Error(`CREATIVE_REPAIR_REQUIRED: ${issues.join("; ")}`);
  }

  // Promessa de resultado com prazo ("transforme-se em 7 dias"): marca para
  // revisao humana, liberavel com um clique (creativeReview.ts). Nao derruba a
  // geracao. Ver docs/specs/2026-11-14-urgencia-e-resultado-com-prazo.md.
  const marcados = marcarPromessasParaRevisao(improvedList, fatosDeRevisao || null);
  marcados.forEach((cr, i) => {
    if (cr !== improvedList[i]) log.info("ai", "Promessa com prazo marcada para revisão", { index: i, quantidade: cr.promessasComPrazo?.length || 0 });
    improvedList[i] = cr;
  });

  if (context.campaignFacts) {
    const audit = validateCampaignFactIntegrity(improvedList, context.campaignFacts);
    if (audit.status !== "passed") {
      // Achado real (24/11, chat sessao 28): 1 de 4 criativos com preco de
      // outro curso no ROTEIRO derrubava a campanha inteira. Agora o criativo
      // com conflito sai (nada barrado e gravado) e os limpos ficam, com o
      // motivo registrado. Se nenhum sobrar limpo, bloqueia como antes.
      const separacao = separarCriativosComConflito(improvedList, audit.conflicts);
      if (separacao.limpos.length === 0 || separacao.semIndice.length > 0) {
        throw new Error(`FACT_CONFLICT: ${audit.conflicts.map(c => `${c.field}: ${c.reason}`).join("; ")}`);
      }
      log.warn("ai", "Criativos com fato nao confirmado descartados; os limpos seguem", {
        descartados: separacao.descartados.map((d) => ({ index: d.index, motivos: d.motivos })),
        restantes: separacao.limpos.length,
      });
      context.criativosDescartados = separacao.descartados.map((d) => ({ index: d.index, motivos: d.motivos }));
      improvedList.splice(0, improvedList.length, ...separacao.limpos);
    }
  }

  const scored = improvedList.map((creative, index) => {
    // Placeholders já foram tratados no gate (regeneração + strip como último recurso).
    // Aqui apenas auditamos compliance/forbidden e reportamos o estado final.
    const audit = auditCopy(creative);
    if (audit.hasPlaceholder) {
      log.warn("ai", "Placeholder ainda presente após gate — marcado para revisão", { index, headline: String(creative.headline || "").slice(0,50) });
    }
    if (audit.forbiddenFound.length) {
      log.warn("ai", "Copy com palavra proibida do segmento", { segment, forbidden: audit.forbiddenFound });
    }
    if (audit.segmentAlignmentIssues.length) {
      log.warn("ai", "Criativo desalinhado com o segmento da campanha", {
        segment,
        issues: audit.segmentAlignmentIssues,
        headline: String(creative.headline || "").slice(0, 50),
      });
    }
    return {
      ...creative,
      creativeIndex: creative?.creativeIndex ?? index,
      segmentAlignment: segment,
      segmentAlignmentIssues: audit.segmentAlignmentIssues,
      complianceIssues: audit.complianceIssues,
      forbiddenWordsFound: audit.forbiddenFound,
      hasPlaceholder: audit.hasPlaceholder,
      needsReview: creative.needsReview || audit.hasPlaceholder || audit.segmentAlignmentIssues.length > 0,
    };
  });

  // ── MODO FOTOS REAIS: cliente forneceu imagens → usa como criativos, pula FLUX ──
  // Veredito do Conselho: foto real vira o criativo publicado; regra "cards = min(fotos, criativos)",
  // nunca mistura real com gerado no mesmo anúncio.
  const realImages = Array.isArray(context.realImages) ? context.realImages.filter(Boolean) : [];
  if (realImages.length > 0) {
    log.info("ai", "Modo fotos reais ativo — usando imagens do cliente como criativos", {
      fotos: realImages.length, criativos: scored.length,
    });
    for (let index = 0; index < scored.length; index++) {
      // Cada criativo recebe uma foto real (ciclando se houver menos fotos que criativos)
      const img = realImages[index % realImages.length];
      const insight = context.photoInsights?.[index % realImages.length];
      scored[index].feedImageUrl   = img;
      scored[index].storyImageUrl  = img;
      scored[index].squareImageUrl = img;
      scored[index].imageUpdatedAt = new Date().toISOString();
      scored[index].imageProviderUsed = "client_upload";
      scored[index].imageGenerationMode = "real_photo";
      scored[index].usesRealPhoto = true;
      scored[index].isFeaturedPhoto = index === 0 || !!insight?.isFeatured;
      scored[index].photoRole = insight?.role || null;
      scored[index].photoCopyAngle = insight?.copyAngle || null;
      scored[index].photoOriginalIndex = typeof insight?.originalIndex === "number" ? insight.originalIndex : index;
      scored[index].visualSignals = [
        ...(insight?.labels || []).slice(0, 4),
        ...(insight?.objects || []).slice(0, 3),
      ];
    }
    return scored; // ← pula toda a geração FLUX
  }

  if (context.skipAIGeneration) return scored;
  const config = resolveImageProviderConfig();
  const diagnostics = getImageGenerationDiagnostics(config.provider);

  for (let index = 0; index < scored.length; index++) {
    // Diagnostics describes the configured legacy provider, not necessarily
    // the source that produced the final image. generateAdImage can route
    // HuggingFace through Cloudflare or fall back to Pixabay, Google Images,
    // Pollinations, or a mock. Keep the requested provider separate and avoid
    // claiming a provider was used before an image was actually produced.
    delete scored[index].imageProviderUsed;
    scored[index].imageGenerationProviderRequested = diagnostics.provider;
    scored[index].imageGenerationReason = diagnostics.reason;
    scored[index].imageGenerationWarnings = diagnostics.warnings;
    scored[index].imageGenerationMode = diagnostics.canGenerateRealImages ? "real" : "fallback";
  }

  // Gera imagens em todos os 3 formatos para o primeiro criativo (em paralelo)
  // Os demais criativos podem gerar individualmente depois
  if (!diagnostics.canGenerateRealImages) {
    log.warn("ai", "Geração de imagens pulada — provider indisponível", {
      reason: diagnostics.reason, warnings: diagnostics.warnings,
    });
  }

  if (diagnostics.canGenerateRealImages && scored.length > 0) {
    const creative = scored[0];
    const FORMATS: Array<"feed" | "stories" | "square"> = ["feed", "stories", "square"];
    const TIMEOUT_MS = 25000; // 25s por formato

    // Gera os 3 formatos SEQUENCIALMENTE com delay para evitar Pollinations 429
    // (paralelo causava rate limit pois 3 requests chegavam ao mesmo tempo)
    const results: Array<{ format: string; url: string | null }> = [];
    for (const format of FORMATS) {
      const url = await Promise.race([
        (async () => {
          const img = await generateAdImage(creative, context.segment, context.objective, config, format, {
                  confirmedVisualFacts: context.campaignFacts?.verifiedFacts,
                  productName:    context.productName,
                  productService: context.productService,
                  niche:          context.niche,
                  city:           context.city,
                });
          // Se criativo é do tipo vídeo, busca também o vídeo do Pixabay
          if ((creative.format === "video" || creative.type === "video") && img) {
            try {
              const { searchPixabayVideo, getPixabayVideoQuery } = await import("../imageGeneration");
              const vq = getPixabayVideoQuery(context.segment || "", creative);
              const vid = await searchPixabayVideo(vq, format);
              if (vid?.url) {
                creative._pixabayVideoUrl   = vid.url;
                creative._pixabayVideoThumb = vid.thumb;
                creative._pixabayCredit     = vid.credit;
              }
            } catch { /* silencioso */ }
          }
          return img;
        })(),
        new Promise<null>(resolve => setTimeout(() => resolve(null), TIMEOUT_MS)),
      ]).catch(() => null);
      results.push({ format, url });
      // Delay de 600ms entre formatos para evitar 429 no Pollinations
      if (format !== "square") await new Promise(r => setTimeout(r, 600));
    }

    let anyGenerated = false;
    for (const result of results) {
      if (result?.url) {
        const { format, url } = result;
        if (format === "feed")    creative.feedImageUrl = url;
        if (format === "stories") creative.storyImageUrl = url;
        if (format === "square")  creative.squareImageUrl = url;
        anyGenerated = true;
      }
    }
    if (!creative.feedImageUrl) {
      // Primeiro card sem imagem de feed: uma nova tentativa; se falhar, marca e bloqueia (mesma regra dos demais).
      const { url, tentativas } = await gerarComUmaRetentativa(() => Promise.race([
        generateAdImage(creative, context.segment, context.objective, config, "feed", {
          confirmedVisualFacts: context.campaignFacts?.verifiedFacts,
          productName: context.productName, productService: context.productService, niche: context.niche, city: context.city,
        }),
        new Promise<null>(resolve => setTimeout(() => resolve(null), TIMEOUT_MS)),
      ]));
      if (url) { creative.feedImageUrl = url; anyGenerated = true; }
      else {
        marcarFalhaDeImagem(creative, tentativas + 1);
        log.warn("ai", "Imagem do primeiro criativo nao foi gerada apos nova tentativa — card marcado e bloqueado para publicar", { tentativas: tentativas + 1 });
      }
    }
    if (anyGenerated) {
      creative.imageUpdatedAt = new Date().toISOString();
      if (creative.feedImageUrl) limparFalhaDeImagem(creative);
      // Fallback: se stories não gerou mas feed sim, usa feed como stories
      // (Meta aceita imagens feed em stories; melhor que deixar vazio)
      if (!creative.storyImageUrl && creative.feedImageUrl) {
        creative.storyImageUrl = creative.feedImageUrl;
      }
      if (!creative.squareImageUrl && creative.feedImageUrl) {
        creative.squareImageUrl = creative.feedImageUrl;
      }
    }

    // Para os demais criativos, gera feed em LOTES PARALELOS (concorrência limitada)
    // em vez de 1 por vez — antes, N criativos = N chamadas sequenciais de até 20s cada,
    // o que cresce linearmente e aproxima do timeout de 50-55s mesmo com poucos criativos.
    // Processa em lotes de BATCH_SIZE em paralelo, com respiro entre lotes — mesma lógica
    // de mitigação de rate limit já usada acima (delay entre chamadas), só que em lote
    // em vez de por chamada individual.
    const remainingIndexes: number[] = [];
    for (let index = 1; index < scored.length; index++) remainingIndexes.push(index);
    const IMAGE_BATCH_SIZE = 3;
    for (let i = 0; i < remainingIndexes.length; i += IMAGE_BATCH_SIZE) {
      const batch = remainingIndexes.slice(i, i + IMAGE_BATCH_SIZE);
      await Promise.all(batch.map(async (index) => {
        const c = scored[index];
        // Uma nova tentativa quando falha; se falhar de novo, o card fica marcado e a publicacao dele e bloqueada
        // (teste pos-deploy 28/12, campanha 839: o card 3 saiu sem imagem e sem nenhum aviso).
        const { url, tentativas } = await gerarComUmaRetentativa(() => Promise.race([
          generateAdImage(c, context.segment, context.objective, config, "feed", {
              confirmedVisualFacts: context.campaignFacts?.verifiedFacts,
              productName:    context.productName,
              productService: context.productService,
              niche:          context.niche,
              city:           context.city,
            }),
          new Promise<null>(resolve => setTimeout(() => resolve(null), 20000)),
        ]));
        if (url) { c.feedImageUrl = url; c.imageUpdatedAt = new Date().toISOString(); limparFalhaDeImagem(c); }
        else {
          marcarFalhaDeImagem(c, tentativas);
          log.warn("ai", "Imagem do criativo nao foi gerada apos nova tentativa — card marcado e bloqueado para publicar", { index, tentativas });
        }
      }));
      // Respiro entre lotes — evita que o próximo lote chegue no provider
      // no mesmo instante que o anterior terminou (mitiga rate limit).
      if (i + IMAGE_BATCH_SIZE < remainingIndexes.length) {
        await new Promise(r => setTimeout(r, 500));
      }
    }
  }

  return scored;
}

function fmtAds(ads: any[], limit = 25): string {
  return ads.slice(0, limit).map((a: any, i: number) => {
    const status = a.isActive ? "ATIVO" : "inativo";
    return (
      `[${i+1}] ${a.adType || "image"} | ${status}\n` +
      `Headline: ${a.headline || "—"}\n` +
      `Copy: ${(a.bodyText || "—").slice(0, 250)}\n` +
      `CTA: ${a.cta || "—"}`
    );
  }).join("\n\n");
}

function fmtClient(p: any): string {
  if (!p) return "";
  const fields: [string, string][] = [
    ["companyName","Empresa"],["niche","Nicho"],["productService","Produto"],
    ["targetAudience","Público-alvo"],["mainPain","Dor principal"],
    ["uniqueValueProposition","Proposta de valor"],["desiredTransformation","Transformação desejada"],
    ["mainObjections","Objeções"],["campaignObjective","Objetivo"],["monthlyBudget","Budget mensal"],
  ];
  const lines = fields
    .filter(([k]) => p[k])
    .map(([k, label]) => {
      const v = k === "monthlyBudget" ? `R$ ${p[k]}` : p[k];
      return `• ${label}: ${v}`;
    });
  return lines.length ? "PERFIL DO CLIENTE:\n" + lines.join("\n") : "";
}

export async function analyzeAdInput(opts: {
  input:        string;
  nicho?:       string;
  localizacao?: string;
  publico?:     string;
  projectId?:   number;
  userId?:      number;
  existingAds?: any[];
}): Promise<any> {
  const { input, nicho, localizacao, publico, existingAds = [] } = opts;

  // Busca perfil do cliente para enriquecer contexto (igual ao main.py)
  let clientProfile: any = null;
  if (opts.projectId) {
    try { clientProfile = await db.getClientProfile(opts.projectId); } catch {}
  }
  const niche = nicho || (clientProfile as any)?.niche || "";

  // Detecta modo: nome de empresa ou texto de anúncio
  const isCompanyName = input.trim().length < 60
    && !/[.!?]/.test(input)
    && !/\b(descubra|aproveite|garanta|clique|saiba|conheça|venha|ligue|acesse|cadastre|compre|ganhe|economize)\b/i.test(input);

  const hasRealAds = existingAds.length > 0;
  const adsForAnalysis = existingAds.slice(0, 25);

  // Monta seção de anúncios (idêntico ao fmt_ads do main.py)
  const adsSection = hasRealAds
    ? `\nANÚNCIOS COLETADOS (analise cada um detalhadamente):\n${fmtAds(adsForAnalysis)}\n`
    : "";

  // Monta contexto completo (idêntico ao main.py)
  const contextParts = [
    hasRealAds || isCompanyName
      ? `CONCORRENTE PARA ANÁLISE: ${input}`
      : `ANÚNCIO PARA ANÁLISE:\n${input}`,
    hasRealAds
      ? `TOTAL DE ANÚNCIOS: ${existingAds.length} (${existingAds.filter((a:any) => a.isActive).length} ativos)`
      : "",
    localizacao ? `LOCALIZAÇÃO: ${localizacao}` : "",
    fmtClient(clientProfile),
    fmtBenchmarks(niche),
    adsSection,
  ].filter(Boolean).join("\n\n");

  // Prompt completo com todos os campos que o frontend renderiza
  const prompt = `${contextParts}

${isCompanyName && !hasRealAds
  ? `Você está analisando a empresa "${input}" com base no nome e nicho.\nInfira com inteligência a estratégia provável de anúncios, usando os benchmarks do nicho acima.`
  : ""}

Gere uma análise competitiva COMPLETA e acionável em JSON com TODOS os campos abaixo preenchidos:
{
  "resumo": "resumo executivo em 2-3 linhas do que o concorrente está fazendo e como se posiciona",
  "interpretacao": {
    "nicho": "nicho de mercado identificado",
    "produto": "produto ou serviço principal anunciado",
    "publico": "público-alvo inferido: idade, perfil, dor principal",
    "funil": "etapa dominante: TOF (awareness) | MOF (consideração) | BOF (conversão)",
    "objetivo": "objetivo da campanha: awareness | geração de leads | conversão | remarketing",
    "nivelConsciencia": "nível: inconsciente do problema | consciente do problema | consciente da solução | consciente do produto | pronto para comprar"
  },
  "avaliacao": {
    "clareza": 7,
    "persuasao": 6,
    "oferta": 7,
    "diferenciacao": 5,
    "conversao": 6,
    "justificativa": "explicação das notas baseada nos anúncios analisados e benchmarks do nicho"
  },
  "falhas": [
    "falha crítica 1 identificada nos anúncios ou estratégia",
    "falha crítica 2",
    "falha crítica 3"
  ],
  "oportunidades": [
    "oportunidade concreta 1 para superar o concorrente",
    "oportunidade concreta 2",
    "oportunidade concreta 3"
  ],
  "gatilhos": [
    {"nome": "Urgência / Escassez", "status": "forte", "observacao": "como aparece ou por que está fraco/ausente"},
    {"nome": "Prova Social", "status": "fraco", "observacao": "como aparece ou deveria aparecer"},
    {"nome": "Autoridade", "status": "ausente", "observacao": "como aparece ou deveria aparecer"},
    {"nome": "Reciprocidade", "status": "fraco", "observacao": "como aparece ou deveria aparecer"},
    {"nome": "Curiosidade / Storytelling", "status": "forte", "observacao": "como aparece ou deveria aparecer"}
  ],
  "estrategia": {
    "promessa": "promessa central do anúncio ou empresa",
    "oferta": "tipo de oferta: desconto | trial | consultoria | garantia | bônus | etc",
    "posicionamento": "como se posiciona e diferencial percebido",
    "angulo": "ângulo de venda principal explorado",
    "emocao": "emoção dominante: medo | desejo | aspiração | alívio | status | etc",
    "logica": "estrutura lógica: problema-solução | antes-depois | prova | autoridade | etc"
  },
  "topFormats": [
    {"format": "vídeo", "percentage": 60, "insight": "insight acionável sobre como usar esse formato"},
    {"format": "imagem", "percentage": 30, "insight": "insight sobre o formato"},
    {"format": "carrossel", "percentage": 10, "insight": "insight sobre o formato"}
  ],
  "topCtaPatterns": ["CTA mais usado com contexto", "segundo CTA mais frequente", "terceiro CTA"],
  "estimatedFunnel": "mapa TOF→MOF→BOF: formato e mensagem por etapa com base nos anúncios",
  "winnerPatterns": "padrões nos anúncios ativos há 30+ dias — validados pelo mercado",
  "positioning": "posicionamento: tom de voz, promessa central, diferencial percebido pelo público",
  "competitorWeaknesses": "3 pontos fracos concretos que podem ser atacados estrategicamente",
  "recommendations": "3 ações concretas para superar este concorrente nos próximos 30 dias",
  "campanha_melhorada": {
    "angulo": "novo ângulo estratégico diferenciado do concorrente",
    "promessa": "nova promessa forte, específica e verificável",
    "headline": "headline principal pronto para usar",
    "texto": "copy completo com 2-3 parágrafos prontos para usar",
    "cta": "CTA ideal para este nicho e funil",
    "criativo": "sugestão detalhada de criativo — o que mostrar na imagem/vídeo",
    "prova_social": "sugestão de prova social aplicável ao nicho",
    "urgencia": "sugestão de urgência ou escassez crível"
  },
  "variacoes": {
    "headlines": ["headline variação 1", "headline variação 2", "headline variação 3"],
    "textos": ["texto variação 1 completo", "texto variação 2 completo", "texto variação 3 completo"],
    "ctas": ["CTA variação 1", "CTA variação 2", "CTA variação 3"]
  },
  "versao_agressiva": {
    "headline": "headline direto, provocador e de alta conversão",
    "texto": "copy agressivo orientado a venda imediata",
    "cta": "CTA urgente e direto"
  },
  "score_final": 7,
  "conclusao": "como ganhar desse concorrente: 3-4 linhas práticas baseadas nos dados analisados"
}`.trim();

  log.info("ai", "analyzeAdInput start", {
    mode: isCompanyName ? "company" : "ad",
    hasAds: hasRealAds,
    adsCount: adsForAnalysis.length,
    niche,
  });

  // 1. Tenta HF Space (super_ai com Gemini+Groq — cota separada)
  if (MECPRO_AI_URL) {
    try {
      const res = await fetch(`${MECPRO_AI_URL}/analyze-competitor`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        signal:  AbortSignal.timeout(35000),
        body: JSON.stringify({
          competitorName: isCompanyName ? input : "Anúncio analisado",
          fonte:          hasRealAds ? "anúncios coletados" : isCompanyName ? "nome da empresa" : "input manual",
          ads: hasRealAds
            ? adsForAnalysis.map((a: any) => ({
                adType:   a.adType,
                isActive: a.isActive,
                startDate: a.startDate ? new Date(a.startDate).toLocaleDateString("pt-BR") : null,
                headline: a.headline,
                bodyText: a.bodyText?.slice(0, 250),
                cta:      a.cta,
              }))
            : [{ headline: input.slice(0, 100), bodyText: input, adType: "input", isActive: 1 }],
          clientProfile: clientProfile || undefined,
          mode: "fast",
        }),
      });
      if (res.ok) {
        const data = await res.json() as any;
        if (data.success && data.data?.topFormats) {
          // HF retornou análise completa — enriquecer com campos extras do Analyzer
          log.info("ai", "analyzeAdInput via HF Space OK", { motor: data.motor });
          const d = data.data;
          // Adiciona campos do Analyzer que o HF não tem, via Gemini rápido
          const extraPrompt = `Baseado nesta análise do concorrente "${input}", gere em JSON com todos os campos preenchidos:
{
  "resumo": "resumo executivo em 2-3 linhas do que o concorrente está fazendo",
  "interpretacao": {"nicho":"${niche || "não especificado"}","produto":"produto principal","publico":"público-alvo com dor e perfil","funil":"TOF|MOF|BOF","objetivo":"awareness|leads|conversão","nivelConsciencia":"nível de consciência do público"},
  "falhas": ["falha 1 identificada","falha 2","falha 3"],
  "oportunidades": ["oportunidade 1 para superar o concorrente","oportunidade 2","oportunidade 3"],
  "gatilhos": [
    {"nome":"Urgência / Escassez","status":"forte|fraco|ausente","observacao":"como aparece"},
    {"nome":"Prova Social","status":"forte|fraco|ausente","observacao":"como aparece"},
    {"nome":"Autoridade","status":"forte|fraco|ausente","observacao":"como aparece"},
    {"nome":"Reciprocidade","status":"forte|fraco|ausente","observacao":"como aparece"},
    {"nome":"Curiosidade","status":"forte|fraco|ausente","observacao":"como aparece"}
  ],
  "estrategia": {"promessa":"promessa central","oferta":"tipo de oferta","posicionamento":"como se posiciona","angulo":"ângulo de venda","emocao":"emoção dominante","logica":"estrutura lógica do anúncio"},
  "campanha_melhorada": {"angulo":"novo ângulo diferenciado","promessa":"nova promessa forte","headline":"headline pronto","texto":"copy completo em 2-3 parágrafos","cta":"CTA ideal","criativo":"sugestão de criativo","prova_social":"sugestão de prova social","urgencia":"sugestão de urgência"},
  "variacoes": {"headlines":["variação 1","variação 2","variação 3"],"textos":["texto 1","texto 2","texto 3"],"ctas":["CTA 1","CTA 2","CTA 3"]},
  "versao_agressiva": {"headline":"headline agressivo","texto":"copy direto para venda","cta":"CTA urgente"},
  "avaliacao": {"clareza":0,"persuasao":0,"oferta":0,"diferenciacao":0,"conversao":0,"justificativa":"justificativa das notas"},
  "score_final": 0,
  "conclusao": "como ganhar desse concorrente em 3-4 linhas práticas"
}
Contexto: posicionamento="${d.positioning || ""}" | fraquezas="${d.competitorWeaknesses || ""}" | nicho="${niche}" | recomendações="${d.recommendations || ""}"`;
          try {
            const extraRaw = await gemini(extraPrompt, { temperature: 0.4 });
            const extraParsed = JSON.parse(extraRaw.replace(/\`\`\`json|\`\`\`/g, "").trim());
            return { success: true, motor: data.motor, data: { ...d, ...extraParsed, resumo: d.resumo || extraParsed.resumo || d.positioning || "" } };
          } catch {
            return { success: true, motor: data.motor, data: { ...d, resumo: d.resumo || d.positioning || "" } };
          }
        }
      }
    } catch (e: any) {
      log.warn("ai", "analyzeAdInput HF falhou — Gemini direto", { message: e.message?.slice(0,60) });
    }
  }

  // 2. Gemini direto com system prompt do MECPro AI
  const raw = await gemini(prompt, {
    temperature: 0.3,
    systemInstruction: SYSTEM_MECPRO,
  });

  let result: any;
  try {
    const clean = raw.replace(/\`\`\`json|\`\`\`/g, "").trim();
    result = JSON.parse(clean);
  } catch {
    const match = raw.match(/\{[\s\S]+\}/);
    if (match) result = JSON.parse(match[0]);
    else throw new Error("Não foi possível gerar a análise. Tente novamente.");
  }

  log.info("ai", "analyzeAdInput done via Gemini", { score: result?.score_final, niche });
  return { success: true, motor: "gemini-direct", data: result };
}

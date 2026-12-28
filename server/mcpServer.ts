/**
 * server/mcpServer.ts — VERSÃO MELHORADA
 *
 * Melhorias aplicadas:
 * 1. Schema upload_campaign_images sem .passthrough() — inputs previsíveis
 * 2. .describe() em TODOS os campos — GPT/Claude sabe exatamente o que enviar
 * 3. URLs incluídas no content.text — usuário vê o resultado
 * 4. Validação de creativeIndex ANTES do download — evita trabalho desperdiçado
 * 5. Retry com backoff no fetchImageBuffer — robustez contra falhas de rede
 * 6. Timeout de generate_campaign inclui tempo de upload — evita timeout falso
 * 7. Cache de imagens por SHA256 — economia de banda/storage
 * 8. Nova tool upload_image — upload genérico que retorna URL pública
 * 9. Suporte a formats[] no upload_campaign_images — multi-formato em 1 chamada
 * 10. structuredContent simplificado — menos confusão pro LLM
 * 11. upload_creative_video — vídeo via base64 ou URL pública para Meta Ads
 * 12. record/list_operational_lessons — memoria refinavel de regras de processo
 */

import { resolverIntegracaoMeta } from "./connections/resolver";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import crypto from "crypto";
import * as db from "./db";
import { appRouter } from "./_core/router";
import { uploadBase64ImageToCloudinary, uploadImageBufferToCloudinary } from "./imageGeneration";
import { log } from "./logger";
import { analisarFaixaEtaria } from "./analiseDeFaixaEtaria";
import { analisarTextosDaCampanha } from "./limitesDeTextoMeta";
import { evaluateCampaignBriefingReadiness } from "../shared/campaignBriefingReadiness";
import { evaluateCampaignQualityGates } from "../shared/campaignQualityGate";
import { classifyCampaignPhoto } from "./campaignPhotoClassification";
import { getOperationalLessons, refineOperationalLesson } from "./systemMemory";

// ── Cache de imagens por SHA256 (evita upload duplicado) ──────────────────
const _imageHashCache = new Map<string, { url: string; ts: number }>();
const IMAGE_HASH_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24h

async function getCachedImageUrl(hash: string): Promise<string | null> {
  const cached = _imageHashCache.get(hash);
  if (cached && Date.now() - cached.ts < IMAGE_HASH_CACHE_TTL_MS) {
    log.info("mcp-upload-images", "Cache hit SHA256", { hash: hash.slice(0, 16) });
    return cached.url;
  }
  // Também consulta o banco (persistente entre reinícios)
  try {
    const pool = await db.getPool();
    if (!pool) return null;
    const res = await pool.query(
      `SELECT cloud_url FROM image_upload_cache WHERE sha256 = $1 AND created_at > NOW() - INTERVAL '7 days'`,
      [hash]
    );
    if (res.rows[0]?.cloud_url) {
      _imageHashCache.set(hash, { url: res.rows[0].cloud_url, ts: Date.now() });
      return res.rows[0].cloud_url;
    }
  } catch { /* silencioso */ }
  return null;
}

async function saveImageCache(hash: string, cloudUrl: string, fileName: string, bytes: number): Promise<void> {
  _imageHashCache.set(hash, { url: cloudUrl, ts: Date.now() });
  try {
    const pool = await db.getPool();
    if (!pool) return;
    await pool.query(
      `INSERT INTO image_upload_cache (sha256, cloud_url, file_name, bytes, created_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (sha256) DO UPDATE SET cloud_url = EXCLUDED.cloud_url, created_at = NOW()`,
      [hash, cloudUrl, fileName, bytes]
    );
  } catch { /* silencioso */ }
}

function formatBriefingReadinessText(readiness: ReturnType<typeof evaluateCampaignBriefingReadiness>): string {
  const required = readiness.requiredMissing.map((issue, index) => `${index + 1}. ${issue.question}`);
  const recommended = readiness.recommendedMissing.map((issue, index) => `${index + 1}. ${issue.question}`);
  return [
    readiness.summary,
    `Score do briefing: ${readiness.score}/100.`,
    required.length ? `Perguntas obrigatorias:\n${required.join("\n")}` : "",
    recommended.length ? `Perguntas recomendadas:\n${recommended.join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
}

function formatQualityGateText(report: ReturnType<typeof evaluateCampaignQualityGates>): string {
  const gates = report.gates.map((gate) => {
    const questions = gate.questions.length
      ? `\nPerguntas:\n${gate.questions.map((question, index) => `${index + 1}. ${question}`).join("\n")}`
      : "";
    return `- ${gate.title}: ${gate.status}. ${gate.reason}${questions}`;
  });
  return [
    report.summary,
    `Score dos gates: ${report.score}/100.`,
    gates.length ? `Gates:\n${gates.join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
}

// ── Validação de imagem enviada em base64 ─────────────────────────────────
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

function decodeAndValidateImage(imageBase64: string): { ok: boolean; buffer: Buffer | null; error: string | null } {
  const base64Clean = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "").trim();
  let buffer: Buffer;
  try {
    buffer = Buffer.from(base64Clean, "base64");
  } catch {
    return { ok: false, buffer: null, error: "Base64 inválido — não foi possível decodificar a imagem." };
  }
  if (buffer.length === 0) return { ok: false, buffer: null, error: "Imagem vazia." };
  if (buffer.length > MAX_IMAGE_BYTES) {
    return { ok: false, buffer: null, error: `Imagem muito grande (${(buffer.length / 1024 / 1024).toFixed(1)}MB). Máximo aceito: 12MB.` };
  }
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng  = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp = buffer.slice(0, 4).toString("ascii") === "RIFF" && buffer.slice(8, 12).toString("ascii") === "WEBP";
  if (!isJpeg && !isPng && !isWebp) {
    return { ok: false, buffer: null, error: "Formato de imagem não reconhecido — envie JPEG, PNG ou WEBP." };
  }
  return { ok: true, buffer, error: null };
}

// ── Resolução de fileUrl — trata Google Drive + retry ─────────────────────
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif)(\?.*)?$/i;
const MAX_FILEURL_IMAGE_BYTES = 15 * 1024 * 1024;
const VIDEO_EXT_RE = /\.(mp4|mov|m4v|webm)(\?.*)?$/i;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

function normalizeGoogleDriveUrl(url: string): string {
  const patterns = [
    /drive\.google\.com\/file\/d\/([^/]+)/,
    /drive\.google\.com\/open\?id=([^&]+)/,
    /drive\.google\.com\/uc\?.*[?&]id=([^&]+)/,
  ];
  for (const re of patterns) {
    const match = url.match(re);
    if (match) return `https://drive.google.com/uc?export=download&id=${match[1]}`;
  }
  return url;
}

function looksLikeImage(contentType: string, fileUrl: string): boolean {
  if (contentType.startsWith("image/")) return true;
  if (!contentType || contentType === "application/octet-stream") {
    return IMAGE_EXT_RE.test(fileUrl);
  }
  return false;
}

function looksLikeVideo(contentType: string, fileUrl: string): boolean {
  if (contentType.startsWith("video/")) return true;
  if (!contentType || contentType === "application/octet-stream") {
    return VIDEO_EXT_RE.test(fileUrl);
  }
  return false;
}

function inferVideoMimeType(fileName: string, fallback = "video/mp4"): string {
  if (/\.mov$/i.test(fileName)) return "video/quicktime";
  if (/\.webm$/i.test(fileName)) return "video/webm";
  if (/\.m4v$/i.test(fileName)) return "video/x-m4v";
  if (/\.mp4$/i.test(fileName)) return "video/mp4";
  return fallback;
}

function decodeAndValidateVideo(videoBase64: string): { ok: boolean; buffer: Buffer | null; error: string | null } {
  const base64Clean = videoBase64.replace(/^data:[a-zA-Z0-9.+/-]+;base64,/, "").trim();
  let buffer: Buffer;
  try {
    buffer = Buffer.from(base64Clean, "base64");
  } catch {
    return { ok: false, buffer: null, error: "Base64 inválido — não foi possível decodificar o vídeo." };
  }
  if (buffer.length < 100) return { ok: false, buffer: null, error: "Vídeo vazio ou corrompido." };
  if (buffer.length > MAX_VIDEO_BYTES) {
    return { ok: false, buffer: null, error: `Vídeo muito grande (${(buffer.length / 1024 / 1024).toFixed(1)}MB). Máximo aceito: 200MB.` };
  }
  return { ok: true, buffer, error: null };
}

async function fetchVideoBuffer(
  rawUrl: string,
  timeoutMs = 30000,
  retries = 2,
): Promise<{ ok: true; buffer: Buffer; contentType: string } | { ok: false; error: string }> {
  const isDrive = /drive\.google\.com/.test(rawUrl);
  const url = isDrive ? normalizeGoogleDriveUrl(rawUrl) : rawUrl;

  for (let attempt = 1; attempt <= retries; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    } catch (e: any) {
      if (attempt < retries) {
        await new Promise(r => setTimeout(r, 1000 * attempt));
        continue;
      }
      return { ok: false, error: `Falha ao baixar o vídeo de fileUrl: ${e?.message || "erro de rede"}.` };
    }
    if (!response.ok) {
      if (attempt < retries && response.status >= 500) {
        await new Promise(r => setTimeout(r, 1000 * attempt));
        continue;
      }
      return { ok: false, error: `fileUrl retornou status ${response.status} — verifique se a URL do vídeo é pública e acessível.` };
    }

    const contentType = response.headers.get("content-type") || "";
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!looksLikeVideo(contentType, url)) {
      return { ok: false, error: `fileUrl não aponta pra um vídeo suportado (content-type: ${contentType || "desconhecido"}).` };
    }
    if (buffer.byteLength > MAX_VIDEO_BYTES) {
      return { ok: false, error: "Vídeo baixado de fileUrl excede 200MB — use um vídeo menor." };
    }
    if (buffer.byteLength < 100) {
      return { ok: false, error: "Vídeo baixado de fileUrl está vazio ou corrompido." };
    }
    return { ok: true, buffer, contentType };
  }

  return { ok: false, error: "Todas as tentativas de download do vídeo falharam." };
}

async function fetchImageBuffer(
  rawUrl: string,
  timeoutMs = 20000,
  retries = 3
): Promise<{ ok: true; buffer: Buffer } | { ok: false; error: string }> {
  const isDrive = /drive\.google\.com/.test(rawUrl);
  const url = isDrive ? normalizeGoogleDriveUrl(rawUrl) : rawUrl;

  for (let attempt = 1; attempt <= retries; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    } catch (e: any) {
      if (attempt < retries) {
        const delay = 1000 * attempt;
        log.info("mcp-upload-images", `fetch retry ${attempt}/${retries}`, { url: url.slice(0, 60), delay });
        await new Promise(r => setTimeout(r, delay));
        continue;
      }
      return { ok: false, error: `Falha ao baixar a imagem de fileUrl: ${e?.message || "erro de rede"}.` };
    }
    if (!response.ok) {
      if (attempt < retries && response.status >= 500) {
        const delay = 1000 * attempt;
        await new Promise(r => setTimeout(r, delay));
        continue;
      }
      return { ok: false, error: `fileUrl retornou status ${response.status} — verifique se a URL é pública e acessível.` };
    }

    let contentType = response.headers.get("content-type") || "";
    let buffer = Buffer.from(await response.arrayBuffer());

    if (isDrive && contentType.startsWith("text/html")) {
      const html = buffer.toString("utf-8");
      const confirmMatch =
        html.match(/href="(\/uc\?export=download[^"]*)"/) ||
        html.match(/action="([^"]*)"[^>]*id="download-form"/);
      if (confirmMatch) {
        const confirmUrl = confirmMatch[1].startsWith("http")
          ? confirmMatch[1].replace(/&amp;/g, "&")
          : `https://drive.google.com${confirmMatch[1].replace(/&amp;/g, "&")}`;
        try {
          const retryRes = await fetch(confirmUrl, { signal: AbortSignal.timeout(timeoutMs) });
          if (retryRes.ok) {
            contentType = retryRes.headers.get("content-type") || "";
            buffer = Buffer.from(await retryRes.arrayBuffer());
          }
        } catch {
          // mantém o buffer/contentType da primeira tentativa
        }
      }
    }

    if (isDrive && contentType.startsWith("text/html")) {
      return {
        ok: false,
        error:
          "Este link do Google Drive está bloqueando o download direto (página de confirmação do próprio Drive). " +
          "Baixe o arquivo manualmente e reenvie como base64, ou hospede em outro serviço (Cloudinary, Imgur etc.).",
      };
    }
    if (!looksLikeImage(contentType, url)) {
      return { ok: false, error: `fileUrl não aponta pra uma imagem (content-type: ${contentType || "desconhecido"}).` };
    }
    if (buffer.byteLength > MAX_FILEURL_IMAGE_BYTES) {
      return { ok: false, error: "Imagem baixada de fileUrl excede 15MB — use uma imagem menor." };
    }
    return { ok: true, buffer };
  }

  return { ok: false, error: "Todas as tentativas de download falharam." };
}

// ── Normalização de input de imagem (schema limpo, sem passthrough) ───────
type McpUploadImageInput = {
  fileUrl?: string;
  url?: string;
  imageUrl?: string;
  downloadUrl?: string;
  imageBase64?: string;
  base64?: string;
  dataUrl?: string;
  bytes?: string;
  content?: string;
  data?: string;
  fileName?: string;
  name?: string;
  path?: string;
  filePath?: string;
  file?: {
    url?: string;
    imageUrl?: string;
    downloadUrl?: string;
    imageBase64?: string;
    base64?: string;
    dataUrl?: string;
    bytes?: string;
    content?: string;
    data?: string;
    fileName?: string;
    name?: string;
    path?: string;
  };
  creativeIndex?: number;
  format?: "feed" | "stories" | "square";
  formats?: Array<"feed" | "stories" | "square">;
};

type CampaignPhotoInsight = {
  url: string;
  originalIndex: number;
  fileName?: string;
  role: string;
  copyAngle: string;
  labels: string[];
  objects: string[];
  textFound?: string;
  hasText?: boolean;
  qualityScore?: number | null;
  isFeatured?: boolean;
};

function firstNonEmpty(...values: Array<unknown>): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function looksLikeLocalAttachmentPath(value?: string): boolean {
  if (!value) return false;
  const lower = value.trim().toLowerCase();
  const decoded = (() => {
    try { return decodeURIComponent(lower); } catch { return lower; }
  })();
  return decoded.startsWith("/mnt/data/") ||
         decoded.includes("/mnt/data/") ||
         decoded.startsWith("sandbox:") ||
         decoded.includes("sandbox:/") ||
         decoded.includes("/sandbox/") ||
         decoded.startsWith("attachment:") ||
         decoded.startsWith("blob:") ||
         decoded.startsWith("file://") ||
         new RegExp("^[A-Za-z]:[\\\\/]").test(value);
}

function normalizeUploadImageInput(image: McpUploadImageInput, index: number): {
  fileUrl?: string;
  imageBase64?: string;
  fileName: string;
  sourceKind?: "fileUrl" | "imageBase64";
  formats: Array<"feed" | "stories" | "square">;
  error?: string;
} {
  const fileUrl = firstNonEmpty(
    image.fileUrl,
    image.url,
    image.imageUrl,
    image.downloadUrl,
    image.file?.url,
    image.file?.imageUrl,
    image.file?.downloadUrl
  );
  const imageBase64 = firstNonEmpty(
    image.imageBase64,
    image.base64,
    image.dataUrl,
    image.bytes,
    image.content,
    image.data,
    image.file?.imageBase64,
    image.file?.base64,
    image.file?.dataUrl,
    image.file?.bytes,
    image.file?.content,
    image.file?.data
  );
  const fileName = firstNonEmpty(image.fileName, image.name, image.file?.fileName, image.file?.name)
    || `campaign-upload-${index + 1}.jpg`;
  const localPath = firstNonEmpty(image.filePath, image.path, image.file?.path);

  // Resolve formats: aceita array formats OU format único
  const formats: Array<"feed" | "stories" | "square"> = [];
  if (Array.isArray(image.formats) && image.formats.length > 0) {
    for (const f of image.formats) {
      if (["feed", "stories", "square"].includes(f)) formats.push(f);
    }
  }
  if (formats.length === 0 && image.format && ["feed", "stories", "square"].includes(image.format)) {
    formats.push(image.format);
  }
  if (formats.length === 0) formats.push("feed");

  if (fileUrl) {
    if (/^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(fileUrl)) {
      return { imageBase64: fileUrl, fileName, sourceKind: "imageBase64", formats };
    }
    if (looksLikeLocalAttachmentPath(fileUrl)) {
      return {
        fileName,
        formats,
        error:
          `Recebi "${fileUrl}" como caminho local do ambiente do cliente. ` +
          "O servidor MecProAI/Render não consegue ler /mnt/data, sandbox:, blob:, attachment: ou file:// diretamente; envie uma URL HTTPS pública/temporária baixável ou data:image/...;base64 com os bytes reais.",
      };
    }
    return { fileUrl, fileName, sourceKind: "fileUrl", formats };
  }

  if (imageBase64) {
    if (/^https?:\/\//i.test(imageBase64)) {
      return { fileUrl: imageBase64, fileName, sourceKind: "fileUrl", formats };
    }
    if (looksLikeLocalAttachmentPath(imageBase64)) {
      return {
        fileName,
        formats,
        error:
          `Recebi "${imageBase64}" dentro de imageBase64, mas isso é só um caminho local do cliente. ` +
          "Envie os bytes da imagem como data URL/base64 real ou uma URL HTTPS pública/temporária baixável.",
      };
    }
    const base64Clean = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "").trim();
    if (base64Clean.length < 64) {
      return {
        fileName,
        formats,
        error:
          "imageBase64/dataUrl não contém bytes suficientes de imagem. " +
          "Envie data:image/jpeg;base64,/9j/... ou use fileUrl/url/downloadUrl com uma URL HTTPS pública.",
      };
    }
    return { imageBase64, fileName, sourceKind: "imageBase64", formats };
  }

  if (localPath) {
    return {
      fileName,
      formats,
      error:
        `Recebi apenas o caminho local "${localPath}". ` +
        "Esse caminho existe no ambiente do ChatGPT, não no servidor MecProAI. Envie URL HTTPS pública/temporária baixável ou base64 real.",
    };
  }

  return {
    fileName,
    formats,
    error:
      "Informe uma imagem como fileUrl/url/downloadUrl, dataUrl/base64/imageBase64, ou file.url/file.dataUrl.",
  };
}

function orderCampaignPhotoInsights(
  photos: CampaignPhotoInsight[],
  featuredPhotoIndex?: number,
  photoOrder?: number[],
  segmentHint = "",
): CampaignPhotoInsight[] {
  if (photoOrder?.length) {
    const byOriginalIndex = new Map(photos.map((photo) => [photo.originalIndex, photo]));
    const ordered: CampaignPhotoInsight[] = [];
    for (const originalIndex of photoOrder) {
      const photo = byOriginalIndex.get(originalIndex);
      if (photo && !ordered.includes(photo)) ordered.push(photo);
    }
    for (const photo of photos) {
      if (!ordered.includes(photo)) ordered.push(photo);
    }
    return ordered.map((photo, idx) => ({ ...photo, isFeatured: idx === 0 }));
  }

  const featured = typeof featuredPhotoIndex === "number"
    ? photos.find((photo) => photo.originalIndex === featuredPhotoIndex)
    : undefined;
  const rest = photos
    .filter((photo) => photo !== featured)
    .sort((a, b) => {
      const roleA = classifyCampaignPhoto({ labels: a.labels, objects: a.objects, text_found: a.textFound, has_text: a.hasText }, a.originalIndex, photos.length, segmentHint);
      const roleB = classifyCampaignPhoto({ labels: b.labels, objects: b.objects, text_found: b.textFound, has_text: b.hasText }, b.originalIndex, photos.length, segmentHint);
      return roleA.orderWeight - roleB.orderWeight || a.originalIndex - b.originalIndex;
    });
  return [...(featured ? [featured] : []), ...rest].map((photo, idx) => ({ ...photo, isFeatured: idx === 0 }));
}

// Exportadas em server/carouselAudit.ts (13/09, publicação via chat) —
// mesmas 3 funções, reaproveitadas aqui via import. Extraídas pra fora
// deste arquivo porque importar delas DAQUI (mesmo só named exports)
// arrastava os efeitos colaterais do arquivo inteiro pra qualquer outro
// consumidor (confirmado: um teste em server/campaignPublish.ts falhava
// tentando conectar num banco real, sem nenhuma chamada de rede no
// próprio teste). Nenhum comportamento mudou, só o arquivo onde vivem.
// Achado real: "export {...} from" reexporta pra quem importa DE FORA
// deste arquivo, mas não traz os nomes pro escopo INTERNO — e a
// ferramenta publish_campaign, logo abaixo, ainda chama essas 3 funções
// diretamente. import normal resolve os dois casos.
import { getCreativeMedia, orderedCreativesForCarousel, auditCarouselCreatives } from "./carouselAudit";
import { removerPrecosForaDoPerfil, notaDePrecoRemovido } from "./precoDoPerfil";

// ── Escopo de acesso por API key ──────────────────────────────────────────
type McpScope = "read" | "write" | "publish";
const SCOPE_RANK: Record<McpScope, number> = { read: 0, write: 1, publish: 2 };

function hasScope(userScope: McpScope, required: McpScope): boolean {
  return SCOPE_RANK[userScope] >= SCOPE_RANK[required];
}

function scopeErrorContent(required: McpScope, userScope: McpScope) {
  return {
    content: [{
      type: "text" as const,
      text:
        `Esta API key tem escopo '${userScope}' e essa ferramenta exige '${required}'. ` +
        `Gere ou eleve o escopo de uma API key em Configurações → API Keys no MecProAI ` +
        `pra liberar esta ação.`,
    }],
    isError: true,
  };
}

type AdsConnectionPlatform = "meta" | "google" | "tiktok";

function getAppBaseUrl(): string {
  return (process.env.APP_URL || "https://www.mecproai.com").replace(/\/+$/, "");
}

function maskPublicId(value?: unknown): string | null {
  const raw = String(value || "").trim();
  if (!raw) return null;
  if (raw.length <= 8) return raw;
  return `${raw.slice(0, 4)}...${raw.slice(-4)}`;
}

function isActiveIntegration(integration: any): boolean {
  return !!integration && integration.isActive !== 0;
}

function buildPlatformConnectionStatus(platform: AdsConnectionPlatform, integration: any) {
  const appUrl = getAppBaseUrl();
  const active = isActiveIntegration(integration);
  const hasAccessToken = !!integration?.accessToken;
  const hasRefreshToken = !!integration?.refreshToken;
  const hasToken = hasAccessToken || hasRefreshToken;

  if (platform === "meta") {
    const hasAppId = !!(integration?.appId || process.env.META_APP_ID || process.env.FACEBOOK_APP_ID);
    const hasAppSecret = !!(integration?.appSecret || process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET);
    const hasAdAccount = !!integration?.adAccountId;
    const configured = hasAppId && hasAppSecret;
    const readyForPublish = active && hasAccessToken && hasAdAccount;
    const missing = [
      !configured ? "META_APP_ID/META_APP_SECRET ou FACEBOOK_APP_ID/FACEBOOK_APP_SECRET" : "",
      !hasAccessToken ? "OAuth/token Meta do usuario" : "",
      !hasAdAccount ? "adAccountId da conta de anuncios" : "",
    ].filter(Boolean);
    return {
      platform,
      label: "Meta Ads",
      configured,
      connected: active && hasAccessToken,
      readyForPublish,
      connectUrl: `${appUrl}/settings/meta`,
      savedAccount: maskPublicId(integration?.adAccountId),
      missing,
      viaMcp: {
        canInspectStatus: true,
        canOpenConnectionScreen: true,
        canCompleteOAuth: false,
        canPublishCampaign: readyForPublish,
        publishTool: "publish_campaign",
      },
      note: readyForPublish
        ? "Meta pronta para publicacao via MCP, respeitando confirmacao explicita do usuario."
        : "A conexao deve ser concluida na tela de Meta Ads para passar pelo consentimento OAuth/Business Manager.",
    };
  }

  if (platform === "google") {
    const hasClientId = !!(integration?.appId || process.env.GOOGLE_ADS_CLIENT_ID || process.env.GOOGLE_CLIENT_ID);
    const hasClientSecret = !!(integration?.appSecret || process.env.GOOGLE_ADS_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET);
    const hasDeveloperToken = !!(integration?.developerToken || process.env.GOOGLE_ADS_DEVELOPER_TOKEN);
    const hasCustomerId = !!integration?.accountId;
    const configured = hasClientId && hasClientSecret;
    const readyForApi = active && hasToken && hasDeveloperToken && hasCustomerId;
    const missing = [
      !configured ? "GOOGLE_ADS_CLIENT_ID/GOOGLE_ADS_CLIENT_SECRET ou GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET" : "",
      !hasDeveloperToken ? "GOOGLE_ADS_DEVELOPER_TOKEN" : "",
      !hasToken ? "OAuth/refresh_token Google Ads do usuario" : "",
      !hasCustomerId ? "Customer ID Google Ads" : "",
    ].filter(Boolean);
    return {
      platform,
      label: "Google Ads",
      configured,
      connected: active && hasToken,
      readyForPublish: readyForApi,
      readyForApi,
      connectUrl: `${appUrl}/settings/google`,
      savedAccount: maskPublicId(integration?.accountId),
      missing,
      viaMcp: {
        canInspectStatus: true,
        canOpenConnectionScreen: true,
        canCompleteOAuth: false,
        canPublishCampaign: readyForApi,
        publishTool: readyForApi ? "publish_google_campaign" : null,
      },
      note: readyForApi
        ? "Google Ads pronto. Publicacao de Pesquisa via publish_google_campaign (nasce PAUSADA; exige confirmacao explicita)."
        : "A conexao deve ser concluida na tela de Google Ads para obter refresh_token e selecionar Customer ID.",
    };
  }

  const hasClientKey = !!(integration?.appId || process.env.TIKTOK_CLIENT_KEY);
  const hasClientSecret = !!(integration?.appSecret || process.env.TIKTOK_CLIENT_SECRET);
  const hasAdvertiserId = !!integration?.accountId;
  const configured = hasClientKey && hasClientSecret;
  const readyForApi = active && hasAccessToken && hasAdvertiserId;
  const missing = [
    !configured ? "TIKTOK_CLIENT_KEY/TIKTOK_CLIENT_SECRET" : "",
    !hasAccessToken ? "OAuth/token TikTok do usuario" : "",
    !hasAdvertiserId ? "Advertiser ID TikTok" : "",
  ].filter(Boolean);
  return {
    platform,
    label: "TikTok Ads",
    configured,
    connected: active && hasAccessToken,
    readyForPublish: false,
    readyForApi,
    connectUrl: `${appUrl}/settings/tiktok`,
    savedAccount: maskPublicId(integration?.accountId),
    missing,
    viaMcp: {
      canInspectStatus: true,
      canOpenConnectionScreen: true,
      canCompleteOAuth: false,
      canPublishCampaign: readyForApi,
      publishTool: readyForApi ? "publish_tiktok_campaign" : null,
    },
    note: readyForApi
      ? "TikTok Ads pronto. Publicacao de trafego via publish_tiktok_campaign (nasce PAUSADA; exige confirmacao explicita)."
      : "A conexao deve ser concluida na tela de TikTok Ads para consentimento e advertiser id.",
  };
}

export function createMcpServerForUser(userId: number, scope: McpScope = "publish"): McpServer {
  const server = new McpServer({ name: "mecproai", version: "1.5.0" });

  async function getCaller() {
    const user = await db.getUserById(userId);
    if (!user) throw new Error("Usuário não encontrado.");
    return appRouter.createCaller({ req: {} as any, res: {} as any, user } as any);
  }

  /**
   * Conselho de faixa etaria a partir do historico real da conta.
   *
   * NUNCA bloqueia e NUNCA lanca: conselho e melhoria, nao pre-requisito. Falha
   * de rede, integracao ausente ou volume insuficiente devolve aviso, e a
   * geracao segue exatamente como seguia antes.
   *
   * Nao aplica nada por conta propria. A idade continua vindo de quem chama ou
   * do texto do modelo; isto aqui so diz o que o dado sustenta, e explicita
   * quando o dado nao sustenta nada — que, com orcamento de poucos reais por
   * dia, vai ser a resposta na maioria das vezes.
   */
  async function conselhoDeFaixaEtaria(idadePedida?: { min?: number; max?: number }) {
    const origem = (idadePedida?.min && idadePedida?.max)
      ? `informada na chamada (${idadePedida.min}-${idadePedida.max})`
      : "escrita pelo modelo, sem base em dado";
    try {
      const caller = await getCaller();
      const relatorio: any = await caller.unified.getFullReport({ platforms: ["meta"], period: "90d" } as any);
      const bruto: any[] = relatorio?.platforms?.meta?.breakdowns?.ageGender || [];
      const linhas = bruto.map((r: any) => ({
        faixa: String(r?.age || ""),
        impressoes: Number(r?.impressions || 0),
        // linkClicks e o clique que leva ao site; clicks inclui curtir e expandir.
        cliquesNoLink: Number(r?.linkClicks ?? r?.clicks ?? 0),
        resultados: Number(r?.landingPageViews || 0),
        gasto: Number(r?.spend || 0),
      }));
      const analise = analisarFaixaEtaria(linhas, { nomeDoResultado: "visualizacao da pagina" });
      return { ...analise, origemDaIdade: origem, aplicadaAutomaticamente: false };
    } catch (e: any) {
      log.warn("meta", "conselho de faixa etaria indisponivel, seguindo sem ele", { error: e?.message });
      return {
        temBase: false, recomendacao: null, faixas: [], taxaAgregada: 0,
        totalDeCliques: 0, totalDeResultados: 0,
        resumo: "Nao foi possivel ler o historico da conta para analisar faixa etaria.",
        avisos: [`Historico indisponivel: ${e?.message || "erro desconhecido"}.`],
        origemDaIdade: origem, aplicadaAutomaticamente: false,
      };
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // FASE 1 — tools de leitura
  // ═══════════════════════════════════════════════════════════════════════

  server.registerTool(
    "list_projects",
    {
      title: "Listar projetos",
      description:
        "Lista todos os projetos (clientes/negócios) do usuário autenticado. " +
        "Cada projeto pode ter uma ou mais campanhas. Use isso primeiro pra " +
        "descobrir os projectId antes de listar campanhas de um projeto específico.",
      inputSchema: {},
    },
    async () => {
      const projects = await db.getProjectsByUserId(userId);
      const summary = projects.map((p: any) => ({
        id: p.id,
        name: p.name,
        niche: p.niche || null,
        createdAt: p.createdAt,
      }));
      return {
        content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
        structuredContent: { projects: summary },
      };
    }
  );

  server.registerTool(
    "list_campaigns",
    {
      title: "Listar campanhas",
      description:
        "Lista campanhas do usuário autenticado. Se projectId for informado, " +
        "lista só as campanhas daquele projeto — senão, lista de todos os " +
        "projetos do usuário. Retorna resumo (id, nome, status, orçamento); " +
        "use get_campaign pra detalhe completo de uma campanha específica.",
      inputSchema: {
        projectId: z.number().int().positive().optional()
          .describe("ID do projeto (opcional). Sem isso, lista campanhas de todos os projetos do usuário."),
      },
    },
    async ({ projectId }) => {
      let projectIds: number[];
      if (projectId) {
        const project = await db.getProjectById(projectId);
        if (!project || (project as any).userId !== userId) {
          return {
            content: [{ type: "text", text: `Projeto ${projectId} não encontrado ou não pertence a este usuário.` }],
            isError: true,
          };
        }
        projectIds = [projectId];
      } else {
        const projects = await db.getProjectsByUserId(userId);
        projectIds = projects.map((p: any) => p.id);
      }

      const all: any[] = [];
      for (const pid of projectIds) {
        const camps = await db.getCampaignsByProjectId(pid);
        for (const c of camps as any[]) {
          all.push({
            id: c.id,
            projectId: c.projectId,
            name: c.name,
            publishStatus: c.publishStatus || "draft",
            generatedAt: c.generatedAt,
            suggestedBudgetDaily: c.suggestedBudgetDaily ?? null,
            suggestedBudgetMonthly: c.suggestedBudgetMonthly ?? null,
            metaCampaignId: c.metaCampaignId || null,
          });
        }
      }
      return {
        content: [{ type: "text", text: JSON.stringify(all, null, 2) }],
        structuredContent: { campaigns: all },
      };
    }
  );

  server.registerTool(
    "get_campaign",
    {
      title: "Detalhar campanha",
      description:
        "Retorna detalhes completos de uma campanha específica — objetivo, " +
        "orçamento, status de publicação, e um resumo de quantos ad sets e " +
        "criativos ela tem. Só funciona se a campanha pertencer ao usuário " +
        "autenticado.",
      inputSchema: {
        campaignId: z.number().int().positive().describe("ID da campanha (obtido via list_campaigns)."),
      },
    },
    async ({ campaignId }) => {
      const c: any = await db.getCampaignById(campaignId);
      if (!c) {
        return { content: [{ type: "text", text: `Campanha ${campaignId} não encontrada.` }], isError: true };
      }
      const project: any = await db.getProjectById(c.projectId);
      if (!project || project.userId !== userId) {
        return { content: [{ type: "text", text: `Campanha ${campaignId} não pertence a este usuário.` }], isError: true };
      }

      const adSets  = (() => { try { return JSON.parse(c.adSets || "[]"); } catch { return []; } })();
      const creatives = (() => { try { return JSON.parse(c.creatives || "[]"); } catch { return []; } })();

      const detail = {
        id: c.id,
        projectId: c.projectId,
        projectName: project.name,
        name: c.name,
        objective: c.objective || null,
        publishStatus: c.publishStatus || "draft",
        generatedAt: c.generatedAt,
        publishedAt: c.publishedAt || null,
        suggestedBudgetDaily: c.suggestedBudgetDaily ?? null,
        suggestedBudgetMonthly: c.suggestedBudgetMonthly ?? null,
        durationDays: c.durationDays ?? null,
        metaCampaignId: c.metaCampaignId || null,
        metaAdSetId: c.metaAdSetId || null,
        metaAdId: c.metaAdId || null,
        metaCreativeId: c.metaCreativeId || null,
        adSetsCount: Array.isArray(adSets) ? adSets.length : 0,
        creativesCount: Array.isArray(creatives) ? creatives.length : 0,
        adSets,
        creatives,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(detail, null, 2) }],
        structuredContent: detail,
      };
    }
  );

  server.registerTool(
    "get_campaign_metrics",
    {
      title: "Métricas diárias de uma campanha",
      description:
        "Retorna a série temporal diária de performance real da Meta " +
        "(impressões, cliques, gasto, CTR, CPC, CPM, alcance, frequência, " +
        "leads, compras, ROAS) para uma campanha já publicada. Útil pra " +
        "analisar tendência ao longo do tempo, não só o total acumulado. " +
        "Só funciona se a campanha pertencer ao usuário autenticado.",
      inputSchema: {
        campaignId: z.number().int().positive().describe("ID da campanha (obtido via list_campaigns)."),
        days: z.number().int().min(1).max(90).optional()
          .describe("Quantos dias pra trás buscar (padrão: 30, máximo: 90)."),
      },
    },
    async ({ campaignId, days }) => {
      const c: any = await db.getCampaignById(campaignId);
      if (!c) {
        return { content: [{ type: "text", text: `Campanha ${campaignId} não encontrada.` }], isError: true };
      }
      const project: any = await db.getProjectById(c.projectId);
      if (!project || project.userId !== userId) {
        return { content: [{ type: "text", text: `Campanha ${campaignId} não pertence a este usuário.` }], isError: true };
      }

      const rows = await db.getCampaignMetricsDaily(campaignId, days || 30);
      if (rows.length === 0) {
        return {
          content: [{
            type: "text",
            text: `Nenhuma métrica diária registrada ainda para a campanha ${campaignId}. ` +
              `Isso é normal se a campanha foi publicada recentemente (o sync roda a cada 24h) ` +
              `ou se ela não está ativa na Meta no momento.`,
          }],
        };
      }
      return {
        content: [{ type: "text", text: JSON.stringify(rows, null, 2) }],
        structuredContent: { campaignId, days: days || 30, metrics: rows },
      };
    }
  );

  // ── Vendas reais (Kiwify / Hotmart) ────────────────────────────────────
  // Orquestra trpc.sales.* via createCaller (regra de negocio fica no router).
  server.registerTool(
    "create_sales_webhook",
    {
      title: "Criar webhook de vendas (Kiwify/Hotmart)",
      description:
        "Cria uma URL secreta de webhook para um projeto receber as vendas reais " +
        "da Kiwify ou da Hotmart. Cole a URL retornada na plataforma (Kiwify: " +
        "Apps > Webhooks; Hotmart: Ferramentas > Webhook). Cada venda passa a ser " +
        "atribuida a campanha MecProAI pelas UTMs (utm_campaign=mp{id}) que o " +
        "MecProAI coloca nos anuncios de site. Retorna a URL uma vez: trate como senha.",
      inputSchema: {
        projectId: z.number().int().positive().describe("ID do projeto (list_projects)."),
        provider: z.enum(["kiwify", "hotmart"]).describe("Plataforma de venda."),
        verifySecret: z.string().max(200).optional()
          .describe("Opcional. Hotmart: o hottok da conta. Kiwify: o token do webhook, para validar a assinatura."),
      },
    },
    async ({ projectId, provider, verifySecret }) => {
      if (!hasScope(scope, "write")) return scopeErrorContent("write", scope);
      try {
        const caller = await getCaller();
        const created: any = await (caller as any).sales.createIntegration({ projectId, provider, verifySecret });
        return {
          content: [{ type: "text", text: JSON.stringify(created, null, 2) }],
          structuredContent: created,
        };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Nao foi possivel criar o webhook: ${e?.message}` }], isError: true };
      }
    }
  );

  server.registerTool(
    "get_sales_report",
    {
      title: "Relatorio de vendas reais por campanha",
      description:
        "Vendas aprovadas, reembolsos, receita, gasto, custo por venda e ROAS por " +
        "campanha de um projeto, a partir dos webhooks de venda (Kiwify/Hotmart). " +
        "A linha com campaignId null sao vendas sem atribuicao. Tambem lista os " +
        "ultimos eventos recebidos, util para conferir se o webhook esta chegando.",
      inputSchema: {
        projectId: z.number().int().positive().describe("ID do projeto (list_projects)."),
        days: z.number().int().min(1).max(365).optional().describe("Periodo em dias (padrao 30)."),
      },
    },
    async ({ projectId, days }) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      try {
        const caller = await getCaller();
        const [summary, recent, integrations] = await Promise.all([
          (caller as any).sales.summary({ projectId, days }),
          (caller as any).sales.recentEvents({ projectId, limit: 10 }),
          (caller as any).sales.listIntegrations({ projectId }),
        ]);
        const result = {
          summary,
          recentEvents: recent,
          integrations: (integrations as any[]).map((i) => ({
            id: i.id, provider: i.provider, active: i.active, lastEventAt: i.lastEventAt,
          })),
        };
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
        };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Nao foi possivel ler as vendas: ${e?.message}` }], isError: true };
      }
    }
  );

  server.registerTool(
    "verificar_texto_da_campanha",
    {
      title: "Conferir se a copy vai sair cortada no anúncio",
      description:
        "Mede os textos de uma campanha contra os limites da Meta ANTES de " +
        "publicar, e diz o que ficaria escondido atrás do \"Ver mais\". Existe " +
        "porque a Meta aceita texto que o feed corta: a API devolve sucesso e " +
        "nenhuma validação falha, então só uma checagem deliberada pega isso. " +
        "Separa dois casos: acima do máximo rígido a Meta recusaria a " +
        "publicação; acima da dobra visível o anúncio publica mas o texto some " +
        "da tela. Também confere ONDE o preço aparece, que foi o problema real " +
        "da campanha 804, onde nenhum campo estourava limite e mesmo assim o " +
        "preço ficava invisível. Não altera nada. Use antes de publicar, e " +
        "sempre que o usuário perguntar se a copy está boa para o anúncio.",
      inputSchema: {
        campaignId: z.number().int().positive().describe("ID local da campanha no MecProAI, ex: 804."),
      },
    },
    async ({ campaignId }) => {
      const campaign: any = await db.getCampaignById(campaignId);
      if (!campaign) {
        return { content: [{ type: "text", text: `Campanha ${campaignId} nao encontrada.` }], isError: true };
      }
      const project: any = await db.getProjectById(campaign.projectId);
      if (!project || project.userId !== userId) {
        return { content: [{ type: "text", text: `Campanha ${campaignId} nao pertence a este usuario.` }], isError: true };
      }
      const criativos: any[] = (() => { try { return JSON.parse(campaign.creatives || "[]"); } catch { return []; } })();
      if (!criativos.length) {
        return {
          content: [{ type: "text", text: `Campanha ${campaignId} nao tem criativos gerados; nao ha texto para conferir.` }],
          structuredContent: { ok: true, bloqueios: [], avisos: [] },
        };
      }

      const analise = analisarTextosDaCampanha(criativos);
      const linhas: string[] = [];
      if (analise.bloqueios.length) {
        linhas.push("BLOQUEIA a publicação (a Meta recusaria):", ...analise.bloqueios.map((b) => `- ${b}`), "");
      }
      if (analise.avisos.length) {
        linhas.push("NÃO bloqueia, mas o texto some da tela:", ...analise.avisos.map((a) => `- ${a}`), "");
      }
      if (!analise.bloqueios.length && !analise.avisos.length) {
        linhas.push("Nenhum texto seria cortado nem recusado.", "");
      }
      for (const c of analise.porCriativo) {
        const campos = c.achados
          .map((a) => `${a.rotulo} ${a.comprimento}/${a.visivel} visíveis (máx ${a.maximo})`)
          .join("; ");
        const preco = c.oferta.encontrado
          ? ` | preço ${c.oferta.texto} no caractere ${c.oferta.posicao}${c.oferta.antesDaDobra ? "" : " (DEPOIS da dobra)"}`
          : " | sem preço no texto";
        linhas.push(`Criativo ${c.indice}: ${campos}${preco}`);
      }

      return { content: [{ type: "text", text: linhas.join("\n") }], structuredContent: analise as any };
    }
  );

  server.registerTool(
    "analisar_publico_por_idade",
    {
      title: "Analisar público por idade (com teste de significância)",
      description:
        "Analisa, a partir do histórico real da conta na Meta, quais faixas de " +
        "idade merecem orçamento, e devolve uma faixa sugerida. Julga pelo " +
        "resultado DEPOIS do clique (visualização da página), não pelo CTR, " +
        "porque CTR alto com aproveitamento baixo é comum em faixas mais " +
        "velhas e escolher por CTR erra. Só reprova uma faixa quando a falta " +
        "de resultado é improvável por azar, e diz abertamente 'sem base' " +
        "quando o volume não permite conclusão, o que é o caso normal com " +
        "orçamento baixo. Não altera campanha nenhuma: só recomenda. Use " +
        "antes de criar campanha ou quando o usuário perguntar qual idade usar.",
      inputSchema: {
        period: z.enum(["7d", "30d", "90d"]).optional()
          .describe("Janela do histórico. Padrão: 90d, porque faixa etária precisa de volume acumulado."),
      },
    },
    async ({ period }) => {
      let caller;
      try {
        caller = await getCaller();
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao autenticar: ${e.message}` }], isError: true };
      }
      try {
        const relatorio: any = await caller.unified.getFullReport({
          platforms: ["meta"], period: period || "90d",
        } as any);
        const bruto: any[] = relatorio?.platforms?.meta?.breakdowns?.ageGender || [];
        if (!bruto.length) {
          return {
            content: [{ type: "text", text: "Sem quebra por idade no período: ou a integração Meta não está configurada, ou nenhuma campanha entregou impressões. Nada a analisar." }],
            structuredContent: { temBase: false, recomendacao: null, faixas: [] },
          };
        }
        const analise = analisarFaixaEtaria(
          bruto.map((r: any) => ({
            faixa: String(r?.age || ""),
            impressoes: Number(r?.impressions || 0),
            cliquesNoLink: Number(r?.linkClicks ?? r?.clicks ?? 0),
            resultados: Number(r?.landingPageViews || 0),
            gasto: Number(r?.spend || 0),
          })),
          { nomeDoResultado: "visualizacao da pagina" },
        );

        const linhas = analise.faixas.map((f) =>
          `${f.faixa.padEnd(6)} ${String(f.impressoes).padStart(6)} impr  ${String(f.cliquesNoLink).padStart(4)} cliques  ` +
          `${String(f.resultados).padStart(3)} result  esperado ${f.esperado.toFixed(1).padStart(5)}  ` +
          `${f.veredicto.toUpperCase().padEnd(11)} ${f.motivo}`,
        );
        const texto = [
          analise.resumo,
          "",
          ...linhas,
          ...(analise.avisos.length ? ["", "Avisos:", ...analise.avisos.map((a) => `- ${a}`)] : []),
          "",
          analise.recomendacao
            ? `Sugestão: ageMin ${analise.recomendacao.min}, ageMax ${analise.recomendacao.max}. Nada foi alterado; aplique você.`
            : "Nenhuma sugestão: o dado não sustenta decisão de idade.",
        ].join("\n");

        return { content: [{ type: "text", text: texto }], structuredContent: analise as any };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao analisar público por idade: ${e.message}` }], isError: true };
      }
    }
  );

  server.registerTool(
    "get_full_ads_report",
    {
      title: "Relatório completo Meta / Google / TikTok",
      description:
        "Traz um relatório completo e granular de métricas de anúncios, " +
        "direto das APIs oficiais Meta Ads, Google Ads e TikTok Ads — não do " +
        "MCP padrão de cada plataforma. Inclui totais consolidados, métricas " +
        "por campanha, e quebras (breakdowns) por idade/gênero, " +
        "posicionamento/plataforma e dispositivo (Meta), por dispositivo " +
        "com conversões reais (Google), e por idade/gênero (TikTok). Use " +
        "quando o usuário pedir 'relatório', 'métricas', 'performance' ou " +
        "'como estão minhas campanhas' na Meta, Google ou TikTok. Requer " +
        "que a integração da plataforma já esteja configurada em " +
        "Configurações — plataformas sem integração aparecem no relatório " +
        "com configured:false, sem quebrar o restante.",
      inputSchema: {
        platforms: z.array(z.enum(["meta", "google", "tiktok"])).optional()
          .describe("Quais plataformas incluir. Padrão: todas as três (meta, google, tiktok)."),
        period: z.enum(["7d", "30d", "90d"]).optional()
          .describe("Janela de tempo do relatório. Padrão: 30d."),
      },
    },
    async ({ platforms, period }) => {
      let caller;
      try {
        caller = await getCaller();
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao autenticar: ${e.message}` }], isError: true };
      }
      try {
        const result = await caller.unified.getFullReport({
          platforms: platforms || ["meta", "google", "tiktok"],
          period: period || "30d",
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          structuredContent: result as any,
        };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao gerar relatório: ${e.message}` }], isError: true };
      }
    }
  );

  const getPlatformConnectionsToolConfig = {
    title: "Diagnosticar conexoes Meta, Google e TikTok",
    description:
      "Audita as conexoes de Meta Ads, Google Ads e TikTok Ads do usuario autenticado " +
      "sem retornar tokens. Use antes de gerar relatorios, publicar ou tentar conectar " +
      "uma plataforma via MCP. Retorna o que ja esta configurado, o que falta, quais " +
      "acoes sao possiveis por MCP e a URL interna do MecProAI para concluir OAuth.",
    inputSchema: {
      platforms: z.array(z.enum(["meta", "google", "tiktok"])).optional()
        .describe("Plataformas a auditar. Padrao: meta, google e tiktok."),
    },
  };

  const getPlatformConnectionsHandler = async ({ platforms }: { platforms?: AdsConnectionPlatform[] }) => {
    const selected = platforms?.length ? platforms : ["meta", "google", "tiktok"] as AdsConnectionPlatform[];
    const results = await Promise.all(selected.map(async (platform) => {
      // Meta passa pelo resolvedor (sem projeto: conexão do usuário, como antes).
      const integration = platform === "meta"
        ? await resolverIntegracaoMeta({ userId }).catch(() => null)
        : await db.getApiIntegration(userId, platform).catch(() => null);
      return buildPlatformConnectionStatus(platform, integration);
    }));

    const summary = results.map((item) => {
      const status = item.readyForPublish
        ? "pronta para publicar via MCP"
        : item.connected
          ? "conectada, mas com limite operacional"
          : item.configured
            ? "configurada no servidor, aguardando OAuth do usuario"
            : "nao configurada";
      const missing = item.missing.length ? ` Faltando: ${item.missing.join(", ")}.` : "";
      return `- ${item.label}: ${status}.${missing} Abrir: ${item.connectUrl}`;
    }).join("\n");

    return {
      content: [{
        type: "text" as const,
        text:
          `Diagnostico de conexoes MCP/Ads:\n${summary}\n\n` +
          `Observacao: o MCP nao deve capturar senha/token OAuth pelo chat. ` +
          `Ele pode auditar, orientar e publicar onde ja existe credencial valida; ` +
          `o consentimento de Meta, Google e TikTok continua na tela segura do MecProAI.`,
      }],
      structuredContent: { platforms: results },
    };
  };

  server.registerTool("get_platform_connections", getPlatformConnectionsToolConfig, getPlatformConnectionsHandler);
  server.registerTool("MECPROAI.get_platform_connections", {
    ...getPlatformConnectionsToolConfig,
    title: "MECPROAI.get_platform_connections",
  }, getPlatformConnectionsHandler);
  server.registerTool("mecproai.get_platform_connections", {
    ...getPlatformConnectionsToolConfig,
    title: "mecproai.get_platform_connections",
  }, getPlatformConnectionsHandler);

  // ═══════════════════════════════════════════════════════════════════════
  // FASE 2 — tools de escrita
  // ═══════════════════════════════════════════════════════════════════════

  server.registerTool(
    "create_project",
    {
      title: "Criar projeto (cliente)",
      description:
        "Cria um novo projeto no MecProAI — o 'container' que representa um " +
        "cliente/negócio. Toda campanha precisa pertencer a um projeto. Use " +
        "list_projects primeiro pra checar se o cliente já não tem um projeto.",
      inputSchema: {
        name: z.string().min(2).describe("Nome do projeto/cliente (ex: 'Clínica Dr. Silva')."),
        description: z.string().optional().describe("Descrição breve opcional."),
      },
    },
    async ({ name, description }) => {
      if (!hasScope(scope, "write")) return scopeErrorContent("write", scope);
      const check = await db.checkPlanLimit(userId, "projects");
      if (!check.allowed) {
        return { content: [{ type: "text", text: `Não foi possível criar: ${check.reason}` }], isError: true };
      }
      const project: any = await db.createProject({ name, description, userId } as any);
      return {
        content: [{ type: "text", text: `Projeto criado: "${project.name}" (id: ${project.id})` }],
        structuredContent: { id: project.id, name: project.name },
      };
    }
  );

  server.registerTool(
    "set_client_profile",
    {
      title: "Definir perfil do cliente",
      description:
        "Preenche ou atualiza o perfil do cliente de um projeto — nicho, público-alvo, " +
        "dor principal, proposta de valor, objeções, site. Quanto mais completo, melhor " +
        "a qualidade da copy que a IA do MecProAI vai gerar. Chame isso ANTES de " +
        "generate_campaign — a geração usa esses dados como contexto principal.",
      inputSchema: {
        projectId: z.number().int().positive().describe("ID do projeto (de create_project ou list_projects)."),
        companyName: z.string().describe("Nome da empresa/cliente."),
        niche: z.string().describe("Nicho/segmento de mercado (ex: 'clínica odontológica', 'e-commerce de moda')."),
        productService: z.string().describe("O que a empresa vende — produto ou serviço."),
        targetAudience: z.string().optional().describe("Público-alvo (ex: 'mulheres 25-45, classe B/C, interessadas em bem-estar')."),
        mainPain: z.string().optional().describe("Principal dor/problema que o público tem."),
        desiredTransformation: z.string().optional().describe("O que o público quer alcançar/se tornar."),
        uniqueValueProposition: z.string().optional().describe("O que diferencia essa empresa da concorrência."),
        mainObjections: z.string().optional().describe("Principais objeções de compra que o público costuma ter."),
        campaignObjective: z.enum(["leads", "sales", "branding", "traffic", "engagement"]).optional(),
        monthlyBudget: z.number().optional().describe("Orçamento mensal de mídia em reais."),
        websiteUrl: z.string().optional().describe("Site da empresa (com ou sem https://)."),
        socialLinks: z.string().optional().describe("Links de redes sociais (Instagram, Facebook etc), texto livre."),
        businessScope: z.enum(["local", "regional", "national", "global"]).optional(),
        city: z.string().optional(),
        state: z.string().optional(),
        country: z.string().optional(),
      },
    },
    async (input) => {
      if (!hasScope(scope, "write")) return scopeErrorContent("write", scope);
      const { salvarPerfilPeloMcp } = await import("./mcpPerfil");
      return salvarPerfilPeloMcp(db as any, userId, input);
    }
  );

  server.registerTool(
    "assess_campaign_briefing",
    {
      title: "Avaliar briefing de campanha",
      description:
        "Verifica se o projeto tem informacoes suficientes para gerar uma campanha com boa chance " +
        "de performance. Use antes de generate_campaign. Retorna score, itens obrigatorios, " +
        "perguntas recomendadas e o que falta conforme o objetivo: leads, vendas, trafego, " +
        "engajamento ou reconhecimento.",
      inputSchema: {
        projectId: z.number().int().positive().describe("ID do projeto."),
        action: z.enum(["generate", "media", "publish", "optimize"]).optional().describe("Acao que voce pretende executar: generate, media, publish ou optimize."),
        objective: z.string().optional().describe("Objetivo: leads, sales, traffic, engagement ou branding."),
        platform: z.string().optional().describe("Plataforma: meta, google, tiktok, both ou all."),
        budget: z.number().optional().describe("Orcamento total em reais."),
        duration: z.number().int().optional().describe("Duracao em dias."),
        extraContext: z.string().optional(),
        mediaFormat: z.string().optional().describe("Formato pretendido: image, video, carousel/carrossel ou mixed."),
        destinationUrl: z.string().optional().describe("URL de destino, se houver."),
        whatsapp: z.string().optional().describe("WhatsApp de atendimento, se houver."),
        hasLeadForm: z.boolean().optional().describe("Indica se ja existe formulario de lead."),
        hasImages: z.boolean().optional().describe("Indica se ja existem imagens anexadas/subidas."),
        hasVideos: z.boolean().optional().describe("Indica se ja existem videos anexados/subidos."),
        creativesCount: z.number().int().optional().describe("Quantidade de criativos/cards ja gerados."),
        creatives: z.array(z.any()).optional().describe("Criativos/cards ja gerados para auditar repeticao de headline, copy e midia antes da publicacao."),
        mediaUrls: z.array(z.string()).optional().describe("URLs de imagens/videos reais associados aos cards."),
        factValidationStatus: z.enum(["passed", "failed"]).optional().describe("Resultado do fact guard, se ja existir."),
        metaPublishConfirmed: z.boolean().optional().describe("Use true apenas quando o usuario confirmou publicar na Meta."),
        adSetsCount: z.number().int().min(1).max(10).optional().describe("Numero real de conjuntos de anuncios da campanha gerada, para checar o orcamento pedido contra o minimo por conjunto da Meta antes de publicar. Se omitido, assume 3 (estrutura padrao Frio/Morno/Remarketing)."),
        creativeMode: z.enum(["auto", "upload"]).optional(),
        uploadedImages: z.array(z.string()).optional().describe("URLs publicas das fotos que serao usadas."),
        realPhotosBase64: z.array(z.object({
          imageBase64: z.string(),
          fileName: z.string().optional(),
        })).optional().describe("Fotos em base64, se houver."),
        featuredPhotoIndex: z.number().int().min(0).max(9).optional().describe("Foto escolhida como destaque/capa, começando em 0."),
        photoOrder: z.array(z.number().int().min(0).max(9)).optional().describe("Ordem manual das fotos por índice original, começando em 0."),
        locationMode: z.enum(["brasil", "paises", "raio", "cidade"]).optional(),
        regions: z.array(z.string()).optional(),
        countries: z.array(z.string()).optional(),
        geoCity: z.string().optional(),
        geoRadius: z.number().optional(),
        leadForm: z.any().optional(),
      },
    },
    async (input) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      const project: any = await db.getProjectById(input.projectId);
      if (!project || project.userId !== userId) {
        return { content: [{ type: "text", text: `Projeto ${input.projectId} não encontrado ou não pertence a este usuário.` }], isError: true };
      }
      const clientProfile = await db.getClientProfile(input.projectId);
      const readiness = evaluateCampaignBriefingReadiness(input, clientProfile);
      const gateReport = evaluateCampaignQualityGates(input, clientProfile, project);
      return {
        content: [{ type: "text", text: `${formatBriefingReadinessText(readiness)}\n\n${formatQualityGateText(gateReport)}` }],
        structuredContent: {
          ...readiness,
          qualityGateReport: gateReport,
        },
      };
    }
  );

  server.registerTool(
    "record_operational_lesson",
    {
      title: "Registrar licao operacional",
      description:
        "Registra ou refina uma licao persistente do MecProAI para ser reutilizada em geracao, " +
        "midia, publicacao, otimizacao, MCP, Meta ou quality gates. Use para bugs reais, regras " +
        "confirmadas e padroes de campanha. Nao use para salvar fatos especificos de uma campanha como se fossem regra geral.",
      inputSchema: {
        id: z.string().optional().describe("ID estavel opcional. Se omitido, o sistema gera um ID pelo modulo/escopo/gatilho."),
        module: z.string().describe("Modulo afetado, ex: campaigns, creative, media, mcp, meta, quality."),
        scope: z.enum(["generation", "media", "publish", "optimization", "mcp", "meta", "quality"]).describe("Onde a licao deve ser aplicada."),
        segment: z.string().optional().describe("Segmento opcional, ex: imoveis, venda de doces, academia."),
        objective: z.string().optional().describe("Objetivo opcional, ex: leads, sales, traffic."),
        trigger: z.string().describe("Quando aplicar a licao."),
        lesson: z.string().describe("Regra/processo a reutilizar. Deve ser uma licao geral, nao um fato privado de campanha."),
        source: z.string().optional().describe("Origem da licao: campanha, commit, incidente, auditoria ou conversa."),
        confidence: z.number().min(0).max(1).optional().describe("Confianca de 0 a 1."),
        status: z.enum(["active", "archived"]).optional(),
      },
    },
    async (input) => {
      if (!hasScope(scope, "write")) return scopeErrorContent("write", scope);
      const lesson = await refineOperationalLesson(input);
      return {
        content: [{
          type: "text",
          text: `Licao operacional salva: ${lesson.id}. Ela sera reutilizada como regra de processo, nao como fato de campanha.`,
        }],
        structuredContent: lesson,
      };
    }
  );

  server.registerTool(
    "list_operational_lessons",
    {
      title: "Listar licoes operacionais",
      description:
        "Lista licoes persistentes que o MecProAI pode reutilizar como contexto de processo. " +
        "Use antes de alterar fluxos de campanha, criativos, midia, MCP, Meta ou quality gates.",
      inputSchema: {
        modules: z.array(z.string()).optional().describe("Filtrar por modulos, ex: campaigns, creative, media."),
        scopes: z.array(z.enum(["generation", "media", "publish", "optimization", "mcp", "meta", "quality"])).optional(),
        segment: z.string().optional(),
        objective: z.string().optional(),
        limit: z.number().int().min(1).max(30).optional(),
      },
    },
    async (input) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      const lessons = await getOperationalLessons(input);
      return {
        content: [{
          type: "text",
          text: lessons.length
            ? lessons.map((lesson, index) => `${index + 1}. ${lesson.id} [${lesson.module}/${lesson.scope}] ${lesson.lesson}`).join("\n")
            : "Nenhuma licao operacional encontrada para esses filtros.",
        }],
        structuredContent: { lessons },
      };
    }
  );

  // ── get_generation_status: estado da geracao e id da campanha quando ela termina ──────────────
  server.registerTool(
    "get_generation_status",
    {
      title: "Estado da geração de campanha",
      description:
        "Consulta se a geração de campanha de um projeto ainda está rodando, terminou ou falhou. " +
        "Use depois de generate_campaign responder 'gerando'. Quando termina, devolve o id da campanha. " +
        "Só leitura.",
      inputSchema: { projectId: z.number().int().positive() },
    },
    async ({ projectId }) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      const project: any = await db.getProjectById(projectId);
      if (!project || project.userId !== userId) {
        return { content: [{ type: "text", text: `Projeto ${projectId} não encontrado ou não pertence a este usuário.` }], isError: true };
      }
      const { lerGeracao } = await import("./generationStatus");
      const leitura: any = lerGeracao(userId, projectId);
      if (!leitura) {
        return { content: [{ type: "text", text: "Nenhuma geração recente neste projeto. Confira list_campaigns para ver as campanhas existentes." }], structuredContent: { estado: "nenhuma", projectId, campaignId: null } };
      }
      if (leitura.estado === "concluida") {
        return { content: [{ type: "text", text: `Geração concluída. Campanha id ${leitura.campaignId}. Ainda não publicada na Meta.` }], structuredContent: { estado: "concluida", projectId, campaignId: leitura.campaignId } };
      }
      if (leitura.estado === "erro") {
        return { content: [{ type: "text", text: `A geração falhou: ${leitura.mensagem}` }], structuredContent: { estado: "erro", projectId, campaignId: null, codigo: leitura.codigo, mensagem: leitura.mensagem } };
      }
      return { content: [{ type: "text", text: `Ainda gerando (etapa ${leitura.indice} de ${leitura.total}: ${leitura.rotulo}). Consulte de novo em instantes.` }], structuredContent: { estado: "gerando", projectId, campaignId: null, etapa: leitura.etapa, percentual: leitura.percentual } };
    }
  );

  // ── generate_campaign (melhorado: timeout inclui upload) ───────────────
  server.registerTool(
    "generate_campaign",
    {
      title: "Gerar campanha",
      description:
        "Dispara o motor de geração de campanha do MecProAI — a mesma lógica de IA " +
        "que roda quando alguém clica 'gerar' na interface (copy, criativos, orçamento " +
        "por ad set, auditoria de qualidade). NÃO publica na Meta — só cria o rascunho " +
        "da campanha. Chame assess_campaign_briefing antes para saber se precisa perguntar " +
        "objetivo, orcamento, destino, publico, oferta ou foto destaque. Chame set_client_profile " +
        "antes, se o projeto ainda não tiver perfil preenchido — a qualidade da copy depende disso. " +
        "Responde em até ~40s: se a geração ainda estiver rodando, devolve estado 'gerando' (sem erro de tempo) e a geração segue no servidor; use get_generation_status para obter o id da campanha.",
      inputSchema: {
        projectId: z.number().int().positive(),
        name: z.string().describe("Nome da campanha."),
        objective: z.string().describe("Objetivo (ex: 'sales', 'leads', 'traffic', 'branding')."),
        platform: z.string().describe("Plataforma (ex: 'meta', 'google', 'tiktok')."),
        budget: z.number().positive().describe("Orçamento total em reais."),
        duration: z.number().int().positive().describe("Duração em dias."),
        extraContext: z.string().optional().describe("Contexto adicional livre pra IA considerar."),
        ageMin: z.number().int().min(13).max(65).optional(),
        ageMax: z.number().int().min(18).max(65).optional(),
        locationMode: z.enum(["brasil", "paises", "raio", "cidade"]).optional(),
        regions: z.array(z.string()).optional().describe("Estados do Brasil (sigla), se locationMode='brasil'."),
        countries: z.array(z.string()).optional().describe("Países, se locationMode='paises'."),
        geoCity: z.string().optional().describe("Cidade, se locationMode='raio'."),
        geoRadius: z.number().optional().describe("Raio em km, se locationMode='raio'."),
        mediaFormat: z.string().optional().describe("Formato de mídia (ex: 'image', 'video', 'carousel', 'mixed')."),
        audienceProfile: z.string().optional(),
        uploadedImages: z.array(z.string()).optional().describe(
          "URLs https públicas das fotos reais do cliente. Combina com realPhotosBase64 se ambos " +
          "forem informados. Quando informado, cada criativo usa UMA foto real em vez de gerar por " +
          "IA, e a quantidade de criativos passa a acompanhar a quantidade de fotos (a menos que " +
          "numCreatives seja informado)."
        ),
        realPhotosBase64: z.array(z.object({
          imageBase64: z.string().describe("Conteúdo da foto em base64 (com ou sem prefixo data:image/...;base64,)."),
          fileName: z.string().optional().describe("Nome do arquivo, com extensão (ex: foto-cliente-1.jpg)."),
        })).optional().describe(
          "Fotos reais do cliente enviadas em base64 (ex: fotos que o usuário mandou direto na " +
          "conversa) — sobe cada uma pro Cloudinary automaticamente ANTES de gerar a campanha, sem " +
          "precisar gerar primeiro e trocar imagem depois. Cada JPEG/PNG/WEBP até 12MB. Combina com " +
          "uploadedImages se ambos forem informados (essas entram depois das URLs já públicas)."
        ),
        featuredPhotoIndex: z.number().int().min(0).max(9).optional().describe(
          "Índice da foto escolhida pelo usuário como destaque/capa do carrossel, começando em 0. " +
          "Se omitido, o sistema escolhe automaticamente pela análise visual."
        ),
        photoOrder: z.array(z.number().int().min(0).max(9)).optional().describe(
          "Ordem manual opcional das fotos, usando os índices originais começando em 0. " +
          "Quando informado, tem prioridade sobre a ordenação automática."
        ),
        numCreatives: z.number().int().min(2).max(10).optional().describe(
          "Quantidade de criativos a gerar (2-10). Se omitido: usa 1 por foto (uploadedImages + " +
          "realPhotosBase64 combinadas), ou 4 (padrão) se nenhuma foto real for informada. Cada " +
          "criativo recebe copy própria e distinta — é isso que evita headline/texto repetido entre " +
          "os cards de um carrossel."
        ),
      },
    },
    async (input) => {
      if (!hasScope(scope, "write")) return scopeErrorContent("write", scope);
      const project: any = await db.getProjectById(input.projectId);
      if (!project || project.userId !== userId) {
        return { content: [{ type: "text", text: `Projeto ${input.projectId} não encontrado ou não pertence a este usuário.` }], isError: true };
      }
      const check = await db.checkPlanLimit(userId, "campaigns", { projectId: input.projectId });
      if (!check.allowed) {
        return { content: [{ type: "text", text: `Não foi possível gerar: ${check.reason}` }], isError: true };
      }
      const clientProfile = await db.getClientProfile(input.projectId);
      const segmentHint = [
        project?.name || "",
        project?.niche || "",
        (clientProfile as any)?.companyName || "",
        (clientProfile as any)?.niche || "",
        (clientProfile as any)?.productName || "",
        (clientProfile as any)?.productService || "",
        input.objective || "",
        input.mediaFormat || "",
        input.extraContext || "",
      ].filter(Boolean).join(" ");
      const readiness = evaluateCampaignBriefingReadiness(input, clientProfile);
      const gateReport = evaluateCampaignQualityGates({ ...input, action: "generate" }, clientProfile, project);
      if (gateReport.status === "blocked") {
        return {
          content: [{
            type: "text",
            text:
              "Antes de gerar a campanha, colete as informações obrigatórias abaixo.\n\n" +
              formatBriefingReadinessText(readiness) +
              "\n\n" +
              formatQualityGateText(gateReport),
          }],
          structuredContent: {
            ...readiness,
            qualityGateReport: gateReport,
          },
          isError: true,
        };
      }

      // ── TIMER COMEÇA ANTES do upload (inclui tempo total) ──────────────
      const totalRealImages = (input.uploadedImages?.length || 0) + (input.realPhotosBase64?.length || 0);
      const timeoutMs = Math.min(50_000 + totalRealImages * 4_000, 120_000);
      const startTime = Date.now();

      // ── Sobe fotos reais em base64 pro Cloudinary ───────────────────────
      const uploadedFromUrl: string[] = [];
      const uploadedFromBase64: string[] = [];
      const visualLabelsSet = new Set<string>();
      const photoInsights: CampaignPhotoInsight[] = [];

      if (input.uploadedImages?.length) {
        const { analyzeImageWithVision } = await import("./imageRAG");
        for (let i = 0; i < input.uploadedImages.length; i++) {
          const url = String(input.uploadedImages[i] || "").trim();
          if (!/^https:\/\//i.test(url)) {
            return { content: [{ type: "text", text: `Foto por URL ${i + 1}/${input.uploadedImages.length} inválida: use uma URL HTTPS pública.` }], isError: true };
          }
          const downloaded = await fetchImageBuffer(url, 20000);
          if (!downloaded.ok || !downloaded.buffer) {
            return { content: [{ type: "text", text: `Falha ao baixar a foto ${i + 1}/${input.uploadedImages.length}: ${downloaded.error}` }], isError: true };
          }

          // Cache por SHA256
          const hash = crypto.createHash("sha256").update(downloaded.buffer).digest("hex");
          const cachedUrl = await getCachedImageUrl(hash);
          let cloudUrl: string | null = cachedUrl;
          if (!cloudUrl) {
            cloudUrl = await uploadImageBufferToCloudinary(
              downloaded.buffer,
              `campaign-photo-${input.projectId}-url-${i}-${Date.now()}.jpg`,
            );
            if (cloudUrl) await saveImageCache(hash, cloudUrl, `campaign-photo-url-${i}.jpg`, downloaded.buffer.length);
          }

          if (!cloudUrl) {
            return { content: [{ type: "text", text: `Falha ao subir a foto ${i + 1}/${input.uploadedImages.length} pro Cloudinary. Verifique as credenciais do Cloudinary no servidor.` }], isError: true };
          }
          uploadedFromUrl.push(cloudUrl);

          let vision: any = null;
          try {
            vision = await analyzeImageWithVision(cloudUrl);
            if (vision?.labels?.length) vision.labels.slice(0, 4).forEach((l: string) => visualLabelsSet.add(l));
            if (vision?.objects?.length) vision.objects.slice(0, 3).forEach((o: string) => visualLabelsSet.add(o));
          } catch {
            // Vision indisponível — segue sem labels dessa foto
          }
          const classified = classifyCampaignPhoto(vision, i, totalRealImages, segmentHint);
          photoInsights.push({
            url: cloudUrl,
            originalIndex: i,
            fileName: `url-${i + 1}.jpg`,
            role: classified.role,
            copyAngle: classified.copyAngle,
            labels: Array.isArray(vision?.labels) ? vision.labels.slice(0, 8) : [],
            objects: Array.isArray(vision?.objects) ? vision.objects.slice(0, 5) : [],
            textFound: vision?.text_found ? String(vision.text_found).slice(0, 160) : undefined,
            hasText: !!vision?.has_text,
            qualityScore: typeof vision?.quality_score === "number" ? vision.quality_score : null,
          });
        }
      }

      if (input.realPhotosBase64?.length) {
        const { analyzeImageWithVision } = await import("./imageRAG");
        for (let i = 0; i < input.realPhotosBase64.length; i++) {
          const photo = input.realPhotosBase64[i];
          const decoded = decodeAndValidateImage(photo.imageBase64);
          if (!decoded.ok || !decoded.buffer) {
            return { content: [{ type: "text", text: `Foto ${i + 1}/${input.realPhotosBase64.length} (${photo.fileName || "sem nome"}) inválida: ${decoded.error}` }], isError: true };
          }

          // Cache por SHA256
          const hash = crypto.createHash("sha256").update(decoded.buffer).digest("hex");
          const cachedUrl = await getCachedImageUrl(hash);
          let cloudUrl: string | null = cachedUrl;
          if (!cloudUrl) {
            cloudUrl = await uploadImageBufferToCloudinary(
              decoded.buffer,
              photo.fileName || `campaign-photo-${input.projectId}-${i}-${Date.now()}.jpg`,
            );
            if (cloudUrl) await saveImageCache(hash, cloudUrl, photo.fileName || `campaign-photo-${i}.jpg`, decoded.buffer.length);
          }

          if (!cloudUrl) {
            return { content: [{ type: "text", text: `Falha ao subir a foto ${i + 1}/${input.realPhotosBase64.length} pro Cloudinary. Verifique as credenciais do Cloudinary no servidor.` }], isError: true };
          }
          uploadedFromBase64.push(cloudUrl);

          let vision: any = null;
          try {
            vision = await analyzeImageWithVision(cloudUrl);
            if (vision?.labels?.length) vision.labels.slice(0, 4).forEach((l: string) => visualLabelsSet.add(l));
            if (vision?.objects?.length) vision.objects.slice(0, 3).forEach((o: string) => visualLabelsSet.add(o));
          } catch {
            // Vision indisponível — segue sem labels
          }
          const originalIndex = (input.uploadedImages?.length || 0) + i;
          const classified = classifyCampaignPhoto(vision, originalIndex, totalRealImages, segmentHint);
          photoInsights.push({
            url: cloudUrl,
            originalIndex,
            fileName: photo.fileName || `base64-${i + 1}.jpg`,
            role: classified.role,
            copyAngle: classified.copyAngle,
            labels: Array.isArray(vision?.labels) ? vision.labels.slice(0, 8) : [],
            objects: Array.isArray(vision?.objects) ? vision.objects.slice(0, 5) : [],
            textFound: vision?.text_found ? String(vision.text_found).slice(0, 160) : undefined,
            hasText: !!vision?.has_text,
            qualityScore: typeof vision?.quality_score === "number" ? vision.quality_score : null,
          });
        }
      }

      const orderedPhotoInsights = orderCampaignPhotoInsights(photoInsights, input.featuredPhotoIndex, input.photoOrder, segmentHint);
      const allRealImages = orderedPhotoInsights.length
        ? orderedPhotoInsights.map((photo) => photo.url)
        : [...uploadedFromUrl, ...uploadedFromBase64];
      const visualLabels = Array.from(visualLabelsSet).slice(0, 8);

      const { generateCampaign } = await import("./ai");
      // Preco so vale se vier do perfil: valor em dinheiro do texto livre que o perfil nao tem sai antes de a IA ler
      // (teste 28/12, campanha 839: "a partir de R$ 850.000" no extraContext virou preco de anuncio).
      const semPreco = removerPrecosForaDoPerfil(input.extraContext || "", clientProfile);
      const notaDePreco = notaDePrecoRemovido(semPreco.removidos);
      const segmentContext = [
        semPreco.texto,
        (input.regions?.length)   ? "Regioes: " + input.regions.join(", ")                         : "",
        (input.countries?.length) ? "Paises: "  + input.countries.join(", ")                       : "",
        input.geoCity             ? "Raio de "  + (input.geoRadius || 15) + "km em " + input.geoCity : "",
        (input.ageMin && input.ageMax) ? "Faixa etaria: " + input.ageMin + "-" + input.ageMax + " anos" : "",
        (input.mediaFormat && input.mediaFormat !== "mixed") ? "Formato de midia: " + input.mediaFormat : "",
      ].filter(Boolean).join(". ");

      // Em paralelo com a geracao, de proposito: a geracao leva dezenas de
      // segundos, entao o conselho fica pronto antes e nao soma latencia. Se
      // falhar, nao derruba nada — ver conselhoDeFaixaEtaria.
      const conselhoPromise = conselhoDeFaixaEtaria({ min: input.ageMin, max: input.ageMax });

      // Estado real da geracao (mesmo registro da interface): a MCP responde "gerando" em vez de erro de tempo.
      const { iniciarGeracao, acompanharGeracao, registrarEtapa, lerGeracao, ESPERA_MAXIMA_DA_MCP_MS, respostaDeGeracaoEmAndamento } = await import("./generationStatus");
      const iniciadoEm = iniciarGeracao(userId, input.projectId);
      const campaignPromiseBruta = generateCampaign({
        onEtapa: (etapa: any) => registrarEtapa(userId, input.projectId, iniciadoEm, etapa),
        projectId: input.projectId, userId, name: input.name, objective: input.objective,
        platform: input.platform, budget: input.budget, duration: input.duration,
        extraContext: segmentContext, ageMin: input.ageMin, ageMax: input.ageMax,
        regions: input.regions, countries: input.countries, locationMode: input.locationMode,
        geoCity: input.geoCity, geoRadius: input.geoRadius, mediaFormat: input.mediaFormat,
        realImages: allRealImages.length ? allRealImages : undefined,
        photoInsights: orderedPhotoInsights.length ? orderedPhotoInsights : undefined,
        visualLabels: visualLabels.length ? visualLabels : undefined,
        numCreatives: input.numCreatives,
      } as any);

      const campaignPromise = acompanharGeracao(userId, input.projectId, iniciadoEm, campaignPromiseBruta, log as any);
      campaignPromise.catch(() => {}); // a geracao segue no servidor mesmo depois da resposta; evita unhandled rejection
      const ainda = Symbol("gerando");
      try {
        const espera = Math.max(1_000, Math.min(ESPERA_MAXIMA_DA_MCP_MS, timeoutMs) - (Date.now() - startTime));
        const resultadoDaEspera: any = await Promise.race([campaignPromise, new Promise((r) => setTimeout(() => r(ainda), espera))]);
        if (resultadoDaEspera === ainda) {
          const r = respostaDeGeracaoEmAndamento(input.projectId, input.name, lerGeracao(userId, input.projectId, iniciadoEm));
          return { content: [{ type: "text", text: r.text }], structuredContent: { ...r.structured, qualityGateReport: gateReport } };
        }
        const campaign: any = resultadoDaEspera;
        const elapsed = Date.now() - startTime;
        const aiResponse = (() => { try { return JSON.parse(campaign.aiResponse || "{}"); } catch { return {}; } })();
        const conselho = await conselhoPromise.catch(() => null);
        const notaDeIdade = !conselho
          ? ""
          : conselho.temBase && conselho.recomendacao
          ? ` Público por idade: ${conselho.resumo} A faixa desta campanha foi ${conselho.origemDaIdade} e NÃO foi alterada automaticamente; para aplicar a sugestão, gere de novo com ageMin/ageMax ou edite o conjunto.`
          : ` Público por idade: ${conselho.resumo} A faixa desta campanha foi ${conselho.origemDaIdade}.`;
        return {
          content: [{ type: "text", text: `Campanha gerada: "${campaign.name || input.name}" (id: ${campaign.id}) no projeto ${project.name}. Tempo total: ${Math.round(elapsed/1000)}s. Ainda não publicada na Meta.${notaDeIdade}${notaDePreco}` }],
          structuredContent: {
            id: campaign.id,
            publicoPorIdade: conselho,
            name: campaign.name || input.name,
            projectId: input.projectId,
            factValidation: aiResponse.factValidation || null,
            qualityGateReport: gateReport,
            photoOrder: orderedPhotoInsights.map((photo) => photo.originalIndex),
            featuredPhotoIndex: orderedPhotoInsights[0]?.originalIndex ?? null,
            photoInsights: orderedPhotoInsights,
          },
        };
      } catch (e: any) {
        return { content: [{ type: "text", text: e.message || "Falha ao gerar a campanha." }], isError: true };
      }
    }
  );

  // ── upload_creative_image (individual) ─────────────────────────────────
  server.registerTool(
    "upload_creative_image",
    {
      title: "Enviar imagem manual pra um criativo",
      description:
        "Substitui a imagem gerada por IA de um criativo específico da " +
        "campanha por uma imagem enviada manualmente (ex: foto real do " +
        "cliente). Sobe a imagem pro Cloudinary e atualiza o rascunho da " +
        "campanha — não publica nada na Meta. Chame get_campaign antes pra " +
        "saber o creativeIndex certo. Informe imageBase64 OU fileUrl (nunca " +
        "os dois) — fileUrl é preferível quando a imagem já está hospedada " +
        "em algum lugar acessível, pois evita payload grande.",
      inputSchema: {
        campaignId: z.number().int().positive().describe("ID da campanha (de get_campaign/list_campaigns)."),
        creativeIndex: z.number().int().min(0).describe("Índice do criativo dentro da campanha (0 = primeiro)."),
        format: z.enum(["feed", "stories", "square"]).describe(
          "Formato/aspect ratio de destino: feed (4:5), stories (9:16) ou square (1:1). " +
          "Uma mesma foto normalmente não serve pros 3 formatos sem cortar errado — " +
          "confirme com o usuário qual formato ele quer trocar."
        ),
        imageBase64: z.string().optional().describe(
          "Conteúdo da imagem em base64 (com ou sem prefixo data:image/...;base64,). " +
          "Use isso OU fileUrl, não os dois."
        ),
        fileUrl: z.string().url().optional().describe(
          "URL pública HTTPS de onde baixar a imagem (preferível a imageBase64 " +
          "quando disponível — evita payload grande, especialmente com várias " +
          "imagens). Use isso OU imageBase64, não os dois."
        ),
        fileName: z.string().describe("Nome do arquivo, com extensão (ex: foto-cliente.jpg)."),
      },
    },
    async ({ campaignId, creativeIndex, format, imageBase64, fileUrl, fileName }) => {
      if (!hasScope(scope, "write")) return scopeErrorContent("write", scope);

      const campaign: any = await db.getCampaignById(campaignId);
      if (!campaign) {
        return { content: [{ type: "text", text: `Campanha ${campaignId} não encontrada.` }], isError: true };
      }
      const project: any = await db.getProjectById(campaign.projectId);
      if (!project || project.userId !== userId) {
        return { content: [{ type: "text", text: `Campanha ${campaignId} não pertence a este usuário.` }], isError: true };
      }

      const creatives = (() => { try { return JSON.parse(campaign.creatives || "[]"); } catch { return []; } })();
      if (!creatives[creativeIndex]) {
        return { content: [{ type: "text", text: `Criativo de índice ${creativeIndex} não existe nessa campanha (ela tem ${creatives.length}).` }], isError: true };
      }

      if (!imageBase64 && !fileUrl) {
        return { content: [{ type: "text", text: "Informe imageBase64 ou fileUrl." }], isError: true };
      }
      if (imageBase64 && fileUrl) {
        return { content: [{ type: "text", text: "Informe apenas um: imageBase64 OU fileUrl, não os dois." }], isError: true };
      }

      let buffer: Buffer;
      if (fileUrl) {
        const result = await fetchImageBuffer(fileUrl, 15000);
        if (!result.ok) {
          return { content: [{ type: "text", text: result.error }], isError: true };
        }
        buffer = result.buffer;
      } else {
        const decoded = decodeAndValidateImage(imageBase64!);
        if (!decoded.ok || !decoded.buffer) {
          return { content: [{ type: "text", text: decoded.error || "Imagem inválida." }], isError: true };
        }
        buffer = decoded.buffer;
      }

      const cloudUrl = await uploadImageBufferToCloudinary(buffer, fileName || `manual-${campaignId}-${creativeIndex}-${Date.now()}.jpg`);
      if (!cloudUrl) {
        return { content: [{ type: "text", text: "Falha ao subir a imagem pro Cloudinary. Verifique as credenciais do Cloudinary no servidor." }], isError: true };
      }

      let caller;
      try {
        caller = await getCaller();
      } catch (e: any) {
        return { content: [{ type: "text", text: e.message }], isError: true };
      }
      try {
        const result: any = await caller.campaigns.updateCreativeImage({
          campaignId, creativeIndex, format, imageUrl: cloudUrl,
        } as any);
        return {
          content: [{ type: "text", text: `✅ Imagem do criativo ${creativeIndex} (${format}) atualizada com sucesso.\nURL: ${cloudUrl}` }],
          structuredContent: { ok: true, imageUrl: cloudUrl, creativeIndex, format, creative: result?.creative ?? null },
        };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Upload pro Cloudinary funcionou, mas falhou ao salvar no criativo: ${e.message}` }], isError: true };
      }
    }
  );

  const uploadCreativeVideoToolConfig = {
    title: "Enviar vídeo manual pra um criativo",
    description:
      "Sobe um vídeo para a biblioteca da Meta Ads e vincula o videoId ao criativo " +
      "da campanha. Use para anúncios em vídeo/Reels/Stories/Feed. Informe videoBase64 " +
      "OU fileUrl pública HTTPS (nunca os dois). Para arquivos anexados pelo ChatGPT, " +
      "o cliente precisa enviar os bytes/base64 reais ou uma URL HTTPS pública acessível " +
      "pelo servidor MecProAI.",
    inputSchema: {
      campaignId: z.number().int().positive().describe("ID da campanha (de get_campaign/list_campaigns)."),
      creativeIndex: z.number().int().min(0).describe("Índice do criativo dentro da campanha (0 = primeiro)."),
      format: z.enum(["feed", "stories", "square"]).default("feed").describe(
        "Formato/aspect ratio onde o vídeo será usado: feed (4:5), stories (9:16) ou square (1:1)."
      ),
      videoBase64: z.string().optional().describe(
        "Conteúdo do vídeo em base64 (com ou sem prefixo data:video/...;base64,). Use isso OU fileUrl."
      ),
      fileUrl: z.string().url().optional().describe(
        "URL pública HTTPS de onde baixar o vídeo. Use isso OU videoBase64, não os dois."
      ),
      fileName: z.string().default("ad_video.mp4").describe("Nome do arquivo, com extensão (ex: video-cliente.mp4)."),
      mimeType: z.string().optional().describe("MIME do vídeo. Se omitido, o MecProAI tenta inferir pelo fileName."),
      videoThumbnailUrl: z.string().url().optional().describe(
        "URL HTTPS opcional de thumbnail. Se omitido, a publicação tenta obter thumbnail automática da Meta."
      ),
      videoThumbnailHash: z.string().optional().describe(
        "Hash opcional de imagem já enviada para a Meta para usar como thumbnail."
      ),
    },
  };

  const uploadCreativeVideoHandler = async ({
    campaignId,
    creativeIndex,
    format,
    videoBase64,
    fileUrl,
    fileName,
    mimeType,
    videoThumbnailUrl,
    videoThumbnailHash,
  }: {
    campaignId: number;
    creativeIndex: number;
    format: "feed" | "stories" | "square";
    videoBase64?: string;
    fileUrl?: string;
    fileName: string;
    mimeType?: string;
    videoThumbnailUrl?: string;
    videoThumbnailHash?: string;
  }) => {
    if (!hasScope(scope, "write")) return scopeErrorContent("write", scope);

    const campaign: any = await db.getCampaignById(campaignId);
    if (!campaign) {
      return { content: [{ type: "text" as const, text: `Campanha ${campaignId} não encontrada.` }], isError: true };
    }
    const project: any = await db.getProjectById(campaign.projectId);
    if (!project || project.userId !== userId) {
      return { content: [{ type: "text" as const, text: `Campanha ${campaignId} não pertence a este usuário.` }], isError: true };
    }

    const creatives = (() => { try { return JSON.parse(campaign.creatives || "[]"); } catch { return []; } })();
    if (!creatives[creativeIndex]) {
      return { content: [{ type: "text" as const, text: `Criativo de índice ${creativeIndex} não existe nessa campanha (ela tem ${creatives.length}).` }], isError: true };
    }

    if (!videoBase64 && !fileUrl) {
      return { content: [{ type: "text" as const, text: "Informe videoBase64 ou fileUrl." }], isError: true };
    }
    if (videoBase64 && fileUrl) {
      return { content: [{ type: "text" as const, text: "Informe apenas um: videoBase64 OU fileUrl, não os dois." }], isError: true };
    }

    let buffer: Buffer;
    let effectiveMime = mimeType || inferVideoMimeType(fileName || "ad_video.mp4");
    if (fileUrl) {
      if (!/^https:\/\//i.test(fileUrl)) {
        return { content: [{ type: "text" as const, text: "fileUrl precisa ser uma URL HTTPS pública." }], isError: true };
      }
      const downloaded = await fetchVideoBuffer(fileUrl, 30000);
      if (!downloaded.ok) {
        return { content: [{ type: "text" as const, text: downloaded.error }], isError: true };
      }
      buffer = downloaded.buffer;
      if (!mimeType && downloaded.contentType.startsWith("video/")) {
        effectiveMime = downloaded.contentType.split(";")[0].trim();
      }
    } else {
      const decoded = decodeAndValidateVideo(videoBase64!);
      if (!decoded.ok || !decoded.buffer) {
        return { content: [{ type: "text" as const, text: decoded.error || "Vídeo inválido." }], isError: true };
      }
      buffer = decoded.buffer;
    }

    let caller;
    try {
      caller = await getCaller();
    } catch (e: any) {
      return { content: [{ type: "text" as const, text: e.message }], isError: true };
    }

    try {
      const uploadResult: any = await caller.integrations.uploadVideoToMeta({
        videoBase64: buffer.toString("base64"),
        fileName: fileName || "ad_video.mp4",
        mimeType: effectiveMime,
        campaignId,
      } as any);
      const videoId = uploadResult?.videoId;
      if (!videoId) {
        return { content: [{ type: "text" as const, text: "Vídeo enviado, mas a Meta não retornou videoId." }], isError: true };
      }

      const updateResult: any = await caller.campaigns.updateCreativeImage({
        campaignId,
        creativeIndex,
        format,
        videoId,
        videoThumbnailUrl,
        videoThumbnailHash,
      } as any);

      return {
        content: [{
          type: "text" as const,
          text: `✅ Vídeo do criativo ${creativeIndex} (${format}) enviado para a Meta e vinculado com sucesso.\nvideoId: ${videoId}`,
        }],
        structuredContent: {
          ok: true,
          videoId,
          creativeIndex,
          format,
          mimeType: effectiveMime,
          creative: updateResult?.creative ?? null,
        },
      };
    } catch (e: any) {
      return {
        content: [{ type: "text" as const, text: `Falha ao enviar/vincular vídeo: ${e.message || "erro desconhecido"}` }],
        isError: true,
      };
    }
  };

  server.registerTool("upload_creative_video", uploadCreativeVideoToolConfig, uploadCreativeVideoHandler);
  server.registerTool("MECPROAI.upload_creative_video", {
    ...uploadCreativeVideoToolConfig,
    title: "MECPROAI.upload_creative_video",
  }, uploadCreativeVideoHandler);
  server.registerTool("mecproai.upload_creative_video", {
    ...uploadCreativeVideoToolConfig,
    title: "mecproai.upload_creative_video",
  }, uploadCreativeVideoHandler);

  // ── upload_campaign_images (lote — schema limpo, sem passthrough) ──────
  const uploadCampaignImagesInputSchema = {
    campaignId: z.number().int().positive()
      .describe("ID da campanha onde as imagens serão inseridas."),
    images: z.array(
      z.object({
        fileUrl: z.string().optional()
          .describe("URL HTTPS pública da imagem. Preferível a base64."),
        url: z.string().optional()
          .describe("Alias de fileUrl — mesmo comportamento."),
        imageUrl: z.string().optional()
          .describe("Alias de fileUrl — mesmo comportamento."),
        downloadUrl: z.string().optional()
          .describe("Alias de fileUrl — mesmo comportamento."),
        imageBase64: z.string().optional()
          .describe("Imagem em base64 (com ou sem prefixo data:image/...;base64,). Use isso OU fileUrl."),
        base64: z.string().optional()
          .describe("Alias de imageBase64 — mesmo comportamento."),
        dataUrl: z.string().optional()
          .describe("Alias de imageBase64 — mesmo comportamento."),
        bytes: z.string().optional()
          .describe("Alias de imageBase64 — bytes/base64 reais da imagem."),
        content: z.string().optional()
          .describe("Alias de imageBase64 — conteúdo/base64 real da imagem."),
        data: z.string().optional()
          .describe("Alias de imageBase64 — dados/base64 reais da imagem."),
        fileName: z.string().optional()
          .describe("Nome do arquivo com extensão (ex: foto.jpg). Se omitido, gera um nome automático."),
        name: z.string().optional()
          .describe("Alias de fileName — mesmo comportamento."),
        creativeIndex: z.number().int().min(0).optional()
          .describe("Índice do criativo a substituir. Se omitido, usa a posição da imagem no array (0, 1, 2...)."),
        format: z.enum(["feed", "stories", "square"]).default("feed")
          .describe("Formato de destino: feed (4:5), stories (9:16) ou square (1:1)."),
        formats: z.array(z.enum(["feed", "stories", "square"])).optional()
          .describe("Array de formatos — envia a MESMA imagem em múltiplos formatos de uma vez (ex: ['feed','stories'])."),
        file: z.object({
          url: z.string().optional().describe("URL da imagem dentro do objeto file."),
          imageUrl: z.string().optional().describe("Alias de url dentro do file."),
          downloadUrl: z.string().optional().describe("Alias de url dentro do file."),
          imageBase64: z.string().optional().describe("Base64 da imagem dentro do objeto file."),
          base64: z.string().optional().describe("Alias de imageBase64 dentro do file."),
          dataUrl: z.string().optional().describe("Alias de imageBase64 dentro do file."),
          bytes: z.string().optional().describe("Alias de imageBase64 dentro do file."),
          content: z.string().optional().describe("Alias de imageBase64 dentro do file."),
          data: z.string().optional().describe("Alias de imageBase64 dentro do file."),
          fileName: z.string().optional().describe("Nome do arquivo dentro do objeto file."),
          name: z.string().optional().describe("Alias de fileName dentro do objeto file."),
        }).optional()
          .describe("Objeto aninhado com os mesmos campos do nível raiz. Alguns clientes MCP enviam anexos neste formato."),
      })
    ).min(1).max(10)
      .describe("Array de 1 a 10 imagens a enviar. Cada item pode usar fileUrl OU imageBase64 (nunca ambos)."),
  };

  const uploadCampaignImagesToolConfig = {
    title: "Enviar várias imagens para uma campanha",
    description:
      "Envia várias fotos reais de uma só vez para os criativos da campanha. " +
      "Prefira enviar anexos como file.url/url/downloadUrl HTTPS pública/temporária baixável; " +
      "também aceita dataUrl/base64/imageBase64/bytes/content/data reais. Não envie referências internas " +
      "como /mnt/data, sandbox:, blob: ou attachment:, porque o servidor MecProAI não consegue ler o filesystem do cliente. " +
      "Use 'formats' para enviar a mesma imagem em múltiplos formatos (feed + stories) de uma vez.",
    inputSchema: uploadCampaignImagesInputSchema,
  };

  async function uploadCampaignImagesHandler({ campaignId, images }: {
    campaignId: number;
    images: McpUploadImageInput[];
  }) {
    if (!hasScope(scope, "write")) {
      return scopeErrorContent("write", scope);
    }
    log.info("mcp-upload-images", "batch start", { userId, campaignId, total: images.length });

    const campaign: any = await db.getCampaignById(campaignId);
    if (!campaign) {
      log.warn("mcp-upload-images", "campaign not found", { userId, campaignId });
      return {
        content: [{ type: "text" as const, text: `Campanha ${campaignId} não encontrada.` }],
        isError: true,
      };
    }

    const project: any = await db.getProjectById(campaign.projectId);
    if (!project || project.userId !== userId) {
      log.warn("mcp-upload-images", "campaign ownership denied", { userId, campaignId, projectId: campaign.projectId });
      return {
        content: [{ type: "text" as const, text: `Campanha ${campaignId} não pertence a este usuário.` }],
        isError: true,
      };
    }

    const creatives = (() => { try { return JSON.parse(campaign.creatives || "[]"); } catch { return []; } })();

    let caller;
    try {
      caller = await getCaller();
    } catch (error: any) {
      log.error("mcp-upload-images", "prepare caller failed", { userId, campaignId, total: images.length, error: error?.message });
      return {
        content: [{
          type: "text" as const,
          text: "Conector MECProAI disponível, mas falhou ao preparar o contexto interno antes do upload. " +
            `Detalhe: ${error?.message || "erro desconhecido"}`,
        }],
        structuredContent: {
          campaignId, successCount: 0, total: images.length,
          errorType: "connector_runtime", stage: "prepare_trpc_caller",
        },
        isError: true,
      };
    }

    async function processOne(image: (typeof images)[number], index: number) {
      const creativeIndex = image.creativeIndex !== undefined ? image.creativeIndex : index;

      // ── VALIDAÇÃO DE creativeIndex ANTES de baixar/validar imagem ──────
      if (!creatives[creativeIndex]) {
        log.warn("mcp-upload-images", "creative not found", { userId, campaignId, index, creativeIndex, creativesCount: creatives.length });
        return {
          index, creativeIndex, success: false,
          errorType: "campaign_validation", stage: "creative_lookup",
          error: `Criativo de índice ${creativeIndex} não existe (campanha tem ${creatives.length} criativos).`,
        };
      }

      const normalized = normalizeUploadImageInput(image, index);
      if (normalized.error) {
        log.warn("mcp-upload-images", "attachment normalize failed", {
          userId, campaignId, index, creativeIndex,
          error: normalized.error.slice(0, 240),
        });
        return {
          index, creativeIndex, success: false,
          errorType: "payload_validation", stage: "normalize_attachment",
          error: normalized.error,
        };
      }

      try {
        let buffer: Buffer;

        if (normalized.fileUrl) {
          log.info("mcp-upload-images", "fetching image url", { userId, campaignId, index, creativeIndex, fileName: normalized.fileName.slice(0, 120) });
          const result = await fetchImageBuffer(normalized.fileUrl, 20000);
          if (!result.ok) {
            log.warn("mcp-upload-images", "fetch image url failed", { userId, campaignId, index, creativeIndex, error: result.error.slice(0, 240) });
            return {
              index, creativeIndex, success: false,
              errorType: "file_download", stage: "fetch_file_url",
              error: result.error,
            };
          }
          buffer = result.buffer;
        } else {
          log.info("mcp-upload-images", "decoding image base64", { userId, campaignId, index, creativeIndex, fileName: normalized.fileName.slice(0, 120) });
          const decoded = decodeAndValidateImage(normalized.imageBase64!);
          if (!decoded.ok || !decoded.buffer) {
            log.warn("mcp-upload-images", "decode image base64 failed", { userId, campaignId, index, creativeIndex, error: (decoded.error || "Imagem inválida").slice(0, 240) });
            return {
              index, creativeIndex, success: false,
              errorType: "payload_validation", stage: "decode_image_base64",
              error: decoded.error || "Imagem inválida",
            };
          }
          buffer = decoded.buffer;
        }

        // ── Cache por SHA256 ──────────────────────────────────────────────
        const hash = crypto.createHash("sha256").update(buffer).digest("hex");
        const cachedUrl = await getCachedImageUrl(hash);
        let cloudUrl: string | null = cachedUrl;

        if (!cloudUrl) {
          log.info("mcp-upload-images", "uploading to cloudinary", {
            userId, campaignId, index, creativeIndex,
            sourceKind: normalized.sourceKind, bytes: buffer.byteLength,
            fileName: normalized.fileName.slice(0, 120),
          });
          cloudUrl = await uploadImageBufferToCloudinary(buffer, normalized.fileName);
          if (cloudUrl) await saveImageCache(hash, cloudUrl, normalized.fileName, buffer.byteLength);
        } else {
          log.info("mcp-upload-images", "cache hit — reusing cloudinary url", { userId, campaignId, index, creativeIndex, hash: hash.slice(0, 16) });
        }

        if (!cloudUrl) {
          log.error("mcp-upload-images", "cloudinary upload failed", { userId, campaignId, index, creativeIndex, bytes: buffer.byteLength });
          return {
            index, creativeIndex, success: false,
            errorType: "cloudinary_upload", stage: "upload_cloudinary",
            error: "Falha no upload para Cloudinary",
          };
        }

        // ── Aplica em TODOS os formatos solicitados ───────────────────────
        const appliedFormats: string[] = [];
        const failedFormats: string[] = [];

        for (const fmt of normalized.formats) {
          try {
            log.info("mcp-upload-images", "updating creative image", { userId, campaignId, index, creativeIndex, format: fmt });
            await caller.campaigns.updateCreativeImage({
              campaignId, creativeIndex, format: fmt, imageUrl: cloudUrl,
            } as any);
            appliedFormats.push(fmt);
          } catch (error: any) {
            log.error("mcp-upload-images", "creative update failed", { userId, campaignId, index, creativeIndex, format: fmt, error: error?.message });
            failedFormats.push(fmt);
          }
        }

        if (appliedFormats.length === 0) {
          return {
            index, creativeIndex, success: false,
            errorType: "creative_update", stage: "save_creative_image",
            imageUrl: cloudUrl,
            error: `Upload feito, mas falhou ao salvar em todos os formatos: ${failedFormats.join(", ")}`,
          };
        }

        return {
          index, creativeIndex, success: true,
          imageUrl: cloudUrl,
          formatsApplied: appliedFormats,
          formatsFailed: failedFormats.length ? failedFormats : undefined,
        };
      } catch (error: any) {
        log.error("mcp-upload-images", "process image unexpected error", { userId, campaignId, index, creativeIndex, error: error?.message });
        return {
          index, creativeIndex, success: false,
          errorType: "unexpected", stage: "process_image",
          error: error?.message || "Erro desconhecido",
        };
      }
    }

    const settled = await Promise.allSettled(
      images.map((image, i) => processOne(image, i))
    );

    const results = settled.map((r, i) =>
      r.status === "fulfilled"
        ? r.value
        : {
            index: i, creativeIndex: images[i].creativeIndex ?? i,
            success: false, errorType: "unexpected", stage: "promise_settlement",
            error: r.reason?.message || "Erro desconhecido",
          }
    );

    const successCount = results.filter(r => r.success).length;
    const failedByType = results.reduce<Record<string, number>>((acc, result: any) => {
      if (!result.success) {
        const type = result.errorType || "unknown";
        acc[type] = (acc[type] || 0) + 1;
      }
      return acc;
    }, {});
    const firstError = results.find((r: any) => !r.success);

    // ── Texto amigável com URLs no content.text ──────────────────────────
    const successLines = results
      .filter((r: any) => r.success)
      .map((r: any) => `✅ Criativo ${r.creativeIndex}: ${r.imageUrl} (formatos: ${r.formatsApplied?.join(", ") || "feed"})`);
    const errorLines = results
      .filter((r: any) => !r.success)
      .map((r: any) => `❌ Criativo ${r.creativeIndex}: ${r.error}`);

    const textParts = [
      `${successCount}/${images.length} imagens enviadas para a campanha ${campaignId}.`,
      ...(successLines.length ? ["", "Imagens enviadas:", ...successLines] : []),
      ...(errorLines.length ? ["", "Falhas:", ...errorLines] : []),
    ];

    log.info("mcp-upload-images", "batch done", {
      userId, campaignId, successCount, total: images.length,
      failedByType, firstErrorType: firstError?.errorType || null,
    });

    return {
      content: [{ type: "text" as const, text: textParts.join("\n") }],
      structuredContent: {
        campaignId, successCount, total: images.length,
        images: results.map((r: any) => ({
          creativeIndex: r.creativeIndex,
          success: r.success,
          imageUrl: r.imageUrl || null,
          formatsApplied: r.formatsApplied || null,
          errorType: r.errorType || null,
          stage: r.stage || null,
          error: r.error || null,
        })),
      },
      isError: successCount === 0,
    };
  }

  server.registerTool("upload_campaign_images", uploadCampaignImagesToolConfig, uploadCampaignImagesHandler);
  server.registerTool("MECPROAI.upload_campaign_images", {
    ...uploadCampaignImagesToolConfig,
    title: "Enviar várias imagens para uma campanha (alias MECPROAI)",
  }, uploadCampaignImagesHandler);
  server.registerTool("mecproai.upload_campaign_images", {
    ...uploadCampaignImagesToolConfig,
    title: "Enviar várias imagens para uma campanha (alias mecproai)",
  }, uploadCampaignImagesHandler);

  // ── NOVA TOOL: upload_image (genérica) ─────────────────────────────────
  server.registerTool(
    "upload_image",
    {
      title: "Subir imagem genérica pro Cloudinary",
      description:
        "Sobe uma imagem pro Cloudinary e retorna a URL pública permanente. " +
        "Use quando precisar de uma imagem disponível para uso futuro, sem " +
        "vincular imediatamente a um criativo específico. Aceita fileUrl OU " +
        "imageBase64 (nunca ambos).",
      inputSchema: {
        fileUrl: z.string().url().optional()
          .describe("URL HTTPS pública da imagem a baixar e subir."),
        imageBase64: z.string().optional()
          .describe("Imagem em base64 (com ou sem prefixo data:image/...;base64,)."),
        fileName: z.string().optional()
          .describe("Nome do arquivo com extensão. Se omitido, gera automaticamente."),
      },
    },
    async ({ fileUrl, imageBase64, fileName }) => {
      if (!hasScope(scope, "write")) return scopeErrorContent("write", scope);

      if (!fileUrl && !imageBase64) {
        return { content: [{ type: "text", text: "Informe fileUrl ou imageBase64." }], isError: true };
      }
      if (fileUrl && imageBase64) {
        return { content: [{ type: "text", text: "Informe apenas um: fileUrl OU imageBase64." }], isError: true };
      }

      let buffer: Buffer;
      if (fileUrl) {
        const result = await fetchImageBuffer(fileUrl, 20000);
        if (!result.ok) return { content: [{ type: "text", text: result.error }], isError: true };
        buffer = result.buffer;
      } else {
        const decoded = decodeAndValidateImage(imageBase64!);
        if (!decoded.ok || !decoded.buffer) {
          return { content: [{ type: "text", text: decoded.error || "Imagem inválida." }], isError: true };
        }
        buffer = decoded.buffer;
      }

      // Cache por SHA256
      const hash = crypto.createHash("sha256").update(buffer).digest("hex");
      const cachedUrl = await getCachedImageUrl(hash);
      if (cachedUrl) {
        return {
          content: [{ type: "text", text: `✅ Imagem já existia no cache.\nURL: ${cachedUrl}\nTamanho: ${buffer.byteLength} bytes` }],
          structuredContent: { imageUrl: cachedUrl, cached: true, bytes: buffer.byteLength },
        };
      }

      const finalFileName = fileName || `upload-${Date.now()}.jpg`;
      const cloudUrl = await uploadImageBufferToCloudinary(buffer, finalFileName);
      if (!cloudUrl) {
        return { content: [{ type: "text", text: "Falha ao subir a imagem pro Cloudinary." }], isError: true };
      }

      await saveImageCache(hash, cloudUrl, finalFileName, buffer.byteLength);

      return {
        content: [{ type: "text", text: `✅ Imagem subida com sucesso.\nURL: ${cloudUrl}\nTamanho: ${buffer.byteLength} bytes` }],
        structuredContent: { imageUrl: cloudUrl, cached: false, bytes: buffer.byteLength, fileName: finalFileName },
      };
    }
  );

  // ── set_featured_photo ────────────────────────────────────────────────
  const setFeaturedPhotoToolConfig = {
    title: "Definir foto destaque da campanha",
    description:
      "Marca um criativo/foto como destaque/capa da campanha. Use depois de " +
      "upload_campaign_images e antes de publish_campaign. Não publica nada na Meta.",
    inputSchema: {
      campaignId: z.number().int().positive().describe("ID da campanha."),
      creativeIndex: z.number().int().min(0).describe("Índice da foto/criativo que deve ser destaque (0 = primeira)."),
    },
  };

  async function setFeaturedPhotoHandler({ campaignId, creativeIndex }: {
    campaignId: number;
    creativeIndex: number;
  }) {
    if (!hasScope(scope, "write")) return scopeErrorContent("write", scope);

    const campaign: any = await db.getCampaignById(campaignId);
    if (!campaign) {
      return { content: [{ type: "text" as const, text: `Campanha ${campaignId} não encontrada.` }], isError: true };
    }
    const project: any = await db.getProjectById(campaign.projectId);
    if (!project || project.userId !== userId) {
      return { content: [{ type: "text" as const, text: `Campanha ${campaignId} não pertence a este usuário.` }], isError: true };
    }

    let caller;
    try {
      caller = await getCaller();
    } catch (error: any) {
      return {
        content: [{ type: "text" as const, text: `Falha ao preparar contexto interno: ${error?.message || "erro desconhecido"}` }],
        structuredContent: { campaignId, creativeIndex, errorType: "connector_runtime", stage: "prepare_trpc_caller" },
        isError: true,
      };
    }

    try {
      const result: any = await caller.campaigns.setFeaturedPhoto({ campaignId, creativeIndex } as any);
      log.info("mcp-upload-images", "featured photo set", { userId, campaignId, creativeIndex });
      return {
        content: [{ type: "text" as const, text: `✅ Foto destaque definida: criativo ${creativeIndex} da campanha ${campaignId}.` }],
        structuredContent: { ok: true, campaignId, creativeIndex, result },
      };
    } catch (error: any) {
      log.error("mcp-upload-images", "set featured photo failed", { userId, campaignId, creativeIndex, error: error?.message });
      return {
        content: [{ type: "text" as const, text: `Falha ao definir foto destaque: ${error?.message || "erro desconhecido"}` }],
        structuredContent: { campaignId, creativeIndex, errorType: "creative_update", stage: "set_featured_photo" },
        isError: true,
      };
    }
  }

  server.registerTool("set_featured_photo", setFeaturedPhotoToolConfig, setFeaturedPhotoHandler);
  server.registerTool("MECPROAI.set_featured_photo", {
    ...setFeaturedPhotoToolConfig,
    title: "Definir foto destaque da campanha (alias MECPROAI)",
  }, setFeaturedPhotoHandler);
  server.registerTool("mecproai.set_featured_photo", {
    ...setFeaturedPhotoToolConfig,
    title: "Definir foto destaque da campanha (alias mecproai)",
  }, setFeaturedPhotoHandler);

  // ── update_campaign_draft ─────────────────────────────────────────────
  // Pedido real (20/10, campanha 799): ajustar orcamento por conjunto,
  // orcamento total, copy e resumo de um RASCUNHO e reexecutar a revisao,
  // sem enviar nada a Meta. Logica em server/campaignDraftEdit.ts.
  const updateCampaignDraftToolConfig = {
    title: "Ajustar rascunho de campanha (sem Meta)",
    description:
      "Ajusta um RASCUNHO de campanha no MecProAI: quais conjuntos ficam, orcamento diario de cada conjunto, orcamento diario/total da " +
      "campanha, textos de criativos (headline<=40, description<=30, copy<=500, cta<=80, hook<=200, pain<=160, " +
      "solution<=220, script<=900; texto maior e recusado, nao cortado) e trocas de texto no resumo (strategy) e aprovacao, pelo usuario, de criativo com score baixo. " +
      "Recalcula score e revisao dos criativos e devolve quais ainda precisam de revisao. Nunca envia nada a Meta; " +
      "recusa campanha ja publicada. Sem nenhum campo de mudanca, so reexecuta e devolve a revisao.",
    inputSchema: {
      campaignId: z.number().int().positive(),
      keepAdSetIndexes: z.array(z.number().int().min(0)).optional().describe("Indices dos conjuntos que ficam no rascunho; os outros sao removidos. Aplicado ANTES de adSetBudgetsDaily, que passa a valer para os que ficaram."),
      adSetBudgetsDaily: z.array(z.number().positive()).optional().describe("Orcamento diario em reais de cada conjunto, na ordem dos conjuntos."),
      suggestedBudgetDaily: z.number().positive().optional().describe("Orcamento diario total da campanha em reais."),
      suggestedBudgetMonthly: z.number().positive().optional().describe("Orcamento total do periodo em reais (coluna suggestedBudgetMonthly)."),
      creativeEdits: z.array(z.object({
        index: z.number().int().min(0),
        headline: z.string().optional(), description: z.string().optional(), copy: z.string().optional(),
        cta: z.string().optional(), hook: z.string().optional(), pain: z.string().optional(),
        solution: z.string().optional(), script: z.string().optional(), complianceNotes: z.string().optional(),
      })).optional(),
      strategyReplacements: z.array(z.object({ from: z.string().min(1), to: z.string() })).optional().describe("Trocas literais dentro dos textos do resumo/estrategia."),
      approveLowScoreCreatives: z.array(z.number().int().min(0)).optional().describe("Indices de criativos que o USUARIO aprovou EXPLICITAMENTE nesta conversa apesar do score abaixo de 75 e/ou de uma promessa de resultado com prazo (ex.: \"em 7 dias\") que ele confirmou ler. So libera quando todos os motivos de revisao sao esses dois; nunca envie sem a aprovacao dele."),
      forbiddenTerms: z.array(z.string()).optional().describe("Termos que nao podem sobrar nos criativos nem no resumo; a resposta lista onde ainda aparecem."),
    },
  };

  async function updateCampaignDraftHandler(input: any) {
    if (!hasScope(scope, "write")) return scopeErrorContent("write", scope);
    const campaign: any = await db.getCampaignById(input.campaignId);
    if (!campaign) return { content: [{ type: "text" as const, text: `Campanha ${input.campaignId} não encontrada.` }], isError: true };
    const project: any = await db.getProjectById(campaign.projectId);
    if (!project || project.userId !== userId) {
      return { content: [{ type: "text" as const, text: `Campanha ${input.campaignId} não pertence a este usuário.` }], isError: true };
    }
    const { ajustarRascunhoCampanha } = await import("./campaignDraftEdit");
    const { auditCreativeSegmentAlignment } = await import("./ai");
    const r = ajustarRascunhoCampanha(campaign, input, auditCreativeSegmentAlignment);
    if (r.erro) {
      return { content: [{ type: "text" as const, text: `Nada foi salvo. ${r.erro}` }], structuredContent: { ok: false, erro: r.erro, detalhes: r.detalhes ?? null }, isError: true };
    }
    if (r.patch && Object.keys(r.patch).length) {
      await db.updateCampaign(campaign.id, r.patch as any);
      log.info("mcp-draft", "rascunho ajustado", { userId, campaignId: campaign.id, campos: Object.keys(r.patch) });
    }
    return {
      content: [{ type: "text" as const, text: JSON.stringify(r.relatorio, null, 2) }],
      structuredContent: { ok: true, campaignId: campaign.id, salvo: Object.keys(r.patch || {}), ...r.relatorio },
    };
  }

  server.registerTool("update_campaign_draft", updateCampaignDraftToolConfig, updateCampaignDraftHandler);
  server.registerTool("MECPROAI.update_campaign_draft", {
    ...updateCampaignDraftToolConfig,
    title: "Ajustar rascunho de campanha (alias MECPROAI)",
  }, updateCampaignDraftHandler);
  server.registerTool("mecproai.update_campaign_draft", {
    ...updateCampaignDraftToolConfig,
    title: "Ajustar rascunho de campanha (alias mecproai)",
  }, updateCampaignDraftHandler);

  // ═══════════════════════════════════════════════════════════════════════
  // FASE 3 — publicação real na Meta
  // ═══════════════════════════════════════════════════════════════════════

  server.registerTool(
    "list_meta_pages",
    {
      title: "Listar Páginas do Facebook conectadas",
      description:
        "Lista as Páginas do Facebook que a conta Meta do usuário tem acesso — " +
        "necessário pra saber qual pageId usar em publish_campaign. Chame isso " +
        "antes de publicar, se o usuário não souber o pageId de cor. Passe campaignId " +
        "para listar as Páginas da conta que vai publicar aquela campanha.",
      inputSchema: {
        campaignId: z.number().int().positive().optional()
          .describe("Campanha que vai ser publicada. Com ela, as Páginas vêm da conexão Meta do projeto da campanha."),
      },
    },
    async ({ campaignId }: { campaignId?: number }) => {
      if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
      const integration: any = await resolverIntegracaoMeta({ userId, campaignId: campaignId ?? null });
      if (!integration?.accessToken) {
        return { content: [{ type: "text", text: "Conta Meta não conectada. Acesse Configurações → Meta Ads no MecProAI primeiro." }], isError: true };
      }
      try {
        const res = await fetch(
          `https://graph.facebook.com/v20.0/me/accounts?fields=id,name&limit=50&access_token=${integration.accessToken}`,
          { signal: AbortSignal.timeout(6000) }
        );
        const data: any = await res.json();
        if (data.error) {
          return { content: [{ type: "text", text: `Erro ao buscar páginas: ${data.error.message}` }], isError: true };
        }
        const pages = (data.data || []).map((p: any) => ({ pageId: p.id, name: p.name }));
        return {
          content: [{ type: "text", text: JSON.stringify(pages, null, 2) }],
          structuredContent: { pages },
        };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao consultar a Meta: ${e.message}` }], isError: true };
      }
    }
  );

  const listLeadFormsToolConfig = {
    title: "Listar formularios instantaneos Meta",
    description:
      "Lista os formularios instantaneos de uma Pagina do Facebook. Use antes " +
      "de publicar com destination='lead_form' para reaproveitar um formulario " +
      "existente quando fizer sentido.",
    inputSchema: {
      pageId: z.string().trim().min(1).describe("ID da Pagina do Facebook."),
    },
  };

  async function listLeadFormsHandler({ pageId }: { pageId: string }) {
    if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
    try {
      const caller = await getCaller();
      const forms = await caller.integrations.listLeadForms({ pageId } as any);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(forms, null, 2) }],
        structuredContent: { pageId, forms },
      };
    } catch (e: any) {
      return { content: [{ type: "text" as const, text: `Falha ao listar formularios: ${e?.message || "erro desconhecido"}` }], isError: true };
    }
  }

  server.registerTool("list_lead_forms", listLeadFormsToolConfig, listLeadFormsHandler);
  server.registerTool("MECPROAI.list_lead_forms", {
    ...listLeadFormsToolConfig,
    title: "Listar formularios instantaneos Meta (alias MECPROAI)",
  }, listLeadFormsHandler);
  server.registerTool("mecproai.list_lead_forms", {
    ...listLeadFormsToolConfig,
    title: "Listar formularios instantaneos Meta (alias mecproai)",
  }, listLeadFormsHandler);

  const createLeadFormToolConfig = {
    title: "Criar formulario instantaneo Meta",
    description:
      "Cria um formulario instantaneo padrao na Pagina do Facebook para " +
      "campanhas de leads. Use quando o usuario pedir formulario ou quando a " +
      "campanha for de lead_form e ainda nao existir leadGenFormId. Depois passe " +
      "o id retornado para publish_campaign.",
    inputSchema: {
      pageId: z.string().trim().min(1).describe("ID da Pagina do Facebook."),
      name: z.string().trim().min(1).describe("Nome do formulario."),
      fields: z.array(z.string()).optional().describe("Campos Meta. Padrao: FULL_NAME, EMAIL, PHONE."),
      customQuestion: z.string().optional().describe("Pergunta personalizada, ex: 'Qual tipo de imovel voce procura?'"),
      thankYouMessage: z.string().optional().describe("Mensagem de obrigado apos envio."),
      privacyUrl: z.string().trim().min(1).describe("URL da politica de privacidade."),
    },
  };

  async function createLeadFormHandler(input: {
    pageId: string;
    name: string;
    fields?: string[];
    customQuestion?: string;
    thankYouMessage?: string;
    privacyUrl: string;
  }) {
    if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
    try {
      const caller = await getCaller();
      const form = await caller.integrations.createLeadForm({
        pageId: input.pageId,
        name: input.name,
        fields: input.fields?.length ? input.fields : ["FULL_NAME", "EMAIL", "PHONE"],
        customQuestion: input.customQuestion,
        thankYouMessage: input.thankYouMessage,
        privacyUrl: input.privacyUrl,
      } as any);
      return {
        content: [{ type: "text" as const, text: `Formulario criado: ${JSON.stringify(form, null, 2)}` }],
        structuredContent: form as any,
      };
    } catch (e: any) {
      return { content: [{ type: "text" as const, text: `Falha ao criar formulario: ${e?.message || "erro desconhecido"}` }], isError: true };
    }
  }

  server.registerTool("create_lead_form", createLeadFormToolConfig, createLeadFormHandler);
  server.registerTool("MECPROAI.create_lead_form", {
    ...createLeadFormToolConfig,
    title: "Criar formulario instantaneo Meta (alias MECPROAI)",
  }, createLeadFormHandler);
  server.registerTool("mecproai.create_lead_form", {
    ...createLeadFormToolConfig,
    title: "Criar formulario instantaneo Meta (alias mecproai)",
  }, createLeadFormHandler);

  const updateLiveMetaCampaignToolConfig = {
    title: "Atualizar campanha ativa na Meta",
    description:
      "Atualiza uma campanha ja publicada na Meta Ads usando os IDs salvos no MecProAI. " +
      "Use apenas para ajustes seguros de campanha/ad set: status ACTIVE/PAUSED, orçamento diario, idade, localizacao/raio/cidades/estados e posicionamentos. " +
      "Nao troca fotos nem copy; para isso crie uma nova versao/anuncio, porque a Meta trata criativos publicados como objetos separados. " +
      "Sempre confirme explicitamente com o usuario antes de chamar, pois uma campanha ativa pode gastar orçamento real.",
    inputSchema: {
      campaignId: z.number().int().positive().describe("ID local da campanha no MecProAI, ex: 700."),
      confirmed: z.boolean().describe("Deve ser true somente depois de confirmacao explicita do usuario."),
      status: z.enum(["ACTIVE", "PAUSED"]).optional().describe("Novo status da campanha na Meta."),
      dailyBudget: z.number().min(1).optional().describe("Novo orçamento diario em reais para o ad set."),
      adSetId: z.string().optional().describe("ID do ad set Meta. Se omitido, usa o metaAdSetId salvo na campanha ou o primeiro ad set encontrado na Meta."),
      placementMode: z.enum(["auto", "manual"]).optional().describe("auto para Advantage+ placements; manual para usar placements."),
      placements: z.array(z.string()).optional().describe("IDs internos: fb_feed, fb_story, fb_marketplace, fb_search, ig_feed, ig_story, ig_reels, ig_explore etc."),
      ageMin: z.number().min(13).max(65).optional(),
      ageMax: z.number().min(18).max(65).optional(),
      locationMode: z.enum(["brasil", "paises", "raio", "cidade"]).optional(),
      geoCity: z.string().optional().describe("Cidade/endereco para raio, ex: Balneario Camboriu, SC, Brasil."),
      geoRadius: z.number().min(1).max(80).optional().describe("Raio em km."),
      cities: z.array(z.string()).optional().describe("Cidades exatas no Brasil, ex: Balneario Camboriu."),
      regions: z.array(z.string()).optional().describe("Estados/UFs, ex: SC, PR."),
      countries: z.array(z.string()).optional().describe("Paises ISO, ex: BR."),
    },
  };

  async function updateLiveMetaCampaignHandler(input: {
    campaignId: number;
    confirmed: boolean;
    status?: "ACTIVE" | "PAUSED";
    dailyBudget?: number;
    adSetId?: string;
    placementMode?: "auto" | "manual";
    placements?: string[];
    ageMin?: number;
    ageMax?: number;
    locationMode?: "brasil" | "paises" | "raio" | "cidade";
    geoCity?: string;
    geoRadius?: number;
    cities?: string[];
    regions?: string[];
    countries?: string[];
  }) {
    if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
    if (!input.confirmed) {
      return {
        content: [{
          type: "text" as const,
          text: "Atualizacao bloqueada: confirme explicitamente com o usuario antes de mexer em campanha ativa na Meta e envie confirmed=true.",
        }],
        structuredContent: { errorType: "confirmation_required", campaignId: input.campaignId },
        isError: true,
      };
    }

    const campaign: any = await db.getCampaignById(input.campaignId);
    if (!campaign) {
      return { content: [{ type: "text" as const, text: `Campanha ${input.campaignId} nao encontrada.` }], isError: true };
    }
    const project: any = await db.getProjectById(campaign.projectId);
    if (!project || project.userId !== userId) {
      return { content: [{ type: "text" as const, text: `Campanha ${input.campaignId} nao pertence a este usuario.` }], isError: true };
    }

    const metaCampaignId = String(campaign.metaCampaignId || "").trim();
    if (!metaCampaignId) {
      return {
        content: [{ type: "text" as const, text: `Campanha ${input.campaignId} ainda nao tem metaCampaignId salvo. Publique primeiro ou recrie uma versao.` }],
        structuredContent: { errorType: "missing_meta_campaign_id", campaignId: input.campaignId },
        isError: true,
      };
    }

    let caller;
    try {
      caller = await getCaller();
    } catch (error: any) {
      return { content: [{ type: "text" as const, text: `Falha ao preparar contexto interno: ${error?.message || "erro desconhecido"}` }], isError: true };
    }

    const results: Array<{ action: string; success: boolean; error?: string; metaId?: string }> = [];
    let resolvedAdSetId = input.adSetId || String(campaign.metaAdSetId || "").trim();

    const needsAdSet =
      input.dailyBudget !== undefined ||
      input.placementMode !== undefined ||
      input.placements !== undefined ||
      input.ageMin !== undefined ||
      input.ageMax !== undefined ||
      input.locationMode !== undefined ||
      input.geoCity !== undefined ||
      input.geoRadius !== undefined ||
      input.cities !== undefined ||
      input.regions !== undefined ||
      input.countries !== undefined;

    if (needsAdSet && !resolvedAdSetId) {
      try {
        const details: any = await caller.metaCampaigns.details({ campaignId: metaCampaignId } as any);
        resolvedAdSetId = String(details?.adSets?.[0]?.id || "").trim();
      } catch (error: any) {
        results.push({ action: "resolve_adset", success: false, error: error?.message || "Nao foi possivel buscar ad sets da campanha." });
      }
    }

    if (input.status) {
      try {
        await caller.metaCampaigns.updateStatus({ campaignId: metaCampaignId, status: input.status } as any);
        await db.updateCampaign(input.campaignId, {
          updatedAt: new Date(),
        } as any).catch(() => {});
        results.push({ action: "status", success: true, metaId: metaCampaignId });
      } catch (error: any) {
        results.push({ action: "status", success: false, error: error?.message || "Erro ao atualizar status.", metaId: metaCampaignId });
      }
    }

    if (input.dailyBudget !== undefined) {
      if (!resolvedAdSetId) {
        results.push({ action: "budget", success: false, error: "Ad set Meta nao encontrado para atualizar orçamento." });
      } else {
        try {
          await caller.metaCampaigns.updateBudget({ adSetId: resolvedAdSetId, dailyBudget: input.dailyBudget } as any);
          // O valor vale para UM conjunto na Meta. So vira o diario aprovado da
          // campanha quando ela tem um conjunto so; total do periodo = diario x
          // dias (auditoria 23/11: antes gravava x30 e sobrescrevia o aprovado
          // de campanhas com varios conjuntos).
          let qtdConjuntos = 1;
          try { const v = JSON.parse(campaign.adSets || "[]"); if (Array.isArray(v) && v.length > 0) qtdConjuntos = v.length; } catch {}
          let aviso: string | undefined;
          if (qtdConjuntos === 1) {
            const dias = Number(campaign.durationDays) > 0 ? Number(campaign.durationDays) : 30;
            await db.updateCampaign(input.campaignId, {
              suggestedBudgetDaily: input.dailyBudget,
              suggestedBudgetMonthly: Math.round(input.dailyBudget * dias),
              updatedAt: new Date(),
            } as any).catch(() => {});
          } else {
            aviso = `Campanha com ${qtdConjuntos} conjuntos: o orcamento aprovado no MecProAI nao foi alterado (o valor vale so para o conjunto ${resolvedAdSetId}).`;
          }
          results.push({ action: "budget", success: true, metaId: resolvedAdSetId, ...(aviso ? { warning: aviso } : {}) } as any);
        } catch (error: any) {
          results.push({ action: "budget", success: false, error: error?.message || "Erro ao atualizar orçamento.", metaId: resolvedAdSetId });
        }
      }
    }

    const shouldUpdateTargeting =
      input.placementMode !== undefined ||
      input.placements !== undefined ||
      input.ageMin !== undefined ||
      input.ageMax !== undefined ||
      input.locationMode !== undefined ||
      input.geoCity !== undefined ||
      input.geoRadius !== undefined ||
      input.cities !== undefined ||
      input.regions !== undefined ||
      input.countries !== undefined;

    if (shouldUpdateTargeting) {
      if (!resolvedAdSetId) {
        results.push({ action: "targeting", success: false, error: "Ad set Meta nao encontrado para atualizar publico/localizacao." });
      } else {
        // NAO invente placementMode. Um ajuste so de idade chegava aqui e saia
        // com placementMode "auto", o que jogava a campanha para Advantage+
        // Placements sem ninguem ter pedido. Repassa o que veio, e so isso:
        // ausente significa "nao toque nos posicionamentos".
        try {
          await caller.metaCampaigns.updateAdSetPlacements({
            adSetId: resolvedAdSetId,
            placements: input.placements,
            placementMode: input.placementMode,
            regions: input.regions,
            countries: input.countries,
            geoCity: input.geoCity,
            geoRadius: input.geoRadius,
            cities: input.cities,
            ageMin: input.ageMin,
            ageMax: input.ageMax,
            locationMode: input.locationMode,
          } as any);
          results.push({ action: "targeting", success: true, metaId: resolvedAdSetId });
        } catch (error: any) {
          results.push({ action: "targeting", success: false, error: error?.message || "Erro ao atualizar publico/localizacao.", metaId: resolvedAdSetId });
        }
      }
    }

    if (results.length === 0) {
      return {
        content: [{ type: "text" as const, text: "Nenhuma alteracao enviada. Informe status, dailyBudget, idade, localizacao ou posicionamentos." }],
        structuredContent: { campaignId: input.campaignId, metaCampaignId, metaAdSetId: resolvedAdSetId || null, results },
        isError: true,
      };
    }

    const successCount = results.filter((r) => r.success).length;
    const summary = results.map((r) =>
      r.success ? `OK ${r.action}${r.metaId ? ` (${r.metaId})` : ""}` : `FALHA ${r.action}: ${r.error || "erro desconhecido"}`
    ).join("\n");

    return {
      content: [{
        type: "text" as const,
        text: `${successCount}/${results.length} ajuste(s) aplicado(s) na campanha Meta ${metaCampaignId}.\n\n${summary}`,
      }],
      structuredContent: { campaignId: input.campaignId, metaCampaignId, metaAdSetId: resolvedAdSetId || null, results },
      isError: successCount !== results.length,
    };
  }

  const trocarCapaToolConfig = {
    title: "Trocar a capa de um anuncio de video ja publicado na Meta",
    description:
      "Troca a capa (miniatura) do anuncio de video de uma campanha ja publicada, sem republicar: cria um criativo igual com a nova capa e aponta o MESMO anuncio para ele. " +
      "Conjunto, orcamento, publico e status nao mudam; a Meta pode revisar o anuncio de novo. " +
      "Se thumbnailUrl for omitida, usa a capa salva no primeiro criativo da campanha (upload_creative_video com videoThumbnailUrl). " +
      "Confirme com o usuario antes (confirmed=true).",
    inputSchema: {
      campaignId: z.number().int().positive().describe("ID local da campanha no MecProAI."),
      thumbnailUrl: z.string().url().optional().describe("URL https publica da nova capa (JPG/PNG)."),
      confirmed: z.boolean().describe("true somente depois de confirmacao explicita do usuario."),
    },
  };

  async function trocarCapaHandler(input: { campaignId: number; thumbnailUrl?: string; confirmed: boolean }) {
    if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
    if (!input.confirmed) {
      return { content: [{ type: "text" as const, text: "Troca bloqueada: confirme com o usuario e envie confirmed=true." }], isError: true };
    }
    const campaign: any = await db.getCampaignById(input.campaignId);
    const project: any = campaign ? await db.getProjectById(campaign.projectId) : null;
    if (!campaign || !project || project.userId !== userId) {
      return { content: [{ type: "text" as const, text: `Campanha ${input.campaignId} nao encontrada para este usuario.` }], isError: true };
    }
    const adId = String(campaign.metaAdId || "").trim();
    if (!adId) {
      return { content: [{ type: "text" as const, text: `Campanha ${input.campaignId} ainda nao tem anuncio publicado na Meta.` }], isError: true };
    }
    let criativos: any[] = [];
    try { criativos = typeof campaign.creatives === "string" ? JSON.parse(campaign.creatives || "[]") : (campaign.creatives || []); } catch { criativos = []; }
    const capaUrl = input.thumbnailUrl || criativos[0]?.storyVideoThumbnailUrl || criativos[0]?.feedVideoThumbnailUrl;
    if (!capaUrl) {
      return { content: [{ type: "text" as const, text: "Informe thumbnailUrl: a campanha nao tem capa salva no primeiro criativo." }], isError: true };
    }
    try {
      const caller = await getCaller();
      const r: any = await caller.metaCampaigns.trocarCapaDoAnuncio({ adId, capaUrl } as any);
      await db.updateCampaign(input.campaignId, { metaCreativeId: r.creativeNovo, updatedAt: new Date() } as any).catch(() => {});
      return {
        content: [{ type: "text" as const, text: `Capa trocada no anuncio ${adId} da campanha ${input.campaignId}. Criativo novo ${r.creativeNovo} (antes ${r.creativeAnterior}). Status, publico e orcamento nao mudaram.` }],
        structuredContent: { campaignId: input.campaignId, ...r, capaUrl },
      };
    } catch (e: any) {
      return { content: [{ type: "text" as const, text: `Nao troquei a capa: ${e?.message || "erro desconhecido"}. O anuncio continua como estava.` }], isError: true };
    }
  }

  server.registerTool("replace_published_ad_thumbnail", trocarCapaToolConfig, trocarCapaHandler);

  server.registerTool("update_live_meta_campaign", updateLiveMetaCampaignToolConfig, updateLiveMetaCampaignHandler);
  server.registerTool("MECPROAI.update_live_meta_campaign", {
    ...updateLiveMetaCampaignToolConfig,
    title: "Atualizar campanha ativa na Meta (alias MECPROAI)",
  }, updateLiveMetaCampaignHandler);
  server.registerTool("mecproai.update_live_meta_campaign", {
    ...updateLiveMetaCampaignToolConfig,
    title: "Atualizar campanha ativa na Meta (alias mecproai)",
  }, updateLiveMetaCampaignHandler);

  server.registerTool(
    "publish_campaign",
    {
      title: "Publicar campanha na Meta",
      description:
        "PUBLICA a campanha na Meta Ads DE VERDADE — a partir daqui, o orçamento " +
        "real do cliente começa a ser gasto. NUNCA chame isso sem confirmação " +
        "explícita do usuário sobre orçamento, página e público antes. Publica " +
        "todos os ad sets da campanha (ou só os índices indicados), reaproveitando " +
        "a mesma campanha na Meta entre eles. Usa as imagens já geradas pelo " +
        "generate_campaign — se houver 2+ imagens distintas nos criativos, publica " +
        "como carrossel automaticamente; não gera imagem nova.\n\n" +
        "IDEMPOTÊNCIA: sempre gere um idempotencyKey único (ex: UUID v4) na " +
        "primeira vez que chamar essa tool pra uma dada intenção de publicação, " +
        "e reenvie o MESMO valor se precisar repetir a chamada (timeout, erro " +
        "de rede, retry automático). Isso evita publicar a campanha duas vezes " +
        "e gastar orçamento em dobro. Nunca gere uma key nova só porque a " +
        "resposta demorou ou pareceu falhar — reenvie a key original.",
      inputSchema: {
        campaignId: z.number().int().positive().describe("ID da campanha a publicar."),
        pageId: z.string().describe("ID da Página do Facebook (use list_meta_pages se não souber)."),
        destination: z.enum(["website", "lead_form"]).optional().describe("Padrão: website."),
        leadGenFormId: z.string().optional().describe("ID de um formulario instantaneo Meta ja existente. Obrigatorio para destination=lead_form publicar como formulario real."),
        linkUrl: z.string().optional().describe("URL de destino. Se omitido, tenta resolver automaticamente via WhatsApp/site da página."),
        adSetIndexes: z.array(z.number().int().min(0)).optional().describe("Quais ad sets publicar (por índice, começando em 0). Se omitido, publica todos."),
        idempotencyKey: z.string().min(8).max(200)
          .describe("Identificador único desta tentativa de publicação (ex: UUID v4). Reenvie o MESMO valor em caso de retry para evitar publicar a campanha duas vezes."),
        confirmationToken: z.string().max(80).optional()
          .describe("Token de confirmação explícita. Sem ele a ferramenta só valida e devolve o resumo com o token; NÃO publica. Só reenvie com o token depois que o usuário confirmar em linguagem clara."),
      },
    },
    async (input) => {
      if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
      const campaign: any = await db.getCampaignById(input.campaignId);
      if (!campaign) {
        return { content: [{ type: "text", text: `Campanha ${input.campaignId} não encontrada.` }], isError: true };
      }
      const project: any = await db.getProjectById(campaign.projectId);
      if (!project || project.userId !== userId) {
        return { content: [{ type: "text", text: `Campanha ${input.campaignId} não pertence a este usuário.` }], isError: true };
      }

      // Confirmacao explicita ANTES de reservar a idempotencyKey: a pre-checagem
      // local (a mesma da tela e do chat, inclusive divergencias de oferta)
      // roda primeiro e, passando, a ferramenta devolve o resumo e um token que
      // depende do estado atual da campanha. So um segundo envio com esse token
      // cria a campanha pausada. Se o rascunho mudar, o token deixa de valer.
      {
        const { pendenciasLocaisParaPublicar: preflightMcp } = await import("./publishPreflight");
        const antes = preflightMcp(campaign);
        if (!antes.ok) {
          const pendencias = antes.pendencias ?? [];
          const message = [
            "Publicação bloqueada antes de tocar na Meta. Pendências desta campanha:",
            ...pendencias.map((p) => [`- ${p.titulo}`, ...p.detalhes.map((d) => `    ${d}`)].join("\n")),
          ].join("\n");
          return {
            content: [{ type: "text", text: message }],
            structuredContent: { errorType: "pre_publish_blocked", stage: "pre_publish_local_checks", issues: antes.issues ?? [], pendencias },
            isError: true,
          };
        }
        const token = crypto.createHash("sha256")
          .update(JSON.stringify({ userId, campaign, pageId: input.pageId, destination: input.destination || "website", leadGenFormId: input.leadGenFormId || null, linkUrl: input.linkUrl || null, adSetIndexes: input.adSetIndexes ?? null }))
          .digest("hex").slice(0, 16);
        if (input.confirmationToken !== token) {
          const resumo = `Campanha ${campaign.id} "${campaign.name}" validada. Nada foi publicado. Para criar a campanha PAUSADA na Meta, peça a confirmação explícita do usuário e reenvie com confirmationToken="${token}" (e a mesma idempotencyKey).`;
          return {
            content: [{ type: "text", text: resumo }],
            structuredContent: { confirmationRequired: true, confirmationToken: token, campaignId: campaign.id, name: campaign.name, pageId: input.pageId, destination: input.destination || "website", adSetIndexes: input.adSetIndexes ?? null },
          };
        }
      }

      const requestKey = `publish_campaign:${input.idempotencyKey}`;
      let idempotency: Awaited<ReturnType<typeof db.reserveMcpIdempotencyKey>>;
      try {
        idempotency = await db.reserveMcpIdempotencyKey(userId, "publish_campaign", input.idempotencyKey);
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao verificar idempotência: ${e.message}` }], isError: true };
      }

      if (idempotency.kind === "cached_result") {
        const cached = idempotency.result || {};
        return {
          content: [{
            type: "text",
            text: `[Resultado já processado anteriormente para esta idempotencyKey — nenhuma publicação nova foi feita]\n\n${cached.summaryText || JSON.stringify(cached, null, 2)}`,
          }],
          structuredContent: { ...cached, fromCache: true },
          isError: cached.isError === true,
        };
      }
      if (idempotency.kind === "duplicate_in_progress") {
        return {
          content: [{ type: "text", text: "Já existe uma publicação em andamento com essa mesma idempotencyKey. Aguarde ela terminar em vez de repetir a chamada — repetir agora pode causar condição de corrida." }],
          isError: true,
        };
      }
      const idempotencyRecordId = idempotency.recordId;

      const adSets: any[] = (() => { try { return JSON.parse(campaign.adSets || "[]"); } catch { return []; } })();
      const creatives: any[] = (() => { try { return JSON.parse(campaign.creatives || "[]"); } catch { return []; } })();

      // Pre-checagem unica, a mesma do chat e da tela. Esta ferramenta tinha a
      // QUARTA copia das mesmas checagens (ad sets, copy de carrossel, imagem),
      // cada uma com a sua redacao, e nenhuma olhava `needsReview` — quem
      // publicava por aqui descobria a revisao so quando o router recusava.
      // Copia divergente foi exatamente a causa do caso de 22/10.
      const { pendenciasLocaisParaPublicar } = await import("./publishPreflight");
      const local = pendenciasLocaisParaPublicar(campaign);
      if (!local.ok) {
        const pendencias = local.pendencias ?? [];
        const avisosDeTexto = local.avisos ?? [];
        const message = [
          "Publicação bloqueada antes de tocar na Meta. Pendências desta campanha:",
          ...pendencias.map((p) => [`- ${p.titulo}`, ...p.detalhes.map((d) => `    ${d}`)].join("\n")),
          // Aproveita a volta: quem ja vai mexer no texto resolve os dois de uma vez.
          ...(avisosDeTexto.length ? ["", "Aproveite para corrigir também (não bloqueia):", ...avisosDeTexto.map((a) => `- ${a}`)] : []),
        ].join("\n");
        await db.failMcpIdempotencyKey(idempotencyRecordId, message);
        return {
          content: [{ type: "text", text: message }],
          structuredContent: {
            // `creative_copy_audit` preservado pra nao quebrar quem ja
            // distinguia esse caso; os outros tipos entram em `pendencias`.
            errorType: pendencias.some((p) => p.tipo === "copy_carrossel") ? "creative_copy_audit" : "pre_publish_blocked",
            stage: "pre_publish_local_checks",
            issues: local.issues ?? [],
            pendencias,
            ...(avisosDeTexto.length ? { avisos: avisosDeTexto } : {}),
          },
          isError: true,
        };
      }

      let caller;
      try {
        caller = await getCaller();
      } catch (e: any) {
        await db.failMcpIdempotencyKey(idempotencyRecordId, e.message);
        return { content: [{ type: "text", text: e.message }], isError: true };
      }

      const orderedCreatives = orderedCreativesForCarousel(creatives);
      const uniqueImages = Array.from(new Set(
        orderedCreatives
          .map((c: any) => getCreativeMedia(c))
          .filter((x: any) => x.hash || x.url)
          .map((x: any) => x.hash ? `hash:${x.hash}` : `url:${x.url}`)
      )).slice(0, 10);

      async function resolveToHash(tagged: string): Promise<string> {
        if (tagged.startsWith("hash:")) return tagged.slice(5);
        const url = tagged.slice(4);
        const imgRes = await fetch(url, { signal: AbortSignal.timeout(15000) });
        const buf = Buffer.from(await imgRes.arrayBuffer());
        const uploadResult: any = await caller.integrations.uploadImageToMeta({
          imageBase64: buf.toString("base64"),
          fileName: `campaign-${input.campaignId}-${Date.now()}.jpg`,
          campaignId: input.campaignId,
        } as any);
        return uploadResult.hash || uploadResult.imageHash;
      }

      let imageHash: string | undefined;
      let imageHashes: string[] | undefined;
      try {
        if (uniqueImages.length === 1) {
          imageHash = await resolveToHash(uniqueImages[0]);
        } else if (uniqueImages.length >= 2) {
          // [] quebrava o schema (imageHashes min 2) em criativo so de video.
          imageHashes = await Promise.all(uniqueImages.map(resolveToHash));
        }
      } catch (e: any) {
        await db.failMcpIdempotencyKey(idempotencyRecordId, `Falha ao enviar imagem(ns): ${e.message}`);
        return { content: [{ type: "text", text: `Falha ao enviar imagem(ns) pra Meta: ${e.message}` }], isError: true };
      }

      let linkUrl = input.linkUrl;
      if (!linkUrl) {
        try {
          const resolved: any = await caller.competitors.resolvePageLink({ pageId: input.pageId });
          linkUrl = resolved?.whatsappUrl || (resolved?.website ? (resolved.website.startsWith("http") ? resolved.website : `https://${resolved.website}`) : undefined);
        } catch { /* segue sem link automático */ }
      }

      const NON_RETRYABLE_ERROR_CODES = new Set(["UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND"]);

      const indexesToPublish = input.adSetIndexes?.length ? input.adSetIndexes : adSets.map((_, i) => i);
      const results: { adSetName: string; success: boolean; jaPublicada?: boolean; error?: string; errorCode?: string; retryable?: boolean }[] = [];
      let sharedMetaCampaignId: string | undefined;

      for (const idx of indexesToPublish) {
        const adSetName = adSets[idx]?.name || `Conjunto ${idx + 1}`;
        try {
          const result: any = await caller.campaigns.publishToMeta({
            campaignId: input.campaignId,
            projectId: campaign.projectId,
            pageId: input.pageId,
            destination: input.destination || "website",
            leadGenFormId: input.leadGenFormId,
            linkUrl,
            imageHash,
            imageHashes,
            adSetIndex: idx,
            ...(sharedMetaCampaignId ? { existingMetaCampaignId: sharedMetaCampaignId } : {}),
          } as any);
          if (!sharedMetaCampaignId && result?.campaignId) sharedMetaCampaignId = result.campaignId;
          // Trava de duplicidade devolveu a publicacao anterior: nada novo foi criado
          // na Meta. Achado real (24/11): a resposta dizia "1/1 publicado" e parecia
          // que a capa nova tinha subido.
          results.push({ adSetName, success: true, ...(result?.jaPublicada ? { jaPublicada: true } : {}) });
        } catch (e: any) {
          const errorCode: string | undefined = e?.code;
          results.push({
            adSetName,
            success: false,
            error: e?.message || "Erro desconhecido ao publicar.",
            ...(errorCode ? { errorCode, retryable: !NON_RETRYABLE_ERROR_CODES.has(errorCode) } : {}),
          });
        }
      }

      const successCount = results.filter(r => r.success).length;
      const summary = results.map(r => !r.success ? `❌ ${r.adSetName}: ${r.error}` : (r as any).jaPublicada ? `♻️ ${r.adSetName}: ja estava publicado; NADA novo foi criado na Meta (para trocar so a capa, use replace_published_ad_thumbnail)` : `✅ ${r.adSetName}`).join("\n");
      const jaPublicados = results.filter(r => r.success && r.jaPublicada).length;
      const summaryText = jaPublicados === results.length && results.length > 0
        ? `Nada novo publicado: ${jaPublicados} conjunto(s) ja estavam na Meta.\n\n${summary}`
        : `${successCount - jaPublicados}/${results.length} ad set(s) publicado(s) na Meta${jaPublicados ? ` (${jaPublicados} ja estavam publicados)` : ""}.\n\n${summary}`;
      const isPartial = successCount > 0 && successCount < results.length;
      const failedSummary = results
        .filter(r => !r.success)
        .map(r => `${r.adSetName}: ${r.error}`)
        .join("\n");
      const finalPayload = {
        successCount,
        total: results.length,
        results,
        metaCampaignId: sharedMetaCampaignId,
        summaryText,
        status: successCount === results.length ? "success" : successCount === 0 ? "error" : "partial",
        isError: successCount !== results.length,
      };

      if (successCount !== results.length) {
        await db.updateCampaign(input.campaignId, {
          publishStatus: successCount === 0 ? "error" : "partial",
          publishError: failedSummary || "Publicação parcial na Meta.",
        } as any).catch(() => {});
      }

      await db.completeMcpIdempotencyKey(idempotencyRecordId, finalPayload);

      return {
        content: [{ type: "text", text: summaryText }],
        structuredContent: { successCount, total: results.length, results, metaCampaignId: sharedMetaCampaignId, partial: isPartial },
        isError: successCount !== results.length,
      };
    }
  );

  // ── publish_google_campaign (Pesquisa) ─────────────────────────────────
  server.registerTool(
    "publish_google_campaign",
    {
      title: "Publicar campanha de Pesquisa no Google Ads",
      description:
        "CRIA no Google Ads uma campanha de PESQUISA (texto) com um grupo de anúncios, palavras-chave e um " +
        "anúncio responsivo. A campanha e o anúncio nascem PAUSADOS: nada é gasto até o usuário ativar na " +
        "conta do Google Ads. Só funciona com conta de anunciante (conta gerente/MCC sem conta filha é recusada). " +
        "NUNCA chame sem confirmação explícita do usuário sobre orçamento, textos e palavras-chave: passe " +
        "confirmadoPeloUsuario=true somente depois dessa confirmação. Textos são conferidos, não cortados: " +
        "título acima de 30 caracteres ou descrição acima de 90 é recusado. Vídeo não existe em Pesquisa.\n\n" +
        "IDEMPOTÊNCIA: gere um idempotencyKey único (UUID v4) por intenção de publicação e reenvie o MESMO valor " +
        "em retry, para não criar a campanha duas vezes.",
      inputSchema: {
        campaignId: z.number().int().positive().describe("ID do rascunho no MecProAI que originou esta campanha (para registrar a publicação)."),
        campaignName: z.string().min(3).max(120),
        dailyBudgetReais: z.number().positive().describe("Orçamento diário em reais."),
        durationDays: z.number().int().positive().optional().describe("Duração em dias. Omitido = sem data final."),
        bidding: z.enum(["MAXIMIZE_CLICKS", "MAXIMIZE_CONVERSIONS"]).default("MAXIMIZE_CLICKS")
          .describe("MAXIMIZE_CONVERSIONS só faz sentido com ação de conversão configurada no Google."),
        keywords: z.array(z.string().min(2)).min(1).describe('Palavras-chave. Use "frase" para correspondência de frase e [exata] para exata; sem aspas é ampla.'),
        negativeKeywords: z.array(z.string()).default([]),
        ads: z.array(z.object({
          headlines: z.array(z.string()).describe("3 a 15 títulos, até 30 caracteres cada."),
          descriptions: z.array(z.string()).describe("2 a 4 descrições, até 90 caracteres cada."),
          finalUrl: z.string().url().describe("URL final (https)."),
        })).min(1).max(3),
        confirmadoPeloUsuario: z.literal(true).describe("Só true depois de o usuário ter confirmado orçamento, textos e palavras-chave."),
        idempotencyKey: z.string().min(8).max(200),
      },
    },
    async (input) => {
      if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
      const campaign: any = await db.getCampaignById(input.campaignId);
      if (!campaign) return { content: [{ type: "text", text: `Campanha ${input.campaignId} não encontrada.` }], isError: true };
      const project: any = await db.getProjectById(campaign.projectId);
      if (!project || project.userId !== userId) {
        return { content: [{ type: "text", text: `Campanha ${input.campaignId} não pertence a este usuário.` }], isError: true };
      }

      const { conferirCampanhaPesquisa, dataGoogle } = await import("./googleAdsPublicar");
      const problemas = conferirCampanhaPesquisa({
        campaignName: input.campaignName, dailyBudgetReais: input.dailyBudgetReais, durationDays: input.durationDays,
        keywords: input.keywords, negativeKeywords: input.negativeKeywords, ads: input.ads as any,
      });
      if (problemas.length) {
        return {
          content: [{ type: "text", text: "Nada foi criado no Google. Corrija antes de publicar:\n" + problemas.map((p) => `- ${p}`).join("\n") }],
          structuredContent: { problemas },
          isError: true,
        };
      }

      let idempotency: Awaited<ReturnType<typeof db.reserveMcpIdempotencyKey>>;
      try {
        idempotency = await db.reserveMcpIdempotencyKey(userId, "publish_google_campaign", input.idempotencyKey);
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao verificar idempotência: ${e.message}` }], isError: true };
      }
      if (idempotency.kind === "cached_result") {
        const cached = idempotency.result || {};
        return {
          content: [{ type: "text", text: `[Resultado já processado para esta idempotencyKey: nenhuma campanha nova foi criada]\n\n${cached.summaryText || JSON.stringify(cached, null, 2)}` }],
          structuredContent: { ...cached, fromCache: true },
          isError: cached.isError === true,
        };
      }
      if (idempotency.kind === "duplicate_in_progress") {
        return { content: [{ type: "text", text: "Já existe uma publicação em andamento com essa idempotencyKey. Aguarde em vez de repetir." }], isError: true };
      }
      const recordId = idempotency.recordId;

      try {
        const caller = await getCaller();
        const agora = new Date();
        const result: any = await caller.campaigns.publishToGoogle({
          campaignId: input.campaignId,
          projectId: campaign.projectId,
          campaignName: input.campaignName,
          campaignType: "SEARCH",
          biddingStrategy: input.bidding,
          dailyBudgetMicros: Math.round(input.dailyBudgetReais * 1_000_000),
          startDate: dataGoogle(agora),
          ...(input.durationDays ? { endDate: dataGoogle(agora, input.durationDays) } : {}),
          locations: ["BR"],
          languages: ["pt"],
          devices: ["MOBILE", "DESKTOP"],
          keywords: input.keywords,
          negativeKeywords: input.negativeKeywords,
          ads: input.ads,
        } as any);
        // Grava os IDs do Google na campanha do MecProAI. O router tenta o mesmo, mas engole o erro
        // e, na pratica, o ID ficou nulo; aqui a falha aparece no log em vez de sumir.
        if (result?.googleCampaignId) {
          try {
            await db.updateCampaign(input.campaignId, {
              googleCampaignId: String(result.googleCampaignId),
              googleAdGroupId: result.googleAdGroupId ? String(result.googleAdGroupId) : null,
            } as any);
          } catch (e: any) {
            console.warn("[mcp] publish_google_campaign: IDs do Google nao salvos na campanha", { campaignId: input.campaignId, error: e?.message });
          }
        }
        const summaryText =
          `Campanha criada no Google Ads, PAUSADA (nada será gasto até você ativar).\n` +
          `Campanha: ${result.googleCampaignId} | Grupo: ${result.googleAdGroupId} | Anúncios: ${(result.googleAdIds || []).join(", ") || "nenhum"}\n` +
          `Orçamento: R$ ${input.dailyBudgetReais}/dia. Para ativar, abra a campanha no Google Ads e revise antes.`;
        const payload = { summaryText, isError: false, googleCampaignId: result.googleCampaignId, googleAdGroupId: result.googleAdGroupId, googleAdIds: result.googleAdIds };
        await db.completeMcpIdempotencyKey(recordId, payload);
        return { content: [{ type: "text", text: summaryText }], structuredContent: payload };
      } catch (e: any) {
        await db.failMcpIdempotencyKey(recordId, e.message);
        return { content: [{ type: "text", text: `Falha ao criar no Google: ${e.message}` }], isError: true };
      }
    }
  );

  // ── list_google_campaigns (somente leitura: id, nome, status e metricas) ──
  server.registerTool(
    "list_google_campaigns",
    {
      title: "Listar campanhas do Google Ads com status real",
      description:
        "SOMENTE LEITURA. Lista as campanhas da conta Google Ads conectada com id, nome, status (ENABLED/PAUSED/REMOVED) e métricas do período. " +
        "Use para saber se uma campanha está pausada ou entregando e para obter o googleCampaignId antes de set_google_status.",
      inputSchema: { period: z.enum(["7d", "30d", "90d"]).default("30d") },
    },
    async (input) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      const integracao: any = await db.getApiIntegration(userId, "google");
      if (!integracao?.isActive) {
        return { content: [{ type: "text", text: "Google Ads não está conectado. Conecte em Integrações → Google Ads." }], isError: true };
      }
      try {
        const caller = await getCaller();
        const r: any = await caller.googleCampaigns.list({ period: input.period });
        const linhas = (r.campaigns || []).slice(0, 30).map((c: any) =>
          `${c.id} | ${c.name} | ${c.status} | impr ${c.metrics?.impressions ?? 0} | cliques ${c.metrics?.clicks ?? 0} | gasto R$ ${((c.metrics?.costMicros ?? 0) / 1_000_000).toFixed(2)}`);
        const texto = linhas.length ? `Campanhas Google (${input.period}):\n${linhas.join("\n")}` : "Nenhuma campanha encontrada na conta Google conectada.";
        return { content: [{ type: "text", text: texto }], structuredContent: { total: r.total, campaigns: (r.campaigns || []).slice(0, 30) } };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao listar campanhas do Google: ${e.message}` }], isError: true };
      }
    }
  );

  // ── set_google_status (ativar / pausar campanha de Pesquisa) ──────────
  server.registerTool(
    "set_google_status",
    {
      title: "Ativar ou pausar campanha no Google Ads",
      description:
        "ATIVA (ENABLED) ou PAUSA (PAUSED) uma campanha do Google Ads junto com os grupos e anúncios dela. " +
        "Campanhas criadas por publish_google_campaign nascem PAUSADAS, no nível de campanha E de anúncio, " +
        "e só entregam depois desta chamada — mexer só na campanha deixa o anúncio parado. " +
        "ATIVAR começa a gastar o orçamento diário. Só chame com confirmadoPeloUsuario=true depois de o usuário " +
        "pedir explicitamente para ativar, ciente do orçamento. Pausar é sempre seguro.",
      inputSchema: {
        campaignId: z.number().int().positive().describe("ID do rascunho no MecProAI (valida que a campanha é do usuário)."),
        googleCampaignId: z.string().regex(/^\d+$/).optional().describe("ID da campanha no Google. Omitido, usa o googleCampaignId salvo na campanha."),
        status: z.enum(["ENABLED", "PAUSED"]),
        confirmadoPeloUsuario: z.literal(true).describe("Só true depois de o usuário pedir explicitamente."),
      },
    },
    async (input) => {
      if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
      const campaign: any = await db.getCampaignById(input.campaignId);
      if (!campaign) return { content: [{ type: "text", text: `Campanha ${input.campaignId} não encontrada.` }], isError: true };
      const project: any = await db.getProjectById(campaign.projectId);
      if (!project || project.userId !== userId) {
        return { content: [{ type: "text", text: `Campanha ${input.campaignId} não pertence a este usuário.` }], isError: true };
      }
      const salvo = campaign.googleCampaignId ? String(campaign.googleCampaignId) : "";
      if (salvo && input.googleCampaignId && salvo !== input.googleCampaignId) {
        return { content: [{ type: "text", text: `A campanha ${input.campaignId} está ligada à campanha Google ${salvo}, não a ${input.googleCampaignId}. Nada foi alterado.` }], isError: true };
      }
      const alvo = input.googleCampaignId || salvo;
      if (!alvo) {
        return { content: [{ type: "text", text: `A campanha ${input.campaignId} não tem googleCampaignId salvo. Publique no Google primeiro, ou informe googleCampaignId.` }], isError: true };
      }
      const integracao: any = await db.getApiIntegration(userId, "google");
      if (!integracao?.isActive) {
        return { content: [{ type: "text", text: "Google Ads não está conectado. Conecte em Integrações → Google Ads." }], isError: true };
      }
      try {
        const caller = await getCaller();
        const r: any = await caller.googleCampaigns.setFullStatus({ campaignId: alvo, status: input.status });
        const texto = `${input.status === "ENABLED" ? "ATIVADA" : "PAUSADA"} no Google Ads: campanha ${alvo}, ${r.adGroups} grupo(s), ${r.ads} anúncio(s).`;
        return { content: [{ type: "text", text: texto }], structuredContent: { ok: true, ...r } };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao mudar o status no Google: ${e.message}` }], isError: true };
      }
    }
  );

  // ── set_google_budget (orcamento diario da campanha de Pesquisa) ──────
  server.registerTool(
    "set_google_budget",
    {
      title: "Definir o orçamento diário de uma campanha no Google Ads",
      description:
        "Altera o ORÇAMENTO DIÁRIO de uma campanha do Google Ads, em reais. " +
        "No Google o orçamento é um recurso separado da campanha e pode servir várias: se este for compartilhado, " +
        "a chamada é RECUSADA e nada é alterado, listando as campanhas que dividem o mesmo orçamento. " +
        "Aumentar o orçamento de uma campanha ativa aumenta o gasto. Só chame com confirmadoPeloUsuario=true " +
        "depois de o usuário informar o valor.",
      inputSchema: {
        campaignId: z.number().int().positive().describe("ID do rascunho no MecProAI (valida que a campanha é do usuário)."),
        googleCampaignId: z.string().regex(/^\d+$/).optional().describe("ID da campanha no Google. Omitido, usa o googleCampaignId salvo na campanha."),
        dailyBudgetReais: z.number().min(1).describe("Novo orçamento diário em reais."),
        confirmadoPeloUsuario: z.literal(true).describe("Só true depois de o usuário informar o valor."),
      },
    },
    async (input) => {
      if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
      const campaign: any = await db.getCampaignById(input.campaignId);
      if (!campaign) return { content: [{ type: "text", text: `Campanha ${input.campaignId} não encontrada.` }], isError: true };
      const project: any = await db.getProjectById(campaign.projectId);
      if (!project || project.userId !== userId) {
        return { content: [{ type: "text", text: `Campanha ${input.campaignId} não pertence a este usuário.` }], isError: true };
      }
      const salvo = campaign.googleCampaignId ? String(campaign.googleCampaignId) : "";
      if (salvo && input.googleCampaignId && salvo !== input.googleCampaignId) {
        return { content: [{ type: "text", text: `A campanha ${input.campaignId} está ligada à campanha Google ${salvo}, não a ${input.googleCampaignId}. Nada foi alterado.` }], isError: true };
      }
      const alvo = input.googleCampaignId || salvo;
      if (!alvo) {
        return { content: [{ type: "text", text: `A campanha ${input.campaignId} não tem googleCampaignId salvo. Publique no Google primeiro, ou informe googleCampaignId.` }], isError: true };
      }
      const integracao: any = await db.getApiIntegration(userId, "google");
      if (!integracao?.isActive) {
        return { content: [{ type: "text", text: "Google Ads não está conectado. Conecte em Integrações → Google Ads." }], isError: true };
      }
      try {
        const caller = await getCaller();
        const r: any = await caller.googleCampaigns.updateBudget({
          campaignId: alvo,
          dailyBudget: input.dailyBudgetReais,
          recusarSeCompartilhado: true,
        });
        const texto = `Orçamento diário da campanha ${alvo} definido em R$ ${input.dailyBudgetReais.toFixed(2)}/dia.`;
        return { content: [{ type: "text", text: texto }], structuredContent: { ok: true, googleCampaignId: alvo, ...r } };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao mudar o orçamento no Google: ${e.message}` }], isError: true };
      }
    }
  );

  // ── mcc_authorize_url / mcc_authorize_code (admin: autoriza o login da MCC da plataforma) ──
  server.registerTool(
    "mcc_authorize_url",
    {
      title: "Gerar o link para autorizar o login da MCC do MecPro",
      description: "SOMENTE ADMIN. Devolve o link do Google para o administrador da MCC autorizar o MecPro. Depois da autorização o navegador abre a página /auth/google/callback com ?code= na barra de endereço; esse code vai para mcc_authorize_code.",
      inputSchema: { redirectUri: z.string().url().describe("Ex.: https://www.mecproai.com/auth/google/callback (precisa estar cadastrada no cliente OAuth).") },
    },
    async (input) => {
      if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
      try {
        const caller = await getCaller();
        const r: any = await caller.googleCampaigns.mccAutorizarUrl({ redirectUri: input.redirectUri });
        return { content: [{ type: "text", text: r.url }], structuredContent: { ok: true, ...r } };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha: ${e.message}` }], isError: true };
      }
    }
  );

  server.registerTool(
    "mcc_authorize_code",
    {
      title: "Concluir a autorização do login da MCC",
      description: "SOMENTE ADMIN. Troca o code do Google por um token e o guarda no servidor, só se o login tiver acesso à MCC informada. O token nunca é devolvido. O code vale uma vez e expira em minutos.",
      inputSchema: {
        code: z.string().min(10).max(2000),
        redirectUri: z.string().url(),
        mccCustomerId: z.string().min(1).max(20).describe("ID da MCC, 10 dígitos."),
        confirmadoPeloUsuario: z.literal(true).describe("Só true depois de o usuário pedir para salvar."),
      },
    },
    async (input) => {
      if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
      try {
        const caller = await getCaller();
        const r: any = await caller.googleCampaigns.mccAutorizarCodigo({ code: input.code, redirectUri: input.redirectUri, mccCustomerId: input.mccCustomerId });
        return { content: [{ type: "text", text: `Login da MCC ${r.mccCustomerId} autorizado e guardado no servidor (${r.contasAcessiveis} conta(s) acessível(is)).` }], structuredContent: { ok: true, ...r } };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha: ${e.message}` }], isError: true };
      }
    }
  );

  // ── link_google_account / google_link_status (convite para a MCC do MecPro) ──
  server.registerTool(
    "link_google_account",
    {
      title: "Convidar uma conta Google Ads para a MCC do MecPro",
      description:
        "Envia o convite para a conta Google Ads informada passar a ser gerenciada pela MCC do MecPro. NÃO gasta verba. " +
        "O dono da conta precisa ACEITAR o convite no Google Ads (Administração > Acesso e segurança > Gerentes). " +
        "Recusa IDs já vinculados a outro usuário. Só chame com confirmadoPeloUsuario=true depois de o usuário informar o ID e pedir o convite.",
      inputSchema: {
        customerId: z.string().min(1).max(20).describe("ID da conta Google Ads, 10 dígitos (com ou sem traços)."),
        confirmadoPeloUsuario: z.literal(true).describe("Só true depois de o usuário pedir o convite."),
      },
    },
    async (input) => {
      if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
      try {
        const caller = await getCaller();
        const r: any = await caller.googleCampaigns.mccConvidar({ customerId: input.customerId });
        const texto = r.convidou
          ? `Convite enviado para a conta ${r.customerId}. O dono precisa aceitar no Google Ads (Administração > Acesso e segurança > Gerentes).`
          : `A conta ${r.customerId} já está com vínculo ${r.status}. Nenhum convite novo foi enviado.`;
        return { content: [{ type: "text", text: texto }], structuredContent: { ok: true, ...r } };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao convidar: ${e.message}` }], isError: true };
      }
    }
  );

  server.registerTool(
    "google_link_status",
    {
      title: "Status do vínculo de uma conta Google Ads com a MCC",
      description: "SOMENTE LEITURA. Informa se o convite está PENDENTE, ATIVO, RECUSADO ou CANCELADO. Só responde para contas vinculadas pelo próprio usuário.",
      inputSchema: { customerId: z.string().min(1).max(20).describe("ID da conta Google Ads, 10 dígitos.") },
    },
    async (input) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      try {
        const caller = await getCaller();
        const r: any = await caller.googleCampaigns.mccStatus({ customerId: input.customerId });
        return { content: [{ type: "text", text: `Conta ${r.customerId}: vínculo ${r.status}.` }], structuredContent: { ok: true, ...r } };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao consultar: ${e.message}` }], isError: true };
      }
    }
  );

  // ── query_google_ads (GAQL livre, somente leitura) ─────────────────────
  server.registerTool(
    "query_google_ads",
    {
      title: "Consultar o Google Ads com GAQL (somente leitura)",
      description:
        "SOMENTE LEITURA. Roda UMA consulta GAQL (SELECT ... FROM ...) na conta Google Ads conectada e devolve as linhas. " +
        "Não altera nada. Máx. 200 linhas (LIMIT 50 se omitido), sem ponto e vírgula. " +
        "Exemplos: termos de pesquisa (search_term_view: search_term_view.search_term, metrics.impressions, metrics.clicks), " +
        "índice de qualidade (ad_group_criterion.quality_info.quality_score), participação em impressões (metrics.search_impression_share), " +
        "histórico de alterações (change_event), recomendações (recommendation). Filtros de data: segments.date DURING LAST_7_DAYS. " +
        "Ao filtrar por campaign.id, inclua campaign.id no SELECT.",
      inputSchema: { query: z.string().min(1).max(4000).describe("Consulta GAQL: SELECT ... FROM <recurso> [WHERE ...] [LIMIT n]") },
    },
    async (input) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      const integracao: any = await db.getApiIntegration(userId, "google");
      if (!integracao?.isActive) {
        return { content: [{ type: "text", text: "Google Ads não está conectado." }], isError: true };
      }
      try {
        const caller = await getCaller();
        const r: any = await caller.googleCampaigns.queryGaql({ query: input.query });
        const aviso = r.cortada ? " (resposta cortada por tamanho)" : "";
        return { content: [{ type: "text", text: `${r.total} linha(s)${aviso}.\n${JSON.stringify(r.linhas)}` }], structuredContent: { ok: true, ...r } };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha na consulta: ${e.message}` }], isError: true };
      }
    }
  );

  // ── audit_google_campaign (somente leitura) ────────────────────────────
  server.registerTool(
    "audit_google_campaign",
    {
      title: "Auditar uma campanha de Pesquisa no Google Ads",
      description:
        "SOMENTE LEITURA. Devolve o status real da campanha (primary status e motivos), grupos, anúncios com status e aprovação, " +
        "palavras-chave com status de veiculação e imagens vinculadas. Use para saber se a campanha está apta a veicular e achar grupo sem anúncio.",
      inputSchema: {
        googleCampaignId: z.string().regex(/^\d+$/).describe("ID da campanha no Google."),
      },
    },
    async (input) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      const integracao: any = await db.getApiIntegration(userId, "google");
      if (!integracao?.isActive) {
        return { content: [{ type: "text", text: "Google Ads não está conectado." }], isError: true };
      }
      try {
        const caller = await getCaller();
        const r: any = await caller.googleCampaigns.auditCampaign({ campaignId: input.googleCampaignId });
        return { content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: { ok: true, ...r } };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha na auditoria: ${e.message}` }], isError: true };
      }
    }
  );

  // ── add_google_images (extensao de imagem em campanha de Pesquisa) ─────
  server.registerTool(
    "add_google_images",
    {
      title: "Adicionar imagens a uma campanha de Pesquisa no Google Ads",
      description:
        "Anexa imagens (extensão de imagem) a uma campanha de Pesquisa do Google Ads. NÃO aumenta o gasto. " +
        "Cada imagem precisa ser JPEG ou PNG de até 5 MB, em URL https pública, e quadrada 1:1 (mín. 300x300) " +
        "ou paisagem 1,91:1 (mín. 600x314); arte vertical 9:16 é recusada e nada é enviado. " +
        "Use fotos sem texto e sem preço: o Google reprova imagem com texto sobreposto. Envie ao menos 1 quadrada e 1 paisagem.",
      inputSchema: {
        campaignId: z.number().int().positive().describe("ID do rascunho no MecProAI (valida que a campanha é do usuário)."),
        googleCampaignId: z.string().regex(/^\d+$/).optional().describe("ID da campanha no Google. Omitido, usa o googleCampaignId salvo."),
        imagens: z.array(z.object({ url: z.string().url(), nome: z.string().max(60).optional() })).min(1).max(20),
      },
    },
    async (input) => {
      if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
      const campaign: any = await db.getCampaignById(input.campaignId);
      if (!campaign) return { content: [{ type: "text", text: `Campanha ${input.campaignId} não encontrada.` }], isError: true };
      const project: any = await db.getProjectById(campaign.projectId);
      if (!project || project.userId !== userId) {
        return { content: [{ type: "text", text: `Campanha ${input.campaignId} não pertence a este usuário.` }], isError: true };
      }
      const salvo = campaign.googleCampaignId ? String(campaign.googleCampaignId) : "";
      if (salvo && input.googleCampaignId && salvo !== input.googleCampaignId) {
        return { content: [{ type: "text", text: `A campanha ${input.campaignId} está ligada à campanha Google ${salvo}, não a ${input.googleCampaignId}. Nada foi alterado.` }], isError: true };
      }
      const alvo = input.googleCampaignId || salvo;
      if (!alvo) {
        return { content: [{ type: "text", text: `A campanha ${input.campaignId} não tem googleCampaignId salvo. Informe googleCampaignId.` }], isError: true };
      }
      const integracao: any = await db.getApiIntegration(userId, "google");
      if (!integracao?.isActive) {
        return { content: [{ type: "text", text: "Google Ads não está conectado. Conecte em Integrações → Google Ads." }], isError: true };
      }
      try {
        const caller = await getCaller();
        const r: any = await caller.googleCampaigns.addImages({ campaignId: alvo, imagens: input.imagens });
        const av = r.avisos?.length ? ` Avisos: ${r.avisos.join(" ")}` : "";
        return { content: [{ type: "text", text: `${r.anexadas} imagem(ns) anexada(s) à campanha ${alvo} (${r.quadradas} quadrada(s), ${r.paisagem} paisagem).${av}` }], structuredContent: { ok: true, ...r } };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao anexar imagens no Google: ${e.message}` }], isError: true };
      }
    }
  );

  // ── set_tiktok_status (ativar / pausar campanha criada pelo MecProAI) ───
  server.registerTool(
    "set_tiktok_status",
    {
      title: "Ativar ou pausar campanha no TikTok Ads",
      description:
        "ATIVA (ENABLE) ou PAUSA (DISABLE) uma campanha do TikTok Ads: anúncios, grupo e campanha de uma vez. " +
        "Em campanha Smart+ muda a campanha (o grupo mantém o status que tinha, e ativar põe para gastar tudo o que estiver ativo dentro dela). " +
        "ATIVAR começa a gastar o orçamento diário. Só chame com confirmadoPeloUsuario=true depois de o usuário pedir explicitamente para ativar, " +
        "ciente do orçamento. Pausar é sempre seguro.",
      inputSchema: {
        campaignId: z.number().int().positive().describe("ID do rascunho no MecProAI (valida que a campanha é do usuário)."),
        tiktokCampaignId: z.string().regex(/^\d+$/),
        tiktokAdGroupId: z.string().regex(/^\d+$/),
        tiktokAdIds: z.array(z.string().regex(/^\d+$/)).max(20).default([]),
        status: z.enum(["ENABLE", "DISABLE"]),
        confirmadoPeloUsuario: z.literal(true).describe("Só true depois de o usuário pedir explicitamente."),
      },
    },
    async (input) => {
      if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
      const campaign: any = await db.getCampaignById(input.campaignId);
      if (!campaign) return { content: [{ type: "text", text: `Campanha ${input.campaignId} não encontrada.` }], isError: true };
      const project: any = await db.getProjectById(campaign.projectId);
      if (!project || project.userId !== userId) {
        return { content: [{ type: "text", text: `Campanha ${input.campaignId} não pertence a este usuário.` }], isError: true };
      }
      if (campaign.tiktokCampaignId && String(campaign.tiktokCampaignId) !== input.tiktokCampaignId) {
        return { content: [{ type: "text", text: `A campanha ${input.campaignId} está ligada à campanha TikTok ${campaign.tiktokCampaignId}, não a ${input.tiktokCampaignId}. Nada foi alterado.` }], isError: true };
      }
      const integracao: any = await db.getApiIntegration(userId, "tiktok");
      if (!integracao?.isActive || !integracao.accessToken || !integracao.accountId) {
        return { content: [{ type: "text", text: "TikTok Ads não está conectado." }], isError: true };
      }
      const { criarClienteTikTok, mudarStatusTikTok } = await import("./tiktokPublicar");
      try {
        const r = await mudarStatusTikTok(criarClienteTikTok(String(integracao.accessToken)), String(integracao.accountId),
          { campaignId: input.tiktokCampaignId, adGroupId: input.tiktokAdGroupId, adIds: input.tiktokAdIds }, input.status);
        const verbo = input.status === "ENABLE" ? "ATIVADA" : "PAUSADA";
        const texto = r.smartPlus
          ? `${verbo} no TikTok: campanha Smart+ ${r.campanha} (status conferido). Grupo não foi alterado; ${r.anuncios ? `${r.anuncios} anúncio(s) também mudaram` : "anúncios não foram alterados"}.`
          : `${verbo} no TikTok: campanha ${r.campanha}, grupo ${r.grupo}, ${r.anuncios} anúncio(s).`;
        return { content: [{ type: "text", text: texto }], structuredContent: { ok: true, ...r, status: input.status } };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao mudar o status no TikTok: ${e.message}` }], isError: true };
      }
    }
  );

  // ── TikTok: entrada comum de validate/publish (objetivo real, Pixel, videos) ──
  const entradaTikTokSchema = {
    campaignId: z.number().int().positive().describe("ID do rascunho no MecProAI que originou esta campanha."),
    campaignName: z.string().min(3).max(120),
    dailyBudgetReais: z.number().positive().describe("Orçamento diário por grupo de anúncios, na moeda da conta (BRL)."),
    landingPageUrl: z.string().min(4).describe("Página de destino. https e UTMs do TikTok são acrescentados sem apagar parâmetros existentes."),
    adText: z.string().min(3).max(300).describe("Texto do anúncio. Links, # e @ são retirados e o texto é encurtado para 100 caracteres sem cortar palavra."),
    callToAction: z.string().default("LEARN_MORE"),
    displayName: z.string().min(2).max(40).describe("Nome da conta de TikTok autorizada que assina o anúncio (para escolher a identidade)."),
    objetivo: z.enum(["sales", "conversions", "leads", "traffic", "awareness"]).optional()
      .describe("Objetivo no TikTok. Padrão: o objetivo do rascunho. sales/conversions/leads usam WEB_CONVERSIONS com Pixel (compra = SHOPPING, lead = FORM)."),
    pixelId: z.string().regex(/^\d+$/).optional().describe("Pixel do TikTok. Padrão: o Pixel ativo da conta."),
    optimizationEvent: z.string().optional().describe("Evento de otimização do Pixel (SHOPPING, ON_WEB_ORDER, FORM...). Padrão conforme o objetivo."),
    autorizarTrafego: z.boolean().default(false).describe("true SÓ se o usuário autorizou explicitamente publicar como tráfego quando vendas não for possível (sem Pixel)."),
    enquadramento: z.enum(["preservar", "preencher"]).default("preservar").describe("Ao adaptar a proporção: preservar (sem cortar, fundo desfocado) ou preencher (corte centrado no assunto)."),
    videos: z.array(z.object({
      videoId: z.string().optional(),
      videoUrl: z.string().url().optional(),
      nomeNaBiblioteca: z.string().optional(),
      nome: z.string().optional(),
    })).max(5).default([]).describe("Vídeos (um anúncio cada). videoUrl é conferido e adaptado (proporção, codec, tamanho) antes do envio."),
    imagens: z.array(z.string().url()).min(2).max(10).optional().describe("URLs https de imagens 9:16 para UM anúncio em carrossel, no mesmo grupo."),
    musicUrl: z.string().url().optional(),
    musicId: z.string().optional(),
    ageGroups: z.array(z.enum(["AGE_18_24", "AGE_25_34", "AGE_35_44", "AGE_45_54", "AGE_55_100"])).optional(),
  };

  const prepararTikTok = async (input: any) => {
    const campaign: any = await db.getCampaignById(input.campaignId);
    if (!campaign) return { erro: `Campanha ${input.campaignId} não encontrada.` } as const;
    const project: any = await db.getProjectById(campaign.projectId);
    if (!project || project.userId !== userId) return { erro: `Campanha ${input.campaignId} não pertence a este usuário.` } as const;
    const integracao: any = await db.getApiIntegration(userId, "tiktok");
    if (!integracao?.isActive || !integracao.accessToken || !integracao.accountId) return { erro: "TikTok Ads não está conectado. Conecte em Integrações → TikTok Ads." } as const;
    const { normalizarObjetivo } = await import("./tiktokObjetivos");
    // Revisao Goldfish 25/11: objetivo sem equivalente nao vira trafego em silencio, e pedir "traffic"
    // para um rascunho de vendas/leads exige a autorizacao explicita do usuario.
    const doRascunho = normalizarObjetivo(campaign.objective);
    const objetivo = input.objetivo || doRascunho;
    if (!objetivo) return { erro: `O objetivo "${campaign.objective}" do rascunho não tem equivalente no TikTok pelo MecProAI (vendas, conversões, leads no site, tráfego, reconhecimento). Informe objetivo.` } as const;
    if (objetivo === "traffic" && doRascunho && ["sales", "conversions", "leads"].includes(doRascunho) && input.autorizarTrafego !== true) {
      return { erro: `O rascunho ${input.campaignId} é de ${doRascunho}. Publicar como tráfego troca o objetivo: só com autorizarTrafego=true, depois de o usuário autorizar explicitamente.` } as const;
    }
    const entrada = {
      advertiserId: String(integracao.accountId), campaignName: input.campaignName, dailyBudgetReais: input.dailyBudgetReais,
      landingPageUrl: input.landingPageUrl, adText: input.adText, callToAction: input.callToAction, displayName: input.displayName,
      videos: input.videos, imagens: input.imagens, musicId: input.musicId, musicUrl: input.musicUrl, ageGroups: input.ageGroups,
      ...(await (async () => {
        if (input.pixelId) return { pixelId: input.pixelId };
        const salvo = (await db.getClientProfile(campaign.projectId).catch(() => null) as any)?.tiktokPixelId;
        return salvo ? { pixelId: salvo, pixelSalvo: true } : {};
      })()),
      objetivo,
      optimizationEvent: input.optimizationEvent, enquadramento: input.enquadramento,
      autorizarTrafego: input.autorizarTrafego === true,
    };
    return { campaign, integracao, entrada } as const;
  };

  // ── TikTok: diagnostico de permissoes, Pixels e reautorizacao (25/11) ──
  const integracaoTikTok = async () => {
    const integ: any = await db.getApiIntegration(userId, "tiktok");
    if (!integ?.isActive || !integ.accessToken || !integ.accountId) return null;
    return integ;
  };
  const projetoDoUsuario = async (campaignId?: number, projectId?: number) => {
    let pid = projectId;
    if (campaignId) { const c: any = await db.getCampaignById(campaignId); if (!c) return null; pid = c.projectId; }
    if (!pid) return null;
    const p: any = await db.getProjectById(pid);
    return p && p.userId === userId ? p : null;
  };

  server.registerTool(
    "diagnose_tiktok_ads",
    {
      title: "Diagnosticar permissões do TikTok Ads",
      description:
        "Diagnóstico somente leitura da conexão TikTok Ads do usuário: token, se a conta de anúncios está autorizada para o app do MecProAI, " +
        "cada permissão usada na publicação (conta, campanhas, identidade, biblioteca de vídeos, Pixel/Measurement), os Pixels com o evento de compra (Purchase) " +
        "e a atividade dos últimos 30 dias. Separa falta de permissão do app, token inválido, conta não autorizada, Pixel inexistente, Pixel sem evento e evento sem atividade, " +
        "cada um com instruções. Nunca sugere trocar vendas por tráfego.",
      inputSchema: {
        campaignId: z.number().int().positive().optional().describe("Opcional: rascunho, para usar o Pixel salvo no projeto dele."),
        evento: z.string().default("SHOPPING").describe("Evento de otimização a conferir (SHOPPING = compra/Purchase, FORM = lead)."),
      },
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      const integ = await integracaoTikTok();
      if (!integ) return { content: [{ type: "text", text: "TikTok Ads não está conectado. Conecte em https://www.mecproai.com/settings/tiktok." }], isError: true };
      let pixelId: string | undefined;
      if (input.campaignId) {
        const proj = await projetoDoUsuario(input.campaignId);
        if (!proj) return { content: [{ type: "text", text: `Campanha ${input.campaignId} não encontrada para este usuário.` }], isError: true };
        pixelId = ((await db.getClientProfile(proj.id).catch(() => null)) as any)?.tiktokPixelId || undefined;
      }
      const { criarClienteTikTok } = await import("./tiktokPublicar");
      const { diagnosticarTikTok, resumoDoDiagnostico } = await import("./tiktokDiagnostico");
      const d = await diagnosticarTikTok(criarClienteTikTok(String(integ.accessToken)), String(integ.accountId), {
        evento: input.evento, pixelId, app: { appId: process.env.TIKTOK_MARKETING_APP_ID || "", secret: process.env.TIKTOK_MARKETING_APP_SECRET || "" },
      });
      return { content: [{ type: "text", text: resumoDoDiagnostico(d) }], structuredContent: d as any };
    }
  );

  server.registerTool(
    "list_tiktok_pixels",
    {
      title: "Listar Pixels do TikTok e eventos de conversão",
      description: "Lista os Pixels da conta TikTok Ads do usuário, se cada um tem o evento de compra (Purchase/CompletePayment) e quantos disparos teve em 30 dias, e qual está salvo para o projeto. Somente leitura.",
      inputSchema: {
        campaignId: z.number().int().positive().optional().describe("Opcional: mostra o Pixel salvo no projeto deste rascunho."),
        evento: z.string().default("SHOPPING"),
      },
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      const integ = await integracaoTikTok();
      if (!integ) return { content: [{ type: "text", text: "TikTok Ads não está conectado. Conecte em https://www.mecproai.com/settings/tiktok." }], isError: true };
      let salvo: string | undefined;
      if (input.campaignId) {
        const proj = await projetoDoUsuario(input.campaignId);
        if (!proj) return { content: [{ type: "text", text: `Campanha ${input.campaignId} não encontrada para este usuário.` }], isError: true };
        salvo = ((await db.getClientProfile(proj.id).catch(() => null)) as any)?.tiktokPixelId || undefined;
      }
      const { criarClienteTikTok } = await import("./tiktokPublicar");
      const { diagnosticarPixels } = await import("./tiktokDiagnostico");
      const r = await diagnosticarPixels(criarClienteTikTok(String(integ.accessToken)), String(integ.accountId), input.evento, salvo);
      const linhas = r.pixels.map((p) => `${p.pixelId === salvo ? "* " : "- "}${p.nome} (${p.pixelId}): ${p.temEvento ? "tem o evento de compra" : "sem o evento de compra"}${p.disparos30d !== null ? `, ${p.disparos30d} disparos em 30 dias` : ""}`);
      const texto = [linhas.length ? `Pixels da conta${salvo ? " (* = salvo no projeto)" : ""}:\n${linhas.join("\n")}` : "", r.problema ? `\n${r.problema.mensagem}\n${r.problema.instrucoes.map((i) => `- ${i}`).join("\n")}` : "", r.avisos.length ? `\nAvisos: ${r.avisos.join(" | ")}` : ""].filter(Boolean).join("\n");
      return { content: [{ type: "text", text: texto || "Nenhum Pixel encontrado." }], structuredContent: r as any, isError: r.problema?.deAutorizacao === true };
    }
  );

  server.registerTool(
    "set_tiktok_pixel",
    {
      title: "Escolher o Pixel do TikTok do projeto",
      description: "Salva o Pixel do TikTok usado nas campanhas de vendas/leads de um projeto (vale para as próximas publicações). Confere antes que o Pixel existe na conta conectada. Não publica nada.",
      inputSchema: {
        campaignId: z.number().int().positive().optional(),
        projectId: z.number().int().positive().optional(),
        pixelId: z.union([z.string().regex(/^\d+$/), z.literal("limpar")]).describe('ID do Pixel, ou "limpar" para tirar o Pixel salvo do projeto.'),
      },
    },
    async (input) => {
      if (!hasScope(scope, "write")) return scopeErrorContent("write", scope);
      const proj = await projetoDoUsuario(input.campaignId, input.projectId);
      if (!proj) return { content: [{ type: "text", text: "Projeto não encontrado para este usuário (informe campaignId ou projectId)." }], isError: true };
      if (input.pixelId === "limpar") {
        await db.setTikTokPixelDoProjeto(proj.id, null);
        return { content: [{ type: "text", text: `Pixel do TikTok removido do projeto ${proj.name}. A próxima publicação escolhe pela conta.` }], structuredContent: { ok: true, projectId: proj.id, pixelId: null } };
      }
      const integ = await integracaoTikTok();
      if (!integ) return { content: [{ type: "text", text: "TikTok Ads não está conectado." }], isError: true };
      const { criarClienteTikTok } = await import("./tiktokPublicar");
      const { diagnosticarPixels } = await import("./tiktokDiagnostico");
      const r = await diagnosticarPixels(criarClienteTikTok(String(integ.accessToken)), String(integ.accountId), "SHOPPING", input.pixelId);
      if (r.problema && r.problema.tipo !== "pixel_sem_evento" && r.problema.tipo !== "evento_sem_atividade") {
        return { content: [{ type: "text", text: `${r.problema.mensagem}\n${r.problema.instrucoes.map((i) => `- ${i}`).join("\n")}` }], isError: true };
      }
      const salvo = await db.setTikTokPixelDoProjeto(proj.id, input.pixelId);
      if (!salvo) return { content: [{ type: "text", text: "O projeto ainda não tem perfil de cliente; preencha o perfil antes de escolher o Pixel." }], isError: true };
      const aviso = r.problema ? `\nAtenção: ${r.problema.mensagem}` : "";
      return { content: [{ type: "text", text: `Pixel ${r.escolhido?.nome || input.pixelId} (${input.pixelId}) salvo para o projeto ${proj.name}.${aviso}` }], structuredContent: { ok: true, projectId: proj.id, pixelId: input.pixelId } };
    }
  );

  server.registerTool(
    "tiktok_pixel_status",
    {
      title: "Estado do TikTok Pixel e Events API do projeto",
      description:
        "Somente leitura: mostra o Pixel do projeto, se ele tem o evento de compra, os eventos que recebeu em 30 dias (navegador + Events API somados), " +
        "e o que falta com instruções (permissão, Pixel inexistente, sem evento de compra, sem atividade). Serve para qualquer cliente conectado ao TikTok Ads.",
      inputSchema: {
        campaignId: z.number().int().positive().optional(),
        projectId: z.number().int().positive().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      const proj = await projetoDoUsuario(input.campaignId, input.projectId);
      if (!proj) return { content: [{ type: "text", text: "Projeto não encontrado para este usuário (informe campaignId ou projectId)." }], isError: true };
      const integ = await integracaoTikTok();
      if (!integ) return { content: [{ type: "text", text: "TikTok Ads não está conectado. Conecte em https://www.mecproai.com/settings/tiktok." }], isError: true };
      const salvo = ((await db.getClientProfile(proj.id).catch(() => null)) as any)?.tiktokPixelId || undefined;
      const { criarClienteTikTok } = await import("./tiktokPublicar");
      const { estadoPixelTikTok, resumoDoEstadoPixel } = await import("./tiktokPixelSetup");
      const e = await estadoPixelTikTok(criarClienteTikTok(String(integ.accessToken)), String(integ.accountId), { pixelSalvo: salvo });
      return { content: [{ type: "text", text: resumoDoEstadoPixel(e) }], structuredContent: e as any, isError: e.nivel === "bloqueado" };
    }
  );

  server.registerTool(
    "tiktok_install_guide",
    {
      title: "Guia de instalação do TikTok Pixel + Events API para o site do cliente",
      description:
        "Gera o passo a passo e o código de instalação com o Pixel do cliente: PageView/ViewContent/InitiateCheckout no navegador e Purchase pelo servidor " +
        "(só após a confirmação do pagamento, event_id = id do pagamento, sem duplicar), com LGPD. Não contém nenhum segredo: o token da Events API fica no servidor do cliente. Somente leitura.",
      inputSchema: {
        campaignId: z.number().int().positive().optional(),
        projectId: z.number().int().positive().optional(),
        pixelCode: z.string().optional().describe("Código alfanumérico do Pixel (não o id numérico). Se omitido, usa o Pixel salvo no projeto."),
        siteUrl: z.string().optional().describe("Site do cliente. Padrão: o do projeto."),
        plataforma: z.enum(["custom", "wordpress", "shopify", "nuvemshop", "hotmart", "outra"]).default("custom"),
        gateway: z.enum(["asaas", "stripe", "mercadopago", "hotmart", "outro"]).default("outro").describe("Quem confirma o pagamento (define o webhook e o id do pagamento)."),
      },
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      const proj = await projetoDoUsuario(input.campaignId, input.projectId);
      if (!proj) return { content: [{ type: "text", text: "Projeto não encontrado para este usuário (informe campaignId ou projectId)." }], isError: true };
      const perfil: any = await db.getClientProfile(proj.id).catch(() => null);
      let codigo = input.pixelCode;
      if (!codigo && perfil?.tiktokPixelId) {
        const integ = await integracaoTikTok();
        if (integ) {
          const { criarClienteTikTok } = await import("./tiktokPublicar");
          const { diagnosticarPixels } = await import("./tiktokDiagnostico");
          const r = await diagnosticarPixels(criarClienteTikTok(String(integ.accessToken)), String(integ.accountId), "SHOPPING", perfil.tiktokPixelId, new Date(), { pedidoEhSalvo: true });
          codigo = r.escolhido?.codigo;
        }
      }
      if (!codigo) return { content: [{ type: "text", text: "Informe o código do Pixel (pixelCode) ou escolha o Pixel do projeto antes (set_tiktok_pixel)." }], isError: true };
      const { gerarGuiaDeInstalacao } = await import("./tiktokPixelSetup");
      const g = gerarGuiaDeInstalacao({ pixelCode: codigo, siteUrl: input.siteUrl || perfil?.websiteUrl || proj.websiteUrl || undefined, nomeCliente: proj.name, plataforma: input.plataforma, gateway: input.gateway });
      if (!g.ok) return { content: [{ type: "text", text: g.erro! }], isError: true };
      return { content: [{ type: "text", text: g.texto! }], structuredContent: { ok: true, passos: g.passos } };
    }
  );

  server.registerTool(
    "tiktok_reauthorize_link",
    {
      title: "Link para reautorizar o TikTok Ads",
      description: "Gera o link oficial do TikTok para o usuário reautorizar o MecProAI (nova permissão do app só vale depois de reautorizar). O link expira em 30 minutos e só funciona para este usuário. Não altera nada sozinho.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      const appId = process.env.TIKTOK_MARKETING_APP_ID || "";
      if (!appId) return { content: [{ type: "text", text: "TikTok Ads não está configurado no servidor do MecProAI." }], isError: true };
      const { montarUrlAutorizacaoAds, criarStateAds } = await import("./tiktokMarketingAuth");
      const origem = (process.env.PUBLIC_APP_URL || "https://www.mecproai.com").replace(/\/+$/, "");
      const url = montarUrlAutorizacaoAds(appId, `${origem}/auth/tiktok/callback`, criarStateAds(userId));
      return { content: [{ type: "text", text: `Para reautorizar: abra https://www.mecproai.com/settings/tiktok e clique em "Reconectar TikTok Ads" (recomendado, o MecProAI salva o novo token sozinho).\nLink direto do TikTok (vale 30 min, precisa estar logado no MecProAI no mesmo navegador): ${url}\nNa tela do TikTok, aprove todas as permissões e marque a conta de anúncios.` }], structuredContent: { url, pagina: "https://www.mecproai.com/settings/tiktok" } };
    }
  );

  // ── validate_tiktok_campaign (somente leitura: nada é criado) ──────────
  server.registerTool(
    "validate_tiktok_campaign",
    {
      title: "Validar campanha para o TikTok Ads (sem publicar)",
      description:
        "Validação técnica ANTES de publicar no TikTok, sem criar nada: confere o objetivo (vendas exigem Pixel com o evento de compra), " +
        "o orçamento mínimo na moeda da conta, a identidade autorizada, a página de destino (https, UTMs, se responde), o texto " +
        "(sem link, # e @, até 100 caracteres) e cada vídeo (proporção 9:16/1:1/16:9, resolução mínima, duração até 10 min, codec, até 500 MB). " +
        "Devolve bloqueios, ajustes automáticos e avisos. Use antes de pedir a confirmação do usuário para publish_tiktok_campaign.",
      inputSchema: entradaTikTokSchema,
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      const prep = await prepararTikTok(input);
      if ("erro" in prep) return { content: [{ type: "text", text: prep.erro! }], isError: true };
      const { criarClienteTikTok } = await import("./tiktokPublicar");
      const { validarPublicacaoTikTok, resumoDaValidacao } = await import("./tiktokValidacao");
      try {
        const v = await validarPublicacaoTikTok(criarClienteTikTok(String(prep.integracao.accessToken)), prep.entrada as any);
        const texto = `${v.ok ? "Validação técnica OK: pode pedir a confirmação do usuário." : "A validação encontrou o que impede publicar."}\n${resumoDaValidacao(v)}`;
        return { content: [{ type: "text", text: texto }], structuredContent: { ok: v.ok, bloqueios: v.bloqueios, correcoes: v.correcoes, avisos: v.avisos, objetivo: v.objetivo, pixel: v.pixel, minimo: v.minimo, videos: v.videos, landingPageUrl: v.entrada.landingPageUrl, adText: v.entrada.adText } };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao validar no TikTok: ${e.message}` }], isError: true };
      }
    }
  );

  // ── get_tiktok_campaign (somente leitura) ──────────────────────────────
  server.registerTool(
    "get_tiktok_campaign",
    {
      title: "Consultar campanha no TikTok Ads",
      description: "Mostra a situação de uma campanha no TikTok Ads (campanha, grupos e anúncios): status, revisão/recusa, orçamento, otimização e Pixel. Não altera nada.",
      inputSchema: {
        campaignId: z.number().int().positive().describe("ID do rascunho no MecProAI (valida que é do usuário)."),
        tiktokCampaignId: z.string().regex(/^\d+$/).optional().describe("ID da campanha no TikTok. Padrão: o salvo no rascunho."),
      },
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (!hasScope(scope, "read")) return scopeErrorContent("read", scope);
      const campaign: any = await db.getCampaignById(input.campaignId);
      const project: any = campaign ? await db.getProjectById(campaign.projectId) : null;
      if (!campaign || !project || project.userId !== userId) return { content: [{ type: "text", text: `Campanha ${input.campaignId} não encontrada para este usuário.` }], isError: true };
      const alvo = input.tiktokCampaignId || (campaign.tiktokCampaignId ? String(campaign.tiktokCampaignId) : "");
      if (!alvo) return { content: [{ type: "text", text: `A campanha ${input.campaignId} ainda não foi publicada no TikTok.` }], isError: true };
      const integracao: any = await db.getApiIntegration(userId, "tiktok");
      if (!integracao?.isActive || !integracao.accessToken || !integracao.accountId) return { content: [{ type: "text", text: "TikTok Ads não está conectado." }], isError: true };
      const { criarClienteTikTok } = await import("./tiktokPublicar");
      const { consultarCampanhaTikTok, resumoDaSituacao } = await import("./tiktokConsulta");
      try {
        const sit = await consultarCampanhaTikTok(criarClienteTikTok(String(integracao.accessToken)), String(integracao.accountId), alvo);
        return { content: [{ type: "text", text: resumoDaSituacao(sit) }], structuredContent: sit as any };
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao consultar o TikTok: ${e.message}` }], isError: true };
      }
    }
  );

  // ── publish_tiktok_campaign (objetivo do rascunho, sempre PAUSADA) ─────
  server.registerTool(
    "publish_tiktok_campaign",
    {
      title: "Publicar campanha no TikTok Ads",
      description:
        "CRIA no TikTok Ads a campanha com o MESMO objetivo do rascunho (vendas/conversões/leads com Pixel, tráfego ou reconhecimento), " +
        "um grupo de anúncios e um anúncio de vídeo por vídeo informado. Roda a validação técnica antes (a mesma de validate_tiktok_campaign) " +
        "e não cria nada se houver bloqueio. Vendas sem Pixel NUNCA viram tráfego sem autorizarTrafego=true dado pelo usuário. " +
        "Campanha, grupo e anúncios nascem PAUSADOS (DISABLE): nada é gasto até o usuário ativar no TikTok Ads Manager. " +
        "Cada vídeo pode vir como videoId (já na biblioteca), nomeNaBiblioteca (nome do arquivo já enviado ao Ads Manager) " +
        "ou videoUrl (https; é adaptado para 9:16, 1:1 ou 16:9 e H.264 se precisar). NUNCA chame sem confirmação explícita do usuário sobre orçamento, " +
        "texto, vídeos e página de destino: passe confirmadoPeloUsuario=true somente depois dela. " +
        "Os erros do TikTok voltam sem mascarar, na etapa em que ocorreram.\n\n" +
        "IDEMPOTÊNCIA: gere um idempotencyKey único (UUID v4) por intenção e reenvie o MESMO valor em retry.",
      inputSchema: {
        ...entradaTikTokSchema,
        confirmadoPeloUsuario: z.literal(true).describe("Só true depois de o usuário confirmar orçamento, texto, vídeos, destino e objetivo."),
        idempotencyKey: z.string().min(8).max(200),
      },
    },
    async (input) => {
      if (!hasScope(scope, "publish")) return scopeErrorContent("publish", scope);
      const prep = await prepararTikTok(input);
      if ("erro" in prep) return { content: [{ type: "text", text: prep.erro! }], isError: true };
      const { conferirEntradaTikTok, criarClienteTikTok, publicarCampanhaTikTok } = await import("./tiktokPublicar");
      const { validarPublicacaoTikTok, resumoDaValidacao } = await import("./tiktokValidacao");
      const cliente = criarClienteTikTok(String(prep.integracao.accessToken));
      // Validação técnica primeiro: com bloqueio, nada é criado nem reservado.
      const validacao = await validarPublicacaoTikTok(cliente, prep.entrada as any);
      const entrada = validacao.entrada;
      const problemas = [...validacao.bloqueios, ...conferirEntradaTikTok(entrada)];
      if (problemas.length) {
        return { content: [{ type: "text", text: "Nada foi criado no TikTok. Corrija antes de publicar:\n" + problemas.map((x) => `- ${x}`).join("\n") + `\n\n${resumoDaValidacao(validacao)}` }], structuredContent: { problemas, correcoes: validacao.correcoes, avisos: validacao.avisos }, isError: true };
      }

      let idempotency: Awaited<ReturnType<typeof db.reserveMcpIdempotencyKey>>;
      try {
        idempotency = await db.reserveMcpIdempotencyKey(userId, "publish_tiktok_campaign", input.idempotencyKey);
      } catch (e: any) {
        return { content: [{ type: "text", text: `Falha ao verificar idempotência: ${e.message}` }], isError: true };
      }
      if (idempotency.kind === "cached_result") {
        const cached = idempotency.result || {};
        return {
          content: [{ type: "text", text: `[Resultado já processado para esta idempotencyKey: nada novo foi criado]\n\n${cached.summaryText || JSON.stringify(cached, null, 2)}` }],
          structuredContent: { ...cached, fromCache: true }, isError: cached.isError === true,
        };
      }
      if (idempotency.kind === "duplicate_in_progress") {
        return { content: [{ type: "text", text: "Já existe uma publicação em andamento com essa idempotencyKey. Aguarde em vez de repetir." }], isError: true };
      }
      const recordId = idempotency.recordId;

      let etapa = "início";
      try {
        const r = await publicarCampanhaTikTok(cliente, entrada, (m) => { etapa = m; });
        try {
          await db.updateCampaign(input.campaignId, { tiktokCampaignId: r.campaignId, tiktokAdGroupId: r.adGroupId } as any);
        } catch (e: any) { log.warn("tiktok", "campanha criada, mas falhou ao registrar ids", { error: e?.message }); }
        const summaryText =
          `Campanha criada no TikTok Ads, PAUSADA (nada será gasto até você ativar).\n` +
          `Campanha: ${r.campaignId} | Grupo: ${r.adGroupId} | Anúncios: ${r.ads.map((a) => a.adId).join(", ") || "(nenhum vídeo)"}` +
          (r.carrossel ? ` | Carrossel: ${r.carrossel.adId} (${r.carrossel.imageIds.length} imagens)` : "") + `\n` +
          `Objetivo: ${validacao.objetivo.rotulo}${validacao.pixel ? ` (Pixel ${validacao.pixel.id}, ${validacao.pixel.evento})` : ""}. ` +
          `Orçamento: R$ ${entrada.dailyBudgetReais}/dia. Revise no TikTok Ads Manager antes de ativar.` +
          ([...validacao.correcoes, ...validacao.avisos, ...r.avisos].length ? `\nAjustes e avisos: ${[...validacao.correcoes, ...validacao.avisos, ...r.avisos].join(" | ")}` : "");
        const payload = { summaryText, isError: false, ...r };
        await db.completeMcpIdempotencyKey(recordId, payload);
        return { content: [{ type: "text", text: summaryText }], structuredContent: payload };
      } catch (e: any) {
        // Erro ORIGINAL da API, inteiro (code, message, request_id), no registro e no log.
        const original = typeof e?.paraRegistro === "function" ? e.paraRegistro() : { message: String(e?.message || e) };
        log.error("tiktok", "publish_tiktok_campaign: erro original da API", { campaignId: input.campaignId, etapa, ...original });
        await db.failMcpIdempotencyKey(recordId, JSON.stringify({ etapa, ...original }).slice(0, 8000));
        return { content: [{ type: "text", text: `Falha no TikTok na etapa "${etapa}": ${e.message}. Se a campanha já tinha sido criada, ela está pausada; repetir reaproveita o que já existe.` }], structuredContent: { etapa, erroOriginal: original }, isError: true };
      }
    }
  );

  return server;
}

import { z } from "zod";

const nonEmptyString = z.string().trim().min(1);
const optionalString = z.string().trim().min(1).optional().nullable();

function normalizeHttpsCandidate(raw: unknown): unknown {
  if (raw === null || raw === undefined) return raw;
  if (typeof raw !== "string") return raw;
  const value = raw.trim();
  if (!value) return undefined;
  if (/^https:\/\//i.test(value)) return value;
  if (/^http:\/\//i.test(value)) return value.replace(/^http:\/\//i, "https://");
  if (/^wa\.me\//i.test(value)) return `https://${value}`;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(value)) return `https://${value}`;
  return value;
}

const httpsUrlBase = z.string().url().refine((v) => v.startsWith("https://"), {
  message: "URL deve ser https",
});
const httpsUrl = z.preprocess(normalizeHttpsCandidate, httpsUrlBase);
const optionalHttpsUrl = z.preprocess((raw) => normalizeHttpsCandidate(raw), httpsUrlBase.optional().nullable());
const dateLike = z.union([z.string(), z.date()]).optional().nullable();

export const creativeFormatSchema = z.enum(["feed", "stories", "square", "horizontal", "reels", "carousel"]);
export type CreativeFormat = z.infer<typeof creativeFormatSchema>;

export const creativeImageEditFormatSchema = z.enum(["feed", "stories", "square"]);
export type CreativeImageEditFormat = z.infer<typeof creativeImageEditFormatSchema>;

export const mediaModeSchema = z.enum(["none", "url", "upload"]);
export const placementModeSchema = z.enum(["auto", "manual"]);
export const channelSchema = z.enum(["meta", "tiktok", "google"]);
export const mediaTypeSchema = z.enum(["image", "video", "carousel", "hybrid"]);
export const aspectRatioSchema = z.enum(["1:1", "4:5", "9:16", "16:9", "1.91:1", "3:4", "2:3", "auto"]);
export const assetKindSchema = z.enum(["image", "video", "logo", "audio", "template"]);
export const variantTypeSchema = z.enum([
  "feed_full_copy",
  "stories_3_screen",
  "reels_fast_cut",
  "vertical_short_video",
  "vertical_story_sequence",
  "square_static",
  "portrait_static",
  "landscape_static",
  "carousel_sequence",
]);

export const legacyPublishMediaSchema = z.object({
  imageUrl: optionalHttpsUrl,
  imageHash: optionalString,
  imageUrls: z.array(httpsUrl).min(2).max(10).optional().nullable(),
  imageHashes: z.array(nonEmptyString).min(2).max(10).optional().nullable(),
  videoId: optionalString,
  videoThumbnailUrl: optionalHttpsUrl,
  videoThumbnailHash: optionalString,
}).superRefine((value, ctx) => {
  const hasVideo = !!value.videoId;
  const hasSingleImage = !!value.imageHash || !!value.imageUrl;
  const hasCarousel = (value.imageHashes?.length ?? 0) >= 2 || (value.imageUrls?.length ?? 0) >= 2;
  const hasVideoThumb = !!value.videoThumbnailHash || !!value.videoThumbnailUrl || hasSingleImage;

  if (!hasVideo && !hasSingleImage && !hasCarousel) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Informe imageHash/imageUrl, imageHashes/imageUrls ou videoId" });
  }
  if (hasVideo && hasCarousel) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Não misture vídeo com carrossel" });
  }
  if (hasVideo && !hasVideoThumb) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Vídeo exige thumbnail (videoThumbnailHash/videoThumbnailUrl)" });
  }
});
export type LegacyPublishMedia = z.infer<typeof legacyPublishMediaSchema>;

export const creativeAssetSchema = z.object({
  id: nonEmptyString,
  kind: assetKindSchema,
  label: optionalString,
  url: optionalHttpsUrl,
  previewUrl: optionalHttpsUrl,
  imageHash: optionalString,
  videoId: optionalString,
  mimeType: optionalString,
  fileName: optionalString,
  width: z.number().int().positive().optional().nullable(),
  height: z.number().int().positive().optional().nullable(),
  aspectRatio: aspectRatioSchema.optional().nullable(),
  durationSec: z.number().positive().optional().nullable(),
  source: z.enum(["upload", "generated", "manual_url", "legacy_migrated"]).default("generated"),
  tags: z.array(nonEmptyString).optional().nullable(),
  metadata: z.record(z.string(), z.unknown()).optional().nullable(),
}).passthrough();

export const canvasDefinitionSchema = z.object({
  id: nonEmptyString,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  aspectRatio: aspectRatioSchema,
  channel: channelSchema.optional().nullable(),
  placement: optionalString,
  safeZoneProfile: optionalString,
}).passthrough();

export const copyItemSchema = z.object({
  id: nonEmptyString,
  text: nonEmptyString,
  intent: z.enum(["hook", "body", "headline", "cta", "description"]).optional().nullable(),
  channel: channelSchema.optional().nullable(),
  placement: optionalString,
  language: z.string().default("pt-BR"),
}).passthrough();

export const copyBankSchema = z.object({
  hooks: z.array(copyItemSchema).default([]),
  bodies: z.array(copyItemSchema).default([]),
  headlines: z.array(copyItemSchema).default([]),
  ctas: z.array(copyItemSchema).default([]),
  descriptions: z.array(copyItemSchema).default([]),
}).passthrough();

export const placementCopyRefsSchema = z.object({
  hookIds: z.array(nonEmptyString).default([]),
  bodyIds: z.array(nonEmptyString).default([]),
  headlineIds: z.array(nonEmptyString).default([]),
  ctaIds: z.array(nonEmptyString).default([]),
  descriptionIds: z.array(nonEmptyString).default([]),
}).passthrough();

export const storyScreenSchema = z.object({
  screen: z.number().int().positive(),
  text: optionalString,
  assetId: optionalString,
  maxWords: z.number().int().positive().optional().nullable(),
  objective: optionalString,
}).passthrough();

export const legacyCreativeProjectionSchema = z.object({
  format: creativeFormatSchema.optional().nullable(),
  imageUrl: optionalHttpsUrl,
  imageHash: optionalString,
  feedImageUrl: optionalHttpsUrl,
  storyImageUrl: optionalHttpsUrl,
  squareImageUrl: optionalHttpsUrl,
  feedImageHash: optionalString,
  storyImageHash: optionalString,
  squareImageHash: optionalString,
  publishMedia: legacyPublishMediaSchema.optional().nullable(),
  featuredIndex: z.number().int().min(0).optional().nullable(),
  mediaMode: mediaModeSchema.optional().nullable(),
}).passthrough();
export type LegacyCreativeProjection = z.infer<typeof legacyCreativeProjectionSchema>;

export const basePlacementCreativeSchema = z.object({
  id: nonEmptyString,
  variantType: variantTypeSchema,
  mediaType: mediaTypeSchema,
  aspectRatio: aspectRatioSchema.optional().nullable(),
  primaryAssetId: optionalString,
  assetIds: z.array(nonEmptyString).default([]),
  storyScreens: z.array(storyScreenSchema).optional().nullable(),
  copyRefs: placementCopyRefsSchema.default({ hookIds: [], bodyIds: [], headlineIds: [], ctaIds: [], descriptionIds: [] }),
  durationSec: z.number().positive().optional().nullable(),
  estimatedCtrScore: z.number().min(0).max(100).optional().nullable(),
  estimatedConversionScore: z.number().min(0).max(100).optional().nullable(),
  notes: optionalString,
  legacyProjection: legacyCreativeProjectionSchema.optional().nullable(),
}).passthrough();

export const carouselPlacementCreativeSchema = basePlacementCreativeSchema.extend({
  mediaType: z.literal("carousel"),
  cardAssetIds: z.array(nonEmptyString).min(2).max(35),
  featuredIndex: z.number().int().min(0).optional().nullable(),
});

export const creativeStrategySchema = z.object({
  objective: optionalString,
  primaryGoal: optionalString,
  selectedStrategy: optionalString,
  recommendedMix: z.object({
    video: z.number().min(0).max(1).default(0.6),
    image: z.number().min(0).max(1).default(0.3),
    carousel: z.number().min(0).max(1).default(0.1),
  }).optional().nullable(),
  placementPriority: z.array(nonEmptyString).optional().nullable(),
  rationale: z.array(nonEmptyString).optional().nullable(),
  decisionRules: z.record(z.string(), z.string()).optional().nullable(),
}).passthrough();

export const metaChannelSchema = z.object({
  enabled: z.boolean().default(true),
  placements: z.object({
    feed: basePlacementCreativeSchema.optional().nullable(),
    stories: basePlacementCreativeSchema.optional().nullable(),
    reels: basePlacementCreativeSchema.optional().nullable(),
    carousel: carouselPlacementCreativeSchema.optional().nullable(),
  }).default({}),
  publishDefaults: z.object({
    pageId: optionalString,
    destination: optionalString,
    linkUrl: optionalHttpsUrl,
    placementMode: placementModeSchema.optional().nullable(),
  }).optional().nullable(),
}).passthrough();

export const tiktokChannelSchema = z.object({
  enabled: z.boolean().default(false),
  placements: z.object({
    inFeed: basePlacementCreativeSchema.optional().nullable(),
    story: basePlacementCreativeSchema.optional().nullable(),
    carousel: carouselPlacementCreativeSchema.optional().nullable(),
  }).default({}),
  publishDefaults: z.object({ landingPageUrl: optionalHttpsUrl, identityMode: optionalString }).optional().nullable(),
}).passthrough();

export const googleChannelSchema = z.object({
  enabled: z.boolean().default(false),
  placements: z.object({
    demandGen: basePlacementCreativeSchema.optional().nullable(),
    responsiveDisplay: basePlacementCreativeSchema.optional().nullable(),
    youtube: basePlacementCreativeSchema.optional().nullable(),
    shortsLike: basePlacementCreativeSchema.optional().nullable(),
  }).default({}),
  publishDefaults: z.object({ finalUrl: optionalHttpsUrl, businessName: optionalString }).optional().nullable(),
}).passthrough();

export const creativeSystemV2Schema = z.object({
  version: z.literal("2.0"),
  createdAt: dateLike,
  updatedAt: dateLike,
  strategy: creativeStrategySchema.optional().nullable(),
  assetLibrary: z.object({
    assets: z.array(creativeAssetSchema).default([]),
    canvases: z.array(canvasDefinitionSchema).default([]),
    logos: z.array(nonEmptyString).default([]),
  }).passthrough().default({ assets: [], canvases: [], logos: [] }),
  copyBank: copyBankSchema.default({ hooks: [], bodies: [], headlines: [], ctas: [], descriptions: [] }),
  creativeVariants: z.array(basePlacementCreativeSchema).default([]),
  channels: z.object({
    meta: metaChannelSchema.optional().nullable(),
    tiktok: tiktokChannelSchema.optional().nullable(),
    google: googleChannelSchema.optional().nullable(),
  }).default({}),
  legacyProjection: legacyCreativeProjectionSchema.optional().nullable(),
  compliance: z.object({
    status: optionalString,
    riskLevel: z.enum(["low", "medium", "high"]).optional().nullable(),
    issuesDetected: z.array(nonEmptyString).default([]),
    autoAdjustments: z.array(nonEmptyString).default([]),
    finalLanguageProfile: optionalString,
  }).passthrough().optional().nullable(),
  recommendedActions: z.array(z.object({
    priority: z.number().int().positive(),
    action: nonEmptyString,
    reason: optionalString,
    channel: channelSchema.optional().nullable(),
  }).passthrough()).default([]),
}).passthrough();
export type CreativeSystemV2 = z.infer<typeof creativeSystemV2Schema>;

export const campaignCreativeSchema = z.object({
  headline: optionalString,
  copy: optionalString,
  cta: optionalString,
  hook: optionalString,
  format: creativeFormatSchema.optional().nullable(),
  type: optionalString,
  orientation: optionalString,
  imageUrl: optionalHttpsUrl,
  imageHash: optionalString,
  feedImageUrl: optionalHttpsUrl,
  storyImageUrl: optionalHttpsUrl,
  squareImageUrl: optionalHttpsUrl,
  feedImageHash: optionalString,
  storyImageHash: optionalString,
  squareImageHash: optionalString,
  feedVideoId: optionalString,
  storyVideoId: optionalString,
  squareVideoId: optionalString,
  feedVideoThumbnailUrl: optionalHttpsUrl,
  storyVideoThumbnailUrl: optionalHttpsUrl,
  squareVideoThumbnailUrl: optionalHttpsUrl,
  feedVideoThumbnailHash: optionalString,
  storyVideoThumbnailHash: optionalString,
  squareVideoThumbnailHash: optionalString,
  imageUpdatedAt: dateLike,
  imageProviderUsed: optionalString,
  imageGenerationReason: optionalString,
  imageGenerationWarnings: z.array(nonEmptyString).optional().nullable(),
  imageGenerationMode: optionalString,
  manualImageOverride: z.boolean().optional().nullable(),
  edited: z.boolean().optional().nullable(),
  _edited: z.boolean().optional().nullable(),
  creativeScore: z.number().optional().nullable(),
  finalScore: z.number().optional().nullable(),
  complianceRisk: optionalString,
  publishMedia: legacyPublishMediaSchema.optional().nullable(),
  creativeSystemV2: creativeSystemV2Schema.optional().nullable(),
}).passthrough();
export type CampaignCreative = z.infer<typeof campaignCreativeSchema>;

export const updateCreativeInputSchema = z.object({
  campaignId: z.number().int().positive(),
  index: z.number().int().min(0),
  headline: z.string().optional(),
  copy: z.string().optional(),
  cta: z.string().optional(),
  hook: z.string().optional(),
  format: z.string().optional(),
}).passthrough();

export const updateCreativeImageInputSchema = z.object({
  campaignId:    z.number().int().positive(),
  creativeIndex: z.number().int().min(0),
  format:        creativeImageEditFormatSchema,
  imageUrl:      optionalHttpsUrl,
  imageHash:     optionalString,
  videoId:       z.string().optional(),   // Meta video_id após upload
  videoThumbnailUrl: optionalHttpsUrl,
  videoThumbnailHash: optionalString,
  audioId:       z.string().optional(),   // Meta audio_id após upload
}).superRefine((value, ctx) => {
  if (!value.imageUrl && !value.imageHash && !value.videoId && !value.audioId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Informe imageUrl, imageHash ou videoId" });
  }
});

/**
 * Aprovar criativo que ficou em revisao so por score baixo, pela TELA.
 *
 * Achado real (22/10, campanha 799): tres tentativas de publicar recusadas com
 * "criativos ainda precisam de revisao", e a tela nao tinha como limpar a
 * flag — so o chat e o MCP tinham. `confirm` existe pelo mesmo motivo do
 * token no chat: aprovar texto que a IA achou fraco e decisao do usuario, nao
 * efeito de um clique acidental. `indexes` vazio ou ausente = todos os que
 * estao em revisao.
 */
export const approveCreativeReviewInputSchema = z.object({
  campaignId: z.number().int().positive(),
  indexes: z.array(z.number().int().min(0)).optional(),
  confirm: z.boolean().optional(),
});

export const regenerateCreativeImageInputSchema = z.object({
  onlyIfMissing: z.boolean().optional(),
  campaignId: z.number().int().positive(),
  creativeIndex: z.number().int().min(0),
  format: creativeImageEditFormatSchema,
});

// (sessão 34, 13/08) — marcar qual criativo/foto é a "capa"/destaque da
// campanha. Mutuamente exclusivo: marcar um desmarca os outros da mesma
// campanha. Usado no publish pra colocar essa foto primeiro no carrossel
// (ou como imagem principal, se não for carrossel).
export const setFeaturedPhotoInputSchema = z.object({
  campaignId: z.number().int().positive(),
  creativeIndex: z.number().int().min(0),
});

// campaignId/projectId opcionais: a mídia sobe na conta de anúncios da conexão do PROJETO da campanha
// (conexão por autorização). Sem eles, vai para a conexão do usuário, como antes.
const contextoDoUpload = {
  campaignId: z.number().int().positive().optional(),
  projectId: z.number().int().positive().optional(),
};

export const uploadImageToMetaInputSchema = z.object({
  imageBase64: nonEmptyString,
  fileName: z.string().trim().min(1).default("ad_image.jpg"),
  ...contextoDoUpload,
});

export const uploadVideoToMetaInputSchema = z.object({
  videoBase64: nonEmptyString,
  fileName: z.string().trim().min(1).default("ad_video.mp4"),
  mimeType: z.string().trim().min(1).default("video/mp4"),
  ...contextoDoUpload,
});

export const publishToMetaInputSchema = z.object({
  campaignId: z.number().int().positive(),
  projectId: z.number().int().positive(),
  pageId: nonEmptyString,
  destination: z.enum(["website", "lead_form"]).default("website"),
  leadGenFormId: z.string().optional(),
  linkUrl: optionalHttpsUrl,
  imageUrl: optionalHttpsUrl,
  imageHash: optionalString,
  imageHashes: z.array(nonEmptyString).min(2).max(10).optional().nullable(),
  imageUrls: z.array(httpsUrl).min(2).max(10).optional().nullable(),
  videoId: optionalString,
  videoThumbnailUrl: optionalHttpsUrl,
  videoThumbnailHash: optionalString,
  pixelId: optionalString,
  adSetIndex: z.number().int().min(0).default(0),
  existingMetaCampaignId: z.string().optional(), // reutiliza campanha existente
  objective: z.enum(["leads","sales","traffic","engagement","branding"]).optional(),
  segment: z.string().optional(),
  creativeIndex: z.number().int().min(0).optional().nullable(),
  placementMode: placementModeSchema.optional().nullable(),
  placements: z.array(z.string()).optional().nullable(),
  ageMin: z.number().min(13).max(65).optional(),
  ageMax: z.number().min(18).max(65).optional(),
  /**
   * Objetivo trafego: por que otimizar. Padrao `link_clicks`, que e o
   * comportamento de sempre. `landing_page_views` faz a Meta procurar quem
   * realmente ABRE a pagina, nao quem clica, e exige pixel recebendo evento
   * — sem ele a entrega trava. Por isso e escolha explicita, nunca padrao.
   */
  trafficOptimization: z.enum(["link_clicks", "landing_page_views"]).optional(),
  regions: z.array(z.string()).optional(),
  countries: z.array(z.string()).optional(),
  cities: z.array(z.string()).optional(),
  customAudienceIds: z.array(z.string()).optional(), // públicos personalizados/semelhantes selecionados
  locationMode: z.enum(["brasil", "paises", "raio", "cidade"]).optional(),
  geoCity: z.string().optional(),
  geoRadius: z.number().optional(),
  // (sessão 30, 12/08) — opt-in pra publicar como Creative Dinâmico da Meta
  // (asset_feed_spec: múltiplas variações de texto/título testadas automaticamente
  // pela Meta). Dado real: campanhas do cliente Eduardo (userId 3) usando esse
  // formato tiveram os 2 melhores resultados do portfólio dele (40 e 15 leads).
  // Default false — não muda o comportamento de publicações existentes até
  // ser testado e habilitado explicitamente no frontend.
  useDynamicCreative: z.boolean().optional().default(false),
}).passthrough().superRefine((value, ctx) => {
  const hasVideo = !!value.videoId;
  const hasCarousel = (value.imageHashes?.length ?? 0) >= 2 || (value.imageUrls?.length ?? 0) >= 2;
  const hasVideoThumb = !!value.videoThumbnailHash || !!value.videoThumbnailUrl || !!value.imageHash || !!value.imageUrl;
  if (hasVideo && hasCarousel) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Não misture vídeo com carrossel no publish" });
  }
  if (hasVideo && !hasVideoThumb) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Vídeo exige thumbnail antes do publish" });
  }
});
export type PublishToMetaInput = z.infer<typeof publishToMetaInputSchema>;

export function resolveLegacyImageUrlByFormat(
  creative: Pick<CampaignCreative, "feedImageUrl" | "storyImageUrl" | "squareImageUrl" | "imageUrl">,
  format?: CreativeFormat | null,
): string | null {
  if (format === "stories" || format === "reels") {
    return creative.storyImageUrl || creative.feedImageUrl || creative.squareImageUrl || creative.imageUrl || null;
  }
  if (format === "square") {
    return creative.squareImageUrl || creative.feedImageUrl || creative.storyImageUrl || creative.imageUrl || null;
  }
  return creative.feedImageUrl || creative.squareImageUrl || creative.storyImageUrl || creative.imageUrl || null;
}

export function resolveLegacyImageHashByFormat(
  creative: Pick<CampaignCreative, "feedImageHash" | "storyImageHash" | "squareImageHash" | "imageHash">,
  format?: CreativeFormat | null,
): string | null {
  if (format === "stories" || format === "reels") {
    return creative.storyImageHash || creative.feedImageHash || creative.squareImageHash || creative.imageHash || null;
  }
  if (format === "square") {
    return creative.squareImageHash || creative.feedImageHash || creative.storyImageHash || creative.imageHash || null;
  }
  return creative.feedImageHash || creative.squareImageHash || creative.storyImageHash || creative.imageHash || null;
}

export function projectCreativeSystemV2ToLegacyFields(
  creativeSystemV2?: CreativeSystemV2 | null,
): Partial<CampaignCreative> {
  const legacy = creativeSystemV2?.legacyProjection;
  if (!legacy) return {};
  return {
    format: legacy.format ?? undefined,
    imageUrl: legacy.imageUrl ?? undefined,
    imageHash: legacy.imageHash ?? undefined,
    feedImageUrl: legacy.feedImageUrl ?? undefined,
    storyImageUrl: legacy.storyImageUrl ?? undefined,
    squareImageUrl: legacy.squareImageUrl ?? undefined,
    feedImageHash: legacy.feedImageHash ?? undefined,
    storyImageHash: legacy.storyImageHash ?? undefined,
    squareImageHash: legacy.squareImageHash ?? undefined,
    publishMedia: legacy.publishMedia ?? undefined,
  };
}

export function buildPublishMediaFromCreative(
  creative: CampaignCreative,
  format?: CreativeFormat | null,
): LegacyPublishMedia | null {
  const legacyProjectionMedia = creative.creativeSystemV2?.legacyProjection?.publishMedia ?? null;
  const directPublishMedia = creative.publishMedia ?? null;
  const hasComplexMedia = (media?: LegacyPublishMedia | null) => {
    if (!media) return false;
    return !!media.videoId || (media.imageHashes?.length ?? 0) >= 2 || (media.imageUrls?.length ?? 0) >= 2;
  };

  if (hasComplexMedia(legacyProjectionMedia)) return legacyProjectionMedia;
  if (hasComplexMedia(directPublishMedia)) return directPublishMedia;

  const resolvedFormat = format ?? creative.format;
  const typedCreative = creative as CampaignCreative & {
    feedVideoId?: string | null;
    storyVideoId?: string | null;
    squareVideoId?: string | null;
    feedVideoThumbnailHash?: string | null;
    storyVideoThumbnailHash?: string | null;
    squareVideoThumbnailHash?: string | null;
    feedVideoThumbnailUrl?: string | null;
    storyVideoThumbnailUrl?: string | null;
    squareVideoThumbnailUrl?: string | null;
  };

  const resolvedVideoId = resolvedFormat === "stories" || resolvedFormat === "reels"
    ? (typedCreative.storyVideoId ?? typedCreative.feedVideoId ?? typedCreative.squareVideoId ?? null)
    : resolvedFormat === "square"
      ? (typedCreative.squareVideoId ?? typedCreative.feedVideoId ?? typedCreative.storyVideoId ?? null)
      : (typedCreative.feedVideoId ?? typedCreative.squareVideoId ?? typedCreative.storyVideoId ?? null);

  const resolvedVideoThumbnailHash = resolvedFormat === "stories" || resolvedFormat === "reels"
    ? (typedCreative.storyVideoThumbnailHash ?? typedCreative.feedVideoThumbnailHash ?? typedCreative.squareVideoThumbnailHash ?? null)
    : resolvedFormat === "square"
      ? (typedCreative.squareVideoThumbnailHash ?? typedCreative.feedVideoThumbnailHash ?? typedCreative.storyVideoThumbnailHash ?? null)
      : (typedCreative.feedVideoThumbnailHash ?? typedCreative.squareVideoThumbnailHash ?? typedCreative.storyVideoThumbnailHash ?? null);

  const resolvedVideoThumbnailUrl = resolvedFormat === "stories" || resolvedFormat === "reels"
    ? (typedCreative.storyVideoThumbnailUrl ?? typedCreative.feedVideoThumbnailUrl ?? typedCreative.squareVideoThumbnailUrl ?? null)
    : resolvedFormat === "square"
      ? (typedCreative.squareVideoThumbnailUrl ?? typedCreative.feedVideoThumbnailUrl ?? typedCreative.storyVideoThumbnailUrl ?? null)
      : (typedCreative.feedVideoThumbnailUrl ?? typedCreative.squareVideoThumbnailUrl ?? typedCreative.storyVideoThumbnailUrl ?? null);

  if (resolvedVideoId) {
    return {
      videoId: resolvedVideoId,
      videoThumbnailHash: resolvedVideoThumbnailHash ?? null,
      videoThumbnailUrl: resolvedVideoThumbnailUrl ?? null,
    };
  }

  const imageHash = resolveLegacyImageHashByFormat(creative, resolvedFormat);
  const imageUrl = resolveLegacyImageUrlByFormat(creative, resolvedFormat);

  if (imageHash) return { imageHash };
  if (imageUrl) return { imageUrl };
  if (legacyProjectionMedia) return legacyProjectionMedia;
  if (directPublishMedia) return directPublishMedia;
  return null;
}

export function mergeCreativeWithProjectedLegacy(creative: CampaignCreative): CampaignCreative {
  const projected = projectCreativeSystemV2ToLegacyFields(creative.creativeSystemV2);
  return {
    ...creative,
    ...projected,
    publishMedia: creative.publishMedia ?? projected.publishMedia ?? creative.publishMedia,
  };
}

import { resolverIntegracaoMeta } from "./connections/resolver";
import { resolverPaginaMetaComLista, destinoDaPagina, type ResolucaoPaginaMeta } from "./metaPageResolution";
import { appRouter } from "./_core/router";
import * as db from "./db";
import { orderedCreativesForCarousel, getCreativeMedia, campanhaTemMidiaPublicavel } from "./carouselAudit";
import { pendenciasLocaisParaPublicar } from "./publishPreflight";

/**
 * campaignPublish.ts — orquestração de "publicar campanha na Meta de verdade",
 * extraída do que já existia (e continua existindo) na ferramenta MCP
 * publish_campaign (server/mcpServer.ts), pra ser reaproveitada também pela
 * nova ferramenta de chat (publicar_campanha) sem duas implementações
 * divergentes da mesma auditoria/upload/chamada de API.
 *
 * Diferença em relação ao caminho do MCP: sem idempotencyKey explícita (o
 * chat é uma conversa ao vivo, não um agente automatizado repetindo
 * chamadas por timeout) — a proteção contra publicar duas vezes aqui é
 * mais simples: o chamador (chat.ts) já resolve "essa campanha" contra
 * chat_sessions.lastCampaignId e o próprio SYSTEM_PROMPT instrui a nunca
 * chamar isso sem confirmação explícita do usuário na MESMA troca.
 */

interface PublicarCampanhaOptions {
  campaignId: number;
  /**
   * Opcional desde 30/09. Quando vazio, `resolverPaginaMeta` descobre sozinho
   * se a conta tiver exatamente uma Pagina conectada. Ver o comentario dessa
   * funcao para o motivo.
   */
  pageId?: string;
  destination?: "website" | "lead_form";
  leadGenFormId?: string;
  linkUrl?: string;
  adSetIndexes?: number[];
}

// Achado real (teste, 13/09): db.ts é importado como módulo ESM
// ("import * as db") — suas exportações são bindings somente-leitura por
// especificação, o que quebra tentativas de mockar (t.mock.method) a
// mesma função em mais de um teste ("Cannot redefine property"). Em vez
// de lutar contra essa mecânica, segue o MESMO padrão já usado com
// sucesso em chatWorkspace.ts: as duas únicas leituras que valem a pena
// testar (buscar campanha, buscar projeto — os caminhos de validação
// ANTES de qualquer chamada de rede) são injetáveis, com a implementação
// real de db.ts como padrão. O resto da função (rede/Meta) não muda.
interface PublicarCampanhaDeps {
  getCampaignById: typeof db.getCampaignById;
  getProjectById: typeof db.getProjectById;
}
const depsPadrao: PublicarCampanhaDeps = { getCampaignById: db.getCampaignById, getProjectById: db.getProjectById };

type PublicarCampanhaResultado =
  | { ok: true; successCount: number; total: number; results: Array<{ adSetName: string; success: boolean; error?: string }>; metaCampaignId?: string; summaryText: string }
  // `paginas` so aparece quando a conta tem mais de uma Pagina conectada e o
  // assistente precisa perguntar em qual publicar — citando os nomes.
  // `antesDeTocarNaMeta` marca falha anterior a QUALQUER escrita na Meta
  // (campanha inexistente, dono errado, Pagina nao resolvida, pendencia local,
  // auth). Quem reservou idempotencia pode liberar a reserva nesses casos: a
  // tentativa seguinte, depois de corrigida a causa, nao arrisca publicar duas
  // vezes. Ausente = assume que a Meta pode ter sido tocada.
  | { ok: false; erro: string; antesDeTocarNaMeta?: boolean; issues?: string[]; paginas?: Array<{ pageId: string; name: string }> };

async function criarCallerParaUsuario(userId: number) {
  const user = await db.getUserById(userId);
  if (!user) throw new Error("Usuário não encontrado.");
  return appRouter.createCaller({ req: {} as any, res: {} as any, user } as any);
}

/** Lista as Páginas do Facebook que a conta Meta conectada do usuário tem acesso — necessário pra descobrir o pageId antes de publicar. */
export async function listarPaginasMetaConectadas(
  userId: number,
  contexto: { campaignId?: number | null; projectId?: number | null } = {},
): Promise<{ ok: true; pages: Array<{ pageId: string; name: string }> } | { ok: false; erro: string }> {
  // Com campanha/projeto, as Páginas vêm do mesmo token que vai publicar (conexão do projeto, se houver).
  const integration: any = await resolverIntegracaoMeta({ userId, ...contexto });
  if (!integration?.accessToken) {
    return { ok: false, erro: "Conta Meta não conectada. Peça pro usuário conectar em Configurações → Meta Ads antes de publicar." };
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/v20.0/me/accounts?fields=id,name&limit=50&access_token=${integration.accessToken}`,
      { signal: AbortSignal.timeout(6000) }
    );
    const data: any = await res.json();
    if (data.error) return { ok: false, erro: `Erro ao buscar páginas: ${data.error.message}` };
    return { ok: true, pages: (data.data || []).map((p: any) => ({ pageId: p.id, name: p.name })) };
  } catch (e: any) {
    return { ok: false, erro: `Falha ao consultar a Meta: ${e?.message || "erro desconhecido"}.` };
  }
}

// A logica pura vive em server/metaPageResolution.ts (sem import de db/env,
// pra ser testavel isolada). Aqui so amarra com a consulta real a Meta.
export async function resolverPaginaMeta(
  userId: number,
  pageIdInformado: string | undefined,
  listar: typeof listarPaginasMetaConectadas = listarPaginasMetaConectadas,
  contexto: { campaignId?: number | null; projectId?: number | null } = {},
): Promise<ResolucaoPaginaMeta> {
  return resolverPaginaMetaComLista(pageIdInformado, () => listar(userId, contexto));
}

export async function publicarCampanhaNaMeta(userId: number, opts: PublicarCampanhaOptions, deps: PublicarCampanhaDeps = depsPadrao): Promise<PublicarCampanhaResultado> {
  const campaign: any = await deps.getCampaignById(opts.campaignId);
  if (!campaign) return { ok: false, erro: `Campanha ${opts.campaignId} não encontrada.`, antesDeTocarNaMeta: true };

  const project: any = await deps.getProjectById(campaign.projectId);
  if (!project || project.userId !== userId) return { ok: false, erro: "Essa campanha não pertence à sua conta.", antesDeTocarNaMeta: true };

  // Resolvido depois da checagem de dono: nao consulta a conta Meta de quem
  // nem e dono da campanha.
  const pagina = await resolverPaginaMeta(userId, opts.pageId, listarPaginasMetaConectadas, { campaignId: opts.campaignId });
  if (!pagina.ok) return { ok: false, erro: pagina.erro, antesDeTocarNaMeta: true, ...(pagina.paginas ? { paginas: pagina.paginas } : {}) };
  const pageIdResolvido = pagina.pageId;

  const adSets: any[] = (() => { try { return JSON.parse(campaign.adSets || "[]"); } catch { return []; } })();
  const creatives: any[] = (() => { try { return JSON.parse(campaign.creatives || "[]"); } catch { return []; } })();

  // Fonte unica das pendencias locais, compartilhada com o chat. Marcadas com
  // `antesDeTocarNaMeta` porque nada foi escrito na Meta ainda: quem reservou
  // idempotencia pode liberar a reserva e permitir nova tentativa.
  const local = pendenciasLocaisParaPublicar(campaign);
  const avisosDeTexto = local.avisos ?? [];
  if (!local.ok) {
    return {
      ok: false, erro: local.erro, antesDeTocarNaMeta: true,
      ...(local.issues ? { issues: local.issues } : {}),
      ...(local.pendencias?.length ? { pendencias: local.pendencias } : {}),
      ...(avisosDeTexto.length ? { avisos: avisosDeTexto } : {}),
    };
  }

  let caller;
  try {
    caller = await criarCallerParaUsuario(userId);
  } catch (e: any) {
    return { ok: false, erro: e?.message || "Falha ao autenticar para publicar.", antesDeTocarNaMeta: true };
  }

  const orderedCreatives = orderedCreativesForCarousel(creatives);
  const uniqueImages = Array.from(new Set(
    orderedCreatives
      .map((c: any) => getCreativeMedia(c))
      .filter((x: any) => x.hash || x.url)
      .map((x: any) => (x.hash ? `hash:${x.hash}` : `url:${x.url}`))
  )).slice(0, 10);

  // `pendenciasLocaisParaPublicar` ja garantiu que existe imagem; esta checagem
  // fica como rede contra divergencia entre as duas formas de contar media.
  // Criativo so de video nao tem imagem para subir: a publicacao usa o videoId
  // salvo no criativo (buildPublishMediaFromCreative).
  if (uniqueImages.length === 0 && !campanhaTemMidiaPublicavel(creatives)) {
    return { ok: false, erro: "Nenhuma imagem ou vídeo encontrado nos criativos — não é possível publicar sem mídia.", antesDeTocarNaMeta: true };
  }

  async function resolveToHash(tagged: string): Promise<string> {
    if (tagged.startsWith("hash:")) return tagged.slice(5);
    const url = tagged.slice(4);
    const imgRes = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const buf = Buffer.from(await imgRes.arrayBuffer());
    const uploadResult: any = await caller.integrations.uploadImageToMeta({
      imageBase64: buf.toString("base64"),
      fileName: `campaign-${opts.campaignId}-${Date.now()}.jpg`,
      campaignId: opts.campaignId,
    } as any);
    return uploadResult.hash || uploadResult.imageHash;
  }

  let imageHash: string | undefined;
  let imageHashes: string[] | undefined;
  try {
    if (uniqueImages.length === 1) {
      imageHash = await resolveToHash(uniqueImages[0]);
    } else if (uniqueImages.length >= 2) {
      imageHashes = await Promise.all(uniqueImages.map(resolveToHash));
    }
  } catch (e: any) {
    return { ok: false, erro: `Falha ao enviar imagem(ns) pra Meta: ${e?.message || "erro desconhecido"}.` };
  }

  let linkUrl = opts.linkUrl;
  if (!linkUrl) {
    try {
      const resolved: any = await caller.competitors.resolvePageLink({ pageId: pageIdResolvido });
      // Mesma regra do chat (destinoDaPagina): telefone valido ou site HTTPS.
      linkUrl = destinoDaPagina(resolved)?.url;
    } catch { /* segue sem link automático */ }
  }

  const indexesToPublish = opts.adSetIndexes?.length ? opts.adSetIndexes : adSets.map((_, i) => i);
  const results: Array<{ adSetName: string; success: boolean; error?: string }> = [];
  let sharedMetaCampaignId: string | undefined;

  for (const idx of indexesToPublish) {
    const adSetName = adSets[idx]?.name || `Conjunto ${idx + 1}`;
    try {
      const result: any = await caller.campaigns.publishToMeta({
        campaignId: opts.campaignId,
        projectId: campaign.projectId,
        pageId: pageIdResolvido,
        destination: opts.destination || "website",
        leadGenFormId: opts.leadGenFormId,
        linkUrl,
        imageHash,
        imageHashes,
        adSetIndex: idx,
        ...(sharedMetaCampaignId ? { existingMetaCampaignId: sharedMetaCampaignId } : {}),
      } as any);
      if (!sharedMetaCampaignId && result?.campaignId) sharedMetaCampaignId = result.campaignId;
      results.push({ adSetName, success: true });
    } catch (e: any) {
      results.push({ adSetName, success: false, error: e?.message || "Erro desconhecido ao publicar." });
    }
  }

  const successCount = results.filter((r) => r.success).length;
  const summary = results.map((r) => (r.success ? `✅ ${r.adSetName}` : `❌ ${r.adSetName}: ${r.error}`)).join("\n");
  // Avisos entram no texto do sucesso de proposito: depois de publicado, copy
  // na Meta nao se edita, entao este e o ultimo lugar onde o usuario ainda ve
  // o problema a tempo de recriar o anuncio em vez de descobrir no relatorio.
  const blocoDeAvisos = avisosDeTexto.length
    ? `\n\n⚠️ Atenção ao texto (não impediu a publicação):\n${avisosDeTexto.map((a) => `- ${a}`).join("\n")}`
    : "";
  const summaryText = `${successCount}/${results.length} conjunto(s) de anúncio publicado(s) na Meta (pausados — ative manualmente depois de revisar).\n\n${summary}${blocoDeAvisos}`;

  if (successCount !== results.length) {
    await db.updateCampaign(opts.campaignId, {
      publishStatus: successCount === 0 ? "error" : "partial",
      publishError: results.filter((r) => !r.success).map((r) => `${r.adSetName}: ${r.error}`).join("\n") || "Publicação parcial na Meta.",
    } as any).catch(() => {});
  }

  return { ok: true, successCount, total: results.length, results, metaCampaignId: sharedMetaCampaignId, summaryText, ...(avisosDeTexto.length ? { avisos: avisosDeTexto } : {}) };
}

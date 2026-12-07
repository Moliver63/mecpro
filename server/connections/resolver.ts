/**
 * resolver.ts — de onde vem o token da Meta de uma operação. ÚNICO lugar que lê a conexão Meta.
 *
 * Regras (spec, "Resolvedor único e consumidores"):
 *  1. Com projeto (ou campanha, que leva ao projeto) e o usuário sendo dono dele:
 *     - existe linha em project_connections para o projeto: usa SÓ ela. Inválida (needs_reauth,
 *       revoked, vencida, chave ausente) devolve null. Sem fallback para api_integrations.
 *     - não existe linha: conexão do usuário em api_integrations (comportamento de hoje).
 *  2. Sem projeto (telas de conta: saldo, relatório geral, configurações): api_integrations, como hoje.
 *  3. Quem não é dono do projeto (admin olhando projeto de cliente) continua com a própria conexão de
 *     api_integrations, como hoje. O token do projeto de um cliente nunca é entregue a outro usuário.
 *
 * O objeto devolvido tem o formato de uma linha de api_integrations (accessToken, adAccountId, appId,
 * appSecret, tokenExpiresAt, isActive), para os consumidores não mudarem de lógica.
 *
 * Um teste de fonte (server/__tests__/conexaoResolverFonte.test.ts) falha se algum arquivo ler a
 * conexão Meta de api_integrations sem passar por aqui.
 */
import type { ConexaoProjeto } from "./nucleo";
import { estadoEfetivo, tokenDaConexao } from "./nucleo";

type Env = Record<string, string | undefined>;

export interface DepsResolver {
  legado(userId: number): Promise<any | null>;
  conexaoDoProjeto(projectId: number): Promise<ConexaoProjeto | null>;
  donoDoProjeto(projectId: number): Promise<number | null>;
  projetoDaCampanha(campaignId: number): Promise<number | null>;
  /**
   * Projeto do usuário dono de um objeto da Meta (campanha, conjunto ou anúncio): primeiro pelo banco
   * (campaigns.metaCampaignId/metaAdSetId/metaAdId); senão perguntando à Meta a conta do objeto, só com
   * as conexões de projeto do PRÓPRIO usuário. null = não é de nenhum projeto conectado.
   */
  projetoDoObjetoMeta(userId: number, objectId: string): Promise<number | null>;
  avisar(msg: string, dados: Record<string, unknown>): void;
  env: Env;
  agora(): number;
}

export interface PedidoMeta {
  userId: number;
  projectId?: number | null;
  /** Id da campanha no MecProAI (número). */
  campaignId?: number | null;
  /** Id de campanha, conjunto ou anúncio na Meta (texto). */
  metaObjectId?: string | null;
}

let depsPadrao: DepsResolver | null = null;

async function carregarDepsPadrao(): Promise<DepsResolver> {
  if (depsPadrao) return depsPadrao;
  const db: any = await import("../db");
  const { storePg } = await import("./storePg");
  const { log } = await import("../logger");
  let store: ReturnType<typeof storePg> | null = null;
  // Sem banco é erro, não "nenhuma conexão": o resolvedor fecha em vez de cair no token legado.
  const loja = async () => {
    if (store) return store;
    const pool = await db.getPool();
    if (!pool) throw new Error("banco indisponível");
    store = storePg(pool);
    return store;
  };
  depsPadrao = {
    // Leitura legada do token Meta: só existe aqui.
    legado: (userId) => db.getApiIntegration(userId, "meta"),
    conexaoDoProjeto: async (projectId) => (await loja()).buscarConexao(projectId, "meta", "ads"),
    donoDoProjeto: async (projectId) => (await loja()).donoDoProjeto(projectId),
    projetoDaCampanha: async (campaignId) => {
      const c = await db.getCampaignById(campaignId);
      return c?.projectId ? Number(c.projectId) : null;
    },
    projetoDoObjetoMeta: async (userId, objectId) => {
      const pool = await db.getPool();
      if (!pool) return null;
      const { rows } = await pool.query(
        `SELECT c."projectId" FROM campaigns c JOIN projects p ON p.id = c."projectId"
          WHERE p."userId" = $1 AND $2 IN (c."metaCampaignId", c."metaAdSetId", c."metaAdId")
          ORDER BY c.id DESC LIMIT 1`,
        [userId, objectId],
      );
      if (rows[0]?.projectId) return Number(rows[0].projectId);
      // Objeto que não está no banco (conjunto antigo, campanha criada fora): pergunta à Meta de qual conta
      // ele é, usando só as conexões de projeto deste usuário. Sem conexão de projeto, nem pergunta.
      let conexoes: any[] = [];
      try {
        conexoes = (await pool.query(
          `SELECT * FROM project_connections WHERE "userId" = $1 AND provider = 'meta' AND capability = 'ads' AND status = 'active' ORDER BY "updatedAt" DESC LIMIT 10`,
          [userId],
        )).rows;
      } catch (e: any) { if (e?.code !== "42P01") throw e; }
      const { paraConexao } = await import("./storePg");
      for (const linha of conexoes) {
        const c = paraConexao(linha);
        const token = tokenDaConexao(c);
        if (!token) continue;
        const d: any = await fetch(
          `https://graph.facebook.com/v20.0/${encodeURIComponent(objectId)}?fields=account_id&access_token=${encodeURIComponent(token)}`,
          { signal: AbortSignal.timeout(8000) },
        ).then((r) => r.json()).catch(() => null);
        if (d && !d.error && String(d.account_id || "").replace(/\D/g, "") === c.externalAssetId) return c.projectId;
      }
      return null;
    },
    avisar: (msg, dados) => log.warn("conexoes", msg, dados),
    env: process.env,
    agora: () => Date.now(),
  };
  return depsPadrao;
}

function idValido(v: unknown): number | null {
  const n = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : null;
}

function comoIntegracao(c: ConexaoProjeto, token: string, env: Env) {
  return {
    userId: c.userId,
    provider: "meta",
    accessToken: token,
    adAccountId: c.externalAssetId,
    // App oficial: o token do projeto foi emitido por ele.
    appId: env.META_APP_ID || env.FACEBOOK_APP_ID || null,
    appSecret: env.META_APP_SECRET || env.FACEBOOK_APP_SECRET || null,
    tokenExpiresAt: c.tokenExpiresAt,
    tokenExpiry: c.tokenExpiresAt,
    isActive: 1,
    whatsappPhone: null,
    origemConexao: "projeto" as const,
    projectId: c.projectId,
  };
}

/**
 * Projeto efetivo do pedido (direto, pela campanha ou pelo objeto da Meta), ou null.
 * Erro de consulta propaga: quem chama decide fechar em vez de usar o token legado.
 */
async function projetoDoPedido(p: PedidoMeta, deps: DepsResolver): Promise<number | null> {
  const direto = idValido(p.projectId);
  if (direto) return direto;
  const campanha = idValido(p.campaignId);
  if (campanha) return deps.projetoDaCampanha(campanha);
  const objeto = String(p.metaObjectId ?? "").trim();
  if (/^\d{5,30}$/.test(objeto)) return deps.projetoDoObjetoMeta(p.userId, objeto);
  return null;
}

/**
 * Para laços sobre várias campanhas (crons, sync): resolve uma vez por projeto e reaproveita.
 * Devolve a integração (formato api_integrations) ou null.
 */
export function criarResolvedorMetaPorProjeto(userId: number, injetado?: Partial<DepsResolver>): (projectId: number | null | undefined) => Promise<any | null> {
  const cache = new Map<number, Promise<any | null>>();
  return (projectId) => {
    const chave = idValido(projectId) ?? 0;
    if (!cache.has(chave)) cache.set(chave, resolverIntegracaoMeta({ userId, projectId: chave || null }, injetado).catch(() => null));
    return cache.get(chave)!;
  };
}

/**
 * Integração Meta a usar, no formato de api_integrations, ou null (não conectada ou conexão do projeto
 * precisa de nova autorização).
 */
export async function resolverIntegracaoMeta(p: PedidoMeta, injetado?: Partial<DepsResolver>): Promise<any | null> {
  const deps: DepsResolver = { ...(await (injetado?.legado ? Promise.resolve(null) : carregarDepsPadrao())), ...injetado } as DepsResolver;
  // Falha fechada: com projeto, campanha ou objeto da Meta no pedido, qualquer erro de consulta devolve
  // null ("não conectada") em vez de cair no token legado, que pode ser de outra conta de anúncios.
  let projectId: number | null;
  let dono: number | null = null;
  let conexao: ConexaoProjeto | null = null;
  try {
    projectId = await projetoDoPedido(p, deps);
    if (projectId) {
      dono = await deps.donoDoProjeto(projectId);
      if (dono != null && dono === p.userId) conexao = await deps.conexaoDoProjeto(projectId);
    }
  } catch (e: any) {
    deps.avisar("resolvedor Meta: consulta falhou, operação recusada sem usar o token legado", { erro: String(e?.message || e).slice(0, 160) });
    return null;
  }
  if (projectId) {
    if (dono != null && dono === p.userId) {
      if (conexao) {
        const token = tokenDaConexao(conexao, deps.agora(), deps.env);
        if (token) return comoIntegracao(conexao, token, deps.env);
        deps.avisar("conexão Meta do projeto precisa de nova autorização", {
          projectId, estado: estadoEfetivo(conexao, deps.agora(), deps.env),
        });
        return null; // sem fallback para o token legado
      }
    }
  }
  return deps.legado(p.userId);
}

/** Estado da conexão Meta de um projeto para mensagens ao usuário. */
export async function estadoMetaDoProjeto(projectId: number, injetado?: Partial<DepsResolver>): Promise<"projeto" | "reautorizar" | "legado"> {
  const deps: DepsResolver = { ...(await (injetado?.legado ? Promise.resolve(null) : carregarDepsPadrao())), ...injetado } as DepsResolver;
  const c = await deps.conexaoDoProjeto(projectId).catch(() => null);
  if (!c) return "legado";
  return estadoEfetivo(c, deps.agora(), deps.env) === "active" ? "projeto" : "reautorizar";
}

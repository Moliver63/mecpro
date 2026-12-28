/**
 * ownership.ts — dono de projeto/campanha conferido num lugar só.
 *
 * Achado real (auditoria de 23/11): rotas tRPC da tela liam e gravavam dado
 * de outro cliente pelo número (`campaigns.get`, `campaigns.list`,
 * `campaigns.updateAdSet`, `projects.delete`, `clientProfile.*` e outras).
 * O MCP e o chat ja conferiam `project.userId !== userId` em cada ferramenta;
 * a tela nao. Em vez de repetir a checagem em dezenas de rotas (e esquecer a
 * proxima), o `protectedProcedure` chama `assertInputOwnership` com a
 * entrada crua: `campaignId`/`projectId` numericos precisam ser do usuario.
 *
 * Regras:
 * - So numero inteiro positivo conta. `campaignId` string e id da Meta, Google
 *   ou TikTok (outro espaco de ids) e nao e conferido aqui; 0 e "nenhum".
 * - "Nao existe" e "e de outro" dao o mesmo NOT_FOUND, para nao revelar
 *   existencia.
 * - Com os dois na entrada, a campanha tem de ser daquele projeto (evita usar
 *   a propria campanha com o perfil de cliente de outro projeto).
 * - Papel admin/superadmin passa: o acesso administrativo a dado de cliente
 *   ja existe e nao muda nesta correcao.
 */
import { TRPCError } from "@trpc/server";

export interface OwnershipStore {
  getProjectById(id: number): Promise<{ id: number; userId: number } | null | undefined>;
  getCampaignById(id: number): Promise<{ id: number; projectId: number } | null | undefined>;
  /** Concorrente pertence a um projeto (competitors.projectId). */
  getCompetitorById?(id: number): Promise<{ id: number; projectId: number } | null | undefined>;
}

/**
 * Loja usada para conferir dono. Em producao e o proprio `db`. O contexto do tRPC e montado so no
 * servidor (createContext), nunca a partir da requisicao, entao o teste pode injetar uma loja em
 * memoria em `createCaller({ ..., lojaDeDono })` para exercitar a rota real sem banco.
 * Defesa em profundidade: em producao (NODE_ENV=production) a injecao e IGNORADA, mesmo que algum dia
 * um contexto passe a carregar esse campo. So a loja real confere dono.
 */
export function lojaDeDono(ctx: unknown, padrao: OwnershipStore): OwnershipStore {
  if (process.env.NODE_ENV === "production") return padrao;
  const injetada = (ctx as { lojaDeDono?: OwnershipStore } | null | undefined)?.lojaDeDono;
  return injetada && typeof injetada.getProjectById === "function" ? injetada : padrao;
}

export const PAPEIS_COM_ACESSO_ADMIN = ["admin", "superadmin"];

function idNumerico(valor: unknown): number | null {
  return typeof valor === "number" && Number.isSafeInteger(valor) && valor > 0 ? valor : null;
}

function naoEncontrado(oque: "Campanha" | "Projeto" | "Concorrente"): TRPCError {
  return new TRPCError({ code: "NOT_FOUND", message: `${oque} não encontrad${oque === "Campanha" ? "a" : "o"}.` });
}

export function ehAdmin(user: { role?: string | null } | null | undefined): boolean {
  return !!user && PAPEIS_COM_ACESSO_ADMIN.includes(String(user.role || ""));
}

/** Projeto do usuario ou NOT_FOUND. */
export async function assertProjectOwner(store: OwnershipStore, user: { id: number; role?: string | null }, projectId: number) {
  const projeto = await store.getProjectById(projectId);
  if (!projeto) throw naoEncontrado("Projeto");
  if (!ehAdmin(user) && projeto.userId !== user.id) throw naoEncontrado("Projeto");
  return projeto;
}

/** Campanha de um projeto do usuario ou NOT_FOUND. */
export async function assertCampaignOwner(store: OwnershipStore, user: { id: number; role?: string | null }, campaignId: number) {
  const campanha = await store.getCampaignById(campaignId);
  if (!campanha) throw naoEncontrado("Campanha");
  if (ehAdmin(user)) return campanha;
  const projeto = await store.getProjectById(campanha.projectId);
  if (!projeto || projeto.userId !== user.id) throw naoEncontrado("Campanha");
  return campanha;
}

/**
 * Concorrente de um projeto do usuario ou NOT_FOUND (auditoria 23/11, rodada 2:
 * `competitors.delete`, `update`, `analyze`, `reanalyze`, `estimateSpend`
 * aceitavam id de concorrente de outro cliente).
 */
export async function assertCompetitorOwner(store: OwnershipStore, user: { id: number; role?: string | null }, competitorId: number) {
  if (!store.getCompetitorById) throw naoEncontrado("Concorrente");
  const concorrente = await store.getCompetitorById(competitorId);
  if (!concorrente) throw naoEncontrado("Concorrente");
  if (ehAdmin(user)) return concorrente;
  const projeto = await store.getProjectById(concorrente.projectId);
  if (!projeto || projeto.userId !== user.id) throw naoEncontrado("Concorrente");
  return concorrente;
}

/**
 * Confere `campaignId`, `projectId` e `competitorId` da entrada crua de uma rota protegida.
 * Entrada que nao e objeto, ou sem esses campos, passa sem consulta.
 */
export async function assertInputOwnership(store: OwnershipStore, user: { id: number; role?: string | null }, rawInput: unknown): Promise<void> {
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) return;
  const entrada = rawInput as Record<string, unknown>;
  const campaignId = idNumerico(entrada.campaignId);
  const projectId = idNumerico(entrada.projectId);
  const competitorId = idNumerico(entrada.competitorId);
  if (!campaignId && !projectId && !competitorId) return;
  if (ehAdmin(user)) return;
  if (projectId) await assertProjectOwner(store, user, projectId);
  if (campaignId) {
    const campanha = await assertCampaignOwner(store, user, campaignId);
    if (projectId && campanha.projectId !== projectId) throw naoEncontrado("Campanha");
  }
  if (competitorId) {
    const concorrente = await assertCompetitorOwner(store, user, competitorId);
    if (projectId && concorrente.projectId !== projectId) throw naoEncontrado("Concorrente");
  }
}

/**
 * Job de video (VSL) do proprio usuario: `startGeneration` e
 * `generateMultiFormat` criam o id como `mecpro_<userId>_...`. Sem isso,
 * qualquer usuario consultava ou apagava o job de outro pelo id (auditoria
 * 23/11, rodada 2).
 */
export function jobVslDoUsuario(jobId: unknown, userId: number): boolean {
  return typeof jobId === "string" && Number.isSafeInteger(userId) && userId > 0 && jobId.startsWith(`mecpro_${userId}_`);
}

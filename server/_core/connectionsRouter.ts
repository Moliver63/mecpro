/**
 * connectionsRouter.ts — trpc.connections.* ("Conectar por autorização", spec 2026-12-07, PR B).
 *
 * O início e o retorno são rotas do servidor (server/connections/rotas.ts). Aqui ficam o que o painel
 * pergunta e confirma depois do retorno: disponibilidade, contas autorizadas, escolha, status e desconexão.
 * Toda operação confere o dono do projeto sem passe de admin (nucleo.exigirDono).
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { router, protectedProcedure } from "./trpc";
import { getPool } from "../db";
import { log } from "../logger";
import {
  ErroConexao, ativosPendentes, confirmarAtivo, conexaoDisponivel, desconectar, estadoEfetivo,
  nomeDoCookie, tokenDaConexao,
} from "../connections/nucleo";
import { storePg } from "../connections/storePg";
import { PROVEDORES } from "../connections/rotas";
import { resolverIntegracaoMeta } from "../connections/resolver";

const provedorSchema = z.enum(["meta"]);

async function loja() {
  const pool = await getPool();
  if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });
  return { pool, store: storePg(pool) };
}

function traduzir(e: unknown): never {
  if (e instanceof ErroConexao) {
    const code = e.codigo === "projeto" ? "NOT_FOUND" : e.codigo === "navegador" ? "FORBIDDEN" : "BAD_REQUEST";
    throw new TRPCError({ code, message: e.message });
  }
  throw e;
}

/**
 * Página e Pixel do projeto ficam em client_profiles. Ao ligar outra conta Meta ao projeto, a Página
 * salva precisa ser acessível pelo novo token; se não for, é limpa e o painel pede nova escolha.
 */
async function conferirPaginaDoProjeto(pool: any, projectId: number, token: string): Promise<boolean> {
  const { rows } = await pool.query(`SELECT "facebookPageId" FROM client_profiles WHERE "projectId" = $1`, [projectId]);
  const salva = String(rows[0]?.facebookPageId || "").trim();
  if (!salva) return false;
  const ids = new Set<string>();
  let url: string | null = `https://graph.facebook.com/v20.0/me/accounts?fields=id&limit=100&access_token=${encodeURIComponent(token)}`;
  for (let i = 0; url && i < 5; i++) {
    const d: any = await fetch(url, { signal: AbortSignal.timeout(10000) }).then((r) => r.json()).catch(() => null);
    if (!d || d.error) return false; // sem resposta confiável: não mexe na Página salva
    for (const p of d.data ?? []) ids.add(String(p.id));
    url = typeof d.paging?.next === "string" ? d.paging.next : null;
  }
  if (ids.has(salva)) return false;
  await pool.query(`UPDATE client_profiles SET "facebookPageId" = NULL WHERE "projectId" = $1 AND "facebookPageId" = $2`, [projectId, salva]);
  return true;
}

export const connectionsRouter = router({
  /** Plataformas com o botão "Conectar por autorização" liberado neste servidor. */
  disponiveis: protectedProcedure.query(() => {
    return Object.fromEntries(Object.entries(PROVEDORES).map(([id, prov]) => [id, conexaoDisponivel(prov)]));
  }),

  /** Conexões do projeto, sem token. */
  status: protectedProcedure
    .input(z.object({ projectId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const { store } = await loja();
      const dono = await store.donoDoProjeto(input.projectId);
      if (dono == null || dono !== ctx.user!.id) throw new TRPCError({ code: "NOT_FOUND", message: "Projeto não encontrado." });
      const conexoes = await store.listarConexoes(input.projectId);
      // Só para dizer se o método atual também existe; o token não sai daqui.
      const legado: any = await resolverIntegracaoMeta({ userId: ctx.user!.id }).catch(() => null);
      return {
        disponivel: { meta: conexaoDisponivel(PROVEDORES.meta) },
        metaPorUsuario: !!legado?.accessToken,
        conexoes: conexoes.map((c) => ({
          provider: c.provider,
          capability: c.capability,
          ativoId: c.externalAssetId,
          ativoNome: c.externalAssetName,
          escopos: (c.grantedScopes || "").split(",").filter(Boolean),
          validaAte: c.tokenExpiresAt ? c.tokenExpiresAt.toISOString() : null,
          estado: estadoEfetivo(c),
          atualizadaEm: c.updatedAt ? c.updatedAt.toISOString() : null,
        })),
      };
    }),

  /** Contas que o usuário autorizou, para a escolha depois do retorno. */
  pendentes: protectedProcedure
    .input(z.object({ attemptId: z.string().max(32) }))
    .query(async ({ ctx, input }) => {
      const { store } = await loja();
      try {
        return await ativosPendentes({ store, userId: ctx.user!.id, attemptId: input.attemptId, cookies: (ctx.req as any)?.cookies });
      } catch (e) { traduzir(e); }
    }),

  confirmar: protectedProcedure
    .input(z.object({
      provider: provedorSchema,
      attemptId: z.string().max(32),
      assetId: z.string().max(64),
      substituir: z.boolean().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const { pool, store } = await loja();
      const prov = PROVEDORES[input.provider];
      let r;
      try {
        r = await confirmarAtivo({
          store, prov, userId: ctx.user!.id, attemptId: input.attemptId, assetId: input.assetId,
          substituir: !!input.substituir, cookies: (ctx.req as any)?.cookies,
        });
      } catch (e) { traduzir(e); }
      if (!r.ok) {
        return { ok: false as const, precisaSubstituir: true, atual: r.atual };
      }
      (ctx.res as any)?.clearCookie?.(nomeDoCookie(input.attemptId), { path: "/" });
      let paginaLimpa = false;
      const conexao = await store.buscarConexao(r.projectId, prov.id, prov.capacidade);
      const token = conexao ? tokenDaConexao(conexao) : null;
      if (token && prov.id === "meta") paginaLimpa = await conferirPaginaDoProjeto(pool, r.projectId, token).catch(() => false);
      log.info("conexoes", "conta escolhida", { userId: ctx.user!.id, projectId: r.projectId, provider: prov.id, ativo: r.ativo.id, paginaLimpa });
      return { ok: true as const, projectId: r.projectId, ativo: r.ativo, paginaLimpa };
    }),

  /** Remove só a conexão deste projeto. Não toca api_integrations nem outros projetos. */
  desconectar: protectedProcedure
    .input(z.object({ projectId: z.number().int().positive(), provider: provedorSchema }))
    .mutation(async ({ ctx, input }) => {
      const { store } = await loja();
      const prov = PROVEDORES[input.provider];
      try {
        const removida = await desconectar({ store, userId: ctx.user!.id, projectId: input.projectId, provider: prov.id, capability: prov.capacidade });
        log.info("conexoes", "conexão removida", { userId: ctx.user!.id, projectId: input.projectId, provider: prov.id, removida });
        return { ok: true, removida };
      } catch (e) { traduzir(e); }
    }),
});

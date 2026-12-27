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
  ErroConexao, ativosPendentesOuObsoleta, confirmarAtivo, conexaoDisponivel, desconectar, estadoEfetivo,
  nomeDoCookie, tokenDaConexao,
} from "../connections/nucleo";
import { storePg, conexoesDoUsuario } from "../connections/storePg";
import { estadoMetaDoProjeto, resumoMetaDaConta, contaMetaAtiva, contaMetaValidadeDesconhecida } from "../../shared/metaConnectionState";
import { PROVEDORES } from "../connections/rotas";
import { resolverIntegracaoMeta } from "../connections/resolver";
import { conferirPaginaDoProjeto } from "../connections/paginaDoProjeto";

const provedorSchema = z.enum(["meta"]);

async function loja() {
  const pool = await getPool();
  if (!pool) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });
  return { pool, store: storePg(pool) };
}

/** Le a conta Meta legada. Falha de banco NAO vira "sem conta": volta `leituraFalhou` (a tela diz que nao conseguiu verificar). */
async function lerContaMeta(userId: number): Promise<{ legado: any; leituraFalhou: boolean }> {
  try {
    return { legado: await resolverIntegracaoMeta({ userId }), leituraFalhou: false };
  } catch {
    return { legado: null, leituraFalhou: true };
  }
}

function traduzir(e: unknown): never {
  if (e instanceof ErroConexao) {
    const code = e.codigo === "projeto" ? "NOT_FOUND" : e.codigo === "navegador" ? "FORBIDDEN" : "BAD_REQUEST";
    throw new TRPCError({ code, message: e.message });
  }
  throw e;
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
      const { legado, leituraFalhou } = await lerContaMeta(ctx.user!.id);
      // So o estado (sem token): dispensa abrir a conexao fora do resolvedor.
      let estadoDaMeta: "active" | "needs_reauth" | "revoked" | null = null;
      for (const c of conexoes) if (c.provider === PROVEDORES.meta.id) estadoDaMeta = estadoEfetivo(c);
      return {
        disponivel: { meta: conexaoDisponivel(PROVEDORES.meta) },
        metaPorUsuario: contaMetaAtiva(legado),
        // Estado unico para a tela (mesmo calculo do resumo da conta em Configuracoes).
        estadoMeta: estadoMetaDoProjeto({
          contaAtiva: contaMetaAtiva(legado),
          conexaoProjeto: estadoDaMeta,
          leituraFalhou,
          validadeDesconhecida: contaMetaValidadeDesconhecida(legado),
        }),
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

  /** Resumo da Meta para Configuracoes: conta + projetos do usuario, no mesmo vocabulario do painel do projeto. */
  resumoDaConta: protectedProcedure.query(async ({ ctx }) => {
    const { pool } = await loja();
    const { legado, leituraFalhou } = await lerContaMeta(ctx.user!.id);
    const lista = await conexoesDoUsuario(pool, ctx.user!.id, "meta");
    return resumoMetaDaConta({ contaAtiva: contaMetaAtiva(legado), estadosDosProjetos: lista.map((c) => estadoEfetivo(c)), leituraFalhou, validadeDesconhecida: contaMetaValidadeDesconhecida(legado) });
  }),

  /** Contas que o usuário autorizou, para a escolha depois do retorno. */
  pendentes: protectedProcedure
    .input(z.object({ attemptId: z.string().max(32) }))
    .query(async ({ ctx, input }) => {
      const { store } = await loja();
      try {
        return await ativosPendentesOuObsoleta({ store, userId: ctx.user!.id, attemptId: input.attemptId, cookies: (ctx.req as any)?.cookies });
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

  // ── Consultas da tela de publicação feitas no servidor ────────────────────────
  // Antes a tela lia o token Meta no navegador (integrations.list) e chamava a Graph API direto. Com
  // conexão por projeto, a Página escolhida tinha de vir do MESMO token que publica. Aqui o token vem do
  // resolvedor pela campanha e nunca sai do servidor.

  paginasMetaDaCampanha: protectedProcedure
    .input(z.object({ campaignId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const integ: any = await resolverIntegracaoMeta({ userId: ctx.user!.id, campaignId: input.campaignId });
      if (!integ?.accessToken) throw new TRPCError({ code: "BAD_REQUEST", message: "Conta Meta não conectada para este projeto. Conecte em Integrações do projeto ou em Configurações → Meta Ads." });
      const pages: any[] = [];
      let url: string | null = `https://graph.facebook.com/v19.0/me/accounts?fields=id,name,whatsapp_connected_id,connected_instagram_account&limit=100&access_token=${encodeURIComponent(integ.accessToken)}`;
      for (let i = 0; url && i < 5; i++) {
        const d: any = await fetch(url, { signal: AbortSignal.timeout(10000) }).then((r) => r.json()).catch(() => null);
        if (!d) throw new TRPCError({ code: "BAD_REQUEST", message: "A Meta não respondeu. Tente de novo." });
        if (d.error) throw new TRPCError({ code: "BAD_REQUEST", message: `Erro ao buscar páginas: ${d.error.message}` });
        pages.push(...(d.data ?? []));
        url = typeof d.paging?.next === "string" ? d.paging.next : null;
      }
      return { pages: pages.map((p: any) => ({ id: String(p.id), name: p.name, whatsapp_connected_id: p.whatsapp_connected_id ?? null, connected_instagram_account: p.connected_instagram_account ?? null })) };
    }),

  whatsappDaPagina: protectedProcedure
    .input(z.object({ campaignId: z.number().int().positive(), pageId: z.string().regex(/^\d{3,30}$/) }))
    .query(async ({ ctx, input }) => {
      const integ: any = await resolverIntegracaoMeta({ userId: ctx.user!.id, campaignId: input.campaignId });
      if (!integ?.accessToken) return { whatsapp: null };
      const d: any = await fetch(
        `https://graph.facebook.com/v19.0/${input.pageId}?fields=whatsapp_connected_id&access_token=${encodeURIComponent(integ.accessToken)}`,
        { signal: AbortSignal.timeout(8000) },
      ).then((r) => r.json()).catch(() => null);
      return { whatsapp: d && !d.error && d.whatsapp_connected_id ? String(d.whatsapp_connected_id) : null };
    }),

  previewDoAnuncio: protectedProcedure
    .input(z.object({
      campaignId: z.number().int().positive(),
      creativeId: z.string().regex(/^\d{3,30}$/),
      formato: z.enum(["DESKTOP_FEED_STANDARD", "MOBILE_FEED_STANDARD", "INSTAGRAM_STANDARD"]),
    }))
    .query(async ({ ctx, input }) => {
      const integ: any = await resolverIntegracaoMeta({ userId: ctx.user!.id, campaignId: input.campaignId });
      if (!integ?.accessToken) return { body: null, semToken: true };
      const d: any = await fetch(
        `https://graph.facebook.com/v19.0/${input.creativeId}/previews?ad_format=${input.formato}&access_token=${encodeURIComponent(integ.accessToken)}`,
        { signal: AbortSignal.timeout(10000) },
      ).then((r) => r.json()).catch(() => null);
      return { body: d?.data?.[0]?.body ?? null, semToken: false };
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

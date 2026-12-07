/**
 * rotas.ts — início e retorno do "Conectar por autorização" (rotas do servidor, não página do cliente).
 *
 *  GET /api/connections/start/:provider?projectId=N
 *     cria a tentativa, grava o cookie mp_conn_<id> (HttpOnly, Secure, SameSite=Lax, 10 min) e manda
 *     para a tela oficial da plataforma.
 *  GET /api/connections/callback/:provider?code&state
 *     confere tudo no servidor e devolve para o projeto, SEM code nem state na URL final
 *     (Referrer-Policy: no-referrer). Isso fecha o login CSRF: um link de retorno com o code de outra
 *     pessoa não tem o cookie desta tentativa.
 */
import type { Express, Request, Response } from "express";
import { jwtVerify } from "jose";
import { ENV } from "../_core/env";
import { getPool, getUserById } from "../db";
import { log } from "../logger";
import { ErroConexao, iniciarConexao, processarRetorno, nomeDoCookie, type ProvedorConexao } from "./nucleo";
import { storePg } from "./storePg";
import { provedorMeta } from "./provedorMeta";

export const PROVEDORES: Record<string, ProvedorConexao> = { meta: provedorMeta };

const CAMINHO_COOKIE = "/";

async function usuarioDaSessao(req: Request): Promise<number | null> {
  try {
    const token = (req as any).cookies?.token;
    if (!token) return null;
    const { payload } = await jwtVerify(token, new TextEncoder().encode(ENV.JWT_SECRET));
    const user = await getUserById(Number(payload.userId));
    return user?.id ?? null;
  } catch {
    return null;
  }
}

function idProjeto(v: unknown): number | null {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function destino(projectId: number | null | undefined, params: Record<string, string>): string {
  const q = new URLSearchParams(params).toString();
  return projectId ? `/projects/${projectId}?${q}` : `/settings/meta?${q}`;
}

export function registrarRotasDeConexao(app: Express) {
  app.get("/api/connections/start/:provider", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const prov = PROVEDORES[String(req.params.provider)];
    const projectId = idProjeto(req.query.projectId);
    if (!prov || !projectId) return res.redirect(destino(projectId, { conexao_erro: "invalida" }));
    const userId = await usuarioDaSessao(req);
    if (!userId) return res.redirect(`/login?redirect=${encodeURIComponent(`/projects/${projectId}`)}`);
    const pool = await getPool();
    if (!pool) return res.redirect(destino(projectId, { conexao_erro: "indisponivel" }));
    try {
      const ini = await iniciarConexao({ store: storePg(pool), prov, userId, projectId });
      res.cookie(ini.cookieNome, ini.cookieValor, { httpOnly: true, secure: true, sameSite: "lax", path: CAMINHO_COOKIE, maxAge: ini.maxAgeMs });
      log.info("conexoes", "tentativa iniciada", { userId, projectId, provider: prov.id, attemptId: ini.attemptId });
      return res.redirect(ini.url);
    } catch (e: any) {
      const codigo = e instanceof ErroConexao ? e.codigo : "indisponivel";
      if (!(e instanceof ErroConexao)) log.warn("conexoes", "falha ao iniciar", { userId, projectId, erro: String(e?.message || e).slice(0, 200) });
      return res.redirect(destino(codigo === "projeto" ? null : projectId, { conexao_erro: codigo }));
    }
  });

  app.get("/api/connections/callback/:provider", async (req: Request, res: Response) => {
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    const prov = PROVEDORES[String(req.params.provider)];
    if (!prov) return res.redirect(destino(null, { conexao_erro: "invalida" }));
    const userId = await usuarioDaSessao(req);
    const pool = await getPool();
    if (!pool) return res.redirect(destino(null, { conexao_erro: "indisponivel" }));
    try {
      const r = await processarRetorno({
        store: storePg(pool), prov, userId,
        query: { code: req.query.code, state: req.query.state, error: req.query.error },
        cookies: (req as any).cookies,
      });
      if (r.tipo === "concluida") {
        res.clearCookie(nomeDoCookie(r.attemptId), { path: CAMINHO_COOKIE });
        log.info("conexoes", "conexão concluída", { userId, projectId: r.projectId, provider: prov.id, ativo: r.ativo.id });
        return res.redirect(destino(r.projectId, { conexao: "ok", provedor: prov.id }));
      }
      if (r.tipo === "escolher") {
        // O cookie continua: a escolha da conta confere o mesmo navegador.
        return res.redirect(destino(r.projectId, { conexao: r.attemptId, provedor: prov.id }));
      }
      if (r.attemptId) res.clearCookie(nomeDoCookie(r.attemptId), { path: CAMINHO_COOKIE });
      log.warn("conexoes", "retorno recusado", { userId, provider: prov.id, codigo: r.codigo, projectId: r.projectId ?? null });
      if (r.codigo === "sessao") return res.redirect("/login");
      return res.redirect(destino(r.codigo === "projeto" ? null : r.projectId, { conexao_erro: r.codigo, provedor: prov.id }));
    } catch (e: any) {
      log.warn("conexoes", "falha no retorno", { userId, provider: prov.id, erro: String(e?.message || e).slice(0, 200) });
      return res.redirect(destino(null, { conexao_erro: "indisponivel", provedor: prov.id }));
    }
  });
}

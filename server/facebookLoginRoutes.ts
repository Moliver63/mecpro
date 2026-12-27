/** Rotas do login com Facebook. Registradas em index.ts depois do Google. */
import type { Express, Request, Response } from "express";
import { PEND_COOKIE, criarPendencia } from "./userIdentities";
import {
  FB_COOKIE, criarStateFacebook, lerStateFacebook, destinoSeguro, redirectUriFacebookLogin,
  urlAutorizacaoFacebook, decidirLoginFacebook, credenciaisLoginFacebook, permissoesLoginFacebook,
} from "./facebookLogin";

export function registrarLoginFacebook(app: Express, deps: {
  db: any; log: any;
}) {
  const { db, log } = deps;
  const appId = () => credenciaisLoginFacebook().appId;
  const appSecret = () => credenciaisLoginFacebook().appSecret;
  const appUrl = () => process.env.APP_URL || "https://www.mecproai.com";
  const cookieOpts = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/api/auth/facebook", maxAge: 10 * 60 * 1000 };

  app.get("/api/auth/facebook", (req: Request, res: Response) => {
    if (!appId() || !appSecret()) return res.redirect("/login?error=oauth_not_configured");
    try {
      const { state, nonce } = criarStateFacebook(destinoSeguro(req.query.redirect, appUrl()));
      res.cookie(FB_COOKIE, nonce, cookieOpts);
      return res.redirect(urlAutorizacaoFacebook(appId(), redirectUriFacebookLogin(), state, permissoesLoginFacebook()));
    } catch {
      return res.redirect("/login?error=oauth_not_configured"); // sem OAUTH_STATE_SECRET: falha fechada
    }
  });

  app.get("/api/auth/facebook/callback", async (req: Request, res: Response) => {
    const falha = (erro: string) => { res.clearCookie(FB_COOKIE, { path: "/api/auth/facebook" }); return res.redirect(`/login?error=${erro}`); };
    try {
      if (typeof req.query.error === "string") return falha("facebook_negado");
      const code = typeof req.query.code === "string" ? req.query.code : "";
      const lido = lerStateFacebook(String(req.query.state ?? ""), (req as any).cookies?.[FB_COOKIE]);
      if (!code || !lido.ok) {
        log.warn("oauth", "Facebook login: state recusado", { motivo: lido.ok ? "sem_code" : lido.motivo });
        return falha("oauth_expired");
      }
      // code -> token (servidor com servidor)
      const t: any = await fetch(
        "https://graph.facebook.com/v20.0/oauth/access_token?" + new URLSearchParams({
          client_id: appId(), client_secret: appSecret(), redirect_uri: redirectUriFacebookLogin(), code,
        }).toString(),
        { signal: AbortSignal.timeout(10000) },
      ).then((r) => r.json()).catch(() => ({}));
      if (!t?.access_token) return falha("oauth_failed");
      const perfil: any = await fetch(
        "https://graph.facebook.com/v20.0/me?" + new URLSearchParams({ fields: "id,name,email", access_token: t.access_token }).toString(),
        { signal: AbortSignal.timeout(10000) },
      ).then((r) => r.json()).catch(() => ({}));

      const decisao = await decidirLoginFacebook(perfil, {
        porIdentidade: (provider, id) => db.getUserByIdentity(provider, id),
        porOpenId: (openId) => db.getUserByOpenId(openId),
        porEmail: (email) => db.getUserByEmailInsensitive(email),
      });
      if (decisao.acao === "recusar") {
        log.warn("oauth", "Facebook login recusado", { motivo: decisao.motivo });
        return falha(decisao.motivo === "sem_email" ? "facebook_sem_email" : "oauth_failed");
      }
      if (decisao.acao === "vincular") {
        // Ja existe conta com esse e-mail: a pessoa prova que e dona entrando pelo metodo original; o vinculo e feito la.
        log.info("oauth", "Facebook: conta existente, aguardando prova de posse para vincular");
        res.clearCookie(FB_COOKIE, { path: "/api/auth/facebook" });
        res.cookie(PEND_COOKIE, criarPendencia({ provider: "facebook", providerId: decisao.providerId, email: decisao.email }), { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 10 * 60 * 1000 });
        return res.redirect("/login?vincular=facebook");
      }
      let userId: number;
      if (decisao.acao === "entrar") {
        userId = decisao.userId;
        await db.touchUserSignIn?.(userId);
      } else {
        const u = await db.createUserFromProvider({ openId: decisao.openId, email: decisao.email, name: decisao.name, loginMethod: "facebook" });
        userId = u.id;
        await db.linkIdentity(userId, "facebook", decisao.providerId, decisao.email).catch(() => {});
      }
      const user = await db.getUserById(userId);
      if (!user) return falha("oauth_failed");

      const { SignJWT } = await import("jose");
      const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
      const token = await new SignJWT({ userId: user.id, role: user.role }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("7d").sign(secret);
      res.clearCookie(FB_COOKIE, { path: "/api/auth/facebook" });
      res.cookie("token", token, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 7 * 24 * 60 * 60 * 1000 });
      log.info("oauth", "Facebook callback — login concluído", { userId: user.id, destino: !!lido.destino });
      return res.redirect(lido.destino || "/dashboard");
    } catch (err: any) {
      log.error("oauth", "Facebook callback error: " + String(err?.message ?? err).slice(0, 120));
      return falha("oauth_failed");
    }
  });
}

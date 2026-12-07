/**
 * facebookLogin.ts — login do usuario com Facebook (OAuth web, sem biblioteca extra).
 *
 * Seguranca:
 *  - state assinado (HMAC, OAUTH_STATE_SECRET, falha fechada) e preso ao navegador por um cookie com o nonce:
 *    quem recebe o link de retorno de outra pessoa nao entra na conta do atacante (login CSRF).
 *  - destino de retorno so path relativo ou URL do proprio dominio.
 *  - openId do Facebook com prefixo "facebook:" (ids numericos do Facebook e do Google nao se confundem).
 *  - NAO vincula por e-mail a uma conta que ja existe: o e-mail do Facebook nao e garantido como verificado
 *    (o Google e). Quem ja tem conta entra pelo metodo original.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { segredoDoStateMeta, META_STATE_VALIDADE_MS } from "./metaOAuth";

type Env = Record<string, string | undefined>;
export const FB_COOKIE = "mp_fb_login";

function assinar(corpo: string, segredo: string) {
  return createHmac("sha256", segredo).update(`fblogin|${corpo}`).digest("hex").slice(0, 32);
}

/** Aceita path relativo ("/x", nunca "//x") ou URL do dominio do app. */
export function destinoSeguro(valor: unknown, appUrl: string): string | undefined {
  const v = typeof valor === "string" ? valor : "";
  if (!v || v.length > 300) return undefined;
  if (v.startsWith("/") && !v.startsWith("//") && !v.includes("\\")) return v;
  if (appUrl && v.startsWith(appUrl.replace(/\/+$/, "") + "/")) return v;
  return undefined;
}

export function criarStateFacebook(destino: string | undefined, agora = Date.now(), segredo = segredoDoStateMeta(), nonce = randomBytes(12).toString("hex")) {
  if (!segredo) throw new Error("OAUTH_STATE_SECRET não configurado no servidor.");
  const dest = Buffer.from(destino ?? "", "utf8").toString("base64url");
  const corpo = `${nonce}.${agora}.${dest}`;
  return { state: `${corpo}.${assinar(corpo, segredo)}`, nonce };
}

export type LeituraStateFb = { ok: true; destino?: string } | { ok: false; motivo: "formato" | "segredo" | "assinatura" | "navegador" | "expirado" };

export function lerStateFacebook(state: string, nonceDoCookie: string | undefined, agora = Date.now(), segredo = segredoDoStateMeta()): LeituraStateFb {
  const m = /^([0-9a-f]{24})\.(\d+)\.([A-Za-z0-9_-]*)\.([0-9a-f]{32})$/.exec(String(state ?? ""));
  if (!m) return { ok: false, motivo: "formato" };
  if (!segredo) return { ok: false, motivo: "segredo" };
  const esperado = Buffer.from(assinar(`${m[1]}.${m[2]}.${m[3]}`, segredo));
  const recebido = Buffer.from(m[4]);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) return { ok: false, motivo: "assinatura" };
  if (!nonceDoCookie || nonceDoCookie !== m[1]) return { ok: false, motivo: "navegador" };
  const idade = agora - Number(m[2]);
  if (idade < 0 || idade > META_STATE_VALIDADE_MS) return { ok: false, motivo: "expirado" };
  const destino = m[3] ? Buffer.from(m[3], "base64url").toString("utf8") : undefined;
  return { ok: true, destino };
}

export function redirectUriFacebookLogin(env: Env = process.env): string {
  if (env.FACEBOOK_LOGIN_REDIRECT_URI) return env.FACEBOOK_LOGIN_REDIRECT_URI;
  return `${String(env.APP_URL || "https://www.mecproai.com").replace(/\/+$/, "")}/api/auth/facebook/callback`;
}

export function urlAutorizacaoFacebook(appId: string, redirectUri: string, state: string): string {
  const p = new URLSearchParams({ client_id: appId, redirect_uri: redirectUri, state, scope: "public_profile,email", response_type: "code" });
  return `https://www.facebook.com/v20.0/dialog/oauth?${p.toString()}`;
}

export type PerfilFacebook = { id: string; name?: string; email?: string };

export type DecisaoLogin =
  | { acao: "entrar"; userId: number }
  | { acao: "criar"; openId: string; email: string; name?: string }
  | { acao: "recusar"; motivo: "sem_email" | "email_ja_cadastrado" | "perfil_invalido" };

/**
 * Decide o que fazer com o perfil. `porOpenId`/`porEmail` sao consultas ao banco (injetadas).
 */
export async function decidirLoginFacebook(
  perfil: PerfilFacebook,
  store: { porOpenId: (openId: string) => Promise<{ id: number } | null>; porEmail: (email: string) => Promise<{ id: number } | null> },
): Promise<DecisaoLogin> {
  if (!perfil?.id || !/^\d+$/.test(String(perfil.id))) return { acao: "recusar", motivo: "perfil_invalido" };
  const openId = `facebook:${perfil.id}`;
  const ja = await store.porOpenId(openId);
  if (ja) return { acao: "entrar", userId: ja.id };
  const email = String(perfil.email ?? "").trim().toLowerCase();
  if (!email || !email.includes("@")) return { acao: "recusar", motivo: "sem_email" };
  if (await store.porEmail(email)) return { acao: "recusar", motivo: "email_ja_cadastrado" };
  return { acao: "criar", openId, email, name: perfil.name };
}

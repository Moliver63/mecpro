/**
 * userIdentities.ts — uma conta MECPro, varios logins (Google, Facebook, depois TikTok).
 *
 * Regra de seguranca: quando o e-mail do provedor ja pertence a uma conta, NAO se entra nela so porque o e-mail
 * bate (o e-mail do Facebook nao e garantido como verificado). A pessoa prova que e a dona entrando pelo metodo
 * original (senha ou Google) dentro de 10 minutos; ai o novo login e vinculado a conta.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { segredoDoStateMeta, META_STATE_VALIDADE_MS } from "./metaOAuth";

export const PEND_COOKIE = "mp_link_pend";

export const USER_IDENTITIES_SQL = `
  CREATE TABLE IF NOT EXISTS user_identities (
    id           SERIAL PRIMARY KEY,
    "userId"     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider     VARCHAR(32) NOT NULL,
    "providerId" VARCHAR(128) NOT NULL,
    email        VARCHAR(320),
    "createdAt"  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (provider, "providerId")
  );
  CREATE INDEX IF NOT EXISTS user_identities_user_idx ON user_identities ("userId");
`;

export type Pendencia = { provider: string; providerId: string; email: string };

function assinar(corpo: string, segredo: string) {
  return createHmac("sha256", segredo).update(`vinculo|${corpo}`).digest("hex").slice(0, 32);
}

export function criarPendencia(p: Pendencia, agora = Date.now(), segredo = segredoDoStateMeta()): string {
  if (!segredo) throw new Error("OAUTH_STATE_SECRET não configurado no servidor.");
  const corpo = Buffer.from(JSON.stringify({ ...p, ts: agora }), "utf8").toString("base64url");
  return `${corpo}.${assinar(corpo, segredo)}`;
}

export function lerPendencia(valor: unknown, agora = Date.now(), segredo = segredoDoStateMeta()): Pendencia | null {
  const m = /^([A-Za-z0-9_-]+)\.([0-9a-f]{32})$/.exec(String(valor ?? ""));
  if (!m || !segredo) return null;
  const esperado = Buffer.from(assinar(m[1], segredo));
  const recebido = Buffer.from(m[2]);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) return null;
  try {
    const o = JSON.parse(Buffer.from(m[1], "base64url").toString("utf8"));
    const idade = agora - Number(o.ts);
    if (idade < 0 || idade > META_STATE_VALIDADE_MS) return null;
    if (!o.provider || !o.providerId || !o.email) return null;
    return { provider: String(o.provider), providerId: String(o.providerId), email: String(o.email).toLowerCase() };
  } catch { return null; }
}

/** A pendencia so vale para a conta cujo e-mail e o mesmo. */
export function pendenciaServePara(pend: Pendencia | null, user: { email?: string | null } | null | undefined): boolean {
  return !!pend && !!user?.email && String(user.email).trim().toLowerCase() === pend.email;
}

/**
 * Vincula a identidade pendente ao usuario que acabou de provar a posse da conta (senha ou Google).
 * `gravar` devolve true se vinculou; false se a identidade ja pertence a OUTRA conta (nao reassocia).
 */
export async function vincularPendencia(
  valorCookie: unknown,
  user: { id: number; email?: string | null },
  gravar: (userId: number, p: Pendencia) => Promise<boolean>,
  agora = Date.now(),
  segredo = segredoDoStateMeta(),
): Promise<{ vinculou: boolean; provider?: string }> {
  const pend = lerPendencia(valorCookie, agora, segredo);
  if (!pendenciaServePara(pend, user)) return { vinculou: false };
  const ok = await gravar(user.id, pend!);
  return ok ? { vinculou: true, provider: pend!.provider } : { vinculou: false };
}

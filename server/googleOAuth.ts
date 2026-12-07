/**
 * googleOAuth.ts — state do login Google Ads: assinado, do usuario E do projeto onde a conexao comecou,
 * valido por 10 min, uso unico (mesma tabela oauth_state_used do PR A). Sem OAUTH_STATE_SECRET nao existe state valido.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { META_STATE_VALIDADE_MS, segredoDoStateMeta } from "./metaOAuth";

const PROVEDOR = "google";

function assinar(base: string, segredo: string): string {
  return createHmac("sha256", segredo).update(`${PROVEDOR}|${base}`).digest("hex").slice(0, 32);
}

export function criarStateGoogle(userId: number, projectId: number, agora = Date.now(), segredo = segredoDoStateMeta(), nonce = randomBytes(12).toString("hex")): string {
  if (!segredo) throw new Error("OAUTH_STATE_SECRET não configurado no servidor.");
  const base = `${PROVEDOR}_${userId}_${projectId}_${agora}_${nonce}`;
  return `${base}_${assinar(base, segredo)}`;
}

export type LeituraStateGoogle =
  | { ok: true; hash: string; projectId: number }
  | { ok: false; motivo: "formato" | "segredo" | "usuario" | "assinatura" | "expirado" };

export function lerStateGoogle(state: string, userId: number, agora = Date.now(), segredo = segredoDoStateMeta()): LeituraStateGoogle {
  const m = /^(google_(\d+)_(\d+)_(\d+)_([0-9a-f]{24}))_([0-9a-f]{32})$/.exec(String(state ?? ""));
  if (!m) return { ok: false, motivo: "formato" };
  if (!segredo) return { ok: false, motivo: "segredo" };
  const esperado = Buffer.from(assinar(m[1], segredo));
  const recebido = Buffer.from(m[6]);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) return { ok: false, motivo: "assinatura" };
  if (Number(m[2]) !== userId) return { ok: false, motivo: "usuario" };
  const idade = agora - Number(m[4]);
  if (idade < 0 || idade > META_STATE_VALIDADE_MS) return { ok: false, motivo: "expirado" };
  return { ok: true, projectId: Number(m[3]), hash: createHmac("sha256", segredo).update(`uso|${m[1]}`).digest("hex") };
}

/** redirect_uri do Google definido no servidor (o navegador nao envia). */
export function redirectUriGoogle(env: Record<string, string | undefined> = process.env): string {
  if (env.GOOGLE_ADS_REDIRECT_URI) return env.GOOGLE_ADS_REDIRECT_URI;
  const base = String(env.APP_URL || "https://www.mecproai.com").replace(/\/+$/, "");
  return `${base}/auth/google/callback`;
}

/** Tabela de vinculo conta Google Ads ↔ projeto (aditiva). */
export const GOOGLE_PROJECT_ACCOUNTS_SQL = `
  CREATE TABLE IF NOT EXISTS google_project_accounts (
    id                SERIAL PRIMARY KEY,
    "projectId"       INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    "userId"          INTEGER NOT NULL,
    "customerId"      VARCHAR(10) NOT NULL,
    "customerName"    VARCHAR(255),
    "loginCustomerId" VARCHAR(10),
    "createdAt"       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt"       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE ("projectId")
  );
  CREATE INDEX IF NOT EXISTS google_project_accounts_user_idx ON google_project_accounts ("userId");
`;

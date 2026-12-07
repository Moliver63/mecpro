/**
 * metaOAuth.ts — peças do login OAuth da Meta que precisam ser puras e testáveis.
 *
 * Correção de segurança (spec docs/specs/2026-12-07-conexao-por-autorizacao.md, PR A):
 *  - o state agora é assinado (HMAC), amarrado ao usuário e ao provedor, vale 10 minutos e só pode
 *    ser usado uma vez. Antes era um JSON em base64, sem assinatura e nunca validado no retorno,
 *    o que permitia ligar a conta Meta de outra pessoa ao usuário logado (login CSRF).
 *  - o redirect_uri vem da configuração do servidor, nunca do navegador.
 *  - a validade do token vem do que a Meta informa; nunca se inventa prazo.
 *
 * Falha fechada: sem OAUTH_STATE_SECRET não existe state válido (sem fallback para JWT_SECRET).
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const META_STATE_VALIDADE_MS = 10 * 60 * 1000;
const PROVEDOR = "meta";

type Env = Record<string, string | undefined>;

export function segredoDoStateMeta(env: Env = process.env): string {
  return env.OAUTH_STATE_SECRET || "";
}

function assinar(base: string, segredo: string): string {
  // O provedor entra na assinatura: um state de outro provedor nunca vale aqui, mesmo com o mesmo segredo.
  return createHmac("sha256", segredo).update(`${PROVEDOR}|${base}`).digest("hex").slice(0, 32);
}

export function criarStateMeta(
  userId: number,
  agora = Date.now(),
  segredo = segredoDoStateMeta(),
  nonce = randomBytes(12).toString("hex"),
): string {
  if (!segredo) throw new Error("OAUTH_STATE_SECRET não configurado no servidor.");
  const base = `${PROVEDOR}_${userId}_${agora}_${nonce}`;
  return `${base}_${assinar(base, segredo)}`;
}

export type LeituraState = { ok: true; hash: string } | { ok: false; motivo: "formato" | "segredo" | "usuario" | "assinatura" | "expirado" };

/** Confere assinatura, usuário e prazo. NÃO consome o state: use consumirStateMeta depois. */
export function lerStateMeta(
  state: string,
  userId: number,
  agora = Date.now(),
  segredo = segredoDoStateMeta(),
): LeituraState {
  const m = /^(meta_(\d+)_(\d+)_([0-9a-f]{24}))_([0-9a-f]{32})$/.exec(String(state ?? ""));
  if (!m) return { ok: false, motivo: "formato" };
  if (!segredo) return { ok: false, motivo: "segredo" };
  const esperado = Buffer.from(assinar(m[1], segredo));
  const recebido = Buffer.from(m[5]);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) return { ok: false, motivo: "assinatura" };
  if (Number(m[2]) !== userId) return { ok: false, motivo: "usuario" };
  const idade = agora - Number(m[3]);
  if (idade < 0 || idade > META_STATE_VALIDADE_MS) return { ok: false, motivo: "expirado" };
  return { ok: true, hash: createHmac("sha256", segredo).update(`uso|${m[1]}`).digest("hex") };
}

/**
 * Consome o state uma única vez. `registrar` devolve true se gravou agora (primeiro uso) e false se
 * o hash já existia (reuso). Em produção é um INSERT ... ON CONFLICT DO NOTHING, atômico no banco.
 */
export async function consumirStateMeta(hash: string, registrar: (hash: string) => Promise<boolean>): Promise<boolean> {
  return registrar(hash);
}

export const OAUTH_STATE_USADO_SQL = `
  CREATE TABLE IF NOT EXISTS oauth_state_used (
    hash      VARCHAR(64) PRIMARY KEY,
    "usedAt"  TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS oauth_state_used_usedat_idx ON oauth_state_used ("usedAt");
`;

/** Remove registros mais antigos que o dobro da validade do state (não podem mais ser reutilizados). */
export const OAUTH_STATE_LIMPEZA_SQL = `DELETE FROM oauth_state_used WHERE "usedAt" < NOW() - INTERVAL '30 minutes'`;

export const OAUTH_STATE_REGISTRAR_SQL = `INSERT INTO oauth_state_used (hash) VALUES ($1) ON CONFLICT (hash) DO NOTHING RETURNING hash`;

/** Endereço de retorno fixo no servidor. META_OAUTH_REDIRECT_URI manda; senão APP_URL + /auth/meta/callback. */
export function redirectUriMeta(env: Env = process.env): string {
  const explicito = (env.META_OAUTH_REDIRECT_URI || "").trim();
  if (explicito) return explicito;
  const base = (env.APP_URL || "https://www.mecproai.com").replace(/\/+$/, "");
  return `${base}/auth/meta/callback`;
}

/** Origens aceitas para a mensagem do popup: a do retorno e a variante com/sem "www". */
export function origensPermitidasMeta(redirectUri: string): string[] {
  let u: URL;
  try { u = new URL(redirectUri); } catch { return []; }
  const host = u.hostname;
  const outro = host.startsWith("www.") ? host.slice(4) : `www.${host}`;
  const porta = u.port ? `:${u.port}` : "";
  const base = `${u.protocol}//${host}${porta}`;
  // localhost e IPs não têm variante www.
  if (host === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return [base];
  return [base, `${u.protocol}//${outro}${porta}`];
}

/**
 * Validade do token: usa o que a Meta informou. `expires_in` > 0 vale; senão, `expires_at` do
 * debug_token (0 = não expira = null). Sem informação nenhuma, null: nunca se inventa prazo (regra 12).
 */
export function validadeDoTokenMeta(expiresIn: unknown, debugExpiresAt: unknown, agora = Date.now()): Date | null {
  if (typeof expiresIn === "number" && Number.isFinite(expiresIn) && expiresIn > 0) return new Date(agora + expiresIn * 1000);
  if (typeof debugExpiresAt === "number" && Number.isFinite(debugExpiresAt) && debugExpiresAt > 0) return new Date(debugExpiresAt * 1000);
  return null;
}

/** Prefixo de token para log: no máximo 10 caracteres. */
export function prefixoDeToken(token: string | null | undefined): string {
  return String(token ?? "").slice(0, 10);
}

/**
 * cifra.ts — token de conexão cifrado com AES-256-GCM.
 *
 * Spec: docs/specs/2026-12-07-conexao-por-autorizacao.md (PR B, "Criptografia").
 *  - Chave só no servidor: CONNECTION_ENC_KEY (32 bytes em base64 ou 64 caracteres hex).
 *  - keyId por registro: CONNECTION_ENC_KEY_ID (padrão "k1"). Para girar a chave, a antiga fica em
 *    CONNECTION_ENC_KEY_<ID_ANTIGO> e continua decifrando os registros que a usam.
 *  - AAD amarra o ciphertext ao lugar onde foi gravado: copiado para outra linha, não decifra.
 *  - Chave ausente ou inválida: não cifra nem decifra (falha fechada). Nunca cai no token legado.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

type Env = Record<string, string | undefined>;

function lerChave(valor: string | undefined): Buffer | null {
  const v = String(valor ?? "").trim();
  if (!v) return null;
  if (/^[0-9a-fA-F]{64}$/.test(v)) return Buffer.from(v, "hex");
  try {
    const b = Buffer.from(v, "base64");
    return b.length === 32 ? b : null;
  } catch {
    return null;
  }
}

function idValido(id: string): boolean {
  return /^[A-Za-z0-9]{1,16}$/.test(id);
}

/** Id da chave usada para cifrar agora. */
export function idChaveAtual(env: Env = process.env): string {
  const id = String(env.CONNECTION_ENC_KEY_ID || "k1").trim();
  return idValido(id) ? id : "";
}

/** Chave por id: a atual em CONNECTION_ENC_KEY, as antigas em CONNECTION_ENC_KEY_<ID>. */
export function chavePorId(keyId: string, env: Env = process.env): Buffer | null {
  if (!idValido(keyId)) return null;
  if (keyId === idChaveAtual(env)) return lerChave(env.CONNECTION_ENC_KEY);
  return lerChave(env[`CONNECTION_ENC_KEY_${keyId}`]);
}

/** true quando dá para cifrar novas conexões. */
export function cifraDisponivel(env: Env = process.env): boolean {
  const id = idChaveAtual(env);
  return !!id && !!chavePorId(id, env);
}

export function aadDaConexao(partes: Array<string | number>): string {
  return partes.map((p) => String(p)).join("|");
}

export interface TokenCifrado { tokenEnc: string; keyId: string }

export function cifrarToken(token: string, aad: string, env: Env = process.env): TokenCifrado {
  const keyId = idChaveAtual(env);
  const chave = keyId ? chavePorId(keyId, env) : null;
  if (!chave) throw new Error("CONNECTION_ENC_KEY ausente ou inválida.");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chave, iv);
  c.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([c.update(token, "utf8"), c.final()]);
  const tag = c.getAuthTag();
  return { keyId, tokenEnc: `v1.${iv.toString("base64")}.${tag.toString("base64")}.${ct.toString("base64")}` };
}

/** Devolve o token ou null (chave ausente, formato inválido, AAD diferente, dado adulterado). */
export function decifrarToken(tokenEnc: string | null | undefined, keyId: string | null | undefined, aad: string, env: Env = process.env): string | null {
  const partes = String(tokenEnc ?? "").split(".");
  if (partes.length !== 4 || partes[0] !== "v1") return null;
  const chave = chavePorId(String(keyId ?? ""), env);
  if (!chave) return null;
  try {
    const tag = Buffer.from(partes[2], "base64");
    if (tag.length !== 16) return null; // tag truncada enfraquece a autenticação
    const d = createDecipheriv("aes-256-gcm", chave, Buffer.from(partes[1], "base64"), { authTagLength: 16 });
    d.setAAD(Buffer.from(aad, "utf8"));
    d.setAuthTag(tag);
    return Buffer.concat([d.update(Buffer.from(partes[3], "base64")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

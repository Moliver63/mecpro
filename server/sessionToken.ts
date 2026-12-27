/**
 * Token de sessao do login: emissao e leitura num lugar so.
 *
 * Login por senha, Google e Facebook emitem o MESMO formato: JWT HS256 com `userId` (e `role` quando a
 * origem tem), `iat` e validade de 7 dias. Nunca `sub`. Os testes de rota usam este mesmo emissor para
 * montar o token (nunca um token escrito a mao), de modo que o formato que o teste exercita e o que o
 * login emite de verdade. Ver docs/TESTES_DE_ROTA.md.
 */
import { SignJWT, jwtVerify } from "jose";
import { userIdDoPayload } from "./sessionUserId";

export const VALIDADE_DO_TOKEN_S = 7 * 24 * 60 * 60;

export async function emitirTokenDeLogin(
  usuario: { id: number; role?: string | null },
  segredo: string,
  opts: { agoraS?: number } = {},
): Promise<string> {
  const iat = opts.agoraS ?? Math.floor(Date.now() / 1000);
  const claims: Record<string, unknown> = { userId: usuario.id };
  if (usuario.role) claims.role = usuario.role;
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(iat)
    .setExpirationTime(iat + VALIDADE_DO_TOKEN_S)
    .sign(new TextEncoder().encode(segredo));
}

export type TokenLido = { userId: number; role: string | null; iat: number | null };

/** Assinatura e validade conferidas. Nunca lanca: devolve null para qualquer problema. */
export async function lerTokenDeLogin(token: string | undefined | null, segredo: string, opts: { agoraS?: number } = {}): Promise<TokenLido | null> {
  if (!token || !segredo) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(segredo), {
      algorithms: ["HS256"],
      ...(opts.agoraS !== undefined ? { currentDate: new Date(opts.agoraS * 1000) } : {}),
    });
    const userId = userIdDoPayload(payload);
    if (!userId) return null;
    return { userId, role: typeof payload.role === "string" ? payload.role : null, iat: typeof payload.iat === "number" ? payload.iat : null };
  } catch { return null; }
}

/** Do cookie ao usuario: o que o createContext do tRPC faz em toda requisicao. */
export async function usuarioDaSessao<U>(
  token: string | undefined | null,
  deps: { segredo: string; buscarUsuario: (id: number) => Promise<U | null | undefined>; agoraS?: number },
): Promise<{ user: U | null; sessionIat: number | null }> {
  const lido = await lerTokenDeLogin(token, deps.segredo, { agoraS: deps.agoraS });
  if (!lido) return { user: null, sessionIat: null };
  try {
    const user = (await deps.buscarUsuario(lido.userId)) ?? null;
    return { user, sessionIat: user ? lido.iat : null };
  } catch { return { user: null, sessionIat: null }; }
}

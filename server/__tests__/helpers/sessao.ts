/**
 * Sessao de teste: o usuario do teste de rota vem de um token emitido pelo MESMO emissor do login
 * (server/sessionToken.ts) e lido pelo MESMO leitor que o createContext usa. Nunca monte token a mao.
 * Ver docs/TESTES_DE_ROTA.md.
 */
import { emitirTokenDeLogin, usuarioDaSessao } from "../../sessionToken";

export const SEGREDO_DE_TESTE = "segredo-so-de-teste-0123456789abcdef0123456789";

type Quem = { id: number; role?: string | null };

export async function tokenDeLoginDe(quem: Quem, opts: { segredo?: string; agoraS?: number } = {}): Promise<string> {
  return emitirTokenDeLogin({ id: quem.id, role: quem.role }, opts.segredo ?? SEGREDO_DE_TESTE, { agoraS: opts.agoraS });
}

/** Contexto do tRPC (user, sessionIat) como o createContext o monta a partir do cookie `token`. */
export async function contextoPorLogin<U extends Quem>(quem: U, diretorio: U[], opts: { agoraS?: number } = {}): Promise<{ user: U; sessionIat: number | null }> {
  const token = await tokenDeLoginDe(quem, opts);
  const r = await usuarioDaSessao(token, { segredo: SEGREDO_DE_TESTE, buscarUsuario: async (id) => diretorio.find((u) => u.id === id) ?? null, agoraS: opts.agoraS });
  if (!r.user) throw new Error("o token de login nao resolveu o usuario");
  return { user: r.user, sessionIat: r.sessionIat };
}

export async function usuarioPorLogin<U extends Quem>(quem: U, diretorio: U[]): Promise<U> {
  return (await contextoPorLogin(quem, diretorio)).user;
}

/** Sem cookie: o que o createContext devolve para quem nao esta logado. */
export async function contextoSemLogin(): Promise<{ user: null; sessionIat: null }> {
  const r = await usuarioDaSessao(undefined, { segredo: SEGREDO_DE_TESTE, buscarUsuario: async () => null });
  return { user: r.user as null, sessionIat: r.sessionIat as null };
}

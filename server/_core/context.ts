import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { ENV } from "./env";
import { getUserById } from "../db";
import { usuarioDaSessao } from "../sessionToken";

export async function createContext({ req, res }: CreateExpressContextOptions) {
  // sessionIat (segundos) so existe em sessoes novas (setIssuedAt). Ver server/sessionToken.ts.
  const { user, sessionIat } = await usuarioDaSessao(req.cookies?.token, { segredo: ENV.JWT_SECRET, buscarUsuario: getUserById });
  return { req, res, user, sessionIat };
}

export type Context = Awaited<ReturnType<typeof createContext>>;

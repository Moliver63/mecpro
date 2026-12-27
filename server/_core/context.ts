import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { jwtVerify } from "jose";
import { ENV } from "./env";
import { getUserById } from "../db";

export async function createContext({ req, res }: CreateExpressContextOptions) {
  let user = null;
  let sessionIat: number | null = null; // segundos; so existe em sessoes novas (setIssuedAt)
  try {
    const token = req.cookies?.token;
    if (token) {
      const secret = new TextEncoder().encode(ENV.JWT_SECRET);
      const { payload } = await jwtVerify(token, secret);
      user = await getUserById(payload.userId as number);
      sessionIat = typeof payload.iat === "number" ? payload.iat : null;
    }
  } catch {}
  return { req, res, user, sessionIat };
}

export type Context = Awaited<ReturnType<typeof createContext>>;

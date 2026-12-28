/**
 * Id do usuario a partir do payload do JWT de sessao.
 *
 * Todo JWT emitido hoje (login por senha, Google, Facebook) leva `userId`, nunca `sub`. Tres endpoints
 * do index.ts liam `payload.sub` e por isso respondiam sempre vazio. Aceita os dois, nessa ordem.
 */
export function userIdDoPayload(payload: unknown): number | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  for (const bruto of [p.userId, p.sub]) {
    const n = typeof bruto === "number" ? bruto : typeof bruto === "string" && /^\d+$/.test(bruto) ? Number(bruto) : NaN;
    if (Number.isSafeInteger(n) && n > 0) return n;
  }
  return null;
}

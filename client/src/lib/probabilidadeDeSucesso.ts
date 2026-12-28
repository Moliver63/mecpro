/** Probabilidade valida (0 a 100) ou null. Auditoria 28/12: "Previsão de sucesso: %" aparecia sem numero. */
export function probabilidadeDeSucesso(v: unknown): number | null {
  const n = typeof v === "string" ? (v.trim() ? Number(v.replace(",", ".")) : NaN) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : null;
}

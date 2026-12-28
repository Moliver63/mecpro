/**
 * Leads/mes e ROI estimados (auditoria 28/12, campanha 837).
 * Bug: a tela fazia `texto.replace(/\D/g, "")` no texto da IA ("20 a 150 leads com R$ 3.000 em 30 dias") e juntava
 * TODOS os digitos num numero so (20150030150075 leads, ROI 6716676716691.7x). Aqui o numero e lido pelo contexto
 * ("N leads", "N a M leads"), e o que ficar fora de faixa plausivel vira "sem estimativa", nunca um numero absurdo.
 */
export const LEADS_MAX_PLAUSIVEL = 100_000;
export const ROI_MAX_PLAUSIVEL = 200; // 200x o investimento no mes ja e irreal para estimativa de anuncio

const NUM = String.raw`\d{1,3}(?:\.\d{3})+|\d+`;
const sem = (s: string) => parseInt(s.replace(/\./g, ""), 10);

/** Leads/mes a partir do texto ou numero gravado. Faixa "20 a 150 leads" = ponto medio. null quando nao ha leitura segura. */
export function leadsDoTexto(valor: string | number | null | undefined): number | null {
  if (typeof valor === "number") return Number.isFinite(valor) && valor > 0 && valor <= LEADS_MAX_PLAUSIVEL ? Math.round(valor) : null;
  const t = String(valor ?? "");
  const faixa = new RegExp(`(${NUM})\\s*(?:a|-|–|até|ate)\\s*(${NUM})\\s*leads?`, "i").exec(t);
  const unico = new RegExp(`(${NUM})\\s*leads?`, "i").exec(t);
  let n: number | null = null;
  if (faixa) n = Math.round((sem(faixa[1]) + sem(faixa[2])) / 2);
  else if (unico) n = sem(unico[1]);
  else if (/^\s*\d[\d.]*\s*$/.test(t)) n = sem(t.trim());
  return n != null && n > 0 && n <= LEADS_MAX_PLAUSIVEL ? n : null;
}

export function formatarInteiro(n: number): string { return Math.round(n).toLocaleString("pt-BR"); }
export function formatarReaisInteiros(n: number): string { return `R$ ${formatarInteiro(n)}`; }

/** Multiplicador de ROI em texto pt-BR ("2,5x" ou "45%"), ou null quando fora da faixa plausivel. */
export function roiEmTexto(multiplicador: number): string | null {
  if (!Number.isFinite(multiplicador) || multiplicador < 0 || multiplicador > ROI_MAX_PLAUSIVEL) return null;
  return multiplicador >= 1
    ? `${multiplicador.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}x`
    : `${Math.round(multiplicador * 100)}%`;
}

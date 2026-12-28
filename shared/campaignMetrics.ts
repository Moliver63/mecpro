/**
 * Metricas estimadas da campanha: UMA fonte para toda a tela de resultado (item P1-5, 27/12).
 * O Resumo Executivo lia `cpl_estimado`/`ctr`/`leads_per_month` enquanto "Metricas estimadas" lia
 * `estimatedCPL`/`estimatedCTR`/`leadsPerMonth`; como o gerador grava so o segundo grupo, os cartoes
 * do Resumo ficavam em "—". Aqui ficam os nomes aceitos (o primeiro e o canonico) e a leitura do numero.
 */
export type ChaveDeMetrica = "cpc" | "cpl" | "cpm" | "ctr" | "roas" | "breakEvenRoas" | "cpa" | "leads";

const ALIASES: Record<ChaveDeMetrica, string[]> = {
  cpc: ["estimatedCPC", "cpc", "cpc_estimado"],
  cpl: ["estimatedCPL", "cpl_estimado", "cpl"],
  cpm: ["estimatedCPM", "cpm", "cpm_estimado"],
  ctr: ["estimatedCTR", "ctr", "ctr_estimado"],
  roas: ["expectedROAS", "estimatedROAS", "roas"],
  breakEvenRoas: ["breakEvenROAS", "break_even_roas"],
  cpa: ["estimatedCPA", "cpa_estimado", "cpa"],
  leads: ["leadsPerMonth", "estimatedLeads", "leads_per_month", "leads_estimados"],
};

export const ROTULO_DA_METRICA: Record<ChaveDeMetrica, string> = {
  cpc: "CPC", cpl: "CPL", cpm: "CPM", ctr: "CTR", roas: "ROAS", breakEvenRoas: "Break-even", cpa: "CPA", leads: "Leads/mês",
};

/** Valor como o gerador gravou (texto como "R$ 120,00" ou numero), ou null quando nao ha. */
export function metricaBruta(metrics: unknown, chave: ChaveDeMetrica): string | number | null {
  if (!metrics || typeof metrics !== "object") return null;
  const m = metrics as Record<string, unknown>;
  for (const nome of ALIASES[chave]) {
    const v = m[nome];
    if ((typeof v === "string" && v.trim()) || (typeof v === "number" && Number.isFinite(v))) return v;
  }
  return null;
}

/** Primeiro numero do texto, em formato brasileiro ("R$ 1.200,50" = 1200.5; "1,20%" = 1.2; "12 leads/mes" = 12). */
export function numeroDaMetrica(valor: string | number | null | undefined): number | null {
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  const m = String(valor ?? "").match(/\d[\d.]*(?:,\d+)?|\d+(?:\.\d+)?/);
  if (!m) return null;
  const t = m[0];
  const n = t.includes(",") ? parseFloat(t.replace(/\./g, "").replace(",", ".")) : /^\d{1,3}(\.\d{3})+$/.test(t) ? parseFloat(t.replace(/\./g, "")) : parseFloat(t);
  return Number.isFinite(n) ? n : null;
}

/** Mesmo valor bruto, sempre como texto (para as funcoes de diagnostico que recebem string). */
export function metricaTexto(metrics: unknown, chave: ChaveDeMetrica): string | null {
  const v = metricaBruta(metrics, chave);
  return v == null ? null : String(v);
}

export function metricaNumerica(metrics: unknown, chave: ChaveDeMetrica): number | null {
  return numeroDaMetrica(metricaBruta(metrics, chave));
}

export interface CartaoDeMetrica { texto: string; numero: number | null; bruto: string | number | null }

/** Texto do cartao do Resumo Executivo, derivado do mesmo valor da secao "Metricas estimadas". */
export function cartaoDoResumo(metrics: unknown, chave: "cpl" | "ctr" | "leads"): CartaoDeMetrica {
  const bruto = metricaBruta(metrics, chave);
  const numero = numeroDaMetrica(bruto);
  if (numero == null) return { texto: "—", numero: null, bruto };
  if (chave === "cpl") return { texto: `R$ ${numero.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, numero, bruto };
  if (chave === "ctr") return { texto: `${numero.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`, numero, bruto };
  return { texto: String(Math.round(numero)), numero, bruto };
}

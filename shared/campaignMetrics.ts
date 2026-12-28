/**
 * Metricas estimadas da campanha: UMA fonte para toda a tela de resultado (item P1-5, 27/12).
 * O Resumo Executivo lia `cpl_estimado`/`ctr`/`leads_per_month` enquanto "Metricas estimadas" lia
 * `estimatedCPL`/`estimatedCTR`/`leadsPerMonth`; como o gerador grava so o segundo grupo, os cartoes
 * do Resumo ficavam em "—". Aqui ficam os nomes aceitos (o primeiro e o canonico) e a leitura do numero.
 */
import { leadsDoTexto, formatarInteiro } from "./roiEstimado";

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

/**
 * Leads/mes da campanha: UMA leitura para o Resumo, a projecao de ROI e o plano semanal (quarta auditoria, 28/12:
 * a 838 mostrava 16, 17 e "60+" porque cada lugar lia de um jeito). Usa a mesma regra de `leadsDoTexto`, percorrendo os
 * nomes aceitos em ordem; null quando nenhum tem leitura segura.
 */
export function leadsDaCampanha(metrics: unknown): number | null {
  if (!metrics || typeof metrics !== "object") return null;
  const m = metrics as Record<string, unknown>;
  for (const nome of ALIASES.leads) {
    const v = m[nome];
    if (typeof v !== "string" && typeof v !== "number") continue;
    const n = leadsDoTexto(v);
    if (n != null) return n;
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
  if (chave === "leads") {
    const leads = leadsDaCampanha(metrics);
    return leads == null ? { texto: "—", numero: null, bruto } : { texto: formatarInteiro(leads), numero: leads, bruto: leads };
  }
  let numero = numeroDaMetrica(bruto);
  if (numero == null && chave === "ctr") numero = ctrDerivado(metrics);
  if (numero == null) return { texto: "—", numero: null, bruto };
  if (chave === "cpl") return { texto: `R$ ${numero.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, numero, bruto };
  if (chave === "ctr") return { texto: `${numero.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`, numero, bruto };
  return { texto: String(Math.round(numero)), numero, bruto };
}

/**
 * Faixas plausiveis das metricas ESTIMADAS (auditoria 28/12, campanha 837: CPC R$ 211,74 com CPL R$ 75).
 * Fora da faixa, ou com CPC maior que o CPL (um lead exige ao menos um clique), o valor NAO e mostrado:
 * a tela cai em "—" e a campanha ganha um aviso, em vez de exibir um numero que o cliente nao deveria acreditar.
 */
export const FAIXA_PLAUSIVEL = {
  cpc: { min: 0.05, max: 30 },     // R$
  cpl: { min: 0.5, max: 2000 },    // R$
  cpm: { min: 1, max: 300 },       // R$
  ctr: { min: 0.1, max: 25 },      // %
} as const;

export interface MetricasSaneadas { metrics: any; avisos: string[] }

/** Copia de `metrics` sem os valores implausiveis, e a lista de avisos (texto fixo, sem dado cru). */
export function sanearMetricas(metrics: unknown): MetricasSaneadas {
  if (!metrics || typeof metrics !== "object") return { metrics: (metrics as any) ?? null, avisos: [] };
  const copia: Record<string, unknown> = { ...(metrics as Record<string, unknown>) };
  const avisos: string[] = [];
  const remover = (chave: ChaveDeMetrica) => { for (const n of ALIASES[chave]) delete copia[n]; };
  for (const chave of ["cpc", "cpl", "cpm", "ctr"] as const) {
    const n = metricaNumerica(copia, chave);
    if (n == null) continue;
    const f = FAIXA_PLAUSIVEL[chave];
    if (n < f.min || n > f.max) { remover(chave); avisos.push(`${ROTULO_DA_METRICA[chave]} estimado fora da faixa plausível e não exibido.`); }
  }
  const cpc = metricaNumerica(copia, "cpc"), cpl = metricaNumerica(copia, "cpl");
  if (cpc != null && cpl != null && cpc > cpl) {
    remover("cpc"); remover("cpl");
    avisos.push("CPC maior que o CPL é impossível (todo lead exige um clique); CPC e CPL estimados não exibidos.");
  }
  return { metrics: copia, avisos };
}

/**
 * Exemplo do glossario sem o que o cliente nao deveria acreditar (quarta auditoria, 28/12): "CPC Ex: R$ 212,20
 * (histórico real)", "CTR Ex: 58,07%", "CPM Ex: R$ 0,00". O texto vem do modelo; o numero passa pela mesma faixa
 * plausivel das metricas, e a afirmacao "histórico real" (nao verificavel aqui) sai. Devolve null quando nao sobra exemplo.
 */
export function exemploDoGlossario(termo: unknown, exemplo: unknown): string | null {
  if (typeof exemplo !== "string") return null;
  const limpo = exemplo.replace(/\(?\s*hist[óo]rico\s+real\s*\)?/gi, "").replace(/\s+/g, " ").replace(/[\s,;:-]+$/, "").trim();
  if (!limpo) return null;
  const chave = (["cpc", "cpl", "cpm", "ctr"] as const).find((c) => new RegExp(`\\b${c}\\b`, "i").test(String(termo ?? "")));
  if (!chave) return limpo;
  const achado = limpo.match(/\d[\d.]*(?:,\d+)?|\d+(?:\.\d+)?/);
  if (!achado) return limpo;
  const n = numeroDaMetrica(achado[0]);
  if (n == null) return limpo;
  const f = FAIXA_PLAUSIVEL[chave];
  return n < f.min || n > f.max ? null : limpo;
}

/** Ajusta o KPI de leads do plano semanal ("leads mensais: 60") para o mesmo numero da campanha. */
export function kpiComLeadsDaCampanha(kpi: unknown, leads: number | null): string {
  const t = String(kpi ?? "");
  if (leads == null) return t;
  return t.replace(/(leads\s+mensais:\s*)\d[\d.]*\+?/i, `$1${formatarInteiro(leads)}`);
}

/**
 * CTR que falta (838: cartao em "—") a partir de CPM e CPC da mesma campanha: CTR(%) = CPM / (10 x CPC).
 * Conta direta, sem chute; so vale com as duas metricas presentes, plausiveis e o resultado dentro da faixa.
 */
export function ctrDerivado(metrics: unknown): number | null {
  const cpm = metricaNumerica(metrics, "cpm"), cpc = metricaNumerica(metrics, "cpc");
  if (cpm == null || cpc == null || cpc <= 0) return null;
  if (cpm < FAIXA_PLAUSIVEL.cpm.min || cpm > FAIXA_PLAUSIVEL.cpm.max || cpc < FAIXA_PLAUSIVEL.cpc.min || cpc > FAIXA_PLAUSIVEL.cpc.max) return null;
  const ctr = cpm / (10 * cpc);
  return ctr >= FAIXA_PLAUSIVEL.ctr.min && ctr <= FAIXA_PLAUSIVEL.ctr.max ? Math.round(ctr * 100) / 100 : null;
}

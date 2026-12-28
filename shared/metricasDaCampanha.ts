/**
 * Numeros estimados da campanha de UMA fonte so (lote TikTok 840, 28/12).
 *
 * Achados na 840: CPC R$ 5,75 com CPM R$ 29 e CTR 1,5% (a conta CPM / (10 x CTR) da R$ 1,93); CPL R$ 97,50 no resumo
 * e R$ 100,00 na projecao; plano semanal que nao fechava no orcamento; benchmark do Meta usado no TikTok.
 *
 * Regra: CPM e CTR vem do benchmark da PLATAFORMA; CPC = CPM / (10 x CTR); CPL = orcamento / leads e a mesma
 * string no resumo e na projecao; o plano semanal soma exatamente o orcamento. Sao premissas de mercado,
 * nao promessa de resultado.
 */
import type { NicheBenchmarkEntry } from "./nicheBenchmarks";
import { numeroDaMetrica } from "./campaignMetrics";

export type Faixa = [number, number];

/**
 * TikTok com benchmark proprio. Fontes consultadas em 28/12/2026 (valores em dolar, mercado americano e global,
 * por isso entram so como RAZAO contra o Meta, nao como valor em reais):
 *  - CPM: mediana do TikTok de US$ 4,08 a US$ 9,16 contra US$ 14,19 do Meta (Triple Whale, WebFX, Influee): 0,3 a 0,65 do Meta.
 *  - CTR de imoveis no TikTok: 0,31% a 1,5% (Focus Digital, Agrowth), perto de 0,55 do CTR de imoveis do Meta usado aqui.
 * Usamos 0,6 do CPM e 0,55 do CTR do segmento. CPL e CPA nao tem base propria do TikTok para o Brasil: seguem a
 * referencia do segmento e o texto diz isso.
 */
export const FATOR_TIKTOK = { cpm: 0.6, ctr: 0.55 } as const;

const arred2 = (n: number) => Math.round(n * 100) / 100;

export function benchmarkDaPlataforma(base: NicheBenchmarkEntry, plataforma: unknown): NicheBenchmarkEntry & { origem: "tiktok" | "meta" } {
  if (String(plataforma ?? "").trim().toLowerCase() !== "tiktok") return { ...base, origem: "meta" };
  const cpm: Faixa = [arred2(base.cpm[0] * FATOR_TIKTOK.cpm), arred2(base.cpm[1] * FATOR_TIKTOK.cpm)];
  const ctr: Faixa = [arred2(base.ctr[0] * FATOR_TIKTOK.ctr), arred2(base.ctr[1] * FATOR_TIKTOK.ctr)];
  return { ...base, cpm, ctr, cpc: faixaDeCpc(cpm, ctr), origem: "tiktok" };
}

/** CPC = CPM / (10 x CTR em %). Faixa: do melhor caso (CPM baixo, CTR alto) ao pior. */
export function cpcDe(cpm: number, ctrPct: number): number {
  return ctrPct > 0 ? cpm / (10 * ctrPct) : 0;
}
export function faixaDeCpc(cpm: Faixa, ctr: Faixa): Faixa {
  return [arred2(cpcDe(cpm[0], ctr[1])), arred2(cpcDe(cpm[1], ctr[0]))];
}

const meio = (f: Faixa) => (f[0] + f[1]) / 2;
const dentro = (v: number | null, f: Faixa) => v != null && v >= f[0] && v <= f[1];

export const brl = (n: number) => `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (n: number) => `${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
const faixaTxt = (f: Faixa) => `${brl(f[0])} a ${brl(f[1])}`;

export interface EntradaDeMetricas {
  plataforma: unknown;
  benchmark: NicheBenchmarkEntry;      // do segmento, ja da plataforma (use benchmarkDaPlataforma)
  orcamentoTotal: number;              // total do periodo
  objetivo?: string;
}

/**
 * Devolve as metricas reconciliadas. Campos que nao sao numeros de custo (insight, roas, break-even) ficam como vieram.
 * CPM e CTR do modelo so sobrevivem se estiverem na faixa da plataforma; senao entra o ponto medio da faixa.
 */
export function reconciliarMetricas(metrics: any, e: EntradaDeMetricas): any {
  const m = { ...(metrics || {}) };
  const b = e.benchmark;
  const tiktok = (b as any).origem === "tiktok";
  const nomeBase = tiktok ? "benchmark TikTok Ads (premissa de mercado)" : "benchmark do segmento (premissa de mercado)";

  const cpmLLM = numeroDaMetrica(m.estimatedCPM), ctrLLM = numeroDaMetrica(m.estimatedCTR);
  const cpm = arred2(dentro(cpmLLM, b.cpm) ? (cpmLLM as number) : meio(b.cpm));
  const ctr = arred2(dentro(ctrLLM, b.ctr) ? (ctrLLM as number) : meio(b.ctr));
  const cpc = arred2(cpcDe(cpm, ctr));
  const faixaCpc = faixaDeCpc(b.cpm, b.ctr);

  m.estimatedCPM = `${brl(cpm)} — ${nomeBase}, faixa ${faixaTxt(b.cpm)}`;
  m.estimatedCTR = `${pct(ctr)} — ${nomeBase}, faixa ${b.ctr[0].toLocaleString("pt-BR")}% a ${b.ctr[1].toLocaleString("pt-BR")}%`;
  m.estimatedCPC = `${brl(cpc)} — CPM ÷ (10 × CTR), faixa ${faixaTxt(faixaCpc)}`;

  const orc = Number(e.orcamentoTotal) || 0;
  if (orc > 0 && b.cpl && b.cpl[1] > 0) {
    const cplLLM = numeroDaMetrica(m.estimatedCPL);
    const cplBase = arred2(dentro(cplLLM, b.cpl) ? (cplLLM as number) : meio(b.cpl));
    const cliques = cpc > 0 ? orc / cpc : Infinity;
    let leads = Math.max(1, Math.round(orc / cplBase));
    leads = Math.min(leads, Math.max(1, Math.floor(cliques)));
    const cpl = arred2(orc / leads);
    const origemCpl = tiktok ? "referência do segmento (sem base própria do TikTok)" : "referência do segmento";
    m.estimatedCPL = `${brl(cpl)} — ${brl(orc)} ÷ ${leads} leads, ${origemCpl}`;
    m.leadsPerMonth = `${leads} leads estimados com ${brl(orc)} no período (CPL ${brl(cpl)})`;
    if (m.estimatedLeads != null) m.estimatedLeads = leads;
  }

  const cpaLLM = numeroDaMetrica(m.estimatedCPA);
  if (b.cpa && b.cpa[1] > 0 && !dentro(cpaLLM, b.cpa)) {
    m.estimatedCPA = `${brl(arred2(meio(b.cpa)))} — referência do segmento, faixa ${faixaTxt(b.cpa)}`;
  }
  m.fonteDosNumeros = tiktok ? "tiktok" : "segmento";
  return m;
}

export interface ProblemaDeMetrica { campo: string; motivo: string }

/** Conferencia usada por testes e por quem quiser auditar: CPC pela formula, dentro da faixa, CPL igual nos dois campos. */
export function problemasDasMetricas(metrics: any, benchmark: NicheBenchmarkEntry): ProblemaDeMetrica[] {
  const out: ProblemaDeMetrica[] = [];
  const cpm = numeroDaMetrica(metrics?.estimatedCPM), ctr = numeroDaMetrica(metrics?.estimatedCTR), cpc = numeroDaMetrica(metrics?.estimatedCPC);
  if (cpm != null && ctr != null && cpc != null && Math.abs(cpc - arred2(cpcDe(cpm, ctr))) > 0.011) out.push({ campo: "estimatedCPC", motivo: "CPC diferente de CPM ÷ (10 × CTR)" });
  const faixa = faixaDeCpc(benchmark.cpm, benchmark.ctr);
  if (cpc != null && (cpc < faixa[0] - 0.011 || cpc > faixa[1] + 0.011)) out.push({ campo: "estimatedCPC", motivo: "CPC fora da faixa estimada" });
  const cplResumo = numeroDaMetrica(metrics?.estimatedCPL);
  const cplProj = /CPL\s*R\$\s*([\d.,]+)/.exec(String(metrics?.leadsPerMonth ?? ""));
  if (cplResumo != null && cplProj && Math.abs(cplResumo - (numeroDaMetrica(cplProj[1]) as number)) > 0.011) out.push({ campo: "leadsPerMonth", motivo: "CPL do resumo diferente do CPL da projeção" });
  return out;
}

export interface SemanaDoPlano { semana: number; dias: number; valor: number }

/** Divide o orcamento do periodo em semanas, em centavos, somando EXATAMENTE o total. A 3a semana (escala) pesa +20%. */
export function planoSemanalDeOrcamento(total: number, duracaoDias: number): SemanaDoPlano[] {
  const dias = Math.max(1, Math.round(duracaoDias) || 30);
  const nSemanas = Math.min(4, Math.max(1, Math.ceil(dias / 7)));
  const diasPorSemana = Array.from({ length: nSemanas }, (_, i) => (i < nSemanas - 1 ? 7 : dias - 7 * (nSemanas - 1)));
  const pesoEscala = [1, 1, 1.2, 1];
  const pesos = diasPorSemana.map((d, i) => d * (pesoEscala[i] ?? 1));
  const soma = pesos.reduce((a, b) => a + b, 0);
  const cents = Math.round((Number(total) || 0) * 100);
  const brutos = pesos.map((p) => (cents * p) / soma);
  const base = brutos.map(Math.floor);
  let resto = cents - base.reduce((a, b) => a + b, 0);
  const ordem = brutos.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac);
  for (const { i } of ordem) { if (resto <= 0) break; base[i] += 1; resto--; }
  return base.map((c, i) => ({ semana: i + 1, dias: diasPorSemana[i], valor: c / 100 }));
}

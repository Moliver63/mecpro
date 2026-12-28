/**
 * Estimativas de resultado a partir do orcamento (item 7, 27/12).
 *
 * Antes: formulas fixas na tela (alcance = orcamento * 0,8..1,2; cliques =
 * orcamento * 1,2..2) que davam MAIS cliques que alcance e CPC inventado.
 * Agora: impressoes = orcamento / CPM; cliques = impressoes * CTR; alcance =
 * impressoes / frequencia. CPM e CTR vem do benchmark do segmento
 * (shared/nicheBenchmarks.ts). Sem benchmark: "sem dados do segmento", nunca
 * 0,00 nem valor de outro segmento.
 *
 * Invariante garantida no codigo: cliques <= alcance <= impressoes.
 * Sao premissas de mercado, nao promessa de resultado.
 */
import { MARKET_NICHE_BENCHMARKS, type NicheBenchmarkEntry } from "./nicheBenchmarks";

/** Cada pessoa alcancada ve o anuncio, em media, ~1,5 vez no mes. */
export const FREQUENCIA_ASSUMIDA = 1.5;

const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Acha o benchmark do segmento/nicho. Sem correspondencia (ou "outro") = null; nao cai no generico. */
export function benchmarkDoSegmento(segmentoOuNicho: unknown): NicheBenchmarkEntry | null {
  const texto = norm(segmentoOuNicho).trim();
  if (!texto || texto === "outro" || texto === "default") return null;
  const tokens = new Set(texto.split(/[^a-z0-9]+/).filter(Boolean));
  for (const key of Object.keys(MARKET_NICHE_BENCHMARKS)) {
    if (key === "default") continue;
    if (key.includes(" ") ? texto.includes(key) : tokens.has(key)) return MARKET_NICHE_BENCHMARKS[key];
  }
  return null;
}

export type Faixa = [number, number];
export type Estimativa =
  | { semDados: true; motivo: string }
  | { semDados: false; alcance: Faixa; cliques: Faixa; cpc: Faixa; ctr: Faixa; cpm: Faixa; cpl: Faixa | null; leads: Faixa | null; segmento: string; premissa: string };

export function estimarResultados(orcamento: number, benchmark: NicheBenchmarkEntry | null): Estimativa {
  if (!benchmark) return { semDados: true, motivo: "Sem dados do segmento para estimar." };
  if (!Number.isFinite(orcamento) || orcamento <= 0) return { semDados: true, motivo: "Informe um orçamento para estimar." };
  const [cpmMin, cpmMax] = benchmark.cpm;
  const [ctrMin, ctrMax] = benchmark.ctr;
  if (!(cpmMin > 0 && cpmMax >= cpmMin && ctrMin > 0 && ctrMax >= ctrMin)) return { semDados: true, motivo: "Sem dados do segmento para estimar." };

  // Pior caso: CPM alto + CTR baixo. Melhor caso: CPM baixo + CTR alto.
  const impPior = (orcamento / cpmMax) * 1000, impMelhor = (orcamento / cpmMin) * 1000;
  const alcPior = impPior / FREQUENCIA_ASSUMIDA, alcMelhor = impMelhor / FREQUENCIA_ASSUMIDA;
  // Cliques nunca passam do alcance (cada clique vem de uma pessoa alcancada, no minimo).
  const cliPior = Math.min(impPior * (ctrMin / 100), alcPior);
  const cliMelhor = Math.min(impMelhor * (ctrMax / 100), alcMelhor);
  const arred = (n: number) => Math.round(n);
  // CPL e leads: do CPL do segmento (benchmark). Leads = orcamento / CPL, nunca acima dos cliques (cada lead vem de um clique).
  const [cplMin, cplMax] = benchmark.cpl || [0, 0];
  const temCpl = cplMin > 0 && cplMax >= cplMin;
  const leadsPior = temCpl ? Math.min(orcamento / cplMax, cliPior) : 0;
  const leadsMelhor = temCpl ? Math.min(orcamento / cplMin, cliMelhor) : 0;
  const cpcMelhor = cliMelhor > 0 ? orcamento / cliMelhor : 0;
  const cpcPior = cliPior > 0 ? orcamento / cliPior : 0;
  return {
    semDados: false,
    alcance: [arred(alcPior), arred(alcMelhor)],
    cliques: [arred(cliPior), arred(cliMelhor)],
    cpc: [Math.round(cpcMelhor * 100) / 100, Math.round(cpcPior * 100) / 100],
    ctr: [ctrMin, ctrMax], cpm: [cpmMin, cpmMax],
    cpl: temCpl ? [cplMin, cplMax] : null,
    leads: temCpl ? [Math.floor(leadsPior), Math.floor(leadsMelhor)] : null,
    segmento: benchmark.label,
    premissa: `Premissa de mercado (${benchmark.label}): CPM de R$ ${cpmMin} a R$ ${cpmMax}, CTR de ${ctrMin}% a ${ctrMax}%, frequência ${String(FREQUENCIA_ASSUMIDA).replace(".", ",")}. Não é promessa de resultado.`,
  };
}

export const fmtFaixa = (f: Faixa) => (f[0] === f[1] ? f[0].toLocaleString("pt-BR") : `${f[0].toLocaleString("pt-BR")} a ${f[1].toLocaleString("pt-BR")}`);
export const fmtReais = (n: number) => `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

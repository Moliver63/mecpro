import test from "node:test";
import assert from "node:assert/strict";
import { MARKET_NICHE_BENCHMARKS } from "../../shared/nicheBenchmarks";
import { numeroDaMetrica } from "../../shared/campaignMetrics";
import {
  benchmarkDaPlataforma, reconciliarMetricas, problemasDasMetricas, planoSemanalDeOrcamento, cpcDe, faixaDeCpc, FATOR_TIKTOK,
} from "../../shared/metricasDaCampanha";

const imoveis = MARKET_NICHE_BENCHMARKS["imoveis"];

// Numeros reais da campanha 840 (TikTok, R$ 1.500 em 30 dias, imoveis), como o gerador gravou.
const metricas840 = {
  estimatedCPA: "R$ 2.175,00 — estimativa para conversão no nicho (benchmark R$ 800-R$ 3000)",
  estimatedCPC: "R$ 5,75 — baseado no benchmark de R$ 3,50-R$ 8,00 para o nicho Imobiliária e formato image",
  estimatedCPL: "R$ 97,50 — baseado no budget R$ 1500 e CPL de referência (R$ 45,00-R$ 150,00), assumindo R$ 1500 / 15 leads estimados",
  estimatedCPM: "R$ 29,00 — baseado no formato image no mercado brasileiro (benchmark R$ 18,00-R$ 40,00)",
  estimatedCTR: "1,50% — referência: 0 anúncios validados",
  leadsPerMonth: "15 leads estimados com R$ 1500 no período de 30 dias (considerando CPL de R$ 100,00)",
  insight: "texto livre",
};

test("TikTok usa benchmark proprio, nao o do Meta", () => {
  const t = benchmarkDaPlataforma(imoveis, "tiktok");
  assert.equal(t.origem, "tiktok");
  assert.ok(t.cpm[1] < imoveis.cpm[1] && t.cpm[0] < imoveis.cpm[0]);
  assert.ok(t.ctr[1] < imoveis.ctr[1]);
  assert.ok(Math.abs(t.cpm[0] - imoveis.cpm[0] * FATOR_TIKTOK.cpm) < 0.011);
  assert.deepEqual(benchmarkDaPlataforma(imoveis, "meta").cpm, imoveis.cpm);
  assert.deepEqual(benchmarkDaPlataforma(imoveis, "meta").cpc, imoveis.cpc);
  assert.equal(benchmarkDaPlataforma(imoveis, "meta").origem, "meta");
});

test("840: CPC passa a ser CPM / (10 x CTR) e cai dentro da faixa", () => {
  const b = benchmarkDaPlataforma(imoveis, "tiktok");
  const m = reconciliarMetricas(metricas840, { plataforma: "tiktok", benchmark: b, orcamentoTotal: 1500 });
  const cpm = numeroDaMetrica(m.estimatedCPM)!, ctr = numeroDaMetrica(m.estimatedCTR)!, cpc = numeroDaMetrica(m.estimatedCPC)!;
  assert.ok(Math.abs(cpc - cpcDe(cpm, ctr)) <= 0.011);
  const faixa = faixaDeCpc(b.cpm, b.ctr);
  assert.ok(cpc >= faixa[0] - 0.011 && cpc <= faixa[1] + 0.011);
  assert.notEqual(cpc, 5.75);
  assert.deepEqual(problemasDasMetricas(m, b), []);
  assert.equal(m.fonteDosNumeros, "tiktok");
});

test("840: CPM e CTR do modelo fora da faixa do TikTok sao trocados pelo ponto medio da faixa", () => {
  const b = benchmarkDaPlataforma(imoveis, "tiktok");
  const m = reconciliarMetricas(metricas840, { plataforma: "tiktok", benchmark: b, orcamentoTotal: 1500 });
  const cpm = numeroDaMetrica(m.estimatedCPM)!;
  assert.ok(cpm >= b.cpm[0] && cpm <= b.cpm[1]);
  const ctr = numeroDaMetrica(m.estimatedCTR)!;
  assert.ok(ctr >= b.ctr[0] && ctr <= b.ctr[1]);
});

test("840: mesmo CPL no resumo e na projecao, e leads = orcamento / CPL", () => {
  const b = benchmarkDaPlataforma(imoveis, "tiktok");
  const m = reconciliarMetricas(metricas840, { plataforma: "tiktok", benchmark: b, orcamentoTotal: 1500 });
  const cpl = numeroDaMetrica(m.estimatedCPL)!;
  const proj = /CPL R\$ ([\d.,]+)/.exec(m.leadsPerMonth)!;
  assert.equal(numeroDaMetrica(proj[1]), cpl);
  const leads = numeroDaMetrica(m.leadsPerMonth)!;
  assert.ok(Math.abs(leads * cpl - 1500) < leads);   // arredondamento de centavos por lead
  assert.notEqual(cpl, 97.5);                      // o 97,50 do resumo contradizia o 100,00 da projecao
  assert.equal(cpl, 100);
  assert.match(m.estimatedCPL, /sem base própria do TikTok/);
});

test("CPA fora da faixa do segmento e substituido; dentro da faixa fica", () => {
  const b = benchmarkDaPlataforma(imoveis, "meta");
  const fora = reconciliarMetricas({ ...metricas840, estimatedCPA: "R$ 12,00" }, { plataforma: "meta", benchmark: b, orcamentoTotal: 1500 });
  const n = numeroDaMetrica(fora.estimatedCPA)!;
  assert.ok(n >= b.cpa[0] && n <= b.cpa[1]);
  const ok = reconciliarMetricas(metricas840, { plataforma: "meta", benchmark: b, orcamentoTotal: 1500 });
  assert.equal(numeroDaMetrica(ok.estimatedCPA), 2175);
});

test("metricas vazias nao quebram e o insight do modelo e preservado", () => {
  const b = benchmarkDaPlataforma(imoveis, "tiktok");
  const m = reconciliarMetricas({ insight: "x" }, { plataforma: "tiktok", benchmark: b, orcamentoTotal: 0 });
  assert.equal(m.insight, "x");
  assert.ok(m.estimatedCPC);
});

test("plano semanal soma EXATAMENTE o orcamento (840 e outros)", () => {
  for (const [total, dias] of [[1500, 30], [1000, 30], [1250.5, 28], [333.33, 30], [9999.99, 31], [100, 7], [777, 14]] as const) {
    const semanas = planoSemanalDeOrcamento(total, dias);
    const cents = semanas.reduce((a, s) => a + Math.round(s.valor * 100), 0);
    assert.equal(cents, Math.round(total * 100), `${total} em ${dias} dias`);
    assert.ok(semanas.length >= 1 && semanas.length <= 4);
  }
  const s840 = planoSemanalDeOrcamento(1500, 30);
  assert.equal(s840.length, 4);
  assert.ok(s840[2].valor > s840[0].valor);       // semana de escala pesa mais
});

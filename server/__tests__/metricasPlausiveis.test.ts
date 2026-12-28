import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sanearMetricas, metricaNumerica, numeroDaMetrica } from "../../shared/campaignMetrics";

test("837: CPC R$ 211,74 com CPL R$ 75 nao aparece (fora da faixa e maior que o CPL)", () => {
  const r = sanearMetricas({ estimatedCPC: "R$ 211,74", estimatedCPL: "R$ 75,00", estimatedCTR: "2,8%" });
  assert.equal(metricaNumerica(r.metrics, "cpc"), null);
  assert.equal(metricaNumerica(r.metrics, "ctr"), 2.8);
  assert.ok(r.avisos.some(a => /CPC/.test(a)));
});

test("CPC dentro da faixa mas maior que o CPL: os dois saem", () => {
  const r = sanearMetricas({ estimatedCPC: "R$ 9,00", estimatedCPL: "R$ 5,00" });
  assert.equal(metricaNumerica(r.metrics, "cpc"), null);
  assert.equal(metricaNumerica(r.metrics, "cpl"), null);
  assert.equal(r.avisos.length, 1);
});

test("valores plausiveis passam intactos e sem aviso", () => {
  const r = sanearMetricas({ estimatedCPC: "R$ 1,80", estimatedCPL: "R$ 25,00", estimatedCPM: 18.5, estimatedCTR: "2,5%" });
  assert.deepEqual(r.avisos, []);
  assert.equal(metricaNumerica(r.metrics, "cpc"), 1.8);
  assert.equal(metricaNumerica(r.metrics, "cpl"), 25);
});

test("CTR e CPM absurdos saem; metrics ausente nao quebra; nao altera o original", () => {
  const orig = { estimatedCTR: "80%", estimatedCPM: 5000, estimatedCPC: 1.2 };
  const r = sanearMetricas(orig);
  assert.equal(metricaNumerica(r.metrics, "ctr"), null);
  assert.equal(metricaNumerica(r.metrics, "cpm"), null);
  assert.equal(orig.estimatedCTR, "80%");
  assert.deepEqual(sanearMetricas(null), { metrics: null, avisos: [] });
});

test("virgula brasileira: 'R$ 1,20' e 1,2, nao 120 (o parse antigo apagava a virgula)", () => {
  assert.equal(numeroDaMetrica("R$ 1,20"), 1.2);
  const src = readFileSync("server/ai.ts", "utf8");
  assert.doesNotMatch(src, /estimatedCPC\s*\|\|\s*""\)\.replace\(\/\[\^0-9\.\]\/g/);
  assert.match(src, /sanearMetricas\(responseObj\.metrics\)/);
});

test("fiacao: a tela usa as metricas saneadas e mostra o aviso", () => {
  const s = readFileSync("client/src/pages/CampaignResult.tsx", "utf8");
  assert.match(s, /sanearMetricas\(extra\?\.metrics \|\| null\)/);
  assert.match(s, /avisosDeMetrica\.length > 0/);
});

import { exemploDoGlossario } from "../../shared/campaignMetrics";
test("glossario: exemplo implausivel some e 'historico real' nao e afirmado", () => {
  assert.equal(exemploDoGlossario("CPC", "R$ 212,20 (histórico real)"), null);
  assert.equal(exemploDoGlossario("CTR", "58,07% (histórico real)"), null);
  assert.equal(exemploDoGlossario("CPM", "R$ 0,00"), null);
  assert.equal(exemploDoGlossario("CPC (Custo por Clique)", "R$ 1,20 (histórico real)"), "R$ 1,20");
  assert.equal(exemploDoGlossario("CTR", "2,5%"), "2,5%");
  assert.equal(exemploDoGlossario("Remarketing", "Mostrar anuncio a quem visitou o site"), "Mostrar anuncio a quem visitou o site");
  assert.equal(exemploDoGlossario("CPL", ""), null);
  assert.equal(exemploDoGlossario("CPL", undefined), null);
});
test("glossario: a pagina usa o filtro", () => {
  assert.match(readFileSync("client/src/pages/CampaignResult.tsx", "utf8"), /exemploDoGlossario\(g\.term, g\.example\)/);
});

import { leadsDaCampanha, cartaoDoResumo, kpiComLeadsDaCampanha } from "../../shared/campaignMetrics";
test("leads: Resumo, projecao e plano semanal leem o mesmo numero (838: 16 x 17 x 60+)", () => {
  const m = { leadsPerMonth: "16 leads estimados com R$ 1500 no período de 30 dias", estimatedLeads: 60 };
  assert.equal(leadsDaCampanha(m), 16);
  assert.equal(cartaoDoResumo(m, "leads").texto, "16");
  assert.equal(cartaoDoResumo(m, "leads").numero, 16);
  assert.equal(kpiComLeadsDaCampanha("ROAS > 2.5x, leads mensais: 60", 16), "ROAS > 2.5x, leads mensais: 16");
  assert.equal(kpiComLeadsDaCampanha("ROAS > 2.5x", 16), "ROAS > 2.5x");
  assert.equal(kpiComLeadsDaCampanha("leads mensais: 60", null), "leads mensais: 60");
});
test("leads: faixa vira ponto medio, texto sem leitura cai no numero gravado, nada legivel = null", () => {
  assert.equal(leadsDaCampanha({ leadsPerMonth: "15 a 17 leads" }), 16);
  assert.equal(leadsDaCampanha({ leadsPerMonth: "XX leads estimados", estimatedLeads: 40 }), 40);
  assert.equal(leadsDaCampanha({}), null);
  assert.equal(leadsDaCampanha(null), null);
  assert.equal(cartaoDoResumo({}, "leads").texto, "—");
});
test("leads: a pagina usa a leitura unica", () => {
  const src = readFileSync("client/src/pages/CampaignResult.tsx", "utf8");
  assert.ok(!src.includes("budgetMonthly / 25"));
  assert.match(src, /const leadsRaw = leadsDaCampanha\(metrics\)/);
  assert.match(src, /kpiComLeadsDaCampanha\(realStep\.kpi/);
});

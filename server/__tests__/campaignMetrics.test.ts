import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cartaoDoResumo, metricaBruta, numeroDaMetrica } from "../../shared/campaignMetrics";

// Formato real gravado pelo gerador (campanha 836).
const gerada = { estimatedCPC: "R$ 8,50", estimatedCPL: "R$ 120,00", estimatedCPM: "R$ 45,00", estimatedCTR: "1,20%", expectedROAS: "5,0x", leadsPerMonth: "12 leads estimados com R$ 1500 no período de 30 dias" };

test("Resumo Executivo mostra os mesmos valores da secao Metricas estimadas (CPL R$ 120,00, CTR 1,20%, 12 leads)", () => {
  assert.equal(cartaoDoResumo(gerada, "cpl").texto, "R$ 120,00");
  assert.equal(cartaoDoResumo(gerada, "ctr").texto, "1,20%");
  assert.equal(cartaoDoResumo(gerada, "leads").texto, "12");
});

test("aceita os nomes antigos do Resumo (cpl_estimado, ctr, leads_per_month) e prefere o canonico", () => {
  assert.equal(cartaoDoResumo({ cpl_estimado: "R$ 90", ctr: "2%", leads_per_month: 20 }, "cpl").texto, "R$ 90,00");
  assert.equal(cartaoDoResumo({ cpl_estimado: "R$ 90", ctr: "2%", leads_per_month: 20 }, "leads").texto, "20");
  assert.equal(metricaBruta({ estimatedCPL: "R$ 120,00", cpl: "R$ 1" }, "cpl"), "R$ 120,00");
});

test("sem dado: traco, nunca zero nem NaN", () => {
  for (const c of ["cpl", "ctr", "leads"] as const) {
    assert.equal(cartaoDoResumo(null, c).texto, "—");
    assert.equal(cartaoDoResumo({ estimatedCPL: "   ", estimatedCTR: "sem dados" }, c).texto, "—");
  }
});

test("numero em formato brasileiro", () => {
  assert.equal(numeroDaMetrica("R$ 1.200,50"), 1200.5);
  assert.equal(numeroDaMetrica("R$ 1.500"), 1500);
  assert.equal(numeroDaMetrica("1,20%"), 1.2);
  assert.equal(numeroDaMetrica("2.5"), 2.5);
  assert.equal(numeroDaMetrica("nada"), null);
});

test("a tela usa a fonte unica: nenhuma leitura de nome de campo solto no Resumo nem na secao", () => {
  const src = readFileSync(new URL("../../client/src/pages/CampaignResult.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /metrics\?\.cpl_estimado|metrics\?\.leads_per_month|metrics\?\.leads_estimados/);
  assert.doesNotMatch(src, /\{ key: "estimatedCPL"/);
  assert.match(src, /cartaoDoResumo\(metrics, "cpl"\)/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { leadsDoTexto, roiEmTexto, formatarInteiro } from "../../shared/roiEstimado";

test("texto da IA com varios numeros: le so os leads, nunca junta os digitos (campanha 837)", () => {
  assert.equal(leadsDoTexto("20 a 150 leads estimados com R$ 3.000 no período de 30 dias"), 85);
  assert.equal(leadsDoTexto("XX leads estimados com R$ 1500 no período de 30 dias"), null);
  assert.equal(leadsDoTexto("Cerca de 1.200 leads por mês"), 1200);
  assert.equal(leadsDoTexto(45), 45);
  assert.equal(leadsDoTexto("45"), 45);
});

test("valor ja absurdo (20150030150075) vira sem estimativa, nao numero na tela", () => {
  assert.equal(leadsDoTexto(20150030150075), null);
  assert.equal(leadsDoTexto("20150030150075 leads"), null);
});

test("ROI: formato pt-BR e faixa plausivel; 6716676716691.7x nunca aparece", () => {
  assert.equal(roiEmTexto(2.54), "2,5x");
  assert.equal(roiEmTexto(0.45), "45%");
  assert.equal(roiEmTexto(6716676716691.7), null);
  assert.equal(roiEmTexto(Number.NaN), null);
  assert.equal(formatarInteiro(1200), "1.200");
});

test("fiacao: a tela nao usa mais replace(/\\D/) para os leads e mostra 'Sem estimativa'", () => {
  const s = readFileSync("client/src/pages/CampaignResult.tsx", "utf8");
  assert.doesNotMatch(s, /leadsPerMonth \|\| "0"\)\.replace/);
  assert.match(s, /leadsDoTexto\(leadsPerMonth\)/);
  assert.match(s, /roiEmTexto\(roiMultiplier\) \?\? "Sem estimativa"/);
});

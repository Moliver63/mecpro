import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { probabilidadeDeSucesso } from "../probabilidadeDeSucesso";
import { cartaoDoResumo, ctrDerivado } from "../../../../shared/campaignMetrics";

test("probabilidade: so numero valido de 0 a 100", () => {
  assert.equal(probabilidadeDeSucesso(72.4), 72);
  assert.equal(probabilidadeDeSucesso("65,5"), 66);
  for (const ruim of [undefined, null, NaN, "", "abc", -1, 101, Infinity]) assert.equal(probabilidadeDeSucesso(ruim), null);
});

test("o cartao de previsao so e desenhado com probabilidade valida", () => {
  const src = readFileSync("client/src/components/IntelligenceRecommendation.tsx", "utf8");
  assert.match(src, /\{sucesso != null && <div/);
  assert.ok(!src.includes("{rec.successProbability}%"));
});

test("CTR ausente: deriva de CPM e CPC; sem base, continua em '—'", () => {
  assert.equal(ctrDerivado({ estimatedCPM: "R$ 20,00", estimatedCPC: "R$ 1,25" }), 1.6);
  assert.equal(cartaoDoResumo({ estimatedCPM: "R$ 20,00", estimatedCPC: "R$ 1,25" }, "ctr").texto, "1,60%");
  assert.equal(cartaoDoResumo({ estimatedCTR: "2,10%", estimatedCPM: "20", estimatedCPC: "1" }, "ctr").texto, "2,10%");
  assert.equal(ctrDerivado({ estimatedCPM: "R$ 20,00" }), null);
  assert.equal(ctrDerivado({ estimatedCPM: "R$ 500", estimatedCPC: "R$ 1" }), null);
  assert.equal(cartaoDoResumo({}, "ctr").texto, "—");
});

import { ctaDaRecomendacao } from "../../../../shared/ctaLabels";
test("CTA do perfil vence a sugestao do aprendizado; sem perfil, vale a sugestao", () => {
  assert.equal(ctaDaRecomendacao("AGENDAR_VISITA", "LEARN_MORE"), "Agendar visita");
  assert.equal(ctaDaRecomendacao("Agendar visita", "LEARN_MORE"), "Agendar visita");
  assert.equal(ctaDaRecomendacao("", "LEARN_MORE"), "Saiba mais");
  assert.equal(ctaDaRecomendacao(null, "SHOP_NOW"), "Comprar agora");
  const src = readFileSync("client/src/components/IntelligenceRecommendation.tsx", "utf8");
  assert.match(src, /ctaDaRecomendacao\(ctaDoPerfil, rec\.recommendedCta\)/);
  assert.match(readFileSync("client/src/pages/CampaignBuilder.tsx", "utf8"), /ctaDoPerfil=\{\(clientProfile as any\)\?\.productCTA/);
});

test("banner 'Perfil salvo' some quando a Empresa esta vazia ou ha erro de nome", () => {
  const src = readFileSync("client/src/pages/ClientProfile.tsx", "utf8");
  assert.match(src, /\{profile && !erroNome && !!nomeDaEmpresaValido\(form\.companyName\) && \(/);
});

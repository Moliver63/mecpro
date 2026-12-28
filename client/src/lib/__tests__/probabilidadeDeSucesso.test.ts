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

import { textoDeExibicao } from "../../../../shared/textoExibido";
import { rotuloDeCta, humanizarCodigo } from "../../../../shared/ctaLabels";
test("previas: corta na palavra inteira, separa nota colada e acentua 'condicoes'", () => {
  const t = textoDeExibicao("Apartamento em Balneário Camboriú com localização privilegiada", 40);
  assert.ok(t.endsWith("…") && !/Cambor…|privilegi…/.test(t), t);
  assert.equal(textoDeExibicao("Nota 4,9/5de satisfação"), "Nota 4,9/5 de satisfação");
  assert.equal(textoDeExibicao("98%dos clientes voltam"), "98% dos clientes voltam");
  assert.equal(rotuloDeCta("QUERO_SABER_AS_CONDICOES"), "Quero saber as condições");
  assert.equal(humanizarCodigo("pedir_orcamento_hoje"), "Pedir orçamento hoje");
  const painel = readFileSync("client/src/components/AdPreviewPanel.tsx", "utf8");
  assert.ok(!/\.slice\(0, \d+\)\}\{\w+\.length/.test(painel), "AdPreviewPanel ainda corta com slice puro");
});

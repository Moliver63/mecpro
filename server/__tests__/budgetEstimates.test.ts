import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { estimarResultados, benchmarkDoSegmento, FREQUENCIA_ASSUMIDA } from "../../shared/budgetEstimates";
import { MARKET_NICHE_BENCHMARKS } from "../../shared/nicheBenchmarks";

test("cliques nunca passam do alcance, para todo benchmark e todo orcamento do slider", () => {
  for (const [chave, bench] of Object.entries(MARKET_NICHE_BENCHMARKS)) {
    for (const orc of [300, 500, 1500, 3000, 7500, 15000]) {
      const e = estimarResultados(orc, bench);
      assert.equal(e.semDados, false, chave);
      if (e.semDados) continue;
      assert.ok(e.cliques[0] <= e.alcance[0], `${chave} ${orc}: pior caso`);
      assert.ok(e.cliques[1] <= e.alcance[1], `${chave} ${orc}: melhor caso`);
      assert.ok(e.cliques[0] <= e.cliques[1] && e.alcance[0] <= e.alcance[1]);
      assert.ok(e.cpc[0] > 0 && e.cpc[0] <= e.cpc[1], `${chave} ${orc}: cpc`);
    }
  }
});

test("mesmo com CTR absurdo o codigo trava cliques no alcance", () => {
  const e = estimarResultados(1000, { cpc: [1, 2], cpl: [1, 2], cpa: [1, 2], cpm: [1, 2], ctr: [90, 100], roas: [1, 2], label: "x" });
  assert.equal(e.semDados, false);
  if (!e.semDados) { assert.ok(e.cliques[1] <= e.alcance[1]); assert.ok(e.cliques[0] <= e.alcance[0]); }
});

test("derivacao: R$ 1.500, CPM 18-40 e CTR 0,8-2,2 (imoveis)", () => {
  const e = estimarResultados(1500, benchmarkDoSegmento("imoveis_venda"));
  assert.equal(e.semDados, false);
  if (e.semDados) return;
  // impressoes 37.500 a 83.333; alcance = / 1,5
  assert.equal(e.alcance[0], Math.round((1500 / 40) * 1000 / FREQUENCIA_ASSUMIDA));
  assert.equal(e.alcance[1], Math.round((1500 / 18) * 1000 / FREQUENCIA_ASSUMIDA));
  assert.match(e.premissa, /CPM de R\$ 18 a R\$ 40, CTR de 0.8% a 2.2%/);
  assert.match(e.premissa, /Não é promessa/);
});

test("sem dados do segmento: avisa em vez de 0,00 ou valor de outro segmento", () => {
  for (const s of ["outro", "", undefined, "segmento-que-nao-existe"]) {
    const e = estimarResultados(1500, benchmarkDoSegmento(s));
    assert.equal(e.semDados, true, String(s));
  }
  assert.equal(estimarResultados(0, benchmarkDoSegmento("imoveis")).semDados, true);
  assert.equal(estimarResultados(NaN, benchmarkDoSegmento("imoveis")).semDados, true);
});

test("segmentos da tela resolvem pelos tokens, sem falso positivo por substring", () => {
  assert.equal(benchmarkDoSegmento("alimentacao")?.label, "Alimentação");
  assert.equal(benchmarkDoSegmento("imoveis_locacao")?.label, "Imóveis");
  assert.equal(benchmarkDoSegmento("modalidades esportivas"), null); // "moda" nao e substring valida
});

test("a tela nao usa mais as formulas fixas", () => {
  const tela = readFileSync(new URL("../../client/src/pages/CampaignBuilder.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(tela, /form\.budget \* 8 \/ 10|form\.budget \* 1\.2|form\.budget > 5000 \? 0\.45/);
  assert.match(tela, /estimarResultados\(form\.budget/);
  const ai = readFileSync(new URL("../ai.ts", import.meta.url), "utf8");
  assert.match(ai, /from "\.\.\/shared\/nicheBenchmarks"/);
  assert.doesNotMatch(ai, /const MARKET_NICHE_BENCHMARKS/);
});

// ── P1-2: CPL/leads derivados do orcamento e recomendacao que nao contradiz sem explicar ─────────
import { rotuloDaFaixaDeOrcamento, explicarOrcamentoRecomendado, ORCAMENTO_POR_FAIXA as FAIXAS_P12 } from "../../shared/recommendationApply";
import { readFileSync as lerP12 } from "node:fs";

test("P1-2: com R$ 1.500 em imoveis, cliques <= alcance e leads <= cliques, CPL vem do segmento", () => {
  const e = estimarResultados(1500, benchmarkDoSegmento("imoveis"));
  if (e.semDados === true) throw new Error("esperava dados");
  assert.ok(e.cliques[0] <= e.alcance[0] && e.cliques[1] <= e.alcance[1]);
  assert.ok(e.leads && e.leads[0] <= e.cliques[0] && e.leads[1] <= e.cliques[1]);
  assert.deepEqual(e.cpl, [45, 150]);
  assert.equal(e.leads![1], Math.floor(Math.min(1500 / 45, e.cliques[1])));
});

test("P1-2: leads dobram com o orcamento (deriva do orcamento, nao e numero fixo)", () => {
  const a = estimarResultados(1000, benchmarkDoSegmento("imoveis")), b = estimarResultados(2000, benchmarkDoSegmento("imoveis"));
  if (a.semDados === true || b.semDados === true) throw new Error("esperava dados");
  assert.ok(b.leads![1] >= a.leads![1] * 1.9);
});

test("P1-2: o rotulo da faixa e o valor aplicado sao a mesma tabela (nao 'R$100-500' com Aplicar em R$ 1.500)", () => {
  for (const f of Object.keys(FAIXAS_P12)) {
    assert.match(rotuloDaFaixaDeOrcamento(f), new RegExp(`R\\$ ${FAIXAS_P12[f].toLocaleString("pt-BR").replace(".", "\\.")}/mês`));
  }
  assert.doesNotMatch(rotuloDaFaixaDeOrcamento("mid"), /100/);
  assert.equal(rotuloDaFaixaDeOrcamento("unknown"), "Não definido");
});

test("P1-2: recomendacao diferente do informado vem com explicacao; igual ou sem dado, sem ruido", () => {
  const msg = explicarOrcamentoRecomendado("low", 1500, 12);
  assert.match(msg || "", /Você informou R\$ 1\.500\/mês, maior que a referência de R\$ 500\/mês/);
  assert.match(msg || "", /12 amostras/);
  assert.match(msg || "", /Seu valor é mantido/);
  assert.match(explicarOrcamentoRecomendado("high", 1500) || "", /menor que a referência de R\$ 3\.000/);
  assert.equal(explicarOrcamentoRecomendado("mid", 1500), null);
  assert.equal(explicarOrcamentoRecomendado("unknown", 1500), null);
  assert.equal(explicarOrcamentoRecomendado("low", 0), null);
});

test("P1-2: a tela usa a tabela unica e passa o orcamento informado", () => {
  const c = lerP12(new URL("../../client/src/components/IntelligenceRecommendation.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(c, /BUDGET_LABELS/);
  assert.match(c, /rotuloDaFaixaDeOrcamento\(rec\.recommendedBudget\)/);
  assert.match(lerP12(new URL("../../client/src/pages/CampaignBuilder.tsx", import.meta.url), "utf8"), /orcamentoInformado=\{form\.budget\}/);
});

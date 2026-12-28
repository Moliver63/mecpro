import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { orcamentoInicial, orcamentoDoPerfil } from "../../shared/orcamentoInicial";

test("projeto 130: perfil com R$ 1.500 vence o padrao R$ 3.000 do segmento", () => {
  assert.deepEqual(orcamentoInicial({ monthlyBudget: 1500 }, 3000), { valor: 1500, origem: "perfil" });
  assert.deepEqual(orcamentoInicial({ monthlyBudget: "1500" }, 3000), { valor: 1500, origem: "perfil" });
});
test("sem orcamento valido no perfil: usa o padrao do segmento", () => {
  for (const p of [null, {}, { monthlyBudget: null }, { monthlyBudget: 0 }, { monthlyBudget: 50 }, { monthlyBudget: 999999 }, { monthlyBudget: "abc" }])
    assert.deepEqual(orcamentoInicial(p, 3000), { valor: 3000, origem: "segmento" }, JSON.stringify(p));
});
test("orcamento do perfil precisa caber no controle (300 a 15.000)", () => {
  assert.equal(orcamentoDoPerfil({ monthlyBudget: 300 }), 300);
  assert.equal(orcamentoDoPerfil({ monthlyBudget: 15000 }), 15000);
  assert.equal(orcamentoDoPerfil({ monthlyBudget: 15001 }), null);
});
test("fiacao: escolher o segmento no Passo 1 usa o orcamento do perfil, nao def.ui.budget direto", () => {
  const s = readFileSync("client/src/pages/CampaignBuilder.tsx", "utf8");
  assert.match(s, /budget:\s+orcamentoInicial\(clientProfile, def\.ui\.budget\)\.valor/);
  assert.doesNotMatch(s, /budget:\s+def\.ui\.budget,/);
});

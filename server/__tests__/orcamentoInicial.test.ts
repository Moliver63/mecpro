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
  assert.match(s, /valoresDoSegmento\(f, def\.ui, clientProfile, escolhasRef\.current\)/);   // que chama orcamentoInicial (perfil primeiro)
  assert.doesNotMatch(s, /budget:\s+def\.ui\.budget,/);
});

import { valoresDoSegmento, orcamentoDoCartaoDoSegmento } from "../../shared/orcamentoInicial";

const padraoImoveis = { objective: "leads", platform: "meta", budget: 3000, duration: 30 };

test("lote TikTok item 7: com perfil de R$ 1.500, o segmento nao pre-seleciona R$ 3.000", () => {
  const v = valoresDoSegmento({ platform: "meta", budget: 1500 }, padraoImoveis, { monthlyBudget: 1500 });
  assert.equal(v.budget, 1500);
});

test("lote TikTok item 7: o cartao do segmento mostra o mesmo valor que sera pre-selecionado", () => {
  assert.equal(orcamentoDoCartaoDoSegmento({ monthlyBudget: 1500 }, 3000, 1500).valor, 1500);
  assert.equal(orcamentoDoCartaoDoSegmento({ monthlyBudget: 1500 }, 3000, 1500).origem, "perfil");
  assert.equal(orcamentoDoCartaoDoSegmento(null, 3000, 1500).valor, 3000);
  assert.equal(orcamentoDoCartaoDoSegmento({ monthlyBudget: 1500 }, 3000, 4000, { orcamento: true }).valor, 4000);
});

test("orcamento e plataforma que o usuario escolheu nao voltam atras ao clicar em outro segmento", () => {
  const v = valoresDoSegmento({ platform: "tiktok", budget: 2200 }, padraoImoveis, { monthlyBudget: 1500 }, { orcamento: true, plataforma: true });
  assert.equal(v.platform, "tiktok");
  assert.equal(v.budget, 2200);
  const livre = valoresDoSegmento({ platform: "tiktok", budget: 2200 }, padraoImoveis, { monthlyBudget: 1500 });
  assert.equal(livre.platform, "meta");   // sem escolha do usuario, vale o padrao do segmento
});

test("sem orcamento valido no perfil, vale o padrao do segmento", () => {
  assert.equal(valoresDoSegmento({ platform: "meta", budget: 1500 }, padraoImoveis, { monthlyBudget: 50 }).budget, 3000);
  assert.equal(valoresDoSegmento({ platform: "meta", budget: 1500 }, padraoImoveis, null).budget, 3000);
});

test("construtor: o clique no segmento usa o helper, o cartao nao imprime o padrao cru e o perfil que chega depois entra", () => {
  const src = readFileSync(new URL("../../client/src/pages/CampaignBuilder.tsx", import.meta.url), "utf8");
  assert.match(src, /\.\.\.valoresDoSegmento\(f, def\.ui, clientProfile, escolhasRef\.current\)/);
  assert.doesNotMatch(src, /\{def\.ui\.budget\.toLocaleString\(\)\}/);
  assert.match(src, /orcamentoDoCartaoDoSegmento\(clientProfile, def\.ui\.budget/);
  assert.match(src, /orcamentoDoPerfil\(clientProfile\)/);
  assert.match(src, /escolhasRef\.current\.plataforma = true/);
  assert.match(src, /escolhasRef\.current\.orcamento = true/);
});

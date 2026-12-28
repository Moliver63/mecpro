import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plataformaAposMatch, chaveDoMatch, sugestaoDeTroca, plataformaValida } from "../plataformaDoFluxo";

test("o Match nunca troca a plataforma escolhida, do passo 1 ao 8", () => {
  for (const p of ["tiktok", "google", "both", "all", "meta"]) {
    const resultado = { recommended: { platform: "meta", score: 90 }, melhorOpcao: { platform: "meta", score: 90 } };
    assert.equal(plataformaAposMatch(p, resultado), p);
  }
});

test("handleMatch no CampaignBuilder nao grava plataforma recomendada", () => {
  const src = readFileSync(new URL("../../pages/CampaignBuilder.tsx", import.meta.url), "utf8");
  const ini = src.indexOf("async function handleMatch()");
  const corpo = src.slice(ini, src.indexOf("async function horaDoServidor"));
  assert.doesNotMatch(corpo, /platform:\s*result\.recommended/);
  assert.doesNotMatch(corpo, /setForm\(/);
});

test("mudar plataforma, objetivo, orcamento ou duracao invalida o Match antigo", () => {
  const base = { objective: "leads", platform: "tiktok", budget: 1500, duration: 30 };
  assert.equal(chaveDoMatch(base), chaveDoMatch({ ...base }));
  assert.notEqual(chaveDoMatch(base), chaveDoMatch({ ...base, platform: "meta" }));
  assert.notEqual(chaveDoMatch(base), chaveDoMatch({ ...base, budget: 3000 }));
});

test("sugestao de troca so aparece com diferenca relevante e nao troca nada", () => {
  const r = { recommended: { platform: "tiktok", label: "TikTok Ads", score: 60 }, melhorOpcao: { platform: "meta", label: "Meta Ads", score: 85 } };
  assert.match(sugestaoDeTroca("tiktok", r)!, /Sua escolha continua valendo/);
  assert.equal(sugestaoDeTroca("tiktok", { recommended: { platform: "tiktok", score: 80 }, melhorOpcao: { platform: "meta", score: 85 } }), null);
  assert.equal(sugestaoDeTroca("meta", r), null);
});

test("plataformaValida", () => {
  assert.ok(plataformaValida("tiktok"));
  assert.ok(!plataformaValida("orkut"));
});

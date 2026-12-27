import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { perfilSemRegiao, regiaoDoConcorrente, prontidaoDoModulo3, concorrenteAnalisado, AVISO_SEM_CIDADE } from "../../shared/competitorRegion";

test("negocio local sem cidade pede aviso antes da descoberta; nacional nao", () => {
  assert.ok(perfilSemRegiao({ businessScope: "local", city: "" }));
  assert.ok(perfilSemRegiao({ businessScope: null, city: null }));        // padrao do schema e local
  assert.ok(perfilSemRegiao(null));
  assert.ok(!perfilSemRegiao({ businessScope: "local", city: "Balneário Camboriú" }));
  assert.ok(!perfilSemRegiao({ businessScope: "national" }));
  assert.ok(perfilSemRegiao({ businessScope: "regional" }));
  assert.ok(!perfilSemRegiao({ businessScope: "regional", state: "SC" }));
  assert.match(AVISO_SEM_CIDADE, /cidade/);
});

test("marca concorrente fora da regiao sem depender de segmento", () => {
  const perfil = { businessScope: "local", city: "Balneário Camboriú", state: "SC" };
  assert.equal(regiaoDoConcorrente({ city: "Balneario Camboriu", state: "SC" }, perfil), "na_regiao");   // sem acento
  assert.equal(regiaoDoConcorrente({ city: "Itajaí", state: "Santa Catarina" }, perfil), "mesma_regiao_ampla");
  assert.equal(regiaoDoConcorrente({ city: "São Paulo", state: "SP" }, perfil), "fora_da_regiao");
  assert.equal(regiaoDoConcorrente({}, perfil), "nao_informada");
  assert.equal(regiaoDoConcorrente({ city: "Natal", state: "RN" }, { businessScope: "national" }), "nao_se_aplica");
  assert.equal(regiaoDoConcorrente({ state: "RS" }, { businessScope: "regional", state: "SC" }), "fora_da_regiao");
});

test("Modulo 3: sem concorrente analisado = dados insuficientes com caminho; com um analisado = ok", () => {
  const vazio = prontidaoDoModulo3([]);
  assert.equal(vazio.estado, "dados_insuficientes");
  assert.match(vazio.caminho, /Módulo 2/);
  const soCadastrado = prontidaoDoModulo3([{ id: 1, name: "A", aiInsights: null, aiAdsAnalyzed: 0 }]);
  assert.equal(soCadastrado.estado, "dados_insuficientes");
  assert.match(soCadastrado.mensagem, /nenhum foi analisado/);
  assert.equal(prontidaoDoModulo3([{ aiInsights: "texto" }, { aiInsights: null }]).estado, "ok");
  assert.ok(concorrenteAnalisado({ aiAdsAnalyzed: 3 }));
  assert.ok(!concorrenteAnalisado({ aiInsights: "  " }));
  assert.equal(prontidaoDoModulo3(undefined).estado, "dados_insuficientes");
});

test("telas: aviso antes de descobrir, 'Analise concluida' so com dados, M4 nao e travado por M3 insuficiente", () => {
  const ca = readFileSync(new URL("../../client/src/pages/CompetitorAnalysis.tsx", import.meta.url), "utf8");
  assert.match(ca, /perfilSemRegiao\(clientProfile/);
  assert.doesNotMatch(ca, /onClick=\{\(\) => \{\s*if \(!clientProfile\)[^}]*discoverMut\.mutate/);
  const mi = readFileSync(new URL("../../client/src/pages/MarketIntelligence.tsx", import.meta.url), "utf8");
  assert.match(mi, /prontidao\.estado === "ok" \? "◎ Análise concluída/);
  const pd = readFileSync(new URL("../../client/src/pages/ProjectDetail.tsx", import.meta.url), "utf8");
  assert.match(pd, /i === 3 && m3Insuficiente/);
  assert.match(pd, /DECISAO DO MICHEL/);
  const rt = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
  assert.match(rt, /regiaoDoConcorrente\(\{ city: s\.city, state: s\.state \}/);
});

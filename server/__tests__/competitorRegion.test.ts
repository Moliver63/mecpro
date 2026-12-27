import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { perfilSemRegiao, regiaoDoConcorrente, prontidaoDoModulo3, concorrenteAnalisado, AVISO_SEM_CIDADE } from "../../shared/competitorRegion";

test("negocio local sem cidade pede aviso antes da descoberta; nacional nao", () => {
  assert.ok(perfilSemRegiao({ businessScope: "local", city: "" }));
  assert.ok(!perfilSemRegiao({ businessScope: null, city: null }));       // escopo nao informado: nao assume local (pergunta no Modulo 1)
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
  assert.match(rt, /filtrarConcorrentesPorRegiao\(suggestions as any\[\], profile as any\)/); // P1-1 substituiu "so marcar" por "descartar fora da regiao"
});

// ── P1-1: so concorrentes da regiao ─────────────────────────────────────────
import { filtrarConcorrentesPorRegiao, lugarDoPerfil } from "../../shared/competitorRegion";
import { readFileSync as lerP11 } from "node:fs";

const perfilBC = { businessScope: "local", city: "Balneário Camboriú", state: "SC" };
const bahia = ["Salvador", "Lauro de Freitas", "Feira de Santana", "Camaçari", "Porto Seguro"].map((c, i) => ({ name: `Bahia ${i}`, city: c, state: "BA" }));

test("P1-1: cinco concorrentes da Bahia para Balneario Camboriu/SC: nenhum e listado e o aviso diz isso", () => {
  const f = filtrarConcorrentesPorRegiao(bahia, perfilBC);
  assert.equal(f.mantidas.length, 0);
  assert.equal(f.removidas.length, 5);
  assert.match(f.aviso || "", /Não encontramos concorrentes em Balneário Camboriú\/SC/);
  assert.match(f.aviso || "", /5 sugestão/);
});

test("P1-1: mistura: so SC fica (mesma cidade e outra cidade de SC), sem UF fica marcado, fora some", () => {
  const f = filtrarConcorrentesPorRegiao([
    { name: "A", city: "Balneário Camboriú", state: "SC" },
    { name: "B", city: "Itajaí", state: "Santa Catarina" },
    { name: "C", city: null, state: null },
    { name: "D", city: "Salvador", state: "BA" },
  ], perfilBC);
  assert.deepEqual(f.mantidas.map((m) => m.name), ["A", "B", "C"]);
  assert.equal(f.mantidas[0].regiao, "na_regiao");
  assert.equal(f.mantidas[1].regiao, "mesma_regiao_ampla");
  assert.equal(f.mantidas[2].regiao, "nao_informada");
  assert.deepEqual(f.removidas.map((m) => m.name), ["D"]);
  assert.match(f.aviso || "", /1 sugestão\(ões\) de outras regiões foram descartadas/);
});

test("P1-1: escopo nacional/global nao filtra; regional filtra por UF", () => {
  assert.equal(filtrarConcorrentesPorRegiao(bahia, { businessScope: "national" }).mantidas.length, 5);
  assert.equal(filtrarConcorrentesPorRegiao(bahia, { businessScope: "global" }).aviso, null);
  const r = filtrarConcorrentesPorRegiao([{ city: "Joinville", state: "SC" }, { city: "Curitiba", state: "PR" }], { businessScope: "regional", state: "SC" });
  assert.equal(r.mantidas.length, 1);
  assert.equal(r.removidas.length, 1);
});

test("P1-1: lista vazia da IA tambem avisa que nada foi encontrado na regiao", () => {
  const f = filtrarConcorrentesPorRegiao([], perfilBC);
  assert.match(f.aviso || "", /Não encontramos concorrentes em Balneário Camboriú\/SC/);
  assert.equal(lugarDoPerfil({ city: "", state: "" }), "a região do cliente");
});

test("P1-1: roteador usa o filtro (nao so a marca) e o prompt exige a regiao", () => {
  const rt = lerP11(new URL("../_core/router.ts", import.meta.url), "utf8");
  assert.match(rt, /filtrarConcorrentesPorRegiao\(suggestions as any\[\], profile as any\)/);
  assert.match(rt, /return \{ suggestions: marcadas, avisos \};/);
  const ai = lerP11(new URL("../ai.ts", import.meta.url), "utf8");
  assert.match(ai, /NUNCA traga empresas de outro estado/);
});

// ── Ajuste 1 (27/12 20:53): o filtro depende do escopo do atendimento ───────
import { perfilSemEscopo, AVISO_SEM_ESCOPO } from "../../shared/competitorRegion";

const mistura = [
  { name: "SC", city: "Itajaí", state: "SC" }, { name: "BA", city: "Salvador", state: "BA" }, { name: "SP", city: "Campinas", state: "SP" },
];

test("escopo LOCAL: so a regiao (SC) fica", () => {
  const f = filtrarConcorrentesPorRegiao(mistura, { businessScope: "local", city: "Balneário Camboriú", state: "SC" });
  assert.deepEqual(f.mantidas.map((m) => m.name), ["SC"]);
  assert.equal(f.removidas.length, 2);
});

test("escopo REGIONAL: so o estado fica", () => {
  const f = filtrarConcorrentesPorRegiao(mistura, { businessScope: "regional", state: "SC" });
  assert.deepEqual(f.mantidas.map((m) => m.name), ["SC"]);
});

test("escopo NACIONAL (venda online / entrega para o pais): mantem concorrentes de outras regioes, sem aviso de descarte", () => {
  const f = filtrarConcorrentesPorRegiao(mistura, { businessScope: "national", city: "Balneário Camboriú", state: "SC" });
  assert.equal(f.mantidas.length, 3);
  assert.equal(f.removidas.length, 0);
  assert.equal(f.aviso, null);
  assert.ok(f.mantidas.every((m) => m.regiao === "nao_se_aplica"));
});

test("escopo NAO INFORMADO: nao filtra, avisa para informar no Modulo 1 (nao assume 'local')", () => {
  for (const p of [{ businessScope: null, city: "X", state: "SC" }, { businessScope: "", state: "SC" }, { businessScope: "qualquer" }, null]) {
    assert.equal(perfilSemEscopo(p as any), true);
    assert.equal(filtrarConcorrentesPorRegiao(mistura, p as any).mantidas.length, 3);
  }
  assert.equal(perfilSemEscopo({ businessScope: "local" }), false);
  assert.match(AVISO_SEM_ESCOPO, /Módulo 1/);
});

test("Modulo 1 pergunta o escopo (sem valor pre-selecionado e bloqueia salvar sem ele); descoberta avisa e o prompt nacional prioriza o segmento", () => {
  const cp = readFileSync(new URL("../../client/src/pages/ClientProfile.tsx", import.meta.url), "utf8");
  assert.match(cp, /value=\{\(form as any\)\.businessScope \?\? ""\}/);
  assert.match(cp, /<option value="" disabled>Selecione/);
  assert.match(cp, /Informe o escopo do negócio/);
  const ca = readFileSync(new URL("../../client/src/pages/CompetitorAnalysis.tsx", import.meta.url), "utf8");
  assert.match(ca, /perfilSemEscopo\(clientProfile as any\)/);
  const ai = readFileSync(new URL("../ai.ts", import.meta.url), "utf8");
  assert.match(ai, /QUALQUER região do país, priorizando os do MESMO segmento/);
});

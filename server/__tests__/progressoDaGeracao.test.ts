import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { iniciarGeracao, registrarEtapa, lerGeracao, concluirGeracao, _limparParaTeste } from "../generationStatus";
import { andamentoDaEtapa, ETAPAS_DA_GERACAO } from "../../shared/generationStages";

test("sem etapa: iniciando, percentual baixo", () => {
  _limparParaTeste();
  iniciarGeracao(1, 7);
  const s: any = lerGeracao(1, 7, 0);
  assert.equal(s.estado, "gerando");
  assert.equal(s.indice, 0);
  assert.equal(s.rotulo, "Iniciando a geração");
});

test("etapas so avancam e o percentual nunca chega a 100 antes de concluir", () => {
  _limparParaTeste();
  const t = iniciarGeracao(1, 7);
  let ultimo = 0;
  for (const e of ETAPAS_DA_GERACAO) {
    registrarEtapa(1, 7, t, e);
    const s: any = lerGeracao(1, 7, 0);
    assert.equal(s.etapa, e);
    assert.ok(s.percentual > ultimo && s.percentual < 100);
    ultimo = s.percentual;
  }
  registrarEtapa(1, 7, t, "briefing"); // tentativa de voltar
  assert.equal((lerGeracao(1, 7, 0) as any).etapa, "salvando");
  assert.equal(andamentoDaEtapa("salvando").total, 5);
});

test("etapa de geracao antiga nao mexe na nova nem na concluida", () => {
  _limparParaTeste();
  const antiga = iniciarGeracao(1, 7, 1000);
  const nova = iniciarGeracao(1, 7, 2000);
  registrarEtapa(1, 7, antiga, "textos");
  assert.equal((lerGeracao(1, 7, 0, 2500) as any).indice, 0);
  concluirGeracao(1, 7, nova, 5);
  registrarEtapa(1, 7, nova, "textos");
  assert.equal((lerGeracao(1, 7, 0, 2500) as any).estado, "concluida");
});

test("fiacao: ai.ts reporta as 5 etapas, router repassa, telas usam esqueleto e progresso", () => {
  const ai = readFileSync("server/ai.ts", "utf8");
  for (const e of ETAPAS_DA_GERACAO) assert.match(ai, new RegExp(`onEtapa\\?\\.\\("${e}"\\)`), e);
  assert.match(readFileSync("server/_core/router.ts", "utf8"), /onEtapa:\s+\(etapa: EtapaDaGeracao\) => registrarEtapa/);
  assert.match(readFileSync("client/src/pages/CampaignBuilder.tsx", "utf8"), /<ProgressoDaGeracao andamento=\{andamentoGeracao\}/);
  for (const f of ["Dashboard", "Projects", "Settings"]) {
    const s = readFileSync(`client/src/pages/${f}.tsx`, "utf8");
    assert.match(s, /Esqueleto/, f);
    assert.doesNotMatch(s, />Carregando(\.\.\.| campanhas\.\.\.)<\/div>/, `${f} ainda tem "Carregando..." solto`);
  }
});

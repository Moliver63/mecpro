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

import { atividadeDeGeracaoDoUsuario } from "../generationStatus";

test("avatar: atividade so do proprio usuario; gerando enquanto roda e horario ao concluir", () => {
  _limparParaTeste();
  assert.deepEqual({ ...atividadeDeGeracaoDoUsuario(1), agora: 0 }, { gerando: false, concluidaEm: null, agora: 0 });
  const t = iniciarGeracao(1, 7);
  iniciarGeracao(2, 9);
  assert.equal(atividadeDeGeracaoDoUsuario(1).gerando, true);
  assert.equal(atividadeDeGeracaoDoUsuario(3).gerando, false); // usuario sem geracao
  concluirGeracao(1, 7, t, 55);
  const a = atividadeDeGeracaoDoUsuario(1);
  assert.equal(a.gerando, false);
  assert.ok(typeof a.concluidaEm === "number" && a.concluidaEm <= a.agora);
  assert.equal(atividadeDeGeracaoDoUsuario(2).gerando, true); // a do outro usuario nao mistura
  assert.equal(atividadeDeGeracaoDoUsuario(2).concluidaEm, null);
});

test("avatar: geracao antiga (>30 min) nao deixa o avatar pensando para sempre", () => {
  _limparParaTeste();
  const t0 = iniciarGeracao(1, 7, 1_000);
  assert.equal(atividadeDeGeracaoDoUsuario(1, 1_000 + 31 * 60_000).gerando, false);
  assert.ok(t0);
});

test("avatar: endpoint existe, autenticado, e so devolve a atividade do proprio usuario", () => {
  const s = readFileSync("server/_core/index.ts", "utf8");
  const i = s.indexOf("generation-activity");
  assert.ok(i > 0);
  const bloco = s.slice(i, i + 900);
  assert.match(bloco, /userIdDoPayload\(payload\)/);
  assert.match(bloco, /atividadeDeGeracaoDoUsuario\(userId\)/);
});

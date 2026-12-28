import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { acompanharGeracao, iniciarGeracao, lerGeracao, _limparParaTeste } from "../generationStatus";
import { classificarErroDeGeracao, mensagemDeGeracaoParaOUsuario } from "../../shared/generationErrors";

const mk = () => { const logs: any[] = []; return { logs, log: { error: (a: string, m: string, d?: any) => logs.push({ a, m, d }) } }; };

test("rejeicao: registra erro e loga a causa", async () => {
  _limparParaTeste();
  const { logs, log } = mk();
  const t = iniciarGeracao(1, 9);
  await assert.rejects(acompanharGeracao(1, 9, t, Promise.reject(new Error("Quality gate: falhou")), log));
  assert.equal(lerGeracao(1, 9, 0)?.estado, "erro");
  assert.equal(logs.length, 1);
  assert.match(String(logs[0].d.erro), /Quality gate/);
});

test("resolveu sem campanha: vira erro SEM_CAMPANHA com log", async () => {
  _limparParaTeste();
  const { logs, log } = mk();
  const t = iniciarGeracao(1, 9);
  await assert.rejects(acompanharGeracao(1, 9, t, Promise.resolve(null as any), log));
  const s: any = lerGeracao(1, 9, 0);
  assert.equal(s.estado, "erro");
  assert.equal(s.codigo, "SEM_CAMPANHA");
  assert.match(s.mensagem, /sem criar nenhuma campanha/);
  assert.equal(logs[0].d.codigo, "SEM_CAMPANHA");
});

test("com campanha: concluida, sem log de erro", async () => {
  _limparParaTeste();
  const { logs, log } = mk();
  const t = iniciarGeracao(1, 9);
  await acompanharGeracao(1, 9, t, Promise.resolve({ id: 836 }), log);
  assert.equal((lerGeracao(1, 9, 0) as any)?.estado, "concluida");
  assert.equal(logs.length, 0);
});

test("limite de 20 chamadas: usuario ve os cards sem roteiro, nao a mensagem generica", async () => {
  _limparParaTeste();
  const e = new Error("CREATIVE_REPAIR_REQUIRED: Limite de 20 chamadas de IA para reparar roteiros atingido. Cards sem roteiro: 2, 5. detalhe interno secreto");
  assert.equal(classificarErroDeGeracao(e), "ROTEIRO_LIMITE");
  const m = mensagemDeGeracaoParaOUsuario(e);
  assert.match(m, /Cards sem roteiro: 2, 5\./);
  assert.doesNotMatch(m, /secreto/);
  const { log } = mk();
  const t = iniciarGeracao(1, 9);
  await assert.rejects(acompanharGeracao(1, 9, t, Promise.reject(e), log));
  assert.match((lerGeracao(1, 9, 0) as any).mensagem, /Cards sem roteiro: 2, 5\./);
});

test("fiacao: router usa acompanharGeracao e cliente usa o relogio do servidor", () => {
  const r = readFileSync("server/_core/router.ts", "utf8");
  assert.match(r, /acompanharGeracao\(ctx\.user\.id/);
  assert.match(readFileSync("server/_core/index.ts", "utf8"), /generation-clock/);
  assert.match(readFileSync("client/src/pages/CampaignBuilder.tsx", "utf8"), /startTs = await horaDoServidor\(\)/);
});

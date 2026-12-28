import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { consultarDesfecho } from "../desfechoDaGeracao";

const resp = (corpo: any, ok = true) => Promise.resolve({ ok, json: async () => corpo });
const busca = (status: any, latest: any, statusOk = true) => (url: string) => url.includes("generation-status") ? resp(status, statusOk) : resp(latest);

test("geracao concluida no servidor: nunca 'nao encontrada'", async () => {
  assert.deepEqual(await consultarDesfecho(busca({ estado: "concluida", campaignId: 837 }, null), 130, 1, "x"), { tipo: "concluida", campaignId: 837 });
});
test("sem registro mas campanha nova existe: concluida (campanha 837)", async () => {
  assert.deepEqual(await consultarDesfecho(busca(null, { id: 837 }), 130, 1, "x"), { tipo: "concluida", campaignId: 837 });
});
test("ainda gerando: nao diz que a campanha nao existe", async () => {
  assert.deepEqual(await consultarDesfecho(busca({ estado: "gerando" }, null), 130, 1, "x"), { tipo: "gerando" });
});
test("erro definitivo do servidor vira erro com a mensagem fixa", async () => {
  assert.deepEqual(await consultarDesfecho(busca({ estado: "erro", mensagem: "Falhou X" }, null), 130, 1, "pad"), { tipo: "erro", mensagem: "Falhou X" });
});
test("so sem estado E sem campanha nova: nao_encontrada", async () => {
  assert.deepEqual(await consultarDesfecho(busca(null, null), 130, 1, "x"), { tipo: "nao_encontrada" });
});
test("rede caiu na segunda consulta: nao afirma que nao existe", async () => {
  const f = (url: string) => url.includes("generation-status") ? resp(null) : Promise.reject(new Error("rede"));
  assert.deepEqual(await consultarDesfecho(f as any, 130, 1, "x"), { tipo: "gerando" });
});
test("fiacao: o aviso 'nao encontramos' so sai com desfecho nao_encontrada", () => {
  const s = readFileSync("client/src/pages/CampaignBuilder.tsx", "utf8");
  assert.match(s, /ultimoDesfechoRef\.current === "nao_encontrada"/);
  assert.match(s, /consultarDesfecho\(busca, projectId, afterTs/);
});

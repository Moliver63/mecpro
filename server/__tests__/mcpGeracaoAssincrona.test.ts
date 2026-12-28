import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  iniciarGeracao, registrarEtapa, concluirGeracao, falharGeracao, lerGeracao, _limparParaTeste,
  ESPERA_MAXIMA_DA_MCP_MS, respostaDeGeracaoEmAndamento,
} from "../generationStatus";

beforeEach(() => _limparParaTeste());

test("a espera da MCP fica abaixo do corte de ~50 s do cliente", () => {
  assert.ok(ESPERA_MAXIMA_DA_MCP_MS <= 45_000 && ESPERA_MAXIMA_DA_MCP_MS >= 30_000);
});

test("geracao em andamento: resposta com estado 'gerando', projeto, etapa e proximo passo; sem erro", () => {
  const t0 = iniciarGeracao(7, 130);
  registrarEtapa(7, 130, t0, "textos");
  const r = respostaDeGeracaoEmAndamento(130, "TESTE", lerGeracao(7, 130, t0));
  assert.equal(r.structured.estado, "gerando");
  assert.equal(r.structured.campaignId, null);
  assert.equal(r.structured.projectId, 130);
  assert.equal(r.structured.etapa, "textos");
  assert.ok((r.structured.percentual ?? 0) > 0);
  assert.match(r.text, /continua no servidor/);
  assert.match(r.text, /get_generation_status com projectId 130/);
  assert.doesNotMatch(r.text, /erro de tempo.*demorou|excedeu/i);
});

test("o estado muda para concluida com o id, ou erro com codigo", () => {
  const t0 = iniciarGeracao(7, 130);
  concluirGeracao(7, 130, t0, 841);
  assert.deepEqual(lerGeracao(7, 130, t0), { estado: "concluida", campaignId: 841 });
  const t1 = iniciarGeracao(7, 131);
  falharGeracao(7, 131, t1, new Error("FACT_CONFLICT: preco"));
  assert.equal(lerGeracao(7, 131, t1)?.estado, "erro");
});

test("estado de um usuario nao aparece para outro", () => {
  const t0 = iniciarGeracao(7, 130);
  assert.equal(lerGeracao(8, 130, t0), null);
});

test("generate_campaign da MCP: espera limitada, geracao acompanhada, sem timeout que rejeita; tool de consulta registrada", () => {
  const src = readFileSync("server/mcpServer.ts", "utf8");
  assert.ok(!src.includes("timeoutPromise"), "o timeout que rejeitava foi removido");
  assert.match(src, /acompanharGeracao\(userId, input\.projectId, iniciadoEm, campaignPromiseBruta/);
  assert.match(src, /campaignPromise\.catch\(\(\) => \{\}\)/);
  assert.match(src, /respostaDeGeracaoEmAndamento\(input\.projectId, input\.name/);
  assert.match(src, /"get_generation_status"/);
  assert.match(src, /onEtapa: \(etapa: any\) => registrarEtapa/);
  const i = src.indexOf("respostaDeGeracaoEmAndamento(input.projectId");
  assert.doesNotMatch(src.slice(i, i + 400), /isError: true/);
});

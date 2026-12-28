import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classificarErroDeGeracao, MENSAGEM_DE_ERRO_DE_GERACAO, ehErroDeDemora } from "../../shared/generationErrors";
import { iniciarGeracao, concluirGeracao, falharGeracao, lerGeracao, _limparParaTeste } from "../generationStatus";

test("erros do servidor viram mensagem fixa em portugues, sem texto cru", () => {
  const casos: Array<[string, keyof typeof MENSAGEM_DE_ERRO_DE_GERACAO]> = [
    ["CREATIVE_REPAIR_REQUIRED: card 1: headline: ao menos 40", "CREATIVE_REPAIR_REQUIRED"],
    ["FACT_CONFLICT: criativos contém informações não confirmadas", "FACT_CONFLICT"],
    ["QUALITY_GATE_CONFLICT: criativos insuficientes", "QUALITY_GATE"],
    ["PROVIDERS_UNAVAILABLE: não foi possível gerar", "IA_INDISPONIVEL"],
    ["boom inesperado", "DESCONHECIDO"],
  ];
  for (const [msg, esperado] of casos) {
    const c = classificarErroDeGeracao(new Error(msg));
    assert.equal(c, esperado);
    assert.doesNotMatch(MENSAGEM_DE_ERRO_DE_GERACAO[c], /CREATIVE_REPAIR|FACT_CONFLICT|QUALITY_GATE|headline|card \d/);
  }
});

test("demora de rede e distinguida de erro definitivo", () => {
  assert.ok(ehErroDeDemora("A geração demorou mais que o esperado"));
  assert.ok(ehErroDeDemora("Failed to fetch"));
  assert.ok(!ehErroDeDemora("FACT_CONFLICT: x"));
});

test("estado da geracao: erro definitivo aparece como erro (cliente nao precisa esperar 60s)", () => {
  _limparParaTeste();
  const t = iniciarGeracao(1, 10, 1000);
  assert.equal((lerGeracao(1, 10, 0, 1500) as any)?.estado, "gerando");
  falharGeracao(1, 10, t, new Error("FACT_CONFLICT: preco"));
  const r: any = lerGeracao(1, 10, 0, 2000);
  assert.equal(r.estado, "erro");
  assert.equal(r.codigo, "FACT_CONFLICT");
  assert.equal(r.mensagem, MENSAGEM_DE_ERRO_DE_GERACAO.FACT_CONFLICT);
});

test("estado: conclusao tardia (apos timeout) e lida; usuarios e projetos nao se misturam", () => {
  _limparParaTeste();
  const t = iniciarGeracao(1, 10, 1000);
  concluirGeracao(1, 10, t, 77);
  assert.deepEqual(lerGeracao(1, 10, 0, 2000), { estado: "concluida", campaignId: 77 });
  assert.equal(lerGeracao(2, 10, 0, 2000), null);
  assert.equal(lerGeracao(1, 11, 0, 2000), null);
});

test("estado: geracao nova nao e sobrescrita por resultado atrasado da anterior; registro velho e ignorado", () => {
  _limparParaTeste();
  const antiga = iniciarGeracao(1, 10, 1000);
  const nova = iniciarGeracao(1, 10, 5000);
  falharGeracao(1, 10, antiga, new Error("FACT_CONFLICT"));
  assert.equal((lerGeracao(1, 10, 0, 6000) as any)?.estado, "gerando");
  assert.equal(lerGeracao(1, 10, nova + 1, 6000), null);       // 'after' mais novo que o registro
  assert.equal(lerGeracao(1, 10, 0, nova + 31 * 60_000), null); // expirado
});

test("CampaignBuilder: erro definitivo nao dispara polling e o polling consulta o estado do servidor", () => {
  const tela = readFileSync(new URL("../../client/src/pages/CampaignBuilder.tsx", import.meta.url), "utf8");
  assert.match(tela, /erroDaGeracaoRef\.current !== "definitivo"/);
  // A consulta ao estado do servidor foi extraida para client/src/lib/desfechoDaGeracao.ts (auditoria 28/12, 2c).
  assert.match(tela, /consultarDesfecho\(busca, projectId, afterTs/);
  assert.match(readFileSync(new URL("../../client/src/lib/desfechoDaGeracao.ts", import.meta.url), "utf8"), /generation-status/);
  assert.doesNotMatch(tela, /pollForCampaign/);
  const rota = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
  assert.match(rota, /MENSAGEM_DE_ERRO_DE_GERACAO\[codigo\]/);
});

import { mensagemDeGeracaoParaOUsuario, MENSAGEM_DE_ERRO_DE_GERACAO as MSG, ehErroDeDemora as demora } from "../../shared/generationErrors";

test("cliente mostra a mensagem fixa que o servidor ja devolveu (nao cai em DESCONHECIDO)", () => {
  for (const [k, texto] of Object.entries(MSG)) {
    assert.equal(mensagemDeGeracaoParaOUsuario(new Error(texto)), texto, k);
  }
});

test("mensagens proprias do servidor (limite, briefing, geracao duplicada) chegam ao usuario", () => {
  const e: any = new Error("Geração já em andamento para este projeto. Aguarde alguns segundos.");
  e.data = { code: "TOO_MANY_REQUESTS" };
  assert.equal(mensagemDeGeracaoParaOUsuario(e), e.message);
});

test("erro sem origem no servidor ou cru vira mensagem fixa; 500 generico nao repassa texto", () => {
  assert.equal(mensagemDeGeracaoParaOUsuario(new Error("TypeError: x is undefined at ai.ts:10")), MSG.DESCONHECIDO);
  const e: any = new Error("RAW provider stack"); e.data = { code: "INTERNAL_SERVER_ERROR" };
  assert.equal(mensagemDeGeracaoParaOUsuario(e), MSG.DESCONHECIDO);
});

test("falhas de rede e gateway (Safari, 502/504 em HTML) contam como demora, com polling", () => {
  for (const t of ["Load failed", "502 Bad Gateway", "Gateway Time-out", "Unexpected token '<', \"<html>\"", "ECONNRESET"]) assert.ok(demora(t), t);
  assert.ok(!demora(MSG.FACT_CONFLICT));
});

test("CampaignBuilder usa mensagemDeGeracaoParaOUsuario no erro definitivo", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../client/src/pages/CampaignBuilder.tsx", import.meta.url), "utf8");
  assert.match(src, /toast\.error\(mensagemDeGeracaoParaOUsuario\(e\)/);
});

test("validacao zod (JSON com path e nome de campo) nao vai para a tela", () => {
  const e: any = new Error('[{"code":"invalid_type","path":["budget"],"message":"Required"}]');
  e.data = { code: "BAD_REQUEST" };
  assert.equal(mensagemDeGeracaoParaOUsuario(e), MSG.DESCONHECIDO);
});

test("router: erro cru de gateway vira DESCONHECIDO no servidor (a mensagem TIMEOUT promete verificacao que o cliente nao faz)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
  assert.match(src, /let codigo = classificarErroDeGeracao\(e\);\s*\/\/[^\n]*\n\s*if \(codigo === "TIMEOUT"\) codigo = "DESCONHECIDO";/);
});

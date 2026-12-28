import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extrairBriefingDeTextoLivre as ext, numeroBR, resumoDoRegistro } from "../chatFreeText";
import { localConversationReply } from "../chatReasoning";
import { mergeChatBriefing } from "../chatBriefing";

test("frase real: R$ 1.500, R$ 50 por dia, 30 dias, Balneário Camboriú", () => {
  const r = ext("R$ 1.500, R$ 50 por dia, 30 dias, Balneário Camboriú");
  assert.deepEqual(r.patch, { durationDays: 30, budget: 1500, city: "Balneário Camboriú" });
  assert.deepEqual(r.duvidas, []);
});

test("so valor diario + dias: calcula o TOTAL (budget do briefing e sempre total)", () => {
  assert.deepEqual(ext("50 reais por dia durante 20 dias").patch, { durationDays: 20, budget: 1000 });
});

test("diario sem duracao: nao inventa total, explica o que falta", () => {
  const r = ext("quero gastar R$ 50 por dia");
  assert.equal(r.patch.budget, undefined);
  assert.match(r.duvidas.join(" "), /falta a duração/);
});

test("total incoerente com diario x dias: nao registra valor em reais", () => {
  const r = ext("R$ 1.500 total, R$ 100 por dia, 30 dias");
  assert.equal(r.patch.budget, undefined);
  assert.equal(r.patch.durationDays, 30);
  assert.match(r.duvidas.join(" "), /não bate/);
});

test("dois valores soltos sem papel: ambiguo, nada registrado", () => {
  const r = ext("tenho R$ 300 e R$ 900");
  assert.equal(r.patch.budget, undefined);
  assert.ok(r.duvidas.length > 0);
});

test("plataforma, objetivo e cidade/UF explicitos", () => {
  const r = ext("Quero vendas no Instagram, 2 mil reais no total por 15 dias em Joinville/SC");
  assert.deepEqual(r.patch, { durationDays: 15, budget: 2000, platform: "meta", objective: "sales", city: "Joinville/SC" });
});

test("duas plataformas ou duas duracoes: nao registra e avisa", () => {
  assert.equal(ext("meta e google").patch.platform, undefined);
  assert.match(ext("meta e google").duvidas.join(" "), /mais de uma plataforma/);
  const d = ext("30 dias ou 60 dias");
  assert.equal(d.patch.durationDays, undefined);
  assert.match(d.duvidas.join(" "), /mais de uma duração/);
});

test("conversa comum nao registra nada (sem falso positivo)", () => {
  for (const t of ["oi tudo bem", "Tenho uma loja de sapatos", "Preciso de ajuda", "Meu apartamento tem 3 suítes e 2 vagas", "Rua 902 número 50"]) {
    const r = ext(t);
    assert.deepEqual(r.patch, {}, t);
  }
});

test("numero em formato brasileiro", () => {
  assert.equal(numeroBR("1.500"), 1500);
  assert.equal(numeroBR("1.500,50"), 1500.5);
  assert.equal(numeroBR("50"), 50);
  assert.equal(numeroBR("2", true), 2000);
  assert.equal(numeroBR("abc"), null);
});

test("resposta sem IA: resume o que registrou, nao promete registrar depois e nao repergunta o que ja entendeu", () => {
  const texto = "R$ 1.500, R$ 50 por dia, 30 dias, Balneário Camboriú";
  const registro = ext(texto);
  const briefing = mergeChatBriefing({}, registro.patch);
  const r = localConversationReply(texto, briefing, { registro });
  assert.match(r, /Registrei no briefing/);
  assert.match(r, /Orçamento total: R\$ 1\.500/);
  assert.match(r, /Duração: 30 dias/);
  assert.match(r, /Região: Balneário Camboriú/);
  assert.doesNotMatch(r, /eu registro assim que a IA voltar/);
  // faltam so os campos que realmente nao foram ditos
  assert.match(r, /Ainda faltam: .*Projeto/);
  assert.doesNotMatch(r, /Ainda faltam:[^\n]*Orcamento total/);
  assert.doesNotMatch(r, /Ainda faltam:[^\n]*Duracao/);
});

test("quando nada pode ser extraido, a resposta nao afirma que registrou", () => {
  const registro = ext("quero fazer uma campanha");
  const r = localConversationReply("quero fazer uma campanha", {}, { registro });
  assert.doesNotMatch(r, /Registrei no briefing/);
  assert.doesNotMatch(r, /eu registro assim que a IA voltar/);
});

test("chat.ts grava no briefing ANTES de responder (so afirma o que foi gravado)", () => {
  const src = readFileSync(new URL("../chat.ts", import.meta.url), "utf8");
  const i = src.indexOf("function responderLocal");
  const trecho = src.slice(i, i + 900);
  assert.ok(trecho.indexOf("mergeChatBriefing") > -1 && trecho.indexOf("mergeChatBriefing") < trecho.indexOf("localConversationReply"));
});

test("resumo lista duvidas separadas dos registrados", () => {
  const s = resumoDoRegistro({ patch: {}, registrados: ["Duração: 30 dias"], duvidas: ["mais de uma plataforma citada (Meta e Google)"] });
  assert.match(s, /Registrei no briefing:[\s\S]*Duração[\s\S]*Não registrei:[\s\S]*plataforma/);
});

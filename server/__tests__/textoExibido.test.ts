import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preencherPlaceholders, semPlaceholderParaExibir, temPlaceholder, cortarNaPalavra, textoDeExibicao, ctaParaExibir, preencherCard } from "../../shared/textoExibido";

const dados = { cidade: "Balneário Camboriú", preco: "R$ 1.900", valor: "R$ 1.900", empresa: "Morebem", produto: "apartamentos de alto padrão" };

test("P1-3: [cidade], [preço], [valor] e variantes sao preenchidos com os dados do perfil", () => {
  const r = preencherPlaceholders("Viva em [cidade] por [preço]. {valor} na {{empresa}}. [Produto] com vista.", dados);
  assert.equal(r.texto, "Viva em Balneário Camboriú por R$ 1.900. R$ 1.900 na Morebem. apartamentos de alto padrão com vista.");
  assert.deepEqual(r.pendentes, []);
  assert.equal(temPlaceholder(r.texto), false);
});

test("P1-3: variavel sem dado fica pendente (e nunca e inventada)", () => {
  const r = preencherPlaceholders("Visite [cidade] e veja [preço]", { cidade: "Itajaí" });
  assert.equal(r.texto, "Visite Itajaí e veja [preço]");
  assert.deepEqual(r.pendentes, ["preço"]);
});

test("P1-3: para exibir, nenhum colchete/chave sobra e a pontuacao nao fica solta", () => {
  const t = semPlaceholderParaExibir("A partir de [valor] , venha para [cidade]! EMPRESA_AQUI {preço}");
  assert.doesNotMatch(t, /[\[\]{}]|_AQUI/);
  assert.doesNotMatch(t, /\s[,.!?]/);
  assert.equal(semPlaceholderParaExibir("Texto limpo."), "Texto limpo.");
});

test("P1-3: corte na palavra, nunca no meio ('frente ao ma')", () => {
  const original = "Apartamentos de alto padrão frente ao mar em Balneário Camboriú";
  const c = cortarNaPalavra(original, 40);
  assert.ok(c.length <= 40, c);
  assert.ok(c.endsWith("…"));
  const semReticencias = c.slice(0, -1);
  assert.ok(original.startsWith(semReticencias), "e prefixo do original");
  assert.ok(/\s/.test(original.charAt(semReticencias.length)) || semReticencias.length === original.length, `terminou no meio da palavra: ${c}`);
  assert.equal(cortarNaPalavra("curto", 40), "curto");
  assert.equal(cortarNaPalavra("palavra enorme", 5).length <= 5, true);
  assert.equal(textoDeExibicao("Veja [valor] frente ao mar agora mesmo", 20).includes("["), false);
});

test("P1-3: CTA em codigo vira portugues; objetivo WhatsApp vira CTA de WhatsApp", () => {
  assert.equal(ctaParaExibir("LEARN_MORE"), "Saiba mais");
  assert.equal(ctaParaExibir("LEARN_MORE", "whatsapp"), "Conversar no WhatsApp");
  assert.equal(ctaParaExibir("WHATSAPP_MESSAGE"), "Conversar no WhatsApp");
  assert.equal(ctaParaExibir("", "WhatsApp"), "Conversar no WhatsApp");
  assert.equal(ctaParaExibir("GET_QUOTE", "whatsapp"), "Pedir orçamento");
  assert.equal(ctaParaExibir(""), "Saiba mais");
  assert.doesNotMatch(ctaParaExibir("CODIGO_NOVO_DA_META"), /[A-Z]{3,}_/);
});

test("P1-3: preencherCard preenche todos os campos de texto e marca o que ficou pendente", () => {
  const { card, pendentes } = preencherCard({ headline: "Morar em [cidade]", copy: "Por [valor] ou [entrada]", cta: "LEARN_MORE", id: 3 }, { cidade: "Balneário Camboriú", valor: "R$ 1.900" });
  assert.equal(card.headline, "Morar em Balneário Camboriú");
  assert.equal(card.copy, "Por R$ 1.900 ou [entrada]");
  assert.equal(card.id, 3);
  assert.deepEqual(pendentes, ["entrada"]);
  assert.deepEqual((card as any).placeholdersPendentes, ["entrada"]);
});

test("P1-3: servidor preenche ao gerar e a tela usa o texto de exibicao (sem slice cru nos cards)", () => {
  const ai = readFileSync(new URL("../ai.ts", import.meta.url), "utf8");
  assert.match(ai, /preencherCard\(c, \{ cidade: context\?\.city/);
  const cr = readFileSync(new URL("../../client/src/pages/CampaignResult.tsx", import.meta.url), "utf8");
  assert.match(cr, /textoDeExibicao\(cr\.copy \|\| cr\.hook \|\| "", 90\)/);
  assert.match(cr, /ctaParaExibir\(cr\.cta/);
  assert.doesNotMatch(cr, /\(cr\.copy \|\| cr\.hook \|\| ""\)\.slice\(0, 90\)/);
  assert.doesNotMatch(cr, /String\(creative\?\.copy \|\| creative\?\.bodyText \|\| ""\)\.slice\(0, 110\)/);
});

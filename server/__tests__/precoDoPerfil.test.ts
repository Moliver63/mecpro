import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { removerPrecosForaDoPerfil, valoresEmDinheiro, notaDePrecoRemovido } from "../precoDoPerfil";
import { buildCampaignFacts, validateCampaignFactIntegrity } from "../campaignFactGuard";

const PERFIL_130 = {
  companyName: "Imobiliária Teste BC", niche: "Imobiliária — venda de apartamentos em Balneário Camboriú", monthlyBudget: 1500,
  productService: "Apartamentos de 2 e 3 quartos à venda em Balneário Camboriú, próximos à praia, para morar ou investir.",
};
const EXTRA = "Raio de 15km em Balneário Camboriú. Apartamentos de 2 e 3 quartos. A partir de R$ 850.000. Condições de pagamento facilitadas.";

test("839: 'a partir de R$ 850.000' fora do perfil sai do texto livre; o resto fica", () => {
  const r = removerPrecosForaDoPerfil(EXTRA, PERFIL_130);
  assert.doesNotMatch(r.texto, /850|R\$/);
  assert.match(r.texto, /Raio de 15km/);
  assert.match(r.texto, /Condições de pagamento facilitadas/);
  assert.equal(r.removidos.length, 1);
  assert.match(r.removidos[0], /850\.000/);
});

test("preco que o perfil tem fica; formas escritas de outro jeito tambem sao reconhecidas", () => {
  const comPreco = { ...PERFIL_130, productService: "Apartamentos a partir de R$ 850.000 em BC" };
  assert.equal(removerPrecosForaDoPerfil(EXTRA, comPreco).removidos.length, 0);
  assert.match(removerPrecosForaDoPerfil(EXTRA, comPreco).texto, /R\$ 850\.000/);
  assert.deepEqual(valoresEmDinheiro("850 mil reais; R$ 1.500,50; 2 milhões de reais; 300 reais"), [850000, 1500.5, 2000000, 300]);
  const r = removerPrecosForaDoPerfil("Entrada de 850 mil reais e parcelas de R$ 4.200,00.", PERFIL_130);
  assert.equal(r.removidos.length, 2);
  assert.doesNotMatch(r.texto, /mil reais|4\.200/);
});

test("sem preco no texto nada muda; nota so aparece com remocao", () => {
  const r = removerPrecosForaDoPerfil("Atendimento personalizado em BC", PERFIL_130);
  assert.deepEqual(r, { texto: "Atendimento personalizado em BC", removidos: [] });
  assert.equal(notaDePrecoRemovido([]), "");
  assert.match(notaDePrecoRemovido(["A partir de R$ 850.000"]), /não consta do perfil/);
});

test("sem o preco nos fatos, um card que o cite e barrado pelo Fact Guard (imoveis e outro segmento)", () => {
  const limpo = removerPrecosForaDoPerfil(EXTRA, PERFIL_130).texto;
  const facts = buildCampaignFacts({ input: { objective: "leads", extraContext: limpo } as any, clientProfile: PERFIL_130 as any, segment: "imoveis_venda" });
  assert.equal(facts.realEstate.price, undefined);
  assert.equal(facts.genericProductPrice, undefined);
  const card = { headline: "Apartamentos BC: A partir de R$ 850.000", copy: "Condições facilitadas." };
  const v = validateCampaignFactIntegrity([card], facts);
  assert.equal(v.status, "failed");
  assert.ok(v.conflicts.some((c) => c.reason === "price_not_confirmed_in_current_briefing"));
  const ecom = { companyName: "Loja X", niche: "moda feminina", productService: "Vestidos de festa" };
  const e = removerPrecosForaDoPerfil("Vestidos por apenas R$ 199,90 hoje", ecom);
  assert.doesNotMatch(e.texto, /199/);
  const f2 = buildCampaignFacts({ input: { extraContext: e.texto } as any, clientProfile: ecom as any, segment: "moda_varejo" });
  assert.equal(validateCampaignFactIntegrity([{ headline: "Vestidos por R$ 199,90" }], f2).status, "failed");
});

test("a chamada MCP limpa o texto livre antes de gerar e avisa o chamador", () => {
  const src = readFileSync("server/mcpServer.ts", "utf8");
  assert.match(src, /removerPrecosForaDoPerfil\(input\.extraContext \|\| "", clientProfile\)/);
  assert.match(src, /semPreco\.texto,/);
  assert.match(src, /\$\{notaDePreco\}/);
});

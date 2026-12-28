import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { publicoDoSegmento, segmentoSemCarrinho } from "../../shared/publicoPorSegmento";

const BOF_839 = "Público que visitou a página de apartamentos à venda em Balneário Camboriú, adicionou ao carrinho (se aplicável) ou iniciou o processo de contato. Alcance de 15km em Balneário Camboriú.";

test("imoveis: BOF da 839 perde o carrinho e ganha o gesto do segmento", () => {
  const r = publicoDoSegmento(BOF_839, "imoveis_venda");
  assert.doesNotMatch(r, /carrinho|checkout|se aplicável/i);
  assert.match(r, /pediu informações sobre o imóvel ou iniciou o processo de contato/);
  assert.match(r, /Alcance de 15km/);
});

test("e-commerce e infoproduto mantem carrinho e checkout; segmento desconhecido nao e reescrito", () => {
  const ecom = "Visitantes que adicionaram produtos ao carrinho nos últimos 7 dias e quem iniciou checkout";
  assert.equal(publicoDoSegmento(ecom, "ecommerce"), ecom);
  assert.equal(publicoDoSegmento(ecom, "moda_varejo"), ecom);
  assert.equal(publicoDoSegmento(ecom, "infoprodutos"), ecom);
  assert.equal(publicoDoSegmento(ecom, "outro"), ecom);
  assert.equal(publicoDoSegmento(ecom, ""), ecom);
  assert.equal(segmentoSemCarrinho("ecommerce"), false);
});

test("servicos, saude e academia trocam checkout e carrinho abandonado", () => {
  const t = "Quem abandonou o carrinho, iniciou o checkout ou tem carrinho abandonado";
  for (const seg of ["servicos_locais", "saude_estetica", "academia", "automotivo", "b2b"]) {
    const r = publicoDoSegmento(t, seg);
    assert.doesNotMatch(r, /carrinho|checkout/i, seg);
    assert.match(r, /pediu informações/);
  }
});

test("a geracao aplica o filtro aos ad sets antes de salvar", () => {
  const src = readFileSync("server/ai.ts", "utf8");
  assert.match(src, /publicoDoSegmento\(a\.audience, resolvedSegment\)/);
});

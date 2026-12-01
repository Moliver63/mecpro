import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { auditCreative } from "../adAudit";
import { resolverCriativoPublicado } from "../carouselAudit";

const montarCom = (lista: any[], auto: number) => (preferido?: any) => {
  const copia = JSON.parse(JSON.stringify(preferido ?? lista[auto]));
  return { feed: { creative: copia, message: copia.copy }, stories: { creative: copia } };
};

describe("publicacao Meta", () => {
  it("nao corta o texto principal longo, com ou sem CTA", () => {
    for (const abre of ["Cadastre-se no programa.", "Programa de afiliados."]) {
      const texto = abre + "\n\n" + "Regra detalhada. ".repeat(20) + "\n\nOs ganhos dependem das suas vendas.";
      const r = auditCreative({ headline: "Programa de Afiliados", primaryText: texto, description: "Detalhes", cta: "Saiba mais", format: "feed", objective: "traffic" } as any);
      assert.equal(r.blockPublish, false);
      assert.ok(r.correctedPayload.message.includes("Os ganhos dependem das suas vendas."));
    }
  });
  it("grava no criativo escolhido, nao no primeiro", () => {
    const lista = [{ headline: "A", copy: "a" }, { headline: "B", copy: "b" }];
    const r = resolverCriativoPublicado({ creatives: lista, placement: "feed", montar: montarCom(lista, 1) });
    assert.equal(r.indice, 1);
    assert.equal(r.creative, lista[1]);
  });
  it("indice pedido define texto e midia, mesmo com outro de maior nota", () => {
    const lista = [{ headline: "A", copy: "a" }, { headline: "B", copy: "b" }];
    const r = resolverCriativoPublicado({ creatives: lista, placement: "feed", pedido: 1, montar: montarCom(lista, 0) });
    assert.equal(r.creative, lista[1]);
    assert.equal(r.adCopy.feed.message, "b");
    assert.throws(() => resolverCriativoPublicado({ creatives: lista, placement: "feed", pedido: 7, montar: montarCom(lista, 0) }));
  });
  it("mesmo texto em formatos diferentes nao se confunde", () => {
    const lista = [{ copy: "x", format: "feed" }, { copy: "x", format: "stories" }];
    assert.equal(resolverCriativoPublicado({ creatives: lista, placement: "stories", montar: montarCom(lista, 1) }).indice, 1);
  });
  it("router usa a escolha unica e nao corta antes da auditoria", () => {
    const src = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
    assert.ok(src.includes("indice: indiceEscolhido } = resolverCriativoPublicado("));
    assert.ok(src.includes("const creativeFromBank = creativeList[indiceEscolhido];"));
    assert.ok(src.includes("const creativeIndex = indiceEscolhido;"));
    assert.ok(src.includes("maxMessage     = META_LIMITS.primaryText.max"));
    assert.ok(src.includes("const selectedMessage = adCopy.feed.message;"));
    assert.ok(src.includes("creative:    opts.preferredCreative || feedCreative"));
  });
});

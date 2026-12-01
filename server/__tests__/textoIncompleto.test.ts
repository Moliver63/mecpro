import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { textoPareceIncompleto } from "../adAudit";

describe("texto principal incompleto", () => {
  it("mantem copy completa que termina em linha curta sem ponto", () => {
    assert.equal(textoPareceIncompleto("Ganhe indicando\n\nOs ganhos dependem das suas vendas.\n\nSaiba mais"), false);
  });
  it("continua pegando geracao cortada ou vazia", () => {
    assert.equal(textoPareceIncompleto("O MecProp da sua empresa\nSaiba mais"), true);
    assert.equal(textoPareceIncompleto("O MecProp"), true);
    assert.equal(textoPareceIncompleto(""), true);
  });
  it("router usa a funcao testada", () => {
    const src = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
    assert.ok(src.includes("!textoPareceIncompleto(rawMessage)"));
  });
});

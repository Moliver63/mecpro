import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolverNomeDaEmpresa, PERGUNTA_NOME_DA_EMPRESA } from "../chatProfileName";

test("projeto existente sem perfil: usa o nome do projeto como companyName", () => {
  assert.equal(resolverNomeDaEmpresa({ projectName: "  Clinica Aurora " }), "Clinica Aurora");
  assert.equal(resolverNomeDaEmpresa({ projectName: "", projetoNoBanco: { name: "Padaria Sol" } }), "Padaria Sol");
  assert.equal(resolverNomeDaEmpresa({ perfil: { companyName: "Loja X" }, projectName: "Outro" }), "Loja X");
});

test("sem nome em lugar nenhum: null (o chat pergunta, nao grava vazio)", () => {
  assert.equal(resolverNomeDaEmpresa({}), null);
  assert.equal(resolverNomeDaEmpresa({ projectName: "   ", projetoNoBanco: { name: "" } }), null);
  assert.equal(resolverNomeDaEmpresa({ projectName: 42 as any, projetoNoBanco: null }), null);
  assert.match(PERGUNTA_NOME_DA_EMPRESA, /nome da empresa/);
});

test("chat.ts: criar perfil so com contato confirmado passa pelo resolvedor e pergunta se faltar nome", () => {
  const src = readFileSync(new URL("../chat.ts", import.meta.url), "utf8");
  const trecho = src.slice(src.indexOf("companyName e NOT NULL"));
  assert.match(trecho, /resolverNomeDaEmpresa\(/);
  assert.match(trecho, /PERGUNTA_NOME_DA_EMPRESA/);
  assert.doesNotMatch(src, /upsertClientProfile\(\{ projectId, \.\.\.confirmedContact \}/);
});

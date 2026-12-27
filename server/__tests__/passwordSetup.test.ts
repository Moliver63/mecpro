import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contaTemSenha, validarDefinirSenhaInicial, ERRO_JA_TEM_SENHA, ERRO_SENHA_CURTA } from "../passwordSetup";

test("conta criada pelo Google (hash vazio ou nulo) nao tem senha", () => {
  assert.equal(contaTemSenha({ passwordHash: "" }), false);
  assert.equal(contaTemSenha({ passwordHash: null }), false);
  assert.equal(contaTemSenha(undefined), false);
  assert.equal(contaTemSenha({ passwordHash: "$2b$10$abc" }), true);
});

test("definir senha inicial: so sem senha e com no minimo 8 caracteres", () => {
  assert.equal(validarDefinirSenhaInicial({ passwordHash: "" }, "12345678"), null);
  assert.equal(validarDefinirSenhaInicial({ passwordHash: "" }, "1234567"), ERRO_SENHA_CURTA);
  assert.equal(validarDefinirSenhaInicial({ passwordHash: "$2b$10$abc" }, "12345678"), ERRO_JA_TEM_SENHA);
});

test("o login recusa hash vazio sem chamar bcrypt contra senha do usuario (a causa do P0-1) e a mensagem orienta o Google", () => {
  const db = readFileSync(new URL("../db.ts", import.meta.url), "utf8");
  assert.match(db, /!user \|\| !user\.passwordHash \|\| !valid/);
  assert.match(db, /Google/);
});

test("router: definir senha so atualiza conta sem senha (condicao no UPDATE) e hasPassword nunca devolve o hash", () => {
  const r = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
  const i = r.indexOf("setInitialPassword: protectedProcedure");
  const bloco = r.slice(i, r.indexOf("changePassword: protectedProcedure", i));
  assert.match(bloco, /"passwordHash" IS NULL OR "passwordHash" = ''/);
  assert.match(bloco, /validarDefinirSenhaInicial/);
  const j = r.indexOf("hasPassword: protectedProcedure");
  assert.doesNotMatch(r.slice(j, i), /return \{[^}]*passwordHash/);
});

test("telas: Configuracoes oferece Definir senha sem pedir a atual; Login orienta quem entrou pelo Google", () => {
  const s = readFileSync(new URL("../../client/src/pages/Settings.tsx", import.meta.url), "utf8");
  assert.match(s, /semSenha/);
  assert.match(s, /\.filter\(k => !\(semSenha && k === "current"\)\)/);
  const l = readFileSync(new URL("../../client/src/pages/Login.tsx", import.meta.url), "utf8");
  assert.match(l, /Criou a conta com o Google/);
});

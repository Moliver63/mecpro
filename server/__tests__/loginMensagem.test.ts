import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const db = readFileSync(new URL("../db.ts", import.meta.url), "utf8");
const trecho = db.slice(db.indexOf("export async function loginUser"), db.indexOf("/** B04 FIX"));

test("login por senha: um unico caminho de erro, sem diferenciar conta inexistente, sem senha ou senha errada", () => {
  assert.equal((trecho.match(/throw new Error/g) ?? []).length, 1);
  assert.match(trecho, /throw new Error\(MENSAGEM_LOGIN_INVALIDO\)/);
  assert.match(trecho, /!user \|\| !user\.passwordHash \|\| !valid/);
});

test("a mensagem orienta o login social sem revelar se o e-mail existe", () => {
  const m = db.match(/MENSAGEM_LOGIN_INVALIDO =\s*"([^"]+)"/)?.[1] ?? "";
  assert.match(m, /Google/);
  assert.doesNotMatch(m, /n[ãa]o (encontr|cadastr|existe)|esta conta|essa conta/i);
  assert.doesNotMatch(m, /Credenciais inv/);
});

test("conta sem senha ainda gasta o bcrypt (sem atalho que denuncie o e-mail pelo tempo)", () => {
  assert.match(trecho, /bcrypt\.compare\(password, hash\)/);
  assert.match(trecho, /HASH_DE_EQUALIZACAO/);
});

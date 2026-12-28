import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { emitirTokenDeLogin, lerTokenDeLogin, usuarioDaSessao } from "../sessionToken";
import { SEGREDO_DE_TESTE, tokenDeLoginDe } from "./helpers/sessao";

// Criterio de teste de rota (Michel, 27/12/2026): o token vem do emissor real do login (userId, iat),
// nunca de um token montado a mao. O bug do `payload.sub` passou porque os testes injetavam `user` direto
// e nunca liam um token. Ver docs/TESTES_DE_ROTA.md.

const SERVER = new URL("../", import.meta.url).pathname;
const arquivos = (dir: string, ok: (n: string) => boolean, pular: (n: string) => boolean = () => false): string[] =>
  readdirSync(dir).flatMap((n) => {
    const c = join(dir, n);
    if (n === "node_modules" || pular(n)) return [];
    return statSync(c).isDirectory() ? arquivos(c, ok, pular) : ok(n) ? [c] : [];
  });

test("emissor real: userId + role + iat + 7 dias, e o leitor devolve o mesmo (nunca sub)", async () => {
  const agoraS = 1_800_000_000;
  const token = await emitirTokenDeLogin({ id: 7, role: "admin" }, SEGREDO_DE_TESTE, { agoraS });
  const lido = await lerTokenDeLogin(token, SEGREDO_DE_TESTE, { agoraS });
  assert.deepEqual(lido, { userId: 7, role: "admin", iat: agoraS });
  assert.equal(await lerTokenDeLogin(token, SEGREDO_DE_TESTE, { agoraS: agoraS + 7 * 86400 + 5 }), null, "vence em 7 dias");
  assert.equal(await lerTokenDeLogin(token, "outra-chave-de-teste-0123456789abcdef0123456789", { agoraS }), null);
  const semRole = await lerTokenDeLogin(await emitirTokenDeLogin({ id: 8 }, SEGREDO_DE_TESTE), SEGREDO_DE_TESTE);
  assert.equal(semRole?.role, null);
});

test("usuarioDaSessao: usuario inexistente ou banco que falha = sem login, sem lancar", async () => {
  const token = await tokenDeLoginDe({ id: 9 });
  assert.equal((await usuarioDaSessao(token, { segredo: SEGREDO_DE_TESTE, buscarUsuario: async () => null })).user, null);
  assert.equal((await usuarioDaSessao(token, { segredo: SEGREDO_DE_TESTE, buscarUsuario: async () => { throw new Error("banco fora"); } })).user, null);
});

test("nenhum teste monta token a mao (so o helper e o emissor assinam)", () => {
  const achados = arquivos(join(SERVER, "__tests__"), (n) => n.endsWith(".ts"), (n) => n === "helpers" || n === "tokensDeTeste.test.ts")
    .filter((f) => /new SignJWT\(|jwt\.sign\(|\bSignJWT\b/.test(readFileSync(f, "utf8").replace(/\/new SignJWT\\\(\//g, "")))
    .map((f) => relative(SERVER, f));
  assert.deepEqual(achados, []);
});

test("nenhum teste injeta `user` literal em createCaller (o usuario vem do token via helper)", () => {
  const achados = arquivos(join(SERVER, "__tests__"), (n) => n.endsWith(".test.ts"), (n) => n === "helpers" || n === "tokensDeTeste.test.ts")
    .flatMap((f) => readFileSync(f, "utf8").split("\n").map((l, i) => ({ f, l, i: i + 1 })))
    .filter(({ l }) => /createCaller\(\{[^}]*\buser:\s*(\{|[A-Za-z_]\w*\s*[,}])/.test(l) && !/usuarioPorLogin|contextoPorLogin/.test(l))
    .map(({ f, i }) => `${relative(SERVER, f)}:${i}`);
  assert.deepEqual(achados, []);
});

test("producao: a emissao do login so existe no emissor unico", () => {
  const achados = arquivos(SERVER, (n) => /\.(ts|mts)$/.test(n), (n) => n === "__tests__")
    .filter((f) => !f.endsWith("sessionToken.ts"))
    .filter((f) => /new SignJWT\(\{\s*userId/.test(readFileSync(f, "utf8")))
    .map((f) => relative(SERVER, f));
  assert.deepEqual(achados, []);
});

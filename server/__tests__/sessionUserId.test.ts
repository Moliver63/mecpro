import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { SignJWT, jwtVerify } from "jose";
import { userIdDoPayload } from "../sessionUserId";

const chave = new TextEncoder().encode("segredo-so-de-teste-0123456789abcdef0123456789");

test("token emitido pelo login (so userId, sem sub) devolve o id do usuario", async () => {
  // mesma forma do login por senha, Google e Facebook: new SignJWT({ userId }) ... setIssuedAt().setExpirationTime("7d")
  const token = await new SignJWT({ userId: 42, role: "user" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("7d").sign(chave);
  const { payload } = await jwtVerify(token, chave);
  assert.equal((payload as any).sub, undefined, "premissa: nenhum JWT emitido tem sub");
  assert.equal(userIdDoPayload(payload), 42);
});

test("aceita sub numerico em texto quando existir; recusa vazio, zero, negativo e lixo", () => {
  assert.equal(userIdDoPayload({ sub: "7" }), 7);
  assert.equal(userIdDoPayload({ userId: 5, sub: "9" }), 5, "userId vence");
  for (const ruim of [null, undefined, "x", 3, {}, { userId: 0 }, { userId: -1 }, { userId: 1.5 }, { userId: "abc" }, { sub: "1; DROP" }, { userId: Number.MAX_SAFE_INTEGER + 2 }]) {
    assert.equal(userIdDoPayload(ruim), null, JSON.stringify(ruim));
  }
});

test("nenhum arquivo do servidor volta a ler payload.sub direto", () => {
  const achados: string[] = [];
  const raiz = new URL("../", import.meta.url).pathname;
  const varrer = (dir: string) => {
    for (const nome of readdirSync(dir)) {
      if (nome === "__tests__" || nome === "node_modules") continue;
      const cam = join(dir, nome);
      if (statSync(cam).isDirectory()) { varrer(cam); continue; }
      if (!/\.(ts|mts)$/.test(nome) || nome === "sessionUserId.ts") continue;
      if (/payload\??\.sub\b/.test(readFileSync(cam, "utf8"))) achados.push(cam.replace(raiz, "server/"));
    }
  };
  varrer(raiz);
  assert.deepEqual(achados, []);
});

test("os tres endpoints de polling usam o helper", () => {
  const src = readFileSync(new URL("../_core/index.ts", import.meta.url), "utf8");
  assert.equal((src.match(/userIdDoPayload\(payload\)/g) || []).length, 3);
});

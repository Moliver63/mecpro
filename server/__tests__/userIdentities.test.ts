import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { criarPendencia, lerPendencia, pendenciaServePara, vincularPendencia, USER_IDENTITIES_SQL } from "../userIdentities";

const SEG = "segredo-teste";
const pend = { provider: "facebook", providerId: "123", email: "Dona@X.com" };

test("pendencia: assinada, 10 min, adulterada ou sem segredo e recusada", () => {
  const c = criarPendencia(pend, 1000, SEG);
  assert.deepEqual(lerPendencia(c, 2000, SEG), { provider: "facebook", providerId: "123", email: "dona@x.com" });
  assert.equal(lerPendencia(c, 1000 + 11 * 60 * 1000, SEG), null);
  assert.equal(lerPendencia(c, 2000, "outro"), null);
  assert.equal(lerPendencia(c, 2000, ""), null);
  const [corpo, sig] = c.split(".");
  const adulterado = Buffer.from(JSON.stringify({ ...pend, providerId: "999", ts: 1000 })).toString("base64url");
  assert.equal(lerPendencia(`${adulterado}.${sig}`, 2000, SEG), null, "trocar o id do Facebook quebra a assinatura");
  assert.equal(lerPendencia("lixo", 2000, SEG), null);
  assert.throws(() => criarPendencia(pend, 1000, ""), /OAUTH_STATE_SECRET/);
});

test("pendencia so serve para a conta do mesmo e-mail", () => {
  const p = lerPendencia(criarPendencia(pend, 1000, SEG), 2000, SEG);
  assert.equal(pendenciaServePara(p, { email: " DONA@x.com " }), true);
  assert.equal(pendenciaServePara(p, { email: "outra@x.com" }), false);
  assert.equal(pendenciaServePara(null, { email: "dona@x.com" }), false);
});

test("vinculo: prova de posse com o mesmo e-mail vincula; outro usuario nao; cookie ausente nao", async () => {
  const gravados: any[] = [];
  const gravar = async (id: number, p: any) => { gravados.push([id, p.provider, p.providerId]); return true; };
  const c = criarPendencia(pend, 1000, SEG);
  assert.deepEqual(await vincularPendencia(c, { id: 5, email: "dona@x.com" }, gravar, 2000, SEG), { vinculou: true, provider: "facebook" });
  assert.deepEqual(gravados, [[5, "facebook", "123"]]);
  assert.deepEqual(await vincularPendencia(c, { id: 6, email: "outra@x.com" }, gravar, 2000, SEG), { vinculou: false });
  assert.deepEqual(await vincularPendencia(undefined, { id: 5, email: "dona@x.com" }, gravar, 2000, SEG), { vinculou: false });
  assert.equal(gravados.length, 1);
});

test("vinculo: identidade que ja e de OUTRA conta nao e reassociada", async () => {
  const c = criarPendencia(pend, 1000, SEG);
  assert.deepEqual(await vincularPendencia(c, { id: 5, email: "dona@x.com" }, async () => false, 2000, SEG), { vinculou: false });
});

test("migracao aditiva: IF NOT EXISTS, FK com cascade, uma identidade por (provedor, id)", () => {
  assert.match(USER_IDENTITIES_SQL, /CREATE TABLE IF NOT EXISTS user_identities/);
  assert.match(USER_IDENTITIES_SQL, /REFERENCES users\(id\) ON DELETE CASCADE/);
  assert.match(USER_IDENTITIES_SQL, /UNIQUE \(provider, "providerId"\)/);
  assert.ok(!/DROP|ALTER/i.test(USER_IDENTITIES_SQL));
});

test("fonte: login por senha e callback do Google aplicam o vinculo depois de provar a posse", () => {
  const router = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
  const idx = readFileSync(new URL("../_core/index.ts", import.meta.url), "utf8");
  const login = router.slice(router.indexOf("login: publicProcedure"), router.indexOf("logout: publicProcedure"));
  assert.ok(login.includes("vincularPendencia") && login.indexOf("db.loginUser") < login.indexOf("vincularPendencia"));
  assert.ok(login.indexOf("EMAIL_NOT_VERIFIED") < login.indexOf("vincularPendencia"), "conta nao verificada nao vincula");
  assert.ok(idx.includes("vincularPendencia"));
  const rotas = readFileSync(new URL("../facebookLoginRoutes.ts", import.meta.url), "utf8");
  assert.ok(rotas.includes("PEND_COOKIE") && rotas.includes("/login?vincular=facebook"));
});

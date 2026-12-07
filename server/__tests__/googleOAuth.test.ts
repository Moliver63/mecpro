import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { criarStateGoogle, lerStateGoogle, redirectUriGoogle, GOOGLE_PROJECT_ACCOUNTS_SQL } from "../googleOAuth";
import { criarStateMeta } from "../metaOAuth";

const SEG = "segredo-teste";

test("state Google: do usuario e do projeto de origem, recente", () => {
  const s = criarStateGoogle(7, 49, 1000, SEG, "a".repeat(24));
  const r = lerStateGoogle(s, 7, 2000, SEG);
  assert.ok(r.ok && r.projectId === 49);
});

test("state Google: outro usuario, expirado, adulterado, projeto trocado ou de outro provedor e recusado", () => {
  const s = criarStateGoogle(7, 49, 1000, SEG, "b".repeat(24));
  assert.equal(lerStateGoogle(s, 8, 2000, SEG).ok, false);
  assert.equal(lerStateGoogle(s, 7, 1000 + 11 * 60 * 1000, SEG).ok, false);
  assert.equal(lerStateGoogle(s.replace("google_7_49_", "google_7_50_"), 7, 2000, SEG).ok, false, "trocar o projeto quebra a assinatura");
  assert.equal(lerStateGoogle(criarStateMeta(7, 1000, SEG, "c".repeat(24)), 7, 2000, SEG).ok, false);
  assert.equal(lerStateGoogle(s, 7, 2000, "").ok, false);
});

test("falha fechada sem OAUTH_STATE_SECRET", () => {
  assert.throws(() => criarStateGoogle(7, 49, 1000, ""), /OAUTH_STATE_SECRET/);
});

test("redirect_uri do Google vem do servidor", () => {
  assert.equal(redirectUriGoogle({ GOOGLE_ADS_REDIRECT_URI: "https://x.com/auth/google/callback" }), "https://x.com/auth/google/callback");
  assert.equal(redirectUriGoogle({ APP_URL: "https://www.mecproai.com/" }), "https://www.mecproai.com/auth/google/callback");
});

test("migracao aditiva: CREATE IF NOT EXISTS, FK com cascade, um vinculo por projeto", () => {
  assert.match(GOOGLE_PROJECT_ACCOUNTS_SQL, /CREATE TABLE IF NOT EXISTS google_project_accounts/);
  assert.match(GOOGLE_PROJECT_ACCOUNTS_SQL, /REFERENCES projects\(id\) ON DELETE CASCADE/);
  assert.match(GOOGLE_PROJECT_ACCOUNTS_SQL, /UNIQUE \("projectId"\)/);
  assert.ok(!/DROP|ALTER/i.test(GOOGLE_PROJECT_ACCOUNTS_SQL));
});

const router = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
const ini = router.indexOf("getGoogleAdsAuthUrl: protectedProcedure");
const bloco = router.slice(ini, ini + 9000);

test("fonte: callback e painel usam o mesmo tipo de mensagem e o painel confere state e origem", () => {
  const cb = readFileSync(new URL("../../client/src/pages/GoogleAdsOAuthCallback.tsx", import.meta.url), "utf8");
  const painel = readFileSync(new URL("../../client/src/pages/GoogleAdsIntegration.tsx", import.meta.url), "utf8");
  assert.ok(cb.includes('"GOOGLE_ADS_OAUTH_CODE"') && !cb.includes('"GOOGLE_OAUTH_CODE"'), "tipos de mensagem divergentes");
  assert.ok(!/postMessage\([^)]*"\*"/.test(cb));
  assert.ok(painel.includes('"GOOGLE_ADS_OAUTH_CODE"'));
  assert.ok(painel.includes("ev.data?.state !== result.state") && painel.includes("origens.includes(ev.origin)"));
});

test("fonte: OAuth valida state, usa redirect do servidor e nao assume a primeira conta", () => {
  assert.ok(/lerStateGoogle\(input\.state, ctx\.user\.id\)/.test(bloco));
  assert.ok(/consumirStateMeta\(lidoG\.hash/.test(bloco));
  assert.ok(/redirect_uri:\s+redirectUriGoogle\(\)/.test(bloco));
  assert.ok(!/customerIds\[0\] \|\| ""/.test(bloco), "voltou a assumir customerIds[0]");
});

test("fonte: ligar conta ao projeto exige dono (sem passagem de admin) e recalcula a rota no servidor", () => {
  assert.ok(/async function assertDonoEstrito/.test(router));
  const fn = router.slice(router.indexOf("async function assertDonoEstrito"), router.indexOf("async function googleAdsFetchRota"));
  assert.ok(!/ehAdmin|role/.test(fn), "admin nao pode passar");
  const sel = router.slice(router.indexOf("googleAdsSelectAccount: protectedProcedure"), router.indexOf("googleAdsProjectAccount: protectedProcedure"));
  assert.ok(sel.includes("assertDonoEstrito") && sel.includes("contasGoogleDoUsuario") && !/loginCustomerId:\s*z\./.test(sel), "rota nao vem do navegador");
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  criarStateMeta, lerStateMeta, consumirStateMeta, redirectUriMeta, origensPermitidasMeta,
  validadeDoTokenMeta, prefixoDeToken, META_STATE_VALIDADE_MS,
} from "../metaOAuth";
import { criarStateAds } from "../tiktokMarketingAuth";
import { readFileSync } from "node:fs";

const SEG = "segredo-de-teste";

test("state: do mesmo usuario, recente e assinado", () => {
  const s = criarStateMeta(7, 1000, SEG, "a".repeat(24));
  assert.equal(lerStateMeta(s, 7, 2000, SEG).ok, true);
});

test("state: usuario diferente, expirado, adulterado ou lixo e recusado", () => {
  const s = criarStateMeta(7, 1000, SEG, "b".repeat(24));
  assert.deepEqual(lerStateMeta(s, 8, 2000, SEG), { ok: false, motivo: "usuario" });
  assert.deepEqual(lerStateMeta(s, 7, 1000 + META_STATE_VALIDADE_MS + 1, SEG), { ok: false, motivo: "expirado" });
  assert.equal(lerStateMeta(s, 7, 500, SEG).ok, false, "state do futuro nao vale");
  assert.equal(lerStateMeta("lixo", 7, 2000, SEG).ok, false);
  assert.equal(lerStateMeta(s.replace("meta_7_", "meta_8_"), 8, 2000, SEG).ok, false, "trocar o usuario invalida a assinatura");
  assert.equal(lerStateMeta(s.slice(0, -1) + (s.endsWith("0") ? "1" : "0"), 7, 2000, SEG).ok, false, "assinatura alterada");
});

test("state antigo (JSON em base64, sem assinatura) nao vale", () => {
  const antigo = Buffer.from(JSON.stringify({ userId: 7, ts: 1000 })).toString("base64url");
  assert.equal(lerStateMeta(antigo, 7, 2000, SEG).ok, false);
});

test("falha fechada: sem segredo nao cria nem valida state, e nao cai em JWT_SECRET", () => {
  assert.throws(() => criarStateMeta(7, 1000, ""), /OAUTH_STATE_SECRET/);
  const s = criarStateMeta(7, 1000, SEG, "c".repeat(24));
  assert.deepEqual(lerStateMeta(s, 7, 2000, ""), { ok: false, motivo: "segredo" });
  const antes = process.env.OAUTH_STATE_SECRET;
  delete process.env.OAUTH_STATE_SECRET;
  process.env.JWT_SECRET = "jwt-nao-pode-ser-usado";
  try { assert.throws(() => criarStateMeta(7)); } finally { if (antes !== undefined) process.env.OAUTH_STATE_SECRET = antes; }
});

test("outro segredo ou outro provedor (TikTok) nao valem na Meta", () => {
  assert.equal(lerStateMeta(criarStateMeta(7, 1000, "outro", "d".repeat(24)), 7, 2000, SEG).ok, false);
  assert.equal(lerStateMeta(criarStateAds(7, 1000, SEG), 7, 2000, SEG).ok, false);
});

test("uso unico: o segundo uso do mesmo state e recusado; states diferentes nao se afetam", async () => {
  const vistos = new Set<string>();
  const registrar = async (h: string) => { if (vistos.has(h)) return false; vistos.add(h); return true; };
  const a = lerStateMeta(criarStateMeta(7, 1000, SEG, "e".repeat(24)), 7, 2000, SEG);
  const b = lerStateMeta(criarStateMeta(7, 1000, SEG, "f".repeat(24)), 7, 2000, SEG);
  assert.ok(a.ok && b.ok);
  if (a.ok && b.ok) {
    assert.equal(await consumirStateMeta(a.hash, registrar), true);
    assert.equal(await consumirStateMeta(a.hash, registrar), false);
    assert.equal(await consumirStateMeta(b.hash, registrar), true);
  }
});

test("redirect_uri vem do servidor: variavel explicita, senao APP_URL", () => {
  assert.equal(redirectUriMeta({ META_OAUTH_REDIRECT_URI: "https://x.com/auth/meta/callback" }), "https://x.com/auth/meta/callback");
  assert.equal(redirectUriMeta({ APP_URL: "https://www.mecproai.com/" }), "https://www.mecproai.com/auth/meta/callback");
  assert.equal(redirectUriMeta({}), "https://www.mecproai.com/auth/meta/callback");
});

test("origens do popup: com e sem www; localhost so ele mesmo", () => {
  assert.deepEqual(origensPermitidasMeta("https://www.mecproai.com/auth/meta/callback"), ["https://www.mecproai.com", "https://mecproai.com"]);
  assert.deepEqual(origensPermitidasMeta("https://mecproai.com/auth/meta/callback"), ["https://mecproai.com", "https://www.mecproai.com"]);
  assert.deepEqual(origensPermitidasMeta("http://localhost:5173/auth/meta/callback"), ["http://localhost:5173"]);
  assert.deepEqual(origensPermitidasMeta("lixo"), []);
});

test("validade do token: so o que a Meta informou; nunca 60 dias inventados", () => {
  assert.equal(validadeDoTokenMeta(5184000, undefined, 0)?.getTime(), 5184000 * 1000);
  assert.equal(validadeDoTokenMeta(undefined, 2000, 0)?.getTime(), 2000 * 1000);
  assert.equal(validadeDoTokenMeta(undefined, 0, 0), null, "expires_at=0 significa que nao expira: null");
  assert.equal(validadeDoTokenMeta(undefined, undefined, 0), null, "sem informacao: null");
  assert.equal(validadeDoTokenMeta(0, undefined, 0), null);
});

test("log de token: no maximo 10 caracteres", () => {
  assert.equal(prefixoDeToken("A".repeat(50)).length, 10);
  assert.equal(prefixoDeToken(null), "");
});

// Testes de fonte (Goldfish A8/B): o desenho antigo nao pode voltar.
const router = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
const bloco = router.slice(router.indexOf("getMetaAuthUrl: protectedProcedure"), router.indexOf("exchangeMetaCode: protectedProcedure") + 9000);

test("fonte: getMetaAuthUrl nao monta state em base64 nem usa redirectUri do navegador", () => {
  assert.ok(!/Buffer\.from\(JSON\.stringify\(\{ userId/.test(bloco), "state em base64 sem assinatura voltou");
  assert.ok(!/redirect_uri:\s+input\.redirectUri/.test(bloco), "redirect_uri vindo do navegador voltou");
});

test("fonte: exchangeMetaCode valida o state, consome uma vez e nao inventa 60 dias", () => {
  assert.ok(/lerStateMeta\(input\.state, ctx\.user\.id\)/.test(bloco));
  assert.ok(/consumirStateMeta\(/.test(bloco));
  assert.ok(!/5184000/.test(bloco), "validade fixa de 60 dias voltou");
  assert.ok(!/encodeURIComponent\(input\.redirectUri\)/.test(bloco));
});

test("fonte: nenhum log com mais de 10 caracteres de token no router", () => {
  assert.ok(!/tokenPrefix:\s*\w+\.slice\(0,\s*(?:1[1-9]|[2-9]\d)\)/.test(router));
});

test("fonte: o painel envia o state e confere a origem e a tentativa", () => {
  const painel = readFileSync(new URL("../../client/src/pages/MetaIntegration.tsx", import.meta.url), "utf8");
  assert.ok(/exchangeMetaCode\.mutateAsync\(\{ code: e\.data\.code, state: result\.state \}\)/.test(painel));
  assert.ok(/allowedOrigins\.includes\(e\.origin\)/.test(painel));
  assert.ok(/e\.data\?\.state !== result\.state/.test(painel));
  const cb = readFileSync(new URL("../../client/src/pages/MetaOAuthCallback.tsx", import.meta.url), "utf8");
  assert.ok(!/postMessage\([^)]*"\*"/.test(cb), 'postMessage com "*" e proibido');
});

test("fonte: confere App ID/Secret antes de consumir o state, e consome antes do fetch ao Graph", () => {
  const r = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
  const ini = r.indexOf("exchangeMetaCode: protectedProcedure");
  const trecho = r.slice(ini, ini + 12000);
  const iConfere = trecho.indexOf("App ID e App Secret não configurados");
  const iConsome = trecho.indexOf("consumirStateMeta(lido.hash");
  const iFetch = trecho.indexOf("fetch(");
  assert.ok(iConfere > 0 && iConsome > iConfere, "config deve ser conferida antes do consumo");
  assert.ok(iFetch > iConsome, "state deve ser consumido antes de gastar o code");
});

test("fonte: tabela de uso unico criada no boot e nenhum log de token com mais de 10 caracteres no index", () => {
  const m = readFileSync(new URL("../_core/migrations.ts", import.meta.url), "utf8");
  assert.ok(m.includes("OAUTH_STATE_USADO_SQL"));
  const i = readFileSync(new URL("../_core/index.ts", import.meta.url), "utf8");
  assert.ok(!/token\??\.slice\(0,\s*(?:1[1-9]|[2-9]\d)\)/.test(i));
});

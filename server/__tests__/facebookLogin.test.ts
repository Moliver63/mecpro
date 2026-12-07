import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  credenciaisLoginFacebook, permissoesLoginFacebook,
  criarStateFacebook, lerStateFacebook, destinoSeguro, decidirLoginFacebook, redirectUriFacebookLogin, urlAutorizacaoFacebook,
} from "../facebookLogin";

const SEG = "segredo-teste";

test("state: valido com o cookie do mesmo navegador e leva o destino", () => {
  const { state, nonce } = criarStateFacebook("/authorize?x=1", 1000, SEG, "a".repeat(24));
  assert.deepEqual(lerStateFacebook(state, nonce, 2000, SEG), { ok: true, destino: "/authorize?x=1" });
  const sem = criarStateFacebook(undefined, 1000, SEG, "b".repeat(24));
  assert.deepEqual(lerStateFacebook(sem.state, sem.nonce, 2000, SEG), { ok: true, destino: undefined });
});

test("state: outro navegador (sem cookie ou cookie diferente), adulterado, expirado ou sem segredo e recusado", () => {
  const { state, nonce } = criarStateFacebook("/x", 1000, SEG, "c".repeat(24));
  assert.deepEqual(lerStateFacebook(state, undefined, 2000, SEG), { ok: false, motivo: "navegador" });
  assert.deepEqual(lerStateFacebook(state, "d".repeat(24), 2000, SEG), { ok: false, motivo: "navegador" });
  const partes = state.split(".");
  partes[2] = Buffer.from("/outro", "utf8").toString("base64url");
  assert.equal(lerStateFacebook(partes.join("."), nonce, 2000, SEG).ok, false, "destino trocado quebra a assinatura");
  assert.deepEqual(lerStateFacebook(state, nonce, 1000 + 11 * 60 * 1000, SEG), { ok: false, motivo: "expirado" });
  assert.deepEqual(lerStateFacebook(state, nonce, 2000, ""), { ok: false, motivo: "segredo" });
  assert.throws(() => criarStateFacebook("/x", 1000, ""), /OAUTH_STATE_SECRET/);
});

test("destino: so path relativo ou o proprio dominio", () => {
  const app = "https://www.mecproai.com";
  assert.equal(destinoSeguro("/dashboard", app), "/dashboard");
  assert.equal(destinoSeguro("https://www.mecproai.com/authorize", app), "https://www.mecproai.com/authorize");
  assert.equal(destinoSeguro("//evil.com", app), undefined);
  assert.equal(destinoSeguro("https://evil.com/x", app), undefined);
  assert.equal(destinoSeguro("https://www.mecproai.com.evil.com/x", app), undefined);
  assert.equal(destinoSeguro("/\\evil.com", app), undefined);
  assert.equal(destinoSeguro("javascript:alert(1)", app), undefined);
});

const store = (porId: Record<string, number>, porMail: Record<string, number>, porIdent: Record<string, number> = {}) => ({
  porIdentidade: async (p: string, id: string) => (porIdent[`${p}:${id}`] ? { id: porIdent[`${p}:${id}`] } : null),
  porOpenId: async (o: string) => (porId[o] ? { id: porId[o] } : null),
  porEmail: async (e: string) => (porMail[e] ? { id: porMail[e] } : null),
});

test("login: facebook ja vinculado (identidade ou openId legado) entra; id do Google com mesmo numero nao se confunde", async () => {
  assert.deepEqual(await decidirLoginFacebook({ id: "123", email: "a@x.com" }, store({}, {}, { "facebook:123": 7 })), { acao: "entrar", userId: 7 });
  assert.deepEqual(await decidirLoginFacebook({ id: "123", email: "a@x.com" }, store({ "facebook:123": 9 }, {})), { acao: "entrar", userId: 9 });
  assert.equal((await decidirLoginFacebook({ id: "123", email: "novo@x.com", name: "N" }, store({ "123": 5 }, {}))).acao, "criar");
});

test("login: e-mail novo cria; e-mail de conta existente NAO entra direto, pede vinculo com prova de posse", async () => {
  assert.deepEqual(await decidirLoginFacebook({ id: "1", email: "Novo@X.com", name: "N" }, store({}, {})), { acao: "criar", openId: "facebook:1", email: "novo@x.com", name: "N", providerId: "1" });
  assert.deepEqual(await decidirLoginFacebook({ id: "1", email: "Dona@x.com" }, store({}, { "dona@x.com": 3 })), { acao: "vincular", providerId: "1", email: "dona@x.com" });
  assert.deepEqual(await decidirLoginFacebook({ id: "1" }, store({}, {})), { acao: "recusar", motivo: "sem_email" });
  assert.deepEqual(await decidirLoginFacebook({ id: "abc", email: "a@x.com" }, store({}, {})), { acao: "recusar", motivo: "perfil_invalido" });
});

test("redirect do login vem do servidor e a URL de autorizacao pede so public_profile e email", () => {
  assert.equal(redirectUriFacebookLogin({ APP_URL: "https://www.mecproai.com/" }), "https://www.mecproai.com/api/auth/facebook/callback");
  const u = new URL(urlAutorizacaoFacebook("APP", "https://www.mecproai.com/api/auth/facebook/callback", "st"));
  assert.equal(u.searchParams.get("scope"), "public_profile,email");
  assert.equal(u.searchParams.get("redirect_uri"), "https://www.mecproai.com/api/auth/facebook/callback");
});

test("fonte: botao no login e no cadastro, rotas registradas, e o login do Google segue intacto", () => {
  const login = readFileSync(new URL("../../client/src/pages/Login.tsx", import.meta.url), "utf8");
  const reg = readFileSync(new URL("../../client/src/pages/Register.tsx", import.meta.url), "utf8");
  const idx = readFileSync(new URL("../_core/index.ts", import.meta.url), "utf8");
  assert.ok(login.includes("Continuar com Facebook") && login.includes("/api/auth/facebook"));
  assert.ok(reg.includes("Cadastrar com Facebook"));
  assert.ok(idx.includes("registrarLoginFacebook") && idx.includes("/api/auth/google/callback"));
  const rotas = readFileSync(new URL("../facebookLoginRoutes.ts", import.meta.url), "utf8");
  assert.ok(!rotas.includes("findOrCreateUserByProvider"), "nao pode vincular por e-mail via funcao do Google");
  assert.ok(!/acao === "vincular"[\s\S]{0,400}signJWT/i.test(rotas), "vincular nao pode emitir sessao");
  assert.ok(/clearCookie\(FB_COOKIE/.test(rotas) && /httpOnly: true, secure: true/.test(rotas));
});

test("fonte: rotas do Facebook registradas de forma sincrona, antes do app.get('*')", () => {
  const idx = readFileSync(new URL("../_core/index.ts", import.meta.url), "utf8");
  assert.ok(!/import\(['"]\.\.\/facebookLoginRoutes/.test(idx), "import assincrono registra tarde demais");
  const reg = idx.indexOf("registrarLoginFacebook(app");
  const catchAll = idx.indexOf("app.get('*'");
  assert.ok(reg > 0 && catchAll > 0 && reg < catchAll, "rota precisa vir antes do catch-all do site");
});

test("credenciais: app de login proprio tem preferencia; sem ele, cai no app de anuncios", () => {
  assert.deepEqual(credenciaisLoginFacebook({ FACEBOOK_LOGIN_APP_ID: "L", FACEBOOK_LOGIN_APP_SECRET: "S", META_APP_ID: "M", META_APP_SECRET: "X" }), { appId: "L", appSecret: "S", proprio: true });
  assert.deepEqual(credenciaisLoginFacebook({ META_APP_ID: "M", META_APP_SECRET: "X" }), { appId: "M", appSecret: "X", proprio: false });
  assert.equal(credenciaisLoginFacebook({ FACEBOOK_LOGIN_APP_ID: "L", META_APP_ID: "M", META_APP_SECRET: "X" }).appId, "M", "id sem segredo nao vale");
});

test("permissoes: config_id (Login para Empresas) substitui scope; scope configuravel; padrao public_profile,email", () => {
  assert.deepEqual(permissoesLoginFacebook({ FACEBOOK_LOGIN_CONFIG_ID: "123" }), { config_id: "123" });
  assert.deepEqual(permissoesLoginFacebook({}), { scope: "public_profile,email" });
  assert.deepEqual(permissoesLoginFacebook({ FACEBOOK_LOGIN_SCOPE: "public_profile, email,pages_show_list" }), { scope: "public_profile,email,pages_show_list" });
  assert.deepEqual(permissoesLoginFacebook({ FACEBOOK_LOGIN_SCOPE: "email;drop" }), { scope: "public_profile,email" }, "valor invalido cai no padrao");
  const u = new URL(urlAutorizacaoFacebook("APP", "https://x/cb", "st", { config_id: "123" }));
  assert.equal(u.searchParams.get("config_id"), "123");
  assert.equal(u.searchParams.get("scope"), null);
});

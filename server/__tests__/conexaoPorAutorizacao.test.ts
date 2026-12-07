/**
 * Conectar por autorização (spec docs/specs/2026-12-07-conexao-por-autorizacao.md, PR B).
 * Banco em memória com a mesma semântica de uso único do storePg (troca de status condicionada).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  iniciarConexao, processarRetorno, confirmarAtivo, ativosPendentes, desconectar, estadoEfetivo,
  tokenDaConexao, lerStateConexao, criarStateConexao, nomeDoCookie, aadDoProjeto,
  type ConexoesStore, type Tentativa, type ConexaoProjeto, type ProvedorConexao, type Ativo,
} from "../connections/nucleo";
import { cifrarToken, decifrarToken, cifraDisponivel } from "../connections/cifra";
import { resolverIntegracaoMeta } from "../connections/resolver";

const CHAVE = randomBytes(32).toString("base64");
const ENV = {
  OAUTH_STATE_SECRET: "s".repeat(40),
  CONNECTION_ENC_KEY: CHAVE,
  CONNECTIONS_META_ENABLED: "1",
  META_APP_ID: "app",
  META_APP_SECRET: "segredo",
  APP_URL: "https://www.mecproai.com",
};

function memoria(donos: Record<number, number>) {
  const tentativas = new Map<string, Tentativa>();
  const conexoes = new Map<string, ConexaoProjeto>();
  const k = (p: number, pr: string, c: string) => `${p}|${pr}|${c}`;
  const store: ConexoesStore = {
    async donoDoProjeto(id) { return donos[id] ?? null; },
    async contarTentativasDesde(userId, desde) {
      return [...tentativas.values()].filter((t) => t.userId === userId && (t as any).criadaEm >= desde.getTime()).length;
    },
    async criarTentativa(t) {
      tentativas.set(t.id, { ...t, status: "pending", tokenEnc: null, keyId: null, tokenExpiresAt: null, grantedScopes: null, assets: null, criadaEm: Date.now() } as any);
    },
    async buscarTentativa(id) { const t = tentativas.get(id); return t ? { ...t } : null; },
    async buscarTentativaPorState(h) { const t = [...tentativas.values()].find((x) => x.stateHash === h); return t ? { ...t } : null; },
    async consumirTentativa(id, agora) {
      const t = tentativas.get(id);
      if (!t || t.status !== "pending" || t.expiresAt <= agora) return false;
      t.status = "exchanging"; return true;
    },
    async marcarFalha(id) { const t = tentativas.get(id); if (t) { t.status = "failed"; t.tokenEnc = null; } },
    async guardarAguardandoAtivo(id, d) {
      const t = tentativas.get(id); if (!t || t.status !== "exchanging") return;
      Object.assign(t, { status: "awaiting_asset", ...d });
    },
    async concluirTentativa(id, agora, escolhido) {
      const t = tentativas.get(id);
      if (!t || t.status !== "awaiting_asset" || t.expiresAt <= agora) return false;
      t.status = "completed"; t.tokenEnc = null; t.assets = [escolhido]; return true;
    },
    async buscarConexao(p, pr, c) { const x = conexoes.get(k(p, pr, c)); return x ? { ...x } : null; },
    async gravarConexao(c, condicao) {
      const chave = k(c.projectId, c.provider, c.capability);
      await Promise.resolve(); // deixa a outra confirmação simultânea avançar, como no banco
      const atual = conexoes.get(chave);
      if (!condicao.substituir && (atual?.externalAssetId ?? null) !== condicao.esperado) return false;
      conexoes.set(chave, { ...c }); return true;
    },
    async removerConexao(p, pr, c) { return conexoes.delete(k(p, pr, c)) ? 1 : 0; },
    async listarConexoes(p) { return [...conexoes.values()].filter((c) => c.projectId === p); },
  };
  return { store, tentativas, conexoes };
}

function provedor(ativos: Ativo[], opts: { scopes?: string[]; trocas?: string[] } = {}): ProvedorConexao {
  const trocas = opts.trocas ?? [];
  return {
    id: "meta", capacidade: "ads", escoposObrigatorios: ["ads_management", "ads_read"],
    habilitado: (env: any = ENV) => env.CONNECTIONS_META_ENABLED === "1",
    redirectUri: () => "https://www.mecproai.com/api/connections/callback/meta",
    urlAutorizacao: (state) => `https://www.facebook.com/dialog/oauth?state=${state}`,
    async trocarCodigo(code) {
      trocas.push(code);
      return { token: `TOKEN-${code}`, expiresAt: null, scopes: opts.scopes ?? ["ads_management", "ads_read", "pages_show_list"] };
    },
    async listarAtivos() { return ativos; },
  };
}

const UM = [{ id: "111", name: "Conta A" }];
const DOIS = [{ id: "111", name: "Conta A" }, { id: "222", name: "Conta B" }];

async function iniciar(store: ConexoesStore, prov: ProvedorConexao, userId = 7, projectId = 70) {
  const ini = await iniciarConexao({ store, prov, userId, projectId, env: ENV });
  const state = new URL(ini.url).searchParams.get("state")!;
  return { ini, state, cookies: { [ini.cookieNome]: ini.cookieValor } };
}

// ── cifra ─────────────────────────────────────────────────────────────────────

test("cifra: decifra só com o mesmo AAD; copiado para outra linha não decifra", () => {
  const c = cifrarToken("abc", "70|meta|ads|111", ENV);
  assert.equal(decifrarToken(c.tokenEnc, c.keyId, "70|meta|ads|111", ENV), "abc");
  assert.equal(decifrarToken(c.tokenEnc, c.keyId, "71|meta|ads|111", ENV), null);
  assert.equal(decifrarToken(c.tokenEnc, c.keyId, "70|meta|ads|222", ENV), null);
});

test("cifra: tag de autenticação truncada é recusada", () => {
  const c = cifrarToken("abc", "x", ENV);
  const [v, iv, tag, ct] = c.tokenEnc.split(".");
  const curta = Buffer.from(tag, "base64").subarray(0, 4).toString("base64");
  assert.equal(decifrarToken([v, iv, curta, ct].join("."), c.keyId, "x", ENV), null);
});

test("cifra: sem chave não cifra nem decifra; chave antiga continua valendo após rotação", () => {
  assert.equal(cifraDisponivel({}), false);
  assert.throws(() => cifrarToken("abc", "x", {}));
  const antigo = cifrarToken("abc", "x", ENV);
  const novo = { ...ENV, CONNECTION_ENC_KEY: randomBytes(32).toString("base64"), CONNECTION_ENC_KEY_ID: "k2", CONNECTION_ENC_KEY_k1: CHAVE };
  assert.equal(decifrarToken(antigo.tokenEnc, antigo.keyId, "x", novo), "abc");
  assert.equal(decifrarToken(antigo.tokenEnc, antigo.keyId, "x", { ...novo, CONNECTION_ENC_KEY_k1: "" }), null);
});

// ── state ─────────────────────────────────────────────────────────────────────

test("state: adulterado, de outro provedor, expirado ou sem segredo é recusado", () => {
  const agora = Date.now();
  const s = criarStateConexao("meta", "a".repeat(24), agora, ENV);
  assert.equal(lerStateConexao(s, "meta", agora, ENV).ok, true);
  assert.equal(lerStateConexao(s.slice(0, -1) + (s.endsWith("0") ? "1" : "0"), "meta", agora, ENV).ok, false);
  assert.equal(lerStateConexao(s.replace("conn_meta_", "conn_tiktok_"), "meta", agora, ENV).ok, false);
  assert.equal(lerStateConexao(s, "meta", agora + 11 * 60 * 1000, ENV).ok, false);
  assert.equal(lerStateConexao(s, "meta", agora, { ...ENV, OAUTH_STATE_SECRET: "" }).ok, false);
});

// ── início ────────────────────────────────────────────────────────────────────

test("início: sem flag, sem chave ou sem segredo não abre (sem botão)", async () => {
  const { store } = memoria({ 70: 7 });
  for (const env of [{ ...ENV, CONNECTIONS_META_ENABLED: "" }, { ...ENV, CONNECTION_ENC_KEY: "" }, { ...ENV, OAUTH_STATE_SECRET: "" }]) {
    await assert.rejects(iniciarConexao({ store, prov: provedor(UM), userId: 7, projectId: 70, env }), /disponível/);
  }
});

test("início: projeto de outro usuário é recusado, mesmo para admin", async () => {
  const { store } = memoria({ 70: 7 });
  await assert.rejects(iniciarConexao({ store, prov: provedor(UM), userId: 1, projectId: 70, env: ENV }), /Projeto/);
});

test("início: limite de 10 tentativas por hora", async () => {
  const { store } = memoria({ 70: 7 });
  for (let i = 0; i < 10; i++) await iniciarConexao({ store, prov: provedor(UM), userId: 7, projectId: 70, env: ENV });
  await assert.rejects(iniciarConexao({ store, prov: provedor(UM), userId: 7, projectId: 70, env: ENV }), /Muitas tentativas/);
});

// ── retorno ───────────────────────────────────────────────────────────────────

test("retorno com uma conta: conecta direto, token cifrado preso ao projeto", async () => {
  const { store, conexoes } = memoria({ 70: 7 });
  const { state, cookies } = await iniciar(store, provedor(UM));
  const r = await processarRetorno({ store, prov: provedor(UM), userId: 7, query: { code: "c1", state }, cookies, env: ENV });
  assert.equal(r.tipo, "concluida");
  const c = [...conexoes.values()][0];
  assert.equal(c.externalAssetId, "111");
  assert.ok(!c.tokenEnc.includes("TOKEN-c1"));
  assert.equal(tokenDaConexao(c, Date.now(), ENV), "TOKEN-c1");
});

test("retorno sem o cookie do navegador, ou de outro usuário: recusado e a tentativa NÃO é consumida", async () => {
  const { store, tentativas } = memoria({ 70: 7 });
  const prov = provedor(UM);
  const { ini, state, cookies } = await iniciar(store, prov);
  const semCookie = await processarRetorno({ store, prov, userId: 7, query: { code: "atacante", state }, cookies: {}, env: ENV });
  assert.deepEqual([semCookie.tipo, (semCookie as any).codigo], ["erro", "navegador"]);
  const outroCookie = await processarRetorno({ store, prov, userId: 7, query: { code: "atacante", state }, cookies: { [ini.cookieNome]: "outro" }, env: ENV });
  assert.equal((outroCookie as any).codigo, "navegador");
  const outroUsuario = await processarRetorno({ store, prov, userId: 8, query: { code: "atacante", state }, cookies, env: ENV });
  assert.equal((outroUsuario as any).codigo, "invalida");
  assert.equal(tentativas.get(ini.attemptId)!.status, "pending");
  // o dono legítimo ainda conclui
  const ok = await processarRetorno({ store, prov, userId: 7, query: { code: "c1", state }, cookies, env: ENV });
  assert.equal(ok.tipo, "concluida");
});

test("retorno repetido: a segunda vez é recusada e o código não é trocado de novo", async () => {
  const { store } = memoria({ 70: 7 });
  const trocas: string[] = [];
  const prov = provedor(DOIS, { trocas });
  const { state, cookies } = await iniciar(store, prov);
  assert.equal((await processarRetorno({ store, prov, userId: 7, query: { code: "c1", state }, cookies, env: ENV })).tipo, "escolher");
  const de2 = await processarRetorno({ store, prov, userId: 7, query: { code: "c1", state }, cookies, env: ENV });
  assert.equal((de2 as any).codigo, "ja_usada");
  assert.deepEqual(trocas, ["c1"]);
});

test("retorno: cancelamento e permissão insuficiente não gravam conexão", async () => {
  const a = memoria({ 70: 7 });
  const r1 = await iniciar(a.store, provedor(UM));
  const c1 = await processarRetorno({ store: a.store, prov: provedor(UM), userId: 7, query: { error: "access_denied", state: r1.state }, cookies: r1.cookies, env: ENV });
  assert.equal((c1 as any).codigo, "cancelado");
  const prov = provedor(UM, { scopes: ["ads_read"] });
  const r2 = await iniciar(a.store, prov);
  const c2 = await processarRetorno({ store: a.store, prov, userId: 7, query: { code: "c", state: r2.state }, cookies: r2.cookies, env: ENV });
  assert.equal((c2 as any).codigo, "permissao");
  assert.equal(a.conexoes.size, 0);
});

test("retorno: projeto apagado entre início e retorno falha sem gravar", async () => {
  const donos: Record<number, number> = { 70: 7 };
  const { store, conexoes } = memoria(donos);
  const { state, cookies } = await iniciar(store, provedor(UM));
  delete donos[70];
  const r = await processarRetorno({ store, prov: provedor(UM), userId: 7, query: { code: "c", state }, cookies, env: ENV });
  assert.equal((r as any).codigo, "projeto");
  assert.equal(conexoes.size, 0);
});

// ── escolha da conta ──────────────────────────────────────────────────────────

test("várias contas: nunca escolhe a primeira sozinho; conta fora da lista é recusada", async () => {
  const { store, conexoes } = memoria({ 70: 7 });
  const prov = provedor(DOIS);
  const { ini, state, cookies } = await iniciar(store, prov);
  assert.equal((await processarRetorno({ store, prov, userId: 7, query: { code: "c", state }, cookies, env: ENV })).tipo, "escolher");
  assert.equal(conexoes.size, 0);
  const pend = await ativosPendentes({ store, userId: 7, attemptId: ini.attemptId, cookies });
  assert.deepEqual(pend.ativos.map((a) => a.id), ["111", "222"]);
  await assert.rejects(confirmarAtivo({ store, prov, userId: 7, attemptId: ini.attemptId, assetId: "999", substituir: false, cookies, env: ENV }), /não está entre/);
  const ok = await confirmarAtivo({ store, prov, userId: 7, attemptId: ini.attemptId, assetId: "222", substituir: false, cookies, env: ENV });
  assert.equal(ok.ok, true);
  assert.equal([...conexoes.values()][0].externalAssetId, "222");
});

test("confirmação repetida ou simultânea não duplica", async () => {
  const { store, conexoes } = memoria({ 70: 7 });
  const prov = provedor(DOIS);
  const { ini, state, cookies } = await iniciar(store, prov);
  await processarRetorno({ store, prov, userId: 7, query: { code: "c", state }, cookies, env: ENV });
  let gravacoes = 0;
  const gravar = store.gravarConexao.bind(store);
  store.gravarConexao = async (c, cond) => { gravacoes++; return gravar(c, cond); };
  const args = { store, prov, userId: 7, attemptId: ini.attemptId, assetId: "111", substituir: false, cookies, env: ENV };
  const [a, b] = await Promise.all([confirmarAtivo(args), confirmarAtivo(args)]);
  assert.equal(gravacoes, 1, "só uma confirmação passa da conclusão atômica");
  assert.equal(a.ok && b.ok, true);
  assert.equal(conexoes.size, 1);
  const de3 = await confirmarAtivo(args);
  assert.equal(de3.ok && de3.idempotente, true);
  assert.equal(conexoes.size, 1);
});

test("confirmação: outro navegador ou outro usuário são recusados", async () => {
  const { store } = memoria({ 70: 7 });
  const prov = provedor(DOIS);
  const { ini, state, cookies } = await iniciar(store, prov);
  await processarRetorno({ store, prov, userId: 7, query: { code: "c", state }, cookies, env: ENV });
  await assert.rejects(confirmarAtivo({ store, prov, userId: 7, attemptId: ini.attemptId, assetId: "111", substituir: false, cookies: {}, env: ENV }), /mesmo navegador/);
  await assert.rejects(confirmarAtivo({ store, prov, userId: 8, attemptId: ini.attemptId, assetId: "111", substituir: false, cookies, env: ENV }), /não encontrada/);
});

test("confirmação depois de 10 minutos: expirada", async () => {
  const { store } = memoria({ 70: 7 });
  const prov = provedor(DOIS);
  const { ini, state, cookies } = await iniciar(store, prov);
  await processarRetorno({ store, prov, userId: 7, query: { code: "c", state }, cookies, env: ENV });
  await assert.rejects(confirmarAtivo({ store, prov, userId: 7, attemptId: ini.attemptId, assetId: "111", substituir: false, cookies, env: ENV, agora: Date.now() + 11 * 60 * 1000 }), /expirou/);
});

test("reconexão mantém a conta já ligada se ela continua na lista; trocar exige confirmação explícita", async () => {
  const { store, conexoes } = memoria({ 70: 7 });
  const prov = provedor(UM);
  let r = await iniciar(store, prov);
  await processarRetorno({ store, prov, userId: 7, query: { code: "c1", state: r.state }, cookies: r.cookies, env: ENV });
  // reconecta vendo duas contas: mantém a 111 sem perguntar
  const prov2 = provedor(DOIS);
  r = await iniciar(store, prov2);
  assert.equal((await processarRetorno({ store, prov: prov2, userId: 7, query: { code: "c2", state: r.state }, cookies: r.cookies, env: ENV })).tipo, "concluida");
  assert.equal([...conexoes.values()][0].externalAssetId, "111");
  // reconecta só com a 222: não troca sozinho
  const prov3 = provedor([{ id: "222", name: "Conta B" }]);
  r = await iniciar(store, prov3);
  assert.equal((await processarRetorno({ store, prov: prov3, userId: 7, query: { code: "c3", state: r.state }, cookies: r.cookies, env: ENV })).tipo, "escolher");
  const sem = await confirmarAtivo({ store, prov: prov3, userId: 7, attemptId: r.ini.attemptId, assetId: "222", substituir: false, cookies: r.cookies, env: ENV });
  assert.equal(sem.ok, false);
  assert.equal([...conexoes.values()][0].externalAssetId, "111");
  const com = await confirmarAtivo({ store, prov: prov3, userId: 7, attemptId: r.ini.attemptId, assetId: "222", substituir: true, cookies: r.cookies, env: ENV });
  assert.equal(com.ok, true);
  assert.equal([...conexoes.values()][0].externalAssetId, "222");
});

// ── isolamento, desconexão e estado ───────────────────────────────────────────

test("desconectar o projeto A não toca o projeto B; dono conferido", async () => {
  const { store, conexoes } = memoria({ 70: 7, 71: 7 });
  for (const projectId of [70, 71]) {
    const r = await iniciar(store, provedor(UM), 7, projectId);
    await processarRetorno({ store, prov: provedor(UM), userId: 7, query: { code: `c${projectId}`, state: r.state }, cookies: r.cookies, env: ENV });
  }
  await assert.rejects(desconectar({ store, userId: 8, projectId: 70, provider: "meta", capability: "ads" }), /Projeto/);
  assert.equal(await desconectar({ store, userId: 7, projectId: 70, provider: "meta", capability: "ads" }), true);
  assert.deepEqual([...conexoes.values()].map((c) => c.projectId), [71]);
});

test("estado: vencida ou sem chave = needs_reauth calculado na leitura", () => {
  const c = cifrarToken("t", aadDoProjeto({ projectId: 70, provider: "meta", capability: "ads", externalAssetId: "111" }), ENV);
  const con: ConexaoProjeto = { projectId: 70, userId: 7, provider: "meta", capability: "ads", externalAssetId: "111", externalAssetName: null, grantedScopes: null, tokenEnc: c.tokenEnc, keyId: c.keyId, tokenExpiresAt: null, status: "active" };
  assert.equal(estadoEfetivo(con, Date.now(), ENV), "active");
  assert.equal(estadoEfetivo({ ...con, tokenExpiresAt: new Date(Date.now() - 1) }, Date.now(), ENV), "needs_reauth");
  assert.equal(estadoEfetivo(con, Date.now(), { ...ENV, CONNECTION_ENC_KEY: "" }), "needs_reauth");
  assert.equal(tokenDaConexao({ ...con, projectId: 71 }, Date.now(), ENV), null);
});

// ── resolvedor ────────────────────────────────────────────────────────────────

function conexaoAtiva(projectId: number, assetId: string, token: string, extra: Partial<ConexaoProjeto> = {}): ConexaoProjeto {
  const base = { projectId, provider: "meta", capability: "ads", externalAssetId: assetId };
  const c = cifrarToken(token, aadDoProjeto(base), ENV);
  return { ...base, userId: 7, externalAssetName: null, grantedScopes: null, tokenEnc: c.tokenEnc, keyId: c.keyId, tokenExpiresAt: null, status: "active", ...extra };
}

function depsResolver(conexoes: Record<number, ConexaoProjeto>, donos: Record<number, number>, campanhas: Record<number, number> = {}, objetos: Record<string, number> = {}) {
  return {
    projetoDoObjetoMeta: async (_userId: number, id: string) => objetos[id] ?? null,
    legado: async (userId: number) => ({ userId, provider: "meta", accessToken: "LEGADO", adAccountId: "999" }),
    conexaoDoProjeto: async (p: number) => conexoes[p] ?? null,
    donoDoProjeto: async (p: number) => donos[p] ?? null,
    projetoDaCampanha: async (c: number) => campanhas[c] ?? null,
    avisar: () => {},
    env: ENV,
    agora: () => Date.now(),
  };
}

test("resolvedor: projeto com conexão usa a do projeto, não a de api_integrations (publicação, métricas, cron, MCP)", async () => {
  const deps = depsResolver({ 70: conexaoAtiva(70, "111", "DO_PROJETO") }, { 70: 7 }, { 500: 70 });
  const porProjeto = await resolverIntegracaoMeta({ userId: 7, projectId: 70 }, deps);
  assert.deepEqual([porProjeto.accessToken, porProjeto.adAccountId], ["DO_PROJETO", "111"]);
  const porCampanha = await resolverIntegracaoMeta({ userId: 7, campaignId: 500 }, deps);
  assert.equal(porCampanha.accessToken, "DO_PROJETO");
});

test("resolvedor: conexão revogada, vencida ou sem chave NÃO cai no token legado", async () => {
  for (const extra of [{ status: "revoked" as const }, { status: "needs_reauth" as const }, { tokenExpiresAt: new Date(Date.now() - 1000) }]) {
    const deps = depsResolver({ 70: conexaoAtiva(70, "111", "X", extra) }, { 70: 7 });
    assert.equal(await resolverIntegracaoMeta({ userId: 7, projectId: 70 }, deps), null);
  }
  const semChave = { ...depsResolver({ 70: conexaoAtiva(70, "111", "X") }, { 70: 7 }), env: { ...ENV, CONNECTION_ENC_KEY: "" } };
  assert.equal(await resolverIntegracaoMeta({ userId: 7, projectId: 70 }, semChave), null);
});

test("resolvedor: sem conexão do projeto, ou sem projeto, mantém api_integrations como hoje", async () => {
  const deps = depsResolver({}, { 70: 7 });
  assert.equal((await resolverIntegracaoMeta({ userId: 7, projectId: 70 }, deps)).accessToken, "LEGADO");
  assert.equal((await resolverIntegracaoMeta({ userId: 7 }, deps)).accessToken, "LEGADO");
});

test("resolvedor: quem não é dono do projeto nunca recebe o token do projeto", async () => {
  const deps = depsResolver({ 70: conexaoAtiva(70, "111", "DO_CLIENTE") }, { 70: 7 });
  const admin = await resolverIntegracaoMeta({ userId: 1, projectId: 70 }, deps);
  assert.equal(admin.accessToken, "LEGADO");
  assert.equal(admin.userId, 1);
});

test("nome do cookie é por tentativa: duas abas não se atropelam", () => {
  assert.notEqual(nomeDoCookie("a".repeat(24)), nomeDoCookie("b".repeat(24)));
});

test("resolvedor: ID da Meta (campanha, conjunto, anúncio) leva à conexão do projeto; desconhecido mantém a do usuário", async () => {
  const deps = depsResolver({ 70: conexaoAtiva(70, "111", "DO_PROJETO") }, { 70: 7 }, {}, { "120249006558020375": 70 });
  assert.equal((await resolverIntegracaoMeta({ userId: 7, metaObjectId: "120249006558020375" }, deps)).accessToken, "DO_PROJETO");
  assert.equal((await resolverIntegracaoMeta({ userId: 7, metaObjectId: "999999999999" }, deps)).accessToken, "LEGADO");
  assert.equal((await resolverIntegracaoMeta({ userId: 7, metaObjectId: "abc" }, deps)).accessToken, "LEGADO");
});

test("cache por projeto resolve uma vez e separa projetos", async () => {
  const { criarResolvedorMetaPorProjeto } = await import("../connections/resolver");
  let chamadas = 0;
  const base = depsResolver({ 70: conexaoAtiva(70, "111", "DO_PROJETO") }, { 70: 7, 71: 7 });
  const deps = { ...base, conexaoDoProjeto: async (p: number) => { chamadas++; return base.conexaoDoProjeto(p); } };
  const porProjeto = criarResolvedorMetaPorProjeto(7, deps);
  assert.equal((await porProjeto(70)).accessToken, "DO_PROJETO");
  assert.equal((await porProjeto(70)).accessToken, "DO_PROJETO");
  assert.equal((await porProjeto(71)).accessToken, "LEGADO");
  assert.equal(chamadas, 2);
});

test("duas abas confirmando contas diferentes ao mesmo tempo: só uma grava, a outra é avisada", async () => {
  const { store, conexoes } = memoria({ 70: 7 });
  const prov = provedor(DOIS);
  const a = await iniciar(store, prov);
  const b = await iniciar(store, prov);
  await processarRetorno({ store, prov, userId: 7, query: { code: "ca", state: a.state }, cookies: a.cookies, env: ENV });
  await processarRetorno({ store, prov, userId: 7, query: { code: "cb", state: b.state }, cookies: b.cookies, env: ENV });
  const r = await Promise.allSettled([
    confirmarAtivo({ store, prov, userId: 7, attemptId: a.ini.attemptId, assetId: "111", substituir: false, cookies: a.cookies, env: ENV }),
    confirmarAtivo({ store, prov, userId: 7, attemptId: b.ini.attemptId, assetId: "222", substituir: false, cookies: b.cookies, env: ENV }),
  ]);
  const ok = r.filter((x) => x.status === "fulfilled" && (x.value as any).ok);
  assert.equal(ok.length, 1);
  const vencedora = ((ok[0] as any).value.ativo.id);
  assert.equal([...conexoes.values()][0].externalAssetId, vencedora);
  // a aba que perdeu, clicando de novo, NÃO recebe "conectada"
  const perdedora = vencedora === "111" ? { t: b, id: "222" } : { t: a, id: "111" };
  await assert.rejects(confirmarAtivo({ store, prov, userId: 7, attemptId: perdedora.t.ini.attemptId, assetId: perdedora.id, substituir: false, cookies: perdedora.t.cookies, env: ENV }), /outra conta/);
});

test("confirmação repetida depois de desconectar não diz que está conectada", async () => {
  const { store } = memoria({ 70: 7 });
  const prov = provedor(DOIS);
  const { ini, state, cookies } = await iniciar(store, prov);
  await processarRetorno({ store, prov, userId: 7, query: { code: "c", state }, cookies, env: ENV });
  const args = { store, prov, userId: 7, attemptId: ini.attemptId, assetId: "111", substituir: false, cookies, env: ENV };
  assert.equal((await confirmarAtivo(args)).ok, true);
  await desconectar({ store, userId: 7, projectId: 70, provider: "meta", capability: "ads" });
  await assert.rejects(confirmarAtivo(args), /outra conta/);
});

test("resolvedor: erro de banco com projeto ou campanha no pedido NÃO cai no token legado", async () => {
  const quebra = async () => { throw new Error("db fora"); };
  const base = () => depsResolver({}, { 70: 7 }, { 500: 70 }, { "120249006558020375": 70 });
  const pedidos = [{ userId: 7, projectId: 70 }, { userId: 7, campaignId: 500 }, { userId: 7, metaObjectId: "120249006558020375" }];
  for (const p of pedidos) {
    for (const quebrado of ["donoDoProjeto", "conexaoDoProjeto"] as const) {
      assert.equal(await resolverIntegracaoMeta(p, { ...base(), [quebrado]: quebra } as any), null, `${JSON.stringify(p)} com ${quebrado} quebrado`);
    }
  }
  assert.equal(await resolverIntegracaoMeta(pedidos[1], { ...base(), projetoDaCampanha: quebra } as any), null);
  assert.equal(await resolverIntegracaoMeta(pedidos[2], { ...base(), projetoDoObjetoMeta: quebra } as any), null);
  const deps = { ...depsResolver({}, { 70: 7 }), donoDoProjeto: quebra };
  assert.equal(await resolverIntegracaoMeta({ userId: 7, projectId: 70 }, deps as any), null);
  assert.equal((await resolverIntegracaoMeta({ userId: 7 }, deps as any)).accessToken, "LEGADO");
});

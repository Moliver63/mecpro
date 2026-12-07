import test from "node:test";
import assert from "node:assert/strict";
import {
  descobrirContas, cabecalhosGoogleAds, rotasEmOrdem, comRotas, loginCustomerIdDaRota, idsDeRecursos, somarMetricas,
  GAQL_CONTA, type RotaAcesso,
} from "../googleAdsAcesso";

// Simulador da API do Google: quem pode ver o que, e com qual login-customer-id.
type Mundo = {
  acessiveis: string[]; // listAccessibleCustomers
  contas: Record<string, { nome: string; manager: boolean; status?: string }>;
  filhos: Record<string, string[]>; // gerente -> clientes
  /** contas que o usuario so alcanca via gerente */
  viaGerente?: Record<string, string>;
};
function mundo(m: Mundo) {
  const chamadas: Array<{ id: string; login?: string; gaql: string }> = [];
  const deps = {
    listarAcessiveis: async () => m.acessiveis,
    consultar: async (id: string, login: string | undefined, gaql: string) => {
      chamadas.push({ id, login, gaql });
      if (gaql === GAQL_CONTA) {
        if (!m.acessiveis.includes(id) && login !== m.viaGerente?.[id]) throw new Error("USER_PERMISSION_DENIED");
        const c = m.contas[id];
        return [{ customer: { id, descriptiveName: c.nome, manager: c.manager, status: c.status ?? "ENABLED" } }];
      }
      // hierarquia: exige login = o proprio gerente
      if (login !== id) throw new Error("USER_PERMISSION_DENIED");
      return (m.filhos[id] ?? []).map((f) => ({ customerClient: { id: f, descriptiveName: m.contas[f].nome, manager: m.contas[f].manager, status: "ENABLED", level: 1 } }));
    },
  };
  return { deps, chamadas };
}

// ── Cenario 1: acesso direto, sem MCC ─────────────────────────────────────────
test("cenario 1: acesso direto sem MCC lista a conta e NAO usa login-customer-id", async () => {
  const w = mundo({ acessiveis: ["1112223334"], contas: { "1112223334": { nome: "Loja da Ana", manager: false } }, filhos: {} });
  const r = await descobrirContas(w.deps);
  assert.deepEqual(r.contas, [{ id: "1112223334", nome: "Loja da Ana", rotas: [{ tipo: "direto" }] }]);
  assert.ok(w.chamadas.every((c) => c.login === undefined), "nenhuma chamada com login-customer-id");
  const h = cabecalhosGoogleAds({ accessToken: "t", developerToken: "d", rota: r.contas[0].rotas[0] });
  assert.equal(h["login-customer-id"], undefined);
  assert.equal(loginCustomerIdDaRota(r.contas[0].rotas[0]), undefined);
});

// ── Cenario 2: so via MCC ─────────────────────────────────────────────────────
test("cenario 2: conta so via MCC aparece com a rota do gerente e login-customer-id = gerente", async () => {
  const w = mundo({
    acessiveis: ["9990001112"], // o usuario so tem acesso ao gerente da agencia
    contas: { "9990001112": { nome: "Agencia X", manager: true }, "5550001112": { nome: "Cliente da Agencia", manager: false } },
    filhos: { "9990001112": ["5550001112"] },
  });
  const r = await descobrirContas(w.deps);
  assert.equal(r.contas.length, 1, "gerente nao e opcao de conta de anuncios");
  assert.deepEqual(r.contas[0].rotas, [{ tipo: "mcc", loginCustomerId: "9990001112" }]);
  const h = cabecalhosGoogleAds({ accessToken: "t", developerToken: "d", rota: r.contas[0].rotas[0] });
  assert.equal(h["login-customer-id"], "9990001112");
});

test("mesma conta por acesso direto e via MCC: uma opcao so, direta primeiro", async () => {
  const w = mundo({
    acessiveis: ["5550001112", "9990001112"],
    contas: { "9990001112": { nome: "Agencia X", manager: true }, "5550001112": { nome: "Cliente", manager: false } },
    filhos: { "9990001112": ["5550001112"] },
  });
  const r = await descobrirContas(w.deps);
  assert.equal(r.contas.length, 1);
  assert.deepEqual(r.contas[0].rotas, [{ tipo: "direto" }, { tipo: "mcc", loginCustomerId: "9990001112" }]);
  assert.equal(loginCustomerIdDaRota(rotasEmOrdem(r.contas[0])[0]), undefined, "usa a direta primeiro");
});

test("falha em um gerente nao derruba a lista; vira aviso", async () => {
  const w = mundo({
    acessiveis: ["1112223334", "9990001112"],
    contas: { "1112223334": { nome: "Direta", manager: false }, "9990001112": { nome: "G", manager: true } },
    filhos: {},
  });
  const deps = { ...w.deps, consultar: async (id: string, login: string | undefined, g: string) => {
    if (login) throw new Error("USER_PERMISSION_DENIED"); return w.deps.consultar(id, login, g); } };
  const r = await descobrirContas(deps);
  assert.equal(r.contas.length, 1);
  assert.equal(r.avisos.length, 1);
});

test("conta cancelada nao e opcao; gerente nao e opcao", async () => {
  const w = mundo({
    acessiveis: ["1112223334", "1112223335"],
    contas: { "1112223334": { nome: "Cancelada", manager: false, status: "CANCELED" }, "1112223335": { nome: "Ok", manager: false } },
    filhos: {},
  });
  const r = await descobrirContas(w.deps);
  assert.deepEqual(r.contas.map((c) => c.id), ["1112223335"]);
});

// ── Troca de rota ─────────────────────────────────────────────────────────────
test("rota direta negada cai na via MCC; outro erro nao troca de rota", async () => {
  const rotas: RotaAcesso[] = [{ tipo: "direto" }, { tipo: "mcc", loginCustomerId: "9990001112" }];
  const usadas: Array<string | undefined> = [];
  const ok = await comRotas(rotas, async (r) => {
    usadas.push(loginCustomerIdDaRota(r));
    if (r.tipo === "direto") throw new Error("403 USER_PERMISSION_DENIED");
    return "ok";
  });
  assert.equal(ok.resultado, "ok");
  assert.deepEqual(usadas, [undefined, "9990001112"]);

  const usadas2: number[] = [];
  await assert.rejects(comRotas(rotas, async () => { usadas2.push(1); throw new Error("RESOURCE_EXHAUSTED"); }), /RESOURCE_EXHAUSTED/);
  assert.equal(usadas2.length, 1, "erro de cota nao tenta outra rota");
});

test("rota salva valida vai primeiro", () => {
  const conta = { id: "1", nome: "x", rotas: [{ tipo: "direto" }, { tipo: "mcc", loginCustomerId: "9990001112" }] as RotaAcesso[] };
  assert.equal(loginCustomerIdDaRota(rotasEmOrdem(conta, { tipo: "mcc", loginCustomerId: "9990001112" })[0]), "9990001112");
  assert.equal(rotasEmOrdem(conta, { tipo: "mcc", loginCustomerId: "0000000000" })[0].tipo, "direto", "rota salva que nao existe mais e ignorada");
});

// ── Cabecalhos ────────────────────────────────────────────────────────────────
test("sem developer token o cabecalho e omitido; com ele, enviado", () => {
  assert.equal(cabecalhosGoogleAds({ accessToken: "t" })["developer-token"], undefined);
  assert.equal(cabecalhosGoogleAds({ accessToken: "t", developerToken: "abc" })["developer-token"], "abc");
});

test("ids de recurso viram ids puros, sem repetir", () => {
  assert.deepEqual(idsDeRecursos(["customers/1112223334", "customers/1112223334", "customers/x"]), ["1112223334"]);
});

// ── Cenario 3 (conexao antiga) e metricas ─────────────────────────────────────
test("conexao antiga (sem rota salva): conta direta segue sem login-customer-id", () => {
  // Legado: integracao so com accountId. Sem rota salva, a ordem padrao e direto primeiro.
  const antiga = { id: "1112223334", nome: "1112223334", rotas: [{ tipo: "direto" }] as RotaAcesso[] };
  assert.equal(loginCustomerIdDaRota(rotasEmOrdem(antiga, null)[0]), undefined);
});

test("metricas: gasto em micros, impressoes e cliques (camelCase e snake_case)", () => {
  const r = somarMetricas([
    { metrics: { costMicros: "2500000", impressions: "100", clicks: "7" } },
    { metrics: { cost_micros: 1500000, impressions: 50, clicks: 3 } },
  ]);
  assert.deepEqual(r, { gasto: 4, impressoes: 150, cliques: 10 });
});

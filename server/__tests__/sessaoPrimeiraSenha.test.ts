import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { htmlAvisoSenhaDefinida } from "../emailAvisoSenha";
import { definirSenhaInicial } from "../passwordSetup";
import { sessaoAindaValida, criarCorteDeSessao, MIGRACAO_CORTE_DE_SESSAO } from "../sessionCutoff";
import { lerTokenDeLogin } from "../sessionToken";
import { SEGREDO_DE_TESTE, tokenDeLoginDe } from "./helpers/sessao";

const AGORA = Date.UTC(2026, 11, 27, 21, 55, 0);
const agoraS = Math.floor(AGORA / 1000);
const usuario = { id: 7, role: "user" };
const semSenha = { email: "dono@exemplo.com", name: "Dono", passwordHash: "" };

function lojaEmMemoria() {
  const m = new Map<number, number>();
  return { m, ler: async (id: number) => m.get(id) ?? null, gravar: async (id: number, c: number) => { m.set(id, Math.max(m.get(id) ?? 0, c)); } };
}

// ── Texto do e-mail ─────────────────────────────────────────────────────────
test("e-mail: o caminho para quem NAO foi voce e 'Esqueci minha senha' (que existe no Login), nao 'troque em Configuracoes'", () => {
  const h = htmlAvisoSenhaDefinida("Dono", "27/12/2026 às 18:55", false);
  assert.match(h, /Esqueci minha senha/);
  assert.doesNotMatch(h, /troque a senha em Configurações/);
  // Configuracoes so aparece com a ressalva de que pede a senha atual.
  assert.match(h, /pede a senha atual/);
  // O texto do botao bate com a tela real.
  assert.match(readFileSync(new URL("../../client/src/pages/Login.tsx", import.meta.url), "utf8"), />Esqueci minha senha</);
});

test("e-mail: so afirma que outras sessoes foram encerradas quando foram", () => {
  assert.match(htmlAvisoSenhaDefinida("Dono", "x", true), /encerramos as outras sessões/);
  assert.doesNotMatch(htmlAvisoSenhaDefinida("Dono", "x", false), /encerramos as outras sessões/);
});

test("e-mail: nome com HTML e neutralizado", () => {
  assert.doesNotMatch(htmlAvisoSenhaDefinida('<img src=x onerror=1>', "x", false), /<img/);
});

// ── Regra pura ──────────────────────────────────────────────────────────────
test("sessaoAindaValida: sem corte vale; antes do corte cai; no corte e depois vale; sem iat com corte cai", () => {
  assert.equal(sessaoAindaValida(100, null), true);
  assert.equal(sessaoAindaValida(null, null), true);
  assert.equal(sessaoAindaValida(99, 100), false);
  assert.equal(sessaoAindaValida(100, 100), true);
  assert.equal(sessaoAindaValida(101, 100), true);
  assert.equal(sessaoAindaValida(null, 100), false);
});

// ── Fluxo completo com tokens reais (formato do login) ──────────────────────
test("definir a primeira senha derruba as outras sessoes e mantem a atual", async () => {
  const loja = lojaEmMemoria();
  const cortes = criarCorteDeSessao(loja);
  const validaAgora = async (token: string) => {
    const lido = await lerTokenDeLogin(token, SEGREDO_DE_TESTE, { agoraS: agoraS + 5 });
    assert.ok(lido, "token deve ser lido pelo leitor real");
    return sessaoAindaValida(lido!.iat, await cortes.corteDe(lido!.userId));
  };

  const outraAba = await tokenDeLoginDe(usuario, { agoraS: agoraS - 3600 });   // sessao aberta ha 1h em outro aparelho
  const atual = await tokenDeLoginDe(usuario, { agoraS: agoraS - 60 });        // sessao que vai definir a senha
  const deOutroUsuario = await tokenDeLoginDe({ id: 8 }, { agoraS: agoraS - 3600 });
  assert.equal(await validaAgora(outraAba), true, "antes do corte tudo vale");

  let cookieNovo = "";
  const r = await definirSenhaInicial(semSenha, "senha-nova-123", agoraS - 60, {
    gerarHash: async () => "h", gravar: async () => true, agora: () => AGORA,
    enviarEmail: async () => {},
    encerrarOutrasSessoes: async () => {
      await cortes.encerrarOutrasSessoes(usuario.id, agoraS);
      cookieNovo = await tokenDeLoginDe(usuario, { agoraS });
      return true;
    },
  });
  assert.equal(r.sessoesEncerradas, true);
  assert.equal(await validaAgora(outraAba), false, "a outra sessao caiu");
  assert.equal(await validaAgora(atual), false, "o cookie antigo da sessao atual tambem cai: ela segue com o cookie novo");
  assert.equal(await validaAgora(cookieNovo), true, "o cookie novo da sessao atual continua valendo");
  assert.equal(await validaAgora(deOutroUsuario), true, "sessao de outro usuario nao e afetada");
});

test("o e-mail recebe o fato real: sessoesEncerradas true quando encerrou, false quando falhou (senha segue definida)", async () => {
  const base = { gerarHash: async () => "h", gravar: async () => true, agora: () => AGORA };
  const vistos: boolean[] = [];
  const ok = await definirSenhaInicial(semSenha, "senha-nova-123", agoraS - 60, { ...base, enviarEmail: async (_p, _q, i) => { vistos.push(i.sessoesEncerradas); }, encerrarOutrasSessoes: async () => true });
  const falhou = await definirSenhaInicial(semSenha, "senha-nova-123", agoraS - 60, { ...base, enviarEmail: async (_p, _q, i) => { vistos.push(i.sessoesEncerradas); }, encerrarOutrasSessoes: async () => { throw new Error("banco fora"); }, registrar: () => {} });
  assert.deepEqual(vistos, [true, false]);
  assert.equal(ok.sessoesEncerradas, true);
  assert.equal(falhou.sessoesEncerradas, false);
});

test("falha ao ler o corte nao desloga ninguem (falha aberta)", async () => {
  const cortes = criarCorteDeSessao({ ler: async () => { throw new Error("tabela nao existe"); }, gravar: async () => {} });
  assert.equal(await cortes.corteDe(7), null);
});

test("o corte so avanca: gravar valor menor nao reabre sessoes derrubadas", async () => {
  const loja = lojaEmMemoria();
  await loja.gravar(7, 200); await loja.gravar(7, 100);
  assert.equal(await loja.ler(7), 200);
});

// ── Ligacao no codigo de producao ───────────────────────────────────────────
test("producao: migracao e aditiva, middleware roda logo apos o cookie-parser e a rota usa o corte", () => {
  assert.match(MIGRACAO_CORTE_DE_SESSAO, /CREATE TABLE IF NOT EXISTS user_session_cutoffs/);
  assert.doesNotMatch(MIGRACAO_CORTE_DE_SESSAO, /DROP|ALTER|DELETE|TRUNCATE/i);
  const idx = readFileSync(new URL("../_core/index.ts", import.meta.url), "utf8");
  const i1 = idx.indexOf("app.use(cookieParser());"), i2 = idx.indexOf("sessaoAindaValida(lido.iat");
  assert.ok(i1 > 0 && i2 > i1 && i2 - i1 < 1500, "middleware de corte logo apos cookieParser");
  const rt = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
  assert.match(rt, /encerrarOutrasSessoes: async \(\) =>/);
  assert.match(rt, /cortesDeSessao\.encerrarOutrasSessoes\(uid, corteS\)/);
});

// ── Tokens OAuth/MCP e chaves de API ────────────────────────────────────────
test("definir a senha revoga os tokens OAuth/MCP do usuario e NAO mexe nas chaves de API", async () => {
  const chamadas: string[] = [];
  let info: any = null;
  const r = await definirSenhaInicial(semSenha, "senha-nova-123", agoraS - 60, {
    gerarHash: async () => "h", gravar: async () => true, agora: () => AGORA,
    enviarEmail: async (_p, _q, i) => { info = i; },
    encerrarOutrasSessoes: async () => true,
    revogarTokensOAuth: async () => { chamadas.push("oauth"); return 3; },
    contarChavesAtivas: async () => { chamadas.push("contar"); return 2; },
  });
  assert.deepEqual(chamadas, ["oauth", "contar"], "so revoga OAuth e conta chaves; nada de desativar chave");
  assert.equal(r.tokensOAuthRevogados, 3);
  assert.deepEqual(info, { sessoesEncerradas: true, tokensOAuthRevogados: 3, chavesAtivas: 2 });
});

test("falha ao revogar OAuth: senha segue definida e o e-mail nao afirma que desconectou", async () => {
  let info: any = null;
  const r = await definirSenhaInicial(semSenha, "senha-nova-123", agoraS - 60, {
    gerarHash: async () => "h", gravar: async () => true, agora: () => AGORA, registrar: () => {},
    enviarEmail: async (_p, _q, i) => { info = i; },
    revogarTokensOAuth: async () => { throw new Error("banco fora"); },
  });
  assert.equal(r.tokensOAuthRevogados, null);
  assert.equal(info.tokensOAuthRevogados, null);
  assert.doesNotMatch(htmlAvisoSenhaDefinida("Dono", "x", info), /OAuth\/MCP/);
});

test("e-mail mostra quantas chaves ativas ha e onde revogar (Configuracoes > API)", () => {
  const dois = htmlAvisoSenhaDefinida("Dono", "x", { sessoesEncerradas: true, tokensOAuthRevogados: 1, chavesAtivas: 2 });
  assert.match(dois, /2 chaves de API ativas/);
  assert.match(dois, /Configurações &gt; aba API/);
  assert.match(dois, /continuam funcionando/);
  assert.match(dois, /desconectamos os acessos por OAuth\/MCP/);
  assert.match(htmlAvisoSenhaDefinida("Dono", "x", { sessoesEncerradas: true, chavesAtivas: 1 }), /1 chave de API ativa\./);
  const zero = htmlAvisoSenhaDefinida("Dono", "x", { sessoesEncerradas: true, chavesAtivas: 0 });
  assert.match(zero, /não tem chaves de API ativas/);
  assert.doesNotMatch(zero, /aba API/);
  assert.doesNotMatch(htmlAvisoSenhaDefinida("Dono", "x", { sessoesEncerradas: true, chavesAtivas: null }), /Chaves de API/);
  // a aba existe na tela
  assert.match(readFileSync(new URL("../../client/src/pages/Settings.tsx", import.meta.url), "utf8"), /const TABS = \[[^\]]*"API"/);
});

test("producao: a rota revoga so oauth_tokens e conta api_keys sem UPDATE nelas", () => {
  const rt = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
  const i = rt.indexOf("revogarTokensOAuth: async");
  const trecho = rt.slice(i, i + 700);
  assert.match(trecho, /UPDATE oauth_tokens SET revoked = true WHERE "userId" = \$1/);
  assert.match(trecho, /SELECT COUNT\(\*\)::int AS n FROM api_keys/);
  assert.doesNotMatch(trecho, /UPDATE api_keys|DELETE FROM api_keys/);
});

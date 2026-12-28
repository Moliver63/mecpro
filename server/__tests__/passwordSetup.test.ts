import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  contaTemSenha, validarDefinirSenhaInicial, loginRecente, definirSenhaInicial, dataHoraBR, ErroDefinirSenha,
  ERRO_JA_TEM_SENHA, ERRO_SENHA_CURTA, ERRO_SESSAO_ANTIGA, SENHA_MIN,
} from "../passwordSetup";

const AGORA = Date.UTC(2026, 11, 27, 21, 55, 0); // 27/12/2026 18:55 em Brasilia
const iat = (minutosAtras: number) => Math.floor(AGORA / 1000) - minutosAtras * 60;
const semSenha = { email: "dono@exemplo.com", name: "Dono", passwordHash: "" };

function deps(over: Partial<Parameters<typeof definirSenhaInicial>[3]> = {}) {
  const chamadas = { gravou: 0, emails: [] as Array<{ para: any; quando: Date }>, logs: [] as string[] };
  return {
    chamadas,
    d: {
      gerarHash: async (s: string) => `hash:${s.length}`,
      gravar: async () => { chamadas.gravou++; return true; },
      enviarEmail: async (para: any, quando: Date) => { chamadas.emails.push({ para, quando }); },
      registrar: (_n: any, m: string) => { chamadas.logs.push(m); },
      agora: () => AGORA,
      ...over,
    },
  };
}

test("conta criada pelo Google (hash vazio ou nulo) nao tem senha", () => {
  assert.equal(contaTemSenha({ passwordHash: "" }), false);
  assert.equal(contaTemSenha({ passwordHash: null }), false);
  assert.equal(contaTemSenha(undefined), false);
  assert.equal(contaTemSenha({ passwordHash: "$2b$10$abc" }), true);
});

test("login recente: ate 10 minutos passa; mais antigo, sem iat ou no futuro e recusado", () => {
  assert.equal(loginRecente(iat(0), AGORA), true);
  assert.equal(loginRecente(iat(10), AGORA), true);
  assert.equal(loginRecente(iat(11), AGORA), false);
  assert.equal(loginRecente(iat(-30), AGORA), false);
  assert.equal(loginRecente(null, AGORA), false);
  assert.equal(loginRecente(undefined, AGORA), false);
});

test("sessao antiga e recusada: nao grava e nao envia e-mail", async () => {
  const { chamadas, d } = deps();
  await assert.rejects(() => definirSenhaInicial(semSenha, "12345678", iat(30), d), (e: any) => e instanceof ErroDefinirSenha && e.message === ERRO_SESSAO_ANTIGA);
  await assert.rejects(() => definirSenhaInicial(semSenha, "12345678", null, d), /entre de novo pelo Google/);
  assert.equal(chamadas.gravou, 0);
  assert.equal(chamadas.emails.length, 0);
});

test("sessao recente: grava e dispara o e-mail ao dono com a data e hora", async () => {
  const { chamadas, d } = deps();
  const r = await definirSenhaInicial(semSenha, "12345678", iat(2), d);
  assert.equal(r.emailEnviado, true);
  assert.equal(chamadas.gravou, 1);
  assert.equal(chamadas.emails.length, 1);
  assert.equal(chamadas.emails[0].para.email, "dono@exemplo.com");
  assert.equal(chamadas.emails[0].quando.getTime(), AGORA);
  assert.equal(dataHoraBR(chamadas.emails[0].quando), "27/12/2026 às 18:55");
});

test("falha do e-mail nao desfaz a senha (vai para o log, sem expor erro) e nao inventa envio", async () => {
  const { chamadas, d } = deps({ enviarEmail: async () => { throw new Error("resend 500 detalhe interno"); } });
  const r = await definirSenhaInicial(semSenha, "12345678", iat(1), d);
  assert.equal(r.emailEnviado, false);
  assert.equal(chamadas.gravou, 1);
  assert.equal(chamadas.logs.length, 1);
});

test("mesma regra de forca do cadastro: minimo de 8 caracteres, e o cadastro usa a mesma constante", () => {
  assert.equal(SENHA_MIN, 8);
  assert.equal(validarDefinirSenhaInicial(semSenha, "1234567", iat(1), AGORA), ERRO_SENHA_CURTA);
  assert.equal(validarDefinirSenhaInicial(semSenha, "12345678", iat(1), AGORA), null);
  const r = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
  assert.match(r, /password: z\.string\(\)\.min\(SENHA_MIN\)/);
});

test("conta que ja tem senha nao usa este caminho; corrida entre janelas nao sobrescreve", async () => {
  const { chamadas, d } = deps();
  await assert.rejects(() => definirSenhaInicial({ ...semSenha, passwordHash: "$2b$10$abc" }, "12345678", iat(1), d), /já tem senha/);
  const perdeu = deps({ gravar: async () => false });
  await assert.rejects(() => definirSenhaInicial(semSenha, "12345678", iat(1), perdeu.d), (e: any) => e.message === ERRO_JA_TEM_SENHA);
  assert.equal(perdeu.chamadas.emails.length, 0);
  assert.equal(chamadas.gravou, 0);
});

test("todas as emissoes de sessao gravam iat (sem isso nenhuma sessao seria 'recente')", () => {
  // as tres emissoes (senha, Google, Facebook) passam pelo emissor unico, que grava iat
  for (const f of ["../_core/router.ts", "../_core/index.ts", "../facebookLoginRoutes.ts"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.match(src, /emitirTokenDeLogin\(/, f);
    assert.doesNotMatch(src, /new SignJWT\(/, `${f}: emissao fora do emissor unico`);
  }
  const emissor = readFileSync(new URL("../sessionToken.ts", import.meta.url), "utf8");
  assert.match(emissor, /\.setIssuedAt\(iat\)/);
  const ctx = readFileSync(new URL("../_core/context.ts", import.meta.url), "utf8");
  assert.match(ctx, /usuarioDaSessao\(/);
  assert.match(ctx, /sessionIat/);
});


test("router e telas: sessao antiga vira FORBIDDEN, tela oferece entrar de novo pelo Google; hasPassword nao devolve hash", () => {
  const r = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
  const i = r.indexOf("setInitialPassword: protectedProcedure");
  const bloco = r.slice(i, r.indexOf("changePassword: protectedProcedure", i));
  assert.match(bloco, /"passwordHash" IS NULL OR "passwordHash" = ''/);
  assert.match(bloco, /\(ctx as any\)\.sessionIat/);
  assert.match(bloco, /ERRO_SESSAO_ANTIGA \? "FORBIDDEN"/);
  assert.doesNotMatch(r.slice(r.indexOf("hasPassword: protectedProcedure"), i), /return \{[^}]*passwordHash/);
  const s = readFileSync(new URL("../../client/src/pages/Settings.tsx", import.meta.url), "utf8");
  assert.match(s, /Entrar de novo pelo Google/);
  assert.match(s, /\.filter\(k => !\(semSenha && k === "current"\)\)/);
  const l = readFileSync(new URL("../../client/src/pages/Login.tsx", import.meta.url), "utf8");
  assert.match(l, /Criou a conta com o Google/);
});

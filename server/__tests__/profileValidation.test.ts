import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nomeDaEmpresaValido, nomeParaGravar, traduzirErroDeBancoDoPerfil, ErroDePerfil, MENSAGEM_NOME_DA_EMPRESA } from "../../shared/profileValidation";

test("nome da empresa valido: texto com 2+ caracteres uteis", () => {
  assert.equal(nomeDaEmpresaValido("  Acme   Ltda "), "Acme Ltda");
  for (const v of [undefined, null, "", "   ", "A", 12, {}]) assert.equal(nomeDaEmpresaValido(v), null);
});

test("gravar: perfil novo sem nome (ausente, nulo, vazio) e recusado, nunca vai ao banco", () => {
  for (const entrada of [{}, { companyName: undefined }, { companyName: null }, { companyName: "" }, { companyName: "  " }]) {
    assert.throws(() => nomeParaGravar(entrada as any, null), (e: any) => e instanceof ErroDePerfil && e.message === MENSAGEM_NOME_DA_EMPRESA);
  }
  assert.equal(nomeParaGravar({ companyName: " Acme " }, null), "Acme");
});

test("atualizar: nunca apaga um nome que ja existe; atualizacao parcial nao mexe", () => {
  assert.equal(nomeParaGravar({ companyName: "" }, { companyName: "Acme" }), "Acme");
  assert.equal(nomeParaGravar({}, { companyName: "Acme" }), undefined);
  assert.equal(nomeParaGravar({ companyName: "Nova" }, { companyName: "Acme" }), "Nova");
  assert.throws(() => nomeParaGravar({ companyName: "" }, { companyName: "" }), ErroDePerfil);
});

test("erro cru do banco (o do skincare) vira texto de gente, sem nome de tabela nem SQL", () => {
  const cru = 'null value in column "companyName" of relation "client_profiles" violates not-null constraint';
  const t = traduzirErroDeBancoDoPerfil(new Error(cru))!;
  assert.match(t, /Falta preencher o nome da empresa no Perfil \(Módulo 1\)/);
  assert.doesNotMatch(t, /client_profiles|constraint|null value/);
  assert.equal(traduzirErroDeBancoDoPerfil(new Error("timeout")), null);
  assert.match(traduzirErroDeBancoDoPerfil(new Error('null value in column "foo" of relation "campaigns" violates not-null constraint'))!, /campo obrigatório/);
});

test("todo caminho de gravacao passa pela regra: db, router (zod + geracao), tela e progresso do M1", () => {
  const db = readFileSync(new URL("../db.ts", import.meta.url), "utf8");
  const i = db.indexOf("export async function upsertClientProfile");
  const fn = db.slice(i, db.indexOf("// ============ COMPETITORS", i));
  assert.match(fn, /nomeParaGravar\(/);
  assert.match(fn, /traduzirErroDeBancoDoPerfil\(e\)/);
  const r = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
  assert.match(r, /companyName: z\.string\(\)\.trim\(\)\.min\(2, MENSAGEM_NOME_DA_EMPRESA\)/);
  const g = r.indexOf("const clientProfile = await db.getClientProfile(input.projectId);");
  assert.match(r.slice(g, g + 400), /nomeDaEmpresaValido\(\(clientProfile as any\)\?\.companyName\)[\s\S]*PRECONDITION_FAILED/);
  assert.ok(g < r.indexOf("iniciarGeracao(ctx.user.id"), "a checagem vem antes de iniciar a geracao");
  assert.match(r, /traduzirErroDeBancoDoPerfil\(e\);\s*\n\s*if \(doPerfil\) throw new TRPCError\(\{ code: "PRECONDITION_FAILED"/);
  const ui = readFileSync(new URL("../../client/src/pages/ClientProfile.tsx", import.meta.url), "utf8");
  assert.match(ui, /nomeDaEmpresaValido\(form\.companyName\)/);
  const pd = readFileSync(new URL("../../client/src/pages/ProjectDetail.tsx", import.meta.url), "utf8");
  assert.match(pd, /!!profile && !!nomeDaEmpresaValido/);
});

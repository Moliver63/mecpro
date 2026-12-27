import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ativosPendentes, ativosPendentesOuObsoleta, ErroConexao, TENTATIVA_OBSOLETA } from "../connections/nucleo";

// Store minimo: nenhuma tentativa existe (URL antiga com ?conexao=<id>).
const storeVazio: any = { buscarTentativa: async () => null };

test("tentativa inexistente gera ErroConexao 'invalida', que o painel trata como obsoleta (sem toast de erro)", async () => {
  await assert.rejects(
    () => ativosPendentes({ store: storeVazio, userId: 1, attemptId: "a".repeat(24), cookies: {} }),
    (e: any) => e instanceof ErroConexao && TENTATIVA_OBSOLETA.has(e.codigo),
  );
});

test("id mal formado tambem e obsoleto, nao defeito", async () => {
  await assert.rejects(
    () => ativosPendentes({ store: storeVazio, userId: 1, attemptId: "lixo", cookies: {} }),
    (e: any) => e instanceof ErroConexao && TENTATIVA_OBSOLETA.has(e.codigo),
  );
});

test("so codigos de 'nao vale mais' sao obsoletos; projeto inexistente continua sendo erro", () => {
  for (const c of ["invalida", "expirada", "ja_usada", "navegador"]) assert.ok(TENTATIVA_OBSOLETA.has(c), c);
  assert.ok(!TENTATIVA_OBSOLETA.has("projeto"));
  assert.ok(!TENTATIVA_OBSOLETA.has("substituir"));
});

test("painel: obsoleta limpa a URL, nao dispara toast.error e mostra o estado real; Configuracoes explica que o selo e da conta", () => {
  const painel = readFileSync(new URL("../../client/src/components/IntegracoesDoProjeto.tsx", import.meta.url), "utf8");
  const ini = painel.indexOf("pendentes.data?.obsoleta");
  assert.ok(ini >= 0 && painel.indexOf("[pendentes.data]", ini) > ini);
  const bloco = painel.slice(ini, painel.indexOf("[pendentes.data]", ini));
  assert.match(bloco, /limparRetorno\(\)/);
  assert.doesNotMatch(bloco, /toast\.error/);
  assert.match(painel, /conexão real deste projeto/);
  const settings = readFileSync(new URL("../../client/src/pages/Settings.tsx", import.meta.url), "utf8");
  assert.match(settings, /conexão da sua conta\. Cada projeto pode ter a própria conexão/);
});

// Tentativa real de outro usuario (7). Quem pergunta e o usuario 8.
const tentativaAlheia: any = {
  id: "a".repeat(24), userId: 7, projectId: 1, provider: "meta", capability: "ads", stateHash: "s", bindingHash: "b",
  status: "awaiting_asset", tokenEnc: null, keyId: null, tokenExpiresAt: null, grantedScopes: null, assets: [], expiresAt: new Date(Date.now() + 60_000),
};
const storeComTentativa: any = { buscarTentativa: async (id: string) => (id === tentativaAlheia.id ? { ...tentativaAlheia } : null) };

test("ativosPendentesOuObsoleta (codigo de producao): inexistente e tentativa de outro usuario dao o MESMO corpo", async () => {
  const inexistente = await ativosPendentesOuObsoleta({ store: storeComTentativa, userId: 8, attemptId: "b".repeat(24), cookies: {} });
  const alheia = await ativosPendentesOuObsoleta({ store: storeComTentativa, userId: 8, attemptId: tentativaAlheia.id, cookies: {} });
  assert.deepEqual(alheia, inexistente);
  assert.equal((alheia as any).obsoleta, true);
  assert.equal((alheia as any).projectId, null);
});

test("ativosPendentesOuObsoleta: id mal formado e obsoleto; erro que nao e de tentativa continua sendo erro", async () => {
  const r: any = await ativosPendentesOuObsoleta({ store: storeComTentativa, userId: 8, attemptId: "lixo", cookies: {} });
  assert.equal(r.obsoleta, true);
  const quebrada: any = { buscarTentativa: async () => { throw new Error("banco caiu"); } };
  await assert.rejects(() => ativosPendentesOuObsoleta({ store: quebrada, userId: 8, attemptId: "c".repeat(24), cookies: {} }), /banco caiu/);
});

test("o router chama a funcao testada (nao reimplementa o catch)", () => {
  const router = readFileSync(new URL("../_core/connectionsRouter.ts", import.meta.url), "utf8");
  assert.match(router, /ativosPendentesOuObsoleta\(/);
  assert.doesNotMatch(router, /TENTATIVA_OBSOLETA/);
});

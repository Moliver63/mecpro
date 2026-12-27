import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ativosPendentes, ErroConexao, TENTATIVA_OBSOLETA } from "../connections/nucleo";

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
  const bloco = painel.slice(ini, painel.indexOf("[pendentes.data]", ini));
  assert.match(bloco, /limparRetorno\(\)/);
  assert.doesNotMatch(bloco, /toast\.error/);
  assert.match(painel, /conexão real deste projeto/);
  const settings = readFileSync(new URL("../../client/src/pages/Settings.tsx", import.meta.url), "utf8");
  assert.match(settings, /conexão da sua conta\. Cada projeto pode ter a própria conexão/);
});

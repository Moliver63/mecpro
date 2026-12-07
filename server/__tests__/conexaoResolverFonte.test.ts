/**
 * Teste de fonte (spec 2026-12-07, PR B): nenhum consumidor lê a conexão Meta de api_integrations sem
 * passar pelo resolvedor único (server/connections/resolver.ts). Se um arquivo voltar a chamar
 * getApiIntegration(..., "meta") ou filtrar api_integrations por provider meta, um projeto com conexão
 * por autorização poderia publicar numa conta e medir em outra.
 *
 * Exceções têm de estar marcadas no próprio código com "conexoes:legado-permitido" e o motivo,
 * até 8 linhas acima (diagnóstico de admin, manutenção dos tokens antigos, contagem sem token).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const RAIZ = join(import.meta.dirname, "..");

function arquivos(dir: string): string[] {
  const out: string[] = [];
  for (const nome of readdirSync(dir)) {
    const p = join(dir, nome);
    if (nome === "__tests__" || nome === "node_modules") continue;
    if (statSync(p).isDirectory()) out.push(...arquivos(p));
    else if (/\.ts$/.test(nome)) out.push(p);
  }
  return out;
}

const PADROES: Array<[string, RegExp]> = [
  ["getApiIntegration(..., \"meta\")", /getApiIntegration\([^)]*["']meta["']\s*\)/],
  ["filtro SQL provider = 'meta'", /provider\s*=\s*'meta'/],
  ["Drizzle provider meta", /\.provider\s*,\s*["']meta["']\s*\)/],
  ["lista filtrada por provider meta", /\.find\(\s*\(?\s*\w+\s*\)?\s*=>\s*\w+\.provider\s*===\s*["']meta["']/],
];

const PERMITIDO_ONDE = new Set(["connections/resolver.ts"]);

test("nenhum consumidor lê a conexão Meta fora do resolvedor", () => {
  const violacoes: string[] = [];
  for (const arq of arquivos(RAIZ)) {
    const rel = relative(RAIZ, arq).replace(/\\/g, "/");
    if (PERMITIDO_ONDE.has(rel)) continue;
    const linhas = readFileSync(arq, "utf8").split("\n");
    linhas.forEach((linha, i) => {
      for (const [nome, re] of PADROES) {
        if (!re.test(linha)) continue;
        const contexto = linhas.slice(Math.max(0, i - 8), i + 1).join("\n");
        if (contexto.includes("conexoes:legado-permitido")) continue;
        violacoes.push(`${rel}:${i + 1} (${nome})`);
      }
    });
  }
  assert.deepEqual(violacoes, [], `Leitura da conexão Meta fora do resolvedor:\n${violacoes.join("\n")}`);
});

test("o detector pega as formas conhecidas (prova de que o teste falha)", () => {
  const exemplos = [
    `const i = await db.getApiIntegration(ctx.user.id, "meta");`,
    `WHERE i.provider = 'meta' AND i."isActive" = 1`,
    `eq(apiIntegrations.provider, 'meta'),`,
    `const meta = (metaInt as any[]).find(i => i.provider === "meta");`,
  ];
  for (const e of exemplos) assert.ok(PADROES.some(([, re]) => re.test(e)), e);
});

test("uploads de mídia, páginas e públicos recebem o contexto da campanha", () => {
  const schema = readFileSync(join(RAIZ, "../shared/campaignCreative.schema.ts"), "utf8");
  assert.match(schema, /uploadImageToMetaInputSchema = z\.object\(\{[\s\S]*?\.\.\.contextoDoUpload/);
  assert.match(schema, /uploadVideoToMetaInputSchema = z\.object\(\{[\s\S]*?\.\.\.contextoDoUpload/);
  const publicar = readFileSync(join(RAIZ, "campaignPublish.ts"), "utf8");
  assert.match(publicar, /resolverPaginaMeta\(userId, opts\.pageId, listarPaginasMetaConectadas, \{ campaignId: opts\.campaignId \}\)/);
  assert.match(publicar, /uploadImageToMeta\(\{[\s\S]*?campaignId: opts\.campaignId/);
});

test("cliente: nenhuma tela usa no navegador o token Meta de integrations.list", () => {
  const raizCliente = join(RAIZ, "../client/src");
  const tsx = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === "__tests__" || n === "node_modules") return [];
    return statSync(p).isDirectory() ? tsx(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
  const violacoes: string[] = [];
  for (const arq of tsx(raizCliente)) {
    const texto = readFileSync(arq, "utf8");
    const linhas = texto.split("\n");
    linhas.forEach((linha, i) => {
      const m = /(?:const|let)\s+(\w+)\s*=.*\.find\(\s*\(?\s*\w+(?:\s*:\s*any)?\s*\)?\s*=>\s*\w+\.provider\s*===\s*["']meta["']/.exec(linha)
        || /\.find\(\s*\(?\s*\w+(?:\s*:\s*any)?\s*\)?\s*=>\s*\w+\.provider\s*===\s*["']meta["']\s*\)\s*\?\.accessToken/.exec(linha);
      if (!m) return;
      const usaToken = m[1] ? new RegExp(`\\b${m[1]}\\??\\.accessToken`).test(texto) : true;
      if (!usaToken) return;
      if (linhas.slice(Math.max(0, i - 8), i + 1).join("\n").includes("conexoes:legado-permitido")) return;
      violacoes.push(`${relative(raizCliente, arq)}:${i + 1}`);
    });
  }
  assert.deepEqual(violacoes, [], `Token Meta lido no navegador:\n${violacoes.join("\n")}`);
});

test("travas do início, do retorno e dos consumidores por projeto continuam no código", () => {
  const rotas = readFileSync(join(RAIZ, "connections/rotas.ts"), "utf8");
  assert.match(rotas, /sec-fetch-site[\s\S]{0,80}cross-site/, "início recusa cross-site");
  assert.match(rotas, /retorno\.host !== host[\s\S]{0,200}res\.redirect\(`\$\{retorno\.origin\}/, "início vai para o host do retorno antes do cookie");
  assert.match(rotas, /tipo === "concluida"[\s\S]{0,600}conferirPaginaDoProjeto/, "retorno automático confere a Página");
  const mcp = readFileSync(join(RAIZ, "mcpServer.ts"), "utf8");
  assert.match(mcp, /"list_meta_pages"[\s\S]{0,900}resolverIntegracaoMeta\(\{ userId, campaignId/, "list_meta_pages usa a campanha");
  const router = readFileSync(join(RAIZ, "_core/router.ts"), "utf8");
  const bloco = router.slice(router.indexOf("allPlatformCampaigns: protectedProcedure"), router.indexOf("allPlatformCampaigns: protectedProcedure") + 6000);
  assert.match(bloco, /integracaoDoProjeto\(c\.projectId\)/, "allPlatformCampaigns resolve por projeto");
  const resolver = readFileSync(join(RAIZ, "connections/resolver.ts"), "utf8");
  assert.match(resolver, /if \(!pool\) throw new Error/, "sem banco o resolvedor fecha");
});

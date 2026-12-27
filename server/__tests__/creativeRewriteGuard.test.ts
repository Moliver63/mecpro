import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { acceptCreativeRewrite, parseCreativeRewrite, creativeRewriteFeedback, CREATIVE_REWRITE_RESPONSE_SCHEMA, erroDeEnriquecimentoDeveSubir} from "../creativeRewriteGuard";
import { buildCampaignFacts, formatCampaignFactsForPrompt } from "../campaignFactGuard";

const facts = buildCampaignFacts({ input: {}, clientProfile: {}, segment: "alimentacao" });
const clean = { headline: "Conheca os doces", description: "Converse sobre seu pedido", copy: "Fale com a equipe para consultar os doces e fazer seu pedido.", hook: "Doces para sua mesa", cta: "Saiba mais" };

test("provider schema includes pain repair after integrating upstream changes", () => {
  assert.ok(CREATIVE_REWRITE_RESPONSE_SCHEMA.required.includes("pain"));
  assert.equal(CREATIVE_REWRITE_RESPONSE_SCHEMA.properties.pain.type, "STRING");
});

test("rewrite errors identify the offending field and never echo provider secrets", () => {
  assert.throws(() => acceptCreativeRewrite(clean, { ...clean, description: "a".repeat(31) }, facts), /description.*30/);
  assert.match(creativeRewriteFeedback(new Error("rewrite_invalid_schema: description: max 30")), /description: max 30/);
  assert.doesNotMatch(creativeRewriteFeedback(new Error("provider secret sk-private")), /sk-private/);
  assert.deepEqual(parseCreativeRewrite("```json\n" + JSON.stringify(clean) + "\n```"), clean);
  assert.throws(() => parseCreativeRewrite('{"headline":"unfinished'), /rewrite_invalid_json/);
});

test("segment audit is recomputed after repair without bypassing fresh conflicts", () => {
  const old = { ...clean, segmentAlignmentIssues: ["campaign_segment_conflict"], photoOriginalIndex: 2 };
  assert.throws(() => acceptCreativeRewrite(old, clean, facts), /rewrite_fact_conflict/);
  const repaired = acceptCreativeRewrite(old, clean, facts, () => []);
  assert.deepEqual(repaired.segmentAlignmentIssues, []);
  assert.equal(repaired.photoOriginalIndex, 2);
  assert.deepEqual(old.segmentAlignmentIssues, ["campaign_segment_conflict"]);
  assert.throws(() => acceptCreativeRewrite(old, clean, facts, () => ["campaign_segment_conflict"]), /rewrite_fact_conflict/);
});

test("non-property product price reaches the verified prompt", () => {
  const food = buildCampaignFacts({ input: { productPrice: "R$ 25" }, clientProfile: {}, segment: "alimentacao" });
  assert.ok(food.genericProductPrice);
  assert.ok(formatCampaignFactsForPrompt(food).includes(`Preco do produto/servico: ${food.genericProductPrice}`));
});

test("rejects invented exclusivity, unknown fields and partial responses", () => {
  for (const patch of [{ ...clean, headline: "Sabores exclusivos" }, { ...clean, isFeaturedPhoto: false }, { headline: "Conheca" }, { ...clean, copy: "Peça em [cidade]" }]) {
    assert.throws(() => acceptCreativeRewrite(clean, patch, facts));
  }
});

test("repairs text aliases without changing photos, order or the original", () => {
  const old = { ...clean, copy: "Doces exclusivos", bodyText: "Doces exclusivos", photoOriginalIndex: 3, isFeaturedPhoto: true, feedImageUrl: "https://example.com/photo.jpg", creativeSystemV2: { copyBank: { bodies: [{ id: "body", text: "Doces exclusivos" }] } } };
  const result = acceptCreativeRewrite(old, clean, facts);
  assert.equal(result.bodyText, clean.copy);
  assert.equal(result.creativeSystemV2.copyBank.bodies[0].text, clean.copy);
  assert.equal(result.photoOriginalIndex, 3);
  assert.equal(result.isFeaturedPhoto, true);
  assert.equal(result.feedImageUrl, old.feedImageUrl);
  assert.equal(old.copy, "Doces exclusivos");
});

test("hidden conflicting variants cannot survive a clean primary rewrite", () => {
  const old = { ...clean, creativeSystemV2: { copyBank: { bodies: [{ text: "Sabores exclusivos" }] } } };
  assert.throws(() => acceptCreativeRewrite(old, clean, facts), /rewrite_fact_conflict/);
});

test("CTA is also checked for invented exclusivity", () => {
  assert.throws(() => acceptCreativeRewrite(clean, { ...clean, cta: "Garanta doces exclusivos" }, facts), /rewrite_fact_conflict/);
});

// Achado real (log de produção, 19/09): "pain" nunca fazia parte do que o
// modelo era autorizado a reescrever (só headline/description/copy/hook/
// cta) — mas o Fact Guard checa o criativo inteiro, incluindo pain. Uma
// violação nesse campo especificamente não tinha como ser corrigida em
// NENHUMA tentativa, sempre falhando (creatives[4].pain:
// unverified_scarcity_or_exclusivity_claim no log real).
test("a violation in pain alone cannot be fixed without pain in the rewrite (documents the original bug)", () => {
  const old = { ...clean, pain: "Encontrar sabores exclusivos para sua festa" };
  // Reescrita "limpa" nos outros 5 campos, mas sem tocar pain — igual o
  // comportamento antigo, quando pain nem existia no schema de reescrita.
  assert.throws(() => acceptCreativeRewrite(old, clean, facts), /rewrite_fact_conflict/);
});

test("pain is now part of the editable fields — a fix there is accepted", () => {
  const old = { ...clean, pain: "Encontrar sabores exclusivos para sua festa" };
  const result = acceptCreativeRewrite(old, { ...clean, pain: "Encontrar sabores certos para sua festa" }, facts);
  assert.equal(result.pain, "Encontrar sabores certos para sua festa");
});

test("pain is optional in the rewrite response — omitting it does not reject an otherwise-clean rewrite", () => {
  // Se pain nao era o problema, o modelo nao deveria ser obrigado a
  // reenviar esse campo pra reescrita ser aceita.
  const result = acceptCreativeRewrite(clean, clean, facts);
  assert.equal(result.pain, undefined);
});

// Achado real (log de producao, 23/09): mesmo bug estrutural do "pain"
// (19/09), agora com "solution" — a solucao que o produto oferece, campo
// real da estrutura do criativo, checado pelo Fact Guard mas fora da
// lista editavel na reescrita. Log real mostrou creatives[3] falhando
// com "unconfirmed_offer_claim" em bodyText, copy, hook, pain E solution
// simultaneamente — as tentativas de reescrita nunca chegaram a corrigir
// nada porque falhavam antes por estourar o limite de headline/description.
test("a violation in solution alone cannot be fixed without solution in the rewrite (documents the original bug)", () => {
  const old = { ...clean, solution: "Oferecemos doces exclusivos para sua festa" };
  // Reescrita "limpa" nos outros campos, mas sem tocar solution — igual o
  // comportamento antigo, quando solution nem existia no schema de reescrita.
  assert.throws(() => acceptCreativeRewrite(old, clean, facts), /rewrite_fact_conflict/);
});

test("solution is now part of the editable fields — a fix there is accepted", () => {
  const old = { ...clean, solution: "Oferecemos doces exclusivos para sua festa" };
  const result = acceptCreativeRewrite(old, { ...clean, solution: "Oferecemos doces variados para sua festa" }, facts);
  assert.equal(result.solution, "Oferecemos doces variados para sua festa");
});

test("solution is optional in the rewrite response — omitting it does not reject an otherwise-clean rewrite", () => {
  const result = acceptCreativeRewrite(clean, clean, facts);
  assert.equal(result.solution, undefined);
});

// Achado real (log de producao, 24/09 — TERCEIRA ocorrencia do MESMO bug
// estrutural: 19/09 "pain", 23/09 "solution", 24/09 "script"): em vez de
// corrigir um campo por vez e esperar o quarto incidente, este teste trava
// a CATEGORIA inteira. `collectTextFields` (campaignFactGuard.ts) e a
// fonte da verdade de quais campos o Fact Guard audita — se um campo novo
// for adicionado la e esquecido no schema de reescrita, este teste quebra
// AQUI, em vez de virar uma campanha travada em producao sem chance de
// correcao.
test("every field the Fact Guard audits is also editable in the rewrite schema (locks the pain/solution/script class of bug)", () => {
  const guardSource = readFileSync(new URL("../campaignFactGuard.ts", import.meta.url), "utf8");
  const match = guardSource.match(/const isTextField = \/\^\(([^)]+)\)\$\/i/);
  assert.ok(match, "não encontrei a lista de campos auditados em collectTextFields — se a estrutura mudou, atualize este teste");
  const auditados = match![1].split("|").map(s => s.trim()).filter(Boolean);

  const rewriteSource = readFileSync(new URL("../creativeRewriteGuard.ts", import.meta.url), "utf8");
  const schemaBloco = rewriteSource.match(/const rewriteSchema = z\.object\(\{([\s\S]*?)\}\)\.strict\(\)/);
  assert.ok(schemaBloco, "não encontrei o rewriteSchema — se a estrutura mudou, atualize este teste");
  const editaveis = [...schemaBloco![1].matchAll(/^\s*(\w+):/gm)].map(m => m[1]);

  // "text" é um alias generico de container (ex: {text: "..."} dentro de
  // variantes), nao um campo proprio do criativo — nao faz sentido no
  // schema de reescrita, que edita o criativo de nivel superior.
  const esperados = auditados.filter(f => f !== "text");
  const faltando = esperados.filter(f => !editaveis.includes(f));
  assert.deepEqual(faltando, [], `campos auditados pelo Fact Guard mas NÃO editáveis na reescrita: ${faltando.join(", ")} — isso faz a campanha falhar em todas as tentativas, sem chance de correção (ver pain 19/09, solution 23/09, script 24/09)`);
});

// Achado real (log de producao, 10/10, campanha 797): o laco de reparo
// CONSERTOU a prova social do criativo 2, mas o card 1 tinha description acima
// de 30 caracteres que duas reescritas nao resolveram. O
// CREATIVE_REPAIR_REQUIRED era ENGOLIDO pelo catch de ai.ts, a lista reparada
// inteira ia pro lixo, e a campanha morria depois num FACT_CONFLICT culpando o
// criativo 2 — o que ja estava consertado.
test("erro de reparo sobe junto com conflito de fato, em vez de descartar os reparos", () => {
  assert.equal(erroDeEnriquecimentoDeveSubir(
    new Error("CREATIVE_REPAIR_REQUIRED: card 1: description: String must contain at most 30 character(s)")), true);
  assert.equal(erroDeEnriquecimentoDeveSubir(
    new Error("FACT_CONFLICT: criativos contém informações não confirmadas")), true);
  // String crua tambem, nao so Error.
  assert.equal(erroDeEnriquecimentoDeveSubir("CREATIVE_REPAIR_REQUIRED: card 2: headline longa"), true);

  // O resto continua sendo engolido: falha de imagem ou de score nao deve
  // impedir a campanha de salvar, que era o motivo do catch existir.
  for (const outro of [new Error("Cloudflare timeout"), new Error("Pixabay error 429"),
    "falha ao pontuar criativo", new Error(""), undefined, null]) {
    assert.equal(erroDeEnriquecimentoDeveSubir(outro), false, `nao devia subir: ${String(outro)}`);
  }
  // Prefixo parecido nao conta.
  assert.equal(erroDeEnriquecimentoDeveSubir("algo CREATIVE_REPAIR_REQUIRED no meio"), false);
});

// Item 1 (27/12): opcionais nulos nao derrubam a campanha; obrigatorios continuam barrando.
import { creativeTextIssues, repairCreativeFields } from "../creativeRewriteGuard";

test("roteiro (script) null passa; headline null bloqueia", () => {
  const base = { ...clean, bodyText: clean.copy, shortDescription: clean.description };
  assert.deepEqual(creativeTextIssues({ ...base, script: null, pain: null, solution: null }), []);
  assert.deepEqual(creativeTextIssues({ ...base, shortDescription: null, bodyText: null }), []);
  assert.ok(creativeTextIssues({ ...base, headline: null }).some(i => i.startsWith("headline")));
  for (const k of ["description", "copy", "hook", "cta"]) {
    assert.ok(creativeTextIssues({ ...base, [k]: null }).length > 0, `${k} null deve bloquear`);
  }
});

test("rewrite do provedor com opcionais null e aceito; null em obrigatorio e rejeitado", () => {
  const ok = acceptCreativeRewrite(clean, { ...clean, script: null, pain: null, solution: null, shortDescription: null, bodyText: null }, facts);
  assert.equal(ok.headline, clean.headline);
  assert.throws(() => acceptCreativeRewrite(clean, { ...clean, headline: null }, facts), /rewrite_invalid_schema.*headline/);
});

test("repairCreativeFields trata opcional null como ausente", () => {
  const r = repairCreativeFields({ ...clean, script: null }, { ...clean, script: null }, facts);
  assert.deepEqual(r.rejected, []);
});

// ── P0-4 (27/12/2026): roteiro de card de video ──────────────────────────────
import { ehCardDeVideo, roteiroFaltando, repararRoteiros, creativeTextIssues as issuesDeTexto, MOTIVO_ROTEIRO_AUSENTE, REPAROS_DE_ROTEIRO_MAX } from "../creativeRewriteGuard";

const cardOk = { headline: "Titulo valido", description: "Descricao curta", copy: "Texto do anuncio com tamanho suficiente.", hook: "Gancho do anuncio", cta: "Saiba mais" };

test("roteiro: so e obrigatorio em card de video; em imagem null/ausente passa", () => {
  assert.equal(roteiroFaltando({ ...cardOk, format: "image", script: null }), false);
  assert.equal(roteiroFaltando({ ...cardOk, script: null }), false);
  assert.equal(roteiroFaltando({ ...cardOk, format: "video", script: null }), true);
  assert.equal(roteiroFaltando({ ...cardOk, mediaType: "Reels", script: "   " }), true);
  assert.equal(roteiroFaltando({ ...cardOk, format: "video", script: "Cena 1: abre no produto." }), false);
  assert.equal(ehCardDeVideo({ type: "carousel" }), false);
});

test("falha que sobra identifica o motivo; imagem com roteiro nulo nao gera problema", () => {
  assert.ok(issuesDeTexto({ ...cardOk, format: "video", script: null }).includes(`script: ${MOTIVO_ROTEIRO_AUSENTE}`));
  assert.deepEqual(issuesDeTexto({ ...cardOk, format: "image", script: null }), []);
});

test("repararRoteiros: conserta so o card defeituoso e deixa os outros (e a ordem) intocados", async () => {
  const lista = [{ ...cardOk, format: "video", script: "Roteiro 1" }, { ...cardOk, format: "video", script: null, id: "x" }, { ...cardOk, format: "image", script: null }];
  const chamadas: number[] = [];
  const r = await repararRoteiros(lista, async (c, i) => { chamadas.push(i); return { ...c, script: "Roteiro novo" }; });
  assert.deepEqual(chamadas, [1]);
  assert.deepEqual(r.reparados, [1]); assert.deepEqual(r.falhas, []);
  assert.equal(r.lista[1].script, "Roteiro novo"); assert.equal(r.lista[1].id, "x");
  assert.equal(r.lista[0], lista[0]); assert.equal(r.lista[2], lista[2]);
});

test("repararRoteiros: respeita o limite de tentativas e reporta o card que nao se recuperou", async () => {
  let n = 0;
  const r = await repararRoteiros([{ ...cardOk, format: "video", script: null }], async (c) => { n++; return { ...c, script: "" }; });
  assert.equal(n, REPAROS_DE_ROTEIRO_MAX);
  assert.deepEqual(r.falhas, [0]);
});

test("repararRoteiros: erro do provedor numa tentativa nao derruba; a proxima pode resolver", async () => {
  let n = 0;
  const r = await repararRoteiros([{ ...cardOk, format: "video", script: null }], async (c) => { n++; if (n === 1) throw new Error("provedor fora"); return { ...c, script: "ok" }; });
  assert.deepEqual(r.reparados, [0]); assert.equal(n, 2);
});

test("ai.ts chama o reparo antes de montar a lista de problemas", async () => {
  const { readFileSync } = await import("node:fs");
  const ai = readFileSync(new URL("../ai.ts", import.meta.url), "utf8");
  const a = ai.indexOf("await repararRoteiros(improvedList");
  assert.ok(a > 0 && a < ai.indexOf("const issues = improvedList.flatMap"));
});

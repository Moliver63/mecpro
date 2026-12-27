import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatarReais, corrigirValoresNaResposta } from "../../shared/moeda";
import { blocoDoBriefingPersistente, mergeChatBriefing } from "../chatBriefing";
import { missingCampaignIntake } from "../chatIntake";
import { extrairBriefingDeTextoLivre, numeroBR } from "../chatFreeText";

test("P1-4: formatarReais nunca corta palavra: 1.900, 49,90, 1,9 milhao, 2 milhoes", () => {
  assert.equal(formatarReais(1900), "R$ 1.900");
  assert.equal(formatarReais(49.9), "R$ 49,90");
  assert.equal(formatarReais(1_900_000), "R$ 1,9 milhão");
  assert.equal(formatarReais(2_000_000), "R$ 2 milhões");
  assert.equal(formatarReais(1_000_000), "R$ 1 milhão");
  assert.equal(formatarReais(1_250_000), "R$ 1,25 milhão");
  for (const v of [1, 999, 1900, 25000, 1_900_000, 12_300_000]) assert.doesNotMatch(formatarReais(v), /milho\b/);
});

test("P1-4: 'R$ 1,9 milho' escrito pelo modelo vira 'R$ 1,9 milhão'; singular e plural certos; cereal intacto", () => {
  assert.equal(corrigirValoresNaResposta("O imóvel custa R$ 1,9 milho."), "O imóvel custa R$ 1,9 milhão.");
  assert.equal(corrigirValoresNaResposta("Ticket de 1 milho de reais"), "Ticket de 1 milhão de reais");
  assert.equal(corrigirValoresNaResposta("De R$ 2 milhoes a R$ 3,5 milhao"), "De R$ 2 milhões a R$ 3,5 milhões");
  assert.equal(corrigirValoresNaResposta("R$ 1,9 milhões ok"), "R$ 1,9 milhão ok");
  assert.equal(corrigirValoresNaResposta("Plante milho e feijão"), "Plante milho e feijão");
  assert.equal(corrigirValoresNaResposta("R$ 1.500 de orçamento"), "R$ 1.500 de orçamento");
});

test("P1-4: toda resposta do assistente passa pelo corretor", () => {
  const src = readFileSync(new URL("../chat.ts", import.meta.url), "utf8");
  assert.match(src, /return corrigirValoresNaResposta\(texto\)/);
});

test("P1-4: o texto livre entende 'milhão' (nao le R$ 1,9 milhão como R$ 1,9)", () => {
  assert.equal(numeroBR("1,9", 1_000_000), 1_900_000);
  assert.equal(numeroBR("2", 1000), 2000);
  const r = extrairBriefingDeTextoLivre("Apartamento de R$ 1,9 milhão em Balneário Camboriú");
  assert.notEqual(r.patch.budget, 1.9);
  assert.ok(!r.duvidas.some((d) => /R\$ 1,9\b(?! milh)/.test(d)), r.duvidas.join(" | "));
  assert.match(r.duvidas.join(" "), /R\$ 1,9 milhão/);
});

test("P1-4: bloco do briefing lista o que ja foi coletado, o que falta e proibe reperguntar", () => {
  const briefing = { objective: "leads", platform: "meta", budget: 1900, durationDays: 30, city: "Balneário Camboriú/SC", targetAudience: "investidores", whatsapp: "47999999999" };
  const faltando = missingCampaignIntake(briefing);
  const b = blocoDoBriefingPersistente(briefing, faltando);
  assert.match(b, /NÃO pergunte de novo/);
  for (const linha of ["- Objetivo: leads", "- Plataforma: meta", "- Orçamento: R$ 1.900", "- Duração: 30 dias", "- Região: Balneário Camboriú/SC", "- Público: investidores", "- Destino (WhatsApp): 47999999999"]) assert.ok(b.includes(linha), linha);
  // so falta o que realmente falta: nada de perguntar objetivo, orcamento, regiao, publico, destino
  const faltaTexto = b.slice(b.indexOf("AINDA FALTA"));
  for (const jaTem of ["Objetivo", "Plataforma", "Orcamento", "Cidade", "Publico", "Destino", "Duracao"]) assert.doesNotMatch(faltaTexto.split("Dados completos")[0], new RegExp(jaTem));
});

test("P1-4: briefing completo pede UM resumo de confirmacao antes de gerar; e dados persistem entre turnos", () => {
  let b: Record<string, unknown> = {};
  b = mergeChatBriefing(b, { objective: "leads", platform: "meta", budget: 1900 });
  b = mergeChatBriefing(b, { city: "Balneário Camboriú/SC", durationDays: 30 });   // turno seguinte nao apaga o anterior
  assert.equal(b.objective, "leads"); assert.equal(b.budget, 1900); assert.equal(b.city, "Balneário Camboriú/SC");
  const cheio = { ...b, productService: "apartamentos", targetAudience: "investidores", whatsapp: "47999999999", mediaFormat: "image" };
  const bloco = blocoDoBriefingPersistente(cheio, missingCampaignIntake(cheio));
  assert.match(bloco, /FALTA: nada\. Antes de gerar, mostre UM resumo curto/);
});

test("P1-4: o chat injeta o bloco a cada turno (nao o JSON cru)", () => {
  const src = readFileSync(new URL("../chat.ts", import.meta.url), "utf8");
  assert.match(src, /blocoDoBriefingPersistente\(state\.briefing, missingCampaignIntake\(state\.briefing\)\)/);
  assert.doesNotMatch(src, /BRIEFING PERSISTENTE \(dados de turnos anteriores; correcao atual prevalece\): \$\{JSON/);
});

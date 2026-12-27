import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preencherExemplo, primeiroExemploCompleto, temPlaceholderVisivel } from "../../shared/exampleFill";
import { rotuloDeCta, rotuloDeFormato, rotuloDeGatilho, humanizarCodigo } from "../../shared/ctaLabels";
import { planejarAplicacao, metricaOuNulo } from "../../shared/recommendationApply";
import { SEGMENT_CONFIG } from "../../shared/segmentConfig";

test("exemplos: placeholder conhecido e preenchido com o perfil; desconhecido descarta o exemplo", () => {
  assert.equal(preencherExemplo("Alugar ficou mais fácil em [cidade]", { city: "Itajaí" }), "Alugar ficou mais fácil em Itajaí");
  assert.equal(preencherExemplo("Seu imóvel em [cidade] por [preço]", { city: "Itajaí" }), null);   // [preço] sem dado
  assert.equal(preencherExemplo("Em [cidade]", {}), null);                                           // sem cidade no perfil
  assert.equal(preencherExemplo("Texto sem placeholder", null), "Texto sem placeholder");
});

test("para TODO segmento, o que a tela mostra nunca tem colchete cru (perfil vazio ou completo)", () => {
  for (const [chave, def] of Object.entries(SEGMENT_CONFIG)) {
    for (const perfil of [null, { city: "Joinville", companyName: "Casa Azul" }]) {
      for (const lista of [def.copy.headlines, def.copy.shortCopies]) {
        const ex = primeiroExemploCompleto(lista, perfil);
        if (ex) assert.equal(temPlaceholderVisivel(ex), false, `${chave}: ${ex}`);
      }
    }
  }
});

test("CTA, formato e gatilho em portugues, em um lugar so", () => {
  assert.equal(rotuloDeCta("LEARN_MORE"), "Saiba mais");
  assert.equal(rotuloDeCta("WHATSAPP_MESSAGE"), "Conversar no WhatsApp");
  assert.equal(rotuloDeCta("NOVO_CTA_DA_META"), "Novo cta da meta");   // desconhecido: legivel, nao cru
  assert.equal(rotuloDeFormato("video_curto"), "Vídeo curto");
  assert.equal(rotuloDeGatilho("prova_social"), "Prova social");
  assert.equal(humanizarCodigo("feed_stories"), "Feed stories");
  assert.equal(rotuloDeCta(undefined), "");
});

test("aplicar recomendacao: nao sobrescreve o formato escolhido, mostra sugestao", () => {
  const rec = { recommendedFormat: "video_curto", recommendedTrigger: "prova_social", recommendedCta: "LEARN_MORE", recommendedBudget: "mid", recommendedDuration: "mid" };
  const escolheu = planejarAplicacao({ budget: 1500, duration: 30, mediaFormat: "carousel", extraContext: "" }, rec, "imoveis");
  assert.equal(escolheu.formatoSugerido, "Vídeo curto");
  assert.doesNotMatch(escolheu.extraContexto, /Formato/);          // nao empurra formato diferente do escolhido
  assert.match(escolheu.extraContexto, /Botão: Saiba mais/);
  assert.doesNotMatch(escolheu.extraContexto, /LEARN_MORE|video_curto|prova_social/);
  const semEscolha = planejarAplicacao({ budget: 1500, duration: 30, mediaFormat: "mixed", extraContext: "" }, rec, "imoveis");
  assert.match(semEscolha.extraContexto, /Formato sugerido: Vídeo curto/);
  assert.equal(semEscolha.formatoSugerido, null);
});

test("aplicar recomendacao: mudanca de orcamento/duracao exige confirmacao e traz o valor anterior", () => {
  const rec = { recommendedBudget: "premium", recommendedDuration: "short" };
  const p = planejarAplicacao({ budget: 1500, duration: 30, mediaFormat: "mixed", extraContext: "" }, rec, "x");
  assert.equal(p.mudaOrcamento, true); assert.equal(p.orcamentoAtual, 1500); assert.equal(p.orcamentoNovo, 5000);
  assert.equal(p.mudaDuracao, true); assert.equal(p.duracaoAtual, 30); assert.equal(p.duracaoNova, 7);
  const igual = planejarAplicacao({ budget: 1500, duration: 30, mediaFormat: "mixed", extraContext: "" }, { recommendedBudget: "mid", recommendedDuration: "mid" }, "x");
  assert.equal(igual.mudaOrcamento, false); assert.equal(igual.mudaDuracao, false);
  const desconhecido = planejarAplicacao({ budget: 1500, duration: 30 }, { recommendedBudget: "unknown" }, "x");
  assert.equal(desconhecido.mudaOrcamento, false);
});

test("texto do usuario no contexto nunca e substituido pela recomendacao", () => {
  const p = planejarAplicacao({ budget: 1, duration: 1, extraContext: "meu texto" }, { recommendedFormat: "video", recommendedCta: "SHOP_NOW" }, "x");
  assert.equal(p.extraContexto, "");
});

test("metricas sem dado nao viram 0,00 / R$ 0,00 / 0.0x", () => {
  assert.equal(metricaOuNulo(0), null);
  assert.equal(metricaOuNulo(undefined), null);
  assert.equal(metricaOuNulo(NaN), null);
  assert.equal(metricaOuNulo(1.5), 1.5);
  const tela = readFileSync(new URL("../../client/src/components/IntelligenceRecommendation.tsx", import.meta.url), "utf8");
  assert.match(tela, /sem dados do segmento/);
  assert.doesNotMatch(tela, /\(rec\.expected(Ctr|Cpc|Roas) \|\| 0\)/);
  assert.doesNotMatch(tela, /label: "CTA",\s*value: rec\.recommendedCta/);
});

test("a checagem de placeholder do servidor continua no lugar", () => {
  const g = readFileSync(new URL("../creativeRewriteGuard.ts", import.meta.url), "utf8");
  assert.match(g, /rewrite_placeholder/);
  assert.match(g, /EMPRESA_AQUI/);
});

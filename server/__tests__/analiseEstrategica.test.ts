import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { textoDaAnaliseEstrategica, pareceJsonBruto } from "../../shared/analiseEstrategica";

test("texto normal passa como veio", () => {
  const t = "O TikTok tem boa aderência ao público de 30 a 55 anos neste nicho, com custo por mil menor que o do Meta.";
  assert.equal(textoDaAnaliseEstrategica(t), t);
});

test("JSON de objeto vira frases rotuladas, sem chaves nem aspas", () => {
  const bruto = JSON.stringify({ analise: "A plataforma combina com o perfil do cliente e com o objetivo de leads.", angulo: "Localização e estilo de vida", dica_pratica: "Teste três ganchos nos primeiros 3 segundos" });
  const t = textoDaAnaliseEstrategica(bruto)!;
  assert.doesNotMatch(t, /[{}"\[\]]/);
  assert.match(t, /Análise: A plataforma combina/);
  assert.match(t, /Ângulo criativo: Localização/);
  assert.match(t, /Dica: Teste três ganchos/);
});

test("JSON dentro de cerca de codigo tambem e lido", () => {
  const t = textoDaAnaliseEstrategica("```json\n{\"resumo\":\"Plataforma indicada para captar leads de imóveis em BC com vídeo curto.\"}\n```")!;
  assert.match(t, /^Resumo: Plataforma indicada/);
  assert.doesNotMatch(t, /`|\{/);
});

test("lista de textos e objetos aninhados", () => {
  const t = textoDaAnaliseEstrategica(JSON.stringify({ pontos: ["alcance alto", "custo menor"], detalhe: { motivo: "vídeo vertical combina com o formato da plataforma" } }))!;
  assert.match(t, /Pontos: alcance alto; custo menor/);
  assert.match(t, /Motivo: vídeo vertical/);
});

test("JSON quebrado ou so numeros nao aparece na tela", () => {
  assert.equal(textoDaAnaliseEstrategica('{"analise": "texto cortado sem fechar'), null);
  assert.equal(textoDaAnaliseEstrategica('{"a":1,"b":2}'), null);
  assert.equal(textoDaAnaliseEstrategica(""), null);
  assert.equal(textoDaAnaliseEstrategica(undefined), null);
});

test("pareceJsonBruto", () => {
  assert.ok(pareceJsonBruto('{"a":"b"}'));
  assert.ok(pareceJsonBruto("```json\n[1,2]\n```"));
  assert.ok(!pareceJsonBruto("Texto com {chaves} no meio"));
});

test("a tela nao imprime JSON.stringify cru e o Match usa o texto legivel", () => {
  const tela = readFileSync(new URL("../../client/src/pages/CampaignResult.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(tela, /\{JSON\.stringify\((adSets|creatives|funnel), null, 2\)\}/);
  const builder = readFileSync(new URL("../../client/src/pages/CampaignBuilder.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(builder, /\{matchResult\.reasoning\}/);
  const motor = readFileSync(new URL("../matchingEngine.ts", import.meta.url), "utf8");
  assert.match(motor, /textoDaAnaliseEstrategica\(aiReasoning\)/);
});

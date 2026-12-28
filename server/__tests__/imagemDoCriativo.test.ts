import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gerarComUmaRetentativa, marcarFalhaDeImagem, limparFalhaDeImagem, criativosSemMidia, MENSAGEM_IMAGEM_FALHOU } from "../imagemDoCriativo";
import { pendenciasLocaisParaPublicar } from "../publishPreflight";
import { avisosDoCriativo, AVISO_SEM_IMAGEM } from "../../shared/avisosDoCriativo";

test("retentativa: sucesso na primeira nao repete; falha seguida de sucesso devolve a segunda", async () => {
  let n = 0;
  assert.deepEqual(await gerarComUmaRetentativa(async () => { n++; return "u1"; }), { url: "u1", tentativas: 1 });
  assert.equal(n, 1);
  let m = 0;
  const r = await gerarComUmaRetentativa(async () => (++m === 1 ? null : "u2"));
  assert.deepEqual(r, { url: "u2", tentativas: 2 });
});

test("retentativa: duas falhas (nulo ou excecao) = sem url, no maximo 2 chamadas, nunca lanca", async () => {
  let n = 0;
  assert.deepEqual(await gerarComUmaRetentativa(async () => { n++; return null; }), { url: null, tentativas: 2 });
  assert.equal(n, 2);
  let k = 0;
  assert.deepEqual(await gerarComUmaRetentativa(async () => { k++; throw new Error("provedor fora"); }), { url: null, tentativas: 2 });
  assert.equal(k, 2);
});

test("card sem imagem apos as tentativas fica marcado e a marca some quando a imagem chega", () => {
  const c: any = { headline: "x" };
  marcarFalhaDeImagem(c, 2);
  assert.equal(c.imageFailed, true);
  assert.equal(c.needsReview, true);
  assert.equal(c.imageError, MENSAGEM_IMAGEM_FALHOU);
  limparFalhaDeImagem(c);
  assert.equal(c.imageFailed, undefined);
  assert.equal(c.imageError, undefined);
});

const campanha = (creatives: any[]) => ({
  adSets: JSON.stringify([{ name: "A", budget: "R$ 50" }]),
  creatives: JSON.stringify(creatives),
});

test("839: 3 cards com imagem e o card 3 sem nada bloqueia a publicacao apontando o indice 3", () => {
  const ok = { feedImageUrl: "https://res.cloudinary.com/x/a.jpg", headline: "Casa", copy: "Texto" };
  const criativos = [ok, ok, ok, { headline: "Sem imagem", imageFailed: true, imageError: MENSAGEM_IMAGEM_FALHOU }];
  assert.deepEqual(criativosSemMidia(criativos), [3]);
  const r = pendenciasLocaisParaPublicar(campanha(criativos));
  const p = (r.pendencias || []).find((x) => x.tipo === "sem_imagem");
  assert.ok(p, "esperava pendencia sem_imagem");
  assert.deepEqual(p!.criativos, [3]);
  assert.match(p!.titulo, /3/);
  assert.equal(r.ok, false);
});

test("card antigo sem midia, sem marca de falha, nao bloqueia (comportamento da 817 preservado)", () => {
  const ok = { feedImageUrl: "https://res.cloudinary.com/x/a.jpg" };
  const r = pendenciasLocaisParaPublicar(campanha([ok, { headline: "sem midia" }]));
  assert.equal((r.pendencias || []).some((x) => x.tipo === "sem_imagem"), false);
});

test("todos com imagem: nenhuma pendencia de imagem", () => {
  const ok = { feedImageUrl: "https://res.cloudinary.com/x/a.jpg" };
  const r = pendenciasLocaisParaPublicar(campanha([ok, ok]));
  assert.equal((r.pendencias || []).some((x) => x.tipo === "sem_imagem"), false);
});

test("a tela mostra o aviso no card sem imagem e a geracao usa a retentativa", () => {
  assert.deepEqual(avisosDoCriativo({ headline: "x" }), [AVISO_SEM_IMAGEM]);
  assert.deepEqual(avisosDoCriativo({ feedImageUrl: "u" }), []);
  const ai = readFileSync("server/ai.ts", "utf8");
  assert.match(ai, /gerarComUmaRetentativa\(\(\) => Promise\.race/);
  assert.match(ai, /marcarFalhaDeImagem\(c, tentativas\)/);
  assert.match(readFileSync("client/src/pages/CampaignResult.tsx", "utf8"), /avisosDoCriativo\(cr\)\.map/);
});

import { ajustarFormatoSemVideo, pedeVideo, AVISO_SEM_VIDEO, AVISO_FORMATO_AJUSTADO } from "../../shared/avisosDoCriativo";
test("839 card 1: 'Vídeo 15s' so com imagem vira imagem, com nota; com video vinculado continua video", () => {
  const card = { format: "Vídeo 15s", mediaType: "video", feedImageUrl: "https://res.cloudinary.com/x/a.jpg", headline: "AP em BC" };
  assert.equal(pedeVideo(card), true);
  const r: any = ajustarFormatoSemVideo(card);
  assert.equal(r.mediaType, "image");
  assert.equal(r.format, "Imagem estática");
  assert.equal(r.formatoOriginal, "Vídeo 15s");
  assert.equal(card.mediaType, "video", "nao muta o original");
  assert.deepEqual(avisosDoCriativo(r), [AVISO_FORMATO_AJUSTADO]);
  const comVideo = { ...card, publishMedia: { videoId: "123" } };
  assert.equal(ajustarFormatoSemVideo(comVideo), comVideo);
  assert.deepEqual(avisosDoCriativo(comVideo), []);
});
test("video de banco (Pixabay) nao conta como video do card; sem imagem tambem nao ajusta, so avisa", () => {
  const stock = { format: "Vídeo 15s", mediaType: "video", feedImageUrl: "u", _pixabayVideoUrl: "https://cdn.pixabay.com/v.mp4" };
  assert.equal((ajustarFormatoSemVideo(stock) as any).mediaType, "image");
  const vazio = { format: "Vídeo 15s", mediaType: "video" };
  assert.equal(ajustarFormatoSemVideo(vazio), vazio);
  assert.deepEqual(avisosDoCriativo(vazio), [AVISO_SEM_IMAGEM]);
  const antigo = { format: "Vídeo 15s", mediaType: "video", feedImageUrl: "u" };
  assert.deepEqual(avisosDoCriativo(antigo), [AVISO_SEM_VIDEO]);
});
test("formato de imagem e carrossel nao sao tocados", () => {
  for (const f of [{ format: "Imagem estática", mediaType: "image", feedImageUrl: "u" }, { format: "Carrossel", mediaType: "carousel", feedImageUrl: "u" }]) {
    assert.equal(ajustarFormatoSemVideo(f), f);
  }
  assert.equal((readFileSync("server/ai.ts", "utf8").match(/ajustarFormatoSemVideo\(creative as any\)/g) || []).length, 2);
});

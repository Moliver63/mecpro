import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { exigeVideoNoTikTok, criativoTemVideo, criativosSemVideo, garantirVideoNosCriativos, erroTikTokSemVideo } from "../videoDoTikTok";
import { rotuloDoVideo } from "../../shared/avisosDoCriativo";
import { classificarErroDeGeracao, MENSAGEM_DE_ERRO_DE_GERACAO } from "../../shared/generationErrors";

test("so campanha TikTok exige video na geracao", () => {
  assert.ok(exigeVideoNoTikTok("tiktok"));
  assert.ok(exigeVideoNoTikTok("TikTok"));
  for (const p of ["meta", "google", "both", "all", "", undefined]) assert.ok(!exigeVideoNoTikTok(p));
});

test("video de verdade: url do arquivo ou id subido; imagem e video de banco nao contam", () => {
  assert.ok(criativoTemVideo({ storyVideoUrl: "https://cdn.example/v.mp4" }));
  assert.ok(criativoTemVideo({ storyVideoId: "123" }));
  assert.ok(!criativoTemVideo({ feedImageUrl: "https://cdn.example/a.jpg" }));
  assert.ok(!criativoTemVideo({ videoUrl: "" }));
  assert.deepEqual(criativosSemVideo([{ storyVideoUrl: "https://x/v.mp4" }, { feedImageUrl: "https://x/a.jpg" }]), [1]);
});

test("gera video so para quem falta e tenta de novo uma vez", async () => {
  let chamadas = 0;
  const r = await garantirVideoNosCriativos(
    [{ storyVideoUrl: "https://x/ja.mp4" }, { feedImageUrl: "https://x/a.jpg" }],
    async () => { chamadas++; return chamadas === 1 ? null : "https://x/novo.mp4"; },
  );
  assert.equal(chamadas, 2);
  assert.deepEqual(r.falhas, []);
  assert.equal(r.criativos[1].storyVideoUrl, "https://x/novo.mp4");
});

test("falha nas duas tentativas marca o card e devolve o indice", async () => {
  const r = await garantirVideoNosCriativos([{ feedImageUrl: "https://x/a.jpg" }], async () => { throw new Error("j2v fora"); });
  assert.deepEqual(r.falhas, [0]);
  assert.equal(r.criativos[0].videoFailed, true);
});

test("o erro vira aviso claro, sem texto cru", () => {
  const e = erroTikTokSemVideo([1, 3], "falha");
  assert.equal(classificarErroDeGeracao(e), "TIKTOK_SEM_VIDEO");
  assert.match(MENSAGEM_DE_ERRO_DE_GERACAO.TIKTOK_SEM_VIDEO, /Nada foi salvo/);
  assert.match(e.message, /criativo 2, 4/);
});

test("'Vídeo OK' so aparece com video no card; provedor pronto sozinho nao basta", () => {
  assert.equal(rotuloDoVideo({ provedorPronto: true, provedor: "json2video", criativoTemVideo: true }), "Vídeo OK");
  const sem = rotuloDoVideo({ provedorPronto: true, provedor: "json2video", criativoTemVideo: false });
  assert.doesNotMatch(sem, /Vídeo OK/);
  assert.match(sem, /Sem vídeo/);
  assert.doesNotMatch(rotuloDoVideo({ provedorPronto: false, criativoTemVideo: false }), /Vídeo OK/);
});

test("geracao para o TikTok antes de salvar e a tela usa o rotulo por card", () => {
  const ai = readFileSync(new URL("../ai.ts", import.meta.url), "utf8");
  assert.match(ai, /exigeVideoNoTikTok\(input\.platform\)/);
  assert.match(ai, /throw erroTikTokSemVideo\(falhas, "falha"\)/);
  assert.ok(ai.indexOf("exigeVideoNoTikTok(input.platform)") < ai.indexOf("const factValidation = validateCampaignFactIntegrity"));
  const tela = readFileSync(new URL("../../client/src/pages/CampaignResult.tsx", import.meta.url), "utf8");
  assert.match(tela, /rotuloDoVideo\(/);
  assert.doesNotMatch(tela, /generateVideo \? `Vídeo OK/);
});

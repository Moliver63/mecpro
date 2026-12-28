import test, { before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  checklistDeLancamento, tituloDoTracking, bannerDePublicacao, acaoDePublicar,
  opcoesDeDestinoTikTok, whatsappDoPerfil, usaMeta, usaTikTok, normalizarPlataforma,
} from "../../shared/fluxoPorPlataforma";

let separarEscolhida: typeof import("../matchingEngine").separarEscolhida;
before(async () => {
  process.env.DATABASE_URL ??= "postgres://localhost:5432/mecpro_test";
  process.env.JWT_SECRET ??= "fluxo-plataforma-test-secret-0123456789";
  process.env.SESSION_SECRET ??= "fluxo-plataforma-test-secret-0123456789";
  ({ separarEscolhida } = await import("../matchingEngine"));
});

test("TikTok sem Meta: checklist sem Pagina do Facebook nem Pixel Meta, com TikTok Pixel", () => {
  const rotulos = checklistDeLancamento("tiktok", { metricasDefinidas: true }).map((i) => i.rotulo).join(" | ");
  assert.doesNotMatch(rotulos, /Facebook|Pixel Meta/);
  assert.match(rotulos, /TikTok Pixel/);
});

test("Meta continua com Pagina do Facebook e Pixel Meta", () => {
  const rotulos = checklistDeLancamento("meta", { paginaSelecionada: true }).map((i) => i.rotulo).join(" | ");
  assert.match(rotulos, /Página do Facebook/);
  assert.match(rotulos, /Pixel Meta/);
  assert.doesNotMatch(rotulos, /TikTok/);
});

test("plataforma 'all' tem Meta e TikTok", () => {
  const rotulos = checklistDeLancamento("all", {}).map((i) => i.rotulo).join(" | ");
  assert.match(rotulos, /Facebook/);
  assert.match(rotulos, /TikTok Pixel/);
});

test("tracking e banner seguem a plataforma", () => {
  assert.match(tituloDoTracking("tiktok"), /TikTok Pixel/);
  assert.doesNotMatch(tituloDoTracking("tiktok"), /Meta/);
  assert.match(tituloDoTracking("meta"), /Meta Pixel/);
  assert.match(bannerDePublicacao("tiktok"), /^Publique no TikTok Ads/);
  assert.match(bannerDePublicacao("meta"), /^Publique no Meta Ads/);
  assert.match(acaoDePublicar("tiktok"), /TikTok Ads/);
});

test("plataforma vazia ou desconhecida cai em Meta (campanhas antigas)", () => {
  assert.equal(normalizarPlataforma(undefined), "meta");
  assert.equal(normalizarPlataforma("TikTok"), "tiktok");
  assert.ok(usaMeta(""));
  assert.ok(!usaMeta("tiktok"));
  assert.ok(usaTikTok("all"));
});

test("destino do TikTok oferece site e WhatsApp do perfil", () => {
  const perfil = { websiteUrl: "acme.example", socialLinks: JSON.stringify({ whatsapp: "(47) 99999-1234" }) };
  const o = opcoesDeDestinoTikTok(perfil);
  assert.deepEqual(o.map((x) => x.chave), ["site", "whatsapp"]);
  assert.equal(o[0].url, "https://acme.example");
  assert.equal(o[1].url, "https://wa.me/5547999991234");
});

test("sem site, o WhatsApp do perfil e o destino; sem nada, lista vazia", () => {
  assert.deepEqual(opcoesDeDestinoTikTok({ whatsappNumber: "5547988887777" }).map((x) => x.chave), ["whatsapp"]);
  assert.deepEqual(opcoesDeDestinoTikTok({}), []);
  assert.equal(whatsappDoPerfil({ socialLinks: JSON.stringify({ whatsappUrl: "https://wa.me/5511999990000" }) }), "https://wa.me/5511999990000");
});

test("Match avalia a plataforma escolhida e so sugere a melhor", () => {
  const mk = (platform: string, score: number) => ({ platform, score } as any);
  const r = separarEscolhida([mk("meta", 90), mk("tiktok", 60), mk("google", 70)], "tiktok");
  assert.equal(r.recommended.platform, "tiktok");
  assert.equal(r.melhorOpcao.platform, "meta");
  assert.ok(!r.alternatives.includes(r.recommended));
  const sem = separarEscolhida([mk("meta", 90), mk("google", 70)], "all");
  assert.equal(sem.recommended.platform, "meta");
});

test("tela de resultado usa o helper e nao fixa Meta no checklist/tracking/banner", () => {
  const src = readFileSync(new URL("../../client/src/pages/CampaignResult.tsx", import.meta.url), "utf8");
  assert.match(src, /checklistDeLancamento\(/);
  assert.match(src, /tituloDoTracking\(/);
  assert.match(src, /bannerDePublicacao\(/);
  assert.doesNotMatch(src, /📌 Meta Pixel — Eventos obrigatórios/);
  assert.doesNotMatch(src, /\n\s*Publique no Meta Ads ou volte ao projeto/);
});

import { AVISO_RASCUNHO_TIKTOK, LISTA_VAZIA_TIKTOK } from "../../shared/fluxoPorPlataforma";

test("pagina TikTok Ads do painel explica que rascunho nao sincroniza ate publicar", () => {
  assert.match(AVISO_RASCUNHO_TIKTOK, /rascunho/);
  assert.match(AVISO_RASCUNHO_TIKTOK, /depois de publicada/);
  assert.match(LISTA_VAZIA_TIKTOK, /não sincronizam até você publicar/);
  const tela = readFileSync(new URL("../../client/src/pages/TikTokCampaigns.tsx", import.meta.url), "utf8");
  assert.match(tela, /\{AVISO_RASCUNHO_TIKTOK\}/);
  assert.match(tela, /LISTA_VAZIA_TIKTOK/);
  assert.doesNotMatch(tela, /já disponíveis no MECPro/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { estadoDoAvatar, duracaoDaFala, proximoProvavel, FALANDO_MIN_MS, FALANDO_MAX_MS } from "../avatarEstado";
import { AVATAR_PADRAO, ESTADOS_DO_AVATAR, configDeAvatar } from "../avatarConfig";
import { AvatarAnimado } from "../../components/AvatarAnimado";

test("troca de estados: prioridade comemorando > pensando > falando > acenando > parado", () => {
  assert.equal(estadoDoAvatar({}), "parado");
  assert.equal(estadoDoAvatar({ acenando: true }), "acenando");
  assert.equal(estadoDoAvatar({ acenando: true, falando: true }), "falando");
  assert.equal(estadoDoAvatar({ acenando: true, falando: true, pensando: true }), "pensando");
  assert.equal(estadoDoAvatar({ pensando: true, comemorando: true, falando: true, acenando: true }), "comemorando");
});

test("fluxo real: abrir, enviar, pensar, responder, campanha pronta, repouso", () => {
  const passos = [
    [{ acenando: true }, "acenando"],
    [{}, "parado"],
    [{ pensando: true }, "pensando"],
    [{ falando: true }, "falando"],
    [{ comemorando: true }, "comemorando"],
    [{}, "parado"],
  ] as const;
  for (const [entrada, esperado] of passos) assert.equal(estadoDoAvatar(entrada), esperado);
});

test("tempo de fala proporcional ao texto, entre 2 s e 8 s", () => {
  assert.equal(duracaoDaFala(""), FALANDO_MIN_MS);
  assert.equal(duracaoDaFala("Oi"), FALANDO_MIN_MS);
  assert.equal(duracaoDaFala("a".repeat(70)), 5000);
  assert.equal(duracaoDaFala("a".repeat(5000)), FALANDO_MAX_MS);
});

test("pre-carrega so o proximo estado provavel, e nenhum depois de comemorar", () => {
  for (const e of ESTADOS_DO_AVATAR) {
    const p = proximoProvavel(e);
    assert.ok(p === null || (ESTADOS_DO_AVATAR as readonly string[]).includes(p));
    assert.notEqual(p, e);
  }
  assert.equal(proximoProvavel("pensando"), "comemorando");
  assert.equal(proximoProvavel("comemorando"), null);
});

test("config: padrao JP; outro cliente troca nome, imagem e videos sem tocar no componente", () => {
  assert.equal(AVATAR_PADRAO.id, "jp");
  assert.equal(AVATAR_PADRAO.nome, "JP");
  assert.equal(AVATAR_PADRAO.imagem, "/avatar/jp/jp.jpg");
  for (const e of ESTADOS_DO_AVATAR) assert.equal(AVATAR_PADRAO.videos[e], `/avatar/jp/${e}.mp4`);
  const outro = configDeAvatar("ana", "Ana");
  const html = renderToStaticMarkup(createElement(AvatarAnimado, { estado: "pensando", config: outro }));
  assert.match(html, /aria-label="Ana, pensando"/);
  assert.match(html, /\/avatar\/ana\/ana\.jpg/);
  assert.doesNotMatch(html, /avatar\/jp|JP/);
});

test("componente: cada estado vira data-estado e rotulo acessivel; imagem do JP existe no disco", () => {
  for (const e of ESTADOS_DO_AVATAR) {
    const html = renderToStaticMarkup(createElement(AvatarAnimado, { estado: e }));
    assert.match(html, new RegExp(`data-estado="${e}"`));
    assert.match(html, new RegExp(`aria-label="JP, ${e}"`));
  }
  assert.ok(existsSync("client/public/avatar/jp/jp.jpg"));
});

import { fonteDoVideo, fonteParaPrecarregar } from "../avatarEstado";

test("cada estado escolhe o proprio video; sem video configurado cai na imagem parada", () => {
  for (const e of ESTADOS_DO_AVATAR) assert.equal(fonteDoVideo(AVATAR_PADRAO.videos, e), `/avatar/jp/${e}.mp4`);
  assert.equal(fonteDoVideo({ parado: "/a.mp4" }, "pensando"), null);
});

test("pre-carga: so o do proximo estado provavel, um por vez", () => {
  assert.equal(fonteParaPrecarregar(AVATAR_PADRAO.videos, "parado"), "/avatar/jp/pensando.mp4");
  assert.equal(fonteParaPrecarregar(AVATAR_PADRAO.videos, "pensando"), "/avatar/jp/comemorando.mp4");
  assert.equal(fonteParaPrecarregar(AVATAR_PADRAO.videos, "comemorando"), null);
  assert.equal(fonteParaPrecarregar({ parado: "/a.mp4" }, "parado"), null);
});

test("markup: video mudo, em loop, autoplay, playsinline sobre a imagem parada; um unico video escondido para o proximo", () => {
  const html = renderToStaticMarkup(createElement(AvatarAnimado, { estado: "parado" }));
  const videos = html.match(/<video[^>]*>/g) || [];
  assert.equal(videos.length, 2);
  const atual = videos.find((v) => v.includes("/avatar/jp/parado.mp4"))!;
  for (const attr of ["autoPlay", "loop", "muted", "playsInline"]) assert.ok(new RegExp(`\\b${attr.toLowerCase()}\\b`, "i").test(atual) || atual.includes(attr), attr);
  assert.match(html, /<img class="avatar-animado-imagem"/);
  const precarga = videos.find((v) => v.includes("/avatar/jp/pensando.mp4"))!;
  assert.match(precarga, /hidden/);
  assert.match(precarga, /preload="auto"/);
  assert.doesNotMatch(html, /acenando\.mp4|comemorando\.mp4|falando\.mp4/);
});

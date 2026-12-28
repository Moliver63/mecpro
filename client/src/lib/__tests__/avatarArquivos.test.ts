import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, statSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AVATAR_PADRAO, ESTADOS_DO_AVATAR, TAMANHO_MAXIMO_DO_VIDEO_BYTES } from "../avatarConfig";
import { AvatarAnimado } from "../../components/AvatarAnimado";

const PASTA = "client/public/avatar/jp";

test("pasta do JP: imagem parada existe; so aceita os cinco nomes de estado e a imagem", () => {
  assert.ok(existsSync(`${PASTA}/jp.jpg`));
  const permitidos = new Set(["jp.jpg", "LEIA-ME.txt", ...ESTADOS_DO_AVATAR.map((e) => `${e}.mp4`)]);
  const estranhos = readdirSync(PASTA).filter((n) => !permitidos.has(n));
  assert.deepEqual(estranhos, []);
});

test("cada video que existir tem menos de 1,5 MB e e MP4 (caixa ftyp)", () => {
  for (const e of ESTADOS_DO_AVATAR) {
    const arq = `${PASTA}/${e}.mp4`;
    if (!existsSync(arq)) continue; // faltar e permitido: cai na imagem parada
    assert.ok(statSync(arq).size < TAMANHO_MAXIMO_DO_VIDEO_BYTES, `${e}.mp4 passa de 1,5 MB`);
    assert.equal(readFileSync(arq).subarray(4, 8).toString("latin1"), "ftyp", `${e}.mp4 nao e MP4`);
  }
});

test("a configuracao aponta exatamente para os arquivos da pasta", () => {
  for (const e of ESTADOS_DO_AVATAR) assert.equal(AVATAR_PADRAO.videos[e], `/avatar/jp/${e}.mp4`);
  assert.equal(AVATAR_PADRAO.imagem, "/avatar/jp/jp.jpg");
});

test("sem nenhum video na pasta o componente renderiza a imagem sem erro, em todos os estados", () => {
  for (const e of ESTADOS_DO_AVATAR) {
    const html = renderToStaticMarkup(createElement(AvatarAnimado, { estado: e }));
    assert.match(html, /avatar-animado-imagem/);
  }
});

test("fiacao do fallback: video que falha (onError) sai da tela e nao e tentado de novo", () => {
  const s = readFileSync("client/src/components/AvatarAnimado.tsx", "utf8");
  assert.match(s, /onError=\{\(\) => falhou\(src\)\}/);
  assert.match(s, /onError=\{\(\) => falhou\(proximo\)\}/);
  assert.match(s, /!falhas\.has\(candidato\)/);
  assert.match(s, /!falhas\.has\(candidatoProximo\)/);
});

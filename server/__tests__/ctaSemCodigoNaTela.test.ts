import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { rotuloDeCta, ROTULO_CTA } from "../../shared/ctaLabels";

const RAIZ = new URL("../../client/src", import.meta.url).pathname;
function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? arquivos(p) : /\.(tsx?|jsx?)$/.test(n) ? [p] : [];
  });
}
const fontes = arquivos(RAIZ).map((p) => ({ p: p.replace(RAIZ, "client/src"), t: readFileSync(p, "utf8") }));

test("nenhum mapa proprio de CTA codigo->rotulo no cliente: so shared/ctaLabels.ts", () => {
  // "LEARN_MORE: 'Saiba mais'" (rotulo em portugues). Mapas codigo->codigo da API (TikTok) nao sao rotulo e ficam fora.
  const mapa = /\b(LEARN_MORE|SHOP_NOW|SIGN_UP|CONTACT_US|BOOK_NOW|GET_QUOTE|WHATSAPP_MESSAGE)\s*:\s*["'`](?![A-Z_]+["'`])/;
  const culpados = fontes.filter((f) => mapa.test(f.t)).map((f) => f.p);
  assert.deepEqual(culpados, []);
});

test("os tres componentes e o criador do TikTok usam rotuloDeCta do shared", () => {
  for (const arq of ["components/AdPreviewPanel.tsx", "components/LiveAdPreviewModal.tsx", "pages/FacebookCampaignCreator.tsx", "pages/TikTokCampaignCreator.tsx"]) {
    const f = fontes.find((x) => x.p === `client/src/${arq}`);
    assert.ok(f, arq);
    assert.match(f!.t, /import \{[^}]*rotuloDeCta[^}]*\} from "~shared\/ctaLabels";/, arq);
    assert.match(f!.t, /rotuloDeCta\(/, arq);
    assert.doesNotMatch(f!.t, /CTA_LABELS|const map: Record<string, string> = \{\s*LEARN_MORE/, arq);
  }
});

test("nenhuma tela mostra o codigo do CTA trocando '_' por espaco", () => {
  const culpados = fontes.filter((f) => /\b(c|cta|callToAction)\.replace\(\/_\/g, " "\)/.test(f.t)).map((f) => f.p);
  assert.deepEqual(culpados, []);
});

test("todo CTA de todas as listas das telas vira rotulo em portugues, sem codigo", () => {
  const codigos = new Set<string>();
  for (const f of fontes) for (const m of f.t.matchAll(/["'`]([A-Z]{3,}(?:_[A-Z]+)+)["'`]/g)) {
    if (/^(LEARN_MORE|SHOP_NOW|SIGN_UP|CONTACT_US|GET_OFFER|DOWNLOAD(?:_NOW)?|BOOK_NOW|BOOK_TRAVEL|SUBSCRIBE|WATCH_MORE|SEND_MESSAGE|WHATSAPP_MESSAGE|SEND_WHATSAPP_MESSAGE|GET_QUOTE|APPLY_NOW|GET_DIRECTIONS|ORDER_NOW|REQUEST_TIME|LISTEN_NOW|OPEN_LINK|SEE_MORE|CALL_NOW|MESSAGE_PAGE)$/.test(m[1])) codigos.add(m[1]);
  }
  assert.ok(codigos.size >= 10, `achou so ${codigos.size}`);
  for (const c of codigos) {
    const r = rotuloDeCta(c);
    assert.ok(r && !/[A-Z]{3,}_/.test(r) && !/^[A-Z_ ]+$/.test(r), `${c} -> ${r}`);
    assert.ok(ROTULO_CTA[c], `${c} sem rotulo no shared`);
  }
  assert.equal(rotuloDeCta("CODIGO_NOVO_QUE_NAO_EXISTE"), "Codigo novo que nao existe");
});

test("campanha 837: os CTAs dos criativos prontos saem em portugues, sem codigo e sem caixa alta", async () => {
  const { ctaParaExibir } = await import("../../shared/textoExibido");
  const esperado: Record<string, string> = {
    AGENDAR_VISITA: "Agendar visita",
    FALAR_COM_CORRETOR: "Falar com um corretor",
    "QUERO CONHECER OS APARTAMENTOS": "Quero conhecer os apartamentos",
  };
  for (const [codigo, rotulo] of Object.entries(esperado)) {
    const r = ctaParaExibir(codigo, "leads");
    assert.equal(r, rotulo, codigo);
    assert.doesNotMatch(r, /_/);
  }
});

test("telas de criativos e concorrentes nao renderizam .cta cru", () => {
  const cru = /\{\s*(?:cr|ad|sc|creative)\.cta\s*\}|\?\? cr\.cta \?\? ""|\$\{sc\.cta\}|\$\{ad\.cta\}/;
  const culpados = fontes.filter((f) => /CampaignResult|competitorCards/.test(f.p) && cru.test(f.t)).map((f) => f.p);
  assert.deepEqual(culpados, []);
});

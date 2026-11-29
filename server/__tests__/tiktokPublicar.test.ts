import test from "node:test";
import assert from "node:assert/strict";
import { escolherMusica, lerMusicaComLimite, pareceMp3, extrairListaMusicas, conferirEntradaTikTok, inicioTikTok, acharVideoPorNome, publicarCampanhaTikTok as publicarReal, TIKTOK_BRASIL_LOCATION_ID, type ClienteTikTok } from "../tiktokPublicar";
import type { DepsVideo, SondaRemota } from "../tiktokVideo";

// Videos sem rede: a sonda devolve o que o teste quiser (padrao: nao conseguiu ler).
let sondaDoTeste: (url: string) => SondaRemota | null = () => null;
const depsVideoTeste: DepsVideo = { sondar: async (u) => sondaDoTeste(u), importar: async () => null, aguardar: async () => true };
const publicarCampanhaTikTok = (c: ClienteTikTok, e: any, passo?: (m: string) => void, f?: typeof fetch) => publicarReal(c, e, passo, f, depsVideoTeste);

const base = {
  advertiserId: "123", campaignName: "Shadia | Trafego", dailyBudgetReais: 30, landingPageUrl: "https://shadiahasan.com",
  adText: "Uma aula por R$ 19,90", callToAction: "LEARN_MORE", displayName: "Shadia Hasan",
  videos: [{ videoId: "v1" }],
};

test("entrada valida nao tem problemas", () => assert.deepEqual(conferirEntradaTikTok(base), []));

test("recusa http, orcamento zero, texto longo e video sem origem", () => {
  const p = conferirEntradaTikTok({ ...base, landingPageUrl: "http://x.com", dailyBudgetReais: 0, adText: "a".repeat(101), videos: [{}] });
  assert.equal(p.length, 4);
});

test("inicio fica 15 minutos a frente, formato do TikTok", () => {
  assert.equal(inicioTikTok(new Date("2026-11-03T20:00:00Z")), "2026-11-03 20:15:00");
});

test("acha video por nome sem extensao nem caixa", () => {
  assert.equal(acharVideoPorNome([{ video_id: "9", file_name: "IMG_2934.mp4" }], "img_2934"), "9");
  assert.equal(acharVideoPorNome([], "x"), null);
});

function falso() {
  const chamadas: Array<{ m: string; path: string; body: any }> = [];
  const c: ClienteTikTok = {
    async post(path: string, body: any) {
      chamadas.push({ m: "POST", path, body });
      if (path === "campaign/create/") return { campaign_id: "C1" };
      if (path === "adgroup/create/") return { adgroup_id: "G1" };
      if (path === "file/music/upload/") return { music_id: "MUP" };
      if (path === "file/image/ad/upload/") return { image_id: "IMG1" };
      if (path === "file/video/ad/upload/") return [{ video_id: "VUP" }];
      if (path === "ad/create/") return { ad_ids: ["A" + chamadas.length] };
      throw new Error("inesperado " + path);
    },
    async get(path: string, params: any) {
      chamadas.push({ m: "GET", path, body: params });
      if (path === "identity/get/") return params.identity_type === "TT_USER" ? { identity_list: [{ identity_id: "ID1", identity_type: "TT_USER", display_name: "Shadia Hasan" }] } : { identity_list: [] };
      if (path === "advertiser/info/") return { list: [{ currency: "USD" }] };
      if (path === "campaign/get/" || path === "adgroup/get/") return { list: [] };
      if (path === "file/music/get/") return { list: [{ music_id: "M0", available: false }, { music_id: "M1", name: "Calma" }] };
      if (path === "file/video/ad/info/") return [{ video_cover_url: "https://c/x.jpg" }];
      throw new Error("inesperado " + path);
    },
  } as any;
  return { c, chamadas };
}

test("tudo nasce PAUSADO, Brasil por ID e um anuncio por video", async () => {
  const { c, chamadas } = falso();
  const r = await publicarCampanhaTikTok(c, { ...base, videos: [{ videoId: "v1" }, { videoUrl: "https://h/a.mp4" }] });
  assert.equal(r.ads.length, 2);
  assert.equal(r.ads[1].videoId, "VUP");
  const camp = chamadas.find((x) => x.path === "campaign/create/")!.body;
  const grupo = chamadas.find((x) => x.path === "adgroup/create/")!.body;
  assert.equal(camp.operation_status, "DISABLE");
  assert.equal(grupo.operation_status, "DISABLE");
  assert.deepEqual(grupo.location_ids, [TIKTOK_BRASIL_LOCATION_ID]);
  for (const a of chamadas.filter((x) => x.path === "ad/create/")) {
    assert.equal(a.body.operation_status, "DISABLE");
    assert.equal(a.body.creatives[0].identity_id, "ID1");
    assert.equal(a.body.creatives[0].identity_type, "TT_USER");
    assert.deepEqual(a.body.creatives[0].image_ids, ["IMG1"]);
  }
  assert.equal(chamadas.find((x) => x.path === "file/video/ad/upload/")!.body.upload_type, "UPLOAD_BY_URL");
});

test("erro do TikTok interrompe e nao cria o resto", async () => {
  const { c, chamadas } = falso();
  (c as any).post = async (path: string, body: any) => { chamadas.push({ m: "POST", path, body }); if (path === "adgroup/create/") throw new Error("TikTok [adgroup/create/] 40002: budget too low"); return { campaign_id: "C1" }; };
  await assert.rejects(publicarCampanhaTikTok(c, base), /budget too low/);
  assert.equal(chamadas.some((x) => x.path === "ad/create/"), false);
});

test("sem conta de TikTok autorizada: erro claro e nada criado", async () => {
  const { c, chamadas } = falso();
  (c as any).get = async (path: string) => { chamadas.push({ m: "GET", path, body: {} }); return path === "advertiser/info/" ? { list: [{ currency: "USD" }] } : { identity_list: [] }; };
  await assert.rejects(publicarCampanhaTikTok(c, base), /autorizar uma conta de TikTok/);
  assert.equal(chamadas.some((x) => x.path === "campaign/create/"), false);
});

test("reaproveita campanha e grupo existentes em vez de criar de novo", async () => {
  const { c, chamadas } = falso();
  const getOrig = c.get.bind(c);
  (c as any).get = async (path: string, params: any) => {
    if (path === "campaign/get/") return { list: [{ campaign_id: "CX", campaign_name: base.campaignName }] };
    if (path === "adgroup/get/") return { list: [{ adgroup_id: "GX" }] };
    return getOrig(path, params);
  };
  const r = await publicarCampanhaTikTok(c, base);
  assert.equal(r.campaignId, "CX");
  assert.equal(r.adGroupId, "GX");
  assert.equal(chamadas.some((x) => x.path === "campaign/create/" || x.path === "adgroup/create/"), false);
});

test("conta sem permissao de video: tenta a proxima conta autorizada", async () => {
  const { c, chamadas } = falso();
  const getOrig = c.get.bind(c);
  (c as any).get = async (path: string, params: any) => path === "identity/get/" && params.identity_type === "TT_USER"
    ? { identity_list: [{ identity_id: "RUIM", identity_type: "TT_USER", display_name: "Outra" }, { identity_id: "BOA", identity_type: "TT_USER", display_name: "Michel" }] }
    : getOrig(path, params);
  const postOrig = c.post.bind(c);
  (c as any).post = async (path: string, body: any) => {
    if (path === "ad/create/" && body.creatives[0].identity_id === "RUIM") throw new Error("TikTok [ad/create/] 40002: The selected TikTok account doesn't have permission to manage videos.");
    return postOrig(path, body);
  };
  const r = await publicarCampanhaTikTok(c, base);
  assert.equal(r.identityId, "BOA");
  assert.equal(r.ads.length, 1);
});

test("todas as contas recusadas: erro lista as contas testadas", async () => {
  const { c } = falso();
  (c as any).post = async (path: string, body: any) => {
    if (path === "ad/create/") throw new Error("TikTok [ad/create/] 40002: The selected TikTok account doesn't have permission to manage videos.");
    return path === "campaign/create/" ? { campaign_id: "C" } : path === "adgroup/create/" ? { adgroup_id: "G" } : { image_id: "I" };
  };
  await assert.rejects(publicarCampanhaTikTok(c, base), /contas testadas: Shadia Hasan\/TT_USER/);
});

test("carrossel: sobe as imagens e cria UM anuncio CAROUSEL_ADS pausado, sem recriar videos", async () => {
  const { c, chamadas } = falso();
  const imgs = ["https://h/1.jpg", "https://h/2.jpg", "https://h/3.jpg"];
  const r = await publicarCampanhaTikTok(c, { ...base, videos: [], imagens: imgs });
  assert.equal(r.ads.length, 0);
  assert.ok(r.carrossel?.adId);
  assert.equal(chamadas.filter((x) => x.path === "file/image/ad/upload/").length, 3);
  const ads = chamadas.filter((x) => x.path === "ad/create/");
  assert.equal(ads.length, 1);
  const cr = ads[0].body.creatives[0];
  assert.equal(ads[0].body.operation_status, "DISABLE");
  assert.equal(cr.ad_format, "CAROUSEL_ADS");
  assert.equal(cr.image_ids.length, 3);
  assert.equal(cr.music_id, "M1");
  assert.equal(cr.call_to_action, "LEARN_MORE");
  assert.equal(cr.landing_page_url, "https://shadiahasan.com");
});

test("carrossel exige 2 a 10 imagens https", () => {
  assert.equal(conferirEntradaTikTok({ ...base, videos: [], imagens: ["https://h/1.jpg"] }).length, 1);
  assert.equal(conferirEntradaTikTok({ ...base, videos: [], imagens: ["http://h/1.jpg", "https://h/2.jpg"] }).length, 1);
  assert.deepEqual(conferirEntradaTikTok({ ...base, videos: [], imagens: ["https://h/1.jpg", "https://h/2.jpg"] }), []);
});

test("escolherMusica ignora faixa indisponivel", () => {
  assert.equal(escolherMusica([{ music_id: "a", available: false }, { music_id: "b" }])?.id, "b");
  assert.equal(escolherMusica([]), null);
});

test("carrossel com musicUrl sobe a musica e usa o music_id devolvido", async () => {
  const { c, chamadas } = falso();
  let form: any = null;
  (c as any).postForm = async (path: string, campos: any, arq: any) => { form = { path, campos, arq }; return { music_id: "MUP" }; };
  const fetchFalso = (async () => new Response(Buffer.from("ID3abc"))) as any;
  await publicarCampanhaTikTok(c, { ...base, videos: [], imagens: ["https://h/1.jpg", "https://h/2.jpg"], musicUrl: "https://h/m.mp3" }, () => {}, fetchFalso);
  assert.equal(form.campos.upload_type, "UPLOAD_BY_FILE");
  assert.equal(form.campos.music_scene, "CAROUSEL_ADS");
  assert.equal(form.campos.music_signature, "8cc5093c7a6f9d4c3f1c44d5d3472ca7");
  assert.equal(chamadas.find((x) => x.path === "ad/create/")!.body.creatives[0].music_id, "MUP");
});

test("pareceMp3 aceita ID3 e frame MPEG, recusa o resto", () => {
  assert.equal(pareceMp3(Buffer.from("ID3xxxx")), true);
  assert.equal(pareceMp3(Buffer.from([0xff, 0xfb, 0x90])), true);
  assert.equal(pareceMp3(Buffer.from("<html>")), false);
  assert.equal(pareceMp3(Buffer.from("ab")), false);
});

test("lerMusicaComLimite barra arquivo acima do limite", async () => {
  await assert.rejects(() => lerMusicaComLimite(new Response(Buffer.alloc(20)), 10), /10 MB/);
  assert.equal((await lerMusicaComLimite(new Response(Buffer.from("ID3ok")), 10)).length, 5);
});

test("extrairListaMusicas e escolherMusica: FORBID e sem music_id sao descartados", () => {
  assert.equal(extrairListaMusicas({ musics: [1] }).length, 1);
  assert.equal(extrairListaMusicas({ music_list_info: [1, 2] }).length, 2);
  assert.equal(escolherMusica([{ music_id: "a", copyright: "MUSIC_FORBID_VIDEO_ALLOW" }, { material_id: "x" }, { music_id: "b", copyright: "OK" }])?.id, "b");
});

test("musicUrl http e recusada na conferencia", () => {
  assert.equal(conferirEntradaTikTok({ ...base, musicUrl: "http://h/m.mp3" }).length, 1);
});

test("mudarStatusTikTok manda ads, grupo e campanha com o status pedido", async () => {
  const chamadas: Array<{ path: string; body: any }> = [];
  const c: any = { async post(path: string, body: any) { chamadas.push({ path, body }); return {}; }, async get() { return {}; } };
  const { mudarStatusTikTok } = await import("../tiktokPublicar");
  const r = await mudarStatusTikTok(c, "123", { campaignId: "C", adGroupId: "G", adIds: ["A1", "A2"] }, "ENABLE");
  assert.equal(r.anuncios, 2);
  assert.deepEqual(chamadas.map((x) => x.path), ["ad/status/update/", "adgroup/status/update/", "campaign/status/update/"]);
  assert.ok(chamadas.every((x) => x.body.operation_status === "ENABLE"));
});

function falsoSmartPlus(o: { resposta?: any; statusLido?: string; aceitaAnuncios?: boolean } = {}) {
  const chamadas: Array<{ path: string; body: any }> = [];
  let aplicado = "";
  const c: any = {
    async post(path: string, body: any) {
      chamadas.push({ path, body });
      if (path === "smart_plus/campaign/status/update/") { aplicado = body.operation_status; return o.resposta || {}; }
      if (path === "ad/status/update/" && o.aceitaAnuncios) return {};
      if (path !== "campaign/status/update/") throw new Error(`TikTok [${path}] 40002: This API does not support Upgraded Smart Plus ads.`);
      return {};
    },
    async get() { return { list: [{ campaign_id: "C", operation_status: o.statusLido || aplicado }] }; },
  };
  return { c, chamadas };
}

test("Smart+: muda a campanha pelo endpoint proprio, com o corpo certo, em pausa e ativacao", async () => {
  const { mudarStatusTikTok } = await import("../tiktokPublicar");
  for (const status of ["DISABLE", "ENABLE"] as const) for (const adIds of [[], ["A1"]]) {
    const { c, chamadas } = falsoSmartPlus();
    const r = await mudarStatusTikTok(c, "123", { campaignId: "C", adGroupId: "G", adIds }, status);
    assert.equal(r.smartPlus, true);
    assert.equal(r.anuncios, 0);
    assert.equal(chamadas.length, 2);
    assert.deepEqual(chamadas[1], { path: "smart_plus/campaign/status/update/", body: { advertiser_id: "123", campaign_ids: ["C"], operation_status: status } });
  }
});

test("Smart+: falha listada na resposta vira erro, nao sucesso", async () => {
  const { mudarStatusTikTok } = await import("../tiktokPublicar");
  const { c } = falsoSmartPlus({ resposta: { error_list: [{ campaign_id: "C", error_message: "nao pode" }] } });
  await assert.rejects(mudarStatusTikTok(c, "123", { campaignId: "C", adGroupId: "G", adIds: [] }, "DISABLE"), /nao pode/);
});

test("Smart+: resposta de sucesso sem mudanca real vira erro", async () => {
  const { mudarStatusTikTok } = await import("../tiktokPublicar");
  const { c } = falsoSmartPlus({ statusLido: "ENABLE" });
  await assert.rejects(mudarStatusTikTok(c, "123", { campaignId: "C", adGroupId: "G", adIds: [] }, "DISABLE"), /nao confirmada/);
});

test("Smart+: anuncios que mudaram antes da recusa aparecem no resultado e no erro", async () => {
  const { mudarStatusTikTok } = await import("../tiktokPublicar");
  const ids = { campaignId: "C", adGroupId: "G", adIds: ["A1"] };
  assert.equal((await mudarStatusTikTok(falsoSmartPlus({ aceitaAnuncios: true }).c, "123", ids, "DISABLE")).anuncios, 1);
  await assert.rejects(mudarStatusTikTok(falsoSmartPlus({ aceitaAnuncios: true, statusLido: "ENABLE" }).c, "123", ids, "DISABLE"), /1 anuncio\(s\) ja tinham mudado/);
});

test("outro erro do TikTok continua subindo, sem tentar o endpoint Smart+", async () => {
  const { mudarStatusTikTok } = await import("../tiktokPublicar");
  const chamadas: string[] = [];
  const c: any = { async post(path: string) { chamadas.push(path); throw new Error("TikTok 40001: sem permissao"); }, async get() { return {}; } };
  await assert.rejects(mudarStatusTikTok(c, "123", { campaignId: "C", adGroupId: "G", adIds: [] }, "DISABLE"), /sem permissao/);
  assert.deepEqual(chamadas, ["adgroup/status/update/"]);
});

test("nome duplicado com material que NAO e nosso: nao reaproveita pelo nome original, sobe com nome unico (caso 828)", async () => {
  const { c, chamadas } = falso();
  const getOrig = c.get.bind(c);
  (c as any).get = async (path: string, params: any) => path === "file/video/ad/search/"
    ? { list: [{ video_id: "V_OLD", file_name: "IMG_7994.mov" }], page_info: { total_page: 1 } }
    : getOrig(path, params);
  const postOrig = c.post.bind(c);
  let vezes = 0;
  (c as any).post = async (path: string, body: any) => {
    if (path === "file/video/ad/upload/") { chamadas.push({ m: "POST", path, body }); if (vezes++ === 0) throw new Error("TikTok 40911: Duplicated material name."); return [{ video_id: "VNOVO" }]; }
    return postOrig(path, body);
  };
  const r = await publicarCampanhaTikTok(c, { ...base, videos: [{ videoUrl: "https://h/a.mp4", nome: "IMG_7994.mov" }] });
  assert.equal(r.ads[0].videoId, "VNOVO", "nao usa V_OLD so porque o nome original bate");
  const nomes = chamadas.filter((x) => x.path === "file/video/ad/upload/").map((x) => x.body.file_name);
  assert.match(nomes[0], /^mecpro_[0-9a-f]{10}_IMG_7994\.mp4$/);
  assert.match(nomes[1], /^mecpro_[0-9a-f]{10}_IMG_7994_mecpro_[a-z0-9]+\.mp4$/);
});

test("nome duplicado com o NOSSO nome deterministico (mesma fonte e adaptacao): reaproveita", async () => {
  const { c, chamadas } = falso();
  let nomeEnviado = "";
  const getOrig = c.get.bind(c);
  (c as any).get = async (path: string, params: any) => path === "file/video/ad/search/"
    ? { list: [{ video_id: "V_NOSSO", file_name: nomeEnviado }], page_info: { total_page: 1 } }
    : getOrig(path, params);
  const postOrig = c.post.bind(c);
  (c as any).post = async (path: string, body: any) => {
    if (path === "file/video/ad/upload/") { nomeEnviado = body.file_name; chamadas.push({ m: "POST", path, body }); throw new Error("TikTok 40911: Duplicated material name."); }
    return postOrig(path, body);
  };
  const r = await publicarCampanhaTikTok(c, { ...base, videos: [{ videoUrl: "https://h/a.mp4", nome: "IMG_7994.mov" }] });
  assert.equal(r.ads[0].videoId, "V_NOSSO");
  assert.equal(chamadas.filter((x) => x.path === "file/video/ad/upload/").length, 1);
  assert.ok(r.avisos.some((a) => /mesma adaptacao; reaproveitei/.test(a)));
});

test("outro erro de upload continua interrompendo", async () => {
  const { c } = falso();
  const postOriginal = c.post.bind(c);
  (c as any).post = async (path: string, body: any) => { if (path === "file/video/ad/upload/") throw new Error("TikTok 40001: video too long"); return postOriginal(path, body); };
  await assert.rejects(publicarCampanhaTikTok(c, { ...base, videos: [{ videoUrl: "https://h/a.mp4", nome: "x.mov" }] }), /too long/);
});

test("campanha com o mesmo nome e sem grupo (caso 24/11): reaproveita e cria so o grupo", async () => {
  const { c, chamadas } = falso();
  const getOrig = c.get.bind(c);
  (c as any).get = async (path: string, params: any) => {
    if (path === "campaign/get/") return { list: [{ campaign_id: "CX", campaign_name: "  " + base.campaignName.toUpperCase() }] };
    if (path === "adgroup/get/") return { list: [] };
    return getOrig(path, params);
  };
  const r = await publicarCampanhaTikTok(c, base);
  assert.equal(r.campaignId, "CX");
  assert.equal(chamadas.some((x) => x.path === "campaign/create/"), false);
  assert.equal(chamadas.filter((x) => x.path === "adgroup/create/").length, 1);
});

test("nome de campanha ocupado e invisivel na busca: cria com nome unico", async () => {
  const { c, chamadas } = falso();
  const postOrig = c.post.bind(c);
  let vezes = 0;
  (c as any).post = async (path: string, body: any) => {
    if (path === "campaign/create/" && vezes++ === 0) { chamadas.push({ m: "POST", path, body }); throw new Error("TikTok [campaign/create/] 40002: Campaign name already exists. Please try another one."); }
    return postOrig(path, body);
  };
  const r = await publicarCampanhaTikTok(c, base);
  const nomes = chamadas.filter((x) => x.path === "campaign/create/").map((x) => x.body.campaign_name);
  assert.equal(nomes.length, 2);
  assert.match(nomes[1], new RegExp(`^${base.campaignName.replace(/[|]/g, "\\|")} · \\d{2}/\\d{2} \\d{2}h\\d{2}$`));
  assert.ok(r.avisos.some((a) => /criei como/.test(a)));
  const grupo = chamadas.find((x) => x.path === "adgroup/create/")!;
  assert.ok(grupo.body.adgroup_name.startsWith(nomes[1]));
});

import { proporcaoAceitaNoTikTok, proporcaoMaisProxima, urlNaProporcao } from "../tiktokPublicar";

test("proporcao: aceitas e a mais proxima", () => {
  assert.ok(proporcaoAceitaNoTikTok(1080, 1920));
  assert.ok(proporcaoAceitaNoTikTok(720, 1280));
  assert.ok(proporcaoAceitaNoTikTok(1080, 1080));
  assert.ok(proporcaoAceitaNoTikTok(1920, 1080));
  assert.equal(proporcaoAceitaNoTikTok(1440, 1080), false, "4:3");
  assert.equal(proporcaoAceitaNoTikTok(1080, 1440), false, "3:4");
  assert.equal(proporcaoMaisProxima(1080, 1440), "9:16");
  assert.equal(proporcaoMaisProxima(1440, 1080), "1:1");
  assert.equal(proporcaoMaisProxima(2560, 1080), "16:9");
});

test("urlNaProporcao troca a transformacao do Cloudinary e ignora outros hosts", () => {
  assert.equal(urlNaProporcao("https://res.cloudinary.com/d/video/upload/vc_h264,f_mp4/v1795/mecpro/a.mp4", "9:16"),
    "https://res.cloudinary.com/d/video/upload/c_pad,b_black,w_1080,h_1920,vc_h264,f_mp4/v1795/mecpro/a.mp4");
  assert.equal(urlNaProporcao("https://res.cloudinary.com/d/video/upload/v1795/a.mp4", "1:1"),
    "https://res.cloudinary.com/d/video/upload/c_pad,b_black,w_1080,h_1080,vc_h264,f_mp4/v1795/a.mp4");
  assert.equal(urlNaProporcao("https://exemplo.com/a.mp4", "9:16"), null);
});

test("caso 828: video 4:3 e adaptado no Cloudinary ANTES do upload, com capa do proprio video", async () => {
  const { c, chamadas } = falso();
  sondaDoTeste = () => ({ temVideo: true, duracaoS: 20, largura: 1440, altura: 1080, fps: 30, temAudio: true, codecVideo: "hevc", codecAudio: "aac", proporcao: 4 / 3, rotuloProporcao: "1.33:1", bytes: 40e6, bitrate: 8e6 });
  try {
    const r = await publicarCampanhaTikTok(c, { ...base, videos: [{ videoUrl: "https://res.cloudinary.com/d/video/upload/v1/mecpro/a.mov", nome: "IMG_7994.mov" }] });
    const up = chamadas.find((x) => x.path === "file/video/ad/upload/")!;
    assert.equal(up.body.video_url, "https://res.cloudinary.com/d/video/upload/c_pad,b_blurred:400:15,w_1080,h_1080,vc_h264,ac_aac,q_auto:good,f_mp4/v1/mecpro/a.mp4");
    assert.match(up.body.file_name, /_1x1\.mp4$/);
    const capa = chamadas.find((x) => x.path === "file/image/ad/upload/")!;
    assert.equal(capa.body.image_url, "https://res.cloudinary.com/d/video/upload/so_1,c_pad,b_blurred:400:15,w_1080,h_1080,q_auto:good,f_jpg/v1/mecpro/a.jpg");
    assert.ok(r.avisos.some((a) => /hevc convertido para H\.264/.test(a)));
    assert.ok(r.avisos.some((a) => /adapto para 1:1/.test(a)));
  } finally { sondaDoTeste = () => null; }
});

test("video fora da proporcao e fora do Cloudinary: erro claro antes de criar campanha", async () => {
  const { c, chamadas } = falso();
  const getOrig = c.get.bind(c);
  (c as any).get = async (path: string, params: any) => path === "file/video/ad/info/" ? [{ width: 1440, height: 1080 }] : getOrig(path, params);
  await assert.rejects(publicarCampanhaTikTok(c, { ...base, videos: [{ videoId: "V1" }] }), /1440x1080.*9:16, 1:1 ou 16:9/);
  assert.equal(chamadas.some((x) => x.path === "campaign/create/"), false);
});


test("upload com 504 sem JSON: reenvia e conclui (nao interrompe a publicacao)", async () => {
  const { ESPERA_REENVIO_VIDEO } = await import("../tiktokPublicar");
  ESPERA_REENVIO_VIDEO.ms = [0, 0];
  const { c, chamadas } = falso();
  const postOrig = c.post.bind(c);
  let vezes = 0;
  (c as any).post = async (path: string, body: any) => {
    if (path === "file/video/ad/upload/") { chamadas.push({ m: "POST", path, body }); if (vezes++ === 0) throw new Error("TikTok [file/video/ad/upload/] HTTP 504 sem JSON"); return [{ video_id: "V_OK" }]; }
    return postOrig(path, body);
  };
  const r = await publicarCampanhaTikTok(c, { ...base, videos: [{ videoUrl: "https://h/a.mp4", nome: "a.mov" }] });
  assert.equal(r.ads[0].videoId, "V_OK");
  assert.equal(chamadas.filter((x) => x.path === "file/video/ad/upload/").length, 2);
  assert.ok(r.avisos.some((a) => /erro temporario/.test(a)));
});

test("upload com 504 mas o video ja gravado no TikTok: reaproveita sem reenviar", async () => {
  const { ESPERA_REENVIO_VIDEO } = await import("../tiktokPublicar");
  ESPERA_REENVIO_VIDEO.ms = [0, 0];
  const { c, chamadas } = falso();
  let nomeEnviado = "";
  const getOrig = c.get.bind(c);
  (c as any).get = async (path: string, params: any) => path === "file/video/ad/search/"
    ? { list: [{ video_id: "V_GRAVADO", file_name: nomeEnviado }], page_info: { total_page: 1 } }
    : getOrig(path, params);
  const postOrig = c.post.bind(c);
  (c as any).post = async (path: string, body: any) => {
    if (path === "file/video/ad/upload/") { nomeEnviado = body.file_name; chamadas.push({ m: "POST", path, body }); throw new Error("TikTok [file/video/ad/upload/] HTTP 504 sem JSON"); }
    return postOrig(path, body);
  };
  const r = await publicarCampanhaTikTok(c, { ...base, videos: [{ videoUrl: "https://h/a.mp4", nome: "a.mov" }] });
  assert.equal(r.ads[0].videoId, "V_GRAVADO");
  assert.equal(chamadas.filter((x) => x.path === "file/video/ad/upload/").length, 1);
});

test("upload com 504 persistente: depois de 2 reenvios, interrompe com o erro original", async () => {
  const { ESPERA_REENVIO_VIDEO } = await import("../tiktokPublicar");
  ESPERA_REENVIO_VIDEO.ms = [0, 0];
  const { c, chamadas } = falso();
  const postOrig = c.post.bind(c);
  (c as any).post = async (path: string, body: any) => {
    if (path === "file/video/ad/upload/") { chamadas.push({ m: "POST", path, body }); throw new Error("TikTok [file/video/ad/upload/] HTTP 504 sem JSON"); }
    return postOrig(path, body);
  };
  await assert.rejects(publicarCampanhaTikTok(c, { ...base, videos: [{ videoUrl: "https://h/a.mp4", nome: "a.mov" }] }), /HTTP 504 sem JSON/);
  assert.equal(chamadas.filter((x) => x.path === "file/video/ad/upload/").length, 3);
});

test("capa: o TikTok nao consegue buscar por URL -> baixa e envia como arquivo, e o anuncio leva image_ids", async () => {
  const { ESPERA_CAPA } = await import("../tiktokPublicar");
  ESPERA_CAPA.ms = [0, 0];
  const { c, chamadas } = falso();
  const postOrig = c.post.bind(c);
  (c as any).post = async (path: string, body: any) => {
    if (path === "file/image/ad/upload/") { chamadas.push({ m: "POST", path, body }); throw new Error("TikTok 40002: image url unreachable"); }
    return postOrig(path, body);
  };
  (c as any).postForm = async (path: string, campos: any) => { chamadas.push({ m: "FORM", path, body: campos }); return { image_id: "IMG_ARQ" }; };
  const fetchFalso = (async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer })) as any;
  await publicarCampanhaTikTok(c, { ...base, videos: [{ videoUrl: "https://h/a.mp4", nome: "a.mov" }] }, () => {}, fetchFalso);
  const form = chamadas.find((x) => x.m === "FORM")!;
  assert.equal(form.body.upload_type, "UPLOAD_BY_FILE");
  assert.ok(form.body.image_signature);
  const ad = chamadas.find((x) => x.path === "ad/create/")!;
  assert.deepEqual(ad.body.creatives[0].image_ids, ["IMG_ARQ"]);
});

test("capa: o TikTok ainda nao gerou a capa logo apos o upload -> espera e tenta de novo", async () => {
  const { ESPERA_CAPA } = await import("../tiktokPublicar");
  ESPERA_CAPA.ms = [0, 0];
  const { c, chamadas } = falso();
  const getOrig = c.get.bind(c);
  let vezes = 0;
  (c as any).get = async (path: string, params: any) => path === "file/video/ad/info/" ? [{ video_cover_url: vezes++ < 1 ? "" : "https://c/pronta.jpg" }] : getOrig(path, params);
  await publicarCampanhaTikTok(c, { ...base, videos: [{ videoId: "V_PRONTO", nome: "a.mov" }] });
  assert.ok(chamadas.some((x) => x.path === "file/image/ad/upload/" && x.body.image_url === "https://c/pronta.jpg"));
  assert.deepEqual(chamadas.find((x) => x.path === "ad/create/")!.body.creatives[0].image_ids, ["IMG1"]);
});

test("capa: sem nenhuma capa possivel, para ANTES do ad/create com a causa de cada tentativa", async () => {
  const { ESPERA_CAPA } = await import("../tiktokPublicar");
  ESPERA_CAPA.ms = [0, 0];
  const { c, chamadas } = falso();
  const getOrig = c.get.bind(c);
  (c as any).get = async (path: string, params: any) => path === "file/video/ad/info/" ? [{ video_cover_url: "" }] : getOrig(path, params);
  await assert.rejects(publicarCampanhaTikTok(c, { ...base, videos: [{ videoId: "V1", nome: "a.mov" }] }), /imagem de capa do video 1/);
  assert.equal(chamadas.filter((x) => x.path === "ad/create/").length, 0);
});

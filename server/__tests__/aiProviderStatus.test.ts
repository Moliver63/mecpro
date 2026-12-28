import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classificarSaudeDaIA, anotarTentativaDeProvedor, ultimaTentativaDe, _limparTentativasParaTeste, estadoDeConfiguracao, JANELA_DA_TENTATIVA_MS } from "../aiProviderStatus";

const T0 = 1_000_000_000;
const ok = (id: string) => ({ id, motivo: "ok" as const });

test("tudo configurado e sem falha recente: ativo", () => {
  assert.equal(classificarSaudeDaIA([ok("gemini"), ok("groq")], T0).estado, "ativo");
});
test("um provedor em pausa, outro ok: instavel", () => {
  const r = classificarSaudeDaIA([{ id: "deepseek", motivo: "em_pausa" }, ok("gemini")], T0);
  assert.equal(r.estado, "instavel");
});
test("chaves do Gemini esgotadas e nenhum outro provedor: fora", () => {
  assert.equal(classificarSaudeDaIA([{ id: "gemini", motivo: "sem_chave_disponivel" }, { id: "groq", motivo: "nao_configurado" }], T0).estado, "fora");
});
test("nenhum provedor configurado: fora", () => {
  assert.equal(classificarSaudeDaIA([{ id: "gemini", motivo: "nao_configurado" }], T0).estado, "fora");
  assert.equal(classificarSaudeDaIA([], T0).estado, "fora");
});
test("ultima tentativa de todos os utilizaveis falhou recentemente: fora; falha antiga nao conta", () => {
  const falha = (id: string, em: number) => ({ id, motivo: "ok" as const, ultima: { resultado: "falha" as const, codigoErro: "http_5xx", em } });
  assert.equal(classificarSaudeDaIA([falha("gemini", T0 - 1000), falha("groq", T0 - 2000)], T0).estado, "fora");
  assert.equal(classificarSaudeDaIA([falha("gemini", T0 - JANELA_DA_TENTATIVA_MS - 1), ok("groq")], T0).estado, "ativo");
});
test("um falhou e outro atendeu: instavel, nunca fora", () => {
  const r = classificarSaudeDaIA([
    { id: "gemini", motivo: "ok", ultima: { resultado: "falha", codigoErro: "timeout", em: T0 - 5000 } },
    { id: "groq", motivo: "ok", ultima: { resultado: "ok", em: T0 - 1000 } },
  ], T0);
  assert.equal(r.estado, "instavel");
});

test("saida nao carrega chave, variavel de ambiente nem texto de erro", () => {
  _limparTentativasParaTeste();
  anotarTentativaDeProvedor({ provedor: "gemini", resultado: "falha", codigoErro: "http_429 AIzaSySECRETKEY123" }, T0);
  const r = classificarSaudeDaIA([{ id: "gemini", motivo: "ok", ultima: ultimaTentativaDe("gemini") }], T0 + 1000);
  const json = JSON.stringify(r);
  assert.doesNotMatch(json, /AIza|SECRET|API_KEY|_TOKEN/);
});
test("tentativa 'pulado' nao apaga a ultima tentativa real", () => {
  _limparTentativasParaTeste();
  anotarTentativaDeProvedor({ provedor: "groq", resultado: "falha", codigoErro: "timeout" }, T0);
  anotarTentativaDeProvedor({ provedor: "groq", resultado: "pulado" }, T0 + 10);
  assert.equal(ultimaTentativaDe("groq")?.resultado, "falha");
});
test("Stripe/Resend: so booleano de configuracao", () => {
  assert.equal(estadoDeConfiguracao("sk_live_x"), "configurado");
  assert.equal(estadoDeConfiguracao("  "), "nao_configurado");
  assert.equal(estadoDeConfiguracao(undefined), "nao_configurado");
});
test("Settings.tsx nao tem mais selo 'Ativo' fixo e o router so devolve provedores ao admin", () => {
  const tela = readFileSync(new URL("../../client/src/pages/Settings.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(tela, /Configurada e operacional|Configurado via STRIPE_SECRET_KEY|Configurado via RESEND_API_KEY/);
  const rota = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
  assert.match(rota, /provedores: ehAdmin \? saude\.provedores : undefined/);
});

// ── P0-5 (lacuna): a falha total da GERACAO tambem muda o painel ───────────
import { anotarFalhaTotalDaGeracao as _falhaGer, limparFalhaTotalDaGeracao as _limpaGer, ultimaTentativaDe as _ultima, _limparTentativasParaTeste as _zera, classificarSaudeDaIA as _classif, anotarTentativaDeProvedor as _anota, PROVEDORES_DA_GERACAO } from "../aiProviderStatus";
import { readFileSync as _ler } from "node:fs";

const todosOk = PROVEDORES_DA_GERACAO.map((id) => ({ id: id as string, motivo: "ok" as const, ultima: _ultima(id) }));

test("P0-5: geracao sem nenhum provedor marca todos como falha e o painel deixa de dizer 'ativo'", () => {
  _zera();
  assert.equal(_classif(todosOk.map((p) => ({ ...p, ultima: _ultima(p.id) }))).estado, "ativo");
  _falhaGer();
  const s = _classif(PROVEDORES_DA_GERACAO.map((id) => ({ id: id as string, motivo: "ok" as const, ultima: _ultima(id) })));
  assert.equal(s.estado, "fora");
  assert.match(s.mensagem, /fora do ar/);
});

test("P0-5: quando a geracao volta, so a falha dela e apagada; falha do chat fica", () => {
  _zera();
  _anota({ provedor: "groq", resultado: "falha", codigoErro: "timeout" });
  _falhaGer();
  _limpaGer();
  assert.equal(_ultima("gemini"), undefined);
  assert.equal(_ultima("groq")?.codigoErro, "timeout", "a falha do chat volta");
});

test("P0-5: ai.ts avisa o painel nos dois fins (esgotou tudo / voltou a funcionar) sem guardar mensagem de erro", () => {
  const ai = _ler(new URL("../ai.ts", import.meta.url), "utf8");
  assert.match(ai, /anotarFalhaTotalDaGeracao\(\)/);
  assert.match(ai, /limparFalhaTotalDaGeracao\(\)/);
  const st = _ler(new URL("../aiProviderStatus.ts", import.meta.url), "utf8");
  assert.doesNotMatch(st.slice(st.indexOf("anotarFalhaTotalDaGeracao"), st.indexOf("limparFalhaTotalDaGeracao")), /message|error\b/i);
});

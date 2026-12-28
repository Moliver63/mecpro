import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { estadoMetaDoProjeto, resumoMetaDaConta, contaMetaAtiva } from "../../shared/metaConnectionState";

const AGORA = Date.UTC(2026, 11, 27, 12, 0, 0);
const ontem = new Date(AGORA - 86_400_000), amanha = new Date(AGORA + 86_400_000);

test("conta so conta como ativa com token, isActive ligado e token dentro da validade", () => {
  assert.equal(contaMetaAtiva({ accessToken: "t", isActive: 1, tokenExpiresAt: amanha }, AGORA), true);
  assert.equal(contaMetaAtiva({ accessToken: "t", isActive: 1, tokenExpiresAt: null }, AGORA), true);
  assert.equal(contaMetaAtiva({ accessToken: "t", isActive: 0 }, AGORA), false);
  assert.equal(contaMetaAtiva({ accessToken: "t", isActive: 1, tokenExpiresAt: ontem }, AGORA), false);
  assert.equal(contaMetaAtiva({ accessToken: "", isActive: 1 }, AGORA), false);
  assert.equal(contaMetaAtiva(null, AGORA), false);
});

test("projeto: quatro estados, sempre com mensagem; os que pedem acao trazem o passo exato", () => {
  const a = estadoMetaDoProjeto({ contaAtiva: true, conexaoProjeto: "active" });
  const b = estadoMetaDoProjeto({ contaAtiva: true, conexaoProjeto: "needs_reauth" });
  const c = estadoMetaDoProjeto({ contaAtiva: true, conexaoProjeto: null });
  const d = estadoMetaDoProjeto({ contaAtiva: false, conexaoProjeto: null });
  assert.deepEqual([a.codigo, b.codigo, c.codigo, d.codigo], ["projeto", "projeto_reautorizar", "conta", "nao_conectada"]);
  assert.equal(a.passo, null);
  assert.match(b.passo!, /Reautorizar agora/);
  assert.equal(b.tom, "aviso");
  assert.match(b.mensagem, /não usa a conta conectada em Configurações no lugar dela/);
});

test("conexao vencida do projeto NAO vira 'conectado' por causa da conta (sem fallback), mesmo com revogada", () => {
  assert.equal(estadoMetaDoProjeto({ contaAtiva: true, conexaoProjeto: "revoked" }).codigo, "projeto_reautorizar");
  assert.equal(estadoMetaDoProjeto({ contaAtiva: false, conexaoProjeto: "needs_reauth" }).tom, "aviso");
});

test("Configuracoes e projeto nao se contradizem: conta conectada com projeto vencido nao mostra so 'Conectado'", () => {
  const r = resumoMetaDaConta({ contaAtiva: true, estadosDosProjetos: ["active", "needs_reauth"] });
  assert.notEqual(r.rotulo, "Conectado");
  assert.equal(r.tom, "aviso");
  assert.match(r.detalhe, /1 projeto precisa de nova autorização/);
  const ok = resumoMetaDaConta({ contaAtiva: true, estadosDosProjetos: ["active"] });
  assert.equal(ok.rotulo, "Conectado"); assert.equal(ok.tom, "ok");
});

test("resumo da conta: sem conta, so projetos; so pendencias; nada", () => {
  assert.equal(resumoMetaDaConta({ contaAtiva: false, estadosDosProjetos: ["active", "active"] }).rotulo, "Conectado por projeto");
  assert.equal(resumoMetaDaConta({ contaAtiva: false, estadosDosProjetos: ["revoked", "needs_reauth"] }).rotulo, "Precisa reautorizar");
  assert.match(resumoMetaDaConta({ contaAtiva: false, estadosDosProjetos: ["revoked", "needs_reauth"] }).detalhe, /2 projetos precisam/);
  assert.equal(resumoMetaDaConta({ contaAtiva: false, estadosDosProjetos: [] }).rotulo, "Pendente");
});

test("as duas telas usam a mesma fonte (router e telas leem shared/metaConnectionState)", () => {
  const r = readFileSync(new URL("../_core/connectionsRouter.ts", import.meta.url), "utf8");
  assert.match(r, /contaAtiva: contaMetaAtiva\(legado\),\s*\n\s*conexaoProjeto/);
  assert.match(r, /resumoMetaDaConta\(\{ contaAtiva: contaMetaAtiva\(legado\)/);
  assert.doesNotMatch(r, /!!legado\?\.accessToken/);
  const p = readFileSync(new URL("../../client/src/components/IntegracoesDoProjeto.tsx", import.meta.url), "utf8");
  assert.match(p, /dados\.estadoMeta/);
  const s = readFileSync(new URL("../../client/src/pages/Settings.tsx", import.meta.url), "utf8");
  assert.match(s, /connections\?\.resumoDaConta/);
  assert.match(s, /resumoMeta \? `\$\{resumoMeta\.tom/);
});

test("consulta de projetos do usuario junta com projects (so os projetos dele)", () => {
  const sp = readFileSync(new URL("../connections/storePg.ts", import.meta.url), "utf8");
  assert.match(sp, /JOIN projects p ON p\.id = c\."projectId" WHERE p\."userId" = \$1 AND c\.provider = \$2/);
});

// ── Goldfish: estados de borda ──────────────────────────────────────────────
import { contaMetaValidadeDesconhecida } from "../../shared/metaConnectionState";

test("falha de leitura da conta NAO vira 'Nao conectada': diz que nao foi possivel verificar", () => {
  const p = estadoMetaDoProjeto({ contaAtiva: false, conexaoProjeto: null, leituraFalhou: true });
  assert.equal(p.codigo, "indisponivel");
  assert.match(p.mensagem, /não quer dizer que ela esteja desconectada/);
  assert.notEqual(p.rotulo, "Não conectada");
  const r = resumoMetaDaConta({ contaAtiva: false, estadosDosProjetos: [], leituraFalhou: true });
  assert.equal(r.rotulo, "Não foi possível verificar");
  assert.notEqual(r.rotulo, "Pendente");
  // leitura OK e sem conta continua "Nao conectada"
  assert.equal(estadoMetaDoProjeto({ contaAtiva: false, conexaoProjeto: null }).codigo, "nao_conectada");
});

test("falha de leitura nao esconde uma conexao propria do projeto que esta ativa", () => {
  assert.equal(estadoMetaDoProjeto({ contaAtiva: false, conexaoProjeto: "active", leituraFalhou: true }).codigo, "projeto");
  assert.equal(resumoMetaDaConta({ contaAtiva: false, estadosDosProjetos: ["active"], leituraFalhou: true }).rotulo, "Conectado por projeto");
});

test("token da conta sem validade registrada: segue usavel, mas o selo nao garante 'Conectado'", () => {
  const sem = { accessToken: "t", isActive: 1, tokenExpiresAt: null };
  assert.equal(contaMetaAtiva(sem, AGORA), true);
  assert.equal(contaMetaValidadeDesconhecida(sem), true);
  assert.equal(contaMetaValidadeDesconhecida({ accessToken: "t", tokenExpiresAt: amanha }), false);
  assert.equal(contaMetaValidadeDesconhecida(null), false);
  const p = estadoMetaDoProjeto({ contaAtiva: true, conexaoProjeto: null, validadeDesconhecida: true });
  assert.equal(p.tom, "aviso");
  assert.match(p.mensagem, /validade dessa autorização não está registrada/);
  assert.match(p.passo || "", /Conectar por autorização/);
  const r = resumoMetaDaConta({ contaAtiva: true, estadosDosProjetos: [], validadeDesconhecida: true });
  assert.notEqual(r.rotulo, "Conectado");
  assert.equal(r.tom, "aviso");
  // com validade conhecida nada muda
  assert.equal(resumoMetaDaConta({ contaAtiva: true, estadosDosProjetos: [] }).rotulo, "Conectado");
});

test("o roteador nao engole erro de banco da conta com .catch(() => null)", () => {
  const src = readFileSync(new URL("../_core/connectionsRouter.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /resolverIntegracaoMeta\(\{ userId: ctx\.user!\.id \}\)\.catch\(\(\) => null\)/);
  assert.match(src, /leituraFalhou/);
});

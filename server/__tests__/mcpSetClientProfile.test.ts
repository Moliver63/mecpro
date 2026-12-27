import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { salvarPerfilPeloMcp, normalizarSite } from "../mcpPerfil";
import { ErroDePerfil } from "../../shared/profileValidation";

const projeto = { id: 5, userId: 1, name: "Loja" };
const deps = (over: any = {}) => ({ getProjectById: async () => projeto, upsertClientProfile: async () => {}, ...over });
const input = { projectId: 5, companyName: "Loja", niche: "moda", productService: "roupas", websiteUrl: "loja.com.br" };

test("perfil invalido (ErroDePerfil) volta como erro com a mensagem amigavel, sem erro cru", async () => {
  const r = await salvarPerfilPeloMcp(deps({ upsertClientProfile: async () => { throw new ErroDePerfil("companyName", "Informe o nome da empresa."); } }), 1, input);
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /Perfil não salvo: Informe o nome da empresa\./);
});

test("erro inesperado continua subindo (nao e engolido como erro de perfil)", async () => {
  await assert.rejects(() => salvarPerfilPeloMcp(deps({ upsertClientProfile: async () => { throw new Error("boom"); } }), 1, input), /boom/);
});

test("dono diferente: recusa sem gravar; dono certo: grava com site normalizado", async () => {
  let gravou: any = null as any;
  const d = deps({ upsertClientProfile: async (x: any) => { gravou = x; } });
  const outro = await salvarPerfilPeloMcp(d, 2, input);
  assert.equal(outro.isError, true); assert.equal(gravou, null);
  const ok = await salvarPerfilPeloMcp(d, 1, input);
  assert.equal(ok.isError, undefined);
  assert.equal((gravou as any).websiteUrl, "https://loja.com.br");
  assert.match(ok.content[0].text, /Perfil do cliente salvo para o projeto 5 \(Loja\)/);
});

test("normalizarSite", () => {
  assert.equal(normalizarSite("http://a.com"), "https://a.com");
  assert.equal(normalizarSite(""), undefined);
});

test("a tool do MCP usa o corpo testado", () => {
  const src = readFileSync(new URL("../mcpServer.ts", import.meta.url), "utf8");
  assert.match(src, /return salvarPerfilPeloMcp\(db as any, userId, input\);/);
});

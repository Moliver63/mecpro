import test, { before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contextoDosProjetos, promptComContexto, MAX_PROJETOS_NO_CONTEXTO, MAX_CARACTERES_DO_CONTEXTO } from "../chatContextoDaConta";
let configGeminiChat: typeof import("../chat").configGeminiChat;
before(async () => {
  process.env.DATABASE_URL ??= "postgres://localhost:5432/mecpro_test";
  process.env.JWT_SECRET ??= "chat-contexto-test-secret-0123456789";
  process.env.SESSION_SECRET ??= "chat-contexto-test-secret-0123456789";
  ({ configGeminiChat } = await import("../chat"));
});

test("conta sem projetos nao gera contexto", () => {
  assert.equal(contextoDosProjetos([], []), "");
});

test("projeto com perfil traz os dados e manda nao repetir perguntas", () => {
  const c = contextoDosProjetos(
    [{ id: 130, name: "Projeto Teste" }],
    [{ projectId: 130, companyName: "Acme", niche: "imoveis", productService: "Apartamento 3 suites", monthlyBudget: 1500, websiteUrl: "https://acme.example" }],
  );
  assert.match(c, /projeto 130 "Projeto Teste"/);
  assert.match(c, /empresa: Acme/);
  assert.match(c, /orcamento mensal: R\$ 1500/);
  assert.match(c, /NAO pergunte de novo/);
  assert.match(c, /nunca diga que nao ha projetos/);
});

test("projeto sem perfil e dito como tal, sem inventar campos", () => {
  const c = contextoDosProjetos([{ id: 1, name: "X" }], []);
  assert.match(c, /perfil ainda nao preenchido/);
  assert.doesNotMatch(c, /empresa:/);
});

test("limites: no maximo 8 projetos, campos cortados e texto total limitado, sem quebra de linha vinda do perfil", () => {
  const projetos = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, name: `P${i + 1}` }));
  const perfis = projetos.map((p) => ({ projectId: p.id, productService: "a\nb ".repeat(500) }));
  const c = contextoDosProjetos(projetos, perfis);
  assert.equal((c.match(/^- projeto /gm) || []).length, MAX_PROJETOS_NO_CONTEXTO);
  assert.ok(c.length <= MAX_CARACTERES_DO_CONTEXTO + 20);
  assert.equal(c.split("\n").filter((l) => l.startsWith("- projeto")).every((l) => !l.includes("\n")), true);
});

test("prompt do turno: contexto entra no Gemini e nos dois provedores OpenAI-compativeis", () => {
  assert.equal(promptComContexto("BASE", ""), "BASE");
  assert.equal(promptComContexto("BASE", "CTX"), "BASE\n\nCTX");
  const { config } = configGeminiChat("media", "CTX-DA-CONTA");
  assert.match(String(config.systemInstruction), /CTX-DA-CONTA$/);
  const src = readFileSync("server/chat.ts", "utf8");
  assert.equal((src.match(/promptComContexto\(SYSTEM_PROMPT, projectTurn\.getStore\(\)\?\.contexto\)/g) || []).length, 2);
  assert.match(src, /loja\.contexto = contextoDosProjetos/);
});

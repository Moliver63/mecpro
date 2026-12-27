import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { OwnershipStore } from "../ownership";

// Rota REAL do tRPC (appRouter.createCaller), sem banco: o contexto injeta uma loja de dono em memoria.
// Usuario A (id 10) tem o projeto 1 e a campanha 100. Usuario B (id 20) tem o projeto 2 e a campanha 200.
// Antes de plano, perfil ou IA, projeto de outro cliente tem de dar NOT_FOUND.

process.env.DATABASE_URL ||= "postgres://teste:teste@127.0.0.1:1/teste"; // inalcancavel de proposito
process.env.JWT_SECRET ||= "segredo-so-de-teste-0123456789abcdef0123456789";
process.env.SESSION_SECRET ||= "sessao-so-de-teste-0123456789abcdef0123456789";

const A = { id: 10, role: "user" };
const ADMIN = { id: 99, role: "superadmin" };

const loja: OwnershipStore = {
  async getProjectById(id) { return ({ 1: { id: 1, userId: 10 }, 2: { id: 2, userId: 20 } } as any)[id] ?? null; },
  async getCampaignById(id) { return ({ 100: { id: 100, projectId: 1 }, 200: { id: 200, projectId: 2 } } as any)[id] ?? null; },
};

let appRouter: any;
before(async () => { ({ appRouter } = await import("../_core/router")); });

const chamar = (user: any) => appRouter.createCaller({ req: {}, res: {}, user, sessionIat: null, lojaDeDono: loja });
const ENTRADA_GERAR = (projectId: number) => ({ projectId, name: "Teste", objective: "leads", platform: "meta", budget: 50, duration: 7 });

async function codigo(p: Promise<unknown>): Promise<{ code: string; message: string } | null> {
  try { await p; return null; } catch (e: any) { return { code: String(e?.code ?? "ERRO"), message: String(e?.message ?? "") }; }
}

test("campaigns.generate: usuario A com projeto do usuario B recebe NOT_FOUND", async () => {
  const r = await codigo(chamar(A).campaigns.generate(ENTRADA_GERAR(2)));
  assert.equal(r?.code, "NOT_FOUND");
  assert.equal(r?.message, "Projeto não encontrado.");
});

test("campaigns.generate: projeto inexistente da a mesma resposta (nao revela existencia)", async () => {
  const alheio = await codigo(chamar(A).campaigns.generate(ENTRADA_GERAR(2)));
  const inexistente = await codigo(chamar(A).campaigns.generate(ENTRADA_GERAR(999)));
  assert.deepEqual(alheio, inexistente);
});

test("campaigns.generate: o dono passa da checagem (falha depois, so porque o banco do teste e inalcancavel)", async () => {
  const r = await codigo(chamar(A).campaigns.generate(ENTRADA_GERAR(1)));
  assert.notEqual(r?.code, "NOT_FOUND", "o proprio projeto nao pode ser recusado como alheio");
  assert.notEqual(r?.message, "Projeto não encontrado.");
});

test("campaigns.generate: admin passa da checagem de dono; sem login e UNAUTHORIZED", async () => {
  const admin = await codigo(chamar(ADMIN).campaigns.generate(ENTRADA_GERAR(2)));
  assert.notEqual(admin?.message, "Projeto não encontrado.");
  const anonimo = await codigo(chamar(null).campaigns.generate(ENTRADA_GERAR(1)));
  assert.equal(anonimo?.code, "UNAUTHORIZED");
});

test("rotas que so contam com o middleware: projeto de outro cliente da NOT_FOUND antes de tocar o banco", async () => {
  const casos: Array<[string, () => Promise<unknown>]> = [
    ["clientProfile.get", () => chamar(A).clientProfile.get({ projectId: 2 })],
    ["competitors.list", () => chamar(A).competitors.list({ projectId: 2 })],
    ["campaigns.list", () => chamar(A).campaigns.list({ projectId: 2 })],
  ];
  for (const [nome, chamada] of casos) {
    const r = await codigo(chamada());
    assert.equal(r?.code, "NOT_FOUND", `${nome} aceitou projeto de outro cliente`);
  }
});

test("rotas com projeto proprio e campanha de outro projeto: NOT_FOUND", async () => {
  // campanha 200 e do projeto 2; usar com o projeto 1 (perfil do cliente A) tambem recusa.
  const r = await codigo(chamar(A).clientProfile.get({ projectId: 1, campaignId: 200 } as any));
  assert.equal(r?.code, "NOT_FOUND");
});

test("o corpo do campaigns.generate confere o dono ANTES de plano, perfil e IA", () => {
  const fonte = readFileSync(new URL("../_core/router.ts", import.meta.url), "utf8");
  const ini = fonte.indexOf("  generate: protectedProcedure\n    .input(z.object({\n      projectId:       z.number(),\n      name:");
  assert.ok(ini > 0, "campaigns.generate nao encontrado");
  const corpo = fonte.slice(ini, ini + 9000);
  const dono = corpo.indexOf("assertProjectOwner(");
  for (const depois of ["checkPlanLimit(", "getClientProfile(", "const { generateCampaign }"]) {
    const pos = corpo.indexOf(depois);
    assert.ok(dono > 0 && pos > 0 && dono < pos, `assertProjectOwner deve vir antes de ${depois}`);
  }
});

test("nenhuma rota publica recebe projectId, campaignId ou competitorId numerico", () => {
  const achados: string[] = [];
  for (const arq of ["router.ts", "connectionsRouter.ts", "salesRouter.ts", "vslRouter.ts", "fineTuningRouter.ts", "affiliatesRouter.ts"]) {
    const fonte = readFileSync(new URL(`../_core/${arq}`, import.meta.url), "utf8");
    const blocos = fonte.split(/\n(?=\s{2,4}[A-Za-z0-9_]+:\s*\w*Procedure\b)/);
    for (const b of blocos) {
      const m = b.match(/^\s{2,4}([A-Za-z0-9_]+):\s*(\w*Procedure)\b/);
      if (!m || m[2] !== "publicProcedure") continue;
      if (/\b(projectId|campaignId|competitorId)\s*:\s*z\.number/.test(b.slice(0, 1500))) achados.push(`${arq}: ${m[1]}`);
    }
  }
  assert.deepEqual(achados, []);
});

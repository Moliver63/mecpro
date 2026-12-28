import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { AVATAR_PADRAO } from "../avatarConfig";

const raiz = join(process.cwd(), "client");
const ler = (p: string) => readFileSync(join(raiz, p), "utf8");

test("o super-heroi antigo saiu do projeto e o assistente usa a configuracao do avatar", () => {
  assert.equal(existsSync(join(raiz, "public/mecproai-assistant.jpg")), false);
  for (const f of ["src/hooks/useCampaignChat.ts", "src/components/shared/ChatConversationView.tsx", "src/components/shared/CampaignChat.tsx"]) {
    assert.ok(!ler(f).includes("mecproai-assistant"), `${f} ainda cita a imagem antiga`);
  }
  assert.ok(!ler("src/components/shared/ChatConversationView.tsx").includes("Personagem guia"));
  assert.match(ler("src/hooks/useCampaignChat.ts"), /ASSISTANT_IMAGE = AVATAR_PADRAO\.imagem/);
  assert.ok(existsSync(join(raiz, "public", AVATAR_PADRAO.imagem)), "imagem do avatar padrao precisa existir");
});

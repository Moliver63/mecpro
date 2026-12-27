import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Guarda: arquivo rastreado nao pode conter string de conexao com senha, chave de API ou chave privada.
// Nao imprime valores: falha so com o nome do arquivo e o tipo.
const PADROES: Array<[string, RegExp]> = [
  ["string de conexao com senha", /postgres(?:ql)?:\/\/[^:/@\s"'<>]+:(?!<senha>|senha|SENHA|PASSWORD|password|pass@|\$|\{|USER:)[^@\s"'<>]{4,}@(?!HOST)[^\s"'<>]+/],
  ["chave Google", /AIza[0-9A-Za-z_-]{35}/],
  ["token GitHub", /gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,}/],
  ["chave sk-", /\bsk-[A-Za-z0-9_-]{32,}/],
  ["chave privada", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["chave AWS", /AKIA[0-9A-Z]{16}/],
];

test("nenhum arquivo rastreado tem segredo literal (sem imprimir valores)", () => {
  const arquivos = execFileSync("git", ["ls-files"], { cwd: new URL("../..", import.meta.url).pathname, encoding: "utf8" })
    .split("\n").filter((f) => f && !/(\.lock|lock\.json|lock\.yaml|\.svg|\.png|\.jpg|\.jpeg|\.gif|\.webp|\.ico|\.woff2?|\.mp4|\.pdf|__tests__\/segredosNoRepo\.test\.ts)$/.test(f));
  const achados: string[] = [];
  for (const f of arquivos) {
    let t = "";
    try { t = readFileSync(new URL(`../../${f}`, import.meta.url), "utf8"); } catch { continue; }
    for (const [nome, re] of PADROES) if (re.test(t)) achados.push(`${f}: ${nome}`);
  }
  assert.deepEqual(achados, []);
});

test("chave.txt nao existe no repositorio e esta no .gitignore", () => {
  const ls = execFileSync("git", ["ls-files"], { cwd: new URL("../..", import.meta.url).pathname, encoding: "utf8" });
  assert.doesNotMatch(ls, /(^|\n)chave[^\n]*\.txt(\n|$)/);
  assert.match(readFileSync(new URL("../../.gitignore", import.meta.url), "utf8"), /^chave\.txt$/m);
});

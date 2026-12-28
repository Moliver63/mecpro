/**
 * Perfil do cliente (Modulo 1): nome da empresa obrigatorio em TODO caminho de gravacao e antes de gerar (P0-3, 27/12/2026).
 * O banco recusa client_profiles.companyName nulo; o usuario nunca deve ver esse erro cru.
 */
export const MENSAGEM_NOME_DA_EMPRESA = "Informe o nome da empresa no Perfil (Módulo 1) para continuar.";
export const MENSAGEM_PERFIL_PARA_GERAR = "Falta o nome da empresa no Perfil (Módulo 1). Abra o Perfil, preencha e gere de novo.";

export function nomeDaEmpresaValido(nome: unknown): string | null {
  if (typeof nome !== "string") return null;
  const t = nome.replace(/\s+/g, " ").trim();
  return t.length >= 2 ? t : null;
}

export class ErroDePerfil extends Error {
  constructor(public campo: string, mensagem: string) { super(mensagem); }
}

const ROTULOS: Record<string, string> = {
  companyName: "nome da empresa", niche: "nicho", productService: "produto ou serviço", projectId: "projeto",
};

/** "null value in column X of relation Y violates not-null constraint" vira texto de gente; outro erro devolve null. */
export function traduzirErroDeBancoDoPerfil(erro: unknown): string | null {
  const t = String((erro as { message?: string })?.message ?? erro ?? "");
  const m = /null value in column "?([A-Za-z_]+)"? (?:of relation "?([a-z_]+)"? )?violates not-null constraint/i.exec(t);
  if (!m) return null;
  const campo = ROTULOS[m[1]] ?? "um campo obrigatório";
  return m[2] === "client_profiles" || ROTULOS[m[1]]
    ? `Falta preencher ${campo === "um campo obrigatório" ? campo : `o ${campo}`} no Perfil (Módulo 1). Preencha e tente de novo.`
    : "Falta preencher um campo obrigatório. Revise os dados e tente de novo.";
}

/** Aplica a regra de gravacao do perfil. `existente` e o perfil ja salvo (ou null). Devolve o nome a gravar ou lanca ErroDePerfil. */
export function nomeParaGravar(entrada: { companyName?: unknown }, existente: { companyName?: string | null } | null): string | undefined {
  const novo = nomeDaEmpresaValido(entrada.companyName);
  if (novo) return novo;
  const atual = nomeDaEmpresaValido(existente?.companyName);
  if (existente && entrada.companyName === undefined) return undefined; // atualizacao parcial: nao mexe
  if (existente && atual) return atual; // veio vazio, mas ja ha nome: mantem, nunca apaga
  throw new ErroDePerfil("companyName", MENSAGEM_NOME_DA_EMPRESA);
}

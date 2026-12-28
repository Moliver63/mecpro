/**
 * Nome da empresa para CRIAR um perfil de cliente a partir do chat.
 * `client_profiles.companyName` e NOT NULL; criar o perfil so com contato
 * confirmado estourava erro de banco no meio da geracao. Ordem: nome ja
 * gravado no perfil, nome do projeto informado, nome do projeto no banco.
 * Sem nenhum, devolve null e quem chama pergunta ao usuario (nunca inventa).
 */
export const PERGUNTA_NOME_DA_EMPRESA = "Antes de gerar, qual e o nome da empresa ou do negocio? Ainda nao ha nome no projeto nem no perfil do cliente.";

export function resolverNomeDaEmpresa(fontes: { perfil?: any; projectName?: unknown; projetoNoBanco?: any }): string | null {
  const candidatos = [fontes.perfil?.companyName, fontes.projectName, fontes.projetoNoBanco?.name];
  for (const c of candidatos) {
    if (typeof c === "string" && c.trim()) return c.trim();
  }
  return null;
}

/**
 * Conta que entrou pelo Google nasce com passwordHash vazio (server/db.ts, findOrCreateUserByProvider).
 * Para ela "Alterar senha" (que exige a senha atual) nunca funcionou. Aqui ficam as regras de quem pode
 * DEFINIR uma senha pela primeira vez dentro da conta, sem pedir a atual. A sessao ja prova quem e o dono.
 * P0-1, 27/12/2026.
 */
export function contaTemSenha(user: { passwordHash?: string | null } | null | undefined): boolean {
  return !!user?.passwordHash && user.passwordHash.length > 0;
}

export const SENHA_MIN = 8;
export const ERRO_JA_TEM_SENHA = "Esta conta já tem senha. Use Alterar senha, informando a senha atual.";
export const ERRO_SENHA_CURTA = `A senha deve ter no mínimo ${SENHA_MIN} caracteres.`;

/** Devolve a mensagem de erro ou null quando pode definir. */
export function validarDefinirSenhaInicial(user: { passwordHash?: string | null } | null | undefined, nova: string): string | null {
  if (contaTemSenha(user)) return ERRO_JA_TEM_SENHA;
  if (typeof nova !== "string" || nova.length < SENHA_MIN) return ERRO_SENHA_CURTA;
  return null;
}

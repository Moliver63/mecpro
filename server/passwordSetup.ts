/**
 * Conta que entrou pelo Google nasce com passwordHash vazio (server/db.ts, findOrCreateUserByProvider).
 * Para ela "Alterar senha" (que exige a senha atual) nunca funcionou. Aqui ficam as regras de quem pode
 * DEFINIR uma senha pela primeira vez dentro da conta, sem pedir a atual.
 *
 * Como nao ha senha para provar a posse, a prova e um login recente: a sessao precisa ter no maximo
 * 10 minutos (claim `iat` do JWT). Sessao mais antiga, ou sem `iat`, pede para entrar de novo pelo Google.
 * Depois de definir, o dono recebe um e-mail com data e hora. P0-1, 27/12/2026.
 */
export function contaTemSenha(user: { passwordHash?: string | null } | null | undefined): boolean {
  return !!user?.passwordHash && user.passwordHash.length > 0;
}

/** Mesma regra do cadastro (auth.register usa esta constante). */
export const SENHA_MIN = 8;
export const JANELA_LOGIN_RECENTE_S = 10 * 60;
export const ERRO_JA_TEM_SENHA = "Esta conta já tem senha. Use Alterar senha, informando a senha atual.";
export const ERRO_SENHA_CURTA = `A senha deve ter no mínimo ${SENHA_MIN} caracteres.`;
export const ERRO_SESSAO_ANTIGA = "Por segurança, entre de novo pelo Google e defina a senha em até 10 minutos.";

/** `iatSegundos` vem do JWT da sessao. Ausente ou fora da janela (ou no futuro) conta como antiga. */
export function loginRecente(iatSegundos: number | null | undefined, agoraMs: number = Date.now()): boolean {
  if (typeof iatSegundos !== "number" || !Number.isFinite(iatSegundos)) return false;
  const idade = agoraMs / 1000 - iatSegundos;
  return idade >= -60 && idade <= JANELA_LOGIN_RECENTE_S;
}

/** Devolve a mensagem de erro ou null quando pode definir. */
export function validarDefinirSenhaInicial(
  user: { passwordHash?: string | null } | null | undefined,
  nova: string,
  iatSegundos: number | null | undefined,
  agoraMs: number = Date.now(),
): string | null {
  if (contaTemSenha(user)) return ERRO_JA_TEM_SENHA;
  if (!loginRecente(iatSegundos, agoraMs)) return ERRO_SESSAO_ANTIGA;
  if (typeof nova !== "string" || nova.length < SENHA_MIN) return ERRO_SENHA_CURTA;
  return null;
}

/** "27/12/2026 às 18:55" no horario de Brasilia. */
export function dataHoraBR(d: Date): string {
  const f = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} às ${p.hour}:${p.minute}`;
}

export interface InfoAvisoSenha { sessoesEncerradas: boolean; tokensOAuthRevogados: number | null; chavesAtivas: number | null }

export class ErroDefinirSenha extends Error {}

export interface DepsDefinirSenha {
  gravar: (hash: string) => Promise<boolean>; // false se a conta ganhou senha no meio
  gerarHash: (senha: string) => Promise<string>;
  enviarEmail: (para: { email: string; nome: string }, quando: Date, info: InfoAvisoSenha) => Promise<unknown>;
  /** Encerra as outras sessoes do usuario e reemite a atual. Devolve true se encerrou. Falha -> false (senha segue definida). */
  encerrarOutrasSessoes?: () => Promise<boolean>;
  /** Revoga os tokens OAuth/MCP do usuario. Devolve quantos revogou; lancar = falha (senha segue definida). */
  revogarTokensOAuth?: () => Promise<number>;
  /** Quantas chaves de API ativas o usuario tem (as chaves NAO sao tocadas). null = nao deu para contar. */
  contarChavesAtivas?: () => Promise<number | null>;
  registrar?: (nivel: "info" | "warn", msg: string) => void;
  agora?: () => number;
}

/**
 * Valida, grava e avisa o dono por e-mail. O e-mail e dito "em melhor esforco": se falhar, a senha
 * continua definida (a conta e do dono) e a falha vai para o log, nunca para a tela com detalhes.
 */
export async function definirSenhaInicial(
  user: { email: string; name?: string | null; passwordHash?: string | null },
  nova: string,
  iatSegundos: number | null | undefined,
  deps: DepsDefinirSenha,
): Promise<{ emailEnviado: boolean; sessoesEncerradas: boolean; tokensOAuthRevogados: number | null }> {
  const agoraMs = (deps.agora ?? Date.now)();
  const erro = validarDefinirSenhaInicial(user, nova, iatSegundos, agoraMs);
  if (erro) throw new ErroDefinirSenha(erro);
  const ok = await deps.gravar(await deps.gerarHash(nova));
  if (!ok) throw new ErroDefinirSenha(ERRO_JA_TEM_SENHA);
  // Antes do e-mail: o texto so diz "outras sessoes encerradas" se isso de fato aconteceu.
  let sessoesEncerradas = false;
  try {
    sessoesEncerradas = (await deps.encerrarOutrasSessoes?.()) ?? false;
  } catch (e: any) {
    deps.registrar?.("warn", `Outras sessoes nao encerradas: ${String(e?.message || "").slice(0, 120)}`);
  }
  // Tokens OAuth/MCP caem junto com as sessoes. null = nao conseguimos revogar (o e-mail nao afirma nada).
  let tokensOAuthRevogados: number | null = null;
  try {
    tokensOAuthRevogados = deps.revogarTokensOAuth ? await deps.revogarTokensOAuth() : null;
  } catch (e: any) {
    deps.registrar?.("warn", `Tokens OAuth/MCP nao revogados: ${String(e?.message || "").slice(0, 120)}`);
  }
  let chavesAtivas: number | null = null;
  try { chavesAtivas = deps.contarChavesAtivas ? await deps.contarChavesAtivas() : null; } catch { /* e-mail omite a contagem */ }
  let emailEnviado = false;
  try {
    await deps.enviarEmail({ email: user.email, nome: user.name ?? "" }, new Date(agoraMs), { sessoesEncerradas, tokensOAuthRevogados, chavesAtivas });
    emailEnviado = true;
  } catch (e: any) {
    deps.registrar?.("warn", `Aviso de senha definida nao enviado: ${String(e?.message || "").slice(0, 120)}`);
  }
  return { emailEnviado, sessoesEncerradas, tokensOAuthRevogados };
}

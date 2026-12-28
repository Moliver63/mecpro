// A plataforma e escolhida uma vez (passo 3) e todo o fluxo le dela: resumo, Match,
// destino, checklist, tracking e banner final. Nada no caminho pode troca-la por conta propria:
// o Match so SUGERE outra plataforma, quem decide e o usuario.

export type PlataformaDoFluxo = "meta" | "google" | "tiktok" | "both" | "all";

const VALIDAS: PlataformaDoFluxo[] = ["meta", "google", "tiktok", "both", "all"];

export function plataformaValida(p: unknown): p is PlataformaDoFluxo {
  return typeof p === "string" && (VALIDAS as string[]).includes(p);
}

/** Depois do Match, a plataforma continua sendo a que o usuario escolheu. */
export function plataformaAposMatch(escolhida: string, _resultado?: unknown): string {
  return escolhida;
}

/** O Match so vale para a combinacao que foi calculada. Mudou algo, o resultado antigo sai de cena. */
export function chaveDoMatch(f: { objective?: string; platform?: string; budget?: number; duration?: number }): string {
  return [f.objective ?? "", f.platform ?? "", Number(f.budget) || 0, Number(f.duration) || 0].join("|");
}

/** Texto curto quando o Match prefere outra plataforma: sugestao, sem trocar nada. */
export function sugestaoDeTroca(
  escolhida: string,
  resultado: { recommended?: { platform?: string; label?: string; score?: number }; melhorOpcao?: { platform?: string; label?: string; score?: number } } | null | undefined,
): string | null {
  const melhor = resultado?.melhorOpcao;
  const atual = resultado?.recommended;
  if (!melhor || !atual || melhor.platform === escolhida) return null;
  if ((melhor.score ?? 0) - (atual.score ?? 0) <= 10) return null;
  return `O Match vê mais encaixe em ${melhor.label ?? melhor.platform} (${melhor.score}/100 contra ${atual.score}/100). Sua escolha continua valendo.`;
}

/**
 * Orcamento que o Passo 1 do construtor pre-seleciona (auditoria 28/12, projeto 130: o perfil dizia R$ 1.500 e o
 * assistente marcava R$ 3.000, o padrao do segmento). Regra: o orcamento do PERFIL do projeto vale primeiro;
 * o padrao do segmento so entra quando o perfil nao tem orcamento valido.
 */
export const ORCAMENTO_MIN = 300;
export const ORCAMENTO_MAX = 15000; // limites do controle deslizante do construtor

export function orcamentoDoPerfil(perfil: unknown): number | null {
  const bruto = (perfil as any)?.monthlyBudget;
  const n = typeof bruto === "number" ? bruto : Number(String(bruto ?? "").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n >= ORCAMENTO_MIN && n <= ORCAMENTO_MAX ? Math.round(n) : null;
}

export function orcamentoInicial(perfil: unknown, padraoDoSegmento: number, atual?: number): { valor: number; origem: "perfil" | "segmento" } {
  const doPerfil = orcamentoDoPerfil(perfil);
  if (doPerfil != null) return { valor: doPerfil, origem: "perfil" };
  return { valor: padraoDoSegmento, origem: "segmento" };
}

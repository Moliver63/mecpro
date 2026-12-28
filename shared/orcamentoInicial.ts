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

/** O que o usuario ja decidiu com as proprias maos: nada que o segmento ou o perfil carregue depois pode desfazer. */
export interface EscolhasDoUsuario { orcamento?: boolean; plataforma?: boolean }

/**
 * Valores que o segmento aplica ao formulario. Perfil primeiro no orcamento; plataforma e orcamento escolhidos pelo
 * usuario nao sao trocados (clicar em outro segmento no passo 1 voltava a plataforma para Meta e o orcamento para o
 * padrao do segmento; lote TikTok 840, itens 1 e 7).
 */
export function valoresDoSegmento(
  atual: { platform: string; budget: number },
  padrao: { objective: string; platform: string; budget: number; duration: number },
  perfil: unknown,
  escolhas: EscolhasDoUsuario = {},
): { objective: string; platform: string; budget: number; duration: number } {
  return {
    objective: padrao.objective,
    duration: padrao.duration,
    platform: escolhas.plataforma ? atual.platform : padrao.platform,
    budget: escolhas.orcamento ? atual.budget : orcamentoInicial(perfil, padrao.budget).valor,
  };
}

/** Orcamento a mostrar no cartao do segmento: o que sera de fato pre-selecionado, nao o padrao do segmento. */
export function orcamentoDoCartaoDoSegmento(perfil: unknown, padraoDoSegmento: number, atual: number, escolhas: EscolhasDoUsuario = {}): { valor: number; origem: "perfil" | "segmento" | "escolha" } {
  if (escolhas.orcamento) return { valor: atual, origem: "escolha" };
  return orcamentoInicial(perfil, padraoDoSegmento);
}

/**
 * Preco so vale se vier do perfil (teste pos-deploy 28/12, campanha 839, card 3: "a partir de R$ 850.000" saiu no
 * anuncio, mas o perfil do projeto 130 nao tem preco; o valor tinha entrado so no texto livre `extraContext` da
 * chamada MCP e o Fact Guard o tratou como "confirmado pelo briefing atual").
 *
 * Aqui o texto livre que chega de fora (MCP) e limpo ANTES de virar fato: todo valor em dinheiro que o perfil nao
 * contem sai do texto. Sem preco confirmado, o Fact Guard continua barrando qualquer preco que a IA invente.
 * Generico: vale para qualquer segmento. Funcoes puras.
 */

const NUM = String.raw`\d{1,3}(?:\.\d{3})+|\d+`;
// "R$ 850.000", "R$ 1.500,00", "850 mil reais", "1,5 milhao", "300 reais"
const DINHEIRO = new RegExp(
  String.raw`(?:R\$\s*(${NUM})(?:,(\d{1,2}))?(?:\s*(mil|milh(?:ão|ao|ões|oes)|mi|k)\b)?|(${NUM})(?:,(\d{1,2}))?\s*(mil|milh(?:ão|ao|ões|oes))?\s*(?:de\s+)?reais)`,
  "gi",
);
const LIGACAO = String.raw`(?:a\s+partir\s+de|por\s+apenas|apenas|somente|desde|por|de|valor(?:es)?\s+(?:de|a\s+partir\s+de)|pre[cç]o\s+(?:de|a\s+partir\s+de)?)\s*:?\s*`;

function valor(inteiro: string, centavos: string | undefined, escala: string | undefined): number {
  const base = parseFloat(inteiro.replace(/\./g, "")) + (centavos ? parseFloat(`0.${centavos}`) : 0);
  const e = (escala || "").toLowerCase();
  if (e === "mil" || e === "k") return base * 1000;
  if (e.startsWith("milh") || e === "mi") return base * 1_000_000;
  return base;
}

/** Todos os valores em dinheiro do texto, como numeros em reais. */
export function valoresEmDinheiro(texto: unknown): number[] {
  const t = String(texto ?? "");
  const out: number[] = [];
  for (const m of t.matchAll(DINHEIRO)) out.push(valor(m[1] ?? m[4], m[2] ?? m[5], m[3] ?? m[6]));
  return out;
}

/** Texto do perfil que pode confirmar preco: todos os campos de texto e numero do perfil. */
export function textoDoPerfil(perfil: unknown): string {
  if (!perfil || typeof perfil !== "object") return "";
  return Object.values(perfil as Record<string, unknown>)
    .filter((v) => typeof v === "string" || typeof v === "number")
    .map(String).join(" . ");
}

/**
 * Remove do `texto` livre os valores em dinheiro que o perfil nao tem. Devolve o texto limpo e os valores removidos
 * (para o aviso ao chamador). Valor que consta no perfil fica.
 */
export function removerPrecosForaDoPerfil(texto: string, perfil: unknown): { texto: string; removidos: string[] } {
  const doPerfil = new Set(valoresEmDinheiro(textoDoPerfil(perfil)).map((v) => Math.round(v * 100)));
  const removidos: string[] = [];
  const re = new RegExp(String.raw`(?:${LIGACAO})?(?:${DINHEIRO.source})`, "gi");
  const limpo = String(texto ?? "").replace(re, (trecho, ...grupos) => {
    const g = grupos.slice(0, 6) as string[];
    const v = valor(g[0] ?? g[3], g[1] ?? g[4], g[2] ?? g[5]);
    if (doPerfil.has(Math.round(v * 100))) return trecho;
    removidos.push(trecho.trim().replace(/^[\s:]+/, ""));
    return "";
  })
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([.;,])\s*(?:[.;,]\s*)+/g, "$1 ")
    .replace(/^[\s.;,:-]+|[\s,;:-]+$/g, "")
    .trim();
  return { texto: limpo, removidos };
}

/** Nota para o chamador da MCP quando algum preco do texto livre foi descartado. Vazia sem remocao. */
export function notaDePrecoRemovido(removidos: string[]): string {
  if (!removidos.length) return "";
  const lista = [...new Set(removidos)].slice(0, 5).join("; ");
  return ` Preço informado no contexto e não usado, porque não consta do perfil do projeto: ${lista}. Para usar um preço, cadastre-o no perfil (set_client_profile) e gere de novo.`;
}

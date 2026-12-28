/**
 * Valores em reais para a tela e para o assistente (P1-4, 27/12).
 * Antes saia "R$ 1,9 milho" (palavra cortada). Aqui: formato unico e um corretor para o texto que o modelo escreve.
 */
const num = (n: number, casas = 2) => n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: casas });

/** 1900 -> "R$ 1.900"; 49.9 -> "R$ 49,90"; 1.900.000 -> "R$ 1,9 milhão" (singular abaixo de 2); 2.000.000 -> "R$ 2 milhões". */
export function formatarReais(valor: number): string {
  if (!Number.isFinite(valor)) return "";
  const n = Math.abs(valor), sinal = valor < 0 ? "-" : "";
  if (n >= 1_000_000) {
    const m = Math.round((n / 1_000_000) * 100) / 100;
    return `${sinal}R$ ${num(m)} ${m < 2 ? "milhão" : "milhões"}`;
  }
  const inteiro = Number.isInteger(n);
  return `${sinal}R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: inteiro ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** "1,9" -> 1.9 ; "1.900" -> 1900 ; "2" -> 2 (null se nao for numero). */
function lerNumeroBR(s: string): number | null {
  const t = s.trim();
  let v: string;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) v = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d+,\d+$/.test(t)) v = t.replace(",", ".");
  else if (/^\d+$/.test(t)) v = t;
  else return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Corrige "milho"/"milhao"/"milhoes" depois de um valor em reais para a palavra certa no singular/plural.
 * So mexe quando ha numero antes ("R$ 1,9 milho", "1,9 milho de reais"); "milho" sozinho (o cereal) nao muda.
 */
export function corrigirValoresNaResposta(texto: string): string {
  return String(texto ?? "").replace(
    /((?:R\$\s*)?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?)(\s+)(milh(?:ões|oes|ão|ao|õe|o))(?![\p{L}])/giu,
    (todo, valor: string, esp: string) => {
      const n = lerNumeroBR(valor.replace(/^R\$\s*/i, ""));
      if (n == null) return todo;
      return `${valor}${esp}${n >= 2 ? "milhões" : "milhão"}`;
    },
  );
}

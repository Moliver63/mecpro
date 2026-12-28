/**
 * A analise estrategica do Match chega do modelo e as vezes vem como JSON (objeto/lista) ou com cercas de codigo.
 * Na tela ela e texto corrido: JSON vira frases rotuladas; o que nao der para ler vira null (quem chama usa o texto local).
 */

const ROTULOS: Record<string, string> = {
  analise: "Análise", analysis: "Análise", resumo: "Resumo", summary: "Resumo",
  plataforma: "Plataforma", platform: "Plataforma", motivo: "Motivo", reason: "Motivo", reasoning: "Motivo",
  angulo: "Ângulo criativo", angle: "Ângulo criativo", creative_angle: "Ângulo criativo", anguloCriativo: "Ângulo criativo",
  dica: "Dica", tip: "Dica", dica_pratica: "Dica", dicaPratica: "Dica", otimizacao: "Otimização", optimization: "Otimização",
  porque: "Por quê", por_que: "Por quê", why: "Por quê", recomendacao: "Recomendação", recommendation: "Recomendação",
};

function rotulo(chave: string): string {
  if (ROTULOS[chave]) return ROTULOS[chave];
  const limpo = chave.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  return limpo ? limpo.charAt(0).toUpperCase() + limpo.slice(1) : "";
}

function achatar(valor: unknown, chave: string, saida: string[], nivel = 0): void {
  if (valor == null || nivel > 3) return;
  if (typeof valor === "string") {
    const t = valor.trim();
    if (t) saida.push(chave && !/^\d+$/.test(chave) ? `${rotulo(chave)}: ${t}` : t);
  } else if (typeof valor === "number" || typeof valor === "boolean") {
    if (chave && !/^\d+$/.test(chave)) saida.push(`${rotulo(chave)}: ${String(valor)}`);
  } else if (Array.isArray(valor)) {
    const textos = valor.filter((v) => typeof v === "string" && v.trim()).map((v) => (v as string).trim());
    if (textos.length === valor.length && textos.length > 0 && chave) saida.push(`${rotulo(chave)}: ${textos.join("; ")}`);
    else valor.forEach((v, i) => achatar(v, chave ? chave : String(i), saida, nivel + 1));
  } else if (typeof valor === "object") {
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) achatar(v, k, saida, nivel + 1);
  }
}

/** True quando o texto parece JSON (objeto ou lista), com ou sem cerca de codigo. */
export function pareceJsonBruto(texto: unknown): boolean {
  const t = semCercas(String(texto ?? ""));
  return /^[\[{]\s*["\[{\d\]}]/.test(t);
}

function semCercas(t: string): string {
  return t.replace(/^\s*```[a-zA-Z]*\s*/, "").replace(/\s*```\s*$/, "").trim();
}

/** Texto legivel da analise. Texto normal volta como veio (so sem cercas); JSON vira frases; JSON ilegivel vira null. */
export function textoDaAnaliseEstrategica(bruto: unknown): string | null {
  const original = String(bruto ?? "").replace(/```[a-zA-Z]*\s*([\s\S]*?)```/g, (_m, dentro) => (pareceJsonBruto(dentro) ? dentro : _m));
  const t = semCercas(original);
  if (!t) return null;
  if (!pareceJsonBruto(t)) return t.replace(/```/g, "").trim() || null;
  try {
    const dados = JSON.parse(t);
    const partes: string[] = [];
    achatar(dados, "", partes);
    const texto = partes.join(" ").replace(/\s+/g, " ").trim();
    return texto.length >= 20 ? texto : null;
  } catch {
    return null;   // JSON quebrado ou cortado: nao mostra chaves e aspas na tela
  }
}

/**
 * Extracao DETERMINISTICA (sem IA) de dados basicos do briefing a partir de
 * texto livre (item 5, 27/12). Usada quando nenhum provedor de IA responde:
 * em vez de reperguntar o que o usuario acabou de dizer, registra o que for
 * inequivoco e diz exatamente o que registrou e o que nao conseguiu.
 *
 * Regras de seguranca (docs/chat-offline-preparation.md: "Missing facts must be
 * collected from the user, not fabricated"):
 *  - so registra valor explicito; ambiguo NAO e registrado, vira `duvidas`;
 *  - nunca inventa fato da oferta (preco, endereco, area...): so orcamento,
 *    duracao, regiao, plataforma e objetivo;
 *  - orcamento do briefing e sempre TOTAL do periodo.
 */
import { formatarReais } from "../shared/moeda";

export interface ExtracaoLivre {
  patch: Record<string, unknown>;
  /** Linhas legiveis do que sera registrado. */
  registrados: string[];
  /** Coisas vistas no texto que NAO foram registradas, com o motivo. */
  duvidas: string[];
}

const UFS = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));

/** "1.500" -> 1500; "1.500,50" -> 1500.5; "50" -> 50; "2 mil" -> 2000; "1,5 mil" -> 1500. */
export function numeroBR(bruto: string, mil: boolean | number = false): number | null {
  let s = bruto.trim();
  if (!s) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
  else if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return null;
  const fator = typeof mil === "number" ? mil : mil ? 1000 : 1;
  return fator === 1 ? n : Math.round(n * fator * 100) / 100;
}

const MOEDA = /(?:r\$\s*|rs\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)(\s*mil\b)?(\s*reais\b)?/gi;
const brl = formatarReais;

function valoresEmReais(texto: string) {
  const achados: Array<{ valor: number; inicio: number; fim: number; apos: string; antes: string }> = [];
  const re = new RegExp(/(r\$|rs)\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)(\s*(?:milh(?:[ãa]o|[õo]es)|mil\b))?|(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)(\s*(?:milh(?:[ãa]o|[õo]es)|mil\b))?\s*reais\b/gi);
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) {
    const numero = m[2] ?? m[4];
    const unidade = String(m[3] ?? m[5] ?? "").trim().toLowerCase();
    const valor = numeroBR(numero, /^milh/.test(unidade) ? 1_000_000 : unidade ? 1000 : false);
    if (valor == null) continue;
    achados.push({ valor, inicio: m.index, fim: m.index + m[0].length, apos: texto.slice(m.index + m[0].length, m.index + m[0].length + 24), antes: texto.slice(Math.max(0, m.index - 24), m.index) });
  }
  return achados;
}

const POR_DIA = /^\s*(?:por\s+dia|ao\s+dia|\/\s*dia|di[aá]rios?|por\s+dia\b)/i;
const ANTES_DIARIO = /(?:di[aá]rio|por\s+dia)\s*(?:de|:)?\s*$/i;
const TOTAL = /^\s*(?:no\s+total|de\s+total|total|ao\s+todo|no\s+per[ií]odo)/i;
const ANTES_TOTAL = /(?:or[cç]amento(?:\s+total)?|total|investir|investimento(?:\s+total)?|verba(?:\s+total)?)\s*(?:de|:|é|e|seria|=)?\s*$/i;

const PLATAFORMAS: Array<[RegExp, string]> = [
  [/\b(meta|facebook|instagram)\b/i, "meta"],
  [/\bgoogle(?:\s+ads)?\b/i, "google"],
  [/\btik\s?tok\b/i, "tiktok"],
];
const OBJETIVOS: Array<[RegExp, string]> = [
  [/\b(leads?|contatos?)\b/i, "leads"],
  [/\bvendas?\b/i, "sales"],
  [/\btr[aá]fego\b/i, "traffic"],
  [/\breconhecimento\b/i, "branding"],
  [/\bengajamento\b/i, "engagement"],
];
const ROTULO_OBJ: Record<string, string> = { leads: "contatos (leads)", sales: "vendas", traffic: "tráfego", branding: "reconhecimento", engagement: "engajamento" };
const ROTULO_PLAT: Record<string, string> = { meta: "Meta", google: "Google", tiktok: "TikTok" };

const PALAVRAS_RESERVADAS = /^(meta|google|tiktok|facebook|instagram|leads?|contatos?|vendas?|tr[aá]fego|reconhecimento|engajamento|reais|dias?|total|di[aá]rio|or[cç]amento|whatsapp|site|sim|n[aã]o|ok)$/i;
const LIGACAO = new Set(["de", "da", "do", "dos", "das", "e"]);

function pareceCidade(segmento: string): boolean {
  const palavras = segmento.trim().split(/\s+/);
  if (palavras.length < 1 || palavras.length > 4) return false;
  if (!/^[\p{L}' .-]+$/u.test(segmento)) return false;
  let capitalizadas = 0;
  for (const p of palavras) {
    if (LIGACAO.has(p.toLowerCase())) continue;
    if (!/^\p{Lu}[\p{L}'-]{2,}$/u.test(p) || PALAVRAS_RESERVADAS.test(p)) return false;
    capitalizadas++;
  }
  return capitalizadas >= 1 && !LIGACAO.has(palavras[0].toLowerCase());
}

export function extrairBriefingDeTextoLivre(texto: string): ExtracaoLivre {
  const patch: Record<string, unknown> = {};
  const registrados: string[] = [];
  const duvidas: string[] = [];
  const t = String(texto || "").slice(0, 2000);

  // ── Valores em reais: diario x total ──
  // Valor de 1 milhao ou mais nao e verba de anuncio: e preco da oferta. Nao entra no orcamento (nem como "solto").
  const todosValores = valoresEmReais(t);
  const valores = todosValores.filter((v) => v.valor < 1_000_000);
  const grandes = [...new Set(todosValores.filter((v) => v.valor >= 1_000_000).map((v) => v.valor))];
  if (grandes.length) duvidas.push(`${grandes.map(brl).join(" e ")}: parece o preço da oferta, não o orçamento da campanha; não registrei como orçamento`);
  const totais: number[] = [];
  const diarios: number[] = [];
  const soltos: number[] = [];
  for (const v of valores) {
    if (POR_DIA.test(v.apos) || ANTES_DIARIO.test(v.antes)) diarios.push(v.valor);
    else if (TOTAL.test(v.apos) || ANTES_TOTAL.test(v.antes)) totais.push(v.valor);
    else soltos.push(v.valor);
  }
  // Um unico valor solto, sem outro papel definido, e provavelmente o total. Mais de um: ambiguo.
  if (!totais.length && !diarios.length && soltos.length === 1) totais.push(soltos.shift()!);
  else if (!totais.length && diarios.length && soltos.length === 1) totais.push(soltos.shift()!); // "R$ 1.500, R$ 50 por dia"
  if (soltos.length) duvidas.push(`valor em reais sem dizer se é total ou por dia (${soltos.map(brl).join(", ")})`);

  // ── Duracao em dias ──
  const dias = [...t.matchAll(/(?<![\d.,])(\d{1,3})\s*dias?\b(?!\s*(?:de|da)\s*(?:semana|m[eê]s))/gi)].map(m => Number(m[1])).filter(n => n >= 1 && n <= 365);
  const diasUnicos = [...new Set(dias)];
  let duracao: number | null = null;
  if (diasUnicos.length === 1) duracao = diasUnicos[0];
  else if (diasUnicos.length > 1) duvidas.push(`mais de uma duração no texto (${diasUnicos.join(" e ")} dias)`);

  // ── Orcamento total do briefing ──
  const totalUnico = [...new Set(totais)];
  const diarioUnico = [...new Set(diarios)];
  if (totalUnico.length > 1) duvidas.push(`mais de um orçamento total (${totalUnico.map(brl).join(" e ")})`);
  if (diarioUnico.length > 1) duvidas.push(`mais de um valor por dia (${diarioUnico.map(brl).join(" e ")})`);
  const total = totalUnico.length === 1 ? totalUnico[0] : null;
  const diario = diarioUnico.length === 1 ? diarioUnico[0] : null;

  if (duracao != null) { patch.durationDays = duracao; registrados.push(`Duração: ${duracao} dias`); }
  if (total != null && diario != null && duracao != null && Math.abs(total - diario * duracao) > 1) {
    duvidas.push(`o total ${brl(total)} não bate com ${brl(diario)} por dia durante ${duracao} dias (${brl(diario * duracao)}); confirme qual vale`);
    // Orcamento incoerente: nao registra nenhum valor em reais (a duracao, que e inequivoca, ja foi registrada).
  } else if (total != null) {
    patch.budget = total; registrados.push(`Orçamento total: ${brl(total)}`);
    if (diario != null && duracao != null) registrados.push(`Orçamento por dia: ${brl(diario)} (confere com o total)`);
  } else if (diario != null && duracao != null) {
    const calc = Math.round(diario * duracao * 100) / 100;
    patch.budget = calc; registrados.push(`Orçamento total: ${brl(calc)} (${brl(diario)} por dia × ${duracao} dias)`);
  } else if (diario != null) {
    duvidas.push(`${brl(diario)} por dia entendido, mas falta a duração em dias para calcular o orçamento total`);
  }

  // ── Plataforma ──
  const plataformas = [...new Set(PLATAFORMAS.filter(([re]) => re.test(t)).map(([, v]) => v))];
  if (plataformas.length === 1) { patch.platform = plataformas[0]; registrados.push(`Plataforma: ${ROTULO_PLAT[plataformas[0]]}`); }
  else if (plataformas.length > 1) duvidas.push(`mais de uma plataforma citada (${plataformas.map(p => ROTULO_PLAT[p]).join(" e ")})`);

  // ── Objetivo (so palavra explicita; "vendas" solta em frase de oferta pode enganar, entao exige gatilho) ──
  const temGatilhoObj = /\bobjetivo\b|\bquero\b|\bpreciso\b|\bfocad[oa]\b|\bcampanha\s+de\b|\bpara\s+(?:gerar|captar|aumentar)\b/i.test(t) || t.trim().split(/\s+/).length <= 3;
  const objetivos = [...new Set(OBJETIVOS.filter(([re]) => re.test(t)).map(([, v]) => v))];
  if (objetivos.length === 1 && temGatilhoObj) { patch.objective = objetivos[0]; registrados.push(`Objetivo: ${ROTULO_OBJ[objetivos[0]]}`); }
  else if (objetivos.length > 1) duvidas.push(`mais de um objetivo citado (${objetivos.map(o => ROTULO_OBJ[o]).join(" e ")})`);

  // ── Regiao: "Cidade/UF", "Cidade - UF", "Cidade, UF", "em/na/no/cidade: X" ou ultimo trecho em Title Case de uma lista ──
  let cidade: string | null = null;
  const comUf = t.match(/(\p{Lu}[\p{L}'-]+(?:\s+(?:de|da|do|dos|das|e)?\s*\p{Lu}[\p{L}'-]+){0,3})\s*(?:\/|-|–|,)\s*([A-Z]{2})\b/u);
  if (comUf && UFS.has(comUf[2]) && pareceCidade(comUf[1])) cidade = `${comUf[1].trim()}/${comUf[2]}`;
  if (!cidade) {
    const rot = t.match(/(?:cidade|regi[aã]o|local|atuo|atendo)\s*(?:é|e|:|em|na|no)?\s*:?\s*(\p{Lu}[\p{L}'-]+(?:\s+(?:de|da|do|dos|das|e)?\s*\p{Lu}[\p{L}'-]+){0,3})/iu);
    if (rot && pareceCidade(rot[1])) cidade = rot[1].trim();
  }
  if (!cidade) {
    const em = t.match(/\b(?:em|na cidade de|para)\s+(\p{Lu}[\p{L}'-]+(?:\s+(?:de|da|do|dos|das|e)?\s*\p{Lu}[\p{L}'-]+){0,3})\s*(?:[,.;!?]|$)/u);
    if (em && pareceCidade(em[1])) cidade = em[1].trim();
  }
  if (!cidade && registrados.length >= 2) {
    // Trecho final de uma lista separada por virgula, sozinho e em Title Case ("..., 30 dias, Balneário Camboriú").
    const trechos = t.split(/[,;\n]/).map(s => s.trim().replace(/[.!?]+$/, "")).filter(Boolean);
    const ultimo = trechos[trechos.length - 1];
    if (ultimo && trechos.length >= 3 && pareceCidade(ultimo) && !/\d/.test(ultimo)) cidade = ultimo;
  }
  if (cidade) { patch.city = cidade; registrados.push(`Região: ${cidade}`); }

  return { patch, registrados, duvidas };
}

/** Texto de retorno ao usuario: o que foi registrado e o que ficou de fora. Nunca promete registrar depois. */
export function resumoDoRegistro(e: ExtracaoLivre): string {
  const linhas: string[] = [];
  if (e.registrados.length) linhas.push(`Registrei no briefing:\n${e.registrados.map(r => `- ${r}`).join("\n")}\nSe algo estiver errado, mande o valor corrigido.`);
  if (e.duvidas.length) linhas.push(`Não registrei:\n${e.duvidas.map(d => `- ${d}`).join("\n")}`);
  return linhas.join("\n");
}

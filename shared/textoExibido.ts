/**
 * Texto de anuncio que chega na tela (P1-3, 27/12).
 *  - variaveis de template ([cidade], {preço}, [valor]...) sao preenchidas com os dados do perfil;
 *  - o que nao puder ser preenchido NUNCA aparece com colchetes: some do texto exibido e o card fica marcado como pendente;
 *  - cortes de texto acontecem na palavra, com reticencias;
 *  - CTA em codigo ("LEARN_MORE") vira rotulo em portugues; objetivo WhatsApp gera CTA de WhatsApp.
 * Funcoes puras, usadas no servidor (preencher ao gerar) e no cliente (exibir).
 */
import { rotuloDeCta } from "./ctaLabels";

export interface DadosDoTemplate { cidade?: string | null; preco?: string | null; valor?: string | null; empresa?: string | null; produto?: string | null; nome?: string | null }

const sem = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Chaves aceitas (sem acento, minusculas) -> campo dos dados. */
const CHAVES: Record<string, keyof DadosDoTemplate> = {
  cidade: "cidade", city: "cidade", preco: "preco", price: "preco", valor: "valor", value: "valor",
  empresa: "empresa", company: "empresa", marca: "empresa", produto: "produto", product: "produto", nome: "nome", name: "nome",
};

const TOKEN = /\[([^\[\]]{1,40})\]|\{\{?\s*([^{}]{1,40}?)\s*\}?\}/g;

/** Texto tem variavel de template ainda aberta? ("[cidade]", "{preço}", "{{valor}}", "[EMPRESA_AQUI]", "XXX"). */
export function temPlaceholder(texto: unknown): boolean {
  const t = String(texto ?? "");
  return /\[[^\]]{1,40}\]|\{\{?[^{}]{1,40}\}?\}|[A-Z]{3,}_AQUI|\bX{3,}\b/.test(t);
}

/** Preenche o que os dados cobrem. O que sobra fica no texto (use `semPlaceholderParaExibir` antes de mostrar). */
export function preencherPlaceholders(texto: unknown, dados: DadosDoTemplate): { texto: string; pendentes: string[] } {
  const pendentes: string[] = [];
  const out = String(texto ?? "").replace(TOKEN, (todo, a, b) => {
    const nome = sem(a ?? b).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    const campo = CHAVES[nome] || CHAVES[nome.replace(/_aqui$/, "")];
    const valor = campo ? String(dados[campo] ?? "").trim() : "";
    if (valor) return valor;
    pendentes.push(String(a ?? b).trim());
    return todo;
  });
  return { texto: out, pendentes: [...new Set(pendentes)] };
}

/** Nunca mostra colchete: remove variaveis abertas e arruma espacos e pontuacao soltos. */
export function semPlaceholderParaExibir(texto: unknown): string {
  return String(texto ?? "")
    .replace(/\[[^\]]{1,40}\]|\{\{?[^{}]{1,40}\}?\}|\b[A-Z]{3,}_AQUI\b/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Corta na ultima palavra inteira que cabe e acrescenta "…". Texto que ja cabe volta intacto. */
export function cortarNaPalavra(texto: unknown, max: number): string {
  const t = String(texto ?? "").trim();
  if (max <= 1 || t.length <= max) return t;
  const janela = t.slice(0, max - 1);
  // se o corte caiu exatamente no fim de uma palavra (proximo caractere e espaco), a janela ja e palavra inteira
  const fimLimpo = /\s/.test(t.charAt(max - 1));
  const espaco = janela.lastIndexOf(" ");
  const base = fimLimpo ? janela : espaco > 0 ? janela.slice(0, espaco) : janela;
  return `${base.replace(/[\s,.;:!?-]+$/, "")}…`;
}

/** Texto pronto para a tela: sem colchetes e, com `max`, cortado na palavra. */
export function textoDeExibicao(texto: unknown, max?: number): string {
  // "4,9/5de satisfação" (sem espaço depois de nota ou percentual colado na palavra) vira "4,9/5 de satisfação"
  const limpo = semPlaceholderParaExibir(texto).replace(/(\d\/\d{1,2}|\d%)(?=[A-Za-zÀ-ÿ])/g, "$1 ");
  return max ? cortarNaPalavra(limpo, max) : limpo;
}

/** CTA para a tela. Objetivo de WhatsApp sem CTA proprio (ou com "Saiba mais" generico) vira CTA de WhatsApp. */
export function ctaParaExibir(cta: unknown, objetivoOuDestino?: unknown): string {
  const base = rotuloDeCta(cta);
  const alvo = sem(objetivoOuDestino);
  const ehWhats = /whats/.test(alvo);
  if (ehWhats && (!base || /^(saiba mais|ver mais|learn more)$/i.test(base))) return "Conversar no WhatsApp";
  return base || (ehWhats ? "Conversar no WhatsApp" : "Saiba mais");
}

/** Aplica o preenchimento nos campos de texto de um card e devolve quais variaveis nao puderam ser preenchidas. */
export const CAMPOS_DE_TEXTO_DO_CARD = ["headline", "copy", "hook", "description", "cta", "pain", "solution", "script", "bodyText"] as const;
export function preencherCard<T extends Record<string, any>>(card: T, dados: DadosDoTemplate): { card: T; pendentes: string[] } {
  const novo: Record<string, any> = { ...card };
  const pendentes: string[] = [];
  for (const campo of CAMPOS_DE_TEXTO_DO_CARD) {
    if (typeof novo[campo] !== "string") continue;
    const r = preencherPlaceholders(novo[campo], dados);
    novo[campo] = r.texto;
    pendentes.push(...r.pendentes);
  }
  const unicos = [...new Set(pendentes)];
  if (unicos.length) novo.placeholdersPendentes = unicos;
  return { card: novo as T, pendentes: unicos };
}

/**
 * Exemplos de copy do segmento sem colchetes crus na tela (item 8, 27/12).
 * Os exemplos em shared/segmentConfig.ts trazem [cidade], [preço] etc. como modelo para a IA.
 * Na interface so aparece exemplo COMPLETO: placeholders conhecidos sao preenchidos com dados
 * do perfil; se sobrar algum sem dado, o exemplo e descartado (nunca inventamos preco, bairro...).
 * Isto e so apresentacao: a checagem de placeholder do servidor continua valendo na geracao.
 */
export interface DadosDoPerfil { city?: string | null; companyName?: string | null }

const PLACEHOLDER = /\[[^\]]+\]|\{[^}]+\}/g;
const ALIASES: Array<[RegExp, keyof DadosDoPerfil]> = [
  [/^\[(cidade|regi[aã]o)\]$/i, "city"],
  [/^\[(empresa|nome da empresa|marca|neg[oó]cio)\]$/i, "companyName"],
];

export function preencherExemplo(texto: string, perfil: DadosDoPerfil | null | undefined): string | null {
  let sobrou = false;
  const saida = String(texto ?? "").replace(PLACEHOLDER, (m) => {
    const alvo = ALIASES.find(([re]) => re.test(m))?.[1];
    const valor = alvo ? String(perfil?.[alvo] ?? "").trim() : "";
    if (!valor) { sobrou = true; return m; }
    return valor;
  });
  return sobrou ? null : saida;
}

/** Primeiro exemplo que fica completo; null se nenhum fica (a tela esconde o bloco). */
export function primeiroExemploCompleto(exemplos: string[] | undefined, perfil: DadosDoPerfil | null | undefined): string | null {
  for (const e of exemplos || []) {
    const pronto = preencherExemplo(e, perfil);
    if (pronto) return pronto;
  }
  return null;
}

export const temPlaceholderVisivel = (t: string) => /\[[^\]]+\]|\{[^}]+\}/.test(t);

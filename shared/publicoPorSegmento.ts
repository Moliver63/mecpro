/**
 * Texto de publico (ad sets) que segue o segmento do perfil (teste pos-deploy 28/12, campanha 839): o publico BOF de
 * uma imobiliaria falava em "adicionou ao carrinho". Carrinho e checkout so existem em loja e infoproduto; nos demais
 * segmentos a frase vira o gesto equivalente de fundo de funil ("pediu informações"). Puro e generico.
 */

/** Segmentos em que carrinho/checkout fazem sentido; nada e reescrito neles (nem no que nao conhecemos). */
const SEGMENTOS_COM_CARRINHO = /ecommerce|e-commerce|loja|moda|varejo|alimentacao|delivery|infoproduto|curso|marketplace/;
/** Segmentos conhecidos sem carrinho. Segmento desconhecido nao e reescrito (conservador). */
const SEGMENTOS_SEM_CARRINHO = /imoveis|imobili|saude|estetica|clinica|servicos?_locais|servico|automotivo|academia|b2b|advocacia|juridico|financeiro/;

const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function segmentoSemCarrinho(segmento: unknown): boolean {
  const s = norm(segmento);
  if (!s || SEGMENTOS_COM_CARRINHO.test(s)) return false;
  return SEGMENTOS_SEM_CARRINHO.test(s);
}

const GESTO = (segmento: string) => (/imoveis|imobili/.test(norm(segmento)) ? "pediu informações sobre o imóvel" : "pediu informações");

/** Troca frases de carrinho/checkout pelo gesto de fundo de funil do segmento. Texto de e-commerce nao muda. */
export function publicoDoSegmento(audience: unknown, segmento: unknown): string {
  const texto = String(audience ?? "");
  if (!segmentoSemCarrinho(segmento)) return texto;
  const gesto = GESTO(String(segmento));
  return texto
    .replace(/\b(?:adicionou|adicionaram|adicionar|colocou|colocaram)\s+(?:[\p{L}]+\s+){0,3}?(?:ao|no|em)\s+carrinho(?:\s*\([^)]*\))?/giu, gesto)
    .replace(/\b(?:iniciou|iniciaram|abandonou|abandonaram|come[cç]ou|come[cç]aram)\s+(?:o\s+)?(?:processo\s+de\s+)?checkout\b/giu, gesto)
    .replace(/\b(?:abandonou|abandonaram)\s+(?:o\s+)?carrinho\b/giu, gesto)
    .replace(/\bcarrinhos?\s+abandonados?\b/giu, "pedidos de informação sem retorno")
    .replace(/\s{2,}/g, " ")
    .trim();
}

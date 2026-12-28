/**
 * Rotulos em portugues para CTAs (codigos da Meta), formatos e gatilhos, em UM lugar (item 8, 27/12).
 * A tela nunca mostra codigo cru (LEARN_MORE, video_curto...). Codigo desconhecido vira
 * texto legivel em vez de aparecer em caixa alta com sublinhado.
 */
export const ROTULO_CTA: Record<string, string> = {
  AGENDAR_VISITA: "Agendar visita", FALAR_COM_CORRETOR: "Falar com um corretor", FALAR_COM_ESPECIALISTA: "Falar com um especialista",
  SOLICITAR_ORCAMENTO: "Pedir orçamento", QUERO_SABER_MAIS: "Quero saber mais", FALAR_NO_WHATSAPP: "Conversar no WhatsApp",
  LEARN_MORE: "Saiba mais", SHOP_NOW: "Comprar agora", BUY_NOW: "Comprar agora", SIGN_UP: "Cadastre-se",
  CONTACT_US: "Fale conosco", GET_OFFER: "Ver oferta", DOWNLOAD: "Baixar", DOWNLOAD_NOW: "Baixar agora",
  BOOK_NOW: "Reservar agora", SUBSCRIBE: "Inscreva-se", WATCH_MORE: "Assistir mais", SEND_MESSAGE: "Enviar mensagem",
  MESSAGE_PAGE: "Enviar mensagem", WHATSAPP_MESSAGE: "Conversar no WhatsApp", SEND_WHATSAPP_MESSAGE: "Conversar no WhatsApp",
  WHATSAPP: "Conversar no WhatsApp", GET_QUOTE: "Pedir orçamento", APPLY_NOW: "Candidate-se", CALL_NOW: "Ligar agora",
  ORDER_NOW: "Pedir agora", GET_DIRECTIONS: "Como chegar", NO_BUTTON: "Sem botão", INSTALL_MOBILE_APP: "Instalar aplicativo",
  QUERO_SABER_AS_CONDICOES: "Quero saber as condições", QUERO_SABER_CONDICOES: "Quero saber as condições", VER_O_IMOVEL: "Ver o imóvel", SOLICITAR_PROPOSTA: "Solicitar proposta",
  SEE_MORE: "Ver mais", BOOK_TRAVEL: "Reservar viagem", OPEN_LINK: "Abrir link", REQUEST_TIME: "Agendar horário", PLAY_GAME: "Jogar", LISTEN_NOW: "Ouvir agora",
};

export const ROTULO_FORMATO: Record<string, string> = {
  video_curto: "Vídeo curto", video_longo: "Vídeo longo", video: "Vídeo", imagem_produto: "Imagem do produto",
  imagem_pessoa: "Imagem com pessoa", carrossel: "Carrossel", carousel: "Carrossel", reels: "Reels", stories: "Stories",
  image: "Imagem", mixed: "Misto",
};

export const ROTULO_GATILHO: Record<string, string> = {
  urgência: "Urgência", urgencia: "Urgência", gratuidade: "Gratuidade", prova_social: "Prova social",
  prova_resultado: "Prova de resultado", escassez: "Escassez", garantia: "Garantia", desconto: "Desconto",
  autoridade: "Autoridade", informacional: "Informativo",
};

const SEM_ACENTO: Record<string, string> = {
  condicoes: "condições", condicao: "condição", orcamento: "orçamento", avaliacao: "avaliação", informacoes: "informações",
  imovel: "imóvel", ligacao: "ligação", promocao: "promoção", inscricao: "inscrição", solucao: "solução", atencao: "atenção",
};

/** "prova_social" -> "Prova social"; "LEARN_MORE" -> "Learn more" so se nao houver mapa (nunca cru em caixa alta). */
export function humanizarCodigo(valor: unknown): string {
  const t = String(valor ?? "").trim();
  if (!t) return "";
  const s = t.replace(/[_-]+/g, " ").toLowerCase().replace(/\b(condicoes|condicao|orcamento|avaliacao|informacoes|imovel|ligacao|promocao|inscricao|solucao|atencao)\b/g, (w) => SEM_ACENTO[w]);
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const rotular = (mapa: Record<string, string>, valor: unknown) => {
  const t = String(valor ?? "").trim();
  if (!t) return "";
  return mapa[t] ?? mapa[t.toUpperCase()] ?? mapa[t.toLowerCase()] ?? humanizarCodigo(t);
};
export const rotuloDeCta = (v: unknown) => rotular(ROTULO_CTA, v);
export const rotuloDeFormato = (v: unknown) => rotular(ROTULO_FORMATO, v);
export const rotuloDeGatilho = (v: unknown) => rotular(ROTULO_GATILHO, v);

/**
 * Botao mostrado na Recomendacao Inteligente: o CTA que o cliente definiu no perfil vence o que o aprendizado do
 * segmento sugere (quarta auditoria, 28/12: perfil "Agendar visita", recomendacao "Saiba mais").
 */
export function ctaDaRecomendacao(ctaDoPerfil: unknown, recomendado: unknown): string {
  const perfil = String(ctaDoPerfil ?? "").trim();
  return rotuloDeCta(perfil || recomendado);
}

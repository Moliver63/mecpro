// Fluxo por plataforma: uma fonte so para checklist, tracking, banner, proximo passo e destino.
// A plataforma e gravada uma vez na campanha; a tela le daqui em vez de assumir Meta.

export type Plataforma = "meta" | "google" | "tiktok" | "both" | "all";

export function normalizarPlataforma(p: unknown): Plataforma {
  const v = String(p ?? "").trim().toLowerCase();
  if (v === "tiktok" || v === "google" || v === "both" || v === "all") return v;
  return "meta";
}

export function usaMeta(p: unknown): boolean {
  const v = normalizarPlataforma(p);
  return v === "meta" || v === "both" || v === "all";
}
export function usaTikTok(p: unknown): boolean {
  const v = normalizarPlataforma(p);
  return v === "tiktok" || v === "all";
}
export function usaGoogle(p: unknown): boolean {
  const v = normalizarPlataforma(p);
  return v === "google" || v === "both" || v === "all";
}

export function nomeDaPlataforma(p: unknown): string {
  switch (normalizarPlataforma(p)) {
    case "tiktok": return "TikTok Ads";
    case "google": return "Google Ads";
    case "both": return "Meta Ads e Google Ads";
    case "all": return "Meta Ads, Google Ads e TikTok Ads";
    default: return "Meta Ads";
  }
}

export interface ItemChecklist { chave: string; rotulo: string; ok: boolean }

/** Checklist de lancamento. "Pagina do Facebook" e "Pixel Meta" so entram quando a plataforma usa Meta. */
export function checklistDeLancamento(
  plataforma: unknown,
  estado: { paginaSelecionada?: boolean; metricasDefinidas?: boolean },
): ItemChecklist[] {
  const itens: ItemChecklist[] = [{ chave: "criativos", rotulo: "Criativos revisados e aprovados", ok: true }];
  if (usaMeta(plataforma)) {
    itens.push({ chave: "pagina", rotulo: "Página do Facebook selecionada", ok: !!estado.paginaSelecionada });
    itens.push({ chave: "pixel_meta", rotulo: "Pixel Meta instalado no site", ok: true });
  }
  if (usaTikTok(plataforma)) itens.push({ chave: "pixel_tiktok", rotulo: "TikTok Pixel instalado no site", ok: true });
  if (usaGoogle(plataforma) && !usaMeta(plataforma)) itens.push({ chave: "tag_google", rotulo: "Tag do Google instalada no site", ok: true });
  itens.push({ chave: "publicos", rotulo: "Públicos configurados (TOF/MOF/BOF)", ok: true });
  itens.push({ chave: "utm", rotulo: "URLs com UTM configuradas", ok: true });
  itens.push({ chave: "metricas", rotulo: "Métricas de referência definidas", ok: !!estado.metricasDefinidas });
  return itens;
}

export function tituloDoTracking(plataforma: unknown): string {
  const v = normalizarPlataforma(plataforma);
  if (v === "tiktok") return "TikTok Pixel — Eventos obrigatórios";
  if (v === "google") return "Tag do Google — Conversões obrigatórias";
  return "Meta Pixel — Eventos obrigatórios";
}

/** Texto do banner final da tela de resultado. */
export function bannerDePublicacao(plataforma: unknown): string {
  const v = normalizarPlataforma(plataforma);
  if (v === "tiktok") return "Publique no TikTok Ads ou volte ao projeto para criar outra campanha.";
  if (v === "google") return "Publique no Google Ads ou volte ao projeto para criar outra campanha.";
  if (v === "both") return "Publique no Meta Ads e no Google Ads ou volte ao projeto para criar outra campanha.";
  if (v === "all") return "Publique nas plataformas escolhidas ou volte ao projeto para criar outra campanha.";
  return "Publique no Meta Ads ou volte ao projeto para criar outra campanha.";
}

export function acaoDePublicar(plataforma: unknown): string {
  const v = normalizarPlataforma(plataforma);
  if (v === "tiktok") return "Clique em 'Publicar no TikTok Ads'";
  if (v === "google") return "Clique em 'Google Ads'";
  if (v === "both" || v === "all") return "Publique em cada plataforma escolhida";
  return "Clique em 'Publicar no Meta Ads'";
}

export interface OpcaoDeDestino { chave: "site" | "whatsapp"; rotulo: string; url: string }

/** Monta wa.me a partir do que o perfil guarda (numero solto, wa.me ou socialLinks). */
export function whatsappDoPerfil(perfil: any): string {
  if (!perfil) return "";
  const candidatos: any[] = [perfil.whatsappNumber, perfil.whatsapp];
  try {
    const social = typeof perfil.socialLinks === "string" ? JSON.parse(perfil.socialLinks) : perfil.socialLinks;
    if (social) candidatos.push(social.whatsappUrl, social.whatsapp);
  } catch { /* socialLinks invalido: ignora */ }
  for (const c of candidatos) {
    const bruto = String(c ?? "").trim();
    if (!bruto) continue;
    if (/wa\.me\//i.test(bruto)) return bruto.startsWith("http") ? bruto : `https://${bruto.replace(/^\/+/, "")}`;
    const digitos = bruto.replace(/\D/g, "");
    if (digitos.length >= 8) return `https://wa.me/${digitos.startsWith("55") || digitos.length > 11 ? digitos : "55" + digitos}`;
  }
  return "";
}

/** Destinos que o TikTok aceita para o clique: site e WhatsApp do perfil. Sem formulario nem Pagina do Facebook. */
export function opcoesDeDestinoTikTok(perfil: any): OpcaoDeDestino[] {
  const opcoes: OpcaoDeDestino[] = [];
  const site = String(perfil?.websiteUrl ?? "").trim();
  if (site) opcoes.push({ chave: "site", rotulo: "Site / landing page", url: /^https?:\/\//i.test(site) ? site : `https://${site}` });
  const wa = whatsappDoPerfil(perfil);
  if (wa) opcoes.push({ chave: "whatsapp", rotulo: "WhatsApp do perfil", url: wa });
  return opcoes;
}

/** Pagina "TikTok Ads" do painel: lista o que ja esta no TikTok. Rascunho do MecProAI nao entra ate publicar. */
export const AVISO_RASCUNHO_TIKTOK =
  "Esta página mostra só as campanhas que já estão no TikTok Ads. Campanha gerada no MecProAI fica como rascunho e só aparece aqui depois de publicada.";
export const LISTA_VAZIA_TIKTOK =
  "Nenhuma campanha publicada no TikTok Ads por aqui. Seus rascunhos continuam na página do projeto, em Campanhas. Eles não sincronizam até você publicar.";

/** Etapas reais da geração de campanha (P2-1). Ordem fixa; o servidor só avança, nunca volta. */
export const ETAPAS_DA_GERACAO = ["briefing", "concorrentes", "textos", "criativos", "salvando"] as const;
export type EtapaDaGeracao = (typeof ETAPAS_DA_GERACAO)[number];

export const ROTULO_DA_ETAPA: Record<EtapaDaGeracao, string> = {
  briefing: "Lendo o briefing e o perfil do cliente",
  concorrentes: "Analisando concorrentes e mercado",
  textos: "Escrevendo textos e roteiros",
  criativos: "Conferindo roteiros, fotos e vídeos",
  salvando: "Validando e salvando a campanha",
};

export function andamentoDaEtapa(etapa: EtapaDaGeracao | null | undefined) {
  const i = etapa ? ETAPAS_DA_GERACAO.indexOf(etapa) : -1;
  const indice = i < 0 ? 0 : i + 1;
  return {
    etapa: i < 0 ? null : etapa!,
    indice,
    total: ETAPAS_DA_GERACAO.length,
    rotulo: i < 0 ? "Iniciando a geração" : ROTULO_DA_ETAPA[etapa!],
    // Etapa em andamento conta meia etapa: nunca mostra 100% antes de concluir.
    percentual: i < 0 ? 5 : Math.min(95, Math.round(((i + 0.5) / ETAPAS_DA_GERACAO.length) * 100)),
  };
}

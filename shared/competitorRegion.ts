/**
 * Regiao do cliente x regiao do concorrente, e prontidao do Modulo 3 (item 6, 27/12).
 * Funcoes puras, usadas no servidor (marca as sugestoes) e no cliente (aviso antes
 * de descobrir, "dados insuficientes" no Modulo 3). Segmento-agnostico: so usa
 * escopo, cidade e UF do perfil.
 */
export interface PerfilRegional { businessScope?: string | null; city?: string | null; state?: string | null }
export type RegiaoDoConcorrente = "na_regiao" | "mesma_regiao_ampla" | "fora_da_regiao" | "nao_informada" | "nao_se_aplica";

const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
/** "" = o cliente nunca informou o escopo (nao assumimos "local": isso filtraria vendedor online por engano). */
const escopoDe = (p: PerfilRegional) => norm(p.businessScope);
const ESCOPOS_VALIDOS = new Set(["local", "regional", "national", "global"]);
/** Escopo do atendimento nao informado (ou invalido): a tela do Modulo 1 pergunta e a descoberta nao filtra por regiao. */
export function perfilSemEscopo(p: PerfilRegional | null | undefined): boolean {
  return !p || !ESCOPOS_VALIDOS.has(escopoDe(p));
}
export const AVISO_SEM_ESCOPO = "O perfil não diz se o atendimento é local, regional ou nacional. Sem isso a busca não filtra por região. Informe o escopo no Módulo 1 (Perfil do Cliente), em Localização e Alcance.";

/** Negocio local sem cidade (ou regional sem UF nem cidade): a descoberta nao sabe onde procurar. */
export function perfilSemRegiao(p: PerfilRegional | null | undefined): boolean {
  if (!p) return true;
  const escopo = escopoDe(p);
  if (escopo === "local") return !norm(p.city);
  if (escopo === "regional") return !norm(p.state) && !norm(p.city);
  return false;
}

export const AVISO_SEM_CIDADE = "O perfil do cliente não tem cidade. Sem ela, a busca de concorrentes não sabe onde procurar e pode trazer empresas de outras regiões. Preencha a cidade no Módulo 1 para um resultado melhor.";

const UF_POR_NOME: Record<string, string> = { "santa catarina": "sc", "sao paulo": "sp", "rio de janeiro": "rj", "minas gerais": "mg", "parana": "pr", "rio grande do sul": "rs", "bahia": "ba", "espirito santo": "es", "goias": "go", "pernambuco": "pe", "ceara": "ce", "distrito federal": "df" };
const uf = (v: unknown) => { const n = norm(v); return UF_POR_NOME[n] || n; };

export function regiaoDoConcorrente(c: { city?: string | null; state?: string | null }, p: PerfilRegional | null | undefined): RegiaoDoConcorrente {
  if (!p) return "nao_informada";
  const escopo = escopoDe(p);
  if (escopo === "national" || escopo === "global" || !ESCOPOS_VALIDOS.has(escopo)) return "nao_se_aplica";
  const cidadeC = norm(c.city), ufC = uf(c.state), cidadeP = norm(p.city), ufP = uf(p.state);
  if (escopo === "local") {
    if (!cidadeC && !ufC) return "nao_informada";
    if (cidadeC && cidadeP) return cidadeC === cidadeP ? "na_regiao" : (ufC && ufP && ufC === ufP ? "mesma_regiao_ampla" : "fora_da_regiao");
    if (ufC && ufP) return ufC === ufP ? "mesma_regiao_ampla" : "fora_da_regiao";
    return "nao_informada";
  }
  // regional
  if (!ufC && !cidadeC) return "nao_informada";
  if (ufC && ufP) return ufC === ufP ? "na_regiao" : "fora_da_regiao";
  return "nao_informada";
}

export const ROTULO_REGIAO: Record<RegiaoDoConcorrente, string> = {
  na_regiao: "Na sua região",
  mesma_regiao_ampla: "Mesmo estado, outra cidade",
  fora_da_regiao: "Fora da região do cliente",
  nao_informada: "Região não confirmada",
  nao_se_aplica: "",
};

/** Concorrente "analisado" = tem leitura de IA gravada ou anuncios que serviram de base. */
export function concorrenteAnalisado(c: any): boolean {
  return !!(c && ((typeof c.aiInsights === "string" && c.aiInsights.trim()) || Number(c.aiAdsAnalyzed) > 0));
}

export type ProntidaoDoModulo3 = { estado: "ok" | "dados_insuficientes"; analisados: number; total: number; mensagem: string; caminho: string };
export function prontidaoDoModulo3(concorrentes: any[] | null | undefined): ProntidaoDoModulo3 {
  const lista = Array.isArray(concorrentes) ? concorrentes : [];
  const analisados = lista.filter(concorrenteAnalisado).length;
  if (analisados > 0) return { estado: "ok", analisados, total: lista.length, mensagem: "", caminho: "" };
  return {
    estado: "dados_insuficientes", analisados: 0, total: lista.length,
    mensagem: lista.length
      ? `Dados insuficientes: há ${lista.length} concorrente(s) cadastrado(s), mas nenhum foi analisado ainda.`
      : "Dados insuficientes: nenhum concorrente foi cadastrado e analisado ainda.",
    caminho: lista.length ? "Abra o Módulo 2 e rode a análise de pelo menos um concorrente." : "Abra o Módulo 2, adicione ou descubra concorrentes e rode a análise de pelo menos um.",
  };
}


/** Texto do lugar buscado ("Balneário Camboriú/SC", "SC"), para as mensagens. */
export function lugarDoPerfil(p: PerfilRegional | null | undefined): string {
  const cidade = String(p?.city ?? "").trim(), estado = String(p?.state ?? "").trim();
  return cidade && estado ? `${cidade}/${estado}` : cidade || estado || "a região do cliente";
}

export interface FiltroRegional<T> {
  mantidas: Array<T & { regiao: RegiaoDoConcorrente; regiaoRotulo: string }>;
  removidas: Array<T & { regiao: RegiaoDoConcorrente; regiaoRotulo: string }>;
  /** Frase para o usuario quando algo foi removido ou nada sobrou; null quando nao ha o que dizer. */
  aviso: string | null;
}

/**
 * P1-1: negocio local/regional so recebe concorrentes da regiao. "Fora da regiao" (outra UF, ou outra cidade
 * em negocio regional) e removido, nao so marcado. Quem nao tem cidade/UF informada fica, marcado como
 * "Regiao nao confirmada" (nao da para afirmar que e de fora). Nacional/global nao filtra.
 */
export function filtrarConcorrentesPorRegiao<T extends { city?: string | null; state?: string | null }>(
  sugestoes: T[], perfil: PerfilRegional | null | undefined,
): FiltroRegional<T> {
  const marcadas = sugestoes.map((s) => {
    const regiao = regiaoDoConcorrente(s, perfil);
    return { ...s, regiao, regiaoRotulo: ROTULO_REGIAO[regiao] };
  });
  const mantidas = marcadas.filter((m) => m.regiao !== "fora_da_regiao");
  const removidas = marcadas.filter((m) => m.regiao === "fora_da_regiao");
  const lugar = lugarDoPerfil(perfil);
  let aviso: string | null = null;
  if (!mantidas.length) {
    aviso = removidas.length
      ? `Não encontramos concorrentes em ${lugar}. ${removidas.length} sugestão(ões) de outras regiões foram descartadas. Adicione concorrentes manualmente ou amplie o escopo do negócio no Módulo 1.`
      : `Não encontramos concorrentes em ${lugar}. Adicione concorrentes manualmente ou amplie o escopo do negócio no Módulo 1.`;
  } else if (removidas.length) {
    aviso = `${removidas.length} sugestão(ões) de outras regiões foram descartadas: o perfil busca concorrentes em ${lugar}.`;
  }
  return { mantidas, removidas, aviso };
}

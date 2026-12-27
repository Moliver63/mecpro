/**
 * Regiao do cliente x regiao do concorrente, e prontidao do Modulo 3 (item 6, 27/12).
 * Funcoes puras, usadas no servidor (marca as sugestoes) e no cliente (aviso antes
 * de descobrir, "dados insuficientes" no Modulo 3). Segmento-agnostico: so usa
 * escopo, cidade e UF do perfil.
 */
export interface PerfilRegional { businessScope?: string | null; city?: string | null; state?: string | null }
export type RegiaoDoConcorrente = "na_regiao" | "mesma_regiao_ampla" | "fora_da_regiao" | "nao_informada" | "nao_se_aplica";

const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const escopoDe = (p: PerfilRegional) => norm(p.businessScope) || "local";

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
  if (escopo === "national" || escopo === "global") return "nao_se_aplica";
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

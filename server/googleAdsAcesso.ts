/**
 * googleAdsAcesso.ts — descobre as contas Google Ads que o USUARIO consegue usar e a rota de acesso de cada uma.
 *
 * Dois caminhos (docs.google: "Understand the Google Ads access model"):
 *  - acesso direto: o e-mail autorizado tem papel na propria conta. A chamada NAO envia login-customer-id.
 *  - acesso via gerente (MCC): o e-mail tem papel numa conta gerente que administra a conta. login-customer-id = id do gerente (obrigatorio).
 * O cliente nao precisa ter MCC. A MCC do MecPro serve ao token/projeto do app, nao ao acesso do cliente.
 *
 * Sem rede aqui: quem chama injeta `listarAcessiveis` e `consultar`, para os testes nao dependerem do Google.
 */

export type RotaAcesso = { tipo: "direto" } | { tipo: "mcc"; loginCustomerId: string };

export type ContaDisponivel = {
  id: string;
  nome: string;
  /** Rotas validas, a direta sempre primeiro. */
  rotas: RotaAcesso[];
};

export type DepsDescoberta = {
  /** Ids (10 digitos) devolvidos por customers:listAccessibleCustomers. */
  listarAcessiveis: () => Promise<string[]>;
  /** GAQL em `customerId`; `loginCustomerId` undefined = acesso direto. */
  consultar: (customerId: string, loginCustomerId: string | undefined, gaql: string) => Promise<any[]>;
};

export type ResultadoDescoberta = { contas: ContaDisponivel[]; avisos: string[] };

const soDigitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");

export const GAQL_CONTA = "SELECT customer.id, customer.descriptive_name, customer.manager, customer.status FROM customer LIMIT 1";
export const GAQL_HIERARQUIA =
  "SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager, customer_client.status, customer_client.level FROM customer_client WHERE customer_client.status = 'ENABLED'";

function lerCampos(row: any, chave: "customer" | "customerClient") {
  const snake = chave === "customer" ? "customer" : "customer_client";
  const c = row?.[chave] ?? row?.[snake] ?? {};
  return {
    id: soDigitos(c.id),
    nome: String(c.descriptiveName ?? c.descriptive_name ?? "").trim(),
    manager: Boolean(c.manager),
    status: String(c.status ?? ""),
  };
}

/** Ids de recurso ("customers/123") para ids puros. */
export function idsDeRecursos(resourceNames: string[] | undefined | null): string[] {
  return Array.from(new Set((resourceNames ?? []).map(soDigitos).filter((d) => d.length === 10)));
}

export async function descobrirContas(deps: DepsDescoberta): Promise<ResultadoDescoberta> {
  const avisos: string[] = [];
  const mapa = new Map<string, ContaDisponivel>();
  const gerentes: string[] = [];

  const acessiveis = await deps.listarAcessiveis();
  for (const id of acessiveis) {
    try {
      // Acesso direto: sem login-customer-id.
      const linhas = await deps.consultar(id, undefined, GAQL_CONTA);
      const c = lerCampos(linhas?.[0], "customer");
      if (c.manager) { gerentes.push(id); continue; }
      if (c.status && c.status !== "ENABLED") continue; // cancelada/suspensa nao e opcao
      mapa.set(id, { id, nome: c.nome || id, rotas: [{ tipo: "direto" }] });
    } catch (e: any) {
      avisos.push(`Conta ${id} acessivel mas nao consultada: ${String(e?.message ?? e).slice(0, 120)}`);
    }
  }

  for (const gerente of gerentes) {
    try {
      const linhas = await deps.consultar(gerente, gerente, GAQL_HIERARQUIA);
      for (const row of linhas ?? []) {
        const c = lerCampos(row, "customerClient");
        if (!c.id || c.manager || c.id === gerente) continue;
        const existente = mapa.get(c.id);
        const rota: RotaAcesso = { tipo: "mcc", loginCustomerId: gerente };
        if (existente) {
          // Mesma conta por dois caminhos: uma opcao so, direta primeiro.
          if (!existente.rotas.some((r) => r.tipo === "mcc" && r.loginCustomerId === gerente)) existente.rotas.push(rota);
          if (existente.nome === existente.id && c.nome) existente.nome = c.nome;
        } else {
          mapa.set(c.id, { id: c.id, nome: c.nome || c.id, rotas: [rota] });
        }
      }
    } catch (e: any) {
      avisos.push(`Hierarquia do gerente ${gerente} nao lida: ${String(e?.message ?? e).slice(0, 120)}`);
    }
  }

  const contas = Array.from(mapa.values()).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR") || a.id.localeCompare(b.id));
  return { contas, avisos };
}

/** Header login-customer-id da rota: ausente no acesso direto. */
export function loginCustomerIdDaRota(rota: RotaAcesso | undefined | null): string | undefined {
  return rota && rota.tipo === "mcc" ? rota.loginCustomerId : undefined;
}

/** Cabecalhos de uma chamada. Sem developer-token configurado, o cabecalho e omitido (os tokens de desenvolvedor foram descontinuados pelo Google; o acesso passa a depender do projeto Cloud). */
export function cabecalhosGoogleAds(p: { accessToken: string; developerToken?: string | null; rota?: RotaAcesso | null }): Record<string, string> {
  const login = loginCustomerIdDaRota(p.rota);
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${p.accessToken}`,
    ...(p.developerToken ? { "developer-token": p.developerToken } : {}),
    ...(login ? { "login-customer-id": soDigitos(login) } : {}),
  };
}

/** Ordem de tentativa para a conta: direta, depois cada gerente. A rota salva vem primeiro se ainda for valida. */
export function rotasEmOrdem(conta: ContaDisponivel, salva?: RotaAcesso | null): RotaAcesso[] {
  const iguais = (a: RotaAcesso, b: RotaAcesso) => a.tipo === b.tipo && (a.tipo === "direto" || (b.tipo === "mcc" && a.loginCustomerId === b.loginCustomerId));
  const lista = [...conta.rotas];
  if (salva) {
    const i = lista.findIndex((r) => iguais(r, salva));
    if (i > 0) lista.unshift(...lista.splice(i, 1));
  }
  return lista;
}

/** Erro de permissao que justifica tentar a proxima rota. */
export function erroDePermissao(msg: string): boolean {
  return /USER_PERMISSION_DENIED|PERMISSION_DENIED|CUSTOMER_NOT_FOUND/i.test(String(msg ?? ""));
}

/**
 * Executa `chamar` na primeira rota que funciona. So troca de rota em erro de permissao;
 * qualquer outro erro (cota, query invalida) sobe como esta.
 */
export async function comRotas<T>(rotas: RotaAcesso[], chamar: (rota: RotaAcesso) => Promise<T>): Promise<{ resultado: T; rota: RotaAcesso }> {
  let ultimo: unknown = new Error("Nenhuma rota de acesso disponivel para esta conta.");
  for (const rota of rotas) {
    try {
      return { resultado: await chamar(rota), rota };
    } catch (e: any) {
      ultimo = e;
      if (!erroDePermissao(String(e?.message ?? e))) throw e;
    }
  }
  throw ultimo;
}

/** Soma gasto, impressoes e cliques das linhas de `campaign` (cost_micros em micros). */
export function somarMetricas(rows: any[]): { gasto: number; impressoes: number; cliques: number } {
  let micros = 0, impressoes = 0, cliques = 0;
  for (const r of rows ?? []) {
    const m = r?.metrics ?? {};
    micros += Number(m.costMicros ?? m.cost_micros ?? 0);
    impressoes += Number(m.impressions ?? 0);
    cliques += Number(m.clicks ?? 0);
  }
  return { gasto: micros / 1_000_000, impressoes, cliques };
}

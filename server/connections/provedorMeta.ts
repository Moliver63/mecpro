/**
 * provedorMeta.ts — Meta Ads no "Conectar por autorização".
 *
 * Usa o app oficial do MecProAI (META_APP_ID / META_APP_SECRET), nunca um app do cliente.
 * O botão só aparece com CONNECTIONS_META_ENABLED=1: é a flag de "validado" da spec, ligada depois de
 * testar o fluxo com uma conta real. Sem ela, nada muda para ninguém.
 *
 * Meta Login web com app confidencial não usa PKCE; a proteção é o state assinado, o cookie de ligação
 * e a troca do código no servidor.
 */
import type { Ativo, ProvedorConexao, TrocaDeCodigo } from "./nucleo";
import { validadeDoTokenMeta } from "../metaOAuth";

type Env = Record<string, string | undefined>;
const API = "https://graph.facebook.com/v20.0";

/** Mesmos escopos da conexão atual: o token do projeto precisa servir a todos os recursos de Meta do app. */
export const ESCOPOS_META = [
  "ads_management",
  "ads_read",
  "business_management",
  "pages_read_engagement",
  "pages_show_list",
  "leads_retrieval",
  "whatsapp_business_management",
  "public_profile",
];

function credenciais(env: Env) {
  return {
    appId: env.META_APP_ID || env.FACEBOOK_APP_ID || "",
    appSecret: env.META_APP_SECRET || env.FACEBOOK_APP_SECRET || "",
  };
}

async function getJson(url: string, timeoutMs = 10000): Promise<any> {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  return r.json();
}

export const provedorMeta: ProvedorConexao = {
  id: "meta",
  capacidade: "ads",
  escoposObrigatorios: ["ads_management", "ads_read"],

  habilitado(env: Env = process.env) {
    const { appId, appSecret } = credenciais(env);
    return env.CONNECTIONS_META_ENABLED === "1" && !!appId && !!appSecret;
  },

  redirectUri(env: Env = process.env) {
    const explicito = String(env.CONNECTIONS_META_REDIRECT_URI || "").trim();
    if (explicito) return explicito;
    const base = String(env.APP_URL || "https://www.mecproai.com").replace(/\/+$/, "");
    return `${base}/api/connections/callback/meta`;
  },

  urlAutorizacao(state: string, redirectUri: string, env: Env = process.env) {
    const p = new URLSearchParams({
      client_id: credenciais(env).appId,
      redirect_uri: redirectUri,
      scope: ESCOPOS_META.join(","),
      response_type: "code",
      state,
      // Mostra de novo a tela de permissões, para o usuário escolher as contas que quer liberar.
      auth_type: "rerequest",
    });
    return `https://www.facebook.com/v20.0/dialog/oauth?${p.toString()}`;
  },

  async trocarCodigo(code: string, redirectUri: string, env: Env = process.env): Promise<TrocaDeCodigo> {
    const { appId, appSecret } = credenciais(env);
    const curto = await getJson(`${API}/oauth/access_token?` + new URLSearchParams({
      client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code,
    }).toString(), 15000);
    if (!curto?.access_token) throw new Error(`troca recusada: ${curto?.error?.code ?? "sem token"}`);

    const longo = await getJson(`${API}/oauth/access_token?` + new URLSearchParams({
      grant_type: "fb_exchange_token", client_id: appId, client_secret: appSecret, fb_exchange_token: curto.access_token,
    }).toString(), 15000).catch(() => ({}));
    const token: string = longo?.access_token || curto.access_token;
    const expiresIn = longo?.access_token ? longo.expires_in : curto.expires_in;

    // Validade real (regra 12): o que a Meta informou; senão debug_token; senão desconhecida.
    let debugExpiresAt: unknown;
    if (!(typeof expiresIn === "number" && expiresIn > 0)) {
      const dbg = await getJson(`${API}/debug_token?` + new URLSearchParams({
        input_token: token, access_token: `${appId}|${appSecret}`,
      }).toString(), 8000).catch(() => null);
      debugExpiresAt = dbg?.data?.expires_at;
    }

    const perms = await getJson(`${API}/me/permissions?access_token=${encodeURIComponent(token)}`, 8000).catch(() => null);
    const scopes: string[] = Array.isArray(perms?.data)
      ? perms.data.filter((p: any) => p?.status === "granted").map((p: any) => String(p.permission))
      : [];

    return { token, expiresAt: validadeDoTokenMeta(expiresIn, debugExpiresAt), scopes };
  },

  async listarAtivos(token: string): Promise<Ativo[]> {
    const ativos: Ativo[] = [];
    let url: string | null = `${API}/me/adaccounts?` + new URLSearchParams({
      fields: "id,account_id,name,account_status,currency", limit: "100", access_token: token,
    }).toString();
    for (let pagina = 0; url && pagina < 5; pagina++) {
      const d: any = await getJson(url);
      if (d?.error) throw new Error(`adaccounts: ${d.error.code}`);
      for (const a of d?.data ?? []) {
        const id = String(a.account_id || a.id || "").replace(/^act_/, "").replace(/\D/g, "");
        if (!id || ativos.some((x) => x.id === id)) continue;
        const ativa = Number(a.account_status) === 1;
        ativos.push({ id, name: String(a.name || id), detalhe: [a.currency, ativa ? null : "inativa"].filter(Boolean).join(" · ") });
      }
      url = typeof d?.paging?.next === "string" ? d.paging.next : null;
    }
    return ativos;
  },
};

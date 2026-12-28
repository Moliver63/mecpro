/**
 * nucleo.ts — "Conectar por autorização": o fluxo comum a todos os provedores.
 *
 * Spec: docs/specs/2026-12-07-conexao-por-autorizacao.md (PR B). Resumo do que este arquivo garante:
 *  - state assinado (HMAC com OAUTH_STATE_SECRET, provedor na assinatura), 10 minutos, uso único;
 *  - a tentativa fica presa ao navegador que a iniciou (cookie mp_conn_<id>, HttpOnly);
 *  - retorno sem cookie, de outro usuário ou já usado é recusado SEM consumir a tentativa;
 *  - dono do projeto conferido no início, no retorno e na confirmação; papel admin não libera;
 *  - a lista de contas autorizadas fica no servidor; o navegador só devolve o id escolhido;
 *  - nunca escolhe a primeira conta por conta própria: com várias, o usuário escolhe; numa reconexão,
 *    a conta já ligada ao projeto é mantida se continuar na lista;
 *  - trocar a conta já ligada ao projeto exige confirmação explícita (substituir).
 *
 * Nada aqui lê ou grava api_integrations: as conexões antigas continuam como estão.
 * O banco e as chamadas ao provedor chegam por injeção (ConexoesStore / ProvedorConexao) para teste.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { aadDaConexao, cifrarToken, decifrarToken, chavePorId, cifraDisponivel } from "./cifra";

type Env = Record<string, string | undefined>;

export const VALIDADE_TENTATIVA_MS = 10 * 60 * 1000;
export const LIMITE_TENTATIVAS_POR_HORA = 10;
export const PREFIXO_COOKIE = "mp_conn_";

export type Provedor = "meta";
export type Capacidade = "ads";

export interface Ativo { id: string; name: string; detalhe?: string }

export interface TrocaDeCodigo { token: string; expiresAt: Date | null; scopes: string[] }

/** O que cada provedor implementa. O núcleo cuida do resto. */
export interface ProvedorConexao {
  id: Provedor;
  capacidade: Capacidade;
  escoposObrigatorios: string[];
  /** Credenciais do app oficial e flag de "validado" presentes. */
  habilitado(env?: Env): boolean;
  redirectUri(env?: Env): string;
  urlAutorizacao(state: string, redirectUri: string, env?: Env): string;
  trocarCodigo(code: string, redirectUri: string, env?: Env): Promise<TrocaDeCodigo>;
  listarAtivos(token: string): Promise<Ativo[]>;
}

export type StatusTentativa = "pending" | "exchanging" | "awaiting_asset" | "completed" | "failed" | "expired";

export interface Tentativa {
  id: string;
  userId: number;
  projectId: number;
  provider: string;
  capability: string;
  stateHash: string;
  bindingHash: string;
  status: StatusTentativa;
  tokenEnc: string | null;
  keyId: string | null;
  tokenExpiresAt: Date | null;
  grantedScopes: string | null;
  assets: Ativo[] | null;
  expiresAt: Date;
}

export type StatusConexao = "active" | "needs_reauth" | "revoked";

export interface ConexaoProjeto {
  projectId: number;
  userId: number;
  provider: string;
  capability: string;
  externalAssetId: string;
  externalAssetName: string | null;
  grantedScopes: string | null;
  tokenEnc: string;
  keyId: string;
  tokenExpiresAt: Date | null;
  status: StatusConexao;
  updatedAt?: Date | null;
}

export interface ConexoesStore {
  donoDoProjeto(projectId: number): Promise<number | null>;
  contarTentativasDesde(userId: number, desde: Date): Promise<number>;
  criarTentativa(t: Omit<Tentativa, "status" | "tokenEnc" | "keyId" | "tokenExpiresAt" | "grantedScopes" | "assets">): Promise<void>;
  buscarTentativa(id: string): Promise<Tentativa | null>;
  buscarTentativaPorState(stateHash: string): Promise<Tentativa | null>;
  /** pending -> exchanging, só se ainda não usada e no prazo. true = consumiu agora. */
  consumirTentativa(id: string, agora: Date): Promise<boolean>;
  marcarFalha(id: string, motivo: string): Promise<void>;
  guardarAguardandoAtivo(id: string, dados: { tokenEnc: string; keyId: string; tokenExpiresAt: Date | null; grantedScopes: string; assets: Ativo[]; expiresAt: Date }): Promise<void>;
  /** awaiting_asset -> completed (apaga o token e guarda só a conta escolhida). true = concluiu agora. */
  concluirTentativa(id: string, agora: Date, escolhido: Ativo): Promise<boolean>;
  buscarConexao(projectId: number, provider: string, capability: string): Promise<ConexaoProjeto | null>;
  /**
   * Grava a conexão do projeto. Sem `substituir`, só grava se a conta atual ainda for `esperado`
   * (null = não havia conexão). Devolve false quando outra confirmação gravou antes (corrida entre abas).
   */
  gravarConexao(c: ConexaoProjeto, condicao: { substituir: boolean; esperado: string | null }): Promise<boolean>;
  removerConexao(projectId: number, provider: string, capability: string): Promise<number>;
  listarConexoes(projectId: number): Promise<ConexaoProjeto[]>;
}

/** Codigos de ErroConexao que significam "essa tentativa nao vale mais" (URL antiga ou outra sessao), nao um defeito. */
export const TENTATIVA_OBSOLETA = new Set(["invalida", "expirada", "ja_usada", "navegador"]);

export class ErroConexao extends Error {
  constructor(public codigo: string, mensagem: string) { super(mensagem); }
}

// ── state ─────────────────────────────────────────────────────────────────────

function segredo(env: Env): string {
  return env.OAUTH_STATE_SECRET || "";
}

function assinar(base: string, provider: string, seg: string): string {
  return createHmac("sha256", seg).update(`conn:${provider}|${base}`).digest("hex").slice(0, 32);
}

export function criarStateConexao(provider: Provedor, attemptId: string, agora: number, env: Env = process.env): string {
  const seg = segredo(env);
  if (!seg) throw new ErroConexao("nao_configurado", "OAUTH_STATE_SECRET não configurado no servidor.");
  const base = `conn_${provider}_${attemptId}_${agora}`;
  return `${base}_${assinar(base, provider, seg)}`;
}

export type LeituraStateConexao =
  | { ok: true; attemptId: string; stateHash: string }
  | { ok: false; motivo: "formato" | "segredo" | "assinatura" | "expirado" };

export function lerStateConexao(state: string, provider: Provedor, agora: number, env: Env = process.env): LeituraStateConexao {
  const m = /^(conn_([a-z]+)_([0-9a-f]{24})_(\d+))_([0-9a-f]{32})$/.exec(String(state ?? ""));
  if (!m || m[2] !== provider) return { ok: false, motivo: "formato" };
  const seg = segredo(env);
  if (!seg) return { ok: false, motivo: "segredo" };
  const esperado = Buffer.from(assinar(m[1], provider, seg));
  const recebido = Buffer.from(m[5]);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) return { ok: false, motivo: "assinatura" };
  const idade = agora - Number(m[4]);
  if (idade < 0 || idade > VALIDADE_TENTATIVA_MS) return { ok: false, motivo: "expirado" };
  return { ok: true, attemptId: m[3], stateHash: hashDoState(state) };
}

export function hashDoState(state: string): string {
  return createHash("sha256").update(`state|${state}`).digest("hex");
}

function hashDoVinculo(nonce: string): string {
  return createHash("sha256").update(`vinculo|${nonce}`).digest("hex");
}

export function nomeDoCookie(attemptId: string): string {
  return `${PREFIXO_COOKIE}${attemptId}`;
}

function cookieConfere(tentativa: Tentativa, cookies: Record<string, unknown> | undefined): boolean {
  const valor = cookies?.[nomeDoCookie(tentativa.id)];
  if (typeof valor !== "string" || !valor) return false;
  const a = Buffer.from(hashDoVinculo(valor));
  const b = Buffer.from(tentativa.bindingHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

function aadTentativa(t: Pick<Tentativa, "id" | "provider" | "capability">): string {
  return aadDaConexao(["tentativa", t.id, t.provider, t.capability]);
}

export function aadDoProjeto(c: Pick<ConexaoProjeto, "projectId" | "provider" | "capability" | "externalAssetId">): string {
  return aadDaConexao([c.projectId, c.provider, c.capability, c.externalAssetId]);
}

/** O botão só aparece quando o servidor consegue fazer o fluxo inteiro com segurança. */
export function conexaoDisponivel(prov: ProvedorConexao, env: Env = process.env): boolean {
  return !!segredo(env) && cifraDisponivel(env) && prov.habilitado(env);
}

async function exigirDono(store: ConexoesStore, projectId: number, userId: number): Promise<void> {
  // Verificação própria, sem passe livre para admin: papel admin sozinho não liga conta a projeto alheio.
  const dono = await store.donoDoProjeto(projectId);
  if (dono == null || dono !== userId) throw new ErroConexao("projeto", "Projeto não encontrado.");
}

// ── iniciar ───────────────────────────────────────────────────────────────────

export interface Inicio { attemptId: string; url: string; cookieNome: string; cookieValor: string; maxAgeMs: number }

export async function iniciarConexao(args: {
  store: ConexoesStore; prov: ProvedorConexao; userId: number; projectId: number;
  agora?: number; env?: Env; attemptId?: string; nonce?: string;
}): Promise<Inicio> {
  const { store, prov, userId, projectId } = args;
  const env = args.env ?? process.env;
  const agora = args.agora ?? Date.now();
  if (!conexaoDisponivel(prov, env)) throw new ErroConexao("indisponivel", "Esta conexão ainda não está disponível.");
  await exigirDono(store, projectId, userId);
  const recentes = await store.contarTentativasDesde(userId, new Date(agora - 60 * 60 * 1000));
  if (recentes >= LIMITE_TENTATIVAS_POR_HORA) throw new ErroConexao("limite", "Muitas tentativas de conexão. Espere alguns minutos e tente de novo.");

  const attemptId = args.attemptId ?? randomBytes(12).toString("hex");
  const nonce = args.nonce ?? randomBytes(24).toString("hex");
  const state = criarStateConexao(prov.id, attemptId, agora, env);
  await store.criarTentativa({
    id: attemptId, userId, projectId, provider: prov.id, capability: prov.capacidade,
    stateHash: hashDoState(state), bindingHash: hashDoVinculo(nonce),
    expiresAt: new Date(agora + VALIDADE_TENTATIVA_MS),
  });
  return {
    attemptId,
    url: prov.urlAutorizacao(state, prov.redirectUri(env), env),
    cookieNome: nomeDoCookie(attemptId),
    cookieValor: nonce,
    maxAgeMs: VALIDADE_TENTATIVA_MS,
  };
}

// ── retorno do provedor ───────────────────────────────────────────────────────

export type ResultadoRetorno =
  | { tipo: "concluida"; projectId: number; attemptId: string; ativo: Ativo }
  | { tipo: "escolher"; projectId: number; attemptId: string }
  | { tipo: "erro"; codigo: string; projectId?: number; attemptId?: string };

export async function processarRetorno(args: {
  store: ConexoesStore; prov: ProvedorConexao; userId: number | null;
  query: { code?: unknown; state?: unknown; error?: unknown };
  cookies: Record<string, unknown> | undefined;
  agora?: number; env?: Env;
}): Promise<ResultadoRetorno> {
  const { store, prov, query, cookies } = args;
  const env = args.env ?? process.env;
  const agora = args.agora ?? Date.now();
  if (!args.userId) return { tipo: "erro", codigo: "sessao" };

  // 1. state: assinatura, provedor e prazo. Nada é consumido ainda.
  const lido = lerStateConexao(String(query.state ?? ""), prov.id, agora, env);
  if (lido.ok === false) return { tipo: "erro", codigo: lido.motivo === "expirado" ? "expirada" : "invalida" };
  const t = await store.buscarTentativaPorState(lido.stateHash);
  if (!t || t.id !== lido.attemptId || t.provider !== prov.id) return { tipo: "erro", codigo: "invalida" };

  // 2. Mesmo usuário e mesmo navegador. Falhou: recusa sem consumir (o dono legítimo ainda pode concluir).
  if (t.userId !== args.userId) return { tipo: "erro", codigo: "invalida" };
  if (!cookieConfere(t, cookies)) return { tipo: "erro", codigo: "navegador", projectId: t.projectId };
  if (t.status !== "pending") return { tipo: "erro", codigo: "ja_usada", projectId: t.projectId };
  if (t.expiresAt.getTime() <= agora) return { tipo: "erro", codigo: "expirada", projectId: t.projectId };

  // 3. Projeto ainda existe e ainda é do usuário.
  try { await exigirDono(store, t.projectId, args.userId); }
  catch { return { tipo: "erro", codigo: "projeto" }; }

  // 4. Uso único, atômico no banco.
  if (!(await store.consumirTentativa(t.id, new Date(agora)))) return { tipo: "erro", codigo: "ja_usada", projectId: t.projectId };

  const falhar = async (codigo: string): Promise<ResultadoRetorno> => {
    await store.marcarFalha(t.id, codigo).catch(() => {});
    return { tipo: "erro", codigo, projectId: t.projectId, attemptId: t.id };
  };

  if (query.error != null && query.error !== "") return falhar("cancelado");
  const code = typeof query.code === "string" ? query.code : "";
  if (!code) return falhar("invalida");

  let troca: TrocaDeCodigo;
  try { troca = await prov.trocarCodigo(code, prov.redirectUri(env), env); }
  catch { return falhar("troca"); }

  const faltando = prov.escoposObrigatorios.filter((s) => !troca.scopes.includes(s));
  if (faltando.length) return falhar("permissao");

  let ativos: Ativo[];
  try { ativos = await prov.listarAtivos(troca.token); }
  catch { return falhar("ativos"); }
  if (!ativos.length) return falhar("sem_ativos");

  let cifrado;
  try { cifrado = cifrarToken(troca.token, aadTentativa(t), env); }
  catch { return falhar("indisponivel"); }
  await store.guardarAguardandoAtivo(t.id, {
    ...cifrado, tokenExpiresAt: troca.expiresAt, grantedScopes: troca.scopes.join(","),
    assets: ativos, expiresAt: new Date(agora + VALIDADE_TENTATIVA_MS),
  });

  // 5. Escolha automática só quando não há o que escolher:
  //    - reconexão: a conta já ligada ao projeto continua na lista -> mantém;
  //    - primeira conexão com exatamente uma conta.
  //    Nunca "a primeira da lista" entre várias.
  const atual = await store.buscarConexao(t.projectId, t.provider, t.capability);
  let automatico: Ativo | undefined;
  if (atual) automatico = ativos.find((a) => a.id === atual.externalAssetId);
  else if (ativos.length === 1) automatico = ativos[0];

  if (automatico) {
    try {
      const r = await confirmarAtivo({ store, prov, userId: args.userId, attemptId: t.id, assetId: automatico.id, substituir: false, cookies, agora, env });
      if (r.ok) return { tipo: "concluida", projectId: t.projectId, attemptId: t.id, ativo: r.ativo };
    } catch (e) {
      if (e instanceof ErroConexao) return { tipo: "erro", codigo: e.codigo, projectId: t.projectId, attemptId: t.id };
      throw e;
    }
  }
  return { tipo: "escolher", projectId: t.projectId, attemptId: t.id };
}

// ── escolha da conta ──────────────────────────────────────────────────────────

async function tentativaDoNavegador(store: ConexoesStore, userId: number, attemptId: string, cookies: Record<string, unknown> | undefined, agora: number): Promise<Tentativa> {
  const t = /^[0-9a-f]{24}$/.test(attemptId) ? await store.buscarTentativa(attemptId) : null;
  if (!t || t.userId !== userId) throw new ErroConexao("invalida", "Autorização não encontrada. Clique em conectar de novo.");
  if (!cookieConfere(t, cookies)) throw new ErroConexao("navegador", "Conclua a conexão no mesmo navegador em que ela começou.");
  if (t.status === "completed") throw new ErroConexao("ja_usada", "Esta autorização já foi concluída.");
  if (t.status !== "awaiting_asset" || t.expiresAt.getTime() <= agora) {
    throw new ErroConexao("expirada", "A autorização expirou. Clique em conectar de novo.");
  }
  return t;
}

export async function ativosPendentes(args: {
  store: ConexoesStore; userId: number; attemptId: string; cookies: Record<string, unknown> | undefined; agora?: number;
}): Promise<{ projectId: number; provider: string; ativos: Ativo[]; atual: { id: string; name: string | null } | null }> {
  const agora = args.agora ?? Date.now();
  const t = await tentativaDoNavegador(args.store, args.userId, args.attemptId, args.cookies, agora);
  await exigirDono(args.store, t.projectId, args.userId);
  const atual = await args.store.buscarConexao(t.projectId, t.provider, t.capability);
  return {
    projectId: t.projectId,
    provider: t.provider,
    ativos: t.assets ?? [],
    atual: atual ? { id: atual.externalAssetId, name: atual.externalAssetName } : null,
  };
}

/**
 * O que o painel pergunta ao voltar da Meta. Tentativa que nao vale mais (inexistente, de outro usuario,
 * vencida, ja usada, de outro navegador) nao e erro: devolve `obsoleta` e o painel limpa a URL e mostra a
 * conexao real do projeto. Para quem nao e dono o corpo e identico em id inexistente e tentativa alheia
 * (sempre 'invalida'), entao nao da para enumerar tentativas. Erros reais (projeto, indisponivel) continuam erros.
 */
export async function ativosPendentesOuObsoleta(args: Parameters<typeof ativosPendentes>[0]) {
  try {
    return await ativosPendentes(args);
  } catch (e) {
    if (e instanceof ErroConexao && TENTATIVA_OBSOLETA.has(e.codigo)) {
      return { obsoleta: true as const, codigo: e.codigo, projectId: null, provider: null, ativos: [], atual: null };
    }
    throw e;
  }
}

export type ResultadoConfirmacao =
  | { ok: true; projectId: number; ativo: Ativo; idempotente: boolean }
  | { ok: false; codigo: "substituir"; atual: { id: string; name: string | null } };

export async function confirmarAtivo(args: {
  store: ConexoesStore; prov: ProvedorConexao; userId: number; attemptId: string; assetId: string; substituir: boolean;
  cookies: Record<string, unknown> | undefined; agora?: number; env?: Env;
}): Promise<ResultadoConfirmacao> {
  const { store } = args;
  const env = args.env ?? process.env;
  const agora = args.agora ?? Date.now();

  const t = await store.buscarTentativa(args.attemptId).catch(() => null);
  // Repetir a confirmação depois de concluída não duplica nada: devolve o que já está gravado.
  // Só é "já feito" se o projeto estiver de fato gravado nesta conta (a aba que perdeu uma corrida, ou
  // uma confirmação repetida depois de desconectar, não recebe "ok").
  if (t && t.status === "completed" && t.userId === args.userId && cookieConfere(t, args.cookies) && t.assets?.[0]?.id === args.assetId) {
    const gravada = await store.buscarConexao(t.projectId, t.provider, t.capability);
    if (gravada?.externalAssetId === args.assetId) return { ok: true, projectId: t.projectId, ativo: t.assets[0], idempotente: true };
    throw new ErroConexao("conflito", "Este projeto está ligado a outra conta agora. Atualize a página e confira.");
  }

  const tentativa = await tentativaDoNavegador(store, args.userId, args.attemptId, args.cookies, agora);
  if (tentativa.provider !== args.prov.id) throw new ErroConexao("invalida", "Autorização não encontrada.");
  await exigirDono(store, tentativa.projectId, args.userId);

  // A conta tem de estar na lista que o próprio servidor recebeu do provedor.
  const ativo = (tentativa.assets ?? []).find((a) => a.id === args.assetId);
  if (!ativo) throw new ErroConexao("ativo", "Esta conta não está entre as que você autorizou.");

  const atual = await store.buscarConexao(tentativa.projectId, tentativa.provider, tentativa.capability);
  if (atual && atual.externalAssetId !== ativo.id && !args.substituir) {
    return { ok: false, codigo: "substituir", atual: { id: atual.externalAssetId, name: atual.externalAssetName } };
  }

  const token = decifrarToken(tentativa.tokenEnc, tentativa.keyId, aadTentativa(tentativa), env);
  if (!token) throw new ErroConexao("expirada", "A autorização expirou. Clique em conectar de novo.");

  // Concluir antes de gravar: entre duas confirmações simultâneas, só uma passa daqui.
  if (!(await store.concluirTentativa(tentativa.id, new Date(agora), ativo))) {
    // Clique duplo: a outra confirmação desta mesma tentativa escolheu a mesma conta.
    // Clique duplo: espera a outra confirmação gravar e só responde "ok" se o projeto ficou nesta conta.
    const depois = await store.buscarTentativa(tentativa.id).catch(() => null);
    if (depois?.status === "completed" && depois.assets?.[0]?.id === ativo.id) {
      for (let i = 0; i < 20; i++) {
        const c = await store.buscarConexao(tentativa.projectId, tentativa.provider, tentativa.capability);
        if (c?.externalAssetId === ativo.id) return { ok: true, projectId: tentativa.projectId, ativo, idempotente: true };
        if (c) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new ErroConexao("conflito", "Este projeto está ligado a outra conta agora. Atualize a página e confira.");
    }
    throw new ErroConexao("ja_usada", "Esta autorização já foi usada. Clique em conectar de novo.");
  }

  const base = { projectId: tentativa.projectId, provider: tentativa.provider, capability: tentativa.capability, externalAssetId: ativo.id };
  const cifrado = cifrarToken(token, aadDoProjeto(base), env);
  const gravou = await store.gravarConexao({
    ...base,
    userId: args.userId,
    externalAssetName: ativo.name || null,
    grantedScopes: tentativa.grantedScopes,
    tokenEnc: cifrado.tokenEnc,
    keyId: cifrado.keyId,
    tokenExpiresAt: tentativa.tokenExpiresAt,
    status: "active",
  }, { substituir: args.substituir, esperado: atual?.externalAssetId ?? null });
  if (!gravou) {
    const agoraNoBanco = await store.buscarConexao(tentativa.projectId, tentativa.provider, tentativa.capability);
    if (agoraNoBanco?.externalAssetId === ativo.id) return { ok: true, projectId: tentativa.projectId, ativo, idempotente: true };
    throw new ErroConexao("conflito", "Outra janela acabou de ligar outra conta a este projeto. Atualize a página e confira.");
  }
  return { ok: true, projectId: tentativa.projectId, ativo, idempotente: false };
}

// ── leitura ───────────────────────────────────────────────────────────────────

/** "Válida" = active, validade futura (ou sem validade) e chave disponível. Calculado na leitura. */
export function estadoEfetivo(c: Pick<ConexaoProjeto, "status" | "tokenExpiresAt" | "keyId">, agora = Date.now(), env: Env = process.env): StatusConexao {
  if (c.status !== "active") return c.status;
  if (c.tokenExpiresAt && c.tokenExpiresAt.getTime() <= agora) return "needs_reauth";
  if (!chavePorId(c.keyId, env)) return "needs_reauth";
  return "active";
}

/** Token de uma conexão de projeto válida, ou null. */
export function tokenDaConexao(c: ConexaoProjeto, agora = Date.now(), env: Env = process.env): string | null {
  if (estadoEfetivo(c, agora, env) !== "active") return null;
  return decifrarToken(c.tokenEnc, c.keyId, aadDoProjeto(c), env);
}

export async function desconectar(args: { store: ConexoesStore; userId: number; projectId: number; provider: string; capability: string }): Promise<boolean> {
  await exigirDono(args.store, args.projectId, args.userId);
  // Só a conexão deste projeto. api_integrations e outros projetos não são tocados.
  return (await args.store.removerConexao(args.projectId, args.provider, args.capability)) > 0;
}

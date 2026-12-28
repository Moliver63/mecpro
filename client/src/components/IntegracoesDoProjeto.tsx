/**
 * IntegracoesDoProjeto — "Conectar por autorização" dentro do projeto (spec 2026-12-07, PR B).
 *
 * O botão leva a /api/connections/start/meta (rota do servidor). A Meta devolve para
 * /api/connections/callback/meta, que confere tudo e manda de volta para /projects/:id com:
 *   ?conexao=ok                 conectado sem precisar escolher
 *   ?conexao=<id da tentativa>  precisa escolher a conta de anúncios
 *   ?conexao_erro=<código>      algo deu errado; nada foi gravado
 *
 * Só aparece quando o servidor libera a opção (flag CONNECTIONS_META_ENABLED) ou quando o projeto já tem
 * conexão. Com a opção desligada, a página do projeto fica como antes.
 */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";

const MENSAGEM_DE_ERRO: Record<string, string> = {
  cancelado: "Você cancelou a autorização na Meta. Nada foi alterado.",
  permissao: "A Meta não liberou as permissões de anúncios. Conecte de novo e deixe marcadas as permissões de gerenciar e ler anúncios.",
  sem_ativos: "Sua conta do Facebook não tem nenhuma conta de anúncios liberada para o MecProAI.",
  expirada: "A autorização expirou. Ela vale por 10 minutos. Clique em conectar de novo.",
  ja_usada: "Esta autorização já foi usada. Clique em conectar de novo.",
  navegador: "Conclua a conexão no mesmo navegador em que você clicou em conectar.",
  limite: "Muitas tentativas em pouco tempo. Espere alguns minutos e tente de novo.",
  indisponivel: "A conexão por autorização não está disponível agora.",
  troca: "A Meta não confirmou a autorização. Tente de novo em instantes.",
  ativos: "Não consegui listar suas contas de anúncios na Meta. Tente de novo em instantes.",
  projeto: "Projeto não encontrado.",
  conflito: "Este projeto acabou de ser ligado a outra conta em outra janela. Confira abaixo qual conta ficou.",
};

function lerRetorno(): { conexao: string | null; erro: string | null; paginaLimpa: boolean } {
  if (typeof window === "undefined") return { conexao: null, erro: null, paginaLimpa: false };
  const q = new URLSearchParams(window.location.search);
  return { conexao: q.get("conexao"), erro: q.get("conexao_erro"), paginaLimpa: q.get("pagina") === "limpa" };
}

function limparRetorno() {
  const url = new URL(window.location.href);
  for (const k of ["conexao", "conexao_erro", "provedor", "pagina"]) url.searchParams.delete(k);
  window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
}

function dataCurta(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("pt-BR");
}

const estilo = {
  secao: { marginTop: 28 } as const,
  titulo: { fontSize: 13, fontWeight: 800, color: "var(--black)", letterSpacing: ".3px", marginBottom: 10 } as const,
  linha: { display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" as const },
  logo: { width: 44, height: 44, borderRadius: 12, background: "#eef2ff", color: "#1d4ed8", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: 16, flexShrink: 0 } as const,
  nome: { fontSize: 15, fontWeight: 800, color: "var(--black)" } as const,
  sub: { fontSize: 12, color: "var(--muted)", lineHeight: 1.5 } as const,
  aviso: { marginTop: 12, padding: "10px 12px", borderRadius: 10, fontSize: 13, lineHeight: 1.5 } as const,
  opcao: (ativo: boolean) => ({
    display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 10, cursor: "pointer",
    border: `1px solid ${ativo ? "#1d4ed8" : "var(--border2)"}`, background: ativo ? "#eff6ff" : "white",
  }) as const,
};

function Selo({ rotulo, tom }: { rotulo: string; tom: "ok" | "aviso" | "neutro" }) {
  const ok = tom === "ok";
  return (
    <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 20,
      background: ok ? "var(--green-l)" : tom === "aviso" ? "#fef3c7" : "#f1f5f9", color: ok ? "var(--green-d)" : tom === "aviso" ? "#92400e" : "#475569" }}>
      {rotulo}
    </span>
  );
}

export default function IntegracoesDoProjeto({ projectId }: { projectId: number }) {
  const utils = (trpc as any).useUtils?.() ?? (trpc as any).useContext?.();
  const status = (trpc as any).connections?.status?.useQuery?.({ projectId }, { enabled: !!projectId, retry: false }) ?? { data: null };
  const retorno = useMemo(lerRetorno, []);
  const tentativa = retorno.conexao && /^[0-9a-f]{24}$/.test(retorno.conexao) ? retorno.conexao : null;
  const [escolhendo, setEscolhendo] = useState<string | null>(tentativa);
  const [escolhida, setEscolhida] = useState<string>("");
  const [substituir, setSubstituir] = useState<{ id: string; name: string | null } | null>(null);
  const [confirmandoSaida, setConfirmandoSaida] = useState(false);

  const pendentes = (trpc as any).connections?.pendentes?.useQuery?.(
    { attemptId: escolhendo || "" },
    { enabled: !!escolhendo, retry: false, refetchOnWindowFocus: false },
  ) ?? { data: null, error: null, isLoading: false };

  const recarregar = () => utils?.connections?.status?.invalidate?.({ projectId });

  const confirmar = (trpc as any).connections?.confirmar?.useMutation?.({
    onSuccess: (r: any) => {
      if (!r?.ok && r?.precisaSubstituir) { setSubstituir(r.atual); return; }
      toast.success(`Conta "${r.ativo?.name}" conectada a este projeto.`);
      if (r.paginaLimpa) toast.info("A Página do Facebook salva neste projeto não pertence a esta conta. Escolha a Página de novo no perfil do cliente.");
      setEscolhendo(null); setSubstituir(null); recarregar();
    },
    onError: (e: any) => { toast.error(e?.message || "Não consegui concluir a conexão."); setEscolhendo(null); },
  }) ?? { mutate: () => {}, isPending: false };

  const sair = (trpc as any).connections?.desconectar?.useMutation?.({
    onSuccess: () => { toast.success("Conexão removida deste projeto. Os outros projetos não mudaram."); setConfirmandoSaida(false); recarregar(); },
    onError: (e: any) => toast.error(e?.message || "Não consegui desconectar."),
  }) ?? { mutate: () => {}, isPending: false };

  useEffect(() => {
    if (retorno.conexao === "ok") toast.success("Meta Ads conectada a este projeto.");
    if (retorno.paginaLimpa) toast.info("A Página do Facebook salva neste projeto não pertence a esta conta. Escolha a Página de novo no perfil do cliente.");
    if (retorno.erro) toast.error(MENSAGEM_DE_ERRO[retorno.erro] || "Autorização inválida. Clique em conectar de novo.");
    if (retorno.conexao || retorno.erro) limparRetorno();
  }, [retorno]);

  // URL antiga (?conexao=<id>) de tentativa que nao vale mais: limpa sem toast vermelho e mostra o estado real.
  const [avisoObsoleta, setAvisoObsoleta] = useState(false);
  useEffect(() => {
    if (pendentes.data?.obsoleta) { setEscolhendo(null); setAvisoObsoleta(true); limparRetorno(); recarregar(); }
  }, [pendentes.data]);

  useEffect(() => {
    if (pendentes.error) { toast.error(pendentes.error.message); setEscolhendo(null); }
  }, [pendentes.error]);

  useEffect(() => {
    const atual = pendentes.data?.atual?.id;
    const lista: any[] = pendentes.data?.ativos ?? [];
    if (!escolhida && atual && lista.some((a) => a.id === atual)) setEscolhida(atual);
  }, [pendentes.data, escolhida]);

  const dados = status.data;
  const meta = dados?.conexoes?.find((c: any) => c.provider === "meta");
  const disponivel = !!dados?.disponivel?.meta;
  if (!dados || (!disponivel && !meta && !escolhendo)) return null;

  const urlConectar = `/api/connections/start/meta?projectId=${projectId}`;
  const lista: any[] = pendentes.data?.ativos ?? [];

  return (
    <div style={estilo.secao}>
      <div style={estilo.titulo}>INTEGRAÇÕES DO PROJETO</div>
      <div className="card">
        {avisoObsoleta && (
          <div style={{ ...estilo.aviso, marginTop: 0, marginBottom: 12, background: "#f1f5f9", color: "#334155" }} role="status">
            Aquela tentativa de autorização não está mais ativa (link antigo ou outra sessão). Abaixo está a conexão real deste projeto.
            <button className="btn btn-sm btn-ghost" style={{ marginLeft: 8 }} onClick={() => setAvisoObsoleta(false)}>Entendi</button>
          </div>
        )}
        <div style={estilo.linha}>
          <div style={estilo.logo} aria-hidden>M</div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 2 }}>
              <span style={estilo.nome}>Meta Ads</span>
              {dados.estadoMeta && <Selo rotulo={dados.estadoMeta.rotulo} tom={dados.estadoMeta.tom} />}
            </div>
            {meta ? (
              <div style={estilo.sub}>
                Conta de anúncios: <strong style={{ color: "var(--dark)" }}>{meta.ativoNome || meta.ativoId}</strong> ({meta.ativoId})
                {dataCurta(meta.validaAte) ? <> · autorização válida até {dataCurta(meta.validaAte)}</> : null}
                <br />{meta.estado === "active" ? "Publicação, métricas e públicos deste projeto usam esta conta." : dados.estadoMeta?.mensagem}
                {meta.estado !== "active" && dados.estadoMeta?.passo && <><br /><strong style={{ color: "var(--dark)" }}>{dados.estadoMeta.passo}</strong></>}
              </div>
            ) : (
              <div style={estilo.sub}>
                {dados.estadoMeta?.mensagem ?? "Autorize o app oficial do MecProAI na Meta e escolha a conta de anúncios deste projeto. Sem token e sem senha."}
                {dados.estadoMeta?.passo && <><br /><strong style={{ color: "var(--dark)" }}>{dados.estadoMeta.passo}</strong></>}
              </div>
            )}
          </div>
          <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            {meta ? (
              <>
                {disponivel && (
                  <a className={`btn btn-sm ${meta.estado === "active" ? "btn-ghost" : "btn-primary"}`} href={urlConectar}>
                    {meta.estado === "active" ? "Reautorizar" : "Reautorizar agora"}
                  </a>
                )}
                <button className="btn btn-sm btn-ghost" onClick={() => setConfirmandoSaida(true)} style={{ color: "var(--red)" }}>
                  Desconectar
                </button>
              </>
            ) : (
              <a className="btn btn-sm btn-primary" href={urlConectar}>Conectar por autorização</a>
            )}
          </div>
        </div>

        {meta && meta.estado !== "active" && (
          <div style={{ ...estilo.aviso, background: "#fffbeb", color: "#92400e", border: "1px solid #fde68a" }}>
            A autorização deste projeto venceu ou foi revogada. Até você reautorizar, publicação e métricas deste projeto ficam paradas. Elas não passam a usar outra conta.
          </div>
        )}

        {confirmandoSaida && (
          <div style={{ ...estilo.aviso, background: "#fef2f2", color: "#991b1b", border: "1px solid #fecaca" }}>
            Desconectar remove a conta só deste projeto. Campanhas já publicadas continuam na Meta. Depois disso, o projeto volta a usar a conta Meta de Configurações, se houver.
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button className="btn btn-sm btn-ghost" onClick={() => setConfirmandoSaida(false)}>Cancelar</button>
              <button className="btn btn-sm" style={{ background: "var(--red)", color: "white" }} disabled={sair.isPending}
                onClick={() => sair.mutate({ projectId, provider: "meta" })}>
                {sair.isPending ? "Desconectando..." : "Desconectar deste projeto"}
              </button>
            </div>
          </div>
        )}

        {escolhendo && (
          <div style={{ marginTop: 16, borderTop: "1px solid var(--border)", paddingTop: 14 }}>
            <div style={{ fontSize: 14, fontWeight: 800, color: "var(--black)", marginBottom: 4 }}>Qual conta de anúncios este projeto vai usar?</div>
            <div style={{ ...estilo.sub, marginBottom: 10 }}>Você liberou mais de uma conta. Escolha uma. A lista vale por 10 minutos.</div>
            {pendentes.isLoading ? (
              <div style={estilo.sub}>Carregando contas...</div>
            ) : (
              <div role="radiogroup" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {lista.map((a) => (
                  <label key={a.id} style={estilo.opcao(escolhida === a.id)}>
                    <input type="radio" name="conta-meta" checked={escolhida === a.id} onChange={() => { setEscolhida(a.id); setSubstituir(null); }} />
                    <span style={{ flex: 1 }}>
                      <span style={{ fontWeight: 700, color: "var(--black)" }}>{a.name}</span>
                      <span style={{ ...estilo.sub, marginLeft: 8 }}>{a.id}{a.detalhe ? ` · ${a.detalhe}` : ""}</span>
                    </span>
                    {pendentes.data?.atual?.id === a.id && <span style={{ fontSize: 11, color: "var(--muted)" }}>atual</span>}
                  </label>
                ))}
              </div>
            )}
            {substituir && (
              <div style={{ ...estilo.aviso, background: "#fffbeb", color: "#92400e", border: "1px solid #fde68a" }}>
                Este projeto já usa a conta <strong>{substituir.name || substituir.id}</strong>. Trocar muda onde as próximas publicações e métricas deste projeto acontecem. Campanhas já publicadas ficam na conta antiga.
              </div>
            )}
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button className="btn btn-sm btn-ghost" onClick={() => { setEscolhendo(null); setSubstituir(null); }}>Cancelar</button>
              <button className="btn btn-sm btn-primary" disabled={!escolhida || confirmar.isPending}
                onClick={() => confirmar.mutate({ provider: "meta", attemptId: escolhendo, assetId: escolhida, substituir: !!substituir })}>
                {confirmar.isPending ? "Conectando..." : substituir ? "Trocar para esta conta" : "Usar esta conta"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

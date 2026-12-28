import { Esqueleto } from "@/components/Esqueleto";
import { useState } from "react";
import BackButton from "@/components/BackButton";
import { useLocation } from "wouter";
import Layout from "@/components/layout/Layout";
import { useAuth } from "@/hooks/useAuth";
import { trpc } from "@/lib/trpc";

const TABS = ["Conta", "Segurança", "Notificações", "Integrações", "API"];

function McpConnectionStatus() {
  const utils = trpc.useUtils();
  const { data: connection, isLoading } = trpc.admin.oauthConnectionStatus.useQuery();
  const revoke = trpc.admin.revokeOAuthConnection.useMutation({
    onSuccess: () => utils.admin.oauthConnectionStatus.invalidate(),
  });

  if (isLoading) return <div style={{ marginBottom: 12 }}><Esqueleto altura={14} largura={220} /><style>{"@keyframes esqueleto{0%{background-position:200% 0}100%{background-position:-200% 0}}"}</style></div>;

  if (!connection) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--muted)", marginBottom: 12 }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#d1d1d6", display: "inline-block" }} />
        Não conectado ainda
      </div>
    );
  }

  const connectedDate = new Date(connection.connectedAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--black)" }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--green)", display: "inline-block" }} />
        <strong>Conectado</strong> desde {connectedDate}
      </div>
      <button
        onClick={() => { if (confirm("Desconectar o Claude da sua conta MecProAI?")) revoke.mutate(); }}
        disabled={revoke.isPending}
        style={{ background: "transparent", border: "1px solid var(--border)", borderRadius: 8, padding: "5px 10px", fontSize: 11, fontWeight: 700, color: "var(--muted)", cursor: "pointer", fontFamily: "inherit" }}>
        {revoke.isPending ? "..." : "Desconectar"}
      </button>
    </div>
  );
}

const ROTULO_MOTIVO: Record<string, string> = { ok: "disponível", nao_configurado: "não configurado", em_pausa: "em pausa", sem_chave_disponivel: "sem chave disponível" };

type Selo = { texto: string; fundo: string; cor: string };
function selinhoDaIA(estado: string | undefined, carregando: boolean, erro: boolean): Selo {
  if (carregando) return { texto: "Verificando", fundo: "#f3f4f6", cor: "#6b7280" };
  if (erro || !estado) return { texto: "Sem leitura", fundo: "#f3f4f6", cor: "#6b7280" };
  if (estado === "ativo") return { texto: "✓ Ativo", fundo: "var(--green-xl)", cor: "var(--green-dk)" };
  if (estado === "instavel") return { texto: "⚠ Instável", fundo: "#fef9c3", cor: "#713f12" };
  return { texto: "✕ Fora do ar", fundo: "#fee2e2", cor: "#991b1b" };
}
function selinhoDeConfiguracao(valor: string | undefined, carregando: boolean, erro: boolean): Selo {
  if (carregando) return { texto: "Verificando", fundo: "#f3f4f6", cor: "#6b7280" };
  if (erro || !valor) return { texto: "Sem leitura", fundo: "#f3f4f6", cor: "#6b7280" };
  // "Configurado" nao afirma que o servico externo esta no ar.
  return valor === "configurado" ? { texto: "Configurado", fundo: "var(--green-xl)", cor: "var(--green-dk)" } : { texto: "Não configurado", fundo: "#fef9c3", cor: "#713f12" };
}
function SelinhoDeEstado({ texto, fundo, cor }: Selo) {
  return <span style={{ fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 6, background: fundo, color: cor }}>{texto}</span>;
}

export default function Settings() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const [tab, setTab] = useState("Conta");
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyScope, setNewKeyScope] = useState<"read" | "write" | "publish">("read");
  const [copiedKey,  setCopiedKey]  = useState<string | null>(null);
  const [showNewKey, setShowNewKey] = useState<string | null>(null);
  const { data: integrations } = trpc.integrations.list.useQuery();
  const { data: saude, isLoading: saudeCarregando, isError: saudeErro } = (trpc as any).servicos.saude.useQuery(undefined, { refetchInterval: 60_000, retry: false });
  const { data: apiKeys, refetch: refetchKeys } = (trpc as any).admin?.listApiKeys?.useQuery?.() ?? { data: [], refetch: () => {} };
  const activeKeysCount = (apiKeys || []).filter((k: any) => k.active).length;
  const createKey = (trpc as any).admin?.createApiKey?.useMutation?.({
    onSuccess: (data: any) => { setShowNewKey(data.key); setNewKeyName(""); setNewKeyScope("read"); refetchKeys?.(); },
    onError:   (e: any)    => alert(e.message),
  }) ?? { mutate: () => {}, isPending: false };
  const revokeKey = (trpc as any).admin?.revokeApiKey?.useMutation?.({
    onSuccess: () => refetchKeys?.(),
    onError:   (e: any) => alert(e.message),
  }) ?? { mutate: () => {} };
  const deleteKey = (trpc as any).admin?.deleteApiKey?.useMutation?.({
    onSuccess: () => refetchKeys?.(),
    onError:   (e: any) => alert(e.message),
  }) ?? { mutate: () => {} };
  // Mesma fonte do painel do projeto (shared/metaConnectionState.ts, via connections.resumoDaConta).
  const resumoMeta = (trpc as any).connections?.resumoDaConta?.useQuery?.(undefined, { retry: false })?.data as
    | { contaAtiva: boolean; projetosAtivos: number; rotulo: string; tom: "ok" | "aviso" | "neutro"; detalhe: string } | undefined;
  const metaConnected = resumoMeta ? resumoMeta.tom === "ok" : (integrations as any[])?.some(i => i.provider === "meta" && i.isActive);
  const [saved, setSaved] = useState(false);
  const [form, setForm] = useState({ name: user?.name || "", email: user?.email || "" });
  const [pwForm, setPwForm] = useState({ current: "", next: "", confirm: "" });
  const [notif, setNotif] = useState({ email_campaigns: true, email_analysis: true, email_system: false, browser: true });

  const updateProfile = trpc.auth.updateProfile?.useMutation?.({
    onSuccess: () => { setSaved(true); setTimeout(() => setSaved(false), 2500); }
  });

  // B04 FIX: alteração de senha real via tRPC
  const [pwError, setPwError] = useState("");
  const [pwSuccess, setPwSuccess] = useState(false);
  const [pwSessaoAntiga, setPwSessaoAntiga] = useState(false); // pede novo login pelo Google
  const temSenha = (trpc as any).auth?.hasPassword?.useQuery?.(undefined, { retry: false });
  const semSenha = temSenha?.data?.hasPassword === false; // conta criada pelo Google
  const definirSenha = (trpc as any).auth?.setInitialPassword?.useMutation?.({
    onSuccess: () => {
      setPwSuccess(true); setPwError("");
      setPwForm({ current: "", next: "", confirm: "" });
      temSenha?.refetch?.();
      setTimeout(() => setPwSuccess(false), 3000);
    },
    onError: (err: any) => { setPwError(err.message || "Não consegui definir a senha."); setPwSessaoAntiga(err?.data?.code === "FORBIDDEN"); },
  });
  const changePassword = trpc.auth.changePassword?.useMutation?.({
    onSuccess: () => {
      setPwSuccess(true);
      setPwError("");
      setPwForm({ current: "", next: "", confirm: "" });
      setTimeout(() => setPwSuccess(false), 3000);
    },
    onError: (err: any) => setPwError(err.message || "Erro ao alterar senha"),
  });

  function TabBtn({ label }: { label: string; key?: string }) {
    return (
      <button onClick={() => setTab(label)} style={{
        padding: "8px 18px", borderRadius: 8, border: "none", cursor: "pointer", fontSize: 13, fontWeight: 600,
        background: tab === label ? "var(--navy)" : "transparent",
        color: tab === label ? "white" : "var(--muted)",
        transition: "all .15s"
      }}>{label}</button>
    );
  }

  return (
    <Layout>
      <BackButton to="/dashboard" label="Dashboard" style={{ marginBottom: 20 }} />
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontFamily: "var(--font-display)", fontSize: 24, fontWeight: 800, color: "var(--black)", marginBottom: 4 }}>Configurações</h1>
        <p style={{ fontSize: 13, color: "var(--muted)" }}>Gerencie sua conta e preferências</p>
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", gap: 4, background: "var(--off)", borderRadius: 10, padding: 4, marginBottom: 24, width: "fit-content" }}>
        {TABS.map(t => <TabBtn key={t} label={t} />)}
      </div>

      {/* Conta */}
      {tab === "Conta" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
          <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 16, padding: 24 }}>
            <p style={{ fontSize: 14, fontWeight: 800, color: "var(--black)", marginBottom: 20, fontFamily: "var(--font-display)" }}>Informações pessoais</p>

            {/* Avatar */}
            <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 24 }}>
              <div style={{ width: 64, height: 64, borderRadius: "50%", background: "var(--navy)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, color: "white", fontWeight: 800 }}>
                {(user?.name || "U")[0].toUpperCase()}
              </div>
              <div>
                <p style={{ fontSize: 14, fontWeight: 700, color: "var(--black)" }}>{user?.name || "Usuário"}</p>
                <p style={{ fontSize: 12, color: "var(--muted)" }}>{user?.email}</p>
                <span style={{ fontSize: 10, fontWeight: 700, background: "var(--green-xl)", color: "var(--green-dk)", padding: "2px 8px", borderRadius: 4 }}>
                  {(user as any)?.role || "user"}
                </span>
              </div>
            </div>

            <label style={{ fontSize: 12, fontWeight: 700, color: "var(--black)", display: "block", marginBottom: 6 }}>Nome</label>
            <input className="input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} style={{ width: "100%", marginBottom: 16 }} />

            <label style={{ fontSize: 12, fontWeight: 700, color: "var(--black)", display: "block", marginBottom: 6 }}>E-mail</label>
            <input className="input" value={form.email} disabled style={{ width: "100%", marginBottom: 20, opacity: .6 }} />
            <p style={{ fontSize: 11, color: "var(--muted)", marginBottom: 20 }}>O e-mail não pode ser alterado por aqui.</p>

            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              {saved && <span style={{ fontSize: 13, color: "var(--green-d)", fontWeight: 600 }}>✓ Salvo!</span>}
              <button className="btn btn-md btn-green" onClick={() => updateProfile?.mutate?.(form)}>Salvar alterações</button>
            </div>
          </div>

          {/* Info do plano */}
          <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 16, padding: 24 }}>
            <p style={{ fontSize: 14, fontWeight: 800, color: "var(--black)", marginBottom: 20, fontFamily: "var(--font-display)" }}>Plano atual</p>
            <div style={{ background: "var(--navy)", borderRadius: 12, padding: 20, marginBottom: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <span style={{ fontSize: 18, fontWeight: 800, color: "white", fontFamily: "var(--font-display)", textTransform: "capitalize" }}>
                  {(user as any)?.plan || "Free"}
                </span>
                <span style={{ fontSize: 11, background: "var(--green)", color: "white", fontWeight: 700, padding: "3px 10px", borderRadius: 6 }}>ATIVO</span>
              </div>
              <p style={{ fontSize: 12, color: "rgba(255,255,255,.6)" }}>Membro desde {user ? new Date((user as any).createdAt || Date.now()).toLocaleDateString("pt-BR") : "—"}</p>
            </div>
            <a href="/my-subscription" style={{ display: "block", textAlign: "center", background: "var(--green-l)", color: "var(--green-d)", fontWeight: 700, fontSize: 13, padding: "10px", borderRadius: 10, textDecoration: "none" }}>
              Ver assinatura completa →
            </a>
          </div>
        </div>
      )}

      {/* Segurança */}
      {tab === "Segurança" && (
      <div style={{ maxWidth: 480 }}>
          <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 16, padding: 24, marginBottom: 16 }}>
            <p style={{ fontSize: 14, fontWeight: 800, color: "var(--black)", marginBottom: 20, fontFamily: "var(--font-display)" }}>{semSenha ? "Definir senha" : "Alterar senha"}</p>
            {semSenha && (
              <p style={{ fontSize: 12, color: "var(--muted)", margin: "-8px 0 16px", lineHeight: 1.5 }}>
                Sua conta entrou pelo Google e ainda não tem senha. Defina uma para também poder entrar com e-mail e senha. O login com Google continua funcionando.
              </p>
            )}
            {["current", "next", "confirm"].filter(k => !(semSenha && k === "current")).map((k) => (
              <div key={k} style={{ marginBottom: 16 }}>
                <label style={{ fontSize: 12, fontWeight: 700, color: "var(--black)", display: "block", marginBottom: 6 }}>
                  {({ current: "Senha atual", next: "Nova senha", confirm: "Confirmar nova senha" } as any)[k]}
                </label>
                <input type="password" className="input" style={{ width: "100%" }}
                  value={(pwForm as any)[k]}
                  onChange={e => setPwForm(f => ({ ...f, [k]: e.target.value }))} />
              </div>
            ))}
            {pwError && (
              <div style={{ background:"#fef2f2", border:"1px solid #fecaca", borderRadius:8, padding:"10px 14px", fontSize:13, color:"#dc2626", marginBottom:12 }}>
                ⚠️ {pwError}
                {pwSessaoAntiga && (
                  <div style={{ marginTop: 8 }}>
                    <a className="btn btn-sm btn-primary" href="/api/auth/google?redirect=%2Fsettings">Entrar de novo pelo Google</a>
                  </div>
                )}
              </div>
            )}
            {pwSuccess && (
              <div style={{ background:"#f0fdf4", border:"1px solid #bbf7d0", borderRadius:8, padding:"10px 14px", fontSize:13, color:"#15803d", marginBottom:12 }}>
                ✓ Senha salva com sucesso!
              </div>
            )}
            <button className="btn btn-md btn-green"
              disabled={(!semSenha && !pwForm.current) || pwForm.next !== pwForm.confirm || pwForm.next.length < 8 || changePassword?.isPending || definirSenha?.isPending}
              onClick={() => {
                setPwError("");
                if (semSenha) definirSenha?.mutate?.({ next: pwForm.next });
                else changePassword?.mutate?.({ current: pwForm.current, next: pwForm.next });
              }}>
              {changePassword?.isPending || definirSenha?.isPending ? "Salvando..." : semSenha ? "Definir senha" : "Atualizar senha"}
            </button>
          </div>

          <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 16, padding: 24 }}>
            <p style={{ fontSize: 14, fontWeight: 800, color: "var(--black)", marginBottom: 12, fontFamily: "var(--font-display)" }}>Login social</p>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 0", borderBottom: "1px solid var(--border)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 20 }}>🔵</span>
                <div>
                  <p style={{ fontSize: 13, fontWeight: 700, color: "var(--black)" }}>Google</p>
                  <p style={{ fontSize: 12, color: (user as any)?.loginMethod === "google" ? "var(--green-d)" : "var(--muted)" }}>
                    {(user as any)?.loginMethod === "google" ? "✓ Conectado" : "Não conectado"}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Notificações */}
      {tab === "Notificações" && (
        <div style={{ maxWidth: 520 }}>
          <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 16, padding: 24 }}>
            <p style={{ fontSize: 14, fontWeight: 800, color: "var(--black)", marginBottom: 20, fontFamily: "var(--font-display)" }}>Preferências de notificação</p>
            {[
              { k: "email_campaigns", label: "Campanhas geradas", desc: "Quando uma campanha com IA é concluída" },
              { k: "email_analysis",  label: "Análises prontas",  desc: "Quando a análise de concorrentes é concluída" },
              { k: "email_system",    label: "Avisos do sistema", desc: "Atualizações, manutenção, novidades" },
              { k: "browser",         label: "Notificações no browser", desc: "Alertas em tempo real" },
            ].map(n => (
              <div key={n.k} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "14px 0", borderBottom: "1px solid var(--border)" }}>
                <div>
                  <p style={{ fontSize: 13, fontWeight: 700, color: "var(--black)", marginBottom: 2 }}>{n.label}</p>
                  <p style={{ fontSize: 12, color: "var(--muted)" }}>{n.desc}</p>
                </div>
                <div onClick={() => setNotif(prev => ({ ...prev, [n.k]: !(prev as any)[n.k] }))}
                  style={{ width: 44, height: 24, borderRadius: 12, background: (notif as any)[n.k] ? "var(--green)" : "#e2e8f0", cursor: "pointer", position: "relative", transition: "all .2s" }}>
                  <div style={{ width: 18, height: 18, borderRadius: "50%", background: "white", position: "absolute", top: 3, left: (notif as any)[n.k] ? 23 : 3, transition: "all .2s", boxShadow: "0 1px 3px rgba(0,0,0,.2)" }} />
                </div>
              </div>
            ))}
            <button className="btn btn-md btn-green" style={{ marginTop: 20 }}>Salvar preferências</button>
          </div>
        </div>
      )}

      {/* Integrações */}
      {tab === "Integrações" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>

          
          
          
          {/* Alertas & Relatórios */}
          <div
            onClick={() => setLocation("/settings/alerts")}
            style={{ background: "white", border: "2px solid var(--border)", borderRadius: 14, padding: 20, cursor: "pointer", transition: "all .15s" }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = "#f59e0b"; e.currentTarget.style.boxShadow = "0 4px 16px #f59e0b20"; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = "var(--border)"; e.currentTarget.style.boxShadow = "none"; }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 22 }}>🔔</span>
                <p style={{ fontSize: 14, fontWeight: 700, color: "var(--black)" }}>Alertas & Relatórios</p>
              </div>
              <span style={{ fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 6, background: "#fef9c3", color: "#713f12" }}>
                Configurar
              </span>
            </div>
            <p style={{ fontSize: 12, color: "#f59e0b", fontWeight: 700 }}>CPC/CPL alertas · Relatório semanal →</p>
          </div>

          {/* TikTok Ads — dinâmico */}
          <div
            onClick={() => setLocation("/settings/tiktok")}
            style={{ background: "white", border: `2px solid ${(integrations as any[])?.some(i => i.provider === "tiktok" && i.isActive) ? "#bbf7d0" : "var(--border)"}`, borderRadius: 14, padding: 20, cursor: "pointer", transition: "all .15s" }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = "#010101"; e.currentTarget.style.boxShadow = "0 4px 16px #01010120"; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = (integrations as any[])?.some(i => i.provider === "tiktok" && i.isActive) ? "#bbf7d0" : "var(--border)"; e.currentTarget.style.boxShadow = "none"; }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 22 }}>🎵</span>
                <p style={{ fontSize: 14, fontWeight: 700, color: "var(--black)" }}>TikTok Ads</p>
              </div>
              <span style={{ fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 6, background: (integrations as any[])?.some(i => i.provider === "tiktok" && i.isActive) ? "var(--green-xl)" : "#fef9c3", color: (integrations as any[])?.some(i => i.provider === "tiktok" && i.isActive) ? "var(--green-dk)" : "#713f12" }}>
                {(integrations as any[])?.some(i => i.provider === "tiktok" && i.isActive) ? "✓ Conectado" : "⚠ Pendente"}
              </span>
            </div>
            <p style={{ fontSize: 12, color: "#010101", fontWeight: 700 }}>{(integrations as any[])?.some(i => i.provider === "tiktok" && i.isActive) ? "Gerenciar integração →" : "Conectar agora →"}</p>
          </div>

          {/* Google Ads — dinâmico, abre página de configuração */}
          <div
            onClick={() => setLocation("/settings/google")}
            style={{ background: "white", border: `2px solid ${(integrations as any[])?.some(i => i.provider === "google" && i.isActive) ? "#bbf7d0" : "var(--border)"}`, borderRadius: 14, padding: 20, cursor: "pointer", transition: "all .15s" }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = "#1a73e8"; e.currentTarget.style.boxShadow = "0 4px 16px #1a73e820"; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = (integrations as any[])?.some(i => i.provider === "google" && i.isActive) ? "#bbf7d0" : "var(--border)"; e.currentTarget.style.boxShadow = "none"; }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 22 }}>🔵</span>
                <p style={{ fontSize: 14, fontWeight: 700, color: "var(--black)" }}>Google Ads</p>
              </div>
              <span style={{ fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 6, background: (integrations as any[])?.some(i => i.provider === "google" && i.isActive) ? "var(--green-xl)" : "#fef9c3", color: (integrations as any[])?.some(i => i.provider === "google" && i.isActive) ? "var(--green-dk)" : "#713f12" }}>
                {(integrations as any[])?.some(i => i.provider === "google" && i.isActive) ? "✓ Conectado" : "⚠ Pendente"}
              </span>
            </div>
            <p style={{ fontSize: 12, color: "#1a73e8", fontWeight: 700 }}>{(integrations as any[])?.some(i => i.provider === "google" && i.isActive) ? "Gerenciar integração →" : "Conectar agora →"}</p>
          </div>

          {/* Meta Ads — dinâmico, abre página de configuração */}
          <div
            onClick={() => setLocation("/settings/meta")}
            style={{ background: "white", border: `2px solid ${metaConnected ? "#bbf7d0" : "var(--border)"}`, borderRadius: 14, padding: 20, cursor: "pointer", transition: "all .15s" }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = "#1877f2"; e.currentTarget.style.boxShadow = "0 2px 12px rgba(24,119,242,.1)"; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = metaConnected ? "#bbf7d0" : "var(--border)"; e.currentTarget.style.boxShadow = "none"; }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <span style={{ fontSize: 24 }}>📘</span>
                <p style={{ fontSize: 14, fontWeight: 700, color: "var(--black)" }}>Meta Ads</p>
              </div>
              <span style={{ fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 6, background: metaConnected ? "var(--green-xl)" : "#fef9c3", color: metaConnected ? "var(--green-dk)" : "#713f12" }}>
                {resumoMeta ? `${resumoMeta.tom === "ok" ? "✓" : "⚠"} ${resumoMeta.rotulo}` : metaConnected ? "✓ Conectado" : "⚠ Pendente"}
              </span>
            </div>
            <p style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8 }}>Publique campanhas e acesse métricas reais da sua conta</p>
            <p style={{ fontSize: 11, color: "var(--muted)", marginBottom: 12, lineHeight: 1.4 }}>
              {resumoMeta?.detalhe ?? 'Este selo mostra a conexão da sua conta. Cada projeto pode ter a própria conexão por autorização; veja em "Integrações do projeto", dentro do projeto.'}
            </p>
            <p style={{ fontSize: 12, color: "#1877f2", fontWeight: 700 }}>{metaConnected ? "Gerenciar integração →" : "Conectar agora →"}</p>
          </div>

          {/* IA MECPro: estado real da cadeia de provedores (nao fixo) */}
          <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 14, padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <span style={{ fontSize: 24 }}>🤖</span>
                <p style={{ fontSize: 14, fontWeight: 700, color: "var(--black)" }}>IA MECPro</p>
              </div>
              <SelinhoDeEstado {...selinhoDaIA(saude?.ia?.estado, saudeCarregando, saudeErro)} />
            </div>
            <p style={{ fontSize: 12, color: "var(--muted)", marginBottom: 12 }}>Motor de inteligência artificial proprietário MECPro</p>
            <p style={{ fontSize: 11, color: "var(--muted)" }}>
              {saudeCarregando ? "Verificando..." : saudeErro ? "Não foi possível verificar agora." : saude?.ia?.mensagem}
            </p>
            {Array.isArray(saude?.ia?.provedores) && (
              <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", gap: 6 }}>
                {saude.ia.provedores.map((p: any) => (
                  <span key={p.id} style={{ fontSize: 10, padding: "2px 6px", borderRadius: 4, background: "#f3f4f6", color: "var(--muted)" }}>
                    {p.id}: {ROTULO_MOTIVO[p.motivo] || p.motivo}{p.ultimoResultado === "falha" ? " (última falhou)" : ""}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Stripe: so o estado da configuracao; nao sabemos se o servico externo esta no ar */}
          <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 14, padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <span style={{ fontSize: 24 }}>💳</span>
                <p style={{ fontSize: 14, fontWeight: 700, color: "var(--black)" }}>Stripe</p>
              </div>
              <SelinhoDeEstado {...selinhoDeConfiguracao(saude?.stripe, saudeCarregando, saudeErro)} />
            </div>
            <p style={{ fontSize: 12, color: "var(--muted)", marginBottom: 12 }}>Pagamentos e assinaturas</p>
          </div>

          {/* Resend */}
          <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 14, padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <span style={{ fontSize: 24 }}>📧</span>
                <p style={{ fontSize: 14, fontWeight: 700, color: "var(--black)" }}>Resend</p>
              </div>
              <SelinhoDeEstado {...selinhoDeConfiguracao(saude?.resend, saudeCarregando, saudeErro)} />
            </div>
            <p style={{ fontSize: 12, color: "var(--muted)", marginBottom: 12 }}>Envio de e-mails transacionais</p>
          </div>

        </div>
      )}

      {/* ── ABA: API ─────────────────────────────────────────────────── */}
      {tab === "API" && (
        <div>
          {/* Header */}
          <div style={{ marginBottom: 24 }}>
            <h2 style={{ fontSize: 18, fontWeight: 800, color: "var(--black)", margin: "0 0 6px" }}>🔑 API Keys — MECPro REST API</h2>
            <p style={{ fontSize: 13, color: "var(--muted)", margin: 0, lineHeight: 1.6 }}>
              Integre o MECPro com suas ferramentas externas via{" "}
              <code style={{ background: "var(--off)", padding: "1px 6px", borderRadius: 4, fontSize: 12 }}>Authorization: Bearer mecpro_sk_...</code>
            </p>
          </div>

          {/* Endpoints */}
          <div style={{ background: "#f8fafc", border: "1px solid var(--border)", borderRadius: 12, padding: "14px 18px", marginBottom: 20 }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 10 }}>Endpoints disponíveis</div>
            {[
              { method: "GET",  path: "/api/v1/status",                 desc: "Status + cota restante" },
              { method: "GET",  path: "/api/v1/competitors/list",        desc: "Lista concorrentes do projeto" },
              { method: "POST", path: "/api/v1/competitors/analyze",     desc: "Analisa concorrente com IA" },
              { method: "POST", path: "/api/v1/insights/generate",       desc: "Gera SWOT, copy, oportunidades" },
              { method: "POST", path: "/api/v1/mcp",                     desc: "Servidor MCP — conectar com Claude, ChatGPT ou outro cliente MCP" },
            ].map((ep, i, arr) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderBottom: i < arr.length-1 ? "1px solid var(--border)" : "none" }}>
                <span style={{ fontSize: 10, fontWeight: 800, color: ep.method === "GET" ? "#0369a1" : "#7c3aed", background: ep.method === "GET" ? "#e0f2fe" : "#f3e8ff", padding: "2px 7px", borderRadius: 4, minWidth: 36, textAlign: "center" as const }}>{ep.method}</span>
                <code style={{ fontSize: 11, color: "var(--dark)", flex: 1 }}>{ep.path}</code>
                <span style={{ fontSize: 11, color: "var(--muted)" }}>{ep.desc}</span>
              </div>
            ))}
          </div>

          {/* Conectar via MCP — Claude e ChatGPT usam o MESMO endpoint e o mesmo
              fluxo OAuth 2.1 (DCR + PKCE S256), por isso essa seção é genérica em
              vez de assumir Claude. */}
          <div style={{ background: "linear-gradient(135deg, rgba(88,86,214,0.06), rgba(88,86,214,0.02))", border: "1px solid rgba(88,86,214,0.2)", borderRadius: 12, padding: "16px 18px", marginBottom: 20 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: "var(--black)", marginBottom: 6 }}>🤖 Conectar via MCP (Claude, ChatGPT, ou outro)</div>
            <McpConnectionStatus />
            <p style={{ fontSize: 12, color: "var(--muted)", margin: "0 0 12px", lineHeight: 1.6 }}>
              Deixe uma IA consultar (e, se autorizado, publicar) seus projetos e campanhas
              direto da conversa — sem sair do chat. Funciona com qualquer cliente MCP que
              suporte OAuth (Claude.ai, ChatGPT em modo desenvolvedor, etc.) apontando pra
              URL abaixo.
            </p>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 14 }}>
              <code style={{ flex: 1, background: "white", border: "1px solid var(--border)", borderRadius: 8, padding: "9px 14px", fontSize: 12, wordBreak: "break-all" as const, color: "var(--dark)" }}>
                https://www.mecproai.com/api/v1/mcp
              </code>
              <button
                onClick={() => { navigator.clipboard?.writeText("https://www.mecproai.com/api/v1/mcp"); setCopiedKey("mcp-url"); }}
                style={{ padding: "9px 14px", borderRadius: 8, border: "none", background: "var(--blue)", color: "white", fontSize: 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" as const, flexShrink: 0, fontFamily: "inherit" }}>
                {copiedKey === "mcp-url" ? "✅ Copiado!" : "📋 Copiar URL"}
              </button>
            </div>

            <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 10, padding: "12px 14px", marginBottom: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: "var(--black)", marginBottom: 6 }}>No Claude.ai</div>
              <div style={{ fontSize: 11, color: "var(--muted)", lineHeight: 1.7 }}>
                Adicione um conector MCP customizado com a URL acima. O Claude faz login OAuth
                automaticamente (nenhuma API key precisa ser colada manualmente).
              </div>
            </div>

            <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 10, padding: "12px 14px" }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: "var(--black)", marginBottom: 6 }}>No ChatGPT</div>
              <div style={{ fontSize: 11, color: "var(--muted)", lineHeight: 1.7 }}>
                Exige plano Pro, Business, Enterprise ou Edu (não disponível no Free/Plus).{" "}
                1. Configurações → Apps → Advanced settings → ative "Developer mode" · {" "}
                2. Configurações → Connectors (ou Apps) → Create · {" "}
                3. Cole a URL acima em "MCP server URL" · {" "}
                4. Em Authentication, escolha <strong>OAuth</strong> (não "No authentication") · {" "}
                5. Confirme — o ChatGPT abre a tela de login/consentimento do MECPro automaticamente.
              </div>
            </div>
          </div>

          {/* Rate limits */}
          <div style={{ background: "rgba(88,86,214,0.04)", border: "1px solid rgba(88,86,214,0.15)", borderRadius: 12, padding: "14px 18px", marginBottom: 20 }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 10 }}>Rate limits por plano</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 8 }}>
              {[
                { plan: "Free",    daily: 5,   monthly: 50,   color: "#64748b" },
                { plan: "Basic",   daily: 20,  monthly: 300,  color: "#0369a1" },
                { plan: "Premium", daily: 100, monthly: 2000, color: "#7c3aed" },
                { plan: "VIP",     daily: 500, monthly: 9999, color: "#0f172a" },
              ].map(p => (
                <div key={p.plan} style={{ background: "white", border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px", textAlign: "center" as const }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: p.color, marginBottom: 4 }}>{p.plan}</div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "var(--dark)" }}>{p.daily}/dia</div>
                  <div style={{ fontSize: 10, color: "var(--muted)" }}>{p.monthly.toLocaleString()}/mês</div>
                </div>
              ))}
            </div>
          </div>

          {/* Key recém-criada */}
          {showNewKey && (
            <div style={{ background: "#f0fdf4", border: "2px solid #86efac", borderRadius: 14, padding: "16px 20px", marginBottom: 20 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#15803d", marginBottom: 6 }}>✅ Nova API Key criada — salve agora!</div>
              <div style={{ fontSize: 11, color: "#166534", marginBottom: 10 }}>Esta chave só é exibida uma vez.</div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <code style={{ flex: 1, background: "white", border: "1px solid #86efac", borderRadius: 8, padding: "9px 14px", fontSize: 11, wordBreak: "break-all" as const, color: "#0f172a" }}>{showNewKey}</code>
                <button onClick={() => { navigator.clipboard?.writeText(showNewKey); setCopiedKey(showNewKey); }}
                  style={{ padding: "9px 14px", borderRadius: 8, border: "none", background: "#15803d", color: "white", fontSize: 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" as const, flexShrink: 0, fontFamily: "inherit" }}>
                  {copiedKey === showNewKey ? "✅ Copiado!" : "📋 Copiar"}
                </button>
                <button onClick={() => setShowNewKey(null)}
                  style={{ padding: "9px 12px", borderRadius: 8, border: "1px solid #86efac", background: "white", fontSize: 12, color: "#15803d", cursor: "pointer", flexShrink: 0, fontFamily: "inherit" }}>✕</button>
              </div>
            </div>
          )}

          {/* Lista de keys */}
          <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 14, overflow: "hidden", marginBottom: 20 }}>
            <div style={{ padding: "11px 18px", background: "var(--off)", borderBottom: "1px solid var(--border)" }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)" }}>{activeKeysCount} key{activeKeysCount !== 1 ? "s" : ""} ativa{activeKeysCount !== 1 ? "s" : ""} · máx. 5</span>
            </div>
            {!(apiKeys || []).length && (
              <div style={{ padding: "30px 20px", textAlign: "center" as const, color: "var(--muted)", fontSize: 13 }}>Nenhuma API key. Crie a primeira abaixo.</div>
            )}
            {(apiKeys || []).map((k: any) => {
              const scopeMeta: Record<string, { label: string; bg: string; fg: string }> = {
                read:    { label: "Leitura",              bg: "#eff6ff", fg: "#1d4ed8" },
                write:   { label: "Leitura + Rascunho",    bg: "#fffbeb", fg: "#b45309" },
                publish: { label: "Publica (gasta $)",     bg: "#fef2f2", fg: "#b91c1c" },
              };
              const sm = scopeMeta[k.scope] || scopeMeta.read;
              return (
              <div key={k.id} style={{ padding: "13px 18px", borderBottom: "1px solid var(--off)", display: "flex", alignItems: "center", gap: 12, opacity: k.active ? 1 : 0.5 }}>
                <div style={{ width: 32, height: 32, borderRadius: 8, background: "rgba(88,86,214,0.08)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0 }}>🔑</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "var(--dark)", display: "flex", alignItems: "center", gap: 8 }}>
                    {k.name}
                    <span style={{ fontSize: 10, fontWeight: 700, color: sm.fg, background: sm.bg, padding: "1px 7px", borderRadius: 6, textTransform: "uppercase" as const, letterSpacing: ".03em" }}>{sm.label}</span>
                    {!k.active && (
                      <span style={{ fontSize: 10, fontWeight: 700, color: "#dc2626", background: "#fef2f2", padding: "1px 7px", borderRadius: 6, textTransform: "uppercase" as const, letterSpacing: ".03em" }}>Revogada</span>
                    )}
                  </div>
                  <code style={{ fontSize: 11, color: "var(--muted)" }}>{k.key_preview}</code>
                </div>
                <div style={{ textAlign: "right" as const, flexShrink: 0 }}>
                  <div style={{ fontSize: 11, color: "var(--muted)" }}>Hoje: <strong>{k.reqToday}</strong></div>
                  <div style={{ fontSize: 11, color: "var(--muted)" }}>Mês: <strong>{k.reqMonth}</strong></div>
                </div>
                {k.lastUsedAt && (
                  <div style={{ fontSize: 10, color: "var(--muted)", flexShrink: 0, textAlign: "right" as const }}>
                    Último uso<br/>{new Date(k.lastUsedAt).toLocaleDateString("pt-BR")}
                  </div>
                )}
                {k.active ? (
                  <button onClick={() => { if (window.confirm(`Revogar "${k.name}"? Ela para de funcionar imediatamente.`)) (revokeKey as any).mutate({ id: k.id }); }}
                    style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid #fca5a5", background: "white", color: "#dc2626", fontSize: 11, fontWeight: 700, cursor: "pointer", flexShrink: 0, fontFamily: "inherit" }}>
                    Revogar
                  </button>
                ) : (
                  <button onClick={() => { if (window.confirm(`Excluir "${k.name}" permanentemente? Não dá pra desfazer.`)) (deleteKey as any).mutate({ id: k.id }); }}
                    style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "white", color: "var(--muted)", fontSize: 11, fontWeight: 700, cursor: "pointer", flexShrink: 0, fontFamily: "inherit" }}>
                    Excluir
                  </button>
                )}
              </div>
              );
            })}
          </div>

          {/* Criar nova key */}
          <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 14, padding: "18px 20px", marginBottom: 20 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: "var(--dark)", marginBottom: 12 }}>➕ Criar nova API Key</div>
            <div style={{ display: "flex", gap: 10 }}>
              <input placeholder="Nome (ex: Produção, Zapier, Kimi...)"
                value={newKeyName} onChange={e => setNewKeyName(e.target.value)}
                onKeyDown={e => e.key === "Enter" && newKeyName.trim() && (createKey as any).mutate({ name: newKeyName.trim(), scope: newKeyScope })}
                style={{ flex: 1, padding: "9px 14px", borderRadius: 10, border: "1.5px solid var(--border)", fontSize: 13, outline: "none", fontFamily: "inherit" }}
              />
              <select value={newKeyScope} onChange={e => setNewKeyScope(e.target.value as "read" | "write" | "publish")}
                style={{ padding: "9px 12px", borderRadius: 10, border: "1.5px solid var(--border)", fontSize: 13, outline: "none", fontFamily: "inherit", background: "white", color: "var(--dark)" }}>
                <option value="read">Só leitura</option>
                <option value="write">Leitura + rascunho</option>
                <option value="publish">Publica (gasta $)</option>
              </select>
              <button onClick={() => newKeyName.trim() && (createKey as any).mutate({ name: newKeyName.trim(), scope: newKeyScope })}
                disabled={!newKeyName.trim() || (createKey as any).isPending || activeKeysCount >= 5}
                style={{ padding: "9px 20px", borderRadius: 10, border: "none", fontSize: 13, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" as const, fontFamily: "inherit",
                  background: !newKeyName.trim() || activeKeysCount >= 5 ? "var(--off)" : "var(--blue)",
                  color: !newKeyName.trim() || activeKeysCount >= 5 ? "var(--muted)" : "white" }}>
                {(createKey as any).isPending ? "Criando..." : "Criar Key"}
              </button>
            </div>
            <div style={{ marginTop: 8, fontSize: 11, color: "var(--muted)" }}>
              Padrão é "só leitura" de propósito — eleve pra "publica" só quando o cliente MCP realmente precisar rodar publish_campaign.
            </div>
            {activeKeysCount >= 5 && (
              <div style={{ marginTop: 8, fontSize: 12, color: "#d97706" }}>⚠ Limite de 5 keys ativas atingido. Revogue uma para criar nova.</div>
            )}
          </div>

          {/* Exemplo curl */}
          <div style={{ background: "#0f172a", borderRadius: 14, padding: "16px 20px" }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "#475569", textTransform: "uppercase" as const, letterSpacing: ".06em", marginBottom: 10 }}>Exemplo de uso</div>
            <pre style={{ margin: 0, fontSize: 11, color: "#94a3b8", overflowX: "auto" as const, lineHeight: 1.8, fontFamily: "monospace" }}>{`curl -X POST https://www.mecproai.com/api/v1/insights/generate \
  -H "Authorization: Bearer mecpro_sk_..." \
  -H "Content-Type: application/json" \
  -d '{"project_id":7,"type":"swot","audience":"empreendedores 25-45"}'`}</pre>
          </div>
        </div>
      )}
    </Layout>
  );
}

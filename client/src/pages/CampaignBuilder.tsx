import { textoDaAnaliseEstrategica } from "~shared/analiseEstrategica";
import { chaveDoMatch, sugestaoDeTroca } from "@/lib/plataformaDoFluxo";
import { orcamentoInicial, orcamentoDoPerfil, valoresDoSegmento, orcamentoDoCartaoDoSegmento } from "~shared/orcamentoInicial";
import { consultarDesfecho } from "@/lib/desfechoDaGeracao";
import { ProgressoDaGeracao, useAndamentoDaGeracao } from "@/components/ProgressoDaGeracao";
import { useState, useRef, useEffect } from "react";
import { useSafeMutation } from "@/hooks/useSafeMutation";
import { toast } from "sonner";
import { useParams, useLocation } from "wouter";
import Layout from "@/components/layout/Layout";
import CampaignAudit from "@/components/CampaignAudit";
import { trpc } from "@/lib/trpc";
import { usePlanLimit } from "@/hooks/usePlanLimit";
import IntelligenceRecommendation from "@/components/IntelligenceRecommendation";
import CreativeDistributionPanel from "@/components/CreativeDistributionPanel";
import { evaluateCampaignBriefingReadiness } from "~shared/campaignBriefingReadiness";
import { primeiroExemploCompleto } from "~shared/exampleFill";
import { planejarAplicacao, type PlanoDeAplicacao } from "~shared/recommendationApply";
import { estimarResultados, benchmarkDoSegmento, fmtFaixa, fmtReais } from "~shared/budgetEstimates";
import { ehErroDeDemora, mensagemDeGeracaoParaOUsuario, MENSAGEM_DE_ERRO_DE_GERACAO } from "~shared/generationErrors";

// Objetivos alinhados com o Gerenciador de Anúncios da Meta
// Padrão: "leads" — melhor para geração de contatos e WhatsApp
const OBJECTIVES = [
  {
    value: "leads",
    label: "Leads",
    icon: "🎯",
    meta: "OUTCOME_LEADS",
    desc: "Captar contatos via WhatsApp, formulários e landing pages",
    detail: "Bom para: Messenger, Instagram e WhatsApp · Formulários instantâneos",
    recommended: true,
  },
  {
    value: "sales",
    label: "Vendas",
    icon: "🛒",
    meta: "OUTCOME_SALES",
    desc: "Conversões diretas — e-commerce, checkout e vendas online",
    detail: "Bom para: lojas virtuais, produtos físicos e digitais",
  },
  {
    value: "traffic",
    label: "Tráfego",
    icon: "🖱️",
    meta: "OUTCOME_TRAFFIC",
    desc: "Levar visitantes ao site, blog ou landing page",
    detail: "Bom para: conteúdo, SEO, blog e páginas informativas",
  },
  {
    value: "engagement",
    label: "Engajamento",
    icon: "❤️",
    meta: "OUTCOME_ENGAGEMENT",
    desc: "Aumentar curtidas, comentários, mensagens e compartilhamentos",
    detail: "Bom para: crescimento de página, comunidade e marca",
  },
  {
    value: "branding",
    label: "Reconhecimento",
    icon: "📢",
    meta: "OUTCOME_AWARENESS",
    desc: "Ampliar o alcance e reconhecimento da marca",
    detail: "Bom para: lançamentos, branding e campanhas institucionais",
  },
];

const PLATFORMS = [
  { value: "meta",    label: "Meta Ads",       icon: "📘", desc: "Facebook + Instagram" },
  { value: "google",  label: "Google Ads",     icon: "🔍", desc: "Search, Display, YouTube" },
  { value: "tiktok",  label: "TikTok Ads",     icon: "🎵", desc: "TikTok + Reels + Shorts" },
  { value: "both",    label: "Meta + Google",  icon: "⚡", desc: "Meta + Google integrados" },
  { value: "all",     label: "Todas",          icon: "◈", desc: "Meta + Google + TikTok" },
];

const BUDGETS = [
  // Valor = total do periodo escolhido em "Duracao", nao mensal (auditoria 23/11).
  { value: 500,   label: "R$ 500",    tier: "Starter" },
  { value: 1500,  label: "R$ 1.500",  tier: "Growth" },
  { value: 3000,  label: "R$ 3.000",  tier: "Pro" },
  { value: 5000,  label: "R$ 5.000",  tier: "Scale" },
  { value: 10000, label: "R$ 10.000", tier: "Enterprise" },
];

const DURATIONS = [7, 14, 21, 30, 60, 90];

// ── Segmentos de mercado com configurações otimizadas ──────────────────────
// Importado do arquivo compartilhado — fonte única de verdade
import {
  SEGMENT_LIST   as SEGMENTS,
  SEGMENT_TO_NICHE,
  getSegmentCopy,
  getSegment,
} from "~shared/segmentConfig";

export default function CampaignBuilder() {
  const { id } = useParams<{ id: string }>();
  const projectId = Number(id || 0);
  const [, setLocation] = useLocation();

  const { data: campaigns, refetch } = trpc.campaigns.list.useQuery(
    { projectId }, { enabled: !!projectId }
  );
  const { data: clientProfile, refetch: refetchProfile } = trpc.clientProfile.get.useQuery(
    { projectId }, { enabled: !!projectId }
  );
  const { data: marketAnalysis } = trpc.market.get.useQuery(
    { projectId }, { enabled: !!projectId }
  );
  // tRPC mutation — só chama a API, sem lógica de UI
  const generateMutation = trpc.campaigns.generate.useMutation();
  const uploadImageMutation = trpc.integrations.uploadCampaignImage.useMutation();

  // ── Diagnóstico de conta (loop fechado: informa a campanha antes de gerar) ──
  const diagnosticsMutation = (trpc as any).metaCampaigns?.accountDiagnostics?.useMutation?.();
  const [diagnostics, setDiagnostics] = useState<any>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagDismissed, setDiagDismissed] = useState(false);

  // "demora" = pode ter continuado no servidor (consulta o estado); "definitivo" = falhou, nao consulta.
  const erroDaGeracaoRef = useRef<"demora" | "definitivo" | null>(null);

  // useSafeMutation — controla loading, redirect e unmount de forma segura
  const [geracaoDesde, setGeracaoDesde] = useState(0);
  const ultimoDesfechoRef = useRef<"gerando" | "nao_encontrada">("gerando");
  const { execute: executeGenerate, loading: generating } = useSafeMutation(
    (input: any) => generateMutation.mutateAsync(input),
    {
      redirectTo:      (data: any) => data?.id
        ? `/projects/${projectId}/campaign/result/${data.id}` : null,
      invalidateKeys:  [refetch],
      successMessage:  "◎ Campanha gerada com sucesso!",
      onError:         (e: any) => {
        const msg = e?.message || "";
        if (ehErroDeDemora(msg)) {
          erroDaGeracaoRef.current = "demora";
          toast.warning("⏱ A geração está demorando. Vamos continuar verificando automaticamente.", { duration: 10000 });
        } else {
          // Erro definitivo do servidor: mensagem fixa em portugues, sem polling.
          erroDaGeracaoRef.current = "definitivo";
          toast.error(mensagemDeGeracaoParaOUsuario(e), { duration: 12000 });
        }
      },
      errorMessage:    undefined,
      silenciarToastDeErro: true,
    }
  );

  // matchScore — hook sempre chamado (Rules of Hooks)
  // Se matchScore não existir no router, o tRPC retorna um proxy que não quebra
  const matchMutationRaw = (trpc as any).campaigns.matchScore?.useMutation({
    onError: (e: any) => toast.error(`Erro ao calcular match: ${e.message}`),
  });
  const matchMutation = matchMutationRaw ?? { mutateAsync: null, isPending: false };

  // Verificação de plano
  const { canGenerateCampaign, canUseMeta, canUseGoogle, planName } = usePlanLimit();
  const now = new Date();
  const campaignsThisMonth = ((campaigns as any[]) || []).filter((c: any) => {
    const d = new Date(c.createdAt || 0);
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  }).length;
  const campaignCheck = canGenerateCampaign(campaignsThisMonth);
  const metaCheck = canUseMeta();
  const googleCheck = canUseGoogle();
  const hasClientProfile = !!(clientProfile as any)?.companyName || !!(clientProfile as any)?.niche || !!(clientProfile as any)?.productService || !!(clientProfile as any)?.productName;
  const hasMarketAnalysis = !!(marketAnalysis as any)?.competitiveGaps || !!(marketAnalysis as any)?.unexploredOpportunities || !!(marketAnalysis as any)?.suggestedPositioning || !!(marketAnalysis as any)?.threats || !!(marketAnalysis as any)?.competitiveMap;
  // hasMarketAnalysis é recomendado mas não bloqueia — apenas avisa
  // Bloqueio real: limite de plano, sem perfil preenchido ou briefing essencial incompleto
  const profileBlocked = !hasClientProfile;
  const missingMarketAnalysis = !hasMarketAnalysis; // apenas aviso, não bloqueia

  function isPlatformAllowed(platform: string) {
    if (platform === "meta")   return metaCheck.allowed;
    if (platform === "google") return googleCheck.allowed;
    if (platform === "tiktok") return true;
    if (platform === "both")   return metaCheck.allowed && googleCheck.allowed;
    if (platform === "all")    return metaCheck.allowed || googleCheck.allowed;
    return true;
  }

  function platformRestrictionMessage(platform: string) {
    if (platform === "meta")   return metaCheck.reason;
    if (platform === "google") return googleCheck.reason;
    if (platform === "tiktok") return undefined;
    if (platform === "both")   return !metaCheck.allowed ? metaCheck.reason : !googleCheck.allowed ? googleCheck.reason : undefined;
    if (platform === "all")    return undefined;
    return undefined;
  }

  const [step, setStep] = useState(1);
  const [showBuilderAudit, setShowBuilderAudit] = useState(false);
  const andamentoGeracao = useAndamentoDaGeracao(projectId, geracaoDesde, generating);
  // generating e generatingRef substituídos por useSafeMutation
  const [matchResult, setMatchResult] = useState<any>(null);
  const [matchChave, setMatchChave] = useState<string>("");
  const [matching, setMatching] = useState(false);
  const [segment, setSegment]   = useState<string>("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);   // reordenação por arrastar (Step 6)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  // Reordena as imagens (drag-to-reorder) — mantém insights e URLs sincronizados
  function reorderImages(from: number, to: number) {
    if (from === to || from < 0 || to < 0) return;
    setForm(f => {
      const insights = [...f.imageInsights];
      const [moved] = insights.splice(from, 1);
      insights.splice(to, 0, moved);
      // uploadedImages precisa refletir a mesma ordem — reconstrói a partir dos insights "done"
      const urlOrder = insights.filter(i => i.status === "done").map(i => i.url);
      return { ...f, imageInsights: insights, uploadedImages: urlOrder };
    });
  }

  // O que o usuario escolheu com as proprias maos nao volta atras por causa do segmento nem do perfil (carrega depois).
  const escolhasRef = useRef<{ orcamento: boolean; plataforma: boolean }>({ orcamento: false, plataforma: false });

  const [form, setForm] = useState({
    name: "",
    objective: "leads",
    platform: "meta",
    budget: 1500,
    duration: 30,
    extraContext: "",
    // Novos campos — Ajustes 1, 2, 3
    regions:    [] as string[],   // estados selecionados ([] = Brasil todo)
    ageMin:     18,               // faixa etária mínima
    ageMax:     65,               // faixa etária máxima
    mediaFormat: "mixed" as "horizontal" | "vertical" | "square" | "mixed", // tipo de mídia
    audienceProfile: "moradia" as "moradia" | "investidor" | "geral",       // perfil do público
    // Campos de localização internacional
    countries:    [] as string[],   // países selecionados
    locationMode: "brasil" as "brasil" | "paises" | "raio",  // modo de localização
    geoCity:      "",               // cidade para raio
    geoRadius:    15,               // raio em km
    // Formulário de leads (Step 5)
    leadForm:     null as any,      // dados do formulário de leads
    // Step 6 — Fotos do produto (opcional, máx 8)
    creativeMode: "auto" as "auto" | "upload",  // "auto" = IA cria criativos (fluxo atual) | "upload" = fotos reais
    imageRightsConfirmed: false,                 // usuário confirma direito de uso das fotos
    uploadedImages: [] as string[],           // URLs das imagens enviadas
    imageInsights:  [] as Array<{ url: string; summary: string; score: number | null; status: "analyzing" | "done" | "error" }>,
  });

  const briefingReadiness = evaluateCampaignBriefingReadiness(form, clientProfile);
  const briefingBlocked = briefingReadiness.status === "blocked";
  const creationBlocked = !campaignCheck.allowed || profileBlocked || briefingBlocked;

  // Recomendacao que muda orcamento/duracao ja definidos: espera confirmacao do usuario.
  const [recPendente, setRecPendente] = useState<PlanoDeAplicacao | null>(null);
  const [recSugestao, setRecSugestao] = useState<string | null>(null);

  // Nicho atual para recomendação de inteligência
  const currentNiche = (clientProfile as any)?.niche
    || SEGMENT_TO_NICHE[segment]
    || "geral";

  // Estimativas: CPM/CTR do segmento (ou do nicho do perfil). Sem benchmark = "sem dados", nunca 0,00.
  const estimativa = estimarResultados(form.budget, benchmarkDoSegmento(segment) ?? benchmarkDoSegmento((clientProfile as any)?.niche));

  // Pixel/Conversions API só é relevante quando a campanha aponta para um SITE.
  // Sem site, o destino cai em WhatsApp (wa.me) ou Página — nenhum dos dois usa pixel,
  // então "sem pixel" não deveria assustar quem só faz campanhas de WhatsApp.
  const hasWebsite = !!(clientProfile as any)?.websiteUrl;

  // Mudou plataforma, objetivo, orçamento ou duração: o Match calculado antes não vale mais.
  useEffect(() => {
    if (matchResult && matchChave && matchChave !== chaveDoMatch(form)) { setMatchResult(null); setMatchChave(""); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.platform, form.objective, form.budget, form.duration]);

  // O perfil carrega depois da tela: se o usuario ainda nao escolheu orcamento, o do perfil entra.
  useEffect(() => {
    if (escolhasRef.current.orcamento) return;
    const doPerfil = orcamentoDoPerfil(clientProfile);
    if (doPerfil != null) setForm(f => (f.budget === doPerfil ? f : { ...f, budget: doPerfil }));
  }, [clientProfile]);

  const STEPS = ["Segmento", "Objetivo", "Plataforma", "Orçamento", "Detalhes", "Fotos", "Match IA", "Gerar"];

  // Roda o diagnóstico de conta UMA vez ao abrir o builder (loop fechado).
  // Não bloqueia o fluxo — informa em background. Só para Meta.
  useEffect(() => {
    if (!projectId || diagnostics || diagLoading || !diagnosticsMutation?.mutateAsync) return;
    if (form.platform !== "meta" && form.platform !== "both" && form.platform !== "all") return;
    setDiagLoading(true);
    diagnosticsMutation.mutateAsync()
      .then((r: any) => setDiagnostics(r))
      .catch(() => setDiagnostics({ error: true }))   // falha silenciosa: não atrapalha a criação
      .finally(() => setDiagLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, form.platform]);

  async function handleMatch() {
    setMatching(true);
    try {
      if (matchMutation.mutateAsync) {
        const result = await matchMutation.mutateAsync({
          projectId, objective: form.objective, platform: form.platform,
          budget: form.budget, duration: form.duration,
        });
        setMatchResult(result);
        setMatchChave(chaveDoMatch(form));
      }
      setStep(8);
    } catch {
      setStep(8);
    } finally {
      setMatching(false);
    }
  }

  // Depois de um timeout a geracao continua no servidor. Consulta o ESTADO REAL
  // (gerando | concluida | erro) e so cai em "existe campanha nova?" quando o
  // servidor nao tem registro (reinicio, outra instancia).
  // Retorno: "concluida" (redirect feito) | "erro" (mensagem ja exibida) | "sem_resposta".
  async function horaDoServidor(): Promise<number> {
    try {
      const r = await fetch("/api/campaigns/generation-clock", { cache: "no-store" });
      const j = await r.json();
      if (r.ok && Number.isFinite(j?.agora)) return Number(j.agora);
    } catch { /* sem rede: cai no relogio local */ }
    return Date.now();
  }

  async function pollForGeneration(afterTs: number, retries = 12): Promise<"concluida" | "erro" | "sem_resposta"> {
    // 12 tentativas x 3-5s = ~54s
    const busca = (url: string) => fetch(url, { credentials: "include" });
    for (let i = 0; i < retries; i++) {
      const waitMs = i < 4 ? 3000 : 5000;
      await new Promise(r => setTimeout(r, waitMs));
      const d = await consultarDesfecho(busca, projectId, afterTs, MENSAGEM_DE_ERRO_DE_GERACAO.DESCONHECIDO);
      if (d.tipo === "erro") { toast.error(d.mensagem, { duration: 12000 }); return "erro"; }
      if (d.tipo === "concluida") {
        toast.success("◎ Campanha gerada com sucesso!", { duration: 5000 });
        refetch();
        setLocation(`/projects/${projectId}/campaign/result/${d.campaignId}`);
        return "concluida";
      }
    }
    // Ultima conferencia: so avisa "nao encontrada" se o servidor realmente nao tem nada.
    const final = await consultarDesfecho(busca, projectId, afterTs, MENSAGEM_DE_ERRO_DE_GERACAO.DESCONHECIDO);
    if (final.tipo === "concluida") {
      toast.success("◎ Campanha gerada com sucesso!", { duration: 5000 });
      refetch();
      setLocation(`/projects/${projectId}/campaign/result/${final.campaignId}`);
      return "concluida";
    }
    if (final.tipo === "erro") { toast.error(final.mensagem, { duration: 12000 }); return "erro"; }
    ultimoDesfechoRef.current = final.tipo === "gerando" ? "gerando" : "nao_encontrada";
    return "sem_resposta";
  }

  async function handleGenerate() {
    if (!form.name.trim()) return;
    if (generating) return; // useSafeMutation já controla duplo clique
    if (briefingBlocked) {
      toast.error(briefingReadiness.questions[0] || "Complete as informações obrigatórias antes de gerar.");
      setShowBuilderAudit(true);
      return;
    }

    // Hora do servidor (o relogio do navegador pode estar errado e esconder o estado da geracao).
    const startTs = await horaDoServidor();
    setGeracaoDesde(startTs);
    erroDaGeracaoRef.current = null;
    const result = await executeGenerate({
      projectId,
      ...form,
      segment,
      extraContext: [
        form.extraContext,
        // Contexto visual das imagens analisadas (Step 6) — resumos da Vision API
        (form.creativeMode === "upload" && form.imageInsights.filter(i => i.status === "done" && i.summary).length > 0)
          ? `CONTEXTO VISUAL (${form.imageInsights.filter(i => i.status === "done").length} fotos reais do cliente serão usadas como criativos): ` +
            form.imageInsights.filter(i => i.status === "done" && i.summary)
              .map((i, n) => `Foto ${n + 1}: ${i.summary}`).join(" | ")
          : "",
        form.regions.length > 0 ? `Região de atuação: ${form.regions.join(", ")}` : "",
        form.ageMin !== 18 || form.ageMax !== 65 ? `Faixa etária: ${form.ageMin}–${form.ageMax} anos` : "",
        form.mediaFormat !== "mixed" ? `Formato de mídia: ${form.mediaFormat}` : "",
        form.audienceProfile !== "geral" ? `Perfil do público: ${form.audienceProfile}` : "",
      ].filter(Boolean).join(". "),
    });

    // null = a mutation falhou. Erro definitivo do servidor: a mensagem ja foi
    // mostrada e NAO se faz polling. So demora/queda de rede consulta o estado.
    if (!result && erroDaGeracaoRef.current !== "definitivo") {
      toast.loading("⏳ IA ainda processando... verificando automaticamente", { id: "poll-toast" });
      const desfecho = await pollForGeneration(startTs);
      toast.dismiss("poll-toast");
      if (desfecho === "sem_resposta") {
        toast.warning(
          ultimoDesfechoRef.current === "nao_encontrada"
            ? "⚠️ Não encontramos a campanha desta geração. Confira 'Campanhas geradas' ao lado; se não aparecer, gere de novo."
            : "⏳ A geração ainda está em andamento no servidor. Confira 'Campanhas geradas' ao lado em instantes.",
          { duration: 12000 }
        );
        refetch(); // atualiza a sidebar de campanhas
      }
    }
  }

  const selectedObj    = OBJECTIVES.find(o => o.value === form.objective);
  const selectedPlat   = PLATFORMS.find(p => p.value === form.platform);
  const selectedBudget = BUDGETS.find(b => b.value === form.budget);

  return (
    <Layout>
      <div style={{ marginBottom: 28 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 6 }}>
          <div style={{ width: 40, height: 40, borderRadius: 12, background: "var(--green-l)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20 }}>⚡</div>
          <div>
            <button className="btn btn-sm btn-ghost" onClick={() => setLocation(`/projects/${projectId}/market`)} style={{ paddingLeft: 0, marginBottom: 6 }}>← Módulo 3</button>
            <h1 style={{ fontFamily: "var(--font-display)", fontSize: 24, fontWeight: 800, color: "var(--black)", marginBottom: 2 }}>Construção de Campanha</h1>
            <p style={{ fontSize: 13, color: "var(--muted)" }}>Módulo 4 — Geração de campanha com IA baseada em inteligência competitiva</p>
          </div>
        </div>
      </div>

      {/* ── Banner de Diagnóstico da Conta (loop fechado) ────────────────────
          Roda em background ao abrir. Só aparece se houver algo ACIONÁVEL:
          tracking com problema ou recomendações da Meta. Conta saudável não
          polui a tela. Nunca bloqueia a criação. */}
      {projectId && diagnostics && !diagnostics.error && !diagDismissed &&
       ((diagnostics.trackingHealth !== "ok" && hasWebsite) || (diagnostics.recommendations?.length || 0) > 0 || diagnostics.opportunityScore !== null) && (
        <div style={{
          background: (diagnostics.trackingHealth === "missing" && hasWebsite) ? "#fef2f2" : (diagnostics.trackingHealth === "warning" && hasWebsite) ? "#fffbeb" : "#f0f9ff",
          border: `1px solid ${(diagnostics.trackingHealth === "missing" && hasWebsite) ? "#fecaca" : (diagnostics.trackingHealth === "warning" && hasWebsite) ? "#fde68a" : "#bae6fd"}`,
          borderRadius: 14, padding: "16px 20px", marginBottom: 20,
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: 13, fontWeight: 800, color: "var(--black)", marginBottom: 8 }}>
                🔍 Diagnóstico da conta {diagnostics.opportunityScore !== null && (
                  <span style={{ fontWeight: 700, color: diagnostics.opportunityScore >= 70 ? "#15803d" : diagnostics.opportunityScore >= 40 ? "#d97706" : "#dc2626" }}>
                    · Pontuação de oportunidade: {diagnostics.opportunityScore}/100
                  </span>
                )}
              </p>

              {/* Saúde do rastreamento — só exibida como alerta se houver site configurado.
                  Sem site, o pixel é irrelevante (destino é WhatsApp/Página), então mostramos
                  uma nota neutra em vez do alerta vermelho/amarelo. */}
              {diagnostics.trackingHealth !== "ok" && !hasWebsite ? (
                <p style={{ fontSize: 12, color: "var(--muted)", marginBottom: diagnostics.recommendations?.length ? 8 : 0, lineHeight: 1.5 }}>
                  ℹ️ Sem site cadastrado neste projeto — campanhas usarão WhatsApp ou Página como destino, que não dependem de pixel. Se futuramente usar um site, configure o pixel antes.
                </p>
              ) : (
                <p style={{ fontSize: 12, color: "var(--muted)", marginBottom: diagnostics.recommendations?.length ? 8 : 0, lineHeight: 1.5 }}>
                  {diagnostics.summary?.tracking}
                </p>
              )}

              {/* Recomendações estruturais da Meta (até 3 no banner) */}
              {diagnostics.recommendations?.length > 0 && (
                <div style={{ marginTop: 6 }}>
                  <p style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", marginBottom: 4 }}>
                    Recomendações da Meta
                  </p>
                  {diagnostics.recommendations.slice(0, 3).map((rec: any, i: number) => (
                    <p key={i} style={{ fontSize: 12, color: "var(--black)", marginBottom: 3, lineHeight: 1.5 }}>
                      • {rec.title}{rec.description ? <span style={{ color: "var(--muted)" }}> — {rec.description}</span> : null}
                    </p>
                  ))}
                  {diagnostics.recommendations.length > 3 && (
                    <p style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
                      +{diagnostics.recommendations.length - 3} outra(s) recomendação(ões)
                    </p>
                  )}
                </div>
              )}
            </div>

            <button onClick={() => setDiagDismissed(true)}
              style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18, color: "var(--muted)", flexShrink: 0, lineHeight: 1 }}
              title="Dispensar">×</button>
          </div>
        </div>
      )}

      {diagLoading && projectId && (
        <div style={{ background: "#f8fafc", border: "1px solid var(--border)", borderRadius: 14, padding: "12px 20px", marginBottom: 20, fontSize: 12, color: "var(--muted)" }}>
          🔍 Analisando a saúde da conta Meta...
        </div>
      )}

      {!projectId ? (
        <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 16, padding: 48, textAlign: "center" }}>
          <p style={{ color: "var(--muted)", fontSize: 14 }}>Acesse a partir de um projeto.</p>
        </div>
      ) : (
        <div className="campaign-builder-grid" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) clamp(280px,30%,340px)", gap: 20 }}>

          {/* Builder */}
          <div>
            {/* Steps */}
            {/* Stepper — mobile: só números; desktop: números + labels */}
            <div style={{ display: "flex", gap: 2, marginBottom: 20, alignItems: "center" }}>
              {STEPS.map((s, i) => {
                const n = i + 1;
                const done = step > n;
                const active = step === n;
                return (
                  <div key={s} onClick={() => n < step && setStep(n)}
                    style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3,
                      cursor: n < step ? "pointer" : "default", minWidth: 0 }}>
                    <div style={{
                      width: 26, height: 26, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center",
                      background: done ? "var(--green)" : active ? "var(--navy)" : "var(--border)",
                      color:      done || active ? "white" : "var(--muted)", fontSize: 11, fontWeight: 700,
                      flexShrink: 0,
                    }}>{done ? "✓" : n}</div>
                    <span className="stepper-label" style={{
                      fontSize: 10, color: active ? "var(--navy)" : "var(--muted)",
                      fontWeight: active ? 700 : 400, textAlign: "center",
                      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%",
                    }}>{s}</span>
                  </div>
                );
              })}
            </div>

            <div className="builder-card" style={{ background: "white", border: "1px solid var(--border)", borderRadius: 16, padding: 28 }}>

              {(!hasClientProfile || !hasMarketAnalysis) && (
                <div style={{ display: "grid", gap: 10, marginBottom: 20 }}>
                  {!hasClientProfile && (
                    <div style={{ background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 12, padding: "12px 14px" }}>
                      <p style={{ fontSize: 13, fontWeight: 700, color: "#9a3412", marginBottom: 4 }}>⚠️ Perfil do cliente incompleto</p>
                      <p style={{ fontSize: 12, color: "#9a3412", marginBottom: 8 }}>Preencha empresa, nicho, produto e público-alvo para a IA gerar campanhas melhores.</p>
                      <button className="btn btn-sm btn-ghost" onClick={() => setLocation(`/projects/${projectId}/client`)}>Abrir Módulo 1 →</button>
                    </div>
                  )}
                  {!hasMarketAnalysis && (
                    <div style={{ background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 12, padding: "12px 14px" }}>
                      <p style={{ fontSize: 13, fontWeight: 700, color: "#1d4ed8", marginBottom: 4 }}>ℹ️ Análise de mercado ainda não gerada</p>
                      <p style={{ fontSize: 12, color: "#1d4ed8", marginBottom: 8 }}>Gere o Módulo 3 para enriquecer a campanha com gaps, posicionamento e oportunidades reais.</p>
                      <button className="btn btn-sm btn-ghost" onClick={() => setLocation(`/projects/${projectId}/market`)}>Abrir Módulo 3 →</button>
                    </div>
                  )}
                </div>
              )}

              {/* Step 1: Segmento */}
              {step === 1 && (
                <div>
                  <h2 style={{ fontFamily: "var(--font-display)", fontSize: 18, fontWeight: 800, color: "var(--black)", marginBottom: 6 }}>Qual é o segmento do negócio?</h2>
                  <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 20 }}>A IA vai configurar automaticamente objetivo, CTA, copy e estratégia para o seu segmento.</p>
                  <div className="seg-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    {SEGMENTS.map(seg => (
                      <div key={seg.value}
                        onClick={() => {
                          setSegment(seg.value);
                          if (seg.value !== "outro") {
                            const def = getSegment(seg.value);
                            setForm(f => ({
                              ...f,
                              ...valoresDoSegmento(f, def.ui, clientProfile, escolhasRef.current),
                              extraContext: def.detection.promptContext,
                            }));
                          }
                        }}
                        style={{
                          border: `2px solid ${segment === seg.value ? "var(--green)" : "var(--border)"}`,
                          borderRadius: 12, padding: "12px 16px", cursor: "pointer",
                          background: segment === seg.value ? "var(--green-l)" : "white",
                          transition: "all .15s",
                        }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <span style={{ fontSize: 22 }}>{seg.icon}</span>
                          <div style={{ flex: 1 }}>
                            <p style={{ fontSize: 13, fontWeight: 700, color: "var(--black)", margin: 0 }}>{seg.label}</p>
                            <p style={{ fontSize: 11, color: "var(--muted)", margin: 0 }}>{seg.desc}</p>
                          </div>
                          {segment === seg.value && <span style={{ color: "var(--green)", fontWeight: 700, fontSize: 16 }}>✓</span>}
                        </div>
                        {segment === seg.value && seg.value !== "outro" && (() => {
                          const def = getSegment(seg.value);
                          const copy = getSegmentCopy(seg.value);
                          const ctaList = def.ui.objective === "sales" ? copy.ctaSales : copy.ctaLeads;
                          const dadosPerfil = { city: (clientProfile as any)?.city, companyName: (clientProfile as any)?.companyName };
                          const exemploHeadline = primeiroExemploCompleto(copy.headlines, dadosPerfil);
                          const exemploCopy = primeiroExemploCompleto(copy.shortCopies, dadosPerfil);
                          return (
                            <div style={{ marginTop: 10 }}>
                              {/* Config badges */}
                              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                                <span style={{ fontSize: 10, fontWeight: 700, color: "var(--green-dk)", background: "var(--green-xl)", padding: "2px 8px", borderRadius: 20 }}>🎯 {def.ui.objective}</span>
                                <span style={{ fontSize: 10, fontWeight: 700, color: "var(--green-dk)", background: "var(--green-xl)", padding: "2px 8px", borderRadius: 20 }}>📘 {escolhasRef.current.plataforma ? form.platform : def.ui.platform}</span>
                                <span style={{ fontSize: 10, fontWeight: 700, color: "var(--green-dk)", background: "var(--green-xl)", padding: "2px 8px", borderRadius: 20 }}>💰 R$ {orcamentoDoCartaoDoSegmento(clientProfile, def.ui.budget, form.budget, escolhasRef.current).valor.toLocaleString("pt-BR")}/mês</span>
                              </div>
                              {/* Preview das copies do segmento: so exemplo completo (colchetes preenchidos com o perfil ou descartados) */}
                              <div style={{ background: "#f0fdf4", borderRadius: 10, padding: "10px 12px", border: "1px solid var(--green-xl)" }}>
                                {(exemploHeadline || exemploCopy) && (
                                  <p style={{ fontSize: 10, fontWeight: 800, color: "var(--green-dk)", margin: "0 0 6px", textTransform: "uppercase", letterSpacing: 0.5 }}>
                                    ✍️ Exemplo de estilo para este segmento:
                                  </p>
                                )}
                                {exemploHeadline && (
                                  <p style={{ fontSize: 12, fontWeight: 700, color: "#0f172a", margin: "0 0 4px" }}>
                                    📢 "{exemploHeadline}"
                                  </p>
                                )}
                                {exemploCopy && (
                                  <p style={{ fontSize: 11, color: "#475569", margin: "0 0 8px", lineHeight: 1.4 }}>
                                    {exemploCopy.slice(0, 120)}{exemploCopy.length > 120 ? "..." : ""}
                                  </p>
                                )}
                                {!exemploHeadline && !exemploCopy && (
                                  <p style={{ fontSize: 11, color: "#64748b", margin: "0 0 8px" }}>Os textos serão escritos pela IA com os dados do seu cliente.</p>
                                )}
                                {/* CTAs */}
                                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                  <span style={{ fontSize: 10, color: "#64748b", fontWeight: 600 }}>CTAs:</span>
                                  {ctaList.slice(0, 3).map((cta, i) => (
                                    <span key={i} style={{ fontSize: 10, background: "#dbeafe", color: "#1d4ed8", padding: "2px 8px", borderRadius: 12, fontWeight: 600 }}>
                                      {cta}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Step 2: Objetivo */}
              {step === 2 && (
                <div>
                  <h2 style={{ fontFamily: "var(--font-display)", fontSize: 18, fontWeight: 800, color: "var(--black)", marginBottom: 6 }}>Qual é o objetivo da campanha?</h2>
                  <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 20 }}>A IA vai adaptar toda a estratégia para este objetivo.</p>
                  {/* Leads como padrão recomendado */}
                  <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 10, padding: "10px 14px", marginBottom: 14 }}>
                    <p style={{ fontSize: 12, color: "#15803d", margin: 0 }}>
                      💡 <strong>Recomendado para a maioria dos negócios:</strong> "Leads" — o Meta otimiza para pessoas com intenção real de contato via WhatsApp ou formulário.
                    </p>
                  </div>
                  <div style={{ display: "grid", gap: 10 }}>
                    {OBJECTIVES.map(obj => (
                      <div key={obj.value}
                        onClick={() => setForm(f => ({ ...f, objective: obj.value }))}
                        style={{
                          border: `2px solid ${form.objective === obj.value ? "var(--green)" : "var(--border)"}`,
                          borderRadius: 12, padding: "14px 18px", cursor: "pointer",
                          background: form.objective === obj.value ? "var(--green-l)" : "white",
                          display: "flex", alignItems: "center", gap: 14, transition: "all .15s",
                          position: "relative",
                        }}>
                        <span style={{ fontSize: 24 }}>{obj.icon}</span>
                        <div style={{ flex: 1 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2 }}>
                            <p style={{ fontSize: 14, fontWeight: 700, color: "var(--black)", margin: 0 }}>{obj.label}</p>
                            {(obj as any).recommended && (
                              <span style={{ fontSize: 10, fontWeight: 700, background: "#16a34a", color: "white",
                                padding: "2px 7px", borderRadius: 20 }}>RECOMENDADO</span>
                            )}
                            <span style={{ fontSize: 10, color: "var(--muted)", marginLeft: "auto",
                              background: "var(--off)", padding: "2px 6px", borderRadius: 6 }}>
                              {(obj as any).meta}
                            </span>
                          </div>
                          <p style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>{obj.desc}</p>
                          {form.objective === obj.value && (obj as any).detail && (
                            <p style={{ fontSize: 11, color: "#16a34a", margin: "4px 0 0", fontWeight: 500 }}>
                              ✓ {(obj as any).detail}
                            </p>
                          )}
                        </div>
                        {form.objective === obj.value && (
                          <span style={{ color: "var(--green)", fontWeight: 800, fontSize: 18 }}>✓</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Step 3: Plataforma */}
              {step === 3 && (
                <div>
                  <h2 style={{ fontFamily: "var(--font-display)", fontSize: 18, fontWeight: 800, color: "var(--black)", marginBottom: 6 }}>Onde vai rodar a campanha?</h2>
                  <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 20 }}>A IA vai gerar criativos e estratégias específicas para cada plataforma.</p>
                  <div style={{ display: "grid", gap: 10 }}>
                    {PLATFORMS.map(plat => (
                      <div key={plat.value}
                        onClick={() => {
                          if (!isPlatformAllowed(plat.value)) {
                            toast.error(platformRestrictionMessage(plat.value) || "Plataforma indisponível no seu plano.");
                            return;
                          }
                          escolhasRef.current.plataforma = true;
                          setForm(f => ({ ...f, platform: plat.value }));
                        }}
                        style={{
                          border: `2px solid ${form.platform === plat.value ? "var(--green)" : !isPlatformAllowed(plat.value) ? "#fed7aa" : "var(--border)"}`,
                          borderRadius: 12, padding: "18px 20px", cursor: isPlatformAllowed(plat.value) ? "pointer" : "not-allowed",
                          background: form.platform === plat.value ? "var(--green-l)" : !isPlatformAllowed(plat.value) ? "#fff7ed" : "white",
                          opacity: isPlatformAllowed(plat.value) ? 1 : 0.7,
                          display: "flex", alignItems: "center", gap: 14, transition: "all .15s"
                        }}>
                        <span style={{ fontSize: 28 }}>{plat.icon}</span>
                        <div>
                          <p style={{ fontSize: 15, fontWeight: 700, color: "var(--black)", marginBottom: 2 }}>{plat.label}</p>
                          <p style={{ fontSize: 12, color: "var(--muted)" }}>{plat.desc}</p>
                        </div>
                        <div style={{ marginLeft: "auto", textAlign: "right" }}>
                          {form.platform === plat.value && <span style={{ color: "var(--green)", fontSize: 18, fontWeight: 700, display: "block" }}>✓</span>}
                          {!isPlatformAllowed(plat.value) && (
                            <span style={{ color: "#c2410c", fontSize: 10, fontWeight: 700 }}>Upgrade necessário</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Distribuicao inteligente de formatos */}
                  <CreativeDistributionPanel
                    platform={form.platform}
                    objective={form.objective}
                    onFormatSelect={(rec) => {
                      setForm(f => ({
                        ...f,
                        extraContext: f.extraContext
                          ? f.extraContext
                          : 'Formato: ' + rec.ratio + ' (' + rec.type + '). Placements: ' + rec.placements.join(', '),
                      }));
                    }}
                  />
                </div>
              )}

              {/* Step 4: Orçamento */}
              {step === 4 && (
                <div>
                  <h2 style={{ fontFamily: "var(--font-display)", fontSize: 18, fontWeight: 800, color: "var(--black)", marginBottom: 6 }}>Orçamento total do período</h2>
                  <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 24 }}>Quanto investir durante toda a campanha (a duração está logo abaixo). A IA divide esse total por dia e entre os conjuntos.</p>

                  <div style={{ marginBottom: 28 }}>
                    <div style={{ textAlign: "center", marginBottom: 16 }}>
                      <p style={{ fontSize: 42, fontWeight: 900, color: "var(--green-d)", fontFamily: "var(--font-display)", margin: 0, lineHeight: 1 }}>
                        R$ {form.budget.toLocaleString("pt-BR")}
                      </p>
                      <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 4 }}>
                        ≈ <strong style={{ color: "var(--black)" }}>R$ {Math.round(form.budget / (form.duration || 30)).toLocaleString("pt-BR")}/dia</strong> em {form.duration || 30} dias
                        {" · "}
                        {form.budget <= 500 ? "🌱 Starter" : form.budget <= 1500 ? "📈 Growth" : form.budget <= 3000 ? "⚡ Pro" : form.budget <= 5000 ? "🚀 Scale" : "🏆 Enterprise"}
                      </p>
                    </div>

                    <div style={{ position: "relative", padding: "0 8px" }}>
                      <input
                        type="range" min={300} max={15000} step={100} value={form.budget}
                        onChange={e => { escolhasRef.current.orcamento = true; setForm(f => ({ ...f, budget: Number(e.target.value) })); }}
                        style={{
                          width: "100%", height: 6, appearance: "none", WebkitAppearance: "none",
                          background: `linear-gradient(to right, var(--green) 0%, var(--green) ${((form.budget - 300) / (15000 - 300)) * 100}%, #e2e8f0 ${((form.budget - 300) / (15000 - 300)) * 100}%, #e2e8f0 100%)`,
                          borderRadius: 99, outline: "none", cursor: "pointer", touchAction: "none",
                        }}
                      />
                      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
                        {[300, 1500, 3000, 7500, 15000].map(v => (
                          <button key={v} onClick={() => { escolhasRef.current.orcamento = true; setForm(f => ({ ...f, budget: v })); }}
                            style={{
                              fontSize: 10, fontWeight: 700, color: form.budget === v ? "var(--green-d)" : "var(--muted)",
                              background: "none", border: "none", cursor: "pointer", padding: "2px 4px",
                              borderBottom: form.budget === v ? "2px solid var(--green)" : "2px solid transparent",
                            }}>
                            R${v >= 1000 ? `${v/1000}k` : v}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginTop: 16 }}>
                      {[
                        { min: 300,  max: 999,   label: "Pequeno",  color: "#6b7280", desc: "Teste e aprendizado" },
                        { min: 1000, max: 4999,  label: "Médio",    color: "#2563eb", desc: "Crescimento consistente" },
                        { min: 5000, max: 15000, label: "Alto",     color: "#16a34a", desc: "Escala e dominância" },
                      ].map(tier => {
                        const isActive = form.budget >= tier.min && form.budget <= tier.max;
                        return (
                          <div key={tier.label} style={{
                            padding: "10px 12px", borderRadius: 10,
                            background: isActive ? `${tier.color}11` : "var(--off)",
                            border: `1.5px solid ${isActive ? tier.color : "var(--border)"}`,
                            textAlign: "center", transition: "all .2s",
                          }}>
                            <p style={{ fontSize: 11, fontWeight: 800, color: isActive ? tier.color : "var(--muted)", margin: 0 }}>{tier.label}</p>
                            <p style={{ fontSize: 9, color: "var(--muted)", margin: "2px 0 0" }}>{tier.desc}</p>
                          </div>
                        );
                      })}
                    </div>

                    {/* Estimativas derivadas de CPM e CTR do segmento (shared/budgetEstimates.ts). Sem dados do segmento: avisa, nao inventa. */}
                    <div style={{ marginTop: 16, background: "var(--navy)", borderRadius: 12, padding: "12px 16px" }}>
                      <p style={{ fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,.5)", marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>Estimativas para R$ {form.budget.toLocaleString("pt-BR")}/mês</p>
                      {estimativa.semDados ? (
                        <p style={{ fontSize: 12, color: "rgba(255,255,255,.7)", margin: 0 }}>Sem dados do segmento para estimar alcance, cliques e CPC. Escolha um segmento no passo 1 para ver as premissas.</p>
                      ) : (
                        <>
                          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                            {[
                              { label: "Alcance est. (pessoas)", value: fmtFaixa(estimativa.alcance) },
                              { label: "Cliques est.", value: fmtFaixa(estimativa.cliques) },
                              { label: "CPC médio", value: `${fmtReais(estimativa.cpc[0])} a ${fmtReais(estimativa.cpc[1])}` },
                              ...(estimativa.cpl && estimativa.leads ? [
                                { label: "CPL médio", value: `${fmtReais(estimativa.cpl[0])} a ${fmtReais(estimativa.cpl[1])}` },
                                { label: "Leads est. no mês", value: fmtFaixa(estimativa.leads) },
                              ] : []),
                            ].map(m => (
                              <div key={m.label} style={{ textAlign: "center" }}>
                                <p style={{ fontSize: 13, fontWeight: 800, color: "white", margin: 0 }}>{m.value}</p>
                                <p style={{ fontSize: 9, color: "rgba(255,255,255,.4)", margin: "2px 0 0" }}>{m.label}</p>
                              </div>
                            ))}
                          </div>
                          <p style={{ fontSize: 10, color: "rgba(255,255,255,.5)", margin: "8px 0 0", lineHeight: 1.4 }}>{estimativa.premissa}</p>
                        </>
                      )}
                    </div>
                  </div>

                  <div>
                    <label style={{ fontSize: 13, fontWeight: 700, color: "var(--black)", display: "block", marginBottom: 10 }}>Duração da campanha</label>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {DURATIONS.map(d => (
                        <button key={d}
                          onClick={() => setForm(f => ({ ...f, duration: d }))}
                          style={{
                            padding: "8px 14px", borderRadius: 8, border: `2px solid ${form.duration === d ? "var(--green)" : "var(--border)"}`,
                            background: form.duration === d ? "var(--green-l)" : "white",
                            color: form.duration === d ? "var(--green-d)" : "var(--muted)",
                            fontWeight: 700, fontSize: 13, cursor: "pointer"
                          }}>{d}d</button>
                      ))}
                    </div>
                    <div style={{ marginTop: 12, padding: "10px 14px", background: "var(--green-l)", borderRadius: 10, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 12, color: "var(--green-d)", fontWeight: 600 }}>💰 Investimento total estimado:</span>
                      <span style={{ fontSize: 15, fontWeight: 900, color: "var(--green-d)" }}>
                        R$ {Math.round(form.budget * form.duration / 30).toLocaleString("pt-BR")}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* ── Step 5: Detalhes — com IntelligenceRecommendation ── */}
              {step === 5 && (
                <div>
                  <h2 style={{ fontFamily: "var(--font-display)", fontSize: 18, fontWeight: 800, color: "var(--black)", marginBottom: 6 }}>Detalhes da campanha</h2>
                  <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 20 }}>Quanto mais contexto, mais precisa será a estratégia da IA.</p>

                  {/* ── BLOCO: PRODUTO ANUNCIADO ── */}
                  <div style={{ background: (clientProfile as any)?.productName ? "#f0fdf4" : "#fffbeb", border: `2px solid ${(clientProfile as any)?.productName ? "#86efac" : "#fcd34d"}`, borderRadius: 14, padding: 16, marginBottom: 20 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontSize: 20 }}>📦</span>
                        <div>
                          <p style={{ fontSize: 13, fontWeight: 800, color: (clientProfile as any)?.productName ? "#166534" : "#92400e", margin: 0 }}>
                            Produto anunciado
                          </p>
                          <p style={{ fontSize: 11, color: (clientProfile as any)?.productName ? "#16a34a" : "#b45309", margin: 0 }}>
                            {(clientProfile as any)?.productName
                              ? "Nome em destaque nos criativos gerados pela IA"
                              : "⚠️ Preencha o nome do produto no perfil para copy personalizada"}
                          </p>
                        </div>
                      </div>
                      <button onClick={() => setLocation(`/projects/${projectId}/client`)}
                        style={{ fontSize: 11, fontWeight: 700, color: "#3b82f6",
                          background: "#eff6ff", padding: "4px 10px", borderRadius: 8,
                          border: "1px solid #bfdbfe", cursor: "pointer" }}>
                        ✏️ Editar perfil
                      </button>
                    </div>

                    {(clientProfile as any)?.productName ? (
                      <div className="prod-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                        {[
                          { icon: "🏷️", label: "Produto", value: (clientProfile as any)?.productName },
                          { icon: "🏢", label: "Empresa", value: (clientProfile as any)?.companyName },
                          { icon: "💰", label: "Preço", value: (clientProfile as any)?.productPrice || "—" },
                          { icon: "📣", label: "CTA", value: (clientProfile as any)?.productCTA || "—" },
                        ].map(({ icon, label, value }) => value && value !== "—" ? (
                          <div key={label} style={{ background: "white", borderRadius: 8, padding: "8px 10px", border: "1px solid #dcfce7" }}>
                            <p style={{ fontSize: 10, color: "#6b7280", margin: "0 0 2px" }}>{icon} {label}</p>
                            <p style={{ fontSize: 12, fontWeight: 700, color: "#111827", margin: 0 }}>{String(value).slice(0, 40)}</p>
                          </div>
                        ) : null)}
                        {(clientProfile as any)?.productProofPoints && (
                          <div style={{ gridColumn: "1 / -1", background: "white", borderRadius: 8, padding: "8px 10px", border: "1px solid #dcfce7" }}>
                            <p style={{ fontSize: 10, color: "#6b7280", margin: "0 0 2px" }}>⭐ Provas sociais</p>
                            <p style={{ fontSize: 11, color: "#111827", margin: 0 }}>{String((clientProfile as any)?.productProofPoints).slice(0, 80)}</p>
                          </div>
                        )}
                        {(clientProfile as any)?.copyStructure && (clientProfile as any)?.copyStructure !== "mixed" && (
                          <div style={{ gridColumn: "1 / -1", background: "#fef9c3", borderRadius: 8, padding: "6px 10px", border: "1px solid #fde68a" }}>
                            <p style={{ fontSize: 11, fontWeight: 700, color: "#854d0e", margin: 0 }}>
                              📐 Estrutura de copy: {(clientProfile as any)?.copyStructure}
                            </p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="prod-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                        {[
                          { icon: "🏢", label: "Empresa", value: (clientProfile as any)?.companyName },
                          { icon: "🎯", label: "Nicho", value: (clientProfile as any)?.niche },
                          { icon: "📦", label: "Produto", value: (clientProfile as any)?.productService?.slice(0, 50) },
                          { icon: "💰", label: "Budget mensal", value: (clientProfile as any)?.monthlyBudget ? `R$ ${(clientProfile as any)?.monthlyBudget?.toLocaleString("pt-BR")}` : null },
                        ].map(({ icon, label, value }) => value ? (
                          <div key={label} style={{ background: "white", borderRadius: 8, padding: "8px 10px", border: "1px solid #fde68a" }}>
                            <p style={{ fontSize: 10, color: "#6b7280", margin: "0 0 2px" }}>{icon} {label}</p>
                            <p style={{ fontSize: 12, fontWeight: 700, color: "#111827", margin: 0 }}>{String(value).slice(0, 40)}</p>
                          </div>
                        ) : null)}
                      </div>
                    )}
                  </div>

                  {/* ── RECOMENDAÇÃO INTELIGENTE (nova) ── */}
                  <IntelligenceRecommendation
                    platform={form.platform}
                    objective={form.objective}
                    niche={currentNiche}
                    orcamentoInformado={form.budget}
                    ctaDoPerfil={(clientProfile as any)?.productCTA ?? null}
                    sugestao={recPendente ? null : (recSugestao ?? null)}
                    onApply={(rec) => {
                      const plano = planejarAplicacao(form, rec, currentNiche);
                      setRecSugestao(plano.formatoSugerido ? `formato ${plano.formatoSugerido} (você escolheu outro, mantivemos o seu)` : null);
                      // Mudou orcamento ou duracao que o usuario ja tinha? Pede confirmacao mostrando o valor anterior.
                      if (plano.mudaOrcamento || plano.mudaDuracao) { setRecPendente(plano); return; }
                      setForm(f => ({ ...f, extraContext: plano.extraContexto || f.extraContext }));
                      toast.success("◎ Parâmetros da inteligência aplicados!");
                    }}
                  />
                  {recPendente && (
                    <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 12, padding: "12px 14px", marginBottom: 16 }}>
                      <p style={{ fontSize: 13, fontWeight: 800, color: "#92400e", margin: "0 0 6px" }}>Confirmar mudança nos valores da campanha?</p>
                      {recPendente.mudaOrcamento && (
                        <p style={{ fontSize: 12, color: "#78350f", margin: "0 0 4px" }}>Orçamento: R$ {recPendente.orcamentoAtual.toLocaleString("pt-BR")} (atual) → R$ {Number(recPendente.orcamentoNovo).toLocaleString("pt-BR")} (recomendado)</p>
                      )}
                      {recPendente.mudaDuracao && (
                        <p style={{ fontSize: 12, color: "#78350f", margin: "0 0 4px" }}>Duração: {recPendente.duracaoAtual} dias (atual) → {recPendente.duracaoNova} dias (recomendado)</p>
                      )}
                      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                        <button className="btn btn-sm btn-green" onClick={() => {
                          const p = recPendente;
                          if (p.mudaOrcamento) escolhasRef.current.orcamento = true; setForm(f => ({ ...f, budget: p.mudaOrcamento ? Number(p.orcamentoNovo) : f.budget, duration: p.mudaDuracao ? Number(p.duracaoNova) : f.duration, extraContext: p.extraContexto || f.extraContext }));
                          setRecPendente(null);
                          toast.success("◎ Parâmetros da inteligência aplicados!");
                        }}>Aplicar mudança</button>
                        <button className="btn btn-sm btn-ghost" onClick={() => { setRecPendente(null); toast.info("Mantivemos seus valores."); }}>Manter os meus</button>
                      </div>
                    </div>
                  )}

                  <label style={{ fontSize: 12, fontWeight: 700, color: "var(--black)", display: "block", marginBottom: 6 }}>Nome da campanha *</label>
                  <input className="input" placeholder="Ex: Campanha Leads Q1 2026"
                    value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                    style={{ marginBottom: 16, width: "100%" }} />

                  <label style={{ fontSize: 12, fontWeight: 700, color: "var(--black)", display: "block", marginBottom: 6 }}>
                    Contexto adicional <span style={{ fontWeight: 400, color: "var(--muted)" }}>(opcional)</span>
                  </label>
                  <textarea className="input" rows={5}
                    placeholder="Ex: Temos uma promoção de lançamento com 30% de desconto válida por 7 dias. Queremos priorizar público feminino de 25-45 anos em SP e RJ..."
                    value={form.extraContext}
                    onChange={e => setForm(f => ({ ...f, extraContext: e.target.value }))}
                    style={{ width: "100%", resize: "vertical", marginBottom: 8 }} />
                  <p style={{ fontSize: 12, color: "var(--muted)" }}>
                    A IA também usará os dados do perfil do cliente e dos concorrentes analisados.
                  </p>

                  {/* ── FORMULÁRIO DE LEADS META (se objetivo = leads) ── */}
                  {form.objective === "leads" && (
                    <div style={{ marginTop: 20, background: "#eff6ff", border: "2px solid #bfdbfe", borderRadius: 16, padding: 20 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
                        <span style={{ fontSize: 22 }}>📋</span>
                        <div>
                          <div style={{ fontSize: 14, fontWeight: 800, color: "#1d4ed8" }}>Formulário de Leads Meta</div>
                          <div style={{ fontSize: 12, color: "#3b82f6" }}>Pré-preenchido com os dados do cliente — edite se necessário</div>
                        </div>
                        <div style={{ marginLeft: "auto" }}>
                          <span style={{ fontSize: 10, fontWeight: 800, padding: "3px 10px", borderRadius: 20, background: "#dbeafe", color: "#1d4ed8" }}>
                            Converte 2-3x mais que landing page
                          </span>
                        </div>
                      </div>

                      {/* Nome do formulário */}
                      <div style={{ marginBottom: 12 }}>
                        <label style={{ fontSize: 11, fontWeight: 700, color: "#1e40af", display: "block", marginBottom: 4 }}>
                          Nome do formulário *
                        </label>
                        <input className="input"
                          value={(form as any).leadForm?.name || `Leads - ${form.name || "Campanha"}`}
                          onChange={e => setForm(f => ({ ...f, leadForm: { ...(f as any).leadForm, name: e.target.value } } as any))}
                          style={{ fontSize: 12, width: "100%" }}
                          placeholder="Ex: Leads Imóveis BC - Abril 2026" />
                      </div>

                      {/* Campos do formulário */}
                      <div style={{ marginBottom: 12 }}>
                        <label style={{ fontSize: 11, fontWeight: 700, color: "#1e40af", display: "block", marginBottom: 8 }}>
                          Campos para capturar
                        </label>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {[
                            { id: "FULL_NAME",   label: "👤 Nome completo",  required: true },
                            { id: "EMAIL",       label: "📧 E-mail",          required: true },
                            { id: "PHONE",       label: "📱 Telefone",        required: false },
                            { id: "CITY",        label: "📍 Cidade",          required: false },
                            { id: "STATE",       label: "🗺️ Estado",          required: false },
                            { id: "COMPANY_NAME",label: "🏢 Empresa",         required: false },
                          ].map(field => {
                            const selectedFields = (form as any).leadForm?.fields || ["FULL_NAME", "EMAIL", "PHONE"];
                            const isSelected = selectedFields.includes(field.id);
                            return (
                              <button key={field.id}
                                onClick={() => {
                                  if (field.required) return; // não remove obrigatórios
                                  const curr = (form as any).leadForm?.fields || ["FULL_NAME", "EMAIL", "PHONE"];
                                  const next = isSelected
                                    ? curr.filter((f: string) => f !== field.id)
                                    : [...curr, field.id];
                                  setForm(f => ({ ...f, leadForm: { ...(f as any).leadForm, fields: next } } as any));
                                }}
                                style={{
                                  padding: "5px 12px", borderRadius: 20, fontSize: 11, fontWeight: 700,
                                  border: `1px solid ${isSelected ? "#1d4ed8" : "#e2e8f0"}`,
                                  background: isSelected ? "#dbeafe" : "white",
                                  color: isSelected ? "#1d4ed8" : "#94a3b8",
                                  cursor: field.required ? "default" : "pointer",
                                  opacity: field.required ? 0.8 : 1,
                                }}>
                                {field.label} {field.required ? "(obrigatório)" : ""}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Pergunta personalizada */}
                      <div style={{ marginBottom: 12 }}>
                        <label style={{ fontSize: 11, fontWeight: 700, color: "#1e40af", display: "block", marginBottom: 4 }}>
                          Pergunta personalizada <span style={{ fontWeight: 400, color: "#3b82f6" }}>(opcional)</span>
                        </label>
                        <input className="input"
                          value={(form as any).leadForm?.customQuestion || ""}
                          onChange={e => setForm(f => ({ ...f, leadForm: { ...(f as any).leadForm, customQuestion: e.target.value } } as any))}
                          style={{ fontSize: 12, width: "100%" }}
                          placeholder={
                            segment === "imoveis_venda" ? "Ex: Você busca imóvel para morar ou investir?" :
                            segment === "infoprodutos"  ? "Ex: Qual é seu maior desafio hoje?" :
                            segment === "servicos_locais" ? "Ex: Qual serviço você tem interesse?" :
                            "Ex: Como podemos te ajudar?"
                          } />
                      </div>

                      {/* Mensagem de agradecimento */}
                      <div style={{ marginBottom: 12 }}>
                        <label style={{ fontSize: 11, fontWeight: 700, color: "#1e40af", display: "block", marginBottom: 4 }}>
                          Mensagem de agradecimento
                        </label>
                        <textarea className="input" rows={2}
                          value={(form as any).leadForm?.thankYouMessage || `Obrigado pelo interesse! Em breve nossa equipe entrará em contato.`}
                          onChange={e => setForm(f => ({ ...f, leadForm: { ...(f as any).leadForm, thankYouMessage: e.target.value } } as any))}
                          style={{ fontSize: 12, width: "100%", resize: "vertical" }} />
                      </div>

                      {/* URL de política de privacidade */}
                      <div style={{ marginBottom: 8 }}>
                        <label style={{ fontSize: 11, fontWeight: 700, color: "#1e40af", display: "block", marginBottom: 4 }}>
                          URL da Política de Privacidade *{" "}
                          <span style={{ fontWeight: 400, color: "#3b82f6" }}>(exigida pela Meta)</span>
                        </label>
                        <input className="input"
                          value={(form as any).leadForm?.privacyUrl || ""}
                          onChange={e => setForm(f => ({ ...f, leadForm: { ...(f as any).leadForm, privacyUrl: e.target.value } } as any))}
                          style={{ fontSize: 12, width: "100%" }}
                          placeholder="https://seusite.com.br/privacidade" />
                        {!(form as any).leadForm?.privacyUrl && (
                          <p style={{ fontSize: 10, color: "#ef4444", marginTop: 4 }}>
                            ⚠️ Obrigatório para publicar formulário de leads na Meta
                          </p>
                        )}
                      </div>

                      <div style={{ background: "#dbeafe", borderRadius: 8, padding: "8px 12px", marginTop: 8 }}>
                        <p style={{ fontSize: 11, color: "#1e40af", margin: 0, lineHeight: 1.5 }}>
                          💡 O formulário será criado automaticamente na Meta quando você publicar a campanha. 
                          Os dados dos leads ficam disponíveis no Meta Ads Manager para download.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* ── REGIÃO / PAÍS / GEOLOCALIZAÇÃO ── */}
                  <div style={{ marginTop: 16 }}>
                    <label style={{ fontSize: 12, fontWeight: 700, color: "var(--black)", display: "block", marginBottom: 8 }}>
                      📍 Localização do público
                    </label>

                    {/* Modo de segmentação */}
                    <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
                      {[
                        { value: "brasil",  label: "🇧🇷 Brasil" },
                        { value: "paises",  label: "🌎 Internacional" },
                        { value: "raio",    label: "📍 Por raio" },
                      ].map(m => (
                        <button key={m.value}
                          onClick={() => setForm(f => ({ ...f, locationMode: m.value as any, regions: [], countries: [] }))}
                          style={{
                            padding: "6px 14px", borderRadius: 20, fontSize: 11, fontWeight: 700,
                            border: `1px solid ${(form as any).locationMode === m.value ? "var(--green)" : "var(--border)"}`,
                            background: (form as any).locationMode === m.value ? "var(--green-l)" : "white",
                            color: (form as any).locationMode === m.value ? "var(--green-d)" : "var(--muted)",
                            cursor: "pointer",
                          }}>
                          {m.label}
                        </button>
                      ))}
                    </div>

                    {/* MODO BRASIL — estados */}
                    {(!(form as any).locationMode || (form as any).locationMode === "brasil") && (
                      <div>
                        <p style={{ fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>Selecione os estados (deixe vazio para Brasil todo)</p>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                          {["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"].map(uf => (
                            <button key={uf}
                              onClick={() => setForm(f => ({
                                ...f,
                                regions: f.regions.includes(uf)
                                  ? f.regions.filter(r => r !== uf)
                                  : [...f.regions, uf],
                              }))}
                              style={{
                                padding: "4px 10px", borderRadius: 16, fontSize: 11, fontWeight: 700,
                                border: `1px solid ${form.regions.includes(uf) ? "var(--green)" : "var(--border)"}`,
                                background: form.regions.includes(uf) ? "var(--green-l)" : "white",
                                color: form.regions.includes(uf) ? "var(--green-d)" : "var(--muted)",
                                cursor: "pointer",
                              }}>
                              {uf}
                            </button>
                          ))}
                        </div>
                        {form.regions.length > 0 && (
                          <p style={{ fontSize: 11, color: "var(--green-d)", fontWeight: 600 }}>
                            ◎ {form.regions.join(", ")}
                          </p>
                        )}
                      </div>
                    )}

                    {/* MODO INTERNACIONAL — países */}
                    {(form as any).locationMode === "paises" && (
                      <div>
                        <p style={{ fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>Selecione os países</p>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                          {[
                            { code: "BR", label: "🇧🇷 Brasil" },
                            { code: "PT", label: "🇵🇹 Portugal" },
                            { code: "US", label: "🇺🇸 EUA" },
                            { code: "AR", label: "🇦🇷 Argentina" },
                            { code: "CL", label: "🇨🇱 Chile" },
                            { code: "CO", label: "🇨🇴 Colômbia" },
                            { code: "MX", label: "🇲🇽 México" },
                            { code: "ES", label: "🇪🇸 Espanha" },
                            { code: "FR", label: "🇫🇷 França" },
                            { code: "DE", label: "🇩🇪 Alemanha" },
                            { code: "IT", label: "🇮🇹 Itália" },
                            { code: "GB", label: "🇬🇧 Reino Unido" },
                            { code: "CA", label: "🇨🇦 Canadá" },
                            { code: "AU", label: "🇦🇺 Austrália" },
                            { code: "JP", label: "🇯🇵 Japão" },
                            { code: "AO", label: "🇦🇴 Angola" },
                            { code: "MZ", label: "🇲🇿 Moçambique" },
                            { code: "UY", label: "🇺🇾 Uruguai" },
                            { code: "PY", label: "🇵🇾 Paraguai" },
                            { code: "PE", label: "🇵🇪 Peru" },
                          ].map(c => {
                            const countries = (form as any).countries || [];
                            return (
                              <button key={c.code}
                                onClick={() => setForm(f => ({
                                  ...f,
                                  countries: countries.includes(c.code)
                                    ? countries.filter((x: string) => x !== c.code)
                                    : [...countries, c.code],
                                } as any))}
                                style={{
                                  padding: "5px 12px", borderRadius: 16, fontSize: 11, fontWeight: 700,
                                  border: `1px solid ${countries.includes(c.code) ? "var(--green)" : "var(--border)"}`,
                                  background: countries.includes(c.code) ? "var(--green-l)" : "white",
                                  color: countries.includes(c.code) ? "var(--green-d)" : "var(--muted)",
                                  cursor: "pointer",
                                }}>
                                {c.label}
                              </button>
                            );
                          })}
                        </div>
                        {((form as any).countries || []).length > 0 && (
                          <p style={{ fontSize: 11, color: "var(--green-d)", fontWeight: 600 }}>
                            ◎ {((form as any).countries || []).join(", ")}
                          </p>
                        )}
                      </div>
                    )}

                    {/* MODO RAIO — cidade + km */}
                    {(form as any).locationMode === "raio" && (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 10 }}>
                        <div>
                          <label style={{ fontSize: 11, color: "var(--muted)", display: "block", marginBottom: 4 }}>Cidade / endereço</label>
                          <input className="input"
                            placeholder="Ex: Balneário Camboriú, SC"
                            value={(form as any).geoCity || ""}
                            onChange={e => setForm(f => ({ ...f, geoCity: e.target.value } as any))}
                            style={{ fontSize: 12 }} />
                        </div>
                        <div>
                          <label style={{ fontSize: 11, color: "var(--muted)", display: "block", marginBottom: 4 }}>Raio</label>
                          <select className="input"
                            value={(form as any).geoRadius || 15}
                            onChange={e => setForm(f => ({ ...f, geoRadius: Number(e.target.value) } as any))}
                            style={{ fontSize: 12, width: 100 }}>
                            {[5,10,15,20,30,40,50,80,100].map(r => (
                              <option key={r} value={r}>{r} km</option>
                            ))}
                          </select>
                        </div>
                        {(form as any).geoCity && (
                          <p style={{ fontSize: 11, color: "var(--green-d)", fontWeight: 600, gridColumn: "1/-1" }}>
                            ◎ Raio de {(form as any).geoRadius || 15}km em torno de {(form as any).geoCity}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* ── AJUSTE 3: Faixa etária ── */}
                  <div style={{ marginTop: 16, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 700, color: "var(--black)", display: "block", marginBottom: 6 }}>
                        👤 Idade mínima
                      </label>
                      <select className="input" value={form.ageMin}
                        onChange={e => setForm(f => ({ ...f, ageMin: Number(e.target.value) }))}
                        style={{ fontSize: 12 }}>
                        {[18,21,25,28,30,32,35,40,45,50].map(a => (
                          <option key={a} value={a}>{a} anos</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 700, color: "var(--black)", display: "block", marginBottom: 6 }}>
                        👤 Idade máxima
                      </label>
                      <select className="input" value={form.ageMax}
                        onChange={e => setForm(f => ({ ...f, ageMax: Number(e.target.value) }))}
                        style={{ fontSize: 12 }}>
                        {[35,40,45,48,50,55,58,60,65].map(a => (
                          <option key={a} value={a}>{a} anos</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* ── AJUSTE 2: Formato de mídia ── */}
                  <div style={{ marginTop: 16 }}>
                    <label style={{ fontSize: 12, fontWeight: 700, color: "var(--black)", display: "block", marginBottom: 6 }}>
                      🖼️ Formato das imagens/vídeos
                    </label>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {[
                        { value: "vertical",   label: "📱 Vertical (9:16)",    desc: "Stories, Reels, TikTok" },
                        { value: "square",     label: "⬜ Quadrado (1:1)",     desc: "Feed universal" },
                        { value: "horizontal", label: "🖥️ Horizontal (16:9)", desc: "YouTube, Display" },
                        { value: "mixed",      label: "🔀 Misto",              desc: "A IA decide" },
                      ].map(opt => (
                        <button key={opt.value}
                          onClick={() => setForm(f => ({ ...f, mediaFormat: opt.value as any }))}
                          style={{
                            padding: "8px 14px", borderRadius: 10, fontSize: 11, fontWeight: 700,
                            border: `1px solid ${form.mediaFormat === opt.value ? "var(--green)" : "var(--border)"}`,
                            background: form.mediaFormat === opt.value ? "var(--green-l)" : "white",
                            color: form.mediaFormat === opt.value ? "var(--green-d)" : "var(--muted)",
                            cursor: "pointer", textAlign: "left" as const,
                          }}>
                          <div>{opt.label}</div>
                          <div style={{ fontSize: 9, fontWeight: 400, marginTop: 2 }}>{opt.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* ── AJUSTE 4: Perfil do público — dinâmico por segmento ── */}
                  <div style={{ marginTop: 16 }}>
                    <label style={{ fontSize: 12, fontWeight: 700, color: "var(--black)", display: "block", marginBottom: 6 }}>
                      🎯 Perfil do público
                    </label>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {((): { value: string; label: string; desc: string }[] => {
                        // Perfis dinâmicos por segmento
                        const profiles: Record<string, { value: string; label: string; desc: string }[]> = {
                          imoveis_venda: [
                            { value: "moradia",    label: "🏠 Moradia",    desc: "Comprar para morar" },
                            { value: "investidor", label: "💰 Investidor", desc: "Renda passiva/aluguel" },
                            { value: "geral",      label: "👥 Ambos",      desc: "Moradia e investimento" },
                          ],
                          imoveis_locacao: [
                            { value: "moradia",    label: "🏠 Residencial", desc: "Morar no imóvel" },
                            { value: "investidor", label: "🏖️ Temporada",   desc: "Airbnb/aluguel curto" },
                            { value: "geral",      label: "👥 Ambos",       desc: "Todos os perfis" },
                          ],
                          ecommerce: [
                            { value: "geral",      label: "🛒 Comprador",   desc: "Público geral consumidor" },
                            { value: "moradia",    label: "🎁 Presente",    desc: "Comprando para oferecer" },
                            { value: "investidor", label: "🏪 Revendedor",  desc: "Compra para revender" },
                          ],
                          servicos_locais: [
                            { value: "geral",      label: "👥 Geral",       desc: "Público local" },
                            { value: "moradia",    label: "👤 Pessoa física", desc: "Consumidor individual" },
                            { value: "investidor", label: "🏢 Empresa",     desc: "Pessoa jurídica" },
                          ],
                          infoprodutos: [
                            { value: "moradia",    label: "🌱 Iniciante",   desc: "Começando do zero" },
                            { value: "investidor", label: "📈 Avançado",    desc: "Já tem experiência" },
                            { value: "geral",      label: "👥 Todos",       desc: "Todos os níveis" },
                          ],
                          saude_estetica: [
                            { value: "moradia",    label: "💆 Bem-estar",   desc: "Saúde e qualidade de vida" },
                            { value: "investidor", label: "✨ Estética",    desc: "Procedimentos estéticos" },
                            { value: "geral",      label: "👥 Ambos",       desc: "Saúde e estética" },
                          ],
                          alimentacao: [
                            { value: "geral",      label: "🍔 Delivery",    desc: "Pede em casa" },
                            { value: "moradia",    label: "🪑 No local",    desc: "Come no restaurante" },
                            { value: "investidor", label: "🎉 Eventos",     desc: "Catering/encomendas" },
                          ],
                          moda_varejo: [
                            { value: "geral",      label: "👗 Consumidor",  desc: "Compra para si" },
                            { value: "moradia",    label: "🎁 Presente",    desc: "Compra para oferecer" },
                            { value: "investidor", label: "🏪 Revendedor",  desc: "Compra para revender" },
                          ],
                          b2b: [
                            { value: "moradia",    label: "🏢 PME",         desc: "Pequenas e médias empresas" },
                            { value: "investidor", label: "🏭 Enterprise",  desc: "Grandes empresas" },
                            { value: "geral",      label: "👥 Todos",       desc: "Todos os portes" },
                          ],
                        };
                        return profiles[segment] || [
                          { value: "geral",      label: "👥 Geral",       desc: "Público amplo" },
                          { value: "moradia",    label: "👤 Específico",  desc: "Perfil definido" },
                          { value: "investidor", label: "🎯 Avançado",    desc: "Alta intenção" },
                        ];
                      })().map(opt => (
                        <button key={opt.value}
                          onClick={() => setForm(f => ({ ...f, audienceProfile: opt.value as any }))}
                          style={{
                            flex: 1, padding: "10px 12px", borderRadius: 10, fontSize: 11, fontWeight: 700,
                            border: `1px solid ${form.audienceProfile === opt.value ? "var(--green)" : "var(--border)"}`,
                            background: form.audienceProfile === opt.value ? "var(--green-l)" : "white",
                            color: form.audienceProfile === opt.value ? "var(--green-d)" : "var(--muted)",
                            cursor: "pointer",
                          }}>
                          <div>{opt.label}</div>
                          <div style={{ fontSize: 9, fontWeight: 400, marginTop: 2 }}>{opt.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Step 6: Match IA */}
              {step === 6 && (
                <div>
                  <h2 style={{ fontFamily: "var(--font-display)", fontSize: 18, fontWeight: 800, color: "var(--black)", marginBottom: 6 }}>📸 Fotos do anúncio</h2>
                  <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 16 }}>
                    Escolha como os criativos da campanha serão feitos.
                  </p>

                  {/* Dois modos — escolha explícita (veredito do Conselho) */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 20 }}>
                    <button
                      onClick={() => setForm(f => ({ ...f, creativeMode: "upload" }))}
                      style={{ padding: "18px 14px", borderRadius: 14, textAlign: "left", cursor: "pointer",
                        border: form.creativeMode === "upload" ? "2px solid var(--green, #16a34a)" : "2px solid var(--border, #e2e8f0)",
                        background: form.creativeMode === "upload" ? "var(--green-l, #f0fdf4)" : "#fff" }}>
                      <div style={{ fontSize: 22, marginBottom: 6 }}>📸</div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: "var(--black)" }}>Usar minhas fotos</div>
                      <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 4 }}>A IA analisa suas fotos reais e escreve as copies para elas.</div>
                    </button>
                    <button
                      onClick={() => setForm(f => ({ ...f, creativeMode: "auto" }))}
                      style={{ padding: "18px 14px", borderRadius: 14, textAlign: "left", cursor: "pointer",
                        border: form.creativeMode === "auto" ? "2px solid var(--green, #16a34a)" : "2px solid var(--border, #e2e8f0)",
                        background: form.creativeMode === "auto" ? "var(--green-l, #f0fdf4)" : "#fff" }}>
                      <div style={{ fontSize: 22, marginBottom: 6 }}>✨</div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: "var(--black)" }}>Deixar a IA criar</div>
                      <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 4 }}>Imagens e copies geradas automaticamente, como hoje.</div>
                    </button>
                  </div>

                  {form.creativeMode === "upload" && (<>
                  <input
                    id="campaign-image-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic"
                    multiple
                    style={{ display: "none" }}
                    onChange={async (e) => {
                      const files = Array.from(e.target.files || []);
                      e.target.value = ""; // permite re-selecionar o mesmo arquivo
                      const remaining = 10 - form.uploadedImages.length;
                      if (files.length > remaining) {
                        toast.warning(`Limite de 10 imagens — apenas as primeiras ${remaining} serão enviadas.`);
                      }
                      for (const file of files.slice(0, remaining)) {
                        if (file.size > 8 * 1024 * 1024) { toast.error(`${file.name}: máximo 8MB.`); continue; }
                        const localUrl = URL.createObjectURL(file);
                        // Placeholder otimista com status "analyzing"
                        setForm(f => ({ ...f, imageInsights: [...f.imageInsights, { url: localUrl, summary: "", score: null, status: "analyzing" as const }] }));
                        try {
                          const base64 = await new Promise<string>((res, rej) => {
                            const r = new FileReader();
                            r.onload = () => res(String(r.result));
                            r.onerror = rej;
                            r.readAsDataURL(file);
                          });
                          const result = await uploadImageMutation.mutateAsync({
                            projectId, base64Data: base64, fileName: file.name.replace(/\.[^.]+$/, "").slice(0, 40),
                          });
                          setForm(f => ({
                            ...f,
                            uploadedImages: [...f.uploadedImages, result.url],
                            imageInsights: f.imageInsights.map(ins => ins.url === localUrl
                              ? { url: result.url, summary: result.summary || "", score: result.score, status: "done" as const }
                              : ins),
                          }));
                        } catch (err: any) {
                          setForm(f => ({ ...f, imageInsights: f.imageInsights.filter(ins => ins.url !== localUrl) }));
                          toast.error(err?.message || `Falha ao enviar ${file.name}`);
                        }
                      }
                    }}
                  />

                  <button
                    onClick={() => document.getElementById("campaign-image-input")?.click()}
                    disabled={form.uploadedImages.length >= 10}
                    style={{ width: "100%", padding: "28px 16px", borderRadius: 14, border: "2px dashed var(--border, #cbd5e1)",
                      background: "var(--off, #f8fafc)", cursor: form.uploadedImages.length >= 10 ? "not-allowed" : "pointer",
                      fontSize: 14, color: "var(--muted)", fontWeight: 600, marginBottom: 16 }}>
                    {form.uploadedImages.length >= 10
                      ? "Limite de 10 imagens atingido"
                      : "📤 Toque para escolher fotos da galeria"}
                    <div style={{ fontSize: 11, fontWeight: 400, marginTop: 4 }}>JPG, PNG, WEBP ou HEIC · máx 8MB cada</div>
                  </button>

                  {form.imageInsights.length > 0 && (<>
                    <p style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 8 }}>
                      💡 Arraste para reordenar. A <b>1ª imagem</b> é o card principal do anúncio.
                    </p>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 10 }}>
                      {form.imageInsights.map((ins, idx) => (
                        <div key={`${ins.url}-${idx}`}
                          draggable={ins.status === "done"}
                          onDragStart={() => setDragIndex(idx)}
                          onDragOver={(e) => { e.preventDefault(); setDragOverIndex(idx); }}
                          onDragEnd={() => { setDragIndex(null); setDragOverIndex(null); }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragIndex !== null) reorderImages(dragIndex, idx);
                            setDragIndex(null); setDragOverIndex(null);
                          }}
                          style={{ position: "relative", borderRadius: 12, overflow: "hidden",
                            border: dragOverIndex === idx && dragIndex !== idx ? "2px solid var(--green, #16a34a)" : "1px solid var(--border, #e2e8f0)",
                            background: "#fff", cursor: ins.status === "done" ? "grab" : "default",
                            opacity: dragIndex === idx ? 0.4 : 1, transition: "opacity .15s, border .15s" }}>
                          <img src={ins.url} alt={`Imagem ${idx + 1}`} draggable={false}
                            style={{ width: "100%", aspectRatio: "1", objectFit: "cover", display: "block", opacity: ins.status === "analyzing" ? 0.6 : 1 }} />

                          {/* Badge de posição — destaca o card principal */}
                          <div style={{ position: "absolute", top: 6, left: 6, minWidth: 20, height: 20, padding: "0 6px",
                            borderRadius: 10, background: idx === 0 ? "var(--green, #16a34a)" : "rgba(0,0,0,0.6)",
                            color: "white", fontSize: 10, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>
                            {idx === 0 ? "★ 1º" : idx + 1}
                          </div>

                          <button
                            onClick={() => setForm(f => ({
                              ...f,
                              uploadedImages: f.uploadedImages.filter(u => u !== ins.url),
                              imageInsights: f.imageInsights.filter(i2 => i2.url !== ins.url),
                            }))}
                            style={{ position: "absolute", top: 6, right: 6, width: 24, height: 24, borderRadius: "50%", border: "none",
                              background: "rgba(0,0,0,0.65)", color: "white", fontSize: 12, cursor: "pointer", lineHeight: 1 }}>✕</button>

                          <div style={{ padding: "6px 8px", fontSize: 11, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                            {ins.status === "analyzing" && <span style={{ color: "var(--muted)" }}>⏳ Analisando...</span>}
                            {ins.status === "done" && (<>
                              <span style={{ color: ins.score !== null && ins.score >= 70 ? "#16a34a" : ins.score !== null && ins.score >= 40 ? "#d97706" : "var(--muted)", fontWeight: 700 }}>
                                {ins.score !== null ? `✓ ${ins.score}/100` : "✓ Enviada"}
                              </span>
                              {/* Fallback mobile: setas para reordenar (touch não suporta drag HTML5) */}
                              <span style={{ display: "flex", gap: 2 }}>
                                <button disabled={idx === 0}
                                  onClick={() => reorderImages(idx, idx - 1)}
                                  style={{ border: "none", background: "transparent", cursor: idx === 0 ? "default" : "pointer", opacity: idx === 0 ? 0.25 : 1, fontSize: 13, padding: 0, lineHeight: 1 }}
                                  title="Mover para trás">◀</button>
                                <button disabled={idx === form.imageInsights.length - 1}
                                  onClick={() => reorderImages(idx, idx + 1)}
                                  style={{ border: "none", background: "transparent", cursor: idx === form.imageInsights.length - 1 ? "default" : "pointer", opacity: idx === form.imageInsights.length - 1 ? 0.25 : 1, fontSize: 13, padding: 0, lineHeight: 1 }}
                                  title="Mover para frente">▶</button>
                              </span>
                            </>)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>)}

                  {/* Direitos de uso — obrigatório para publicar com fotos próprias */}
                  {form.uploadedImages.length > 0 && (
                    <label style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 14, fontSize: 12, color: "var(--dark)", cursor: "pointer" }}>
                      <input type="checkbox" checked={form.imageRightsConfirmed}
                        onChange={(e) => setForm(f => ({ ...f, imageRightsConfirmed: e.target.checked }))}
                        style={{ marginTop: 2 }} />
                      <span>Confirmo que tenho direito de uso destas imagens para publicidade (fotos próprias ou com autorização do fotógrafo/proprietário).</span>
                    </label>
                  )}
                  </>)}
                </div>
              )}

              {step === 7 && (
                <div>
                  <h2 style={{ fontFamily: "var(--font-display)", fontSize: 18, fontWeight: 800, color: "var(--black)", marginBottom: 6 }}>🧠 Intelligent Matching Engine</h2>
                  <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 20 }}>A IA analisa seu perfil, nicho e objetivo para recomendar a configuração com maior chance de sucesso.</p>
                  {!matchResult && (
                    <div style={{ textAlign: "center", padding: "32px 0" }}>
                      <div style={{ fontSize: 48, marginBottom: 12 }}>🎯</div>
                      <p style={{ fontSize: 14, color: "var(--dark)", fontWeight: 600, marginBottom: 8 }}>Calcular score de compatibilidade</p>
                      <p style={{ fontSize: 12, color: "var(--muted)", marginBottom: 24 }}>O motor analisa nicho, objetivo, público, plataforma, budget e histórico para gerar um score 0–100.</p>
                      <button onClick={handleMatch} disabled={matching}
                        style={{ background: "linear-gradient(135deg,#1d4ed8,#7c3aed)", color: "white", fontWeight: 700, fontSize: 14, padding: "12px 28px", borderRadius: 12, border: "none", cursor: matching ? "wait" : "pointer", minWidth: 220 }}>
                        {matching ? "⏳ Calculando..." : "✨ Calcular Match Score"}
                      </button>
                    </div>
                  )}
                  {matchResult && (
                    <div>
                      <div style={{ background: "linear-gradient(135deg,#0f172a,#1e3a5f)", borderRadius: 14, padding: 20, marginBottom: 16, color: "white" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                          <div>
                            <p style={{ fontSize: 11, color: "rgba(255,255,255,.6)", marginBottom: 4, textTransform: "uppercase", letterSpacing: 1 }}>Plataforma recomendada</p>
                            <p style={{ fontSize: 16, fontWeight: 800 }}>{matchResult.recommended?.label}</p>
                          </div>
                          <div style={{ textAlign: "right" }}>
                            <div style={{ fontSize: 42, fontWeight: 900, color: matchResult.recommended?.score >= 80 ? "#4ade80" : "#fbbf24", lineHeight: 1 }}>{matchResult.recommended?.score}</div>
                            <div style={{ fontSize: 11, color: "rgba(255,255,255,.5)" }}>/ 100</div>
                          </div>
                        </div>
                        <div style={{ background: "rgba(255,255,255,.15)", borderRadius: 6, height: 8, marginBottom: 12 }}>
                          <div style={{ background: matchResult.recommended?.score >= 80 ? "#4ade80" : "#fbbf24", borderRadius: 6, height: "100%", width: `${matchResult.recommended?.score}%` }} />
                        </div>
                        {textoDaAnaliseEstrategica(matchResult.reasoning) && <p style={{ fontSize: 12, color: "rgba(255,255,255,.75)", lineHeight: 1.6 }}>{textoDaAnaliseEstrategica(matchResult.reasoning)}</p>}
                      </div>
                      <div className="match-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
                        {[
                          { icon: "💡", label: "Ângulo criativo", value: matchResult.topAngle },
                          { icon: "🎬", label: "Tipo de criativo", value: matchResult.topCreativeType },
                          { icon: "👆", label: "CTA recomendado", value: matchResult.topCTA },
                          { icon: "👥", label: "Público ideal",   value: matchResult.audienceSummary },
                        ].map(item => (
                          <div key={item.label} style={{ background: "var(--off)", borderRadius: 10, padding: "12px 14px" }}>
                            <p style={{ fontSize: 10, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", marginBottom: 4 }}>{item.icon} {item.label}</p>
                            <p style={{ fontSize: 12, color: "var(--dark)", lineHeight: 1.4 }}>{item.value}</p>
                          </div>
                        ))}
                      </div>
                      {matchResult.budgetTip && (
                        <div style={{ background: "#fef3c7", border: "1px solid #fcd34d", borderRadius: 10, padding: "10px 14px", marginBottom: 12 }}>
                          <p style={{ fontSize: 12, color: "#92400e" }}>💰 {matchResult.budgetTip}</p>
                        </div>
                      )}
                      {matchResult.recommended?.insights?.map((ins: string, i: number) => (
                        <div key={i} style={{ display: "flex", gap: 8, marginBottom: 6 }}>
                          <span style={{ color: "var(--green)", flexShrink: 0 }}>✓</span>
                          <p style={{ fontSize: 12, color: "var(--dark)" }}>{ins}</p>
                        </div>
                      ))}
                      {matchResult.recommended?.warnings?.map((w: string, i: number) => (
                        <div key={i} style={{ display: "flex", gap: 8, marginBottom: 6 }}>
                          <span style={{ flexShrink: 0 }}>◬</span>
                          <p style={{ fontSize: 12, color: "#92400e" }}>{w}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Step 7: Confirmação */}
              {step === 8 && (
                <div>
                  <h2 style={{ fontFamily: "var(--font-display)", fontSize: 18, fontWeight: 800, color: "var(--black)", marginBottom: 6 }}>Pronto para gerar</h2>
                  <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 20 }}>Confirme os parâmetros e a IA vai criar sua estratégia completa.</p>

                  {missingMarketAnalysis && campaignCheck.allowed && (
                    <div style={{ background:"#eff6ff", border:"1px solid #bfdbfe", borderRadius:12, padding:"12px 16px", marginBottom:16 }}>
                      <p style={{ fontSize:13, fontWeight:700, color:"#1d4ed8", marginBottom:4 }}>💡 Dica: adicione análise de concorrentes</p>
                      <p style={{ fontSize:12, color:"#3b82f6" }}>O Módulo 2 enriquece os criativos com dados reais do mercado. Você pode gerar agora e adicionar depois.</p>
                    </div>
                  )}
                  {!campaignCheck.allowed && (
                    <div style={{ background:"#fef3c7", border:"1px solid #fcd34d", borderRadius:12, padding:"14px 16px", marginBottom:16 }}>
                      <p style={{ fontSize:13, fontWeight:700, color:"#92400e", marginBottom:4 }}>⚠️ Limite do plano {planName}</p>
                      <p style={{ fontSize:12, color:"#b45309", marginBottom:8 }}>{campaignCheck.reason}</p>
                      <a href="/pricing" style={{ fontSize:12, fontWeight:700, color:"#d97706" }}>Fazer upgrade →</a>
                    </div>
                  )}
                  {briefingReadiness.status !== "ready" && (
                    <div style={{
                      background: briefingBlocked ? "#fef2f2" : "#fffbeb",
                      border: `1px solid ${briefingBlocked ? "#fecaca" : "#fde68a"}`,
                      borderRadius: 12,
                      padding: "14px 16px",
                      marginBottom: 16,
                    }}>
                      <p style={{ fontSize: 13, fontWeight: 800, color: briefingBlocked ? "#991b1b" : "#92400e", marginBottom: 6 }}>
                        Briefing {briefingReadiness.score}/100
                      </p>
                      <p style={{ fontSize: 12, color: briefingBlocked ? "#b91c1c" : "#b45309", marginBottom: 10 }}>
                        {briefingReadiness.summary}
                      </p>
                      {briefingReadiness.issues.slice(0, 5).map((issue) => (
                        <div key={`${issue.field}-${issue.severity}`} style={{ display: "flex", gap: 8, marginTop: 6 }}>
                          <span style={{ fontSize: 11, fontWeight: 900, color: issue.severity === "required" ? "#dc2626" : "#d97706", flexShrink: 0 }}>
                            {issue.severity === "required" ? "Obrigatório" : "Recomendado"}
                          </span>
                          <p style={{ fontSize: 12, color: "#374151", margin: 0 }}>{issue.question}</p>
                        </div>
                      ))}
                      {profileBlocked && (
                        <button onClick={() => setLocation(`/projects/${projectId}/client`)}
                          style={{ marginTop: 12, background: "white", border: "1px solid var(--border)", borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 800, cursor: "pointer" }}>
                          Abrir perfil do cliente
                        </button>
                      )}
                    </div>
                  )}
                  {matchResult && (
                    <div style={{ background: "var(--green-l)", border: "1px solid var(--green)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, display: "flex", gap: 10, alignItems: "center" }}>
                      <span style={{ fontSize: 20 }}>🎯</span>
                      <div>
                        <p style={{ fontSize: 12, fontWeight: 700, color: "var(--green-d)" }}>Match Score: {matchResult.recommended?.score}/100</p>
                        <p style={{ fontSize: 11, color: "var(--green-d)" }}>Avaliação para {selectedPlat?.label ?? form.platform}</p>
                        {sugestaoDeTroca(form.platform, matchResult) && (
                          <p style={{ fontSize: 11, color: "#92400e", marginTop: 4 }}>{sugestaoDeTroca(form.platform, matchResult)}</p>
                        )}
                      </div>
                    </div>
                  )}
                  {/* Produto anunciado em destaque */}
                  {(clientProfile as any)?.productName && (
                    <div style={{ background: "#f0fdf4", border: "2px solid #16a34a", borderRadius: 12, padding: "12px 16px", marginBottom: 14, display: "flex", alignItems: "center", gap: 10 }}>
                      <span style={{ fontSize: 22 }}>📦</span>
                      <div style={{ flex: 1 }}>
                        <p style={{ fontSize: 10, color: "#16a34a", fontWeight: 700, margin: "0 0 2px", textTransform: "uppercase" }}>Produto anunciado</p>
                        <p style={{ fontSize: 16, fontWeight: 900, color: "#14532d", margin: 0 }}>{(clientProfile as any)?.productName}</p>
                        {(clientProfile as any)?.productPrice && (
                          <p style={{ fontSize: 12, color: "#166534", margin: "2px 0 0" }}>{(clientProfile as any)?.productPrice}</p>
                        )}
                      </div>
                      {(clientProfile as any)?.productCTA && (
                        <span style={{ background: "#1877f2", color: "white", fontSize: 11, fontWeight: 800, padding: "6px 12px", borderRadius: 20 }}>
                          {(clientProfile as any)?.productCTA}
                        </span>
                      )}
                    </div>
                  )}

                  {[
                    ["Nome",       form.name || "—"],
                    ["Objetivo",   `${selectedObj?.icon} ${selectedObj?.label}`],
                    ["Plataforma", `${selectedPlat?.icon} ${selectedPlat?.label}`],
                    ["Orçamento",  `${selectedBudget?.label ?? `R$ ${form.budget.toLocaleString()}`} no período, ≈ R$ ${Math.round(form.budget / (form.duration || 30)).toLocaleString("pt-BR")}/dia (${selectedBudget?.tier ?? ""})`],
                    ["Duração",    `${form.duration} dias`],
                    ["Nicho",      currentNiche],
                    ...(clientProfile as any)?.copyStructure && (clientProfile as any)?.copyStructure !== "mixed"
                      ? [["Estrutura copy", (clientProfile as any)?.copyStructure]]
                      : [],
                  ].map(([k, v]) => (
                    <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
                      <span style={{ fontSize: 13, color: "var(--muted)" }}>{k}</span>
                      <span style={{ fontSize: 13, fontWeight: 700, color: "var(--black)" }}>{v}</span>
                    </div>
                  ))}
                  <div style={{ marginTop: 20, background: "var(--navy)", borderRadius: 12, padding: 16 }}>
                    <p style={{ fontSize: 12, color: "rgba(255,255,255,.8)", lineHeight: 1.7 }}>🤖 A IA vai gerar: estratégia completa, conjuntos de anúncios, criativos, copies, funil de conversão e plano de execução.</p>
                  </div>
                </div>
              )}

              {/* Navegação — mobile-first: botões em coluna em telas pequenas */}
              <div style={{ marginTop: 28 }}>
                {/* Botão de auditoria — só no step 7 */}
                {step === 8 && (
                  <button
                    onClick={() => setShowBuilderAudit(a => !a)}
                    style={{ width: "100%", marginBottom: 12, background: showBuilderAudit ? "#1e293b" : "var(--off)",
                      color: showBuilderAudit ? "white" : "var(--black)", fontWeight: 700, fontSize: 13,
                      padding: "10px 16px", borderRadius: 10, border: "1px solid var(--border)",
                      cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                    🔍 {showBuilderAudit ? "Fechar auditoria" : "Pré-auditar briefing"}
                  </button>
                )}
                <div className="nav-buttons" style={{ display: "flex", gap: 10 }}>
                  {step > 1
                    ? <button className="btn btn-md btn-ghost" style={{ flex: "0 0 auto" }}
                        onClick={() => setStep(s => s - 1)}>← Voltar</button>
                    : <div />
                  }
                  <div style={{ flex: 1 }}>
                    {step === 1
                      ? <button className="btn btn-md btn-primary" style={{ width: "100%" }}
                          onClick={() => setStep(2)} disabled={!segment}>
                          {segment ? "Continuar →" : "Selecione um segmento"}
                        </button>
                      : step < 5
                      ? <button className="btn btn-md btn-primary" style={{ width: "100%" }}
                          onClick={() => setStep(s => s + 1)}>Continuar →</button>
                      : step === 5
                      ? <button className="btn btn-md btn-primary" style={{ width: "100%" }} onClick={() => {
                          if (!form.name.trim()) { toast.error("Informe o nome da campanha antes de continuar."); return; }
                          setStep(6);
                        }}>Continuar →</button>
                      : step === 6
                      ? <button className="btn btn-md btn-primary" style={{ width: "100%" }}
                          onClick={() => {
                            if (form.creativeMode === "upload" && form.uploadedImages.length > 0 && !form.imageRightsConfirmed) {
                              toast.error("Confirme o direito de uso das imagens para continuar."); return;
                            }
                            if (form.creativeMode === "upload" && form.imageInsights.some(i => i.status === "analyzing")) {
                              toast.warning("Aguarde a análise das fotos terminar."); return;
                            }
                            setStep(7);
                          }}>
                          {form.creativeMode === "auto"
                            ? "Continuar →"
                            : form.uploadedImages.length > 0
                              ? `Continuar com ${form.uploadedImages.length} foto(s) →`
                              : "Continuar sem fotos →"}
                        </button>
                      : step === 7
                      ? <button className="btn btn-md btn-primary" style={{ width: "100%" }} disabled={matching} onClick={() => {
                          refetchProfile();
                          matchResult ? setStep(8) : handleMatch();
                        }}>
                          {matching ? "⏳ Calculando..." : matchResult ? "Continuar →" : "Calcular Match →"}
                        </button>
                      : <button className="btn btn-md btn-green" style={{ width: "100%" }}
                          onClick={handleGenerate}
                          disabled={generating || generateMutation.isPending || !form.name.trim() || creationBlocked}>
                          {generating || generateMutation.isPending ? "⏳ Gerando campanha..." : creationBlocked ? "⚠️ Ajuste o briefing" : "✨ Gerar com IA"}
                        </button>
                    }
                    {(generating || generateMutation.isPending) && <ProgressoDaGeracao andamento={andamentoGeracao} />}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Sidebar: campanhas anteriores */}
          <div>
            <div style={{ background: "white", border: "1px solid var(--border)", borderRadius: 16, padding: 20 }}>
              <p style={{ fontSize: 13, fontWeight: 700, color: "var(--black)", marginBottom: 14 }}>
                Campanhas geradas <span style={{ color: "var(--muted)", fontWeight: 400 }}>({campaigns?.length || 0})</span>
              </p>
              {!campaigns?.length ? (
                <p style={{ fontSize: 12, color: "var(--muted)", textAlign: "center", padding: "24px 0" }}>
                  Nenhuma campanha gerada ainda.
                </p>
              ) : (
                campaigns.map((c: any) => (
                  <div key={c.id}
                    onClick={() => setLocation(`/projects/${projectId}/campaign/result/${c.id}`)}
                    style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "12px 14px", marginBottom: 8, cursor: "pointer", transition: "all .15s" }}
                    className="campaign-card"
                    onMouseEnter={e => { e.currentTarget.style.borderColor = "var(--green)"; e.currentTarget.style.background = "var(--green-l)"; }}
                    onMouseLeave={e => { e.currentTarget.style.borderColor = "var(--border)"; e.currentTarget.style.background = ""; }}>
                    <p style={{ fontSize: 13, fontWeight: 700, color: "var(--black)", marginBottom: 4 }}>{c.name}</p>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 10, background: "var(--green-xl)", color: "var(--green-dk)", fontWeight: 700, padding: "2px 8px", borderRadius: 4 }}>{c.objective}</span>
                      <span style={{ fontSize: 10, background: "#eff6ff", color: "#1e40af", fontWeight: 700, padding: "2px 8px", borderRadius: 4 }}>{c.platform}</span>
                    </div>
                    <p style={{ fontSize: 11, color: "var(--muted)", marginTop: 6 }}>
                      {c.generatedAt ? new Date(c.generatedAt).toLocaleDateString("pt-BR") : "—"}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      {/* Auditoria de briefing */}
      {showBuilderAudit && (
        <div style={{ maxWidth: 900, margin: "16px auto 40px", padding: "0 16px" }}>
          <CampaignAudit
            campaign={{ strategy: form.extraContext || "", creatives: "[]", adSets: "[]" }}
            clientProfile={clientProfile}
            onClose={() => setShowBuilderAudit(false)}
          />
        </div>
      )}
      <style>{`
        /* ── Sliders ── */
        input[type=range]::-webkit-slider-thumb {
          -webkit-appearance: none; appearance: none;
          width: 26px; height: 26px; border-radius: 50%;
          background: var(--green); cursor: pointer;
          box-shadow: 0 2px 10px rgba(34,197,94,.5);
          border: 3px solid white; transition: transform .15s;
        }
        input[type=range]::-webkit-slider-thumb:active { transform: scale(1.25); }
        input[type=range]::-moz-range-thumb {
          width: 26px; height: 26px; border-radius: 50%;
          background: var(--green); cursor: pointer;
          box-shadow: 0 2px 10px rgba(34,197,94,.5);
          border: 3px solid white;
        }
        input[type=range]:focus { outline: none; }

        /* ── Mobile responsive ── */
        @media (max-width: 640px) {
          .campaign-builder-grid {
            grid-template-columns: 1fr !important;
          }
          .builder-card {
            padding: 16px !important;
          }
          .seg-grid {
            grid-template-columns: 1fr !important;
          }
          .prod-grid {
            grid-template-columns: 1fr !important;
          }
          .match-grid {
            grid-template-columns: 1fr !important;
          }
          .stepper-label {
            display: none !important;
          }
          .nav-buttons {
            flex-direction: column !important;
          }
          .nav-buttons > div { width: 100% !important; }
          .nav-buttons .btn-ghost { width: 100% !important; }
        }
        @media (max-width: 480px) {
          .campaign-card {
            padding: 10px 12px !important;
          }
        }
      `}</style>
    </Layout>
  );
}


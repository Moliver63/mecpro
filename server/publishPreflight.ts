import { auditCarouselCreatives, campanhaTemMidiaPublicavel } from "./carouselAudit";
import { lerTextoDoCriativo } from "./offerDivergenceFix";
import { avaliarIntegridade, paraDivergencia, descreverDivergencia, type DivergenciaDeOferta } from "./campaignPublishIntegrity";
import { diagnosticarRevisao, descreverDiagnostico, factsDaCampanha } from "./creativeReview";
import { criativosSemMidia } from "./imagemDoCriativo";
import { analisarTextosDaCampanha } from "./limitesDeTextoMeta";
import { planoDeOrcamento } from "../shared/adSetBudgetPlan";

/**
 * Pre-checagem LOCAL de publicacao: so leitura, sem rede e sem banco.
 *
 * Mora em modulo proprio de proposito. A primeira versao disto ficou dentro de
 * `campaignPublish.ts`, e o `await import("./campaignPublish")` no caminho de
 * pre-checagem arrastava `./_core/router` — o servidor inteiro — so pra contar
 * se havia imagem num criativo. Quebrou os testes na hora, e em producao seria
 * custo de carga em cada verificacao. Uma checagem pura nao pertence ao lado do
 * codigo que escreve na rede.
 */

/**
 * Pendencias LOCAIS que impedem publicar, antes de tocar na Meta.
 *
 * Achado real (15/10, campanha 799). O chat disse ao Michel: "a campanha esta
 * PAUSADA. Para publicar: acesse a campanha, clique em Publicar, confirme a
 * URL". Duas coisas erradas, e as duas nasceram da ferramenta nao contar o
 * estado:
 *
 *  1. A 799 **nao podia ser publicada**. Das tarefas de imagem dela, duas
 *     foram reprovadas e uma aprovada, e `publicarCampanhaNaMeta` recusa com
 *     "Nenhuma imagem encontrada nos criativos" quando nenhum criativo tem
 *     imagem. Michel seria mandado clicar em Publicar pra receber a recusa.
 *  2. "PAUSADA" nao e status da campanha. O status local nasce `draft`, e a
 *     publicacao do chat publica pausada de proposito — a string da propria
 *     ferramenta diz "Para publicar pausada, ele deve enviar...". O modelo leu
 *     isso e reportou a campanha COMO pausada.
 *
 * E a ordem agravava: `publishChatAds` pedia o token de confirmacao ANTES de
 * qualquer uma destas checagens. O usuario confirmava e so entao descobria que
 * era impossivel — gastando, de quebra, a reserva de idempotencia.
 *
 * Fonte unica: `publicarCampanhaNaMeta` usa esta funcao, e o chat tambem, antes
 * de pedir confirmacao. So checagens locais entram aqui; nada de rede.
 */
// Forma PLANA, nao uniao discriminada: `tsconfig.server.json` roda com
// `strict: false`, e sem `strictNullChecks` o TypeScript nao estreita uniao por
// discriminante booleano. Com `{ ok: true } | { ok: false; erro: string }`, ler
// `local.erro` depois de `if (!local.ok)` vira erro de compilacao no chamador.
export interface PendenciaDePublicacao {
  ok: boolean;
  erro?: string;
  issues?: string[];
  /** TODAS as pendencias, nao so a primeira. Ver o comentario de `tipo`. */
  pendencias?: ItemDePendencia[];
  /**
   * Problemas que NAO impedem publicar (25/10).
   *
   * Canal separado de proposito. Copy cortada no feed e um anuncio pior, nao um
   * anuncio invalido: a Meta aceita o texto e nenhuma validacao falha. Virar
   * pendencia bloquearia publicacao por questao de qualidade, repetindo a parede
   * que a 799 criou. Mas calar tambem nao serve, porque copy publicada na Meta
   * nao se edita — so criando anuncio novo, que gasta e reinicia aprendizado.
   * Entao avisa alto, no ultimo momento em que ainda e de graca mudar.
   */
  avisos?: string[];
}

/**
 * Por que o retorno virou lista (22/10).
 *
 * A versao anterior saia na PRIMEIRA pendencia. Para o Michel isso significa
 * descobrir uma parede por clique: aprova os 4 criativos, clica em publicar,
 * descobre o conflito de fato; resolve o fato, clica, descobre a copy do
 * carrossel. Cada volta custa um deploy de paciencia e nao da pra planejar o
 * trabalho. Agora roda tudo e devolve tudo.
 *
 * `erro` e `issues` continuam preenchidos com a primeira pendencia, porque
 * `campaignPublish.ts` e `chatAdsTools.ts` leem esses dois campos.
 */
export type TipoDePendencia =
  | "sem_conjuntos"
  | "copy_carrossel"
  | "texto_acima_do_limite"
  | "sem_imagem"
  | "revisao_aprovavel"
  | "revisao_bloqueada"
  | "oferta_divergente"
  | "orcamento_divergente"
  | "integridade";

export type AcaoDePendencia =
  | "aprovar_criativo"
  | "editar_texto"
  | "enviar_imagem"
  | "ajustar_orcamento"
  | "regenerar_campanha";

export interface ItemDePendencia {
  tipo: TipoDePendencia;
  /** Uma linha dizendo o que esta errado, sem nome de ferramenta interna. */
  titulo: string;
  /** Uma linha por criativo ou por conflito. */
  detalhes: string[];
  /** Indices dos criativos afetados; vazio quando nao se aplica. */
  criativos: number[];
  acao: AcaoDePendencia;
  /**
   * Texto atual de cada criativo afetado.
   *
   * Achado real (22/10): sem o texto em maos, o chat relatou a pendencia e
   * inventou a correcao — mandou gravar a string "Texto corrigido" na
   * descricao de um anuncio real. Quem vai reescrever precisa ler o que esta
   * escrito; e quem vai aprovar precisa ver o que esta aprovando.
   */
  textos?: Array<{ index: number; score: number; headline: string | null; description: string | null; copy: string | null; cta: string | null }>;
  /**
   * Divergencias entre a copy e a oferta confirmada (tipo `oferta_divergente`):
   * campo, trecho, motivo e sugestao baseada em fato confirmado. O rascunho
   * continua editavel; aplicar uma sugestao so salva o rascunho.
   */
  divergencias?: DivergenciaDeOferta[];
}

function textosDe(creatives: any[], indices: number[], scores: Record<number, number>) {
  return indices.map((index) => ({
    index,
    score: scores[index] ?? (typeof creatives[index]?.finalScore === "number" ? creatives[index].finalScore : 0),
    headline: creatives[index]?.headline ?? null,
    description: creatives[index]?.description ?? null,
    copy: creatives[index]?.copy ?? null,
    cta: creatives[index]?.cta ?? null,
  }));
}

export function pendenciasLocaisParaPublicar(campaign: any): PendenciaDePublicacao {
  const adSets: any[] = (() => { try { return JSON.parse(campaign?.adSets || "[]"); } catch { return []; } })();
  const creatives: any[] = (() => { try { return JSON.parse(campaign?.creatives || "[]"); } catch { return []; } })();
  const pendencias: ItemDePendencia[] = [];

  if (adSets.length === 0) {
    pendencias.push({
      tipo: "sem_conjuntos", criativos: [], acao: "regenerar_campanha",
      titulo: "Essa campanha não tem conjuntos de anúncios gerados.",
      detalhes: [],
    });
  }

  // Orcamento dos conjuntos x diario aprovado: a MESMA funcao que publishToMeta
  // usa para recusar (auditoria 23/11, campanhas 795, 799, 814 e 816).
  if (adSets.length > 0) {
    const plano = planoDeOrcamento(campaign);
    if (!plano.ok) {
      pendencias.push({
        tipo: "orcamento_divergente", criativos: [], acao: "ajustar_orcamento",
        titulo: plano.motivo || "O orçamento dos conjuntos não bate com o orçamento aprovado.",
        detalhes: plano.detalhes,
      });
    }
  }

  // Limites de texto da Meta. Estourar o maximo e recusa dela e entra como
  // pendencia; passar da dobra visivel e aviso. Ver limitesDeTextoMeta.ts.
  const textos = analisarTextosDaCampanha(creatives);
  if (textos.bloqueios.length) {
    pendencias.push({
      tipo: "texto_acima_do_limite", criativos: [], acao: "editar_texto",
      titulo: "Há textos acima do limite que a Meta aceita; a publicação seria recusada.",
      detalhes: textos.bloqueios,
    });
  }

  const copyAudit = auditCarouselCreatives(creatives);
  if (!copyAudit.ok) {
    pendencias.push({
      tipo: "copy_carrossel", criativos: [], acao: "editar_texto",
      titulo: "Há cards com copy fraca, curta ou repetida. Regenere ou atualize os criativos antes de publicar.",
      detalhes: copyAudit.issues || [],
    });
  }

  // Video vinculado tambem conta: a publicacao real usa o videoId (video_data).
  const temMidia = campanhaTemMidiaPublicavel(creatives);
  if (!temMidia) {
    pendencias.push({
      tipo: "sem_imagem", criativos: [], acao: "enviar_imagem",
      titulo: "Nenhuma imagem ou vídeo encontrado nos criativos — não é possível publicar sem mídia.",
      detalhes: [],
    });
  }

  // Card sem imagem nem video (geracao falhou duas vezes, teste 28/12, campanha 839, card 3): bloqueia a publicacao
  // dele, mesmo que os outros tenham midia. Sem isso a campanha subia com um card vazio.
  // So os cards MARCADOS por falha de geracao (`imageFailed`): campanhas antigas com card sem midia seguem como antes
  // (a publicacao escolhe os cards que tem midia; ver campanha 817).
  const semMidia = criativosSemMidia(creatives).filter((i) => creatives[i]?.imageFailed === true);
  if (semMidia.length) {
    pendencias.push({
      tipo: "sem_imagem", criativos: semMidia, acao: "enviar_imagem",
      titulo: `${semMidia.length} criativo(s) sem imagem ou vídeo: ${semMidia.join(", ")}. Gere de novo ou envie uma foto antes de publicar.`,
      detalhes: semMidia.map((i) => `Criativo ${i}: ${creatives[i]?.imageError || "sem imagem nem vídeo"}`),
    });
  }

  // Criativo marcado pra revisao: `assertCampaignPublishIntegrity` recusa na
  // publicacao real. Achado real (19/10, campanha 799): os 4 criativos estavam
  // marcados e o chat emitia o token de confirmacao mesmo assim. Aqui a recusa
  // vem antes e diz, por criativo, se basta aprovar (score baixo) ou se o
  // texto precisa ser corrigido.
  const facts = factsDaCampanha(campaign);
  const emRevisao = creatives
    .map((c: any, index: number) => ({ c, index }))
    .filter(({ c }) => c?.needsReview === true);
  if (emRevisao.length) {
    const diagnosticos = emRevisao.map(({ c, index }) => ({ index, d: diagnosticarRevisao(c, facts) }));
    const liberaveis = diagnosticos.filter((x) => x.d.liberavelPorAprovacao);
    const bloqueados = diagnosticos.filter((x) => !x.d.liberavelPorAprovacao);
    const scores: Record<number, number> = {};
    for (const x of diagnosticos) scores[x.index] = x.d.score;
    if (liberaveis.length) {
      const indices = liberaveis.map((x) => x.index);
      pendencias.push({
        tipo: "revisao_aprovavel", acao: "aprovar_criativo",
        criativos: indices,
        // Os indices entram no titulo de proposito: em texto corrido o modelo
        // do chat perdeu um dos quatro ("4 criativos (0, 2, 3)").
        titulo: `${liberaveis.length} criativo(s) ficaram em revisão por motivo aprovável (score baixo e/ou promessa de resultado com prazo): ${indices.join(", ")}. Você pode aprovar como está se o cliente garante o que o texto promete.`,
        detalhes: liberaveis.map((x) => descreverDiagnostico(x.index, x.d)),
        textos: textosDe(creatives, indices, scores),
      });
    }
    if (bloqueados.length) {
      const indices = bloqueados.map((x) => x.index);
      pendencias.push({
        tipo: "revisao_bloqueada", acao: "editar_texto",
        criativos: indices,
        titulo: `${bloqueados.length} criativo(s) precisam ter o texto corrigido antes de publicar: ${indices.join(", ")}.`,
        detalhes: bloqueados.map((x) => descreverDiagnostico(x.index, x.d)),
        textos: textosDe(creatives, indices, scores),
      });
    }
  }

  // Mesma regra da publicacao real (snapshot de fatos, objetivo, Fact Guard).
  //
  // Rodado com `needsReview` limpo numa COPIA: o proprio
  // `assertCampaignPublishIntegrity` tambem reprova por needsReview, e isso ja
  // esta reportado acima. Sem a copia, a revisao aparece duas vezes e esconde o
  // que vem DEPOIS dela — que e justamente o que o usuario precisa saber antes
  // de aprovar, pra nao bater na parede seguinte.
  const campanhaSemRevisao = emRevisao.length
    ? { ...campaign, creatives: JSON.stringify(creatives.map((c: any) => ({ ...c, needsReview: false }))) }
    : campaign;
  const integridade = avaliarIntegridade(campanhaSemRevisao);
  if (integridade.erroEstrutural) {
    pendencias.push({
      tipo: "integridade", criativos: [], acao: "editar_texto",
      titulo: String(integridade.erroEstrutural).replace(/^CAMPAIGN_INTEGRITY:\s*/, "") || "Integridade da campanha reprovada.",
      detalhes: [],
    });
  } else if (integridade.conflitos.length) {
    const divergencias = integridade.conflitos
      .map((c) => paraDivergencia(c, integridade.totalCriativos))
      .filter((d): d is DivergenciaDeOferta => !!d)
      .map((d) => ({ ...d, textoAtual: d.criativo === null ? null : lerTextoDoCriativo(creatives[d.criativo], d.caminho) }));
    const demais = integridade.conflitos.filter((c) => !c.kind);
    if (divergencias.length) {
      const afetados = [...new Set(divergencias.map((d) => d.criativo).filter((i): i is number => i !== null))];
      const exemplos = divergencias.slice(0, 3).map((d) => `"${d.trecho}"`).join(", ");
      pendencias.push({
        tipo: "oferta_divergente", acao: "editar_texto",
        criativos: afetados,
        titulo: `${divergencias.length} trecho(s) prometem algo que a oferta confirmada não sustenta: ${exemplos}. Aplique a sugestão ou edite o texto.`,
        detalhes: divergencias.map(descreverDivergencia),
        divergencias,
      });
    }
    if (demais.length) {
      pendencias.push({
        tipo: "integridade", criativos: [], acao: "editar_texto",
        titulo: demais.slice(0, 5).map((c) => `${c.field}: ${c.reason}`).join("; "),
        detalhes: [],
      });
    }
  }

  // Avisos acompanham os dois desfechos: quem publica com tudo em ordem
  // tambem precisa saber que o preco vai ficar escondido.
  const avisos = textos.avisos;

  if (!pendencias.length) return { ok: true, pendencias: [], ...(avisos.length ? { avisos } : {}) };

  const primeira = pendencias[0];
  return {
    ok: false,
    erro: primeira.titulo,
    ...(primeira.detalhes.length ? { issues: primeira.detalhes } : {}),
    pendencias,
    ...(avisos.length ? { avisos } : {}),
  };
}

/**
 * Estado da conexao Meta, calculado em UM lugar (P0-2, 27/12/2026).
 * Configuracoes lia a tabela `integrations` (conta) e o projeto lia `connections` (por projeto), entao a
 * mesma pessoa via "Conectado" numa tela e aviso de autorizacao na outra. Agora as duas telas recebem o
 * estado deste modulo, montado no servidor pelo mesmo resolvedor, e dizem qual escopo estao mostrando.
 */
export type EstadoDaConexaoProjeto = "active" | "needs_reauth" | "revoked";
export type CodigoMetaDoProjeto = "projeto" | "projeto_reautorizar" | "conta" | "nao_conectada" | "indisponivel";

export interface EstadoMetaDoProjeto {
  codigo: CodigoMetaDoProjeto;
  rotulo: string;
  tom: "ok" | "aviso" | "neutro";
  mensagem: string;
  passo: string | null; // o passo exato, quando ha algo a fazer
}

/** Leitura da conta no banco: "falhou" nao e "nao conectada". `validadeDesconhecida`: token sem data de validade gravada. */
export interface SituacaoDaConta { contaAtiva: boolean; leituraFalhou?: boolean; validadeDesconhecida?: boolean }

export function estadoMetaDoProjeto(p: { contaAtiva: boolean; conexaoProjeto: EstadoDaConexaoProjeto | null; leituraFalhou?: boolean; validadeDesconhecida?: boolean }): EstadoMetaDoProjeto {
  if (p.conexaoProjeto === "active") {
    return { codigo: "projeto", rotulo: "Conectada a este projeto", tom: "ok",
      mensagem: "Este projeto publica pela conta de anúncios autorizada para ele.", passo: null };
  }
  if (p.conexaoProjeto) {
    // Sem fallback: um projeto com conexao vencida nao usa a conta de Configuracoes no lugar dela.
    return { codigo: "projeto_reautorizar", rotulo: "Precisa reautorizar", tom: "aviso",
      mensagem: "A autorização da Meta deste projeto venceu ou foi revogada. Enquanto isso, o projeto não usa a conta conectada em Configurações no lugar dela.",
      passo: "Clique em Reautorizar agora e conclua a autorização no mesmo navegador." };
  }
  if (p.contaAtiva) {
    if (p.validadeDesconhecida) {
      return { codigo: "conta", rotulo: "Usa a conta de Configurações", tom: "aviso",
        mensagem: "Este projeto usa a conta Meta conectada em Configurações, mas a validade dessa autorização não está registrada. Não dá para garantir que ela ainda vale: se a Meta a revogou, a publicação vai falhar.",
        passo: "Para ter certeza, clique em Conectar por autorização e autorize este projeto." };
    }
    return { codigo: "conta", rotulo: "Usa a conta de Configurações", tom: "ok",
      mensagem: "Este projeto ainda não tem conexão própria e usa a conta Meta conectada em Configurações.",
      passo: "Para dedicar uma conta de anúncios a este projeto, clique em Conectar por autorização." };
  }
  if (p.leituraFalhou) {
    return { codigo: "indisponivel", rotulo: "Não foi possível verificar", tom: "neutro",
      mensagem: "Não conseguimos ler agora o estado da sua conexão com a Meta. Isso não quer dizer que ela esteja desconectada.",
      passo: "Atualize a página em instantes. Se continuar, não reconecte ainda: avise o suporte." };
  }
  return { codigo: "nao_conectada", rotulo: "Não conectada", tom: "aviso",
    mensagem: "Nem este projeto nem a sua conta têm a Meta conectada.",
    passo: "Clique em Conectar por autorização." };
}

export interface ResumoMetaDaConta {
  contaAtiva: boolean;
  projetosAtivos: number;
  projetosReautorizar: number;
  rotulo: string;
  tom: "ok" | "aviso" | "neutro";
  detalhe: string; // diz o escopo do selo e o que acontece nos projetos
}

export function resumoMetaDaConta(p: { contaAtiva: boolean; estadosDosProjetos: EstadoDaConexaoProjeto[]; leituraFalhou?: boolean; validadeDesconhecida?: boolean }): ResumoMetaDaConta {
  const ativos = p.estadosDosProjetos.filter((e) => e === "active").length;
  const reauth = p.estadosDosProjetos.length - ativos;
  const plural = (n: number) => (n === 1 ? "1 projeto precisa" : `${n} projetos precisam`);
  const base = { contaAtiva: p.contaAtiva, projetosAtivos: ativos, projetosReautorizar: reauth };
  const escopo = "O selo mostra a conexão da sua conta. Cada projeto pode ter a própria conexão por autorização.";
  if (!p.contaAtiva && p.leituraFalhou && ativos === 0) {
    return { ...base, rotulo: "Não foi possível verificar", tom: "neutro", detalhe: "Não conseguimos ler agora o estado da sua conexão com a Meta. Isso não quer dizer que ela esteja desconectada. Atualize a página em instantes." };
  }
  if (p.contaAtiva && p.validadeDesconhecida && reauth === 0) {
    return { ...base, rotulo: "Conectado (validade não registrada)", tom: "aviso", detalhe: `${escopo} A validade da autorização da conta não está registrada, então não dá para garantir que a Meta não a revogou. Se uma publicação falhar por autorização, reconecte.` };
  }
  if (p.contaAtiva && reauth === 0) {
    return { ...base, rotulo: "Conectado", tom: "ok", detalhe: ativos ? `${escopo} ${ativos} projeto(s) com conexão própria, todos válidos.` : escopo };
  }
  if (p.contaAtiva) {
    return { ...base, rotulo: "Conta conectada", tom: "aviso", detalhe: `${escopo} ${plural(reauth)} de nova autorização: abra o projeto e clique em Reautorizar agora.` };
  }
  if (ativos > 0 && reauth === 0) {
    return { ...base, rotulo: "Conectado por projeto", tom: "ok", detalhe: `Sua conta não tem conexão geral, mas ${ativos} projeto(s) têm conexão própria válida.` };
  }
  if (reauth > 0) {
    return { ...base, rotulo: "Precisa reautorizar", tom: "aviso", detalhe: `${plural(reauth)} de nova autorização: abra o projeto e clique em Reautorizar agora.` };
  }
  return { ...base, rotulo: "Pendente", tom: "neutro", detalhe: "Nenhuma conexão com a Meta ainda. Conecte pela página da Meta ou dentro de um projeto." };
}

/**
 * A conta (tabela `integrations`) so conta como conectada com token, `isActive` ligado e token dentro da validade.
 * Antes o painel do projeto olhava so a existencia do token e Configuracoes so o `isActive`: duas respostas.
 */
export function contaMetaValidadeDesconhecida(row: { accessToken?: string | null; tokenExpiresAt?: Date | string | null } | null | undefined): boolean {
  return !!row && !!row.accessToken && !row.tokenExpiresAt;
}

export function contaMetaAtiva(row: { accessToken?: string | null; isActive?: number | boolean | null; tokenExpiresAt?: Date | string | null } | null | undefined, agoraMs: number = Date.now()): boolean {
  if (!row || !row.accessToken) return false;
  if (row.isActive === 0 || row.isActive === false) return false;
  if (row.tokenExpiresAt) {
    const t = new Date(row.tokenExpiresAt).getTime();
    if (Number.isFinite(t) && t <= agoraMs) return false;
  }
  return true;
}

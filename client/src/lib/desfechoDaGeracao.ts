/**
 * Desfecho real da geracao, consultado no servidor (auditoria 28/12, campanha 837: o aviso "nao encontramos a
 * campanha" aparecia depois de gerar com sucesso). Regra: so existe "nao_encontrada" quando o servidor NAO tem
 * estado da geracao E NAO tem campanha criada desde o inicio. Se ainda esta gerando, o desfecho e "gerando".
 */
export type Desfecho =
  | { tipo: "concluida"; campaignId: number }
  | { tipo: "erro"; mensagem: string }
  | { tipo: "gerando" }
  | { tipo: "nao_encontrada" };

type Busca = (url: string) => Promise<{ ok: boolean; json: () => Promise<any> }>;

export async function consultarDesfecho(busca: Busca, projectId: number, desde: number, msgPadraoDeErro: string): Promise<Desfecho> {
  let estado: any = null;
  try {
    const st = await busca(`/api/campaigns/generation-status?projectId=${projectId}&after=${desde}`);
    estado = st.ok ? await st.json() : null;
  } catch { estado = null; }
  if (estado?.estado === "erro") return { tipo: "erro", mensagem: estado.mensagem || msgPadraoDeErro };
  if (estado?.estado === "concluida" && estado.campaignId) return { tipo: "concluida", campaignId: Number(estado.campaignId) };
  if (estado?.estado === "gerando") return { tipo: "gerando" };
  // Sem registro no servidor (reinicio, outra instancia): existe campanha nova desde o inicio?
  try {
    const res = await busca(`/api/campaigns/latest?projectId=${projectId}&after=${desde}`);
    if (res.ok) {
      const data = await res.json();
      if (data?.id) return { tipo: "concluida", campaignId: Number(data.id) };
    }
  } catch { /* sem rede: nao conclui que a campanha nao existe */ return { tipo: "gerando" }; }
  return { tipo: "nao_encontrada" };
}

/**
 * paginaDoProjeto.ts — depois de ligar uma conta Meta a um projeto, confere a Página salva.
 * Chamado nos dois caminhos de conclusão: retorno automático (rotas.ts) e escolha manual (connectionsRouter).
 */
/**
 * Página e Pixel do projeto ficam em client_profiles. Ao ligar outra conta Meta ao projeto, a Página
 * salva precisa ser acessível pelo novo token; se não for, é limpa e o painel pede nova escolha.
 */
export async function conferirPaginaDoProjeto(pool: any, projectId: number, token: string): Promise<boolean> {
  const { rows } = await pool.query(`SELECT "facebookPageId" FROM client_profiles WHERE "projectId" = $1`, [projectId]);
  const salva = String(rows[0]?.facebookPageId || "").trim();
  if (!salva) return false;
  const ids = new Set<string>();
  let url: string | null = `https://graph.facebook.com/v20.0/me/accounts?fields=id&limit=100&access_token=${encodeURIComponent(token)}`;
  for (let i = 0; url && i < 5; i++) {
    const d: any = await fetch(url, { signal: AbortSignal.timeout(10000) }).then((r) => r.json()).catch(() => null);
    if (!d || d.error) return false; // sem resposta confiável: não mexe na Página salva
    for (const p of d.data ?? []) ids.add(String(p.id));
    url = typeof d.paging?.next === "string" ? d.paging.next : null;
  }
  if (ids.has(salva)) return false;
  await pool.query(`UPDATE client_profiles SET "facebookPageId" = NULL WHERE "projectId" = $1 AND "facebookPageId" = $2`, [projectId, salva]);
  return true;
}

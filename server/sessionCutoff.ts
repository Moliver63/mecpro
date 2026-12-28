/**
 * Corte de sessoes por usuario ("derrubar as outras sessoes").
 *
 * A sessao e um JWT sem estado no servidor. Para encerrar as sessoes abertas de um usuario (ex.: quando ele
 * define a primeira senha) guardamos UM numero por usuario: `validFrom`, em segundos. Sessao do navegador
 * emitida antes disso (iat < validFrom, ou sem iat) deixa de valer. A sessao que provocou o corte recebe um
 * cookie novo, emitido no proprio segundo do corte, e continua valendo.
 *
 * Escopo: cookie `token` do navegador. Tokens OAuth/MCP e chaves de API nao sao afetados.
 * Falha aberta de proposito: se a tabela nao existir ou o banco falhar, ninguem e deslogado por engano.
 */

/** Aditiva e idempotente; roda no boot junto das outras migracoes. Tabela fora do schema do drizzle. */
export const MIGRACAO_CORTE_DE_SESSAO = `
  CREATE TABLE IF NOT EXISTS user_session_cutoffs (
    "userId"    integer PRIMARY KEY,
    "validFrom" bigint NOT NULL,
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  )`;

/** Sem corte, vale. Com corte, so vale sessao com iat conhecido e >= corte. */
export function sessaoAindaValida(iatS: number | null | undefined, corteS: number | null | undefined): boolean {
  if (corteS == null) return true;
  return typeof iatS === "number" && iatS >= corteS;
}

export interface LojaDeCorte {
  ler: (userId: number) => Promise<number | null>;
  gravar: (userId: number, corteS: number) => Promise<void>;
}

/** Leitura com cache curto (a cada requisicao com cookie) e escrita que atualiza o cache na hora. */
export function criarCorteDeSessao(loja: LojaDeCorte, opts: { ttlMs?: number; agora?: () => number; registrar?: (msg: string) => void } = {}) {
  const ttl = opts.ttlMs ?? 15_000;
  const agora = opts.agora ?? Date.now;
  const cache = new Map<number, { corte: number | null; ate: number }>();
  return {
    async corteDe(userId: number): Promise<number | null> {
      const c = cache.get(userId);
      if (c && c.ate > agora()) return c.corte;
      try {
        const corte = await loja.ler(userId);
        cache.set(userId, { corte, ate: agora() + ttl });
        return corte;
      } catch (e: any) {
        opts.registrar?.(`corte de sessao nao lido (falha aberta): ${String(e?.message || "").slice(0, 100)}`);
        return null;
      }
    },
    /** Grava o corte. O corte so avanca: um valor menor que o ja gravado e ignorado. */
    async encerrarOutrasSessoes(userId: number, corteS: number): Promise<void> {
      await loja.gravar(userId, corteS);
      cache.set(userId, { corte: corteS, ate: agora() + ttl });
    },
    limparCache() { cache.clear(); },
  };
}

type PoolLike = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> };

export function lojaDeCorteEmPg(obterPool: () => Promise<PoolLike | null>): LojaDeCorte {
  return {
    async ler(userId) {
      const pool = await obterPool();
      if (!pool) return null;
      const r = await pool.query(`SELECT "validFrom" FROM user_session_cutoffs WHERE "userId" = $1`, [userId]);
      return r.rows[0] ? Number(r.rows[0].validFrom) : null;
    },
    async gravar(userId, corteS) {
      const pool = await obterPool();
      if (!pool) throw new Error("banco indisponivel");
      await pool.query(
        `INSERT INTO user_session_cutoffs ("userId", "validFrom") VALUES ($1, $2)
         ON CONFLICT ("userId") DO UPDATE SET "validFrom" = GREATEST(user_session_cutoffs."validFrom", EXCLUDED."validFrom"), "updatedAt" = now()`,
        [userId, corteS],
      );
    },
  };
}

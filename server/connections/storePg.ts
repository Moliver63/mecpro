/**
 * storePg.ts — ConexoesStore sobre o Postgres de produção (pool do db.ts).
 *
 * Leitura com tabela inexistente (42P01) = "nenhuma conexão": o boot cria as tabelas, mas se a migração
 * falhar o resto do app continua igual (o resolvedor cai no comportamento de hoje).
 */
import type { Pool } from "pg";
import type { Ativo, ConexaoProjeto, ConexoesStore, Tentativa } from "./nucleo";

function tabelaAusente(e: any): boolean {
  return e?.code === "42P01";
}

function data(v: unknown): Date | null {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

function paraTentativa(r: any): Tentativa {
  return {
    id: r.id, userId: Number(r.userId), projectId: Number(r.projectId), provider: r.provider, capability: r.capability,
    stateHash: r.stateHash, bindingHash: r.bindingHash, status: r.status,
    tokenEnc: r.tokenEnc ?? null, keyId: r.keyId ?? null, tokenExpiresAt: data(r.tokenExpiresAt),
    grantedScopes: r.grantedScopes ?? null, assets: Array.isArray(r.assets) ? (r.assets as Ativo[]) : null,
    expiresAt: data(r.expiresAt) ?? new Date(0),
  };
}

export function paraConexao(r: any): ConexaoProjeto {
  return {
    projectId: Number(r.projectId), userId: Number(r.userId), provider: r.provider, capability: r.capability,
    externalAssetId: String(r.externalAssetId), externalAssetName: r.externalAssetName ?? null,
    grantedScopes: r.grantedScopes ?? null, tokenEnc: r.tokenEnc, keyId: r.keyId,
    tokenExpiresAt: data(r.tokenExpiresAt), status: r.status, updatedAt: data(r.updatedAt),
  };
}

export function storePg(pool: Pool): ConexoesStore {
  return {
    async donoDoProjeto(projectId) {
      const { rows } = await pool.query(`SELECT "userId" FROM projects WHERE id = $1`, [projectId]);
      return rows[0] ? Number(rows[0].userId) : null;
    },
    async contarTentativasDesde(userId, desde) {
      try {
        const { rows } = await pool.query(`SELECT COUNT(*)::int AS n FROM connection_attempts WHERE "userId" = $1 AND "createdAt" >= $2`, [userId, desde]);
        return Number(rows[0]?.n ?? 0);
      } catch (e) { if (tabelaAusente(e)) return 0; throw e; }
    },
    async criarTentativa(t) {
      await pool.query(
        `INSERT INTO connection_attempts (id, "userId", "projectId", provider, capability, "stateHash", "bindingHash", status, "expiresAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8)`,
        [t.id, t.userId, t.projectId, t.provider, t.capability, t.stateHash, t.bindingHash, t.expiresAt],
      );
    },
    async buscarTentativa(id) {
      try {
        const { rows } = await pool.query(`SELECT * FROM connection_attempts WHERE id = $1`, [id]);
        return rows[0] ? paraTentativa(rows[0]) : null;
      } catch (e) { if (tabelaAusente(e)) return null; throw e; }
    },
    async buscarTentativaPorState(stateHash) {
      try {
        const { rows } = await pool.query(`SELECT * FROM connection_attempts WHERE "stateHash" = $1`, [stateHash]);
        return rows[0] ? paraTentativa(rows[0]) : null;
      } catch (e) { if (tabelaAusente(e)) return null; throw e; }
    },
    async consumirTentativa(id, agora) {
      const r = await pool.query(
        `UPDATE connection_attempts SET status = 'exchanging', "usedAt" = $2
          WHERE id = $1 AND status = 'pending' AND "usedAt" IS NULL AND "expiresAt" > $2`,
        [id, agora],
      );
      return r.rowCount === 1;
    },
    async marcarFalha(id, motivo) {
      await pool.query(
        `UPDATE connection_attempts SET status = 'failed', "failReason" = $2, "tokenEnc" = NULL, assets = NULL WHERE id = $1`,
        [id, motivo.slice(0, 40)],
      );
    },
    async guardarAguardandoAtivo(id, d) {
      await pool.query(
        `UPDATE connection_attempts
            SET status = 'awaiting_asset', "tokenEnc" = $2, "keyId" = $3, "tokenExpiresAt" = $4,
                "grantedScopes" = $5, assets = $6::jsonb, "expiresAt" = $7
          WHERE id = $1 AND status = 'exchanging'`,
        [id, d.tokenEnc, d.keyId, d.tokenExpiresAt, d.grantedScopes, JSON.stringify(d.assets), d.expiresAt],
      );
    },
    async concluirTentativa(id, agora, escolhido) {
      const r = await pool.query(
        `UPDATE connection_attempts SET status = 'completed', "tokenEnc" = NULL, assets = $3::jsonb
          WHERE id = $1 AND status = 'awaiting_asset' AND "expiresAt" > $2`,
        [id, agora, JSON.stringify([escolhido])],
      );
      return r.rowCount === 1;
    },
    async buscarConexao(projectId, provider, capability) {
      try {
        const { rows } = await pool.query(
          `SELECT * FROM project_connections WHERE "projectId" = $1 AND provider = $2 AND capability = $3`,
          [projectId, provider, capability],
        );
        return rows[0] ? paraConexao(rows[0]) : null;
      } catch (e) { if (tabelaAusente(e)) return null; throw e; }
    },
    async gravarConexao(c, condicao) {
      const valores = [c.projectId, c.userId, c.provider, c.capability, c.externalAssetId, c.externalAssetName, c.grantedScopes, c.tokenEnc, c.keyId, c.tokenExpiresAt, c.status];
      const insert = `INSERT INTO project_connections
           ("projectId","userId",provider,capability,"externalAssetId","externalAssetName","grantedScopes","tokenEnc","keyId","tokenExpiresAt",status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`;
      const atualizar = `DO UPDATE SET
           "userId" = EXCLUDED."userId", "externalAssetId" = EXCLUDED."externalAssetId",
           "externalAssetName" = EXCLUDED."externalAssetName", "grantedScopes" = EXCLUDED."grantedScopes",
           "tokenEnc" = EXCLUDED."tokenEnc", "keyId" = EXCLUDED."keyId", "tokenExpiresAt" = EXCLUDED."tokenExpiresAt",
           status = EXCLUDED.status, "updatedAt" = NOW()`;
      const alvo = `ON CONFLICT ("projectId", provider, capability)`;
      let r;
      if (condicao.substituir) r = await pool.query(`${insert} ${alvo} ${atualizar}`, valores);
      else if (condicao.esperado == null) r = await pool.query(`${insert} ${alvo} DO NOTHING`, valores);
      else r = await pool.query(`${insert} ${alvo} ${atualizar} WHERE project_connections."externalAssetId" = $12`, [...valores, condicao.esperado]);
      return (r.rowCount ?? 0) === 1;
    },
    async removerConexao(projectId, provider, capability) {
      try {
        const r = await pool.query(
          `DELETE FROM project_connections WHERE "projectId" = $1 AND provider = $2 AND capability = $3`,
          [projectId, provider, capability],
        );
        return r.rowCount ?? 0;
      } catch (e) { if (tabelaAusente(e)) return 0; throw e; }
    },
    async listarConexoes(projectId) {
      try {
        const { rows } = await pool.query(`SELECT * FROM project_connections WHERE "projectId" = $1 ORDER BY provider, capability`, [projectId]);
        return rows.map(paraConexao);
      } catch (e) { if (tabelaAusente(e)) return []; throw e; }
    },
  };
}

/** Estados efetivos das conexoes de TODOS os projetos do usuario (so dono, pelo JOIN com projects). Sem tokens. */
export async function conexoesDoUsuario(pool: Pool, userId: number, provider: string): Promise<ConexaoProjeto[]> {
  try {
    const { rows } = await pool.query(
      `SELECT c.* FROM project_connections c JOIN projects p ON p.id = c."projectId" WHERE p."userId" = $1 AND c.provider = $2`, [userId, provider]);
    return rows.map(paraConexao);
  } catch (e) { if (tabelaAusente(e)) return []; throw e; }
}

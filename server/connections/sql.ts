/**
 * sql.ts — tabelas da conexão por autorização (aditivas, criadas no boot por runMigrations).
 *
 * Nunca rodar `drizzle-kit push` para criar isto (regra 18 do SYSTEM_MEMORY). O código trata
 * "tabela inexistente" (42P01) como "nenhuma conexão", então um boot que falhe aqui não derruba nada.
 *
 * connection_attempts: uma linha por clique em "Conectar por autorização". É o mecanismo de uso único
 *   do fluxo novo (stateHash UNIQUE + troca de status condicionada). Guarda o token cifrado só enquanto
 *   o usuário escolhe a conta (status awaiting_asset, no máximo 10 minutos).
 * project_connections: a conexão de um projeto, uma por (projeto, provedor, capacidade).
 */

export const CONNECTIONS_SQL = `
  CREATE TABLE IF NOT EXISTS connection_attempts (
    id                VARCHAR(32) PRIMARY KEY,
    "userId"          INTEGER NOT NULL,
    "projectId"       INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    provider          VARCHAR(20) NOT NULL,
    capability        VARCHAR(20) NOT NULL,
    "stateHash"       VARCHAR(64) NOT NULL UNIQUE,
    "bindingHash"     VARCHAR(64) NOT NULL,
    status            VARCHAR(20) NOT NULL DEFAULT 'pending',
    "failReason"      VARCHAR(40),
    "tokenEnc"        TEXT,
    "keyId"           VARCHAR(16),
    "tokenExpiresAt"  TIMESTAMPTZ,
    "grantedScopes"   TEXT,
    assets            JSONB,
    "expiresAt"       TIMESTAMPTZ NOT NULL,
    "usedAt"          TIMESTAMPTZ,
    "createdAt"       TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS connection_attempts_user_created_idx ON connection_attempts ("userId", "createdAt");
  CREATE INDEX IF NOT EXISTS connection_attempts_expires_idx ON connection_attempts ("expiresAt");

  CREATE TABLE IF NOT EXISTS project_connections (
    id                  SERIAL PRIMARY KEY,
    "projectId"         INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    "userId"            INTEGER NOT NULL,
    provider            VARCHAR(20) NOT NULL,
    capability          VARCHAR(20) NOT NULL,
    "externalAssetId"   VARCHAR(64) NOT NULL,
    "externalAssetName" VARCHAR(255),
    "grantedScopes"     TEXT,
    "tokenEnc"          TEXT NOT NULL,
    "keyId"             VARCHAR(16) NOT NULL,
    "tokenExpiresAt"    TIMESTAMPTZ,
    status              VARCHAR(20) NOT NULL DEFAULT 'active',
    "createdAt"         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt"         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE ("projectId", provider, capability)
  );
  CREATE INDEX IF NOT EXISTS project_connections_user_idx ON project_connections ("userId");
`;

/**
 * Limpeza: tentativas vencidas perdem o token na hora; o registro some depois de 1 dia
 * (fica um tempo para auditoria de falhas).
 */
export const CONNECTIONS_LIMPEZA_SQL = `
  UPDATE connection_attempts SET "tokenEnc" = NULL, assets = NULL,
         status = CASE WHEN status IN ('pending','awaiting_asset','exchanging') THEN 'expired' ELSE status END
   WHERE "expiresAt" < NOW() AND ("tokenEnc" IS NOT NULL OR status IN ('pending','awaiting_asset','exchanging'));
  DELETE FROM connection_attempts WHERE "createdAt" < NOW() - INTERVAL '1 day';
`;

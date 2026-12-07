-- Conectar por autorizacao (docs/specs/2026-12-07-conexao-por-autorizacao.md, PR B).
-- Aditiva. Roda sozinha no boot (server/_core/migrations.ts -> server/connections/sql.ts).
-- Este arquivo e a copia para conferencia manual. NUNCA usar drizzle-kit push (regra 18).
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

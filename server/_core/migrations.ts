import { getPool } from '../db.js';

export async function runMigrations(): Promise<void> {
  const pool = await getPool();
  if (!pool) {
    console.warn('[migrations] Pool not available — skipping migrations');
    return;
  }

  console.log('[migrations] Running migrations...');

  // Pixel do TikTok por projeto (25/11). PRIMEIRA migracao e com erro registrado: a coluna esta no
  // schema de client_profiles, entao sem ela todo select do perfil quebraria (Meta e Google tambem).
  await pool.query(`ALTER TABLE client_profiles ADD COLUMN IF NOT EXISTS "tiktokPixelId" varchar(40)`)
    .catch((e: any) => console.error('[migrations] FALHA ao criar client_profiles.tiktokPixelId:', e?.message));

  // Step 1 – enums
  await pool.query(`
    DO $$ BEGIN
      CREATE TYPE user_profile AS ENUM ('superadmin','admin','marketing','financeiro','rh','cliente');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await pool.query(`
    DO $$ BEGIN
      CREATE TYPE plan_change_status AS ENUM ('pending','approved','rejected');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  // Step 2 – users: add profile column
  await pool.query(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS profile user_profile DEFAULT 'cliente';
  `);

  // Step 3 – plan_change_requests table
  await pool.query(`
    CREATE TABLE IF NOT EXISTS plan_change_requests (
      id                   SERIAL PRIMARY KEY,
      "userId"             INTEGER NOT NULL REFERENCES users(id),
      "requestedByUserId"  INTEGER NOT NULL REFERENCES users(id),
      "fromPlan"           TEXT,
      "toPlan"             TEXT NOT NULL,
      status               plan_change_status DEFAULT 'pending',
      reason               TEXT,
      "reviewedAt"         TIMESTAMPTZ,
      "reviewedBy"         INTEGER REFERENCES users(id),
      "createdAt"          TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Step 4 – api_integrations: cada coluna em query separada (PG requer isso para IF NOT EXISTS)
  const apiIntCols = [
    `ALTER TABLE api_integrations ADD COLUMN IF NOT EXISTS "adAccountId"    TEXT`,
    `ALTER TABLE api_integrations ADD COLUMN IF NOT EXISTS "appId"          TEXT`,
    `ALTER TABLE api_integrations ADD COLUMN IF NOT EXISTS "appSecret"      TEXT`,
    `ALTER TABLE api_integrations ADD COLUMN IF NOT EXISTS "accountId"      TEXT`,
    `ALTER TABLE api_integrations ADD COLUMN IF NOT EXISTS "developerToken" TEXT`,
    `ALTER TABLE api_integrations ADD COLUMN IF NOT EXISTS "tokenExpiry"    TIMESTAMPTZ`,
    `ALTER TABLE api_integrations ADD COLUMN IF NOT EXISTS "tokenExpiresAt" TIMESTAMPTZ`,
    `ALTER TABLE api_integrations ADD COLUMN IF NOT EXISTS "isActive"       INTEGER DEFAULT 1`,
    `ALTER TABLE api_integrations ADD COLUMN IF NOT EXISTS "updatedAt"      TIMESTAMPTZ DEFAULT NOW()`,
  ];
  for (const q of apiIntCols) {
    await pool.query(q);
  }

  // Step 5 – user_alert_configs table
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_alert_configs (
      id                    SERIAL PRIMARY KEY,
      "userId"              INTEGER NOT NULL REFERENCES users(id),
      "projectId"           INTEGER REFERENCES projects(id),
      "cpcMax"              REAL,
      "cplMax"              REAL,
      "cpmMax"              REAL,
      "ctrMin"              REAL,
      "spendDailyMax"       REAL,
      "weeklyReportEnabled" BOOLEAN DEFAULT false,
      "weeklyReportDay"     INTEGER DEFAULT 1,
      "weeklyReportHour"    INTEGER DEFAULT 8,
      "alertEmail"          TEXT,
      platforms             TEXT[] DEFAULT '{}',
      "emailAlert"          BOOLEAN DEFAULT true,
      "createdAt"           TIMESTAMPTZ DEFAULT NOW(),
      "updatedAt"           TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Step 6 – lesson_progress table
  await pool.query(`
    CREATE TABLE IF NOT EXISTS lesson_progress (
      id           SERIAL PRIMARY KEY,
      "userId"     INTEGER NOT NULL REFERENCES users(id),
      "courseSlug" VARCHAR(100) NOT NULL,
      "lessonId"   VARCHAR(50) NOT NULL,
      completed    INTEGER NOT NULL DEFAULT 0,
      "completedAt" TIMESTAMPTZ,
      "createdAt"  TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Step 7 – campaigns: adicionar campos de status de publicação
  const campaignCols = [
    `ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS "publishStatus"  VARCHAR(20) DEFAULT 'draft'`,
    `ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS "publishedAt"    TIMESTAMPTZ`,
    `ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS "publishError"   TEXT`,
    `ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS "metaCampaignId" VARCHAR(100)`,
    `ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS "metaAdSetId"    VARCHAR(100)`,
    `ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS "metaAdId"       VARCHAR(100)`,
    `ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS "metaCreativeId" VARCHAR(100)`,
  ];
  for (const q of campaignCols) { await pool.query(q); }

  // Step 8 – app_settings: tabela de configurações globais do sistema
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key         TEXT PRIMARY KEY,
      value       TEXT NOT NULL,
      "updatedAt" TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  // Seed padrão: Pix habilitado
  await pool.query(`
    INSERT INTO app_settings (key, value) VALUES ('pix_enabled', 'true')
    ON CONFLICT (key) DO NOTHING;
  `);

  // Step 9 – competitors: colunas TikTok, Google Ads e notas (adicionadas após criação inicial)
  const competitorCols = [
    `ALTER TABLE competitors ADD COLUMN IF NOT EXISTS "tiktokUrl"      VARCHAR(500)`,
    `ALTER TABLE competitors ADD COLUMN IF NOT EXISTS "googleAdsUrl"   VARCHAR(500)`,
    `ALTER TABLE competitors ADD COLUMN IF NOT EXISTS "googleAdsQuery" VARCHAR(255)`,
    `ALTER TABLE competitors ADD COLUMN IF NOT EXISTS "notes"          TEXT`,
    `ALTER TABLE competitors ADD COLUMN IF NOT EXISTS "aiInsights"     TEXT`,
    `ALTER TABLE competitors ADD COLUMN IF NOT EXISTS "aiGeneratedAt"  TIMESTAMPTZ`,
    `ALTER TABLE competitors ADD COLUMN IF NOT EXISTS "aiAdsAnalyzed"  INTEGER`,
  ];
  for (const q of competitorCols) { await pool.query(q); }

  // Step 10 – scraped_ads: colunas de mídia e landing page
  const scrapedAdsCols = [
    `ALTER TABLE scraped_ads ADD COLUMN IF NOT EXISTS "source"         VARCHAR(30) DEFAULT 'meta_api'`,
    `ALTER TABLE scraped_ads ADD COLUMN IF NOT EXISTS "imageUrl"       TEXT`,
    `ALTER TABLE scraped_ads ADD COLUMN IF NOT EXISTS "videoUrl"       TEXT`,
    `ALTER TABLE scraped_ads ADD COLUMN IF NOT EXISTS "landingPageUrl" TEXT`,
    `ALTER TABLE scraped_ads ADD COLUMN IF NOT EXISTS "rawData"        TEXT`,
    // WhatsApp vinculado à conta Meta
    `ALTER TABLE api_integrations ADD COLUMN IF NOT EXISTS "whatsappPhone" VARCHAR(50)`,
  ];
  for (const q of scrapedAdsCols) { await pool.query(q); }

  // Step 11 – market_analyses: garantir existência da tabela e colunas
  await pool.query(`
    CREATE TABLE IF NOT EXISTS market_analyses (
      id                       SERIAL PRIMARY KEY,
      "projectId"              INTEGER NOT NULL UNIQUE,
      "competitiveGaps"        TEXT,
      "unexploredOpportunities" TEXT,
      "suggestedPositioning"   TEXT,
      "competitiveMap"         TEXT,
      threats                  TEXT,
      "aiModel"                VARCHAR(100),
      "generatedAt"            TIMESTAMPTZ DEFAULT NOW(),
      "updatedAt"              TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // ── Verba de Mídia — gestão financeira da agência ───────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS media_budget (
      id              SERIAL PRIMARY KEY,
      "userId"        INTEGER NOT NULL REFERENCES users(id),
      "projectId"     INTEGER REFERENCES projects(id),
      amount          INTEGER NOT NULL,
      "feePercent"    INTEGER NOT NULL DEFAULT 10,
      "feeAmount"     INTEGER NOT NULL,
      "netAmount"     INTEGER NOT NULL,
      type            VARCHAR(20) NOT NULL DEFAULT 'deposit',
      status          VARCHAR(20) NOT NULL DEFAULT 'pending',
      method          VARCHAR(20) NOT NULL DEFAULT 'pix',
      "stripeId"      VARCHAR(255),
      "pixPayload"    TEXT,
      "pixExpiry"     TIMESTAMPTZ,
      notes           TEXT,
      "approvedAt"    TIMESTAMPTZ,
      "approvedBy"    INTEGER REFERENCES users(id),
      "createdAt"     TIMESTAMPTZ DEFAULT NOW(),
      "updatedAt"     TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS media_balance (
      id              SERIAL PRIMARY KEY,
      "userId"        INTEGER NOT NULL UNIQUE REFERENCES users(id),
      balance         INTEGER NOT NULL DEFAULT 0,
      "totalDeposited" INTEGER NOT NULL DEFAULT 0,
      "totalFees"     INTEGER NOT NULL DEFAULT 0,
      "updatedAt"     TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // ── Colunas Google e TikTok nas campanhas ───────────────────────────────────
  await pool.query(`
    ALTER TABLE campaigns
      ADD COLUMN IF NOT EXISTS "googleCampaignId" VARCHAR(100),
      ADD COLUMN IF NOT EXISTS "googleAdGroupId"  VARCHAR(100),
      ADD COLUMN IF NOT EXISTS "tiktokCampaignId" VARCHAR(100),
      ADD COLUMN IF NOT EXISTS "tiktokAdGroupId"  VARCHAR(100);
  `);

  // ── Vínculo de contas Google Ads com a MCC do MecPro (quem é dono de qual conta) ──
  await pool.query(`
    CREATE TABLE IF NOT EXISTS google_account_links (
      id                SERIAL PRIMARY KEY,
      "userId"          INTEGER NOT NULL REFERENCES users(id),
      "customerId"      VARCHAR(20) NOT NULL UNIQUE,
      "managerCustomerId" VARCHAR(20) NOT NULL,
      status            VARCHAR(20) NOT NULL DEFAULT 'PENDENTE',
      "createdAt"       TIMESTAMPTZ DEFAULT NOW(),
      "updatedAt"       TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS google_account_links_user_idx ON google_account_links ("userId");
  `);

  // ── Auto-resposta de comentarios (Meta): configuracao por pagina + fila de sugestoes ──
  await pool.query(`
    CREATE TABLE IF NOT EXISTS comment_autoreply_settings (
      id          SERIAL PRIMARY KEY,
      "userId"    INTEGER NOT NULL REFERENCES users(id),
      "pageId"    VARCHAR(40) NOT NULL UNIQUE,
      enabled     BOOLEAN NOT NULL DEFAULT FALSE,
      mode        VARCHAR(20) NOT NULL DEFAULT 'sugestao',
      link        TEXT,
      preco       TEXT,
      "updatedAt" TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS comment_autoreply_log (
      id          SERIAL PRIMARY KEY,
      "userId"    INTEGER NOT NULL REFERENCES users(id),
      "pageId"    VARCHAR(40) NOT NULL,
      "postId"    VARCHAR(80) NOT NULL,
      "commentId" VARCHAR(80) NOT NULL UNIQUE,
      "fromId"    VARCHAR(40),
      "fromName"  VARCHAR(200),
      message     TEXT,
      categoria   VARCHAR(20),
      acao        VARCHAR(20),
      resposta    TEXT,
      motivo      TEXT,
      status      VARCHAR(20) NOT NULL DEFAULT 'pendente',
      erro        TEXT,
      "createdAt" TIMESTAMPTZ DEFAULT NOW(),
      "repliedAt" TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS comment_autoreply_log_user_idx ON comment_autoreply_log ("userId", status, "createdAt" DESC);
    CREATE INDEX IF NOT EXISTS comment_autoreply_log_person_idx ON comment_autoreply_log ("pageId", "postId", "fromId");
  `);

  // ── Segredos da plataforma (ex.: login da MCC). Tabela própria: NÃO é app_settings,
  //    que o painel admin lista por inteiro. Nunca devolver o valor por API. ──────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS platform_secrets (
      key         VARCHAR(100) PRIMARY KEY,
      value       TEXT NOT NULL,
      "updatedAt" TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // ── Rateios aprovados — rastreamento de distribuição por plataforma ─────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS media_distributions (
      id              SERIAL PRIMARY KEY,
      "userId"        INTEGER NOT NULL REFERENCES users(id),
      "totalAmount"   INTEGER NOT NULL,
      status          VARCHAR(20) NOT NULL DEFAULT 'pending_recharge',
      "appliedAt"     TIMESTAMPTZ DEFAULT NOW(),
      "updatedAt"     TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS media_distribution_items (
      id                  SERIAL PRIMARY KEY,
      "distributionId"    INTEGER NOT NULL REFERENCES media_distributions(id),
      platform            VARCHAR(20) NOT NULL,
      "campaignId"        VARCHAR(100) NOT NULL,
      "campaignName"      VARCHAR(255),
      "allocatedAmount"   INTEGER NOT NULL,
      "rechargeNeeded"    INTEGER NOT NULL DEFAULT 0,
      "rechargeStatus"    VARCHAR(20) NOT NULL DEFAULT 'pending',
      "rechargedAt"       TIMESTAMPTZ,
      "createdAt"         TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // ── Ledger unificado de movimentações financeiras ───────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS wallet_ledger (
      id              SERIAL PRIMARY KEY,
      "userId"        INTEGER NOT NULL REFERENCES users(id),
      type            VARCHAR(20) NOT NULL, -- deposit | fee | ad_spend | transfer | refund
      amount          INTEGER NOT NULL,     -- centavos, sempre positivo
      direction       VARCHAR(10) NOT NULL, -- credit | debit
      platform        VARCHAR(20),          -- meta | google | tiktok | null
      "campaignId"    VARCHAR(100),
      "campaignName"  VARCHAR(255),
      reference       VARCHAR(255),         -- ID externo (asaasId, paymentIntentId, etc)
      notes           TEXT,
      "balanceBefore" INTEGER NOT NULL DEFAULT 0,
      "balanceAfter"  INTEGER NOT NULL DEFAULT 0,
      "createdAt"     TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user ON wallet_ledger("userId");
    CREATE INDEX IF NOT EXISTS idx_wallet_ledger_type ON wallet_ledger(type);
    CREATE INDEX IF NOT EXISTS idx_wallet_ledger_created ON wallet_ledger("createdAt");
  `);

  // ── Snapshots de gasto por campanha (sincronização periódica) ────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS campaign_spend_snapshots (
      id              SERIAL PRIMARY KEY,
      "userId"        INTEGER NOT NULL REFERENCES users(id),
      platform        VARCHAR(20) NOT NULL,
      "campaignId"    VARCHAR(100) NOT NULL,
      "campaignName"  VARCHAR(255),
      "spendToday"    INTEGER NOT NULL DEFAULT 0,   -- centavos gastos hoje
      "spendTotal"    INTEGER NOT NULL DEFAULT 0,   -- centavos gastos no período
      "lastDebitedAt" TIMESTAMPTZ,
      "lastSyncAt"    TIMESTAMPTZ DEFAULT NOW(),
      date            DATE NOT NULL DEFAULT CURRENT_DATE,
      UNIQUE("userId", platform, "campaignId", date)
    );
  `);


  // user_budget_dist — rateio de verba por plataforma
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_budget_dist (
      "userId"    INTEGER PRIMARY KEY,
      meta        INTEGER NOT NULL DEFAULT 50,
      google      INTEGER NOT NULL DEFAULT 30,
      tiktok      INTEGER NOT NULL DEFAULT 20,
      "updatedAt" TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  
  // media_budget: adicionar colunas de controle de lembrete e cancelamento automático
  await pool.query(`
    ALTER TABLE media_budget ADD COLUMN IF NOT EXISTS "reminderSentAt" TIMESTAMPTZ
  `);
  await pool.query(`
    ALTER TABLE media_budget ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMPTZ
  `);
  await pool.query(`
    ALTER TABLE media_budget ADD COLUMN IF NOT EXISTS "platform" VARCHAR(20)
  `);

  
  // Auditoria de recarga: colunas para trilha forte
  const auditCols = [
    `ALTER TABLE media_budget ADD COLUMN IF NOT EXISTS "externalId"      TEXT`,
    `ALTER TABLE media_budget ADD COLUMN IF NOT EXISTS "externalReceipt" TEXT`,
    `ALTER TABLE media_budget ADD COLUMN IF NOT EXISTS "verifiedAt"      TIMESTAMPTZ`,
    `ALTER TABLE media_budget ADD COLUMN IF NOT EXISTS "verifiedBy"      VARCHAR(20)`,
    `ALTER TABLE media_budget ADD COLUMN IF NOT EXISTS "reconciledAt"    TIMESTAMPTZ`,
    `ALTER TABLE media_budget ADD COLUMN IF NOT EXISTS "operationStatus" VARCHAR(30) DEFAULT 'pending'`,
    `ALTER TABLE media_budget ADD COLUMN IF NOT EXISTS "errorMsg"        TEXT`,
    // Gap 2: categoria para distinguir tipo de transação
    `ALTER TABLE media_budget ADD COLUMN IF NOT EXISTS "category" VARCHAR(30) DEFAULT 'media_deposit'`,
    // Segurança: hash do código para impedir reuso
    `ALTER TABLE media_budget ADD COLUMN IF NOT EXISTS "codeHash" VARCHAR(64)`,
    `CREATE INDEX IF NOT EXISTS idx_media_budget_codehash ON media_budget ("codeHash") WHERE "codeHash" IS NOT NULL`,
  ];
  for (const q of auditCols) { try { await pool.query(q); } catch {} }

  // Índice para reconciliação por externalId
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_media_budget_external
    ON media_budget ("externalId") WHERE "externalId" IS NOT NULL
  `).catch(() => {});

    // ── API Keys (external REST API) ─────────────────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS api_keys (
        id           SERIAL PRIMARY KEY,
        "userId"     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        key          TEXT NOT NULL UNIQUE,
        name         TEXT NOT NULL DEFAULT 'Default',
        "reqToday"   INTEGER NOT NULL DEFAULT 0,
        "reqMonth"   INTEGER NOT NULL DEFAULT 0,
        "lastUsedAt" TIMESTAMPTZ,
        "resetAt"    DATE NOT NULL DEFAULT CURRENT_DATE,
        active       BOOLEAN NOT NULL DEFAULT true,
        "createdAt"  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).catch(() => {});

    // ── API Keys: escopo de acesso (Sessão Conselho — conectar MCP a novos clientes) ──
    // 'read' = só tools de leitura (Fase 1) · 'write' = leitura + rascunho (Fase 1+2,
    // não publica nem gasta dinheiro) · 'publish' = tudo, incluindo publish_campaign.
    // Default 'publish' preserva o comportamento de TODAS as keys já existentes —
    // nenhuma integração ativa perde acesso com este ALTER. Keys NOVAS, a partir de
    // agora, são criadas com 'read' por padrão em createApiKey — o usuário escolhe
    // conscientemente elevar o escopo, em vez de ganhar acesso total sem pedir.
    await pool.query(`ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'publish'`).catch(() => {});
    await pool.query(`ALTER TABLE api_keys ADD CONSTRAINT IF NOT EXISTS api_keys_scope_check CHECK (scope IN ('read','write','publish'))`).catch(() => {});

    // ── Schema updates: competitors ──────────────────────────────────────────
    await pool.query(`ALTER TABLE competitors ADD COLUMN IF NOT EXISTS "aiInsights"    TEXT`).catch(()=>{});
    await pool.query(`ALTER TABLE competitors ADD COLUMN IF NOT EXISTS "aiGeneratedAt" TIMESTAMPTZ`).catch(()=>{});
    await pool.query(`ALTER TABLE competitors ADD COLUMN IF NOT EXISTS "aiAdsAnalyzed" INTEGER`).catch(()=>{});

    // ── Schema updates: scraped_ads ───────────────────────────────────────────
    await pool.query(`ALTER TABLE scraped_ads ADD COLUMN IF NOT EXISTS "pageName"           VARCHAR(255)`).catch(()=>{});
    await pool.query(`ALTER TABLE scraped_ads ADD COLUMN IF NOT EXISTS "pageId"             VARCHAR(100)`).catch(()=>{});
    await pool.query(`ALTER TABLE scraped_ads ADD COLUMN IF NOT EXISTS "publisherPlatforms" TEXT`).catch(()=>{});
    await pool.query(`ALTER TABLE scraped_ads ADD COLUMN IF NOT EXISTS "demographicData"    TEXT`).catch(()=>{});
    await pool.query(`ALTER TABLE scraped_ads ADD COLUMN IF NOT EXISTS "regionData"         TEXT`).catch(()=>{});
    await pool.query(`ALTER TABLE scraped_ads ADD COLUMN IF NOT EXISTS "spendRange"         VARCHAR(100)`).catch(()=>{});
    await pool.query(`ALTER TABLE scraped_ads ADD COLUMN IF NOT EXISTS "reachEstimate"      VARCHAR(100)`).catch(()=>{});

    // ── Marketplace ──────────────────────────────────────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS marketplace_listings (
        id              SERIAL PRIMARY KEY,
        "userId"        INTEGER NOT NULL,
        "campaignId"    INTEGER,
        "projectId"     INTEGER,
        title           VARCHAR(255) NOT NULL,
        slug            VARCHAR(300) NOT NULL UNIQUE,
        niche           VARCHAR(50)  NOT NULL,
        status          VARCHAR(30)  NOT NULL DEFAULT 'draft',
        price           NUMERIC(10,2),
        "priceType"     VARCHAR(30)  DEFAULT 'fixed',
        currency        VARCHAR(3)   DEFAULT 'BRL',
        "commissionRate" NUMERIC(5,2) DEFAULT 10.00,
        "landingPage"   JSONB,
        "landingPageHtml" TEXT,
        headline        TEXT,
        subheadline     TEXT,
        description     TEXT,
        benefits        JSONB,
        faq             JSONB,
        testimonials    JSONB,
        "ctaText"       VARCHAR(100),
        guarantee       TEXT,
        "imageUrl"      TEXT,
        "videoUrl"      TEXT,
        "thumbnailUrl"  TEXT,
        "checkoutUrl"   TEXT,
        "whatsappNumber" VARCHAR(20),
        "contactEmail"  VARCHAR(255),
        "checkoutType"  VARCHAR(30),
        region          VARCHAR(100),
        city            VARCHAR(100),
        state           VARCHAR(2),
        "isNational"    BOOLEAN DEFAULT true,
        views           INTEGER DEFAULT 0,
        clicks          INTEGER DEFAULT 0,
        conversions     INTEGER DEFAULT 0,
        revenue         NUMERIC(12,2) DEFAULT 0,
        "aiScore"       INTEGER,
        "aiSuggestions" JSONB,
        "lastOptimizedAt" TIMESTAMPTZ,
        "publishedAt"   TIMESTAMPTZ,
        "expiresAt"     TIMESTAMPTZ,
        "createdAt"     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updatedAt"     TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).catch(() => {});

    await pool.query(`CREATE INDEX IF NOT EXISTS listings_niche_idx  ON marketplace_listings(niche)`).catch(()=>{});
    await pool.query(`CREATE INDEX IF NOT EXISTS listings_status_idx ON marketplace_listings(status)`).catch(()=>{});
    await pool.query(`CREATE INDEX IF NOT EXISTS listings_user_idx   ON marketplace_listings("userId")`).catch(()=>{});

    await pool.query(`
      CREATE TABLE IF NOT EXISTS marketplace_boosts (
        id          SERIAL PRIMARY KEY,
        "listingId" INTEGER NOT NULL,
        "userId"    INTEGER NOT NULL,
        "boostType" VARCHAR(50) NOT NULL,
        "startDate" TIMESTAMPTZ NOT NULL,
        "endDate"   TIMESTAMPTZ NOT NULL,
        price       NUMERIC(8,2) NOT NULL,
        "isActive"  BOOLEAN DEFAULT true,
        "paymentId" VARCHAR(255),
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).catch(() => {});

    await pool.query(`
      CREATE TABLE IF NOT EXISTS marketplace_orders (
        id              SERIAL PRIMARY KEY,
        "listingId"     INTEGER NOT NULL,
        "buyerEmail"    VARCHAR(255) NOT NULL,
        "buyerName"     VARCHAR(255),
        "buyerPhone"    VARCHAR(20),
        "sellerId"      INTEGER NOT NULL,
        status          VARCHAR(30) NOT NULL DEFAULT 'pending',
        amount          NUMERIC(10,2) NOT NULL,
        commission      NUMERIC(10,2),
        "netAmount"     NUMERIC(10,2),
        "paymentMethod" VARCHAR(30),
        "paymentId"     VARCHAR(255),
        "paidAt"        TIMESTAMPTZ,
        notes           TEXT,
        "createdAt"     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updatedAt"     TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).catch(() => {});

    await pool.query(`
      CREATE TABLE IF NOT EXISTS listing_analytics (
        id          SERIAL PRIMARY KEY,
        "listingId" INTEGER NOT NULL,
        date        VARCHAR(10) NOT NULL,
        views       INTEGER DEFAULT 0,
        clicks      INTEGER DEFAULT 0,
        ctr         NUMERIC(5,2),
        source      VARCHAR(50),
        UNIQUE("listingId", date)
      )
    `).catch(() => {});


    // ── Motor Híbrido: banco de padrões de anúncios ──────────────────────────
    await pool.query(
      `CREATE TABLE IF NOT EXISTS ad_patterns (
        id              SERIAL PRIMARY KEY,
        niche           VARCHAR(100) NOT NULL,
        structure       VARCHAR(20)  NOT NULL DEFAULT 'AIDA',
        tone            VARCHAR(20)  NOT NULL DEFAULT 'rational',
        headline_tpl    TEXT         NOT NULL,
        body_tpl        TEXT,
        cta_tpl         VARCHAR(150),
        tags            TEXT         DEFAULT '[]',
        perf_score      NUMERIC(4,2) DEFAULT 5.0,
        usage_count     INTEGER      DEFAULT 0,
        longevity_days  INTEGER      DEFAULT 0,
        source_ad_id    INTEGER,
        created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      )`
    ).catch(() => {});

    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_ad_patterns_niche ON ad_patterns(niche)`
    ).catch(() => {});

    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_ad_patterns_perf ON ad_patterns(perf_score DESC)`
    ).catch(() => {});

        // ── Colunas de resultado da campanha — adicionadas incrementalmente ─────
    // conversionFunnel, executionPlan, aiResponse, aiPromptUsed podem não existir
    // em bancos criados antes dessas features serem implementadas
    await pool.query(`
      ALTER TABLE campaigns
        ADD COLUMN IF NOT EXISTS "conversionFunnel" TEXT,
        ADD COLUMN IF NOT EXISTS "executionPlan"    TEXT,
        ADD COLUMN IF NOT EXISTS "aiResponse"       TEXT,
        ADD COLUMN IF NOT EXISTS "aiPromptUsed"     TEXT,
        ADD COLUMN IF NOT EXISTS "creativeScores"   TEXT,
        ADD COLUMN IF NOT EXISTS "targetingConfig"  TEXT,
        ADD COLUMN IF NOT EXISTS "publishPreferences" TEXT
    `).catch((e: any) => {
      // Ignora erro se colunas já existem
      if (!e.message?.includes('already exists')) {
        console.warn('[migrations] Aviso ao adicionar colunas campaigns:', e.message);
      }
    });

        // ── Colunas de mídia para marketplace_listings ───────────────────────
    await pool.query(`
      ALTER TABLE marketplace_listings
        ADD COLUMN IF NOT EXISTS "gallery"      TEXT,
        ADD COLUMN IF NOT EXISTS "videoUrl"     TEXT,
        ADD COLUMN IF NOT EXISTS "thumbnailUrl" TEXT
    `).catch(() => {});



    // ── ML Scoring Tables (campaign_scores + ml_dataset) ────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS campaign_scores (
        id                  SERIAL PRIMARY KEY,
        campaign_id         INTEGER NOT NULL,
        user_id             INTEGER NOT NULL,
        project_id          INTEGER NOT NULL,
        score_total         NUMERIC(5,2) NOT NULL DEFAULT 0,
        score_ctr           NUMERIC(5,2) DEFAULT 0,
        score_cpc           NUMERIC(5,2) DEFAULT 0,
        score_cpm           NUMERIC(5,2) DEFAULT 0,
        score_roas          NUMERIC(5,2) DEFAULT 0,
        score_conversion    NUMERIC(5,2) DEFAULT 0,
        score_creative      NUMERIC(5,2) DEFAULT 0,
        score_consistency   NUMERIC(5,2) DEFAULT 0,
        score_scalability   NUMERIC(5,2) DEFAULT 0,
        platform            TEXT,
        objective           TEXT,
        niche               TEXT,
        segment             TEXT,
        budget_total        NUMERIC(10,2),
        duration_days       INTEGER,
        metric_impressions  NUMERIC(12,2) DEFAULT 0,
        metric_clicks       NUMERIC(12,2) DEFAULT 0,
        metric_ctr          NUMERIC(8,4)  DEFAULT 0,
        metric_cpc          NUMERIC(8,4)  DEFAULT 0,
        metric_cpm          NUMERIC(8,4)  DEFAULT 0,
        metric_spend        NUMERIC(10,2) DEFAULT 0,
        metric_roas         NUMERIC(8,4)  DEFAULT 0,
        metric_conversions  NUMERIC(10,2) DEFAULT 0,
        metric_leads        NUMERIC(10,2) DEFAULT 0,
        weights_used        TEXT,
        engine_version      TEXT DEFAULT '2.0',
        rank_global         INTEGER,
        rank_by_niche       INTEGER,
        rank_by_platform    INTEGER,
        is_winner           INTEGER DEFAULT 0,
        statistical_conf    NUMERIC(5,3) DEFAULT 0,
        volume_weight       NUMERIC(5,2) DEFAULT 0,
        is_false_winner     INTEGER DEFAULT 0,
        false_winner_reason TEXT,
        score_explanation   TEXT,
        key_insights        TEXT,
        calculated_at       TIMESTAMPTZ DEFAULT NOW(),
        notes               TEXT
      )
    `).catch(() => {});

    await pool.query(`
      CREATE TABLE IF NOT EXISTS ml_dataset (
        id                       SERIAL PRIMARY KEY,
        campaign_id              INTEGER NOT NULL,
        score_id                 INTEGER,
        feature_platform         TEXT,
        feature_objective        TEXT,
        feature_niche            TEXT,
        feature_ad_format        TEXT,
        feature_age_range        TEXT,
        feature_budget_range     TEXT,
        feature_duration         TEXT,
        feature_placement        TEXT,
        feature_bid_strategy     TEXT,
        feature_copy_length      NUMERIC(5,4),
        feature_num_creatives    NUMERIC(5,4),
        feature_has_video        INTEGER DEFAULT 0,
        feature_has_carousel     INTEGER DEFAULT 0,
        feature_used_emoji       INTEGER DEFAULT 0,
        feature_used_urgency     INTEGER DEFAULT 0,
        feature_used_social_proof INTEGER DEFAULT 0,
        feature_copy_type        TEXT,
        feature_creative_type    TEXT,
        feature_promise_type     TEXT,
        feature_audience_type    TEXT,
        feature_statistical_conf NUMERIC(5,3),
        feature_volume_weight    NUMERIC(5,2),
        feature_is_false_winner  INTEGER DEFAULT 0,
        label_score              NUMERIC(5,2) NOT NULL,
        label_ctr                NUMERIC(8,4),
        label_cpc                NUMERIC(8,4),
        label_roas               NUMERIC(8,4),
        label_is_winner          INTEGER DEFAULT 0,
        label_success_probability NUMERIC(5,2),
        split_group              TEXT DEFAULT 'train',
        created_at               TIMESTAMPTZ DEFAULT NOW()
      )
    `).catch(() => {});

    // UNIQUE constraints para ON CONFLICT DO NOTHING funcionar
    await pool.query(`
      ALTER TABLE campaign_scores ADD CONSTRAINT IF NOT EXISTS
        uniq_campaign_scores_campaign UNIQUE(campaign_id)
    `).catch(() => {});

    await pool.query(`
      ALTER TABLE winner_patterns ADD CONSTRAINT IF NOT EXISTS
        uniq_winner_patterns_campaign UNIQUE(campaign_id)
    `).catch(() => {});

    await pool.query(`
      ALTER TABLE ml_dataset ADD CONSTRAINT IF NOT EXISTS
        uniq_ml_dataset_campaign UNIQUE(campaign_id)
    `).catch(() => {});

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_campaign_scores_campaign
        ON campaign_scores(campaign_id)
    `).catch(() => {});

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_campaign_scores_platform_obj
        ON campaign_scores(platform, objective, niche)
    `).catch(() => {});

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_ml_dataset_split
        ON ml_dataset(split_group)
    `).catch(() => {});

    // ── ML Intelligence Tables ──────────────────────────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS winner_patterns (
        id                 SERIAL PRIMARY KEY,
        platform           TEXT NOT NULL,
        objective          TEXT NOT NULL,
        niche              TEXT DEFAULT 'geral',
        score              NUMERIC(5,2) NOT NULL,
        statistical_conf   NUMERIC(5,3) DEFAULT 0,
        volume_weight      NUMERIC(5,2) DEFAULT 0,
        ad_format          TEXT,
        headline_pattern   TEXT,
        copy_structure     TEXT,
        cta_type           TEXT,
        main_promise       TEXT,
        trigger_types      TEXT,
        media_types        TEXT,
        key_factors        TEXT,
        recommendations    TEXT,
        why_it_won         TEXT,
        success_probability NUMERIC(5,2) DEFAULT 0,
        status             TEXT DEFAULT 'active',
        approved_by_admin  INTEGER DEFAULT 0,
        approved_at        TIMESTAMPTZ,
        campaign_id        INTEGER,
        user_id            INTEGER,
        project_id         INTEGER,
        ml_features        TEXT,
        created_at         TIMESTAMPTZ DEFAULT NOW(),
        updated_at         TIMESTAMPTZ DEFAULT NOW()
      )
    `).catch(() => {});

    await pool.query(`
      CREATE TABLE IF NOT EXISTS learning_base (
        id                 SERIAL PRIMARY KEY,
        platform           TEXT NOT NULL,
        objective          TEXT NOT NULL,
        niche              TEXT DEFAULT 'geral',
        sample_count       INTEGER DEFAULT 0,
        avg_score          NUMERIC(5,2) DEFAULT 0,
        best_score         NUMERIC(5,2) DEFAULT 0,
        avg_ctr            NUMERIC(8,4) DEFAULT 0,
        avg_cpc            NUMERIC(8,4) DEFAULT 0,
        avg_cpm            NUMERIC(8,4) DEFAULT 0,
        avg_roas           NUMERIC(8,4) DEFAULT 0,
        top_ad_formats     TEXT DEFAULT '{}',
        top_cta_types      TEXT DEFAULT '{}',
        top_placements     TEXT DEFAULT '{}',
        top_triggers       TEXT DEFAULT '{}',
        top_budget_ranges  TEXT DEFAULT '{}',
        top_durations      TEXT DEFAULT '{}',
        top_copy_structures TEXT DEFAULT '{}',
        top_media_types    TEXT DEFAULT '{}',
        version            INTEGER DEFAULT 1,
        last_updated       TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(platform, objective, niche)
      )
    `).catch(() => {});

    await pool.query(`
      CREATE TABLE IF NOT EXISTS intelligence_log (
        id         SERIAL PRIMARY KEY,
        user_id    INTEGER,
        action     TEXT NOT NULL,
        entity     TEXT,
        entity_id  INTEGER,
        data       TEXT,
        status     TEXT DEFAULT 'success',
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `).catch(() => {});

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_winner_patterns_platform_obj
        ON winner_patterns(platform, objective, niche)
    `).catch(() => {});

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_learning_base_lookup
        ON learning_base(platform, objective, niche)
    `).catch(() => {});

    // ── Garante constraints únicas nas tabelas ML (caso migration anterior falhou) ─
    await pool.query(`
      ALTER TABLE winner_patterns ADD CONSTRAINT IF NOT EXISTS
        uniq_winner_patterns_campaign UNIQUE(campaign_id)
    `).catch(() => {});

    await pool.query(`
      ALTER TABLE campaign_scores ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()
    `).catch(() => {});

    // ── Localização e escopo geográfico ─────────────────────────────────────
    await pool.query(`
      ALTER TABLE client_profiles
        ADD COLUMN IF NOT EXISTS "businessScope"  VARCHAR(20)  DEFAULT 'local',
        ADD COLUMN IF NOT EXISTS "city"           VARCHAR(100),
        ADD COLUMN IF NOT EXISTS "state"          VARCHAR(2),
        ADD COLUMN IF NOT EXISTS "country"        VARCHAR(50)  DEFAULT 'Brasil',
        ADD COLUMN IF NOT EXISTS "averageTicket"  INTEGER
    `).catch(() => {});

    // ── Cache persistente de respostas IA ───────────────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ai_cache (
        id          SERIAL PRIMARY KEY,
        cache_key   TEXT UNIQUE NOT NULL,
        response    TEXT NOT NULL,
        niche       TEXT,
        platform    TEXT,
        objective   TEXT,
        scope       TEXT,
        city        TEXT,
        fn_name     TEXT,
        hit_count   INTEGER DEFAULT 1,
        tokens_saved INTEGER DEFAULT 0,
        created_at  TIMESTAMPTZ DEFAULT NOW(),
        last_hit_at TIMESTAMPTZ DEFAULT NOW(),
        expires_at  TIMESTAMPTZ NOT NULL,
        project_id  INTEGER,
        user_id     INTEGER
      )
    `).catch(() => {});

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_ai_cache_key ON ai_cache(cache_key);
      CREATE INDEX IF NOT EXISTS idx_ai_cache_expires ON ai_cache(expires_at);
    `).catch(() => {});

        // Persona automática gerada pela IA
    await pool.query(`
      ALTER TABLE client_profiles
      ADD COLUMN IF NOT EXISTS "personas" text
    `).catch(() => {});

    // ── Token Observability — tabela de telemetria de IA ─────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ai_token_log (
        id              bigserial PRIMARY KEY,
        request_id      varchar(36)  NOT NULL DEFAULT gen_random_uuid()::text,
        user_id         integer      REFERENCES users(id) ON DELETE SET NULL,
        project_id      integer      REFERENCES projects(id) ON DELETE SET NULL,
        campaign_id     integer      REFERENCES campaigns(id) ON DELETE SET NULL,
        provider        varchar(20)  NOT NULL,  -- gemini | groq | cloudflare
        model           varchar(60)  NOT NULL,
        endpoint        varchar(80),            -- generateCampaign | generatePart | matchScore | etc
        prompt_tokens   integer      DEFAULT 0,
        completion_tokens integer    DEFAULT 0,
        total_tokens    integer      DEFAULT 0,
        estimated_cost_usd numeric(10,6) DEFAULT 0,
        latency_ms      integer      DEFAULT 0,
        temperature     numeric(4,2),
        cache_hit       boolean      DEFAULT false,
        cache_type      varchar(10),            -- ram | db | none
        retry_count     integer      DEFAULT 0,
        status          varchar(10)  DEFAULT 'ok', -- ok | error | timeout
        error_msg       varchar(200),
        system_prompt_tokens integer DEFAULT 0,
        copy_engine     varchar(20),
        created_at      timestamptz  DEFAULT NOW()
      )
    `).catch(() => {});

    await pool.query(`CREATE INDEX IF NOT EXISTS idx_ai_token_log_user    ON ai_token_log(user_id)`).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_ai_token_log_created ON ai_token_log(created_at DESC)`).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_ai_token_log_model   ON ai_token_log(model, provider)`).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_ai_token_log_project ON ai_token_log(project_id)`).catch(() => {});

    // Gemini 2.5+ tem cache implícito automático (90% desconto em tokens que
    // batem no cache, sem nenhuma configuração necessária — Google decide
    // internamente). A API retorna quantos tokens do prompt vieram do cache
    // em usageMetadata.cachedContentTokenCount. Sem esta coluna, essa economia
    // acontecia de forma invisível — não dava pra saber se estava rolando.
    await pool.query(`
      ALTER TABLE ai_token_log
      ADD COLUMN IF NOT EXISTS gemini_cached_tokens integer DEFAULT 0
    `).catch(() => {});

    // Rastreia qual engine de copy gerou cada campanha no ML dataset
    await pool.query(`
      ALTER TABLE ml_dataset
      ADD COLUMN IF NOT EXISTS feature_copy_engine varchar(20) DEFAULT 'gemini'
    `).catch(() => {});

    // Loop de aprendizado: estratégia, hooks, ângulos, métricas reais pós-publicação
    await pool.query(`
      ALTER TABLE ml_dataset
      ADD COLUMN IF NOT EXISTS feature_strategy_type   varchar(50),
      ADD COLUMN IF NOT EXISTS feature_hook_type       varchar(50),
      ADD COLUMN IF NOT EXISTS feature_angle           varchar(50),
      ADD COLUMN IF NOT EXISTS feature_copy_structure  varchar(30),
      ADD COLUMN IF NOT EXISTS feature_has_personas    smallint DEFAULT 0,
      ADD COLUMN IF NOT EXISTS feature_has_market_data smallint DEFAULT 0,
      ADD COLUMN IF NOT EXISTS real_ctr    numeric(8,4),
      ADD COLUMN IF NOT EXISTS real_cpc    numeric(10,2),
      ADD COLUMN IF NOT EXISTS real_cpl    numeric(10,2),
      ADD COLUMN IF NOT EXISTS real_roas   numeric(8,4),
      ADD COLUMN IF NOT EXISTS real_spend  numeric(10,2),
      ADD COLUMN IF NOT EXISTS real_leads  integer,
      ADD COLUMN IF NOT EXISTS feedback_applied_at timestamp,
      ADD COLUMN IF NOT EXISTS feedback_source    varchar(20) DEFAULT 'meta_api'
    `).catch(() => {});

    // Engine de copy usado na geração (Gemini/Groq/ML-First) — para treinar ML por engine
    await pool.query(`
      ALTER TABLE ml_dataset
      ADD COLUMN IF NOT EXISTS "feature_copy_engine" varchar(20) DEFAULT 'gemini'
    `).catch(() => {});

    // Campos de produto específico e estrutura narrativa
    await pool.query(`
      ALTER TABLE client_profiles
      ADD COLUMN IF NOT EXISTS "productName"          varchar(150),
      ADD COLUMN IF NOT EXISTS "productPrice"         varchar(80),
      ADD COLUMN IF NOT EXISTS "productDifferentials" text,
      ADD COLUMN IF NOT EXISTS "productProofPoints"   text,
      ADD COLUMN IF NOT EXISTS "productCTA"           varchar(100),
      ADD COLUMN IF NOT EXISTS "copyStructure"        varchar(30) DEFAULT 'mixed'
    `).catch(() => {});

    // Repete (idempotente) depois das demais de client_profiles: banco novo, em que a tabela ainda nao
    // existia no inicio, tambem fica com a coluna.
    await pool.query(`ALTER TABLE client_profiles ADD COLUMN IF NOT EXISTS "tiktokPixelId" varchar(40)`)
      .catch((e: any) => console.error('[migrations] FALHA ao criar client_profiles.tiktokPixelId:', e?.message));

    // ── Sistema de Monitoramento de Erros ─────────────────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS system_errors (
        id              bigserial PRIMARY KEY,
        error_id        varchar(36)  NOT NULL DEFAULT gen_random_uuid()::text,
        severity        varchar(10)  NOT NULL DEFAULT 'error', -- critical | error | warn
        area            varchar(40)  NOT NULL,  -- campaign_gen | meta_publish | ai_quota | auth | db | competitor
        code            varchar(80),            -- código do erro (ex: TIMEOUT, META_3858504, QUOTA_EXHAUSTED)
        message         varchar(500) NOT NULL,
        stack           text,
        context         jsonb        DEFAULT '{}',  -- { userId, projectId, campaignId, endpoint, model }
        user_id         integer      REFERENCES users(id) ON DELETE SET NULL,
        project_id      integer      REFERENCES projects(id) ON DELETE SET NULL,
        campaign_id     integer      REFERENCES campaigns(id) ON DELETE SET NULL,
        resolved        boolean      DEFAULT false,
        resolved_at     timestamptz,
        resolved_by     varchar(100),
        occurrence_count integer     DEFAULT 1,   -- quantas vezes este erro ocorreu
        last_occurred   timestamptz  DEFAULT NOW(),
        fingerprint     varchar(100),             -- hash para agrupar erros iguais
        suggestion      text,                     -- sugestão automática de fix
        created_at      timestamptz  DEFAULT NOW()
      )
    `).catch(() => {});

    await pool.query(`CREATE INDEX IF NOT EXISTS idx_system_errors_severity  ON system_errors(severity, resolved)`).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_system_errors_area      ON system_errors(area, created_at DESC)`).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_system_errors_finger    ON system_errors(fingerprint)`).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_system_errors_created   ON system_errors(created_at DESC)`).catch(() => {});
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_system_errors_fingerprint_unique ON system_errors(fingerprint)`).catch(() => {});

    // approved_images — biblioteca RAG de imagens validadas
    await pool.query(`
      CREATE TABLE IF NOT EXISTS approved_images (
        id           SERIAL PRIMARY KEY,
        cloud_url    TEXT NOT NULL,
        segment      VARCHAR(50),
        format       VARCHAR(20),
        query        TEXT,
        provider     VARCHAR(30) DEFAULT 'cloudflare',
        bytes        INTEGER,
        usage_count  INTEGER DEFAULT 0,
        created_at   TIMESTAMP DEFAULT NOW(),
        last_used_at TIMESTAMP
      )
    `).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_approved_images_seg_fmt ON approved_images(segment, format)`).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_approved_images_usage ON approved_images(usage_count DESC)`).catch(() => {});

    // image_rag_logs — auditoria completa das decisões do RAG
    await pool.query(`
      CREATE TABLE IF NOT EXISTS image_rag_logs (
        id                SERIAL PRIMARY KEY,
        image_id          VARCHAR(60) UNIQUE,
        cloud_url         TEXT,
        segment           VARCHAR(50),
        format            VARCHAR(20),
        validation_status VARCHAR(30), -- approved | pending_validation | rejected
        overall_score     NUMERIC(4,2),
        has_text          BOOLEAN DEFAULT false,
        labels            JSONB   DEFAULT '[]',
        project_id        INTEGER REFERENCES projects(id) ON DELETE SET NULL,
        created_at        TIMESTAMP DEFAULT NOW()
      )
    `).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_rag_logs_segment ON image_rag_logs(segment, validation_status)`).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_rag_logs_project ON image_rag_logs(project_id, created_at DESC)`).catch(() => {});

    // ── campaign_metrics — série temporal diária (Fase 1 do plano de dados) ──
    // Complementa campaign_scores/ml_dataset (1 linha por campanha, sem tempo)
    // e campaign_spend_snapshots (diário, mas só gasto). Aqui: CTR/CPC/CPM/
    // ROAS/impressões/alcance/frequência POR DIA, alimentado pela Meta
    // Insights API com time_increment=1. Puramente aditiva — não substitui
    // nem altera nenhuma tabela existente.
    await pool.query(`
      CREATE TABLE IF NOT EXISTS campaign_metrics (
        id              SERIAL PRIMARY KEY,
        "campaignId"    INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        date            DATE NOT NULL,
        impressions     INTEGER NOT NULL DEFAULT 0,
        clicks          INTEGER NOT NULL DEFAULT 0,
        spend           NUMERIC(10,2) NOT NULL DEFAULT 0,
        ctr             NUMERIC(8,4)  NOT NULL DEFAULT 0,
        cpc             NUMERIC(10,4) NOT NULL DEFAULT 0,
        cpm             NUMERIC(10,4) NOT NULL DEFAULT 0,
        reach           INTEGER NOT NULL DEFAULT 0,
        frequency       NUMERIC(6,3)  NOT NULL DEFAULT 0,
        leads           INTEGER NOT NULL DEFAULT 0,
        purchases       INTEGER NOT NULL DEFAULT 0,
        "purchaseValue" NUMERIC(10,2) NOT NULL DEFAULT 0,
        roas            NUMERIC(8,4)  NOT NULL DEFAULT 0,
        "createdAt"     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updatedAt"     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE("campaignId", date)
      )
    `).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_campaign_metrics_campaign ON campaign_metrics("campaignId")`).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_campaign_metrics_date ON campaign_metrics(date)`).catch(() => {});
    await pool.query(`
      ALTER TABLE campaign_metrics
        ADD COLUMN IF NOT EXISTS "waConversations" INTEGER NOT NULL DEFAULT 0
    `).catch(() => {});

    // ── campaigns.pauseNotifiedAt — debounce do alerta de campanha pausada ──
    // NULL = não notificado no estado atual. Setado quando o e-mail é
    // enviado; resetado para NULL quando a campanha volta a ACTIVE na Meta
    // (permite alertar de novo numa pausa futura). Puramente aditiva.
    await pool.query(`
      ALTER TABLE campaigns
        ADD COLUMN IF NOT EXISTS "pauseNotifiedAt" TIMESTAMPTZ
    `).catch(() => {});

    // ── media_balance.lowBalanceNotifiedAt — debounce do aviso PROATIVO ──
    // Diferente de pauseNotifiedAt (campanha já parou): este avisa ANTES,
    // quando o saldo cai abaixo do limiar mas as campanhas ainda rodam.
    // NULL = não avisado no estado atual. Resetado quando o saldo volta
    // a subir acima do limiar (recarga), pra poder avisar de novo no
    // próximo ciclo de queda. Puramente aditiva.
    await pool.query(`
      ALTER TABLE media_balance
        ADD COLUMN IF NOT EXISTS "lowBalanceNotifiedAt" TIMESTAMPTZ
    `).catch(() => {});

    // ── Caixa de e-mail do admin (webmail) — mesmo padrão da Caro Vargas ──
    // inbox_messages: e-mails recebidos via webhook Resend (email.received).
    // O payload do webhook só traz metadados — o corpo é buscado à parte via
    // GET /emails/receiving/{id}, e o resendEmailId garante idempotência
    // (o Resend pode reenviar o mesmo evento se não receber 200 a tempo).
    await pool.query(`
      CREATE TABLE IF NOT EXISTS inbox_messages (
        id              SERIAL PRIMARY KEY,
        "resendEmailId" VARCHAR(200) UNIQUE,
        "fromAddress"   VARCHAR(300) NOT NULL,
        "toAddress"     VARCHAR(300),
        subject         VARCHAR(500),
        "bodyText"      TEXT,
        "bodyHtml"      TEXT,
        attachments     JSONB,  -- [{id, filename, size, contentType}]
        "isRead"        BOOLEAN NOT NULL DEFAULT false,
        "isReplied"     BOOLEAN NOT NULL DEFAULT false,
        "isArchived"    BOOLEAN NOT NULL DEFAULT false,
        "isDeleted"     BOOLEAN NOT NULL DEFAULT false,
        "createdAt"     TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_inbox_messages_created ON inbox_messages("createdAt" DESC)`).catch(() => {});

    // sent_messages: respostas/e-mails que o admin mandou pela caixa —
    // sem isso, uma resposta enviada "some" (sai de verdade pelo Resend,
    // mas não fica registro nenhum pra rever depois).
    await pool.query(`
      CREATE TABLE IF NOT EXISTS sent_messages (
        id                SERIAL PRIMARY KEY,
        "originMessageId" INTEGER REFERENCES inbox_messages(id) ON DELETE SET NULL,
        "toAddress"       VARCHAR(300) NOT NULL,
        subject           VARCHAR(500),
        body              TEXT NOT NULL,
        "createdAt"       TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).catch(() => {});

    // ── Servidor OAuth 2.1 (Fase 2 do MCP) — permite o Claude conectar via
    // conector remoto sem precisar de header/API key manual. Reaproveita o
    // login por sessão já existente (cookie "token") pro consentimento —
    // não duplica sistema de auth, só emite tokens de acesso vinculados a
    // um userId já autenticado.
    await pool.query(`
      CREATE TABLE IF NOT EXISTS oauth_clients (
        id             SERIAL PRIMARY KEY,
        "clientId"     VARCHAR(64) NOT NULL UNIQUE,
        "clientName"   VARCHAR(200),
        "redirectUris" JSONB NOT NULL,
        "createdAt"    TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).catch(() => {});

    await pool.query(`
      CREATE TABLE IF NOT EXISTS oauth_auth_codes (
        id                    SERIAL PRIMARY KEY,
        code                  VARCHAR(128) NOT NULL UNIQUE,
        "clientId"            VARCHAR(64) NOT NULL,
        "userId"              INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        "redirectUri"         TEXT NOT NULL,
        "codeChallenge"       VARCHAR(128) NOT NULL,
        "codeChallengeMethod" VARCHAR(10) NOT NULL DEFAULT 'S256',
        resource              TEXT,
        used                  BOOLEAN NOT NULL DEFAULT false,
        "expiresAt"           TIMESTAMPTZ NOT NULL,
        "createdAt"           TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).catch(() => {});

    await pool.query(`
      CREATE TABLE IF NOT EXISTS oauth_tokens (
        id                 SERIAL PRIMARY KEY,
        "accessToken"      VARCHAR(128) NOT NULL UNIQUE,
        "refreshToken"     VARCHAR(128) UNIQUE,
        "clientId"         VARCHAR(64) NOT NULL,
        "userId"           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        resource           TEXT,
        revoked            BOOLEAN NOT NULL DEFAULT false,
        "expiresAt"        TIMESTAMPTZ NOT NULL,
        "refreshExpiresAt" TIMESTAMPTZ,
        "createdAt"        TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_oauth_tokens_user ON oauth_tokens("userId")`).catch(() => {});

    // ── Persistência de conversas do chat de campanhas ──────────────────
    // Achado real (pedido de Michel, 13/09): "salvar ou excluir os chats"
    // + "mostrar qual campanha ele gerou por último" + "memória do que
    // fez no chat pra não ficar repetindo passos" — até aqui o chat era
    // inteiramente sem estado no servidor (histórico só existia no
    // estado local do React, perdido ao recarregar a página).
    await pool.query(`
      CREATE TABLE IF NOT EXISTS chat_sessions (
        id                 SERIAL PRIMARY KEY,
        "userId"           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title              VARCHAR(200) NOT NULL DEFAULT 'Nova conversa',
        "lastCampaignId"   INTEGER,
        "lastCampaignName" VARCHAR(255),
        "lastCampaignUrl"  TEXT,
        "createdAt"        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updatedAt"        TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON chat_sessions("userId", "updatedAt" DESC)`).catch(() => {});
    // Achado real (14/09): "lastCampaignUrl" foi adicionada só dentro do
    // CREATE TABLE IF NOT EXISTS acima — se chat_sessions já existia em
    // produção antes dessa coluna ser declarada, o CREATE TABLE vira
    // no-op (Postgres não reconcilia colunas faltantes numa tabela que
    // já existe) e a coluna nunca chega a ser criada de verdade. ALTER
    // TABLE ... ADD COLUMN IF NOT EXISTS é o padrão seguro (funciona
    // independente de quando a tabela foi criada) — usado aqui pra
    // cobrir essa lacuna e para a nova coluna de fotos pendentes.
    await pool.query(`ALTER TABLE chat_sessions
      ADD COLUMN IF NOT EXISTS "lastCampaignUrl" TEXT,
      ADD COLUMN IF NOT EXISTS "pendingPhotoUrls" JSONB`).catch(() => {});
    await pool.query(`ALTER TABLE chat_sessions
      ADD COLUMN IF NOT EXISTS state JSONB NOT NULL DEFAULT '{"briefing":{}}'::jsonb,
      ADD COLUMN IF NOT EXISTS lease UUID,
      ADD COLUMN IF NOT EXISTS busy_until TIMESTAMPTZ`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS chat_messages (
        id          SERIAL PRIMARY KEY,
        "sessionId" INTEGER NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        role        VARCHAR(20) NOT NULL,
        content     TEXT NOT NULL,
        campanha    JSONB,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages("sessionId", "createdAt")`).catch(() => {});

    const { IMAGE_JOB_MIGRATION } = await import('../campaignImageJobs');
    await pool.query(IMAGE_JOB_MIGRATION);
    await pool.query("ALTER TABLE campaign_image_jobs ADD COLUMN IF NOT EXISTS validation JSONB");
    await pool.query("CREATE INDEX IF NOT EXISTS campaign_image_jobs_pending ON campaign_image_jobs(status,next_attempt)");
    // ── Vendas reais (Kiwify/Hotmart) — base do ROAS real e do funil perpétuo ──
    // Puramente aditiva (CREATE ... IF NOT EXISTS). Falha aqui nao derruba o boot.
    try {
      const { SALES_MIGRATION } = await import('../salesAttribution');
      await pool.query(SALES_MIGRATION);
    } catch (err: any) {
      console.warn('[migrations] sales tables skipped:', err?.message);
    }
    // ── OAuth Meta: state de uso unico (aditiva) ──
    try {
      const { OAUTH_STATE_USADO_SQL } = await import('../metaOAuth');
      await pool.query(OAUTH_STATE_USADO_SQL);
    } catch (err: any) {
      console.warn('[migrations] oauth_state_used skipped:', err?.message);
    }
    // ── Contas unificadas: varios logins (Google, Facebook, TikTok) por usuario (aditiva) ──
    try {
      const { USER_IDENTITIES_SQL } = await import('../userIdentities');
      await pool.query(USER_IDENTITIES_SQL);
    } catch (err: any) {
      console.warn('[migrations] user_identities skipped:', err?.message);
    }
    // ── Google Ads: conta escolhida por projeto (aditiva) ──
    try {
      const { GOOGLE_PROJECT_ACCOUNTS_SQL } = await import('../googleOAuth');
      await pool.query(GOOGLE_PROJECT_ACCOUNTS_SQL);
    } catch (err: any) {
      console.warn('[migrations] google_project_accounts skipped:', err?.message);
    }
    // ── Conectar por autorizacao: tentativas de uso unico e conexao por projeto (aditiva) ──
    try {
      const { CONNECTIONS_SQL } = await import('../connections/sql');
      await pool.query(CONNECTIONS_SQL);
    } catch (err: any) {
      console.warn('[migrations] connection_attempts/project_connections skipped:', err?.message);
    }
    // ── Programa de parceiros (comissao sobre mensalidade) — aditiva, nao derruba o boot ──
    try {
      const { AFFILIATES_MIGRATION } = await import('../affiliates');
      await pool.query(AFFILIATES_MIGRATION);
    } catch (err: any) {
      console.warn('[migrations] affiliates tables skipped:', err?.message);
    }
    // ── Ativacao de plano por pagamento Asaas + atribuicao GA4 do checkout ──
    // Aditiva (CREATE ... IF NOT EXISTS). Falha aqui nao derruba o boot.
    try {
      const { PAYMENT_EVENTS_MIGRATION } = await import('../asaasPlanPayments');
      await pool.query(PAYMENT_EVENTS_MIGRATION);
    } catch (err: any) {
      console.warn('[migrations] payment_events skipped:', err?.message);
    }
    // ── Corte de sessoes por usuario (derrubar as outras sessoes ao definir a primeira senha) ──
    // Aditiva (CREATE TABLE IF NOT EXISTS), fora do schema do drizzle. Falha aqui nao derruba o boot
    // e o corte falha aberto (ninguem e deslogado por engano). Ver server/sessionCutoff.ts.
    try {
      const { MIGRACAO_CORTE_DE_SESSAO } = await import('../sessionCutoff');
      await pool.query(MIGRACAO_CORTE_DE_SESSAO);
    } catch (err: any) {
      console.warn('[migrations] user_session_cutoffs skipped:', err?.message);
    }
    console.log('[migrations] ✅ Migrations applied successfully');
}

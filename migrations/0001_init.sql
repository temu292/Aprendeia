-- ProfesorIA SaaS - Esquema inicial para Cloudflare D1 (SQLite)
-- Ejecutar con:
--   npx wrangler d1 migrations apply profesoria-saas-db --local
--   npx wrangler d1 migrations apply profesoria-saas-db --remote

PRAGMA foreign_keys = ON;

-- 1. Catálogo configurable de planes (FREE, PREMIUM, PRO)
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY CHECK (id IN ('free', 'premium', 'pro')),
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 2. Asignación autoritativa de plan por usuario (nunca editable desde el cliente)
CREATE TABLE IF NOT EXISTS user_plans (
  uid TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL CHECK (plan_id IN ('free', 'premium', 'pro')),
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

-- 3. Estado actual de suscripciones gestionadas por pasarela (PayPal / Stripe)
CREATE TABLE IF NOT EXISTS subscriptions (
  uid TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('paypal', 'stripe')),
  plan_id TEXT NOT NULL CHECK (plan_id IN ('free', 'premium', 'pro')),
  status TEXT NOT NULL CHECK (status IN ('free', 'trialing', 'active', 'past_due', 'canceled')),
  provider_customer_id TEXT,
  provider_subscription_id TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  last_payment_failure_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_provider_sub
  ON subscriptions (provider, provider_subscription_id);

-- 4. Historial inmutable de pagos verificados
CREATE TABLE IF NOT EXISTS payments (
  event_id TEXT PRIMARY KEY,
  uid TEXT,
  provider TEXT NOT NULL CHECK (provider IN ('paypal', 'stripe')),
  raw_event_type TEXT NOT NULL,
  plan_id TEXT CHECK (plan_id IS NULL OR plan_id IN ('free', 'premium', 'pro')),
  amount_cents INTEGER,
  currency TEXT CHECK (currency IS NULL OR currency IN ('EUR', 'USD')),
  status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed', 'refunded')),
  provider_ref TEXT,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payments_uid_occurred
  ON payments (uid, occurred_at DESC);

-- 5. Registro de eventos webhook e idempotencia (evita procesar dos veces el mismo evento)
CREATE TABLE IF NOT EXISTS webhook_events (
  provider TEXT NOT NULL CHECK (provider IN ('paypal', 'stripe')),
  event_id TEXT NOT NULL,
  raw_event_type TEXT NOT NULL,
  normalized_type TEXT NOT NULL,
  uid TEXT,
  plan_id TEXT CHECK (plan_id IS NULL OR plan_id IN ('free', 'premium', 'pro')),
  status TEXT CHECK (status IS NULL OR status IN ('free', 'trialing', 'active', 'past_due', 'canceled')),
  payload_json TEXT,
  processed_at TEXT NOT NULL,
  PRIMARY KEY (provider, event_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_processed_at
  ON webhook_events (processed_at DESC);

-- 6. Registro de consumo de IA y control de cuotas mensuales
CREATE TABLE IF NOT EXISTS usage_logs (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  email TEXT,
  plan_id TEXT NOT NULL CHECK (plan_id IN ('free', 'premium', 'pro')),
  endpoint TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  token_source TEXT NOT NULL CHECK (token_source IN ('exact', 'estimated')),
  estimated_cost_eur REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('ok', 'error', 'blocked_quota')),
  duration_ms INTEGER NOT NULL DEFAULT 0,
  month_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_usage_logs_uid_month
  ON usage_logs (uid, month_key, status);

CREATE INDEX IF NOT EXISTS idx_usage_logs_month_created
  ON usage_logs (month_key, created_at DESC);

-- 7. Registro de errores técnicos del servidor (sin secretos)
CREATE TABLE IF NOT EXISTS server_error_logs (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  uid TEXT,
  plan_id TEXT CHECK (plan_id IS NULL OR plan_id IN ('free', 'premium', 'pro')),
  code TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_server_error_logs_created
  ON server_error_logs (created_at DESC);

-- 8. Ajustes generales de la plataforma (ej. tarifas estimadas por 1M de tokens)
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Semilla idempotente de planes base FREE, PREMIUM y PRO
INSERT OR IGNORE INTO plans (id, config_json, updated_at) VALUES (
  'free',
  '{"id":"free","nombre":"FREE","descripcion":"Empieza sin coste explorando cursos de demostración y las funciones esenciales del aula virtual.","precioMensualEur":0,"destacado":false,"activo":true,"limites":{"cursosMes":1,"maxCursosGuardados":2,"mensajesTutorMes":15,"evaluacionesMes":6,"auditoriasMes":0,"presentacionesMes":0,"entradasPortfolioVisibles":3},"caracteristicas":{"cursosPersonalizados":false,"cursosDemo":true,"evaluacionesAvanzadas":false,"portfolioCompleto":false,"auditoriaCursos":false,"exportacionCursos":false,"informesAdicionales":false}}',
  '2026-01-01T00:00:00.000Z'
);

INSERT OR IGNORE INTO plans (id, config_json, updated_at) VALUES (
  'premium',
  '{"id":"premium","nombre":"PREMIUM","descripcion":"Para estudiantes y emprendedores que crean cursos a medida, evalúan sus entregas y auditan la calidad.","precioMensualEur":14,"destacado":true,"activo":true,"limites":{"cursosMes":8,"maxCursosGuardados":15,"mensajesTutorMes":180,"evaluacionesMes":60,"auditoriasMes":8,"presentacionesMes":6,"entradasPortfolioVisibles":100},"caracteristicas":{"cursosPersonalizados":true,"cursosDemo":true,"evaluacionesAvanzadas":true,"portfolioCompleto":true,"auditoriaCursos":true,"exportacionCursos":false,"informesAdicionales":false}}',
  '2026-01-01T00:00:00.000Z'
);

INSERT OR IGNORE INTO plans (id, config_json, updated_at) VALUES (
  'pro',
  '{"id":"pro","nombre":"PRO","descripcion":"Máxima capacidad de creación, exportación completa de cursos e informes avanzados de progreso y calidad.","precioMensualEur":29,"destacado":false,"activo":true,"limites":{"cursosMes":30,"maxCursosGuardados":100,"mensajesTutorMes":1000,"evaluacionesMes":300,"auditoriasMes":40,"presentacionesMes":30,"entradasPortfolioVisibles":500},"caracteristicas":{"cursosPersonalizados":true,"cursosDemo":true,"evaluacionesAvanzadas":true,"portfolioCompleto":true,"auditoriaCursos":true,"exportacionCursos":true,"informesAdicionales":true}}',
  '2026-01-01T00:00:00.000Z'
);

INSERT OR IGNORE INTO app_settings (key, value_json, updated_at) VALUES (
  'cost_rates',
  '{"input":0.35,"output":2.5}',
  '2026-01-01T00:00:00.000Z'
);

-- ProfesorIA - Migración aditiva para publicación de cursos, control de acceso y exportaciones
-- NO altera ni elimina tablas existentes de 0001_init.sql.
-- Ejecutar con:
--   npx wrangler d1 migrations apply profesoria-saas-db --local
--   npx wrangler d1 migrations apply profesoria-saas-db --remote

CREATE TABLE IF NOT EXISTS published_courses (
  id TEXT PRIMARY KEY,
  owner_uid TEXT NOT NULL,
  owner_email TEXT,
  owner_name TEXT,
  titulo TEXT NOT NULL,
  subtitulo TEXT NOT NULL DEFAULT '',
  nivel TEXT NOT NULL DEFAULT '',
  duracion_estimada TEXT NOT NULL DEFAULT '',
  modalidad TEXT NOT NULL DEFAULT 'personal' CHECK (modalidad IN ('personal', 'propio', 'corporativo')),
  organizacion TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  access_mode TEXT NOT NULL DEFAULT 'private' CHECK (access_mode IN ('private', 'link', 'restricted')),
  allowed_emails_json TEXT NOT NULL DEFAULT '[]',
  course_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_published_courses_owner
  ON published_courses (owner_uid, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_published_courses_status_access
  ON published_courses (status, access_mode, updated_at DESC);

CREATE TABLE IF NOT EXISTS export_logs (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  email TEXT,
  plan_id TEXT NOT NULL CHECK (plan_id IN ('free', 'premium', 'pro')),
  course_id TEXT,
  course_title TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('pdf', 'docx', 'pptx', 'scorm')),
  status TEXT NOT NULL CHECK (status IN ('ok', 'blocked_plan', 'blocked_owner', 'error')),
  size_bytes INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_export_logs_uid_created
  ON export_logs (uid, created_at DESC);

-- Actualización aditiva e idempotente: alinear bandera exportacionCursos en PREMIUM
-- (PREMIUM permite PDF, DOCX y PPTX; PRO añade SCORM; FREE permanece sin exportaciones).
-- No se modifican precios ni límites numéricos.
UPDATE plans
SET config_json = json_set(config_json, '$.caracteristicas.exportacionCursos', json('true'))
WHERE id = 'premium'
  AND json_extract(config_json, '$.caracteristicas.exportacionCursos') = 0;

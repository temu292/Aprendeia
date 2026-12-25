import {
  DEFAULT_COST_RATES_EUR_PER_MILLION,
  DEFAULT_PLANS,
  PLAN_ORDER,
} from '../src/lib/saasDefaults.ts';
import type {
  AdminMetricsSnapshot,
  PlanConfig,
  PlanId,
  ServerErrorLogEntry,
  ServerPaymentView,
  ServerSubscriptionView,
  SubscriptionStatus,
  UsageCounters,
  UsageLogEntry,
} from '../src/types/saas.ts';
import type {
  D1Database,
  D1PreparedStatement,
  MeteredFeature,
  SupportedBillingProvider,
} from './types.ts';
const UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidUid(uid: unknown): uid is string {
  return typeof uid === 'string' && UID_REGEX.test(uid.trim());
}
export async function ensureFreeUserPlanInD1(
  db: D1Database,
  uid: string
): Promise<void> {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';

  if (!isValidUid(cleanUid)) {
    throw new Error('UID inválido.');
  }

  await db
    .prepare(
      `INSERT OR IGNORE INTO user_plans
         (uid, plan_id, updated_at, updated_by)
       VALUES (?, 'free', ?, 'system:initial-free')`
    )
    .bind(cleanUid, new Date().toISOString())
    .run();
}

export function getCurrentMonthKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function estimateTokensFromText(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 3.7));
}

export function extractGeminiUsage(
  interaction: unknown,
  fallbackInputText: string,
  fallbackOutputText: string
): { inputTokens: number; outputTokens: number; tokenSource: 'exact' | 'estimated' } {
  const obj = interaction as Record<string, unknown> | null;
  const usage =
    obj && typeof obj === 'object' ? (obj.usage as Record<string, unknown> | undefined) : undefined;
  const rawIn = usage?.input_tokens ?? usage?.prompt_token_count ?? usage?.promptTokenCount;
  const rawOut =
    usage?.output_tokens ?? usage?.candidates_token_count ?? usage?.candidatesTokenCount;

  if (typeof rawIn === 'number' && typeof rawOut === 'number' && rawIn >= 0 && rawOut >= 0) {
    return {
      inputTokens: Math.round(rawIn),
      outputTokens: Math.round(rawOut),
      tokenSource: 'exact',
    };
  }
  return {
    inputTokens: estimateTokensFromText(fallbackInputText),
    outputTokens: estimateTokensFromText(fallbackOutputText),
    tokenSource: 'estimated',
  };
}

function endpointToFeature(endpoint: string): MeteredFeature | null {
  if (endpoint.includes('/api/courses/generate')) return 'cursos';
  if (endpoint.includes('/api/tutor/chat')) return 'tutor';
  if (endpoint.includes('/api/activities/evaluate')) return 'evaluaciones';
  if (endpoint.includes('/api/courses/audit')) return 'auditorias';
  if (endpoint.includes('/api/projects/presentation')) return 'presentaciones';
  return null;
}

function sanitizePlanConfig(plan: PlanConfig): PlanConfig {
  return {
    id: plan.id,
    nombre: String(plan.nombre || DEFAULT_PLANS[plan.id].nombre).trim().slice(0, 60),
    descripcion: String(plan.descripcion || '').trim().slice(0, 280),
    precioMensualEur: Math.max(0, Math.min(9999, Number(plan.precioMensualEur) || 0)),
    destacado: Boolean(plan.destacado),
    activo: Boolean(plan.activo),
    limites: {
      cursosMes: Math.max(0, Math.min(10000, Math.round(Number(plan.limites?.cursosMes) || 0))),
      maxCursosGuardados: Math.max(
        0,
        Math.min(10000, Math.round(Number(plan.limites?.maxCursosGuardados) || 0))
      ),
      mensajesTutorMes: Math.max(
        0,
        Math.min(100000, Math.round(Number(plan.limites?.mensajesTutorMes) || 0))
      ),
      evaluacionesMes: Math.max(
        0,
        Math.min(100000, Math.round(Number(plan.limites?.evaluacionesMes) || 0))
      ),
      auditoriasMes: Math.max(
        0,
        Math.min(10000, Math.round(Number(plan.limites?.auditoriasMes) || 0))
      ),
      presentacionesMes: Math.max(
        0,
        Math.min(10000, Math.round(Number(plan.limites?.presentacionesMes) || 0))
      ),
      entradasPortfolioVisibles: Math.max(
        0,
        Math.min(10000, Math.round(Number(plan.limites?.entradasPortfolioVisibles) || 0))
      ),
    },
    caracteristicas: {
      cursosPersonalizados: Boolean(plan.caracteristicas?.cursosPersonalizados),
      cursosDemo: Boolean(plan.caracteristicas?.cursosDemo),
      evaluacionesAvanzadas: Boolean(plan.caracteristicas?.evaluacionesAvanzadas),
      portfolioCompleto: Boolean(plan.caracteristicas?.portfolioCompleto),
      auditoriaCursos: Boolean(plan.caracteristicas?.auditoriaCursos),
      exportacionCursos: Boolean(plan.caracteristicas?.exportacionCursos),
      informesAdicionales: Boolean(plan.caracteristicas?.informesAdicionales),
    },
    updatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Planes FREE, PREMIUM y PRO en D1
// ---------------------------------------------------------------------------
export async function getPlansFromD1(db: D1Database): Promise<Record<PlanId, PlanConfig>> {
  const out: Record<PlanId, PlanConfig> = {
    free: { ...DEFAULT_PLANS.free },
    premium: { ...DEFAULT_PLANS.premium },
    pro: { ...DEFAULT_PLANS.pro },
  };
  const { results } = await db
    .prepare('SELECT id, config_json, updated_at FROM plans')
    .all<{ id: PlanId; config_json: string; updated_at: string }>();

  for (const row of results) {
    if (!PLAN_ORDER.includes(row.id)) continue;
    try {
      const parsed = JSON.parse(row.config_json) as Partial<PlanConfig>;
      out[row.id] = {
        ...DEFAULT_PLANS[row.id],
        ...parsed,
        id: row.id,
        limites: {
          ...DEFAULT_PLANS[row.id].limites,
          ...(parsed.limites ?? {}),
        },
        caracteristicas: {
          ...DEFAULT_PLANS[row.id].caracteristicas,
          ...(parsed.caracteristicas ?? {}),
        },
        updatedAt: parsed.updatedAt ?? row.updated_at,
      };
    } catch {
      // Keep default plan if JSON is corrupted
    }
  }
  return out;
}

export async function updatePlanInD1(
  db: D1Database,
  plan: PlanConfig
): Promise<Record<PlanId, PlanConfig>> {
  if (!PLAN_ORDER.includes(plan.id)) {
    throw new Error('Identificador de plan inválido.');
  }
  const sanitized = sanitizePlanConfig(plan);
  await db
    .prepare(
      `INSERT INTO plans (id, config_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at`
    )
    .bind(sanitized.id, JSON.stringify(sanitized), sanitized.updatedAt)
    .run();
  return getPlansFromD1(db);
}

// ---------------------------------------------------------------------------
// Asignación autoritativa de plan por usuario en D1
// ---------------------------------------------------------------------------
export async function getUserPlanAssignmentsFromD1(
  db: D1Database
): Promise<Record<string, { planId: PlanId; updatedAt: string; updatedBy: string }>> {
  const { results } = await db
    .prepare('SELECT uid, plan_id, updated_at, updated_by FROM user_plans ORDER BY updated_at DESC LIMIT 500')
    .all<{ uid: string; plan_id: PlanId; updated_at: string; updated_by: string }>();

  const out: Record<string, { planId: PlanId; updatedAt: string; updatedBy: string }> = {};
  for (const row of results) {
    if (PLAN_ORDER.includes(row.plan_id)) {
      out[row.uid] = {
        planId: row.plan_id,
        updatedAt: row.updated_at,
        updatedBy: row.updated_by,
      };
    }
  }
  return out;
}

export async function getEffectivePlanFromD1(
  db: D1Database,
  uid: string,
  isAdmin: boolean
): Promise<PlanConfig> {
  const plans = await getPlansFromD1(db);
  if (isAdmin) return plans.pro;
  const row = await db
    .prepare('SELECT plan_id FROM user_plans WHERE uid = ?')
    .bind(uid)
    .first<{ plan_id: PlanId }>();
  if (row && PLAN_ORDER.includes(row.plan_id)) {
    return plans[row.plan_id] ?? DEFAULT_PLANS.free;
  }
  return plans.free ?? DEFAULT_PLANS.free;
}

export async function setAuthoritativeUserPlanInD1(
  db: D1Database,
  uid: string,
  planId: PlanId,
  updatedBy: string
): Promise<void> {
  if (!isValidUid(uid)) throw new Error('UID inválido.');
  if (!PLAN_ORDER.includes(planId)) throw new Error('Plan inválido.');
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO user_plans (uid, plan_id, updated_at, updated_by)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         plan_id = excluded.plan_id,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`
    )
    .bind(uid.trim(), planId, now, updatedBy.slice(0, 160))
    .run();
}

// ---------------------------------------------------------------------------
// Suscripciones, pagos e idempotencia de webhooks en D1
// ---------------------------------------------------------------------------
interface SubscriptionRow {
  uid: string;
  provider: SupportedBillingProvider;
  plan_id: PlanId;
  status: SubscriptionStatus;
  provider_customer_id: string | null;
  provider_subscription_id: string | null;
  cancel_at_period_end: number;
  last_payment_failure_at: string | null;
  updated_at: string;
}

interface PaymentRow {
  event_id: string;
  uid: string | null;
  provider: SupportedBillingProvider;
  raw_event_type: string;
  plan_id: PlanId | null;
  amount_cents: number | null;
  currency: 'EUR' | 'USD' | null;
  status: 'succeeded' | 'failed' | 'refunded';
  provider_ref: string | null;
  occurred_at: string;
}

function mapSubscriptionRow(row: SubscriptionRow): ServerSubscriptionView {
  return {
    uid: row.uid,
    provider: row.provider,
    planId: row.plan_id,
    status: row.status,
    providerCustomerId: row.provider_customer_id ?? undefined,
    providerSubscriptionId: row.provider_subscription_id ?? undefined,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    lastPaymentFailureAt: row.last_payment_failure_at ?? undefined,
    updatedAt: row.updated_at,
  };
}

function mapPaymentRow(row: PaymentRow): ServerPaymentView {
  return {
    eventId: row.event_id,
    uid: row.uid ?? undefined,
    provider: row.provider,
    rawEventType: row.raw_event_type,
    planId: row.plan_id ?? undefined,
    amountCents: row.amount_cents ?? undefined,
    currency: row.currency ?? undefined,
    status: row.status,
    providerRef: row.provider_ref ?? undefined,
    occurredAt: row.occurred_at,
  };
}

export async function findSubscriptionByUidOrProviderId(
  db: D1Database,
  provider: SupportedBillingProvider,
  uid?: string,
  providerSubscriptionId?: string
): Promise<ServerSubscriptionView | null> {
  if (uid && isValidUid(uid)) {
    const row = await db
      .prepare('SELECT * FROM subscriptions WHERE uid = ?')
      .bind(uid.trim())
      .first<SubscriptionRow>();
    if (row) return mapSubscriptionRow(row);
  }
  if (providerSubscriptionId) {
    const row = await db
      .prepare(
        'SELECT * FROM subscriptions WHERE provider = ? AND provider_subscription_id = ? LIMIT 1'
      )
      .bind(provider, providerSubscriptionId)
      .first<SubscriptionRow>();
    if (row) return mapSubscriptionRow(row);
  }
  return null;
}

export async function hasProcessedWebhookEventInD1(
  db: D1Database,
  provider: SupportedBillingProvider,
  eventId: string
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS found
       FROM webhook_events
       WHERE provider = ?
         AND event_id = ?
         AND processing_status = 'processed'`
    )
    .bind(provider, eventId)
    .first<{ found: number }>();

  return Boolean(row);
}
export function buildClaimWebhookEventStatement(
  db: D1Database,
  params: {
    provider: SupportedBillingProvider;
    eventId: string;
    rawEventType: string;
    normalizedType: string;
    uid?: string;
    planId?: PlanId;
    status?: SubscriptionStatus;
    payloadJson?: string;
  }
): D1PreparedStatement {
  const now = new Date().toISOString();

  return db
    .prepare(
      `INSERT OR IGNORE INTO webhook_events
         (provider, event_id, raw_event_type, normalized_type, uid, plan_id, status, payload_json, processed_at, processing_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'processing')`
    )
    .bind(
      params.provider,
      params.eventId,
      params.rawEventType,
      params.normalizedType,
      params.uid ?? null,
      params.planId ?? null,
      params.status ?? null,
      params.payloadJson ? params.payloadJson.slice(0, 16000) : null,
      now
    );
}
export async function claimWebhookEventInD1(
  db: D1Database,
  params: {
    provider: SupportedBillingProvider;
    eventId: string;
    rawEventType: string;
    normalizedType: string;
    uid?: string;
    planId?: PlanId;
    status?: SubscriptionStatus;
    payloadJson?: string;
  }
): Promise<boolean> {
  const now = new Date().toISOString();
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO webhook_events
         (provider, event_id, raw_event_type, normalized_type, uid, plan_id, status, payload_json, processed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      params.provider,
      params.eventId,
      params.rawEventType,
      params.normalizedType,
      params.uid ?? null,
      params.planId ?? null,
      params.status ?? null,
      params.payloadJson ? params.payloadJson.slice(0, 16000) : null,
      now
    )
    .run();
  return (res.meta?.changes ?? 0) > 0;
}
export function buildUpsertSubscriptionStatement(
  db: D1Database,
  sub: ServerSubscriptionView
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO subscriptions
         (uid, provider, plan_id, status, provider_customer_id, provider_subscription_id, cancel_at_period_end, last_payment_failure_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         provider = excluded.provider,
         plan_id = excluded.plan_id,
         status = excluded.status,
         provider_customer_id = COALESCE(excluded.provider_customer_id, subscriptions.provider_customer_id),
         provider_subscription_id = COALESCE(excluded.provider_subscription_id, subscriptions.provider_subscription_id),
         cancel_at_period_end = excluded.cancel_at_period_end,
         last_payment_failure_at = COALESCE(excluded.last_payment_failure_at, subscriptions.last_payment_failure_at),
         updated_at = excluded.updated_at`
    )
    .bind(
      sub.uid,
      sub.provider,
      sub.planId,
      sub.status,
      sub.providerCustomerId ?? null,
      sub.providerSubscriptionId ?? null,
      sub.cancelAtPeriodEnd ? 1 : 0,
      sub.lastPaymentFailureAt ?? null,
      sub.updatedAt
    );
}
export async function upsertSubscriptionInD1(
  db: D1Database,
  sub: ServerSubscriptionView
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO subscriptions
         (uid, provider, plan_id, status, provider_customer_id, provider_subscription_id, cancel_at_period_end, last_payment_failure_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         provider = excluded.provider,
         plan_id = excluded.plan_id,
         status = excluded.status,
         provider_customer_id = COALESCE(excluded.provider_customer_id, subscriptions.provider_customer_id),
         provider_subscription_id = COALESCE(excluded.provider_subscription_id, subscriptions.provider_subscription_id),
         cancel_at_period_end = excluded.cancel_at_period_end,
         last_payment_failure_at = COALESCE(excluded.last_payment_failure_at, subscriptions.last_payment_failure_at),
         updated_at = excluded.updated_at`
    )
    .bind(
      sub.uid,
      sub.provider,
      sub.planId,
      sub.status,
      sub.providerCustomerId ?? null,
      sub.providerSubscriptionId ?? null,
      sub.cancelAtPeriodEnd ? 1 : 0,
      sub.lastPaymentFailureAt ?? null,
      sub.updatedAt
    )
    .run();
}
export function buildInsertPaymentStatement(
  db: D1Database,
  payment: ServerPaymentView
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR IGNORE INTO payments
         (event_id, uid, provider, raw_event_type, plan_id, amount_cents, currency, status, provider_ref, occurred_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      payment.eventId,
      payment.uid ?? null,
      payment.provider,
      payment.rawEventType,
      payment.planId ?? null,
      typeof payment.amountCents === 'number' ? payment.amountCents : null,
      payment.currency ?? null,
      payment.status,
      payment.providerRef ?? null,
      payment.occurredAt,
      new Date().toISOString()
    );
}
export function buildInsertPaymentStatement(
  db: D1Database,
  payment: ServerPaymentView
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR IGNORE INTO payments
         (event_id, uid, provider, raw_event_type, plan_id, amount_cents, currency, status, provider_ref, occurred_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      payment.eventId,
      payment.uid ?? null,
      payment.provider,
      payment.rawEventType,
      payment.planId ?? null,
      typeof payment.amountCents === 'number' ? payment.amountCents : null,
      payment.currency ?? null,
      payment.status,
      payment.providerRef ?? null,
      payment.occurredAt,
      new Date().toISOString()
    );
}
export async function insertPaymentInD1(
  db: D1Database,
  payment: ServerPaymentView
): Promise<void> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO payments
         (event_id, uid, provider, raw_event_type, plan_id, amount_cents, currency, status, provider_ref, occurred_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      payment.eventId,
      payment.uid ?? null,
      payment.provider,
      payment.rawEventType,
      payment.planId ?? null,
      typeof payment.amountCents === 'number' ? payment.amountCents : null,
      payment.currency ?? null,
      payment.status,
      payment.providerRef ?? null,
      payment.occurredAt,
      new Date().toISOString()
    )
    .run();
}

export async function getUserBillingFromD1(
  db: D1Database,
  uid: string
): Promise<{ subscription: ServerSubscriptionView | null; payments: ServerPaymentView[] }> {
  if (!isValidUid(uid)) {
    return { subscription: null, payments: [] };
  }
  const cleanUid = uid.trim();
  const subRow = await db
    .prepare('SELECT * FROM subscriptions WHERE uid = ?')
    .bind(cleanUid)
    .first<SubscriptionRow>();
  const { results: paymentRows } = await db
    .prepare('SELECT * FROM payments WHERE uid = ? ORDER BY occurred_at DESC LIMIT 100')
    .bind(cleanUid)
    .all<PaymentRow>();
  return {
    subscription: subRow && subRow.uid === cleanUid ? mapSubscriptionRow(subRow) : null,
    payments: paymentRows.filter((p) => p.uid === cleanUid).map(mapPaymentRow),
  };
}

export async function getBillingOverviewFromD1(db: D1Database) {
  const [subCountRow, payCountRow, evtCountRow, subRows, payRows, evtRows] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS count FROM subscriptions').first<{ count: number }>(),
    db.prepare('SELECT COUNT(*) AS count FROM payments').first<{ count: number }>(),
    db.prepare('SELECT COUNT(*) AS count FROM webhook_events').first<{ count: number }>(),
    db
      .prepare('SELECT * FROM subscriptions ORDER BY updated_at DESC LIMIT 100')
      .all<SubscriptionRow>(),
    db.prepare('SELECT * FROM payments ORDER BY occurred_at DESC LIMIT 20').all<PaymentRow>(),
    db
      .prepare(
        'SELECT provider, event_id, raw_event_type, normalized_type, uid, plan_id, status, processed_at FROM webhook_events ORDER BY processed_at DESC LIMIT 20'
      )
      .all<{
        provider: SupportedBillingProvider;
        event_id: string;
        raw_event_type: string;
        normalized_type: string;
        uid: string | null;
        plan_id: PlanId | null;
        status: SubscriptionStatus | null;
        processed_at: string;
      }>(),
  ]);

  return {
    subscriptionsCount: Number(subCountRow?.count ?? 0),
    paymentsCount: Number(payCountRow?.count ?? 0),
    processedEventsCount: Number(evtCountRow?.count ?? 0),
    subscriptions: subRows.results.map(mapSubscriptionRow),
    recentPayments: payRows.results.map(mapPaymentRow),
    recentEvents: evtRows.results.map((e) => ({
      provider: e.provider,
      eventId: e.event_id,
      rawEventType: e.raw_event_type,
      normalizedType: e.normalized_type,
      uid: e.uid ?? undefined,
      planId: e.plan_id ?? undefined,
      status: e.status ?? undefined,
      processedAt: e.processed_at,
    })),
  };
}

// ---------------------------------------------------------------------------
// Tarifas, consumo mensual, cuotas y registro de errores en D1
// ---------------------------------------------------------------------------
export async function getCostRatesFromD1(
  db: D1Database
): Promise<{ input: number; output: number }> {
  const row = await db
    .prepare('SELECT value_json FROM app_settings WHERE key = ?')
    .bind('cost_rates')
    .first<{ value_json: string }>();
  if (!row) return { ...DEFAULT_COST_RATES_EUR_PER_MILLION };
  try {
    const parsed = JSON.parse(row.value_json) as { input?: number; output?: number };
    return {
      input:
        typeof parsed.input === 'number' && parsed.input >= 0
          ? parsed.input
          : DEFAULT_COST_RATES_EUR_PER_MILLION.input,
      output:
        typeof parsed.output === 'number' && parsed.output >= 0
          ? parsed.output
          : DEFAULT_COST_RATES_EUR_PER_MILLION.output,
    };
  } catch {
    return { ...DEFAULT_COST_RATES_EUR_PER_MILLION };
  }
}

export async function updateCostRatesInD1(
  db: D1Database,
  rates: { input?: number; output?: number }
): Promise<{ input: number; output: number }> {
  const current = await getCostRatesFromD1(db);
  const next = {
    input:
      typeof rates.input === 'number' && rates.input >= 0 && rates.input <= 100
        ? rates.input
        : current.input,
    output:
      typeof rates.output === 'number' && rates.output >= 0 && rates.output <= 500
        ? rates.output
        : current.output,
  };
  await db
    .prepare(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES ('cost_rates', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    )
    .bind(JSON.stringify(next), new Date().toISOString())
    .run();
  return next;
}

export async function recordUsageLogInD1(
  db: D1Database,
  params: {
    uid: string;
    email?: string;
    planId: PlanId;
    endpoint: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    tokenSource: 'exact' | 'estimated';
    status: 'ok' | 'error' | 'blocked_quota';
    durationMs: number;
  }
): Promise<void> {
  const rates = await getCostRatesFromD1(db);
  const cost =
    params.status === 'blocked_quota'
      ? 0
      : Math.round(
          ((params.inputTokens / 1_000_000) * rates.input +
            (params.outputTokens / 1_000_000) * rates.output) *
            1_000_000
        ) / 1_000_000;
  const now = new Date();
  const id = `u_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`;
  await db
    .prepare(
      `INSERT INTO usage_logs
         (id, uid, email, plan_id, endpoint, model, input_tokens, output_tokens, token_source, estimated_cost_eur, status, duration_ms, month_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      params.uid,
      params.email ?? null,
      params.planId,
      params.endpoint,
      params.model,
      params.inputTokens,
      params.outputTokens,
      params.tokenSource,
      cost,
      params.status,
      Math.max(0, Math.round(params.durationMs)),
      getCurrentMonthKey(now),
      now.toISOString()
    )
    .run();
}

export async function recordServerErrorInD1(
  db: D1Database,
  params: {
    endpoint: string;
    uid?: string;
    planId?: PlanId;
    code: string;
    message: string;
  }
): Promise<void> {
  const cleanMsg = String(params.message || 'Error interno')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED]')
    .slice(0, 320);
  const now = new Date();
  const id = `e_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`;
  await db
    .prepare(
      `INSERT INTO server_error_logs (id, endpoint, uid, plan_id, code, message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      params.endpoint.slice(0, 120),
      params.uid ?? null,
      params.planId ?? null,
      String(params.code || 'ERROR').slice(0, 60),
      cleanMsg,
      now.toISOString()
    )
    .run();
}

export async function getUserMonthlyCountersFromD1(
  db: D1Database,
  uid: string,
  monthKey = getCurrentMonthKey()
): Promise<UsageCounters> {
  const { results } = await db
    .prepare(
      `SELECT endpoint, input_tokens, output_tokens, token_source, estimated_cost_eur
       FROM usage_logs
       WHERE uid = ? AND month_key = ? AND status = 'ok'`
    )
    .bind(uid, monthKey)
    .all<{
      endpoint: string;
      input_tokens: number;
      output_tokens: number;
      token_source: 'exact' | 'estimated';
      estimated_cost_eur: number;
    }>();

  const counters: UsageCounters = {
    cursos: 0,
    tutor: 0,
    evaluaciones: 0,
    auditorias: 0,
    presentaciones: 0,
    totalTokensInput: 0,
    totalTokensOutput: 0,
    totalCostEur: 0,
    exactCalls: 0,
    estimatedCalls: 0,
  };

  for (const row of results) {
    const feat = endpointToFeature(row.endpoint);
    if (feat) counters[feat] += 1;
    counters.totalTokensInput += Number(row.input_tokens || 0);
    counters.totalTokensOutput += Number(row.output_tokens || 0);
    counters.totalCostEur += Number(row.estimated_cost_eur || 0);
    if (row.token_source === 'exact') counters.exactCalls += 1;
    else counters.estimatedCalls += 1;
  }

  counters.totalCostEur = Math.round(counters.totalCostEur * 1_000_000) / 1_000_000;
  return counters;
}

export async function checkMonthlyQuotaInD1(
  db: D1Database,
  params: { uid: string; plan: PlanConfig; feature: MeteredFeature }
): Promise<{ allowed: boolean; used: number; limit: number; reason?: string }> {
  const counters = await getUserMonthlyCountersFromD1(db, params.uid);
  const featureMap: Record<MeteredFeature, { used: number; limit: number; label: string }> = {
    cursos: {
      used: counters.cursos,
      limit: params.plan.limites.cursosMes,
      label: 'cursos personalizados',
    },
    tutor: {
      used: counters.tutor,
      limit: params.plan.limites.mensajesTutorMes,
      label: 'mensajes al tutor',
    },
    evaluaciones: {
      used: counters.evaluaciones,
      limit: params.plan.limites.evaluacionesMes,
      label: 'evaluaciones con rúbrica',
    },
    auditorias: {
      used: counters.auditorias,
      limit: params.plan.limites.auditoriasMes,
      label: 'auditorías de curso',
    },
    presentaciones: {
      used: counters.presentaciones,
      limit: params.plan.limites.presentacionesMes,
      label: 'presentaciones finales',
    },
  };

  const entry = featureMap[params.feature];
  if (entry.limit <= 0) {
    return {
      allowed: false,
      used: entry.used,
      limit: entry.limit,
      reason: `Tu plan ${params.plan.nombre} no incluye ${entry.label}. Actualiza tu plan para habilitar esta función.`,
    };
  }
  if (entry.used >= entry.limit) {
    return {
      allowed: false,
      used: entry.used,
      limit: entry.limit,
      reason: `Has alcanzado el límite mensual de ${entry.limit} ${entry.label} en tu plan ${params.plan.nombre}.`,
    };
  }
  return { allowed: true, used: entry.used, limit: entry.limit };
}

export async function getAdminMetricsFromD1(
  db: D1Database,
  plans: Record<PlanId, PlanConfig>,
  monthKey = getCurrentMonthKey()
): Promise<AdminMetricsSnapshot> {
  const [rates, logsRes, errorsRes] = await Promise.all([
    getCostRatesFromD1(db),
    db
      .prepare('SELECT * FROM usage_logs WHERE month_key = ? ORDER BY created_at DESC LIMIT 5000')
      .bind(monthKey)
      .all<{
        id: string;
        uid: string;
        email: string | null;
        plan_id: PlanId;
        endpoint: string;
        model: string;
        input_tokens: number;
        output_tokens: number;
        token_source: 'exact' | 'estimated';
        estimated_cost_eur: number;
        status: 'ok' | 'error' | 'blocked_quota';
        duration_ms: number;
        created_at: string;
      }>(),
    db
      .prepare('SELECT * FROM server_error_logs ORDER BY created_at DESC LIMIT 60')
      .all<{
        id: string;
        endpoint: string;
        uid: string | null;
        plan_id: PlanId | null;
        code: string;
        message: string;
        created_at: string;
      }>(),
  ]);

  const byPlanUsers: Record<PlanId, Set<string>> = {
    free: new Set(),
    premium: new Set(),
    pro: new Set(),
  };
  const byPlan: AdminMetricsSnapshot['byPlan'] = {
    free: { calls: 0, users: 0, estimatedCostEur: 0, referenceRevenueEur: 0, estimatedMarginEur: 0 },
    premium: {
      calls: 0,
      users: 0,
      estimatedCostEur: 0,
      referenceRevenueEur: 0,
      estimatedMarginEur: 0,
    },
    pro: { calls: 0, users: 0, estimatedCostEur: 0, referenceRevenueEur: 0, estimatedMarginEur: 0 },
  };
  const userMap = new Map<string, AdminMetricsSnapshot['byUser'][number]>();

  let totalCalls = 0;
  let blockedCalls = 0;
  let errorCalls = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalEstimatedCostEur = 0;
  let exactCalls = 0;
  let estimatedCalls = 0;

  const recentLogs: UsageLogEntry[] = logsRes.results.slice(0, 60).map((r) => ({
    id: r.id,
    uid: r.uid,
    email: r.email ?? undefined,
    planId: r.plan_id,
    endpoint: r.endpoint,
    model: r.model,
    inputTokens: Number(r.input_tokens || 0),
    outputTokens: Number(r.output_tokens || 0),
    tokenSource: r.token_source,
    estimatedCostEur: Number(r.estimated_cost_eur || 0),
    status: r.status,
    durationMs: Number(r.duration_ms || 0),
    createdAt: r.created_at,
  }));

  for (const log of logsRes.results) {
    totalCalls += 1;
    if (log.status === 'blocked_quota') blockedCalls += 1;
    if (log.status === 'error') errorCalls += 1;
    totalInputTokens += Number(log.input_tokens || 0);
    totalOutputTokens += Number(log.output_tokens || 0);
    totalEstimatedCostEur += Number(log.estimated_cost_eur || 0);
    if (log.token_source === 'exact') exactCalls += 1;
    else estimatedCalls += 1;

    const pId = PLAN_ORDER.includes(log.plan_id) ? log.plan_id : 'free';
    byPlan[pId].calls += 1;
    byPlan[pId].estimatedCostEur += Number(log.estimated_cost_eur || 0);
    byPlanUsers[pId].add(log.uid);

    const existing = userMap.get(log.uid) ?? {
      uid: log.uid,
      email: log.email ?? undefined,
      planId: pId,
      calls: 0,
      cursos: 0,
      tutor: 0,
      evaluaciones: 0,
      auditorias: 0,
      presentaciones: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostEur: 0,
    };
    existing.calls += 1;
    existing.planId = pId;
    if (log.email) existing.email = log.email;
    existing.inputTokens += Number(log.input_tokens || 0);
    existing.outputTokens += Number(log.output_tokens || 0);
    existing.estimatedCostEur += Number(log.estimated_cost_eur || 0);
    if (log.status === 'ok') {
      const feat = endpointToFeature(log.endpoint);
      if (feat) existing[feat] += 1;
    }
    userMap.set(log.uid, existing);
  }

  for (const id of PLAN_ORDER) {
    const usersCount = byPlanUsers[id].size;
    const rev = usersCount * (plans[id]?.precioMensualEur ?? 0);
    const cost = Math.round(byPlan[id].estimatedCostEur * 1_000_000) / 1_000_000;
    byPlan[id].users = usersCount;
    byPlan[id].estimatedCostEur = cost;
    byPlan[id].referenceRevenueEur = rev;
    byPlan[id].estimatedMarginEur = Math.round((rev - cost) * 100) / 100;
  }

  const recentErrors: ServerErrorLogEntry[] = errorsRes.results.map((e) => ({
    id: e.id,
    endpoint: e.endpoint,
    uid: e.uid ?? undefined,
    planId: e.plan_id ?? undefined,
    code: e.code,
    message: e.message,
    createdAt: e.created_at,
  }));

  return {
    monthKey,
    totalCalls,
    blockedCalls,
    errorCalls,
    totalInputTokens,
    totalOutputTokens,
    totalEstimatedCostEur: Math.round(totalEstimatedCostEur * 1_000_000) / 1_000_000,
    exactCalls,
    estimatedCalls,
    costRatesEurPerMillion: rates,
    byPlan,
    byUser: Array.from(userMap.values())
      .map((u) => ({
        ...u,
        estimatedCostEur: Math.round(u.estimatedCostEur * 1_000_000) / 1_000_000,
      }))
      .sort((a, b) => b.estimatedCostEur - a.estimatedCostEur),
    recentLogs,
    recentErrors,
  };
}

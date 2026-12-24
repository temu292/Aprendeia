import type {
  BillingStatusInfo,
  PlanId,
  SubscriptionStatus,
} from '../src/types/saas.ts';
import {
  claimWebhookEventInD1,
  findSubscriptionByUidOrProviderId,
  getBillingOverviewFromD1,
  insertPaymentInD1,
  isValidUid,
  setAuthoritativeUserPlanInD1,
  upsertSubscriptionInD1,
} from './db.ts';
import type { Env, SupportedBillingProvider } from './types.ts';

export interface WebhookHeaders {
  stripeSignature?: string | null;
  paypalTransmissionId?: string | null;
  paypalTransmissionTime?: string | null;
  paypalCertUrl?: string | null;
  paypalAuthAlgo?: string | null;
  paypalTransmissionSig?: string | null;
}

export interface NormalizedWebhookEvent {
  provider: SupportedBillingProvider;
  eventId: string;
  rawEventType: string;
  type:
    | 'subscription.activated'
    | 'subscription.renewed'
    | 'subscription.updated'
    | 'subscription.canceled'
    | 'payment.succeeded'
    | 'payment.failed'
    | 'payment.refunded';
  uid?: string;
  planId?: PlanId;
  status?: SubscriptionStatus;
  cancelAtPeriodEnd?: boolean;
  providerCustomerId?: string;
  providerSubscriptionId?: string;
  providerRef?: string;
  amountCents?: number;
  currency?: 'EUR' | 'USD';
  occurredAt: string;
}

function getPayPalApiBaseUrl(env: Env): string {
  return (env.PAYPAL_ENV || 'sandbox').toLowerCase() === 'live'
    ? 'https://api-m.paypal.com'
    : 'https://api-m.sandbox.paypal.com';
}

export function isTrustedPayPalCertUrl(certUrl: string): boolean {
  try {
    const parsed = new URL(certUrl);
    if (parsed.protocol !== 'https:') return false;
    return parsed.hostname === 'api.paypal.com' || parsed.hostname === 'api.sandbox.paypal.com';
  } catch {
    return false;
  }
}

export function isPayPalConfigured(env: Env): boolean {
  return Boolean(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET && env.PAYPAL_WEBHOOK_ID);
}

export function isStripeConfigured(env: Env): boolean {
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
}

function resolvePlanIdFromPayPalPlan(paypalPlanId: unknown, env: Env): PlanId | undefined {
  if (typeof paypalPlanId !== 'string' || !paypalPlanId.trim()) return undefined;
  const clean = paypalPlanId.trim();
  if (env.PAYPAL_PLAN_ID_PRO && clean === env.PAYPAL_PLAN_ID_PRO.trim()) return 'pro';
  if (env.PAYPAL_PLAN_ID_PREMIUM && clean === env.PAYPAL_PLAN_ID_PREMIUM.trim()) return 'premium';
  return undefined;
}

function parseAmountCents(amountObj: unknown): { amountCents?: number; currency?: 'EUR' | 'USD' } {
  if (!amountObj || typeof amountObj !== 'object') return {};
  const rec = amountObj as Record<string, unknown>;
  const rawVal = rec.total ?? rec.value;
  const num = typeof rawVal === 'string' || typeof rawVal === 'number' ? Number(rawVal) : NaN;
  const amountCents = Number.isFinite(num) && num >= 0 ? Math.round(num * 100) : undefined;
  const rawCurr = String(rec.currency ?? rec.currency_code ?? '').toUpperCase();
  const currency = rawCurr === 'EUR' || rawCurr === 'USD' ? rawCurr : undefined;
  return { amountCents, currency };
}

function toBase64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

async function timingSafeHexCompare(a: string, b: string): Promise<boolean> {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function fetchPayPalAccessToken(env: Env): Promise<string | null> {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET) return null;
  const baseUrl = getPayPalApiBaseUrl(env);
  const credentials = toBase64(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const resp = await fetch(`${baseUrl}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { access_token?: string };
    return typeof data.access_token === 'string' && data.access_token.length > 0
      ? data.access_token
      : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyPayPalWebhookSignature(
  rawBody: string,
  headers: WebhookHeaders,
  env: Env
): Promise<boolean> {
  const webhookId = env.PAYPAL_WEBHOOK_ID;
  if (
    !webhookId ||
    !headers.paypalTransmissionId ||
    !headers.paypalTransmissionTime ||
    !headers.paypalCertUrl ||
    !headers.paypalAuthAlgo ||
    !headers.paypalTransmissionSig
  ) {
    return false;
  }

  if (!isTrustedPayPalCertUrl(headers.paypalCertUrl)) {
    return false;
  }

  let webhookEvent: unknown;
  try {
    webhookEvent = JSON.parse(rawBody);
  } catch {
    return false;
  }
  if (!webhookEvent || typeof webhookEvent !== 'object') {
    return false;
  }

  const accessToken = await fetchPayPalAccessToken(env);
  if (!accessToken) return false;

  const baseUrl = getPayPalApiBaseUrl(env);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const resp = await fetch(`${baseUrl}/v1/notifications/verify-webhook-signature`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        auth_algo: headers.paypalAuthAlgo,
        cert_url: headers.paypalCertUrl,
        transmission_id: headers.paypalTransmissionId,
        transmission_sig: headers.paypalTransmissionSig,
        transmission_time: headers.paypalTransmissionTime,
        webhook_id: webhookId,
        webhook_event: webhookEvent,
      }),
      signal: controller.signal,
    });
    if (!resp.ok) return false;
    const data = (await resp.json()) as { verification_status?: string };
    return data.verification_status === 'SUCCESS';
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  env: Env
): Promise<boolean> {
  const secret = env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !signatureHeader) return false;
  const parts = Object.fromEntries(
    signatureHeader.split(',').map((item) => {
      const idx = item.indexOf('=');
      return [item.slice(0, idx).trim(), item.slice(idx + 1).trim()];
    })
  );
  if (!parts.t || !parts.v1) return false;
  const timestampAge = Math.abs(Math.floor(Date.now() / 1000) - Number(parts.t));
  if (!Number.isFinite(timestampAge) || timestampAge > 300) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${parts.t}.${rawBody}`)
  );
  const expected = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return timingSafeHexCompare(expected, parts.v1.toLowerCase());
}

export function parsePayPalWebhookEvent(
  rawBody: string,
  env: Env
): NormalizedWebhookEvent | null {
  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== 'object') return null;
    payload = parsed as Record<string, unknown>;
  } catch {
    return null;
  }

  const eventId = typeof payload.id === 'string' ? payload.id.trim() : '';
  const rawEventType = typeof payload.event_type === 'string' ? payload.event_type.trim() : '';
  const resource =
    payload.resource && typeof payload.resource === 'object'
      ? (payload.resource as Record<string, unknown>)
      : {};
  if (!eventId || !rawEventType) return null;

  const occurredAt =
    typeof payload.create_time === 'string' && payload.create_time
      ? payload.create_time
      : new Date().toISOString();

  const rawUid = typeof resource.custom_id === 'string' ? resource.custom_id.trim() : undefined;
  const uid = rawUid && isValidUid(rawUid) ? rawUid : undefined;

  const planId = resolvePlanIdFromPayPalPlan(resource.plan_id, env);
  const providerSubscriptionId =
    typeof resource.billing_agreement_id === 'string'
      ? resource.billing_agreement_id
      : typeof resource.id === 'string' && rawEventType.startsWith('BILLING.SUBSCRIPTION.')
      ? resource.id
      : undefined;
  const providerRef = typeof resource.id === 'string' ? resource.id : undefined;
  const subscriber =
    resource.subscriber && typeof resource.subscriber === 'object'
      ? (resource.subscriber as Record<string, unknown>)
      : undefined;
  const providerCustomerId =
    subscriber && typeof subscriber.payer_id === 'string' ? subscriber.payer_id : undefined;
  const { amountCents, currency } = parseAmountCents(resource.amount);

  switch (rawEventType) {
    case 'BILLING.SUBSCRIPTION.ACTIVATED':
    case 'BILLING.SUBSCRIPTION.RE-ACTIVATED':
      return {
        provider: 'paypal',
        eventId,
        rawEventType,
        type: 'subscription.activated',
        uid,
        planId,
        status: 'active',
        cancelAtPeriodEnd: false,
        providerCustomerId,
        providerSubscriptionId,
        providerRef,
        occurredAt,
      };
    case 'BILLING.SUBSCRIPTION.UPDATED': {
      const s = String(resource.status ?? '').toUpperCase();
      const status: SubscriptionStatus =
        s === 'ACTIVE'
          ? 'active'
          : s === 'SUSPENDED'
          ? 'past_due'
          : s === 'CANCELLED' || s === 'EXPIRED'
          ? 'canceled'
          : 'active';
      return {
        provider: 'paypal',
        eventId,
        rawEventType,
        type: 'subscription.updated',
        uid,
        planId,
        status,
        cancelAtPeriodEnd: s === 'CANCELLED',
        providerCustomerId,
        providerSubscriptionId,
        providerRef,
        occurredAt,
      };
    }
    case 'BILLING.SUBSCRIPTION.CANCELLED':
    case 'BILLING.SUBSCRIPTION.EXPIRED':
      return {
        provider: 'paypal',
        eventId,
        rawEventType,
        type: 'subscription.canceled',
        uid,
        planId: 'free',
        status: 'canceled',
        cancelAtPeriodEnd: rawEventType === 'BILLING.SUBSCRIPTION.CANCELLED',
        providerCustomerId,
        providerSubscriptionId,
        providerRef,
        occurredAt,
      };
    case 'BILLING.SUBSCRIPTION.SUSPENDED':
    case 'BILLING.SUBSCRIPTION.PAYMENT.FAILED':
      return {
        provider: 'paypal',
        eventId,
        rawEventType,
        type: 'payment.failed',
        uid,
        status: 'past_due',
        providerCustomerId,
        providerSubscriptionId,
        providerRef,
        occurredAt,
      };
    case 'PAYMENT.SALE.COMPLETED':
      return {
        provider: 'paypal',
        eventId,
        rawEventType,
        type: 'payment.succeeded',
        uid,
        planId,
        status: 'active',
        providerSubscriptionId,
        providerRef,
        amountCents,
        currency,
        occurredAt,
      };
    case 'PAYMENT.SALE.DENIED':
      return {
        provider: 'paypal',
        eventId,
        rawEventType,
        type: 'payment.failed',
        uid,
        status: 'past_due',
        providerSubscriptionId,
        providerRef,
        amountCents,
        currency,
        occurredAt,
      };
    case 'PAYMENT.SALE.REFUNDED':
    case 'PAYMENT.SALE.REVERSED':
      return {
        provider: 'paypal',
        eventId,
        rawEventType,
        type: 'payment.refunded',
        uid,
        planId: 'free',
        status: 'canceled',
        providerSubscriptionId,
        providerRef,
        amountCents,
        currency,
        occurredAt,
      };
    default:
      return null;
  }
}

export async function processVerifiedWebhookD1(
  env: Env,
  rawEvent: NormalizedWebhookEvent,
  rawBody: string
): Promise<{ duplicate: boolean; event: NormalizedWebhookEvent }> {
  // Resolve uid / planId from existing D1 subscription when recurring event omits custom_id/plan_id
  const matched =
    !rawEvent.uid || !rawEvent.planId
      ? await findSubscriptionByUidOrProviderId(
          env.DB,
          rawEvent.provider,
          rawEvent.uid,
          rawEvent.providerSubscriptionId
        )
      : null;

  const event: NormalizedWebhookEvent = matched
    ? {
        ...rawEvent,
        uid: rawEvent.uid ?? matched.uid,
        planId:
          rawEvent.planId ??
          (rawEvent.type === 'subscription.canceled' || rawEvent.type === 'payment.refunded'
            ? 'free'
            : matched.planId),
      }
    : rawEvent;

  // Atomic DB-level idempotency via PRIMARY KEY (provider, event_id)
  const claimed = await claimWebhookEventInD1(env.DB, {
    provider: event.provider,
    eventId: event.eventId,
    rawEventType: event.rawEventType,
    normalizedType: event.type,
    uid: event.uid,
    planId: event.planId,
    status: event.status,
    payloadJson: rawBody,
  });

  if (!claimed) {
    return { duplicate: true, event };
  }

  // Persist subscription state if we have a valid uid and status
  if (event.uid && event.status) {
    const prev = matched?.uid === event.uid
      ? matched
      : await findSubscriptionByUidOrProviderId(env.DB, event.provider, event.uid);

    await upsertSubscriptionInD1(env.DB, {
      uid: event.uid,
      provider: event.provider,
      planId: event.planId ?? prev?.planId ?? 'free',
      status: event.status,
      providerCustomerId: event.providerCustomerId ?? prev?.providerCustomerId,
      providerSubscriptionId: event.providerSubscriptionId ?? prev?.providerSubscriptionId,
      cancelAtPeriodEnd:
        typeof event.cancelAtPeriodEnd === 'boolean'
          ? event.cancelAtPeriodEnd
          : prev?.cancelAtPeriodEnd ?? false,
      lastPaymentFailureAt:
        event.type === 'payment.failed' ? event.occurredAt : prev?.lastPaymentFailureAt,
      updatedAt: new Date().toISOString(),
    });
  }

  // Persist payment history record for payment events
  if (
    event.type === 'payment.succeeded' ||
    event.type === 'payment.failed' ||
    event.type === 'payment.refunded'
  ) {
    const paymentStatus: 'succeeded' | 'failed' | 'refunded' =
      event.type === 'payment.succeeded'
        ? 'succeeded'
        : event.type === 'payment.refunded'
        ? 'refunded'
        : 'failed';

    await insertPaymentInD1(env.DB, {
      eventId: event.eventId,
      uid: event.uid,
      provider: event.provider,
      rawEventType: event.rawEventType,
      planId: event.planId,
      amountCents: event.amountCents,
      currency: event.currency,
      status: paymentStatus,
      providerRef: event.providerRef,
      occurredAt: event.occurredAt,
    });
  }

  // Update authoritative user plan ONLY when planId is explicitly mapped (unknown plan_id stays undefined!)
  if (
    event.uid &&
    event.planId &&
    (event.type === 'subscription.activated' ||
      event.type === 'subscription.canceled' ||
      event.type === 'payment.refunded' ||
      (event.type === 'subscription.updated' && event.status === 'active') ||
      (event.type === 'payment.succeeded' && event.planId !== 'free'))
  ) {
    await setAuthoritativeUserPlanInD1(
      env.DB,
      event.uid,
      event.planId,
      `${event.provider}-webhook:${event.eventId}`
    );
  }

  return { duplicate: false, event };
}

export function getWorkerBillingStatusInfo(env: Env): BillingStatusInfo {
  const configuredEnv = (env.BILLING_PROVIDER || 'paypal').toLowerCase();
  const liveEnabled =
    env.BILLING_LIVE_ENABLED === 'true' &&
    ((configuredEnv === 'stripe' && isStripeConfigured(env)) ||
      (configuredEnv === 'paypal' && isPayPalConfigured(env)));

  const providerConfigured: BillingStatusInfo['providerConfigured'] =
    configuredEnv === 'stripe' || configuredEnv === 'paypal' ? configuredEnv : 'none';

  return {
    providerConfigured,
    livePaymentsEnabled: liveEnabled,
    webhookEndpoint:
      providerConfigured === 'stripe'
        ? '/api/billing/webhook/stripe'
        : '/api/billing/webhook/paypal',
    notice: liveEnabled
      ? 'Pasarela de suscripciones conectada y verificada en Cloudflare Workers + D1.'
      : 'Arquitectura desplegada en Cloudflare Workers + D1. Los cobros reales están desactivados (BILLING_LIVE_ENABLED=false) hasta validar el webhook y completar la configuración comercial.',
    supportedEvents: [
      'BILLING.SUBSCRIPTION.ACTIVATED / RE-ACTIVATED',
      'BILLING.SUBSCRIPTION.UPDATED',
      'BILLING.SUBSCRIPTION.CANCELLED / EXPIRED',
      'BILLING.SUBSCRIPTION.SUSPENDED / PAYMENT.FAILED',
      'PAYMENT.SALE.COMPLETED',
      'PAYMENT.SALE.DENIED / REFUNDED / REVERSED',
    ],
  };
}

export async function getWorkerBillingOverview(env: Env) {
  const ledger = await getBillingOverviewFromD1(env.DB);
  return {
    envReady: {
      BILLING_LIVE_ENABLED: env.BILLING_LIVE_ENABLED === 'true',
      PAYPAL_ENV: (env.PAYPAL_ENV || 'unset').toLowerCase(),
      PAYPAL_CLIENT_ID: Boolean(env.PAYPAL_CLIENT_ID),
      PAYPAL_CLIENT_SECRET: Boolean(env.PAYPAL_CLIENT_SECRET),
      PAYPAL_WEBHOOK_ID: Boolean(env.PAYPAL_WEBHOOK_ID),
      PAYPAL_PLAN_ID_PREMIUM: Boolean(env.PAYPAL_PLAN_ID_PREMIUM),
      PAYPAL_PLAN_ID_PRO: Boolean(env.PAYPAL_PLAN_ID_PRO),
    },
    authorityMode: 'worker-d1-authoritative' as const,
    storageEngine: 'cloudflare-d1' as const,
    subscriptionsCount: ledger.subscriptionsCount,
    paymentsCount: ledger.paymentsCount,
    processedEventsCount: ledger.processedEventsCount,
    subscriptions: ledger.subscriptions,
    recentEvents: ledger.recentEvents,
    recentPayments: ledger.recentPayments,
    firestoreAdminSyncConfigured: false,
  };
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BillingStatusInfo, PlanId, SubscriptionStatus } from './src/types/saas.ts';

export type SupportedBillingProvider = 'stripe' | 'paypal';

export interface BillingCheckoutRequest {
  uid: string;
  email: string;
  planId: Exclude<PlanId, 'free'>;
  successUrl: string;
  cancelUrl: string;
}

export interface WebhookHeaders {
  stripeSignature?: string;
  paypalTransmissionId?: string;
  paypalTransmissionTime?: string;
  paypalCertUrl?: string;
  paypalAuthAlgo?: string;
  paypalTransmissionSig?: string;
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

export interface BillingProviderAdapter {
  provider: SupportedBillingProvider;
  isConfigured(): boolean;
  verifyWebhookSignature(rawBody: string, headers: WebhookHeaders): Promise<boolean>;
  parseWebhookEvent(rawBody: string): NormalizedWebhookEvent | null;
}

interface ProcessedWebhookRecord {
  provider: SupportedBillingProvider;
  eventId: string;
  rawEventType: string;
  normalizedType: NormalizedWebhookEvent['type'];
  uid?: string;
  planId?: PlanId;
  status?: SubscriptionStatus;
  processedAt: string;
}

function getDataDir(): string {
  return process.env.SAAS_DATA_DIR
    ? path.resolve(process.env.SAAS_DATA_DIR)
    : path.resolve(process.cwd(), '.saas-data');
}

function getProcessedEventsFile(): string {
  return path.join(getDataDir(), 'webhook-events.json');
}

function getBillingStateFile(): string {
  return path.join(getDataDir(), 'billing-state.json');
}

const MAX_STORED_EVENTS = 5000;

const UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function ensureDataDir(): void {
  const dir = getDataDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function readJson<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureDataDir();
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getPayPalApiBaseUrl(): string {
  return (process.env.PAYPAL_ENV || 'sandbox').toLowerCase() === 'live'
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

function resolvePlanIdFromPayPalPlan(paypalPlanId: unknown): PlanId | undefined {
  if (typeof paypalPlanId !== 'string' || !paypalPlanId.trim()) return undefined;
  const clean = paypalPlanId.trim();
  if (process.env.PAYPAL_PLAN_ID_PRO && clean === process.env.PAYPAL_PLAN_ID_PRO.trim()) {
    return 'pro';
  }
  if (process.env.PAYPAL_PLAN_ID_PREMIUM && clean === process.env.PAYPAL_PLAN_ID_PREMIUM.trim()) {
    return 'premium';
  }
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

async function fetchPayPalAccessToken(): Promise<string | null> {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  const baseUrl = getPayPalApiBaseUrl();
  const credentials = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');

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
  headers: WebhookHeaders
): Promise<boolean> {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID;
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

  const accessToken = await fetchPayPalAccessToken();
  if (!accessToken) return false;

  const baseUrl = getPayPalApiBaseUrl();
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

export function parsePayPalWebhookEvent(rawBody: string): NormalizedWebhookEvent | null {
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
  const uid = rawUid && UID_REGEX.test(rawUid) ? rawUid : undefined;

  const planId = resolvePlanIdFromPayPalPlan(resource.plan_id);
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

// ---------------------------------------------------------------------------
// Idempotency & server-side billing ledger persistence
// ---------------------------------------------------------------------------
export function hasProcessedWebhookEvent(
  provider: SupportedBillingProvider,
  eventId: string
): boolean {
  const list = readJson<ProcessedWebhookRecord[]>(getProcessedEventsFile(), []);
  return list.some((item) => item.provider === provider && item.eventId === eventId);
}

export function markWebhookEventProcessed(event: NormalizedWebhookEvent): void {
  const file = getProcessedEventsFile();
  const list = readJson<ProcessedWebhookRecord[]>(file, []);
  if (list.some((item) => item.provider === event.provider && item.eventId === event.eventId)) {
    return;
  }
  const entry: ProcessedWebhookRecord = {
    provider: event.provider,
    eventId: event.eventId,
    rawEventType: event.rawEventType,
    normalizedType: event.type,
    uid: event.uid,
    planId: event.planId,
    status: event.status,
    processedAt: new Date().toISOString(),
  };
  writeJsonAtomic(file, [entry, ...list].slice(0, MAX_STORED_EVENTS));
}

export interface ServerSubscriptionLedgerEntry {
  uid: string;
  provider: SupportedBillingProvider;
  planId: PlanId;
  status: SubscriptionStatus;
  providerCustomerId?: string;
  providerSubscriptionId?: string;
  cancelAtPeriodEnd: boolean;
  lastPaymentFailureAt?: string;
  updatedAt: string;
}

export interface ServerPaymentLedgerEntry {
  eventId: string;
  uid?: string;
  provider: SupportedBillingProvider;
  rawEventType: string;
  planId?: PlanId;
  amountCents?: number;
  currency?: 'EUR' | 'USD';
  status: 'succeeded' | 'failed' | 'refunded';
  providerRef?: string;
  occurredAt: string;
}

interface BillingStateStore {
  subscriptions: Record<string, ServerSubscriptionLedgerEntry>;
  payments: ServerPaymentLedgerEntry[];
}

export function resolveBillingEventTarget(
  event: NormalizedWebhookEvent
): NormalizedWebhookEvent {
  if (event.uid && event.planId) return event;
  const state = readJson<BillingStateStore>(getBillingStateFile(), {
    subscriptions: {},
    payments: [],
  });
  let matched: ServerSubscriptionLedgerEntry | undefined;
  if (event.uid && state.subscriptions[event.uid]) {
    matched = state.subscriptions[event.uid];
  } else if (event.providerSubscriptionId) {
    matched = Object.values(state.subscriptions).find(
      (s) =>
        s.provider === event.provider &&
        s.providerSubscriptionId === event.providerSubscriptionId
    );
  }
  if (!matched) return event;
  return {
    ...event,
    uid: event.uid ?? matched.uid,
    planId:
      event.planId ??
      (event.type === 'subscription.canceled' || event.type === 'payment.refunded'
        ? 'free'
        : matched.planId),
  };
}

export function recordServerBillingEvent(rawEvent: NormalizedWebhookEvent): NormalizedWebhookEvent {
  const event = resolveBillingEventTarget(rawEvent);
  const stateFile = getBillingStateFile();
  const state = readJson<BillingStateStore>(stateFile, {
    subscriptions: {},
    payments: [],
  });

  if (event.uid && event.status) {
    const prev = state.subscriptions[event.uid];
    state.subscriptions[event.uid] = {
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
    };
  }

  if (
    event.type === 'payment.succeeded' ||
    event.type === 'payment.failed' ||
    event.type === 'payment.refunded'
  ) {
    const paymentStatus: ServerPaymentLedgerEntry['status'] =
      event.type === 'payment.succeeded'
        ? 'succeeded'
        : event.type === 'payment.refunded'
        ? 'refunded'
        : 'failed';
    state.payments = [
      {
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
      },
      ...state.payments,
    ].slice(0, 2000);
  }

  writeJsonAtomic(stateFile, state);
  return event;
}

export function getUserServerBilling(uid: string): {
  subscription: ServerSubscriptionLedgerEntry | null;
  payments: ServerPaymentLedgerEntry[];
} {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  if (!cleanUid || !UID_REGEX.test(cleanUid)) {
    return { subscription: null, payments: [] };
  }
  const state = readJson<BillingStateStore>(getBillingStateFile(), {
    subscriptions: {},
    payments: [],
  });
  const sub = state.subscriptions[cleanUid];
  const safeSubscription = sub && sub.uid === cleanUid ? sub : null;
  const safePayments = state.payments.filter((p) => p.uid === cleanUid);
  return {
    subscription: safeSubscription,
    payments: safePayments,
  };
}

export function getServerBillingOverview() {
  const state = readJson<BillingStateStore>(getBillingStateFile(), {
    subscriptions: {},
    payments: [],
  });
  const events = readJson<ProcessedWebhookRecord[]>(getProcessedEventsFile(), []);
  const subscriptionsList = Object.values(state.subscriptions).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
  return {
    envReady: {
      BILLING_LIVE_ENABLED: process.env.BILLING_LIVE_ENABLED === 'true',
      PAYPAL_ENV: (process.env.PAYPAL_ENV || 'unset').toLowerCase(),
      PAYPAL_CLIENT_ID: Boolean(process.env.PAYPAL_CLIENT_ID),
      PAYPAL_CLIENT_SECRET: Boolean(process.env.PAYPAL_CLIENT_SECRET),
      PAYPAL_WEBHOOK_ID: Boolean(process.env.PAYPAL_WEBHOOK_ID),
      PAYPAL_PLAN_ID_PREMIUM: Boolean(process.env.PAYPAL_PLAN_ID_PREMIUM),
      PAYPAL_PLAN_ID_PRO: Boolean(process.env.PAYPAL_PLAN_ID_PRO),
    },
    authorityMode: 'express-authoritative' as const,
    subscriptionsCount: subscriptionsList.length,
    paymentsCount: state.payments.length,
    processedEventsCount: events.length,
    subscriptions: subscriptionsList.slice(0, 100),
    recentEvents: events.slice(0, 20),
    recentPayments: state.payments.slice(0, 20),
    firestoreAdminSyncConfigured: false,
  };
}

const stripeAdapter: BillingProviderAdapter = {
  provider: 'stripe',
  isConfigured() {
    return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
  },
  async verifyWebhookSignature(rawBody, headers) {
    const signatureHeader = headers.stripeSignature;
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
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
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${parts.t}.${rawBody}`, 'utf8')
      .digest('hex');
    return safeCompare(expected, parts.v1);
  },
  parseWebhookEvent() {
    return null;
  },
};

const paypalAdapter: BillingProviderAdapter = {
  provider: 'paypal',
  isConfigured() {
    return Boolean(
      process.env.PAYPAL_CLIENT_ID &&
        process.env.PAYPAL_CLIENT_SECRET &&
        process.env.PAYPAL_WEBHOOK_ID
    );
  },
  verifyWebhookSignature: verifyPayPalWebhookSignature,
  parseWebhookEvent: parsePayPalWebhookEvent,
};

const ADAPTERS: Record<SupportedBillingProvider, BillingProviderAdapter> = {
  stripe: stripeAdapter,
  paypal: paypalAdapter,
};

export function getBillingAdapter(provider: string): BillingProviderAdapter | null {
  if (provider === 'stripe' || provider === 'paypal') {
    return ADAPTERS[provider];
  }
  return null;
}

export function getBillingStatusInfo(): BillingStatusInfo {
  const configuredEnv = (process.env.BILLING_PROVIDER || '').toLowerCase();
  const liveEnabled =
    process.env.BILLING_LIVE_ENABLED === 'true' &&
    ((configuredEnv === 'stripe' && stripeAdapter.isConfigured()) ||
      (configuredEnv === 'paypal' && paypalAdapter.isConfigured()));

  const providerConfigured: BillingStatusInfo['providerConfigured'] =
    configuredEnv === 'stripe' || configuredEnv === 'paypal' ? configuredEnv : 'none';

  return {
    providerConfigured,
    livePaymentsEnabled: liveEnabled,
    webhookEndpoint:
      providerConfigured === 'paypal'
        ? '/api/billing/webhook/paypal'
        : '/api/billing/webhook/stripe',
    notice: liveEnabled
      ? 'Pasarela de suscripciones conectada y verificada en servidor.'
      : 'Arquitectura preparada para Stripe y PayPal Business. Los cobros reales están desactivados hasta completar la configuración comercial y legal.',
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

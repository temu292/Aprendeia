export interface D1Meta {
  changes?: number;
  last_row_id?: number;
  duration?: number;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: D1Meta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

export interface AssetsBinding {
  fetch(request: Request | string): Promise<Response>;
}

export interface Env {
  ASSETS?: AssetsBinding;
  DB: D1Database;

  // Variables públicas / no secretas (wrangler.jsonc vars)
  BILLING_LIVE_ENABLED?: string;
  BILLING_PROVIDER?: string;
  PAYPAL_ENV?: string;
  FIREBASE_PROJECT_ID?: string;

  // Secretos configurados con `wrangler secret put`
  GEMINI_API_KEY?: string;
  PAYPAL_CLIENT_ID?: string;
  PAYPAL_CLIENT_SECRET?: string;
  PAYPAL_WEBHOOK_ID?: string;
  PAYPAL_PLAN_ID_PREMIUM?: string;
  PAYPAL_PLAN_ID_PRO?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
}

export interface VerifiedAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
  name?: string;
}

export type MeteredFeature = 'cursos' | 'tutor' | 'evaluaciones' | 'auditorias' | 'presentaciones';

export type SupportedBillingProvider = 'paypal' | 'stripe';

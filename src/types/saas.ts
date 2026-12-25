import type { CourseProgressState, GeneratedCourse } from './course';

export type PlanId = 'free' | 'premium' | 'pro';
export type UserRole = 'user' | 'admin';
export type ProfileType = 'estudiante' | 'emprendedor';
export type BillingProvider = 'none' | 'stripe' | 'paypal';
export type SubscriptionStatus = 'free' | 'trialing' | 'active' | 'past_due' | 'canceled';
export type PaymentStatus = 'succeeded' | 'failed' | 'pending' | 'refunded';

export type ActivityEventType =
  | 'curso_creado'
  | 'curso_demo_abierto'
  | 'curso_migrado'
  | 'leccion_aprobada'
  | 'entrega_evaluada'
  | 'auditoria_ejecutada'
  | 'presentacion_generada'
  | 'exportacion_curso'
  | 'plan_actualizado'
  | 'privacidad_actualizada';

export interface PlanLimits {
  cursosMes: number;
  maxCursosGuardados: number;
  mensajesTutorMes: number;
  evaluacionesMes: number;
  auditoriasMes: number;
  presentacionesMes: number;
  entradasPortfolioVisibles: number;
}

export interface PlanFeatures {
  cursosPersonalizados: boolean;
  cursosDemo: boolean;
  evaluacionesAvanzadas: boolean;
  portfolioCompleto: boolean;
  auditoriaCursos: boolean;
  exportacionCursos: boolean;
  informesAdicionales: boolean;
}

export interface PlanConfig {
  id: PlanId;
  nombre: string;
  descripcion: string;
  precioMensualEur: number;
  destacado: boolean;
  activo: boolean;
  limites: PlanLimits;
  caracteristicas: PlanFeatures;
  updatedAt?: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  profileType: ProfileType;
  role: UserRole;
  planId: PlanId;
  privacyAcceptedAt?: string | null;
  deletionRequestedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionRecord {
  uid: string;
  planId: PlanId;
  status: SubscriptionStatus;
  provider: BillingProvider;
  providerCustomerId?: string;
  providerSubscriptionId?: string;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd: boolean;
  lastPaymentFailureAt?: string;
  updatedAt: string;
}

export interface PaymentRecord {
  paymentId: string;
  uid: string;
  planId: PlanId;
  amountCents: number;
  currency: 'EUR' | 'USD';
  status: PaymentStatus;
  provider: 'stripe' | 'paypal';
  providerRef?: string;
  occurredAt: string;
}

export interface SavedCourseRecord {
  courseId: string;
  ownerUid: string;
  titulo: string;
  subtitulo: string;
  nivel: string;
  duracionEstimada: string;
  proyectoTitulo: string;
  esDemo: boolean;
  percent: number;
  completedLessons: number;
  totalLessons: number;
  payload: GeneratedCourse;
  progress: CourseProgressState;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityEvent {
  eventId: string;
  ownerUid: string;
  tipo: ActivityEventType;
  titulo: string;
  detalle?: string;
  createdAt: string;
}

export interface UsageCounters {
  cursos: number;
  tutor: number;
  evaluaciones: number;
  auditorias: number;
  presentaciones: number;
  totalTokensInput: number;
  totalTokensOutput: number;
  totalCostEur: number;
  exactCalls: number;
  estimatedCalls: number;
}

export interface UsageLogEntry {
  id: string;
  uid: string;
  email?: string;
  planId: PlanId;
  endpoint: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  tokenSource: 'exact' | 'estimated';
  estimatedCostEur: number;
  status: 'ok' | 'error' | 'blocked_quota';
  durationMs: number;
  createdAt: string;
}

export interface ServerErrorLogEntry {
  id: string;
  endpoint: string;
  uid?: string;
  planId?: PlanId;
  code: string;
  message: string;
  createdAt: string;
}

export interface AdminMetricsSnapshot {
  monthKey: string;
  totalCalls: number;
  blockedCalls: number;
  errorCalls: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalEstimatedCostEur: number;
  exactCalls: number;
  estimatedCalls: number;
  costRatesEurPerMillion: {
    input: number;
    output: number;
  };
  byPlan: Record<
    PlanId,
    {
      calls: number;
      users: number;
      estimatedCostEur: number;
      referenceRevenueEur: number;
      estimatedMarginEur: number;
    }
  >;
  byUser: Array<{
    uid: string;
    email?: string;
    planId: PlanId;
    calls: number;
    cursos: number;
    tutor: number;
    evaluaciones: number;
    auditorias: number;
    presentaciones: number;
    inputTokens: number;
    outputTokens: number;
    estimatedCostEur: number;
  }>;
  recentLogs: UsageLogEntry[];
  recentErrors: ServerErrorLogEntry[];
}

export interface BillingStatusInfo {
  providerConfigured: 'none' | 'stripe' | 'paypal';
  livePaymentsEnabled: boolean;
  webhookEndpoint: string;
  notice: string;
  supportedEvents: string[];
}

export interface ServerSubscriptionView {
  uid: string;
  provider: 'stripe' | 'paypal';
  planId: PlanId;
  status: SubscriptionStatus;
  providerCustomerId?: string;
  providerSubscriptionId?: string;
  cancelAtPeriodEnd: boolean;
  lastPaymentFailureAt?: string;
  updatedAt: string;
}

export interface ServerPaymentView {
  eventId: string;
  uid?: string;
  provider: 'stripe' | 'paypal';
  rawEventType: string;
  planId?: PlanId;
  amountCents?: number;
  currency?: 'EUR' | 'USD';
  status: 'succeeded' | 'failed' | 'refunded';
  providerRef?: string;
  occurredAt: string;
}

export interface ServerUserBillingResponse {
  planId: PlanId;
  plan: PlanConfig;
  subscription: ServerSubscriptionView | null;
  payments: ServerPaymentView[];
  source: 'express-authoritative' | 'worker-d1-authoritative';
  storageEngine?: 'cloudflare-d1' | 'local-json';
}

export interface AdminBillingOverview {
  envReady: {
    BILLING_LIVE_ENABLED: boolean;
    PAYPAL_ENV: string;
    PAYPAL_CLIENT_ID: boolean;
    PAYPAL_CLIENT_SECRET: boolean;
    PAYPAL_WEBHOOK_ID: boolean;
    PAYPAL_PLAN_ID_PREMIUM: boolean;
    PAYPAL_PLAN_ID_PRO: boolean;
  };
  authorityMode: 'express-authoritative' | 'worker-d1-authoritative';
  storageEngine?: 'cloudflare-d1' | 'local-json';
  subscriptionsCount: number;
  paymentsCount: number;
  processedEventsCount: number;
  subscriptions: ServerSubscriptionView[];
  recentEvents: Array<{
    provider: 'stripe' | 'paypal';
    eventId: string;
    rawEventType: string;
    normalizedType: string;
    uid?: string;
    planId?: PlanId;
    status?: SubscriptionStatus;
    processedAt: string;
  }>;
  recentPayments: ServerPaymentView[];
  firestoreAdminSyncConfigured: boolean;
}

export interface PublishedCourseSummary {
  id: string;
  ownerUid: string;
  ownerEmail?: string;
  ownerName?: string;
  titulo: string;
  subtitulo: string;
  nivel: string;
  duracionEstimada: string;
  modalidad: 'personal' | 'propio' | 'corporativo';
  organizacion: string;
  status: 'draft' | 'published' | 'archived';
  accessMode: 'private' | 'link' | 'restricted';
  allowedEmailsCount: number;
  allowedEmails?: string[];
  totalUnits: number;
  totalLessons: number;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string | null;
  isOwner: boolean;
}

export interface PublishedCourseDetail extends PublishedCourseSummary {
  course: GeneratedCourse;
}

export interface ExportLogEntry {
  id: string;
  uid: string;
  courseId?: string;
  courseTitle: string;
  format: 'pdf' | 'docx' | 'pptx' | 'scorm';
  status: 'ok' | 'blocked_plan' | 'blocked_owner' | 'error';
  sizeBytes: number;
  errorCode?: string;
  createdAt: string;
}

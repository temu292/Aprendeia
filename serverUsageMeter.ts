import fs from 'node:fs';
import path from 'node:path';
import type {
  AdminMetricsSnapshot,
  PlanConfig,
  PlanId,
  ServerErrorLogEntry,
  UsageCounters,
  UsageLogEntry,
} from './src/types/saas.ts';
import { DEFAULT_COST_RATES_EUR_PER_MILLION, PLAN_ORDER } from './src/lib/saasDefaults.ts';

const DATA_DIR = path.resolve(process.cwd(), '.saas-data');
const USAGE_FILE = path.join(DATA_DIR, 'usage-logs.json');
const ERRORS_FILE = path.join(DATA_DIR, 'error-logs.json');
const RATES_FILE = path.join(DATA_DIR, 'cost-rates.json');

const MAX_USAGE_LOGS = 5000;
const MAX_ERROR_LOGS = 500;

export type MeteredFeature = 'cursos' | 'tutor' | 'evaluaciones' | 'auditorias' | 'presentaciones';

export interface CostRates {
  input: number;
  output: number;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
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

export function getCurrentMonthKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getCostRates(): CostRates {
  const saved = readJson<Partial<CostRates>>(RATES_FILE, {});
  return {
    input:
      typeof saved.input === 'number' && saved.input >= 0
        ? saved.input
        : DEFAULT_COST_RATES_EUR_PER_MILLION.input,
    output:
      typeof saved.output === 'number' && saved.output >= 0
        ? saved.output
        : DEFAULT_COST_RATES_EUR_PER_MILLION.output,
  };
}

export function updateCostRates(rates: Partial<CostRates>): CostRates {
  const current = getCostRates();
  const next: CostRates = {
    input:
      typeof rates.input === 'number' && rates.input >= 0 && rates.input <= 100
        ? rates.input
        : current.input,
    output:
      typeof rates.output === 'number' && rates.output >= 0 && rates.output <= 500
        ? rates.output
        : current.output,
  };
  writeJsonAtomic(RATES_FILE, next);
  return next;
}

export function estimateTokensFromText(text: string): number {
  if (!text) return 0;
  // Spanish text averages ~3.7 chars per token
  return Math.max(1, Math.ceil(text.length / 3.7));
}

export function extractGeminiUsage(
  interaction: unknown,
  fallbackInputText: string,
  fallbackOutputText: string
): { inputTokens: number; outputTokens: number; tokenSource: 'exact' | 'estimated' } {
  const obj = interaction as Record<string, unknown> | null;
  const usage = obj && typeof obj === 'object' ? (obj.usage as Record<string, unknown> | undefined) : undefined;
  const rawIn = usage?.input_tokens ?? usage?.prompt_token_count ?? usage?.promptTokenCount;
  const rawOut = usage?.output_tokens ?? usage?.candidates_token_count ?? usage?.candidatesTokenCount;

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

export function computeEstimatedCostEur(inputTokens: number, outputTokens: number): number {
  const rates = getCostRates();
  const cost = (inputTokens / 1_000_000) * rates.input + (outputTokens / 1_000_000) * rates.output;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

function endpointToFeature(endpoint: string): MeteredFeature | null {
  if (endpoint.includes('/api/courses/generate')) return 'cursos';
  if (endpoint.includes('/api/tutor/chat')) return 'tutor';
  if (endpoint.includes('/api/activities/evaluate')) return 'evaluaciones';
  if (endpoint.includes('/api/courses/audit')) return 'auditorias';
  if (endpoint.includes('/api/projects/presentation')) return 'presentaciones';
  return null;
}

export function recordUsageLog(params: {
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
}): UsageLogEntry {
  const entry: UsageLogEntry = {
    id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    uid: params.uid,
    email: params.email,
    planId: params.planId,
    endpoint: params.endpoint,
    model: params.model,
    inputTokens: params.inputTokens,
    outputTokens: params.outputTokens,
    tokenSource: params.tokenSource,
    estimatedCostEur:
      params.status === 'blocked_quota'
        ? 0
        : computeEstimatedCostEur(params.inputTokens, params.outputTokens),
    status: params.status,
    durationMs: Math.max(0, Math.round(params.durationMs)),
    createdAt: new Date().toISOString(),
  };

  const logs = readJson<UsageLogEntry[]>(USAGE_FILE, []);
  const next = [entry, ...logs].slice(0, MAX_USAGE_LOGS);
  writeJsonAtomic(USAGE_FILE, next);
  return entry;
}

export function recordServerError(params: {
  endpoint: string;
  uid?: string;
  planId?: PlanId;
  code: string;
  message: string;
}): void {
  const cleanMsg = String(params.message || 'Error interno')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED]')
    .slice(0, 320);

  const entry: ServerErrorLogEntry = {
    id: `e_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    endpoint: params.endpoint.slice(0, 120),
    uid: params.uid,
    planId: params.planId,
    code: String(params.code || 'ERROR').slice(0, 60),
    message: cleanMsg,
    createdAt: new Date().toISOString(),
  };
  const errors = readJson<ServerErrorLogEntry[]>(ERRORS_FILE, []);
  writeJsonAtomic(ERRORS_FILE, [entry, ...errors].slice(0, MAX_ERROR_LOGS));
}

export function getUserMonthlyCounters(uid: string, monthKey = getCurrentMonthKey()): UsageCounters {
  const logs = readJson<UsageLogEntry[]>(USAGE_FILE, []);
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

  for (const log of logs) {
    if (log.uid !== uid) continue;
    if (!log.createdAt.startsWith(monthKey)) continue;
    if (log.status !== 'ok') continue;
    const feat = endpointToFeature(log.endpoint);
    if (feat) counters[feat] += 1;
    counters.totalTokensInput += log.inputTokens;
    counters.totalTokensOutput += log.outputTokens;
    counters.totalCostEur += log.estimatedCostEur;
    if (log.tokenSource === 'exact') counters.exactCalls += 1;
    else counters.estimatedCalls += 1;
  }

  counters.totalCostEur = Math.round(counters.totalCostEur * 1_000_000) / 1_000_000;
  return counters;
}

export function checkMonthlyQuota(params: {
  uid: string;
  plan: PlanConfig;
  feature: MeteredFeature;
}): { allowed: boolean; used: number; limit: number; reason?: string } {
  const counters = getUserMonthlyCounters(params.uid);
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

export function getAdminMetricsSnapshot(
  plans: Record<PlanId, PlanConfig>,
  monthKey = getCurrentMonthKey()
): AdminMetricsSnapshot {
  const logs = readJson<UsageLogEntry[]>(USAGE_FILE, []);
  const errors = readJson<ServerErrorLogEntry[]>(ERRORS_FILE, []);
  const rates = getCostRates();

  const monthLogs = logs.filter((l) => l.createdAt.startsWith(monthKey));

  const byPlanUsers: Record<PlanId, Set<string>> = {
    free: new Set(),
    premium: new Set(),
    pro: new Set(),
  };
  const byPlan: AdminMetricsSnapshot['byPlan'] = {
    free: { calls: 0, users: 0, estimatedCostEur: 0, referenceRevenueEur: 0, estimatedMarginEur: 0 },
    premium: { calls: 0, users: 0, estimatedCostEur: 0, referenceRevenueEur: 0, estimatedMarginEur: 0 },
    pro: { calls: 0, users: 0, estimatedCostEur: 0, referenceRevenueEur: 0, estimatedMarginEur: 0 },
  };

  const userMap = new Map<
    string,
    {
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
    }
  >();

  let totalCalls = 0;
  let blockedCalls = 0;
  let errorCalls = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalEstimatedCostEur = 0;
  let exactCalls = 0;
  let estimatedCalls = 0;

  for (const log of monthLogs) {
    totalCalls += 1;
    if (log.status === 'blocked_quota') blockedCalls += 1;
    if (log.status === 'error') errorCalls += 1;
    totalInputTokens += log.inputTokens;
    totalOutputTokens += log.outputTokens;
    totalEstimatedCostEur += log.estimatedCostEur;
    if (log.tokenSource === 'exact') exactCalls += 1;
    else estimatedCalls += 1;

    const pId = PLAN_ORDER.includes(log.planId) ? log.planId : 'free';
    byPlan[pId].calls += 1;
    byPlan[pId].estimatedCostEur += log.estimatedCostEur;
    byPlanUsers[pId].add(log.uid);

    const existing = userMap.get(log.uid) ?? {
      uid: log.uid,
      email: log.email,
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
    existing.inputTokens += log.inputTokens;
    existing.outputTokens += log.outputTokens;
    existing.estimatedCostEur += log.estimatedCostEur;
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
    recentLogs: monthLogs.slice(0, 60),
    recentErrors: errors.slice(0, 60),
  };
}

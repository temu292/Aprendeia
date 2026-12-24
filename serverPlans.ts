import fs from 'node:fs';
import path from 'node:path';
import type { PlanConfig, PlanId } from './src/types/saas.ts';
import { DEFAULT_PLANS, PLAN_ORDER } from './src/lib/saasDefaults.ts';

const DATA_DIR = path.resolve(process.cwd(), '.saas-data');
const PLANS_FILE = path.join(DATA_DIR, 'plans.json');
const ASSIGNMENTS_FILE = path.join(DATA_DIR, 'user-plans.json');

interface ServerUserPlanRecord {
  planId: PlanId;
  updatedAt: string;
  updatedBy: string;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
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

export function getServerPlans(): Record<PlanId, PlanConfig> {
  const stored = readJsonFile<Partial<Record<PlanId, PlanConfig>>>(PLANS_FILE, {});
  const out: Record<PlanId, PlanConfig> = {
    free: { ...DEFAULT_PLANS.free },
    premium: { ...DEFAULT_PLANS.premium },
    pro: { ...DEFAULT_PLANS.pro },
  };
  for (const id of PLAN_ORDER) {
    if (stored[id]) {
      out[id] = {
        ...DEFAULT_PLANS[id],
        ...stored[id],
        id,
        limites: {
          ...DEFAULT_PLANS[id].limites,
          ...(stored[id]?.limites ?? {}),
        },
        caracteristicas: {
          ...DEFAULT_PLANS[id].caracteristicas,
          ...(stored[id]?.caracteristicas ?? {}),
        },
      };
    }
  }
  return out;
}

export function updateServerPlan(plan: PlanConfig): Record<PlanId, PlanConfig> {
  if (!PLAN_ORDER.includes(plan.id)) {
    throw new Error('Identificador de plan inválido.');
  }
  const current = getServerPlans();
  const sanitized: PlanConfig = {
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
  current[plan.id] = sanitized;
  writeJsonAtomic(PLANS_FILE, current);
  return current;
}

export function getUserPlanAssignments(): Record<string, ServerUserPlanRecord> {
  return readJsonFile<Record<string, ServerUserPlanRecord>>(ASSIGNMENTS_FILE, {});
}

export function getAuthoritativeUserPlanId(uid: string, isAdmin: boolean): PlanId {
  // Admins always have full operational capacity to review and audit courses
  if (isAdmin) return 'pro';
  const assignments = getUserPlanAssignments();
  const rec = assignments[uid];
  if (rec && PLAN_ORDER.includes(rec.planId)) return rec.planId;
  return 'free';
}

export function setAuthoritativeUserPlan(
  uid: string,
  planId: PlanId,
  updatedBy: string
): void {
  if (!PLAN_ORDER.includes(planId)) {
    throw new Error('Plan inválido.');
  }
  const assignments = getUserPlanAssignments();
  assignments[uid] = {
    planId,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  writeJsonAtomic(ASSIGNMENTS_FILE, assignments);
}

export function getEffectivePlanConfig(uid: string, isAdmin: boolean): PlanConfig {
  const plans = getServerPlans();
  const planId = getAuthoritativeUserPlanId(uid, isAdmin);
  return plans[planId] ?? DEFAULT_PLANS.free;
}

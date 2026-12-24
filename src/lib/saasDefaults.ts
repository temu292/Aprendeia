import type { PlanConfig, PlanId } from '../types/saas';

export const BOOTSTRAP_ADMIN_EMAIL = 'h52219438@gmail.com';

export const DEFAULT_COST_RATES_EUR_PER_MILLION = {
  input: 0.35,
  output: 2.5,
};

export const DEFAULT_PLANS: Record<PlanId, PlanConfig> = {
  free: {
    id: 'free',
    nombre: 'FREE',
    descripcion:
      'Empieza sin coste explorando cursos de demostración y las funciones esenciales del aula virtual.',
    precioMensualEur: 0,
    destacado: false,
    activo: true,
    limites: {
      cursosMes: 1,
      maxCursosGuardados: 2,
      mensajesTutorMes: 15,
      evaluacionesMes: 6,
      auditoriasMes: 0,
      presentacionesMes: 0,
      entradasPortfolioVisibles: 3,
    },
    caracteristicas: {
      cursosPersonalizados: false,
      cursosDemo: true,
      evaluacionesAvanzadas: false,
      portfolioCompleto: false,
      auditoriaCursos: false,
      exportacionCursos: false,
      informesAdicionales: false,
    },
  },
  premium: {
    id: 'premium',
    nombre: 'PREMIUM',
    descripcion:
      'Para estudiantes y emprendedores que crean cursos a medida, evalúan sus entregas y auditan la calidad.',
    precioMensualEur: 14,
    destacado: true,
    activo: true,
    limites: {
      cursosMes: 8,
      maxCursosGuardados: 15,
      mensajesTutorMes: 180,
      evaluacionesMes: 60,
      auditoriasMes: 8,
      presentacionesMes: 6,
      entradasPortfolioVisibles: 100,
    },
    caracteristicas: {
      cursosPersonalizados: true,
      cursosDemo: true,
      evaluacionesAvanzadas: true,
      portfolioCompleto: true,
      auditoriaCursos: true,
      exportacionCursos: false,
      informesAdicionales: false,
    },
  },
  pro: {
    id: 'pro',
    nombre: 'PRO',
    descripcion:
      'Máxima capacidad de creación, exportación completa de cursos e informes avanzados de progreso y calidad.',
    precioMensualEur: 29,
    destacado: false,
    activo: true,
    limites: {
      cursosMes: 30,
      maxCursosGuardados: 100,
      mensajesTutorMes: 1000,
      evaluacionesMes: 300,
      auditoriasMes: 40,
      presentacionesMes: 30,
      entradasPortfolioVisibles: 500,
    },
    caracteristicas: {
      cursosPersonalizados: true,
      cursosDemo: true,
      evaluacionesAvanzadas: true,
      portfolioCompleto: true,
      auditoriaCursos: true,
      exportacionCursos: true,
      informesAdicionales: true,
    },
  },
};

export const PLAN_ORDER: PlanId[] = ['free', 'premium', 'pro'];

export function formatEur(amount: number): string {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 4,
  }).format(amount);
}

export function formatDateEs(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTimeEs(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function sanitizeCourseId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96);
  return cleaned || `curso_${Date.now()}`;
}

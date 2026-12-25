import type { PlanConfig, PlanId } from '../src/types/saas.ts';

export type ExportFormat = 'pdf' | 'docx' | 'pptx' | 'scorm';

export const EXPORT_FORMATS: readonly ExportFormat[] = ['pdf', 'docx', 'pptx', 'scorm'] as const;

export interface ExportFormatDescriptor {
  id: ExportFormat;
  label: string;
  extension: string;
  mimeType: string;
  shortDesc: string;
  requiredPlan: 'premium' | 'pro';
}

export const EXPORT_FORMAT_META: Record<ExportFormat, ExportFormatDescriptor> = {
  pdf: {
    id: 'pdf',
    label: 'PDF',
    extension: 'pdf',
    mimeType: 'application/pdf',
    shortDesc: 'Documento editorial listo para leer, imprimir o compartir con alumnos.',
    requiredPlan: 'premium',
  },
  docx: {
    id: 'docx',
    label: 'DOCX',
    extension: 'docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    shortDesc: 'Manual editable compatible con Microsoft Word, Google Docs y LibreOffice.',
    requiredPlan: 'premium',
  },
  pptx: {
    id: 'pptx',
    label: 'PPTX',
    extension: 'pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    shortDesc: 'Presentación panorámica (16:9) para impartir sesiones presenciales u online.',
    requiredPlan: 'premium',
  },
  scorm: {
    id: 'scorm',
    label: 'SCORM 1.2',
    extension: 'zip',
    mimeType: 'application/zip',
    shortDesc: 'Paquete interactivo compatible con Moodle, Canvas, TalentLMS y otros LMS.',
    requiredPlan: 'pro',
  },
};

export function isValidExportFormat(val: unknown): val is ExportFormat {
  return typeof val === 'string' && (EXPORT_FORMATS as readonly string[]).includes(val.toLowerCase());
}

export function normalizeExportFormat(val: unknown): ExportFormat | null {
  if (typeof val !== 'string') return null;
  const lower = val.trim().toLowerCase();
  return isValidExportFormat(lower) ? lower : null;
}

/**
 * Authoritative export permission check used on BOTH backend runtimes and frontend UI.
 * FREE: no exports.
 * PREMIUM: pdf, docx, pptx.
 * PRO / Admin: pdf, docx, pptx, scorm.
 */
export function checkExportPermission(params: {
  planId: PlanId;
  plan?: PlanConfig;
  isAdmin: boolean;
  format: ExportFormat;
}): { allowed: boolean; reason?: string; requiredPlan?: 'premium' | 'pro' } {
  if (params.isAdmin) {
    return { allowed: true };
  }

  const effectiveId: PlanId = params.plan?.id ?? params.planId;
  const exportFlagEnabled = params.plan ? params.plan.caracteristicas.exportacionCursos : effectiveId !== 'free';

  if (effectiveId === 'free' || !exportFlagEnabled) {
    return {
      allowed: false,
      requiredPlan: params.format === 'scorm' ? 'pro' : 'premium',
      reason:
        effectiveId === 'free'
          ? 'Tu plan FREE no incluye exportaciones. Actualiza a PREMIUM (PDF, DOCX, PPTX) o PRO (+ SCORM).'
          : `Las exportaciones no están habilitadas actualmente en tu plan ${params.plan?.nombre || effectiveId.toUpperCase()}.`,
    };
  }

  if (params.format === 'scorm' && effectiveId !== 'pro') {
    return {
      allowed: false,
      requiredPlan: 'pro',
      reason: 'La exportación SCORM compatible con LMS está disponible exclusivamente en el plan PRO.',
    };
  }

  return { allowed: true };
}

export function getAllowedExportFormats(params: {
  planId: PlanId;
  plan?: PlanConfig;
  isAdmin: boolean;
}): ExportFormat[] {
  return EXPORT_FORMATS.filter((format) =>
    checkExportPermission({
      planId: params.planId,
      plan: params.plan,
      isAdmin: params.isAdmin,
      format,
    }).allowed
  );
}

export function sanitizeExportFilename(rawTitle: string, format: ExportFormat): string {
  const base = String(rawTitle || 'curso-profesoria')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const safeBase = base || 'curso-profesoria';
  const ext = EXPORT_FORMAT_META[format].extension;
  const suffix = format === 'scorm' ? '-scorm' : '';
  return `${safeBase}${suffix}.${ext}`;
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function sanitizeAllowedEmails(raw: unknown, maxCount = 200): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
    ? raw.split(/[,;\n\r]+/)
    : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().toLowerCase();
    if (!clean || clean.length > 254 || !SIMPLE_EMAIL_RE.test(clean)) continue;
    if (seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxCount) break;
  }
  return out;
}

export function isValidCourseKey(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[a-zA-Z0-9_-]{3,120}$/.test(raw.trim());
}

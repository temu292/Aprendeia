import fs from 'node:fs';
import path from 'node:path';
import type { CourseModality, GeneratedCourse } from './src/types/course.ts';
import type {
  ExportLogEntry,
  PlanId,
  PublishedCourseDetail,
  PublishedCourseSummary,
} from './src/types/saas.ts';
import {
  isValidCourseKey,
  sanitizeAllowedEmails,
  type ExportFormat,
} from './shared/exportPermissions.ts';

const DATA_DIR = path.resolve(process.cwd(), '.saas-data');
const PUBLISHED_FILE = path.join(DATA_DIR, 'published-courses.json');
const EXPORTS_FILE = path.join(DATA_DIR, 'export-logs.json');

export type StudioStatus = 'draft' | 'published' | 'archived';
export type StudioAccess = 'private' | 'link' | 'restricted';

interface StoredPublishedCourse {
  id: string;
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  titulo: string;
  subtitulo: string;
  nivel: string;
  duracionEstimada: string;
  modalidad: CourseModality;
  organizacion: string;
  status: StudioStatus;
  accessMode: StudioAccess;
  allowedEmails: string[];
  course: GeneratedCourse;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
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

function countCourse(course: GeneratedCourse): { units: number; lessons: number } {
  const units = Array.isArray(course.unidades) ? course.unidades : [];
  let lessons = 0;
  for (const u of units) {
    if (Array.isArray(u.lecciones)) lessons += u.lecciones.length;
  }
  return { units: units.length, lessons };
}

function mapSummary(
  row: StoredPublishedCourse,
  viewerUid: string,
  viewerIsAdmin: boolean
): PublishedCourseSummary {
  const counts = countCourse(row.course);
  const isOwner = row.ownerUid === viewerUid;
  const canSeeEmails = isOwner || viewerIsAdmin;
  return {
    id: row.id,
    ownerUid: row.ownerUid,
    ownerEmail: canSeeEmails ? row.ownerEmail : undefined,
    ownerName: row.ownerName || undefined,
    titulo: row.titulo,
    subtitulo: row.subtitulo,
    nivel: row.nivel,
    duracionEstimada: row.duracionEstimada,
    modalidad: row.modalidad,
    organizacion: row.organizacion,
    status: row.status,
    accessMode: row.accessMode,
    allowedEmailsCount: row.allowedEmails.length,
    allowedEmails: canSeeEmails ? row.allowedEmails : undefined,
    totalUnits: counts.units,
    totalLessons: counts.lessons,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    publishedAt: row.publishedAt,
    isOwner,
  };
}

function canViewerAccess(
  row: StoredPublishedCourse,
  viewerUid: string,
  viewerEmail: string,
  viewerIsAdmin: boolean,
  viewerEmailVerified: boolean
): boolean {
  if (row.ownerUid === viewerUid || viewerIsAdmin) return true;
  if (row.status !== 'published') return false;
  if (row.accessMode === 'link') return true;
  if (row.accessMode === 'restricted' && viewerEmailVerified && viewerEmail) {
    return row.allowedEmails.includes(viewerEmail.trim().toLowerCase());
  }
  return false;
}

export function getPublishedCourseRawLocal(courseId: string): StoredPublishedCourse | null {
  if (!isValidCourseKey(courseId)) return null;
  const all = readJson<Record<string, StoredPublishedCourse>>(PUBLISHED_FILE, {});
  return all[courseId.trim()] ?? null;
}

export function upsertPublishedCourseLocal(params: {
  id: string;
  ownerUid: string;
  ownerEmail: string;
  ownerName?: string;
  isAdmin: boolean;
  course: GeneratedCourse;
  modalidad: CourseModality;
  organizacion: string;
  status: StudioStatus;
  accessMode: StudioAccess;
  allowedEmails: string[];
}): { ok: true; summary: PublishedCourseSummary } | { ok: false; status: number; error: string } {
  if (!isValidCourseKey(params.id)) {
    return { ok: false, status: 400, error: 'Identificador de curso inválido.' };
  }
  const cleanId = params.id.trim();
  const all = readJson<Record<string, StoredPublishedCourse>>(PUBLISHED_FILE, {});
  const existing = all[cleanId];
  if (existing && existing.ownerUid !== params.ownerUid && !params.isAdmin) {
    return { ok: false, status: 403, error: 'No tienes permiso para modificar este curso.' };
  }

  const now = new Date().toISOString();
  const safeEmails = sanitizeAllowedEmails(params.allowedEmails);
  const publishedAt =
    params.status === 'published' ? existing?.publishedAt ?? now : existing?.publishedAt ?? null;

  const normalizedCourse: GeneratedCourse = {
    ...params.course,
    estudio: {
      ...(params.course.estudio ?? {}),
      modalidad: params.modalidad,
      estado:
        params.status === 'published'
          ? 'publicado'
          : params.status === 'archived'
          ? 'archivado'
          : 'borrador',
      acceso:
        params.accessMode === 'link'
          ? 'enlace'
          : params.accessMode === 'restricted'
          ? 'restringido'
          : 'privado',
      organizacion: params.organizacion.slice(0, 120) || undefined,
      alumnosAutorizados: safeEmails,
      publicadoId: cleanId,
      publicadoEn: publishedAt ?? undefined,
      ultimaEdicionEn: now,
    },
  };

  const saved: StoredPublishedCourse = {
    id: cleanId,
    ownerUid: existing ? existing.ownerUid : params.ownerUid,
    ownerEmail: (existing?.ownerEmail ?? params.ownerEmail).slice(0, 254),
    ownerName: (existing?.ownerName ?? params.ownerName ?? '').slice(0, 120),
    titulo: String(params.course.titulo || 'Curso sin título').slice(0, 220),
    subtitulo: String(params.course.subtitulo || '').slice(0, 360),
    nivel: String(params.course.nivel || '').slice(0, 60),
    duracionEstimada: String(params.course.duracionEstimada || '').slice(0, 80),
    modalidad: params.modalidad,
    organizacion: params.organizacion.slice(0, 120),
    status: params.status,
    accessMode: params.accessMode,
    allowedEmails: safeEmails,
    course: normalizedCourse,
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
    publishedAt,
  };

  all[cleanId] = saved;
  writeJsonAtomic(PUBLISHED_FILE, all);
  return { ok: true, summary: mapSummary(saved, params.ownerUid, params.isAdmin) };
}

export function listOwnerPublishedCoursesLocal(
  ownerUid: string,
  isAdmin: boolean
): PublishedCourseSummary[] {
  const all = readJson<Record<string, StoredPublishedCourse>>(PUBLISHED_FILE, {});
  return Object.values(all)
    .filter((r) => r.ownerUid === ownerUid)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 100)
    .map((r) => mapSummary(r, ownerUid, isAdmin));
}

export function listSharedCoursesLocal(
  viewerUid: string,
  viewerEmail: string,
  viewerEmailVerified: boolean,
  viewerIsAdmin: boolean
): PublishedCourseSummary[] {
  const all = readJson<Record<string, StoredPublishedCourse>>(PUBLISHED_FILE, {});
  return Object.values(all)
    .filter(
      (r) =>
        r.ownerUid !== viewerUid &&
        canViewerAccess(r, viewerUid, viewerEmail, viewerIsAdmin, viewerEmailVerified)
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 100)
    .map((r) => mapSummary(r, viewerUid, viewerIsAdmin));
}

export function getPublishedCourseDetailLocal(
  courseId: string,
  viewerUid: string,
  viewerEmail: string,
  viewerEmailVerified: boolean,
  viewerIsAdmin: boolean
): { ok: true; detail: PublishedCourseDetail } | { ok: false; status: number; error: string } {
  const row = getPublishedCourseRawLocal(courseId);
  if (!row) {
    return { ok: false, status: 404, error: 'El curso solicitado no existe o no ha sido publicado.' };
  }
  if (!canViewerAccess(row, viewerUid, viewerEmail, viewerIsAdmin, viewerEmailVerified)) {
    return { ok: false, status: 403, error: 'No tienes autorización para acceder a este curso.' };
  }
  const isOwner = row.ownerUid === viewerUid || viewerIsAdmin;
  const safeCourse: GeneratedCourse = isOwner
    ? row.course
    : {
        ...row.course,
        estudio: row.course.estudio
          ? { ...row.course.estudio, alumnosAutorizados: undefined }
          : undefined,
      };
  return {
    ok: true,
    detail: { ...mapSummary(row, viewerUid, viewerIsAdmin), course: safeCourse },
  };
}

export function updatePublishedCourseAccessLocal(params: {
  courseId: string;
  requesterUid: string;
  isAdmin: boolean;
  status: StudioStatus;
  accessMode: StudioAccess;
  allowedEmails: string[];
}): { ok: true; summary: PublishedCourseSummary } | { ok: false; status: number; error: string } {
  const all = readJson<Record<string, StoredPublishedCourse>>(PUBLISHED_FILE, {});
  const existing = all[params.courseId.trim()];
  if (!existing) {
    return { ok: false, status: 404, error: 'Curso no encontrado.' };
  }
  if (existing.ownerUid !== params.requesterUid && !params.isAdmin) {
    return { ok: false, status: 403, error: 'Solo el propietario puede gestionar el acceso de este curso.' };
  }
  const now = new Date().toISOString();
  const safeEmails = sanitizeAllowedEmails(params.allowedEmails);
  const publishedAt =
    params.status === 'published' ? existing.publishedAt ?? now : existing.publishedAt;
  existing.status = params.status;
  existing.accessMode = params.accessMode;
  existing.allowedEmails = safeEmails;
  existing.updatedAt = now;
  existing.publishedAt = publishedAt;
  existing.course = {
    ...existing.course,
    estudio: {
      ...(existing.course.estudio ?? {}),
      estado:
        params.status === 'published'
          ? 'publicado'
          : params.status === 'archived'
          ? 'archivado'
          : 'borrador',
      acceso:
        params.accessMode === 'link'
          ? 'enlace'
          : params.accessMode === 'restricted'
          ? 'restringido'
          : 'privado',
      alumnosAutorizados: safeEmails,
      publicadoId: existing.id,
      publicadoEn: publishedAt ?? undefined,
      ultimaEdicionEn: now,
    },
  };
  all[existing.id] = existing;
  writeJsonAtomic(PUBLISHED_FILE, all);
  return { ok: true, summary: mapSummary(existing, params.requesterUid, params.isAdmin) };
}

export function deletePublishedCourseLocal(
  courseId: string,
  requesterUid: string,
  isAdmin: boolean
): { ok: true } | { ok: false; status: number; error: string } {
  const all = readJson<Record<string, StoredPublishedCourse>>(PUBLISHED_FILE, {});
  const existing = all[courseId.trim()];
  if (!existing) {
    return { ok: false, status: 404, error: 'Curso no encontrado.' };
  }
  if (existing.ownerUid !== requesterUid && !isAdmin) {
    return { ok: false, status: 403, error: 'Solo el propietario puede eliminar este curso.' };
  }
  delete all[existing.id];
  writeJsonAtomic(PUBLISHED_FILE, all);
  return { ok: true };
}

export function recordExportLogLocal(params: {
  uid: string;
  email?: string;
  planId: PlanId;
  courseId?: string;
  courseTitle: string;
  format: ExportFormat;
  status: 'ok' | 'blocked_plan' | 'blocked_owner' | 'error';
  sizeBytes?: number;
  errorCode?: string;
}): void {
  const list = readJson<ExportLogEntry[]>(EXPORTS_FILE, []);
  const now = new Date();
  list.unshift({
    id: `exp_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`,
    uid: params.uid,
    courseId: params.courseId,
    courseTitle: String(params.courseTitle || 'Curso').slice(0, 220),
    format: params.format,
    status: params.status,
    sizeBytes: Math.max(0, Math.round(params.sizeBytes ?? 0)),
    errorCode: params.errorCode,
    createdAt: now.toISOString(),
  });
  writeJsonAtomic(EXPORTS_FILE, list.slice(0, 1000));
}

export function listUserExportLogsLocal(uid: string): ExportLogEntry[] {
  const list = readJson<ExportLogEntry[]>(EXPORTS_FILE, []);
  return list.filter((e) => e.uid === uid).slice(0, 30);
}

import type { CourseModality, GeneratedCourse } from '../src/types/course.ts';
import type {
  ExportLogEntry,
  PlanId,
  PublishedCourseDetail,
  PublishedCourseSummary,
} from '../src/types/saas.ts';
import {
  isValidCourseKey,
  sanitizeAllowedEmails,
  type ExportFormat,
} from '../shared/exportPermissions.ts';
import type { D1Database } from './types.ts';

export type StudioDbStatus = 'draft' | 'published' | 'archived';
export type StudioDbAccess = 'private' | 'link' | 'restricted';

interface PublishedCourseRow {
  id: string;
  owner_uid: string;
  owner_email: string | null;
  owner_name: string | null;
  titulo: string;
  subtitulo: string;
  nivel: string;
  duracion_estimada: string;
  modalidad: CourseModality;
  organizacion: string;
  status: StudioDbStatus;
  access_mode: StudioDbAccess;
  allowed_emails_json: string;
  course_json: string;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

interface ExportLogRow {
  id: string;
  uid: string;
  email: string | null;
  plan_id: PlanId;
  course_id: string | null;
  course_title: string;
  format: ExportFormat;
  status: 'ok' | 'blocked_plan' | 'blocked_owner' | 'error';
  size_bytes: number;
  error_code: string | null;
  created_at: string;
}

function parseEmails(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return sanitizeAllowedEmails(parsed);
  } catch {
    return [];
  }
}

function parseCourseJson(raw: string): GeneratedCourse | null {
  try {
    const parsed = JSON.parse(raw) as GeneratedCourse;
    if (parsed && typeof parsed.titulo === 'string' && Array.isArray(parsed.unidades)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function countFromCourse(course: GeneratedCourse | null): { units: number; lessons: number } {
  if (!course || !Array.isArray(course.unidades)) return { units: 0, lessons: 0 };
  let lessons = 0;
  for (const u of course.unidades) {
    if (Array.isArray(u.lecciones)) lessons += u.lecciones.length;
  }
  return { units: course.unidades.length, lessons };
}

function mapSummary(
  row: PublishedCourseRow,
  viewerUid: string,
  viewerIsAdmin: boolean
): PublishedCourseSummary {
  const allowed = parseEmails(row.allowed_emails_json);
  const parsedCourse = parseCourseJson(row.course_json);
  const counts = countFromCourse(parsedCourse);
  const isOwner = row.owner_uid === viewerUid;
  const canSeeEmails = isOwner || viewerIsAdmin;
  return {
    id: row.id,
    ownerUid: row.owner_uid,
    ownerEmail: canSeeEmails ? row.owner_email ?? undefined : undefined,
    ownerName: row.owner_name ?? undefined,
    titulo: row.titulo,
    subtitulo: row.subtitulo,
    nivel: row.nivel,
    duracionEstimada: row.duracion_estimada,
    modalidad: row.modalidad,
    organizacion: row.organizacion,
    status: row.status,
    accessMode: row.access_mode,
    allowedEmailsCount: allowed.length,
    allowedEmails: canSeeEmails ? allowed : undefined,
    totalUnits: counts.units,
    totalLessons: counts.lessons,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
    isOwner,
  };
}

export async function getPublishedCourseRowByIdInD1(
  db: D1Database,
  courseId: string
): Promise<PublishedCourseRow | null> {
  if (!isValidCourseKey(courseId)) return null;
  return db
    .prepare('SELECT * FROM published_courses WHERE id = ?')
    .bind(courseId.trim())
    .first<PublishedCourseRow>();
}

export function canViewerAccessCourse(
  row: PublishedCourseRow,
  viewerUid: string,
  viewerEmail: string,
  viewerIsAdmin: boolean,
  viewerEmailVerified: boolean
): boolean {
  if (row.owner_uid === viewerUid || viewerIsAdmin) return true;
  if (row.status !== 'published') return false;
  if (row.access_mode === 'link') return true;
  if (row.access_mode === 'restricted' && viewerEmailVerified && viewerEmail) {
    const allowed = parseEmails(row.allowed_emails_json);
    return allowed.includes(viewerEmail.trim().toLowerCase());
  }
  return false;
}

export async function upsertPublishedCourseInD1(
  db: D1Database,
  params: {
    id: string;
    ownerUid: string;
    ownerEmail: string;
    ownerName?: string;
    isAdmin: boolean;
    course: GeneratedCourse;
    modalidad: CourseModality;
    organizacion: string;
    status: StudioDbStatus;
    accessMode: StudioDbAccess;
    allowedEmails: string[];
  }
): Promise<{ ok: true; summary: PublishedCourseSummary } | { ok: false; status: number; error: string }> {
  if (!isValidCourseKey(params.id)) {
    return { ok: false, status: 400, error: 'Identificador de curso inválido.' };
  }
  const cleanId = params.id.trim();
  const existing = await getPublishedCourseRowByIdInD1(db, cleanId);
  if (existing && existing.owner_uid !== params.ownerUid && !params.isAdmin) {
    return { ok: false, status: 403, error: 'No tienes permiso para modificar este curso.' };
  }

  const now = new Date().toISOString();
  const safeEmails = sanitizeAllowedEmails(params.allowedEmails);
  const publishedAt =
    params.status === 'published'
      ? existing?.published_at ?? now
      : existing?.published_at ?? null;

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

  await db
    .prepare(
      `INSERT INTO published_courses
         (id, owner_uid, owner_email, owner_name, titulo, subtitulo, nivel, duracion_estimada, modalidad, organizacion, status, access_mode, allowed_emails_json, course_json, created_at, updated_at, published_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         titulo = excluded.titulo,
         subtitulo = excluded.subtitulo,
         nivel = excluded.nivel,
         duracion_estimada = excluded.duracion_estimada,
         modalidad = excluded.modalidad,
         organizacion = excluded.organizacion,
         status = excluded.status,
         access_mode = excluded.access_mode,
         allowed_emails_json = excluded.allowed_emails_json,
         course_json = excluded.course_json,
         updated_at = excluded.updated_at,
         published_at = excluded.published_at`
    )
    .bind(
      cleanId,
      existing ? existing.owner_uid : params.ownerUid,
      (existing?.owner_email ?? params.ownerEmail).slice(0, 254),
      (existing?.owner_name ?? params.ownerName ?? '').slice(0, 120),
      String(params.course.titulo || 'Curso sin título').slice(0, 220),
      String(params.course.subtitulo || '').slice(0, 360),
      String(params.course.nivel || '').slice(0, 60),
      String(params.course.duracionEstimada || '').slice(0, 80),
      params.modalidad,
      params.organizacion.slice(0, 120),
      params.status,
      params.accessMode,
      JSON.stringify(safeEmails),
      JSON.stringify(normalizedCourse),
      existing ? existing.created_at : now,
      now,
      publishedAt
    )
    .run();

  const saved = await getPublishedCourseRowByIdInD1(db, cleanId);
  if (!saved) {
    return { ok: false, status: 500, error: 'No se pudo recuperar el curso guardado.' };
  }
  return { ok: true, summary: mapSummary(saved, params.ownerUid, params.isAdmin) };
}

export async function listOwnerPublishedCoursesInD1(
  db: D1Database,
  ownerUid: string,
  isAdmin: boolean
): Promise<PublishedCourseSummary[]> {
  const { results } = await db
    .prepare(
      'SELECT * FROM published_courses WHERE owner_uid = ? ORDER BY updated_at DESC LIMIT 100'
    )
    .bind(ownerUid)
    .all<PublishedCourseRow>();
  return results.map((r) => mapSummary(r, ownerUid, isAdmin));
}

export async function listSharedCoursesForUserInD1(
  db: D1Database,
  viewerUid: string,
  viewerEmail: string,
  viewerEmailVerified: boolean,
  viewerIsAdmin: boolean
): Promise<PublishedCourseSummary[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM published_courses
       WHERE status = 'published' AND owner_uid != ?
       ORDER BY updated_at DESC LIMIT 100`
    )
    .bind(viewerUid)
    .all<PublishedCourseRow>();

  return results
    .filter((row) =>
      canViewerAccessCourse(row, viewerUid, viewerEmail, viewerIsAdmin, viewerEmailVerified)
    )
    .map((row) => mapSummary(row, viewerUid, viewerIsAdmin));
}

export async function getPublishedCourseDetailForViewerInD1(
  db: D1Database,
  courseId: string,
  viewerUid: string,
  viewerEmail: string,
  viewerEmailVerified: boolean,
  viewerIsAdmin: boolean
): Promise<{ ok: true; detail: PublishedCourseDetail } | { ok: false; status: number; error: string }> {
  const row = await getPublishedCourseRowByIdInD1(db, courseId);
  if (!row) {
    return { ok: false, status: 404, error: 'El curso solicitado no existe o no ha sido publicado.' };
  }
  if (!canViewerAccessCourse(row, viewerUid, viewerEmail, viewerIsAdmin, viewerEmailVerified)) {
    return { ok: false, status: 403, error: 'No tienes autorización para acceder a este curso.' };
  }
  const course = parseCourseJson(row.course_json);
  if (!course) {
    return { ok: false, status: 500, error: 'Los datos del curso publicado están dañados.' };
  }
  // Never leak allowed emails list to non-owners inside embedded course.estudio
  const isOwner = row.owner_uid === viewerUid || viewerIsAdmin;
  const safeCourse: GeneratedCourse = isOwner
    ? course
    : {
        ...course,
        estudio: course.estudio
          ? { ...course.estudio, alumnosAutorizados: undefined }
          : undefined,
      };
  return {
    ok: true,
    detail: {
      ...mapSummary(row, viewerUid, viewerIsAdmin),
      course: safeCourse,
    },
  };
}

export async function updatePublishedCourseAccessInD1(
  db: D1Database,
  params: {
    courseId: string;
    requesterUid: string;
    isAdmin: boolean;
    status: StudioDbStatus;
    accessMode: StudioDbAccess;
    allowedEmails: string[];
  }
): Promise<{ ok: true; summary: PublishedCourseSummary } | { ok: false; status: number; error: string }> {
  const existing = await getPublishedCourseRowByIdInD1(db, params.courseId);
  if (!existing) {
    return { ok: false, status: 404, error: 'Curso no encontrado.' };
  }
  if (existing.owner_uid !== params.requesterUid && !params.isAdmin) {
    return { ok: false, status: 403, error: 'Solo el propietario puede gestionar el acceso de este curso.' };
  }

  const now = new Date().toISOString();
  const safeEmails = sanitizeAllowedEmails(params.allowedEmails);
  const publishedAt =
    params.status === 'published' ? existing.published_at ?? now : existing.published_at;

  const parsedCourse = parseCourseJson(existing.course_json);
  const updatedCourseJson = parsedCourse
    ? JSON.stringify({
        ...parsedCourse,
        estudio: {
          ...(parsedCourse.estudio ?? {}),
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
      })
    : existing.course_json;

  await db
    .prepare(
      `UPDATE published_courses
       SET status = ?, access_mode = ?, allowed_emails_json = ?, course_json = ?, updated_at = ?, published_at = ?
       WHERE id = ?`
    )
    .bind(
      params.status,
      params.accessMode,
      JSON.stringify(safeEmails),
      updatedCourseJson,
      now,
      publishedAt,
      existing.id
    )
    .run();

  const updated = await getPublishedCourseRowByIdInD1(db, existing.id);
  if (!updated) {
    return { ok: false, status: 500, error: 'No se pudo actualizar el acceso.' };
  }
  return { ok: true, summary: mapSummary(updated, params.requesterUid, params.isAdmin) };
}

export async function deletePublishedCourseInD1(
  db: D1Database,
  courseId: string,
  requesterUid: string,
  isAdmin: boolean
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const existing = await getPublishedCourseRowByIdInD1(db, courseId);
  if (!existing) {
    return { ok: false, status: 404, error: 'Curso no encontrado.' };
  }
  if (existing.owner_uid !== requesterUid && !isAdmin) {
    return { ok: false, status: 403, error: 'Solo el propietario puede eliminar este curso.' };
  }
  await db.prepare('DELETE FROM published_courses WHERE id = ?').bind(existing.id).run();
  return { ok: true };
}

export async function recordExportLogInD1(
  db: D1Database,
  params: {
    uid: string;
    email?: string;
    planId: PlanId;
    courseId?: string;
    courseTitle: string;
    format: ExportFormat;
    status: 'ok' | 'blocked_plan' | 'blocked_owner' | 'error';
    sizeBytes?: number;
    errorCode?: string;
  }
): Promise<void> {
  try {
    const now = new Date();
    const id = `exp_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`;
    await db
      .prepare(
        `INSERT INTO export_logs
           (id, uid, email, plan_id, course_id, course_title, format, status, size_bytes, error_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        params.uid,
        params.email ?? null,
        params.planId,
        params.courseId ?? null,
        String(params.courseTitle || 'Curso').slice(0, 220),
        params.format,
        params.status,
        Math.max(0, Math.round(params.sizeBytes ?? 0)),
        params.errorCode ? String(params.errorCode).slice(0, 60) : null,
        now.toISOString()
      )
      .run();
  } catch {
    // Non-blocking audit log write (e.g. if migration 0002 hasn't been applied yet)
  }
}

export async function listUserExportLogsInD1(
  db: D1Database,
  uid: string
): Promise<ExportLogEntry[]> {
  try {
    const { results } = await db
      .prepare(
        'SELECT * FROM export_logs WHERE uid = ? ORDER BY created_at DESC LIMIT 30'
      )
      .bind(uid)
      .all<ExportLogRow>();
    return results.map((r) => ({
      id: r.id,
      uid: r.uid,
      courseId: r.course_id ?? undefined,
      courseTitle: r.course_title,
      format: r.format,
      status: r.status,
      sizeBytes: Number(r.size_bytes || 0),
      errorCode: r.error_code ?? undefined,
      createdAt: r.created_at,
    }));
  } catch {
    return [];
  }
}

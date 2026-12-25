import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileArchive,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  Lock,
  Presentation,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { DEMO_COURSES } from '../lib/demoCourses';
import { listUserCourses } from '../lib/saasService';
import { formatDateTimeEs } from '../lib/saasDefaults';
import {
  checkExportPermission,
  EXPORT_FORMAT_META,
  EXPORT_FORMATS,
  sanitizeExportFilename,
  type ExportFormat,
} from '../../shared/exportPermissions';
import type { GeneratedCourse } from '../types/course';
import type { ExportLogEntry, SavedCourseRecord } from '../types/saas';

interface SelectableExportCourse {
  key: string;
  courseId?: string;
  ownerUid?: string;
  title: string;
  subtitle: string;
  sourceLabel: string;
  course: GeneratedCourse;
}

interface ExportsViewProps {
  mode: 'classroom' | 'standalone';
  activeCourse?: GeneratedCourse | null;
  activeCourseId?: string | null;
  activeCourseOwnerUid?: string | null;
  isOwner?: boolean;
  onOpenPlans?: () => void;
  onOpenAuth?: () => void;
}

const FORMAT_ICONS: Record<ExportFormat, typeof FileText> = {
  pdf: FileText,
  docx: FileSpreadsheet,
  pptx: Presentation,
  scorm: FileArchive,
};

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function ExportsView({
  mode,
  activeCourse,
  activeCourseId,
  activeCourseOwnerUid,
  isOwner = true,
  onOpenPlans,
  onOpenAuth,
}: ExportsViewProps) {
  const { firebaseUser, effectivePlan, isAdmin, apiFetch } = useAuth();
  const [cloudCourses, setCloudCourses] = useState<SavedCourseRecord[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [includeAnswerKey, setIncludeAnswerKey] = useState(true);
  const [downloadingFormat, setDownloadingFormat] = useState<ExportFormat | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<ExportLogEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadHistory = async () => {
    if (!firebaseUser) {
      setHistory([]);
      return;
    }
    setLoadingHistory(true);
    try {
      const res = await apiFetch('/api/courses/exports/history');
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (data && Array.isArray(data.exports)) {
        setHistory(data.exports as ExportLogEntry[]);
      }
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, [firebaseUser?.uid]);

  useEffect(() => {
    if (mode !== 'standalone' || !firebaseUser) {
      setCloudCourses([]);
      return;
    }
    let mounted = true;
    setLoadingCourses(true);
    listUserCourses(firebaseUser.uid)
      .then((list) => {
        if (mounted) setCloudCourses(list);
      })
      .catch(() => {
        if (mounted) setCloudCourses([]);
      })
      .finally(() => {
        if (mounted) setLoadingCourses(false);
      });
    return () => {
      mounted = false;
    };
  }, [mode, firebaseUser?.uid]);

  const selectableCourses = useMemo<SelectableExportCourse[]>(() => {
    if (mode === 'classroom' && activeCourse) {
      return [
        {
          key: 'active',
          courseId: activeCourse.estudio?.publicadoId ?? activeCourseId ?? undefined,
          ownerUid: activeCourseOwnerUid ?? undefined,
          title: activeCourse.titulo,
          subtitle: `${activeCourse.unidades.length} unidades · ${activeCourse.nivel}`,
          sourceLabel: 'Curso abierto',
          course: activeCourse,
        },
      ];
    }

    const items: SelectableExportCourse[] = [];
    const seen = new Set<string>();

    for (const rec of cloudCourses) {
      items.push({
        key: `cloud:${rec.courseId}`,
        courseId: rec.payload.estudio?.publicadoId ?? rec.courseId,
        ownerUid: rec.ownerUid,
        title: rec.titulo,
        subtitle: `${rec.totalLessons} lecciones · ${rec.nivel || 'General'}`,
        sourceLabel: rec.esDemo ? 'Demo guardada' : 'Tu curso guardado',
        course: rec.payload,
      });
      seen.add(rec.titulo);
    }

    if (activeCourse && !seen.has(activeCourse.titulo) && isOwner) {
      items.push({
        key: 'local:active',
        courseId: activeCourse.estudio?.publicadoId ?? activeCourseId ?? undefined,
        ownerUid: activeCourseOwnerUid ?? undefined,
        title: activeCourse.titulo,
        subtitle: `${activeCourse.unidades.length} unidades · ${activeCourse.nivel}`,
        sourceLabel: 'Curso local',
        course: activeCourse,
      });
      seen.add(activeCourse.titulo);
    }

    for (const demo of DEMO_COURSES) {
      if (seen.has(demo.course.titulo)) continue;
      items.push({
        key: `demo:${demo.id}`,
        courseId: undefined,
        ownerUid: undefined,
        title: demo.course.titulo,
        subtitle: `${demo.categoria} · ${demo.etiquetaNivel}`,
        sourceLabel: 'Demo',
        course: demo.course,
      });
    }

    return items;
  }, [mode, activeCourse, activeCourseId, activeCourseOwnerUid, isOwner, cloudCourses]);

  useEffect(() => {
    if (!selectableCourses.length) {
      setSelectedKey('');
      return;
    }
    if (!selectedKey || !selectableCourses.some((c) => c.key === selectedKey)) {
      setSelectedKey(selectableCourses[0].key);
    }
  }, [selectableCourses, selectedKey]);

  const selectedCourse = selectableCourses.find((c) => c.key === selectedKey) ?? null;
  const blockedAsNonOwner = mode === 'classroom' && !isOwner && !isAdmin;

  const handleExport = async (format: ExportFormat) => {
    setError(null);
    setSuccessMsg(null);

    if (!firebaseUser) {
      onOpenAuth?.();
      return;
    }
    if (!selectedCourse) {
      setError('Selecciona un curso antes de generar la descarga.');
      return;
    }
    if (blockedAsNonOwner) {
      setError('Solo el propietario del curso puede exportarlo.');
      return;
    }

    const perm = checkExportPermission({
      planId: effectivePlan.id,
      plan: effectivePlan,
      isAdmin,
      format,
    });
    if (!perm.allowed) {
      setError(perm.reason || 'Tu plan actual no incluye este formato de exportación.');
      return;
    }

    setDownloadingFormat(format);
    try {
      const res = await apiFetch('/api/courses/export', {
        method: 'POST',
        body: JSON.stringify({
          format,
          course: selectedCourse.course,
          courseId: selectedCourse.courseId,
          ownerUid: selectedCourse.ownerUid,
          includeAnswerKey,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(
          data && typeof data.error === 'string'
            ? data.error
            : 'No se pudo generar el archivo de exportación.'
        );
      }

      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const match = cd.match(/filename="([^"]+)"/i);
      const filename = match?.[1] || sanitizeExportFilename(selectedCourse.title, format);

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setSuccessMsg(`Descarga completada: ${filename} (${formatFileSize(blob.size)}).`);
      void loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al descargar el archivo.');
    } finally {
      setDownloadingFormat(null);
    }
  };

  return (
    <div
      className={
        mode === 'standalone'
          ? 'mx-auto max-w-6xl px-5 sm:px-8 lg:px-10 py-10 space-y-8'
          : 'space-y-8'
      }
    >
      <header className="space-y-2">
        <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
          Exportaciones · Plan {effectivePlan.nombre}
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Exportaciones
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
          Genera archivos reales y descargables en servidor para compartir tus cursos,
          presentarlos en clase o cargarlos en una plataforma LMS compatible con SCORM 1.2.
        </p>
      </header>

      {/* Plan entitlement summary */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#141624] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 text-xs sm:text-sm">
          <ShieldCheck className="h-5 w-5 text-violet-600 dark:text-violet-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-slate-900 dark:text-white">
              Permisos verificados en servidor según tu plan
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              FREE: sin exportaciones (cursos demo incluidos) · PREMIUM: PDF, DOCX y PPTX · PRO: PDF, DOCX, PPTX y SCORM.
            </p>
          </div>
        </div>
        {onOpenPlans && !isAdmin && effectivePlan.id !== 'pro' && (
          <button
            type="button"
            onClick={onOpenPlans}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ver planes
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </section>

      {blockedAsNonOwner && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs sm:text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">
          <Lock className="h-5 w-5 shrink-0 mt-0.5" />
          <p>
            Estás consultando un curso compartido por otro autor en modo lectura. Solo el
            propietario del curso puede generar descargas y exportaciones.
          </p>
        </div>
      )}

      {!firebaseUser && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-violet-200 bg-violet-50/70 p-4 text-xs sm:text-sm text-slate-800 dark:border-violet-800/70 dark:bg-violet-950/30 dark:text-slate-200">
          <p>Inicia sesión para verificar tu plan y descargar exportaciones reales.</p>
          {onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Iniciar sesión
            </button>
          )}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Course selector & options */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#141624] space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-8 space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Curso a exportar
            </label>
            {loadingCourses ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 py-2.5">
                <Loader2 className="h-4 w-4 animate-spin" />
                Cargando tus cursos…
              </div>
            ) : (
              <select
                value={selectedKey}
                onChange={(e) => setSelectedKey(e.target.value)}
                disabled={mode === 'classroom'}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0F111C] dark:text-white focus:border-violet-500 focus:outline-none disabled:opacity-80"
              >
                {selectableCourses.map((c) => (
                  <option key={c.key} value={c.key}>
                    [{c.sourceLabel}] {c.title} — {c.subtitle}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="md:col-span-4 flex items-center md:justify-end">
            <label className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none py-2.5">
              <input
                type="checkbox"
                checked={includeAnswerKey}
                onChange={(e) => setIncludeAnswerKey(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-violet-600 focus:ring-violet-500"
              />
              Incluir clave de respuestas
            </label>
          </div>
        </div>
      </section>

      {/* Format cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {EXPORT_FORMATS.map((fmt) => {
          const meta = EXPORT_FORMAT_META[fmt];
          const Icon = FORMAT_ICONS[fmt];
          const perm = checkExportPermission({
            planId: effectivePlan.id,
            plan: effectivePlan,
            isAdmin,
            format: fmt,
          });
          const isBusy = downloadingFormat === fmt;
          const canDownload = perm.allowed && !blockedAsNonOwner && Boolean(selectedCourse);

          return (
            <article
              key={fmt}
              className={`rounded-3xl border p-6 flex flex-col justify-between gap-5 transition-colors ${
                perm.allowed
                  ? 'bg-white border-slate-200/80 dark:bg-[#141624] dark:border-slate-800 shadow-[0_8px_28px_-18px_rgba(76,29,149,0.14)]'
                  : 'bg-slate-50/70 border-slate-200/80 dark:bg-[#0F111C]/70 dark:border-slate-800/80'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-2xl ${
                        perm.allowed
                          ? 'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300'
                          : 'bg-slate-200/80 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">
                        {meta.label}
                      </h2>
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Archivo .{meta.extension} · Desde plan {meta.requiredPlan.toUpperCase()}
                      </p>
                    </div>
                  </div>
                  {!perm.allowed && (
                    <Lock className="h-4 w-4 text-slate-400 shrink-0 mt-1" />
                  )}
                </div>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {meta.shortDesc}
                </p>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                {perm.allowed ? (
                  <button
                    type="button"
                    disabled={!canDownload || downloadingFormat !== null}
                    onClick={() => handleExport(fmt)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {isBusy ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Generando {meta.label}…
                      </>
                    ) : (
                      <>
                        <Download className="h-3.5 w-3.5" />
                        Descargar {meta.label}
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenPlans}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:border-violet-400 hover:text-violet-700 dark:border-slate-700 dark:bg-[#141624] dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Disponible en {meta.requiredPlan.toUpperCase()}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </section>

      {/* Export history */}
      {firebaseUser && (
        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#141624] space-y-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-violet-600 dark:text-violet-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Historial de exportaciones
            </h2>
          </div>
          {loadingHistory ? (
            <div className="flex items-center gap-2 text-xs text-slate-500 py-4">
              <Loader2 className="h-4 w-4 animate-spin" />
              Consultando historial…
            </div>
          ) : history.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              Todavía no has generado ninguna exportación en tu cuenta.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-4 font-semibold">Curso</th>
                    <th className="py-2 pr-4 font-semibold">Formato</th>
                    <th className="py-2 pr-4 font-semibold">Tamaño</th>
                    <th className="py-2 pr-4 font-semibold">Estado</th>
                    <th className="py-2 font-semibold">Fecha</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {history.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-white max-w-[260px] truncate">
                        {entry.courseTitle}
                      </td>
                      <td className="py-2.5 pr-4 uppercase font-semibold text-violet-700 dark:text-violet-400">
                        {entry.format}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-500 dark:text-slate-400">
                        {formatFileSize(entry.sizeBytes)}
                      </td>
                      <td className="py-2.5 pr-4">
                        <span
                          className={
                            entry.status === 'ok'
                              ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                              : entry.status === 'blocked_plan' || entry.status === 'blocked_owner'
                              ? 'font-semibold text-amber-700 dark:text-amber-400'
                              : 'font-semibold text-rose-700 dark:text-rose-400'
                          }
                        >
                          {entry.status === 'ok'
                            ? 'Completada'
                            : entry.status === 'blocked_plan'
                            ? 'Bloqueada por plan'
                            : entry.status === 'blocked_owner'
                            ? 'Sin permiso'
                            : 'Error'}
                        </span>
                      </td>
                      <td className="py-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDateTimeEs(entry.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

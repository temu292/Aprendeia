import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Globe,
  Link2,
  Loader2,
  Lock,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import type {
  CourseAccessMode,
  CourseModality,
  CoursePublicationStatus,
  GeneratedCourse,
} from '../types/course';
import type { PublishedCourseSummary } from '../types/saas';

interface CoursePublishModalProps {
  open: boolean;
  course: GeneratedCourse;
  courseId?: string | null;
  onClose: () => void;
  onPublished: (updatedCourse: GeneratedCourse, summary: PublishedCourseSummary) => void;
  onOpenAuth?: () => void;
}

type DbStatus = 'draft' | 'published' | 'archived';
type DbAccess = 'private' | 'link' | 'restricted';

function toDbStatus(status?: CoursePublicationStatus): DbStatus {
  if (status === 'publicado') return 'published';
  if (status === 'archivado') return 'archived';
  return 'draft';
}

function fromDbStatus(status: DbStatus): CoursePublicationStatus {
  if (status === 'published') return 'publicado';
  if (status === 'archived') return 'archivado';
  return 'borrador';
}

function toDbAccess(access?: CourseAccessMode): DbAccess {
  if (access === 'enlace') return 'link';
  if (access === 'restringido') return 'restricted';
  return 'private';
}

function fromDbAccess(access: DbAccess): CourseAccessMode {
  if (access === 'link') return 'enlace';
  if (access === 'restricted') return 'restringido';
  return 'privado';
}

export default function CoursePublishModal({
  open,
  course,
  courseId,
  onClose,
  onPublished,
  onOpenAuth,
}: CoursePublishModalProps) {
  const { firebaseUser, apiFetch } = useAuth();
  const [status, setStatus] = useState<DbStatus>('draft');
  const [accessMode, setAccessMode] = useState<DbAccess>('private');
  const [modalidad, setModalidad] = useState<CourseModality>('personal');
  const [organizacion, setOrganizacion] = useState('');
  const [emailsText, setEmailsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedSummary, setSavedSummary] = useState<PublishedCourseSummary | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStatus(toDbStatus(course.estudio?.estado));
    setAccessMode(toDbAccess(course.estudio?.acceso));
    setModalidad(course.estudio?.modalidad ?? 'personal');
    setOrganizacion(course.estudio?.organizacion ?? '');
    setEmailsText((course.estudio?.alumnosAutorizados ?? []).join('\n'));
    setError(null);
    setSavedSummary(null);
    setCopied(false);
  }, [open, course]);

  if (!open) return null;

  const activePubId = savedSummary?.id ?? course.estudio?.publicadoId ?? courseId ?? undefined;
  const shareUrl =
    activePubId && typeof window !== 'undefined'
      ? `${window.location.origin}/?curso=${encodeURIComponent(activePubId)}`
      : null;

  const handleSave = async () => {
    if (!firebaseUser) {
      onOpenAuth?.();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const allowedEmails = emailsText
        .split(/[,;\n\r]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

      const res = await apiFetch('/api/studio/courses/publish', {
        method: 'POST',
        body: JSON.stringify({
          id: course.estudio?.publicadoId ?? courseId ?? undefined,
          course,
          modalidad,
          organizacion: organizacion.trim(),
          status,
          accessMode,
          allowedEmails: accessMode === 'restricted' ? allowedEmails : [],
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data && typeof data.error === 'string'
            ? data.error
            : 'No se pudo guardar el estado de publicación.'
        );
      }

      const summary = data.course as PublishedCourseSummary;
      setSavedSummary(summary);

      const updatedCourse: GeneratedCourse = {
        ...course,
        estudio: {
          ...course.estudio,
          modalidad: summary.modalidad,
          organizacion: summary.organizacion || undefined,
          estado: fromDbStatus(summary.status),
          acceso: fromDbAccess(summary.accessMode),
          alumnosAutorizados: summary.allowedEmails ?? allowedEmails,
          publicadoId: summary.id,
          publicadoEn: summary.publishedAt ?? course.estudio?.publicadoEn,
          ultimaEdicionEn: summary.updatedAt,
        },
      };
      onPublished(updatedCourse, summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al publicar el curso.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="publish-modal-title"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#141624]">
        <header className="flex items-center justify-between gap-4 border-b border-slate-200/80 px-6 py-4 dark:border-slate-800">
          <div>
            <h2
              id="publish-modal-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              Publicación y acceso de alumnos
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Guarda como borrador o publica dentro de ProfesorIA controlando quién puede entrar.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="max-h-[75vh] overflow-y-auto p-6 space-y-5">
          {!firebaseUser && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">
              Inicia sesión para publicar el curso y gestionar el acceso de alumnos desde el servidor.
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Modality & organization */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Modalidad del curso
              </label>
              <select
                value={modalidad}
                onChange={(e) => setModalidad(e.target.value as CourseModality)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0F111C] dark:text-white focus:border-violet-500 focus:outline-none"
              >
                <option value="personal">Aprendizaje personal</option>
                <option value="propio">Enseñar mis conocimientos</option>
                <option value="corporativo">Formación de empleados y equipos</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Organización o academia (opcional)
              </label>
              <input
                type="text"
                value={organizacion}
                onChange={(e) => setOrganizacion(e.target.value)}
                placeholder="Ej.: Departamento de Operaciones"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0F111C] dark:text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Publication status */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Estado de publicación
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'draft', label: 'Borrador', desc: 'Solo visible para ti' },
                  { id: 'published', label: 'Publicado', desc: 'Disponible según acceso' },
                  { id: 'archived', label: 'Archivado', desc: 'Cerrado a alumnos' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatus(opt.id)}
                  className={`rounded-2xl border p-3 text-left transition-colors cursor-pointer ${
                    status === opt.id
                      ? 'border-violet-500 bg-violet-50/80 dark:border-violet-500 dark:bg-violet-950/35'
                      : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-[#0F111C]'
                  }`}
                >
                  <p className="text-xs font-bold text-slate-900 dark:text-white">{opt.label}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {opt.desc}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Access control */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Control de acceso de alumnos
            </label>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setAccessMode('private')}
                className={`flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors cursor-pointer ${
                  accessMode === 'private'
                    ? 'border-violet-500 bg-violet-50/70 dark:bg-violet-950/30'
                    : 'border-slate-200 dark:border-slate-700 dark:bg-[#0F111C]'
                }`}
              >
                <Lock className="h-4 w-4 text-slate-600 dark:text-slate-300 mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">Privado</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Únicamente tú puedes abrir, editar y exportar este curso.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setAccessMode('link')}
                className={`flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors cursor-pointer ${
                  accessMode === 'link'
                    ? 'border-violet-500 bg-violet-50/70 dark:bg-violet-950/30'
                    : 'border-slate-200 dark:border-slate-700 dark:bg-[#0F111C]'
                }`}
              >
                <Globe className="h-4 w-4 text-violet-600 dark:text-violet-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Enlace directo en ProfesorIA
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Cualquier alumno con sesión iniciada que reciba el enlace podrá consultarlo en modo lectura.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setAccessMode('restricted')}
                className={`flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors cursor-pointer ${
                  accessMode === 'restricted'
                    ? 'border-violet-500 bg-violet-50/70 dark:bg-violet-950/30'
                    : 'border-slate-200 dark:border-slate-700 dark:bg-[#0F111C]'
                }`}
              >
                <Users className="h-4 w-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Restringido por correos autorizados
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Solo los alumnos o empleados cuya cuenta coincida con la lista tendrán acceso.
                  </p>
                </div>
              </button>
            </div>
          </div>

          {accessMode === 'restricted' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Correos autorizados (uno por línea o separados por comas)
              </label>
              <textarea
                rows={4}
                value={emailsText}
                onChange={(e) => setEmailsText(e.target.value)}
                placeholder={'ana@empresa.com\nluis@empresa.com'}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-[#0F111C] dark:text-slate-100 focus:border-violet-500 focus:outline-none"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                La lista de correos nunca se expone a los alumnos ni a terceros.
              </p>
            </div>
          )}

          {savedSummary && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 space-y-2.5 dark:border-emerald-800/70 dark:bg-emerald-950/30">
              <p className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                <Check className="h-4 w-4" />
                Configuración guardada correctamente en el servidor
              </p>
              {savedSummary.status === 'published' &&
                savedSummary.accessMode !== 'private' &&
                shareUrl && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="flex-1 inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs text-slate-700 dark:border-emerald-900 dark:bg-[#0F111C] dark:text-slate-200 overflow-hidden">
                      <Link2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate">{shareUrl}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? 'Copiado' : 'Copiar enlace'}
                    </button>
                  </div>
                )}
            </div>
          )}
        </div>

        <footer className="flex items-center justify-end gap-3 border-t border-slate-200/80 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-[#0F111C]/70">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#141624] dark:text-slate-200 cursor-pointer"
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !firebaseUser}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-5 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60 cursor-pointer"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Guardar publicación
          </button>
        </footer>
      </div>
    </div>
  );
}

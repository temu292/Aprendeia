import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Check,
  Clock,
  CloudUpload,
  CreditCard,
  Download,
  GraduationCap,
  History,
  Loader2,
  Pencil,
  Share2,
  Shield,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import {
  deleteUserCourse,
  listUserActivity,
  listUserCourses,
  recordActivityEvent,
  upsertUserCourse,
} from '../lib/saasService';
import { DEMO_COURSES, type DemoCourseCatalogItem } from '../lib/demoCourses';
import { formatDateEs, formatDateTimeEs } from '../lib/saasDefaults';
import type {
  ActivityEvent,
  ProfileType,
  PublishedCourseSummary,
  SavedCourseRecord,
} from '../types/saas';
import type { CourseProgressState, GeneratedCourse } from '../types/course';

interface AccountDashboardProps {
  localSavedCourse: GeneratedCourse | null;
  localSavedProgress: CourseProgressState;
  onOpenCloudCourse: (record: SavedCourseRecord) => void;
  onEditCloudCourse?: (record: SavedCourseRecord) => void;
  onPublishCloudCourse?: (record: SavedCourseRecord) => void;
  onExportCloudCourse?: (record: SavedCourseRecord) => void;
  onOpenSharedCourse?: (courseId: string) => void;
  onOpenDemoCourse: (demo: DemoCourseCatalogItem) => void;
  onGoHome: () => void;
  onGoPlans: () => void;
  onGoBilling: () => void;
  onGoPrivacy: () => void;
}

const ACTIVITY_LABELS: Record<ActivityEvent['tipo'], string> = {
  curso_creado: 'Curso creado',
  curso_demo_abierto: 'Curso demo abierto',
  curso_migrado: 'Curso migrado',
  leccion_aprobada: 'Lección aprobada',
  entrega_evaluada: 'Entrega evaluada',
  auditoria_ejecutada: 'Auditoría ejecutada',
  presentacion_generada: 'Presentación generada',
  exportacion_curso: 'Curso exportado',
  plan_actualizado: 'Plan actualizado',
  privacidad_actualizada: 'Privacidad actualizada',
};

export default function AccountDashboard({
  localSavedCourse,
  localSavedProgress,
  onOpenCloudCourse,
  onEditCloudCourse,
  onPublishCloudCourse,
  onExportCloudCourse,
  onOpenSharedCourse,
  onOpenDemoCourse,
  onGoHome,
  onGoPlans,
  onGoBilling,
  onGoPrivacy,
}: AccountDashboardProps) {
  const { firebaseUser, profile, effectivePlan, usage, updateProfile, refreshUsage, apiFetch } = useAuth();
  const [courses, setCourses] = useState<SavedCourseRecord[]>([]);
  const [sharedCourses, setSharedCourses] = useState<PublishedCourseSummary[]>([]);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [profileType, setProfileType] = useState<ProfileType>(profile?.profileType ?? 'estudiante');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(profile?.displayName ?? '');
    setProfileType(profile?.profileType ?? 'estudiante');
  }, [profile?.displayName, profile?.profileType]);

  const loadDashboardData = async () => {
    if (!firebaseUser) return;
    setLoading(true);
    try {
      const [c, a, sharedRes] = await Promise.all([
        listUserCourses(firebaseUser.uid),
        listUserActivity(firebaseUser.uid, 25),
        apiFetch('/api/studio/courses/shared').catch(() => null),
      ]);
      setCourses(c);
      setActivity(a);
      if (sharedRes && sharedRes.ok) {
        const sd = await sharedRes.json().catch(() => null);
        setSharedCourses(Array.isArray(sd?.courses) ? (sd.courses as PublishedCourseSummary[]) : []);
      } else {
        setSharedCourses([]);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboardData();
    void refreshUsage();
  }, [firebaseUser?.uid]);

  const handleSaveProfile = async () => {
    if (!displayName.trim()) return;
    setSavingProfile(true);
    setProfileSaved(false);
    try {
      await updateProfile({ displayName: displayName.trim(), profileType });
      setProfileSaved(true);
      setTimeout(() => setProfileSaved(false), 2500);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleMigrateLocal = async () => {
    if (!firebaseUser || !localSavedCourse) return;
    setMigrating(true);
    try {
      const id = `mig_${Date.now()}`;
      await upsertUserCourse({
        uid: firebaseUser.uid,
        courseId: id,
        course: localSavedCourse,
        progress: localSavedProgress,
        esDemo: false,
        isNew: true,
      });
      await recordActivityEvent(
        firebaseUser.uid,
        'curso_migrado',
        localSavedCourse.titulo,
        'Curso local importado a tu cuenta en la nube.'
      );
      await loadDashboardData();
    } finally {
      setMigrating(false);
    }
  };

  const handleDeleteCourse = async (courseId: string) => {
    if (!firebaseUser) return;
    setDeletingId(courseId);
    try {
      await deleteUserCourse(firebaseUser.uid, courseId);
      setCourses((prev) => prev.filter((c) => c.courseId !== courseId));
    } finally {
      setDeletingId(null);
    }
  };

  const quotaBars = [
    {
      label: 'Cursos creados',
      used: usage?.cursos ?? 0,
      limit: effectivePlan.limites.cursosMes,
    },
    {
      label: 'Mensajes al tutor',
      used: usage?.tutor ?? 0,
      limit: effectivePlan.limites.mensajesTutorMes,
    },
    {
      label: 'Evaluaciones',
      used: usage?.evaluaciones ?? 0,
      limit: effectivePlan.limites.evaluacionesMes,
    },
    {
      label: 'Auditorías',
      used: usage?.auditorias ?? 0,
      limit: effectivePlan.limites.auditoriasMes,
    },
    {
      label: 'Presentaciones finales',
      used: usage?.presentaciones ?? 0,
      limit: effectivePlan.limites.presentacionesMes,
    },
  ];

  return (
    <div className="mx-auto max-w-6xl px-5 sm:px-8 lg:px-10 py-10 space-y-8">
      <header className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
            Panel personal · Plan {effectivePlan.nombre}
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Hola, {profile?.displayName || firebaseUser?.displayName || 'alumno'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Tus cursos sincronizados en la nube, historial de aprendizaje y capacidad mensual.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onGoPlans}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:border-violet-300 hover:text-violet-700 dark:border-slate-700 dark:bg-[#141624] dark:text-slate-200 transition-colors cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
            Ver planes
          </button>
          <button
            type="button"
            onClick={onGoBilling}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:border-violet-300 hover:text-violet-700 dark:border-slate-700 dark:bg-[#141624] dark:text-slate-200 transition-colors cursor-pointer"
          >
            <CreditCard className="h-3.5 w-3.5 text-slate-500" />
            Suscripción
          </button>
          <button
            type="button"
            onClick={onGoPrivacy}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:border-violet-300 hover:text-violet-700 dark:border-slate-700 dark:bg-[#141624] dark:text-slate-200 transition-colors cursor-pointer"
          >
            <Shield className="h-3.5 w-3.5 text-slate-500" />
            Privacidad
          </button>
        </div>
      </header>

      {/* Migration banner if a localStorage course exists */}
      {localSavedCourse && (
        <section className="rounded-2xl border border-violet-200 bg-violet-50/70 dark:border-violet-800/70 dark:bg-violet-950/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-800 dark:text-violet-300">
              <CloudUpload className="h-4 w-4" />
              Curso local detectado en este navegador
            </p>
            <p className="text-sm text-slate-700 dark:text-slate-200">
              Puedes guardar <strong>«{localSavedCourse.titulo}»</strong> junto con todo tu progreso
              en tu cuenta para acceder desde cualquier dispositivo.
            </p>
          </div>
          <button
            type="button"
            onClick={handleMigrateLocal}
            disabled={migrating}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {migrating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CloudUpload className="h-3.5 w-3.5" />}
            Importar a mi cuenta
          </button>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Cloud courses */}
        <section className="lg:col-span-2 rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-5 shadow-[0_8px_30px_-18px_rgba(76,29,149,0.12)]">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Mis cursos guardados
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {courses.length} de {effectivePlan.limites.maxCursosGuardados} espacios en tu plan
              </p>
            </div>
            <button
              type="button"
              onClick={onGoHome}
              className="rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-700 transition-colors cursor-pointer"
            >
              Diseñar curso
            </button>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-12 text-slate-400 gap-2 text-sm">
              <Loader2 className="h-4 w-4 animate-spin" />
              Cargando tus cursos…
            </div>
          ) : courses.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-3">
              <BookOpen className="mx-auto h-7 w-7 text-slate-400" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Aún no tienes cursos guardados en la nube
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Abre un curso de demostración abajo o diseña tu primer curso personalizado.
                </p>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {courses.map((record) => (
                <article
                  key={record.courseId}
                  className="py-4 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-violet-700 dark:text-violet-400">
                        {record.esDemo ? 'Demo' : 'Personalizado'}
                      </span>
                      <span>·</span>
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {record.payload.estudio?.estado === 'publicado'
                          ? 'Publicado'
                          : record.payload.estudio?.estado === 'archivado'
                          ? 'Archivado'
                          : 'Borrador'}
                      </span>
                      <span>·</span>
                      <span>{record.nivel || 'General'}</span>
                      <span>·</span>
                      <span>Actualizado {formatDateEs(record.updatedAt)}</span>
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                      {record.titulo}
                    </h3>
                    <div className="flex items-center gap-3 pt-1">
                      <div className="h-1.5 w-36 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-violet-600 transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, record.percent))}%` }}
                        />
                      </div>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {record.percent}% · {record.completedLessons}/{record.totalLessons} lecciones
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {onEditCloudCourse && (
                      <button
                        type="button"
                        onClick={() => onEditCloudCourse(record)}
                        title="Editar temario"
                        className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:border-violet-300 hover:text-violet-700 dark:border-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {onPublishCloudCourse && (
                      <button
                        type="button"
                        onClick={() => onPublishCloudCourse(record)}
                        title="Publicar y acceso"
                        className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:border-violet-300 hover:text-violet-700 dark:border-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {onExportCloudCourse && (
                      <button
                        type="button"
                        onClick={() => onExportCloudCourse(record)}
                        title="Exportar curso"
                        className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:border-violet-300 hover:text-violet-700 dark:border-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenCloudCourse(record)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-violet-600 dark:hover:bg-violet-700 transition-colors cursor-pointer"
                    >
                      Continuar
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCourse(record.courseId)}
                      disabled={deletingId === record.courseId}
                      title="Eliminar curso guardado"
                      className="rounded-xl border border-slate-200 p-2 text-slate-400 hover:border-rose-200 hover:text-rose-600 dark:border-slate-700 dark:hover:border-rose-800 dark:hover:text-rose-400 transition-colors cursor-pointer"
                    >
                      {deletingId === record.courseId ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Right: Monthly quota usage */}
        <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-5 shadow-[0_8px_30px_-18px_rgba(76,29,149,0.12)]">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Uso mensual del plan
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Límites vigentes en tu plan {effectivePlan.nombre}.
            </p>
          </div>
          <div className="space-y-4">
            {quotaBars.map((item) => {
              const pct = item.limit > 0 ? Math.min(100, Math.round((item.used / item.limit) * 100)) : 0;
              const isHigh = item.limit > 0 && pct >= 80;
              const disabled = item.limit === 0;
              return (
                <div key={item.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {item.label}
                    </span>
                    <span
                      className={
                        disabled
                          ? 'text-slate-400'
                          : isHigh
                          ? 'font-semibold text-amber-600 dark:text-amber-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }
                    >
                      {disabled ? 'No incluido' : `${item.used} / ${item.limit}`}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        disabled
                          ? 'bg-slate-300 dark:bg-slate-700'
                          : pct >= 100
                          ? 'bg-rose-500'
                          : isHigh
                          ? 'bg-amber-500'
                          : 'bg-violet-600'
                      }`}
                      style={{ width: `${disabled ? 0 : pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onGoPlans}
            className="w-full rounded-xl border border-violet-200 bg-violet-50/70 px-4 py-2.5 text-xs font-semibold text-violet-700 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300 transition-colors cursor-pointer"
          >
            Comparar límites de FREE, PREMIUM y PRO
          </button>
        </section>
      </div>

      {/* Shared courses where this user is an authorized student */}
      {sharedCourses.length > 0 && onOpenSharedCourse && (
        <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-4 shadow-[0_8px_30px_-18px_rgba(76,29,149,0.12)]">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Cursos compartidos contigo
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Formación publicada dentro de ProfesorIA a la que tu cuenta tiene acceso.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sharedCourses.map((item) => (
              <article
                key={item.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#191C2E] p-5 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    {item.organizacion || item.ownerName || 'Curso compartido'} · {item.nivel}
                  </p>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {item.titulo}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {item.totalUnits} unidades · {item.totalLessons} lecciones
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenSharedCourse(item.id)}
                  className="self-start inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-violet-700 cursor-pointer"
                >
                  Abrir curso
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Demo courses for FREE & quick testing */}
      <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-4 shadow-[0_8px_30px_-18px_rgba(76,29,149,0.12)]">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Cursos de demostración
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Disponibles en todos los planes, incluido FREE, sin consumir cuota de creación.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {DEMO_COURSES.map((demo) => (
            <div
              key={demo.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#191C2E] p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
                  {demo.categoria} · {demo.etiquetaNivel}
                </p>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {demo.course.titulo}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {demo.resumenCorto}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenDemoCourse(demo)}
                className="self-start inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#141624] border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-violet-400 hover:text-violet-700 transition-colors cursor-pointer"
              >
                Abrir demostración
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile editor */}
        <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Perfil de cuenta</h2>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Nombre visible
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={120}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0F111C] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Correo electrónico
              </label>
              <input
                type="text"
                readOnly
                value={profile?.email || firebaseUser?.email || ''}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-[#0F111C]/60 px-3.5 py-2.5 text-sm text-slate-500 dark:text-slate-400"
              />
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setProfileType('estudiante')}
                className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                  profileType === 'estudiante'
                    ? 'border-violet-500 bg-violet-50 text-violet-800 dark:bg-violet-950/40 dark:text-violet-200'
                    : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                }`}
              >
                <GraduationCap className="h-4 w-4" />
                Estudiante
              </button>
              <button
                type="button"
                onClick={() => setProfileType('emprendedor')}
                className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                  profileType === 'emprendedor'
                    ? 'border-violet-500 bg-violet-50 text-violet-800 dark:bg-violet-950/40 dark:text-violet-200'
                    : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                }`}
              >
                <Briefcase className="h-4 w-4" />
                Emprendedor
              </button>
            </div>
          </div>
          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleSaveProfile}
              disabled={savingProfile}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {savingProfile ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Guardar cambios
            </button>
            {profileSaved && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                <Check className="h-3.5 w-3.5" />
                Guardado
              </span>
            )}
          </div>
        </section>

        {/* Activity history */}
        <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-violet-600 dark:text-violet-400" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Historial de actividad
            </h2>
          </div>
          {activity.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
              Aquí aparecerán tus cursos creados, entregas evaluadas y auditorías.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-72 overflow-y-auto pr-1">
              {activity.map((ev) => (
                <li key={ev.eventId} className="py-3 flex items-start justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {ACTIVITY_LABELS[ev.tipo] || ev.tipo}: {ev.titulo}
                    </p>
                    {ev.detalle && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {ev.detalle}
                      </p>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                    <Clock className="h-3 w-3" />
                    {formatDateTimeEs(ev.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

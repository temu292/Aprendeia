import { useEffect, useRef, useState } from 'react';
import {
  GraduationCap,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  UserCircle2,
} from 'lucide-react';
import CourseDesignerHome from './components/CourseDesignerHome';
import CourseClassroom from './components/CourseClassroom';
import AccountDashboard from './components/AccountDashboard';
import PricingPlansView from './components/PricingPlansView';
import BillingHistoryView from './components/BillingHistoryView';
import AdminDashboard from './components/AdminDashboard';
import PrivacyLegalView from './components/PrivacyLegalView';
import ExportsView from './components/ExportsView';
import CourseEditorModal from './components/CourseEditorModal';
import CoursePublishModal from './components/CoursePublishModal';
import AuthModal from './components/AuthModal';
import ErrorBoundary from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './lib/authContext';
import { recordActivityEvent, upsertUserCourse } from './lib/saasService';
import type { DemoCourseCatalogItem } from './lib/demoCourses';
import type { PublishedCourseDetail, PublishedCourseSummary, SavedCourseRecord } from './types/saas';
import type {
  ClassroomSectionState,
  CourseAuditReport,
  CourseProgressState,
  CourseReference,
  CourseRequest,
  GeneratedCourse,
  IntegrativeProject,
} from './types/course';
import {
  createEmptyProgress,
  loadCourseProgress,
  loadSavedCourse,
  saveCourse,
  saveCourseProgress,
} from './lib/storage';
import { createAuditHistoryEntry } from './lib/auditUtils';

type AppView = 'home' | 'course' | 'dashboard' | 'exports' | 'plans' | 'billing' | 'admin' | 'privacy';
type ThemeMode = 'light' | 'dark';

const THEME_KEY = 'profesoria_theme_v1';

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

function ProfesorIAShell() {
  const {
    firebaseUser,
    profile,
    effectivePlan,
    isAdmin,
    signOut,
    apiFetch,
    refreshUsage,
  } = useAuth();

  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [savedCourse, setSavedCourse] = useState<GeneratedCourse | null>(() =>
    loadSavedCourse()
  );
  const [activeCourse, setActiveCourse] = useState<GeneratedCourse | null>(null);
  const [activeCourseId, setActiveCourseId] = useState<string | null>(null);
  const [activeCourseOwnerUid, setActiveCourseOwnerUid] = useState<string | null>(null);
  const [activeCourseIsShared, setActiveCourseIsShared] = useState(false);
  const [activeCourseIsDemo, setActiveCourseIsDemo] = useState(false);
  const [view, setView] = useState<AppView>('home');
  const [classroomSection, setClassroomSection] = useState<ClassroomSectionState>({
    type: 'overview',
  });
  const [progress, setProgress] = useState<CourseProgressState>(() =>
    loadCourseProgress()
  );
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalReason, setAuthModalReason] = useState<string | undefined>(undefined);
  const [editorModalOpen, setEditorModalOpen] = useState(false);
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const pendingSharedIdRef = useRef<string | null>(null);
  const requestInFlightRef = useRef(false);
  const cloudSyncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  // Close auth modal automatically once signed in
  useEffect(() => {
    if (firebaseUser && authModalOpen) {
      setAuthModalOpen(false);
      setAuthModalReason(undefined);
    }
  }, [firebaseUser, authModalOpen]);

  useEffect(() => {
    if (activeCourse) {
      saveCourseProgress(progress);
    }
  }, [progress, activeCourse]);

  // Debounced cloud sync of active course + progress for authenticated owners only
  useEffect(() => {
    if (!firebaseUser || !activeCourse || !activeCourseId || activeCourseIsShared) return;
    if (cloudSyncTimerRef.current) {
      window.clearTimeout(cloudSyncTimerRef.current);
    }
    cloudSyncTimerRef.current = window.setTimeout(() => {
      void upsertUserCourse({
        uid: firebaseUser.uid,
        courseId: activeCourseId,
        course: activeCourse,
        progress,
        esDemo: activeCourseIsDemo,
      }).catch(() => undefined);
    }, 1500);
    return () => {
      if (cloudSyncTimerRef.current) {
        window.clearTimeout(cloudSyncTimerRef.current);
      }
    };
  }, [firebaseUser, activeCourse, activeCourseId, activeCourseIsDemo, activeCourseIsShared, progress]);

  const handleOpenSharedCourse = async (courseId: string) => {
    if (!firebaseUser) {
      pendingSharedIdRef.current = courseId;
      openAuthPrompt('Inicia sesión para acceder a este curso compartido dentro de ProfesorIA.');
      return;
    }
    setError(null);
    try {
      const res = await apiFetch(`/api/studio/courses/${encodeURIComponent(courseId)}`);
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data && typeof data.error === 'string'
            ? data.error
            : 'No tienes acceso a este curso compartido.'
        );
      }
      const detail = data.course as PublishedCourseDetail;
      const freshProgress = createEmptyProgress();
      setActiveCourse(detail.course);
      setActiveCourseId(detail.id);
      setActiveCourseOwnerUid(detail.ownerUid);
      setActiveCourseIsShared(!detail.isOwner);
      setActiveCourseIsDemo(false);
      setProgress(freshProgress);
      setClassroomSection({ type: 'overview' });
      setView('course');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo abrir el curso compartido.');
    }
  };

  // Handle ?curso=<id> deep link on first load and after sign-in
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const paramId = params.get('curso');
    if (paramId && !pendingSharedIdRef.current) {
      pendingSharedIdRef.current = paramId;
    }
    if (pendingSharedIdRef.current && firebaseUser) {
      const targetId = pendingSharedIdRef.current;
      pendingSharedIdRef.current = null;
      void handleOpenSharedCourse(targetId);
    }
  }, [firebaseUser?.uid]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const navigateTo = (nextView: AppView) => {
    setView(nextView);
    setError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleChangeSection = (section: ClassroomSectionState) => {
    setClassroomSection(section);
    setProgress((prev) => ({
      ...prev,
      lastSection: section,
    }));
  };

  const openAuthPrompt = (reason?: string) => {
    setAuthModalReason(reason);
    setAuthModalOpen(true);
  };

  const handleGenerateCourse = async (request: CourseRequest) => {
    if (requestInFlightRef.current) {
      return;
    }
    if (!firebaseUser) {
      openAuthPrompt(
        'Inicia sesión con tu cuenta de Google para diseñar cursos personalizados, guardar tu progreso en la nube y aplicar las cuotas de tu plan.'
      );
      return;
    }
    if (!isAdmin && !effectivePlan.caracteristicas.cursosPersonalizados) {
      setError(
        `Tu plan ${effectivePlan.nombre} solo incluye cursos de demostración. Puedes probarlos abajo o revisar los planes PREMIUM y PRO.`
      );
      return;
    }

    requestInFlightRef.current = true;
    setIsLoading(true);
    setError(null);
    try {
      const response = await apiFetch('/api/courses/generate', {
        method: 'POST',
        body: JSON.stringify(request),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          data && typeof data.error === 'string'
            ? data.error
            : 'No se pudo diseñar el curso en este momento. Inténtalo de nuevo.';
        throw new Error(message);
      }

      const generated = data as GeneratedCourse;
      const freshProgress = createEmptyProgress();
      const newCourseId = `curso_${Date.now()}`;
      setActiveCourse(generated);
      setActiveCourseId(newCourseId);
      setActiveCourseOwnerUid(firebaseUser.uid);
      setActiveCourseIsShared(false);
      setActiveCourseIsDemo(false);
      setSavedCourse(generated);
      setProgress(freshProgress);
      saveCourse(generated);
      saveCourseProgress(freshProgress);
      setClassroomSection({ type: 'overview' });
      setView('course');
      void refreshUsage();
      void upsertUserCourse({
        uid: firebaseUser.uid,
        courseId: newCourseId,
        course: generated,
        progress: freshProgress,
        esDemo: false,
        isNew: true,
      }).catch(() => undefined);
      void recordActivityEvent(
        firebaseUser.uid,
        'curso_creado',
        generated.titulo,
        `Nivel ${generated.nivel} · ${generated.duracionEstimada}`
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Ocurrió un error al conectar con el servidor. Inténtalo de nuevo.';
      setError(msg);
    } finally {
      requestInFlightRef.current = false;
      setIsLoading(false);
    }
  };

  const handleOpenDemoCourse = (demo: DemoCourseCatalogItem) => {
    const freshProgress = createEmptyProgress();
    setActiveCourse(demo.course);
    setActiveCourseId(demo.id);
    setActiveCourseOwnerUid(firebaseUser?.uid ?? null);
    setActiveCourseIsShared(false);
    setActiveCourseIsDemo(true);
    setProgress(freshProgress);
    setClassroomSection({ type: 'overview' });
    setView('course');
    if (firebaseUser) {
      void upsertUserCourse({
        uid: firebaseUser.uid,
        courseId: demo.id,
        course: demo.course,
        progress: freshProgress,
        esDemo: true,
      }).catch(() => undefined);
      void recordActivityEvent(
        firebaseUser.uid,
        'curso_demo_abierto',
        demo.course.titulo,
        demo.categoria
      );
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenCloudCourse = (record: SavedCourseRecord) => {
    setActiveCourse(record.payload);
    setActiveCourseId(record.courseId);
    setActiveCourseOwnerUid(record.ownerUid);
    setActiveCourseIsShared(false);
    setActiveCourseIsDemo(record.esDemo);
    setProgress(record.progress ?? createEmptyProgress());
    setClassroomSection(record.progress?.lastSection ?? { type: 'overview' });
    setView('course');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenSavedCourse = () => {
    if (!savedCourse) return;
    const restoredProgress = loadCourseProgress();
    setActiveCourse(savedCourse);
    setActiveCourseId((prev) => prev || `local_${Date.now()}`);
    setActiveCourseOwnerUid(firebaseUser?.uid ?? null);
    setActiveCourseIsShared(false);
    setActiveCourseIsDemo(false);
    setProgress(restoredProgress);
    setClassroomSection(restoredProgress.lastSection ?? { type: 'overview' });
    setView('course');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleUpdateCourseContent = (updated: GeneratedCourse) => {
    setActiveCourse(updated);
    setSavedCourse(updated);
    saveCourse(updated);
    if (firebaseUser && activeCourseId && !activeCourseIsShared) {
      void upsertUserCourse({
        uid: firebaseUser.uid,
        courseId: activeCourseId,
        course: updated,
        progress,
        esDemo: activeCourseIsDemo,
      }).catch(() => undefined);
    }
  };

  const handleCoursePublished = (updated: GeneratedCourse, _summary: PublishedCourseSummary) => {
    handleUpdateCourseContent(updated);
  };

  const handleUpdateCourseProject = (project: IntegrativeProject) => {
    setActiveCourse((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, proyectoIntegrador: project };
      saveCourse(updated);
      setSavedCourse(updated);
      return updated;
    });
  };

  const handleUpdateCourseAudit = (auditoria: CourseAuditReport, recordInHistory = false) => {
    setActiveCourse((prev) => {
      if (!prev) return prev;
      const updatedFuentes = prev.fuentes.map((ref, idx) => {
        const audited = auditoria.fuentesAuditadas.find((f) => f.index === idx);
        if (!audited) return ref;
        const mappedLinkState: CourseReference['estadoEnlace'] =
          audited.estadoEnlace === 'sin_comprobar' ? 'pendiente' : audited.estadoEnlace;
        return {
          ...ref,
          esFuentePrimaria: audited.prioridadFuente === 'oficial_primaria',
          estadoEnlace: mappedLinkState,
          httpStatus: audited.httpStatus,
          finalUrl: audited.finalUrl,
          ultimaComprobacionEn: audited.ultimaComprobacionEn,
          existenciaVerificadaExternamente: audited.existenciaEstado === 'confirmada_externamente',
        };
      });

      const prevHistory = Array.isArray(prev.historialAuditoria)
        ? prev.historialAuditoria
        : [];
      const nextHistory = recordInHistory
        ? [createAuditHistoryEntry(auditoria), ...prevHistory].slice(0, 15)
        : prevHistory;

      const updated: GeneratedCourse = {
        ...prev,
        fuentes: updatedFuentes,
        auditoria,
        historialAuditoria: nextHistory,
        ultimaAuditoriaEn: auditoria.ejecutadoEn,
      };
      saveCourse(updated);
      setSavedCourse(updated);
      if (recordInHistory && firebaseUser) {
        void recordActivityEvent(
          firebaseUser.uid,
          'auditoria_ejecutada',
          updated.titulo,
          `Puntuación: ${auditoria.publicacion.puntuacionCalidad}/100`
        );
      }
      return updated;
    });
  };

  const handleGoHome = () => navigateTo('home');

  const handleUpdateProgress = (
    updater: (prev: CourseProgressState) => CourseProgressState
  ) => {
    setProgress((prev) => updater(prev));
  };

  const navLinkClass = (active: boolean) =>
    `whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 dark:hover:text-white cursor-pointer ${
      active
        ? 'text-violet-700 dark:text-violet-400 underline underline-offset-8 decoration-2'
        : ''
    }`;

  return (
    <div className="min-h-screen bg-[#F7F6FC] text-slate-900 dark:bg-[#0B0C14] dark:text-slate-100 flex flex-col transition-colors duration-200">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-16 border-b border-slate-200/80 bg-white/95 backdrop-blur-sm dark:border-slate-800/80 dark:bg-[#0F111C]/95 transition-colors duration-200 print:hidden">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 sm:gap-6 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={handleGoHome}
            className="inline-flex items-center gap-2 font-display text-lg font-bold tracking-tight text-slate-900 hover:text-violet-700 dark:text-white dark:hover:text-violet-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <GraduationCap className="h-5 w-5 text-violet-600 dark:text-violet-400" />
            ProfesorIA
          </button>

          {/* Zone 2: Clean single-line nav links */}
          {view === 'course' && activeCourse ? (
            <nav
              className="hidden md:flex items-center gap-5 lg:gap-7 text-sm font-medium text-slate-600 dark:text-slate-400"
              aria-label="Secciones del curso"
            >
              <button
                type="button"
                onClick={() => handleChangeSection({ type: 'overview' })}
                className={navLinkClass(classroomSection.type === 'overview')}
              >
                Resumen
              </button>
              <button
                type="button"
                onClick={() => handleChangeSection({ type: 'portfolio' })}
                className={navLinkClass(classroomSection.type === 'portfolio')}
              >
                Portfolio
              </button>
              <button
                type="button"
                onClick={() => handleChangeSection({ type: 'exam' })}
                className={navLinkClass(classroomSection.type === 'exam')}
              >
                Evaluación
              </button>
              <button
                type="button"
                onClick={() => handleChangeSection({ type: 'projects' })}
                className={navLinkClass(classroomSection.type === 'projects')}
              >
                Proyecto final
              </button>
              <button
                type="button"
                onClick={() => handleChangeSection({ type: 'audit' })}
                className={navLinkClass(classroomSection.type === 'audit')}
              >
                Auditoría
              </button>
              <button
                type="button"
                onClick={() => handleChangeSection({ type: 'sources' })}
                className={navLinkClass(classroomSection.type === 'sources')}
              >
                Fuentes
              </button>
              <button
                type="button"
                onClick={() => handleChangeSection({ type: 'exports' })}
                className={navLinkClass(classroomSection.type === 'exports')}
              >
                Exportaciones
              </button>
            </nav>
          ) : (
            <nav
              className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400"
              aria-label="Navegación principal"
            >
              <button
                type="button"
                onClick={() => navigateTo('home')}
                className={navLinkClass(view === 'home')}
              >
                Diseñar curso
              </button>
              {firebaseUser && (
                <button
                  type="button"
                  onClick={() => navigateTo('dashboard')}
                  className={navLinkClass(view === 'dashboard')}
                >
                  Mi panel
                </button>
              )}
              <button
                type="button"
                onClick={() => navigateTo('exports')}
                className={navLinkClass(view === 'exports')}
              >
                Exportaciones
              </button>
              <button
                type="button"
                onClick={() => navigateTo('plans')}
                className={navLinkClass(view === 'plans' || view === 'billing')}
              >
                Planes
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => navigateTo('admin')}
                  className={navLinkClass(view === 'admin')}
                >
                  Admin
                </button>
              )}
              <button
                type="button"
                onClick={() => navigateTo('privacy')}
                className={navLinkClass(view === 'privacy')}
              >
                Privacidad
              </button>
            </nav>
          )}

          {/* Zone 3: Theme toggle + Auth / Primary action */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={theme === 'dark'}
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-violet-300 hover:bg-violet-50/70 hover:text-violet-800 dark:border-slate-700 dark:bg-[#171A2B] dark:text-slate-200 dark:hover:border-violet-500/70 dark:hover:bg-violet-950/50 transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-violet-600" />
              )}
            </button>

            {firebaseUser ? (
              <>
                <button
                  type="button"
                  onClick={() => navigateTo('dashboard')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-violet-400 dark:border-slate-700 dark:bg-[#171A2B] dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isAdmin ? (
                    <ShieldCheck className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                  ) : (
                    <UserCircle2 className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                  )}
                  <span className="hidden sm:inline max-w-[110px] truncate">
                    {profile?.displayName || firebaseUser.displayName || 'Cuenta'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await signOut();
                    navigateTo('home');
                  }}
                  title="Cerrar sesión"
                  className="rounded-xl border border-slate-200 p-1.5 text-slate-500 hover:text-rose-600 hover:border-rose-200 dark:border-slate-700 dark:text-slate-400 dark:hover:text-rose-400 transition-colors cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => openAuthPrompt()}
                className="rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Iniciar sesión
              </button>
            )}

            {view === 'course' && (
              <button
                type="button"
                onClick={() => navigateTo(firebaseUser ? 'dashboard' : 'home')}
                className="hidden sm:inline-flex rounded-xl bg-slate-900 dark:bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-violet-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {firebaseUser ? 'Mi panel' : 'Inicio'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1">
        {view === 'dashboard' && firebaseUser ? (
          <AccountDashboard
            localSavedCourse={savedCourse}
            localSavedProgress={progress}
            onOpenCloudCourse={handleOpenCloudCourse}
            onEditCloudCourse={(rec) => {
              handleOpenCloudCourse(rec);
              setEditorModalOpen(true);
            }}
            onPublishCloudCourse={(rec) => {
              handleOpenCloudCourse(rec);
              setPublishModalOpen(true);
            }}
            onExportCloudCourse={(rec) => {
              handleOpenCloudCourse(rec);
              setClassroomSection({ type: 'exports' });
            }}
            onOpenSharedCourse={(id) => void handleOpenSharedCourse(id)}
            onOpenDemoCourse={handleOpenDemoCourse}
            onGoHome={() => navigateTo('home')}
            onGoPlans={() => navigateTo('plans')}
            onGoBilling={() => navigateTo('billing')}
            onGoPrivacy={() => navigateTo('privacy')}
          />
        ) : view === 'exports' ? (
          <ExportsView
            mode="standalone"
            activeCourse={activeCourse ?? savedCourse}
            activeCourseId={activeCourseId}
            activeCourseOwnerUid={activeCourseOwnerUid}
            isOwner={!activeCourseIsShared}
            onOpenPlans={() => navigateTo('plans')}
            onOpenAuth={() => openAuthPrompt('Inicia sesión para descargar exportaciones reales de tus cursos.')}
          />
        ) : view === 'plans' ? (
          <PricingPlansView
            onGoBilling={() => navigateTo('billing')}
            onOpenAuth={() => openAuthPrompt()}
          />
        ) : view === 'billing' ? (
          <BillingHistoryView onGoPlans={() => navigateTo('plans')} />
        ) : view === 'admin' ? (
          <AdminDashboard />
        ) : view === 'privacy' ? (
          <PrivacyLegalView onAccountDeleted={() => navigateTo('home')} />
        ) : view === 'course' && activeCourse ? (
          <CourseClassroom
            course={activeCourse}
            courseId={activeCourseId}
            ownerUid={activeCourseOwnerUid}
            isOwner={!activeCourseIsShared}
            progress={progress}
            activeSection={classroomSection}
            onChangeSection={handleChangeSection}
            onUpdateProgress={handleUpdateProgress}
            onUpdateProject={handleUpdateCourseProject}
            onUpdateAudit={handleUpdateCourseAudit}
            onOpenPlans={() => navigateTo('plans')}
            onOpenEditor={() => setEditorModalOpen(true)}
            onOpenPublish={() => setPublishModalOpen(true)}
            onOpenAuth={() => openAuthPrompt('Inicia sesión para descargar exportaciones o publicar tu curso.')}
          />
        ) : (
          <CourseDesignerHome
            onGenerate={handleGenerateCourse}
            isLoading={isLoading}
            error={error}
            savedCourse={savedCourse}
            onOpenSavedCourse={handleOpenSavedCourse}
            onOpenDemoCourse={handleOpenDemoCourse}
          />
        )}
      </div>

      {/* Footer on non-course views */}
      {view !== 'course' && (
        <footer className="border-t border-slate-200/70 bg-white dark:border-slate-800/80 dark:bg-[#0F111C] py-6 transition-colors duration-200">
          <div className="mx-auto max-w-6xl px-5 sm:px-8 lg:px-10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span>ProfesorIA – Aula Virtual</span>
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() => navigateTo('plans')}
                className="hover:text-violet-700 dark:hover:text-violet-400 cursor-pointer"
              >
                Planes
              </button>
              <button
                type="button"
                onClick={() => navigateTo('privacy')}
                className="hover:text-violet-700 dark:hover:text-violet-400 cursor-pointer"
              >
                Privacidad y datos
              </button>
              <span>Aprendizaje práctico basado en proyectos reales</span>
            </div>
          </div>
        </footer>
      )}

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onOpenPrivacy={() => navigateTo('privacy')}
        reason={authModalReason}
      />

      {activeCourse && (
        <>
          <CourseEditorModal
            open={editorModalOpen}
            course={activeCourse}
            onClose={() => setEditorModalOpen(false)}
            onSave={handleUpdateCourseContent}
          />
          <CoursePublishModal
            open={publishModalOpen}
            course={activeCourse}
            courseId={activeCourseId}
            onClose={() => setPublishModalOpen(false)}
            onPublished={handleCoursePublished}
            onOpenAuth={() => openAuthPrompt('Inicia sesión para publicar el curso y gestionar el acceso de alumnos.')}
          />
        </>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ProfesorIAShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}

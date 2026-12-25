import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Compass,
  Download,
  ExternalLink,
  FolderKanban,
  FolderOpen,
  Globe,
  Layers,
  LayoutDashboard,
  Library,
  ListChecks,
  Lock,
  Menu,
  Pencil,
  PenTool,
  Play,
  Rocket,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Target,
  X,
} from 'lucide-react';
import type {
  ActivitySubmission,
  BlockKey,
  ClassroomSectionState,
  CourseAuditReport,
  CourseLesson,
  CourseProgressState,
  CourseUnit,
  FinalPresentation,
  GeneratedCourse,
  IntegrativeProject,
  OptionLetter,
  TutorMessage,
} from '../types/course';
import {
  calculateCourseProgressPercent,
  isLessonVerifiedComplete,
  makeSubmissionKey,
} from '../lib/storage';
import {
  formatAuditDate,
  getPublicationStateLabel,
  isSafeHttpUrl,
} from '../lib/auditUtils';
import QuizBlock from './QuizBlock';
import SubmissionCard from './SubmissionCard';
import LessonTutorPanel from './LessonTutorPanel';
import PortfolioView from './PortfolioView';
import FinalPresentationView from './FinalPresentationView';
import CourseAuditPanel from './CourseAuditPanel';
import ExportsView from './ExportsView';
import { useAuth } from '../lib/authContext';

interface CourseClassroomProps {
  course: GeneratedCourse;
  courseId?: string | null;
  ownerUid?: string | null;
  isOwner?: boolean;
  progress: CourseProgressState;
  activeSection: ClassroomSectionState;
  onChangeSection: (section: ClassroomSectionState) => void;
  onUpdateProgress: (updater: (prev: CourseProgressState) => CourseProgressState) => void;
  onUpdateProject: (project: IntegrativeProject) => void;
  onUpdateAudit: (report: CourseAuditReport, recordInHistory?: boolean) => void;
  onOpenPlans?: () => void;
  onOpenEditor?: () => void;
  onOpenPublish?: () => void;
  onOpenAuth?: () => void;
}

const BANNER_IMAGE = '/src/assets/images/course_pathway_banner_1798058289795.jpg';

export default function CourseClassroom({
  course,
  courseId,
  ownerUid,
  isOwner = true,
  progress,
  activeSection,
  onChangeSection,
  onUpdateProgress,
  onUpdateProject,
  onUpdateAudit,
  onOpenPlans,
  onOpenEditor,
  onOpenPublish,
  onOpenAuth,
}: CourseClassroomProps) {
  const { effectivePlan, isAdmin } = useAuth();
  const canAudit = isAdmin || effectivePlan.caracteristicas.auditoriaCursos;
  const canExport = isAdmin || effectivePlan.caracteristicas.exportacionCursos;
  const handleExportCourseJson = () => {
    const blob = new Blob([JSON.stringify({ course, progress, exportadoEn: new Date().toISOString() }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(course.titulo || 'curso-profesoria').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [bannerError, setBannerError] = useState(false);
  const [editingProject, setEditingProject] = useState(false);
  const [projectTitleDraft, setProjectTitleDraft] = useState(
    course.proyectoIntegrador?.titulo ?? ''
  );
  const [projectDescDraft, setProjectDescDraft] = useState(
    course.proyectoIntegrador?.descripcion ?? ''
  );
  const [completionNotice, setCompletionNotice] = useState<string | null>(null);
  const [tutorPrefill, setTutorPrefill] = useState<string | null>(null);

  const [expandedUnits, setExpandedUnits] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    course.unidades.forEach((u, idx) => {
      initial[u.id] = idx === 0;
    });
    return initial;
  });

  useEffect(() => {
    setProjectTitleDraft(course.proyectoIntegrador?.titulo ?? '');
    setProjectDescDraft(course.proyectoIntegrador?.descripcion ?? '');
  }, [course.proyectoIntegrador]);

  const flatLessons = useMemo(() => {
    const list: Array<{ unit: CourseUnit; lesson: CourseLesson }> = [];
    for (const unit of course.unidades) {
      for (const lesson of unit.lecciones) {
        list.push({ unit, lesson });
      }
    }
    return list;
  }, [course]);

  const activeLessonEntry = useMemo(() => {
    if (activeSection.type !== 'lesson') return null;
    const idx = flatLessons.findIndex((item) => item.lesson.id === activeSection.lessonId);
    if (idx === -1) return null;
    return {
      ...flatLessons[idx],
      index: idx,
      prev: idx > 0 ? flatLessons[idx - 1] : null,
      next: idx < flatLessons.length - 1 ? flatLessons[idx + 1] : null,
    };
  }, [activeSection, flatLessons]);

  const nextPendingLesson = useMemo(() => {
    return (
      flatLessons.find((item) => !progress.completedLessons.includes(item.lesson.id)) ?? null
    );
  }, [flatLessons, progress.completedLessons]);

  useEffect(() => {
    if (activeLessonEntry) {
      setExpandedUnits((prev) =>
        prev[activeLessonEntry.unit.id]
          ? prev
          : { ...prev, [activeLessonEntry.unit.id]: true }
      );
    }
    setCompletionNotice(null);
  }, [activeLessonEntry]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeSection]);

  const stats = useMemo(
    () => calculateCourseProgressPercent(course, progress),
    [course, progress]
  );

  const finalExamSummary = useMemo(() => {
    if (!progress.finalExamChecked) return undefined;
    const correct = course.evaluacionFinal.filter(
      (q) => progress.finalExamAnswers[q.id] === q.respuestaCorrecta
    ).length;
    return `${correct} de ${course.evaluacionFinal.length} correctas`;
  }, [course.evaluacionFinal, progress.finalExamAnswers, progress.finalExamChecked]);

  const toggleUnit = (unitId: string) => {
    setExpandedUnits((prev) => ({ ...prev, [unitId]: !prev[unitId] }));
  };

  const selectSection = (section: ClassroomSectionState) => {
    onChangeSection(section);
    setSidebarOpen(false);
  };

  const handleContinueWhereLeftOff = () => {
    if (nextPendingLesson) {
      selectSection({ type: 'lesson', lessonId: nextPendingLesson.lesson.id });
    } else {
      selectSection({ type: 'projects' });
    }
  };

  const handleSaveProjectEdit = () => {
    if (!projectTitleDraft.trim()) return;
    onUpdateProject({
      titulo: projectTitleDraft.trim(),
      descripcion:
        projectDescDraft.trim() ||
        'Proyecto integrador personalizado desarrollado a lo largo del curso.',
      metaFinal: course.proyectoIntegrador?.metaFinal,
      origen: 'personalizado',
    });
    setEditingProject(false);
  };

  const isBlockViewed = (lessonId: string, blockKey: BlockKey): boolean => {
    if (blockKey === 'actividadPractica') {
      return Boolean(progress.submissions[makeSubmissionKey(lessonId, 'actividad')]?.evaluacion?.aprobado);
    }
    if (blockKey === 'retoProyecto') {
      return Boolean(progress.submissions[makeSubmissionKey(lessonId, 'reto')]?.evaluacion?.aprobado);
    }
    if (progress.completedLessons.includes(lessonId)) return true;
    return (progress.viewedBlocks[lessonId] ?? []).includes(blockKey);
  };

  const toggleBlockViewed = (lessonId: string, blockKey: BlockKey) => {
    // Regla estricta: no marcar actividades o retos como completados sin entrega verificada
    if (blockKey === 'actividadPractica' || blockKey === 'retoProyecto') {
      return;
    }
    onUpdateProgress((prev) => {
      const currentBlocks = new Set<BlockKey>(prev.viewedBlocks[lessonId] ?? []);
      if (currentBlocks.has(blockKey)) {
        currentBlocks.delete(blockKey);
      } else {
        currentBlocks.add(blockKey);
      }
      return {
        ...prev,
        viewedBlocks: {
          ...prev.viewedBlocks,
          [lessonId]: Array.from(currentBlocks),
        },
      };
    });
  };

  const handleMarkLessonCompleted = (lesson: CourseLesson) => {
    const hasReto = Boolean(lesson.bloques.retoProyecto);
    const alreadyDone = progress.completedLessons.includes(lesson.id);

    if (alreadyDone) {
      onUpdateProgress((prev) => ({
        ...prev,
        completedLessons: prev.completedLessons.filter((id) => id !== lesson.id),
      }));
      setCompletionNotice(null);
      return;
    }

    const verification = isLessonVerifiedComplete(lesson.id, progress, hasReto);
    if (!verification.canComplete) {
      const missing: string[] = [];
      if (!verification.activityApproved) missing.push('la actividad práctica');
      if (hasReto && !verification.challengeApproved) missing.push('el reto del proyecto');
      setCompletionNotice(
        `Antes de completar esta lección, entrega y aprueba ${missing.join(' y ')}. No se marca como completada sin comprobar la entrega.`
      );
      return;
    }

    setCompletionNotice(null);
    onUpdateProgress((prev) => ({
      ...prev,
      completedLessons: Array.from(new Set([...prev.completedLessons, lesson.id])),
    }));
  };

  const handleSubmissionEvaluated = (lesson: CourseLesson, submission: ActivitySubmission) => {
    const hasReto = Boolean(lesson.bloques.retoProyecto);
    onUpdateProgress((prev) => {
      const nextSubmissions = {
        ...prev.submissions,
        [submission.id]: submission,
      };
      const blockKey: BlockKey =
        submission.kind === 'reto' ? 'retoProyecto' : 'actividadPractica';
      const nextViewed = new Set<BlockKey>(prev.viewedBlocks[lesson.id] ?? []);
      if (submission.evaluacion.aprobado) {
        nextViewed.add(blockKey);
      } else {
        nextViewed.delete(blockKey);
      }

      const nextState: CourseProgressState = {
        ...prev,
        submissions: nextSubmissions,
        viewedBlocks: {
          ...prev.viewedBlocks,
          [lesson.id]: Array.from(nextViewed),
        },
      };

      const check = isLessonVerifiedComplete(lesson.id, nextState, hasReto);
      if (check.canComplete && check.quizChecked) {
        nextState.completedLessons = Array.from(
          new Set([...prev.completedLessons, lesson.id])
        );
      }
      return nextState;
    });
    setCompletionNotice(null);
  };

  const handleNoteChange = (lessonId: string, kind: 'actividad' | 'reto', value: string) => {
    onUpdateProgress((prev) => ({
      ...prev,
      [kind === 'reto' ? 'challengeNotes' : 'activityNotes']: {
        ...(kind === 'reto' ? prev.challengeNotes : prev.activityNotes),
        [lessonId]: value,
      },
    }));
  };

  const handleTutorMessagesChange = (lessonId: string, messages: TutorMessage[]) => {
    onUpdateProgress((prev) => ({
      ...prev,
      tutorMessages: {
        ...prev.tutorMessages,
        [lessonId]: messages,
      },
    }));
  };

  const jumpToTutorWithDraft = (label: string, draft: string) => {
    const prompt = draft.trim()
      ? `¿Puedes revisar este borrador de «${label}» y decirme qué mejorar?\n\n${draft.trim()}`
      : `¿Cómo me recomiendas abordar «${label}» paso a paso para mi proyecto?`;
    setTutorPrefill(prompt);
    const panel = document.getElementById('lesson-tutor-panel');
    panel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleLessonQuizAnswer = (
    lessonId: string,
    questionId: string,
    letter: OptionLetter
  ) => {
    onUpdateProgress((prev) => ({
      ...prev,
      lessonQuizAnswers: {
        ...prev.lessonQuizAnswers,
        [lessonId]: {
          ...(prev.lessonQuizAnswers[lessonId] ?? {}),
          [questionId]: letter,
        },
      },
    }));
  };

  const handleCheckLessonQuiz = (lesson: CourseLesson) => {
    const hasReto = Boolean(lesson.bloques.retoProyecto);
    onUpdateProgress((prev) => {
      const currentBlocks = new Set<BlockKey>(prev.viewedBlocks[lesson.id] ?? []);
      currentBlocks.add('testRapido');
      const nextState: CourseProgressState = {
        ...prev,
        lessonQuizChecked: {
          ...prev.lessonQuizChecked,
          [lesson.id]: true,
        },
        viewedBlocks: {
          ...prev.viewedBlocks,
          [lesson.id]: Array.from(currentBlocks),
        },
      };
      const check = isLessonVerifiedComplete(lesson.id, nextState, hasReto);
      if (check.canComplete) {
        nextState.completedLessons = Array.from(
          new Set([...prev.completedLessons, lesson.id])
        );
      }
      return nextState;
    });
  };

  const handleResetLessonQuiz = (lessonId: string) => {
    onUpdateProgress((prev) => ({
      ...prev,
      lessonQuizAnswers: {
        ...prev.lessonQuizAnswers,
        [lessonId]: {},
      },
      lessonQuizChecked: {
        ...prev.lessonQuizChecked,
        [lessonId]: false,
      },
    }));
  };

  const handleFinalExamAnswer = (questionId: string, letter: OptionLetter) => {
    onUpdateProgress((prev) => ({
      ...prev,
      finalExamAnswers: {
        ...prev.finalExamAnswers,
        [questionId]: letter,
      },
    }));
  };

  const handlePresentationGenerated = (presentation: FinalPresentation) => {
    onUpdateProgress((prev) => ({
      ...prev,
      finalPresentation: presentation,
    }));
  };

  const submissionsCount = Object.keys(progress.submissions).length;

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800/80 lg:hidden">
        <span className="text-sm font-semibold text-slate-900 dark:text-white">
          Plan de estudios
        </span>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
          aria-label="Cerrar plan de estudios"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav
        className="flex-1 overflow-y-auto px-3 py-5 space-y-6"
        aria-label="Plan de estudios del curso"
      >
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => selectSection({ type: 'overview' })}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-all duration-150 cursor-pointer ${
              activeSection.type === 'overview'
                ? 'bg-violet-600 text-white shadow-sm shadow-violet-600/20'
                : 'text-slate-700 hover:bg-violet-50 hover:text-violet-800 dark:text-slate-300 dark:hover:bg-violet-950/40 dark:hover:text-violet-200'
            }`}
          >
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            <span className="truncate">Resumen del curso</span>
          </button>

          <button
            type="button"
            onClick={() => selectSection({ type: 'portfolio' })}
            className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-all duration-150 cursor-pointer ${
              activeSection.type === 'portfolio'
                ? 'bg-violet-600 text-white shadow-sm shadow-violet-600/20'
                : 'text-slate-700 hover:bg-violet-50 hover:text-violet-800 dark:text-slate-300 dark:hover:bg-violet-950/40 dark:hover:text-violet-200'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <FolderOpen className="h-4 w-4 shrink-0" />
              <span className="truncate">Portfolio</span>
            </span>
            {submissionsCount > 0 && (
              <span
                className={`font-mono text-[11px] tabular-nums shrink-0 ${
                  activeSection.type === 'portfolio'
                    ? 'text-violet-100'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {submissionsCount}
              </span>
            )}
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-3 pb-1">
            <p className="text-xs font-semibold text-slate-400 dark:text-slate-500">
              Plan de estudios
            </p>
            <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
              {stats.completedLessons}/{stats.totalLessons}
            </span>
          </div>

          {course.unidades.map((unit) => {
            const isExpanded = Boolean(expandedUnits[unit.id]);
            const unitCompletedCount = unit.lecciones.filter((l) =>
              progress.completedLessons.includes(l.id)
            ).length;
            const unitAllDone =
              unit.lecciones.length > 0 && unitCompletedCount === unit.lecciones.length;

            return (
              <div key={unit.id} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => toggleUnit(unit.id)}
                  className="group flex w-full items-start gap-2 rounded-xl px-2.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100/90 dark:text-slate-200 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  <span className="mt-0.5 shrink-0 text-slate-400 group-hover:text-violet-600 dark:group-hover:text-violet-400 transition-colors">
                    {isExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span className="flex-1 leading-snug">
                    <span className="font-mono text-violet-600 dark:text-violet-400 mr-1 tabular-nums">
                      {unit.numero}.
                    </span>
                    {unit.titulo}
                  </span>
                  <span
                    className={`font-mono text-[11px] font-medium tabular-nums shrink-0 mt-0.5 ${
                      unitAllDone
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {unitCompletedCount}/{unit.lecciones.length}
                  </span>
                </button>

                {isExpanded && (
                  <div className="pl-3.5 pr-0.5 pb-2 space-y-1">
                    {unit.lecciones.map((lesson) => {
                      const isActive =
                        activeSection.type === 'lesson' &&
                        activeSection.lessonId === lesson.id;
                      const isDone = progress.completedLessons.includes(lesson.id);
                      const viewedCount = (progress.viewedBlocks[lesson.id] ?? []).length;
                      const isInProgress = !isDone && viewedCount > 0;

                      return (
                        <button
                          key={lesson.id}
                          type="button"
                          onClick={() =>
                            selectSection({ type: 'lesson', lessonId: lesson.id })
                          }
                          className={`group relative flex w-full items-center gap-2 rounded-xl px-2.5 py-2.5 text-left text-[12.5px] transition-all duration-150 cursor-pointer ${
                            isActive
                              ? 'bg-violet-600 text-white font-semibold shadow-sm shadow-violet-600/25'
                              : isDone
                              ? 'text-slate-600 hover:bg-slate-100/90 dark:text-slate-400 dark:hover:bg-slate-800/70'
                              : isInProgress
                              ? 'bg-violet-50/70 text-violet-900 font-medium hover:bg-violet-100/70 dark:bg-violet-950/35 dark:text-violet-200 dark:hover:bg-violet-950/60'
                              : 'text-slate-600 hover:bg-slate-100/90 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
                          }`}
                        >
                          <span
                            className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full transition-colors ${
                              isActive
                                ? 'bg-white/25'
                                : isDone
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-400'
                                : isInProgress
                                ? 'bg-violet-200/80 dark:bg-violet-800/60'
                                : 'bg-slate-200/70 group-hover:bg-violet-200/70 dark:bg-slate-800 dark:group-hover:bg-violet-900/60'
                            }`}
                            aria-hidden="true"
                          >
                            {isDone ? (
                              <Check className="h-3 w-3 stroke-[2.5]" />
                            ) : isActive ? (
                              <span className="h-1.5 w-1.5 rounded-full bg-white" />
                            ) : isInProgress ? (
                              <span className="h-1.5 w-1.5 rounded-full bg-violet-600 dark:bg-violet-300" />
                            ) : (
                              <span className="h-1.5 w-1.5 rounded-full bg-slate-400/70 group-hover:bg-violet-500 dark:bg-slate-600" />
                            )}
                          </span>

                          <span
                            className={`font-mono text-[11px] tabular-nums shrink-0 ${
                              isActive
                                ? 'text-violet-100'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {lesson.codigo}
                          </span>
                          <span className="flex-1 truncate">{lesson.titulo}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="space-y-1 border-t border-slate-200/80 dark:border-slate-800 pt-5">
          <p className="px-3 pb-1 text-xs font-semibold text-slate-400 dark:text-slate-500">
            Cierre del curso
          </p>
          <button
            type="button"
            onClick={() => selectSection({ type: 'exam' })}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition-colors cursor-pointer ${
              activeSection.type === 'exam'
                ? 'bg-violet-600 text-white font-semibold shadow-sm shadow-violet-600/20'
                : 'text-slate-700 hover:bg-violet-50 hover:text-violet-800 dark:text-slate-300 dark:hover:bg-violet-950/40 dark:hover:text-violet-200'
            }`}
          >
            <Award className="h-4 w-4 shrink-0" />
            <span className="truncate">Evaluación final</span>
          </button>
          <button
            type="button"
            onClick={() => selectSection({ type: 'projects' })}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition-colors cursor-pointer ${
              activeSection.type === 'projects'
                ? 'bg-violet-600 text-white font-semibold shadow-sm shadow-violet-600/20'
                : 'text-slate-700 hover:bg-violet-50 hover:text-violet-800 dark:text-slate-300 dark:hover:bg-violet-950/40 dark:hover:text-violet-200'
            }`}
          >
            <FolderKanban className="h-4 w-4 shrink-0" />
            <span className="truncate">Proyecto final</span>
          </button>
          <button
            type="button"
            onClick={() => selectSection({ type: 'audit' })}
            className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm transition-colors cursor-pointer ${
              activeSection.type === 'audit'
                ? 'bg-violet-600 text-white font-semibold shadow-sm shadow-violet-600/20'
                : 'text-slate-700 hover:bg-violet-50 hover:text-violet-800 dark:text-slate-300 dark:hover:bg-violet-950/40 dark:hover:text-violet-200'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span className="truncate">Auditoría de calidad</span>
            </span>
            {course.auditoria && course.auditoria.contadores.criticos > 0 && (
              <span
                className={`font-mono text-[11px] font-bold tabular-nums shrink-0 ${
                  activeSection.type === 'audit'
                    ? 'text-rose-200'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {course.auditoria.contadores.criticos}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => selectSection({ type: 'sources' })}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition-colors cursor-pointer ${
              activeSection.type === 'sources'
                ? 'bg-violet-600 text-white font-semibold shadow-sm shadow-violet-600/20'
                : 'text-slate-700 hover:bg-violet-50 hover:text-violet-800 dark:text-slate-300 dark:hover:bg-violet-950/40 dark:hover:text-violet-200'
            }`}
          >
            <Library className="h-4 w-4 shrink-0" />
            <span className="truncate">Fuentes y referencias</span>
          </button>
          <button
            type="button"
            onClick={() => selectSection({ type: 'exports' })}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition-colors cursor-pointer ${
              activeSection.type === 'exports'
                ? 'bg-violet-600 text-white font-semibold shadow-sm shadow-violet-600/20'
                : 'text-slate-700 hover:bg-violet-50 hover:text-violet-800 dark:text-slate-300 dark:hover:bg-violet-950/40 dark:hover:text-violet-200'
            }`}
          >
            <Download className="h-4 w-4 shrink-0" />
            <span className="truncate">Exportaciones</span>
          </button>
        </div>
      </nav>
    </div>
  );

  // Compact gamified course header + active integrative project context bar
  const renderCompactCourseHeader = () => (
    <section className="rounded-2xl bg-white p-5 sm:p-6 shadow-[0_8px_30px_-14px_rgba(30,27,75,0.09)] border border-slate-200/80 dark:bg-[#141624] dark:border-slate-800/90 space-y-4 print:hidden">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate">
            {course.titulo}
          </h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="text-violet-700 dark:text-violet-400 font-semibold">
              {course.nivel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {course.duracionEstimada}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Layers className="h-3.5 w-3.5" />
              {course.unidades.length} unidades · {stats.totalLessons} lecciones
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {stats.approvedDeliverables}/{stats.totalDeliverables} entregas aprobadas
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {!isOwner
                ? 'Curso compartido'
                : course.estudio?.estado === 'publicado'
                ? 'Publicado'
                : course.estudio?.estado === 'archivado'
                ? 'Archivado'
                : 'Borrador'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isOwner && onOpenEditor && (
            <button
              type="button"
              onClick={onOpenEditor}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-violet-400 hover:text-violet-700 dark:border-slate-700 dark:bg-[#181B2C] dark:text-slate-200 whitespace-nowrap cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
              Editar temario
            </button>
          )}
          {isOwner && onOpenPublish && (
            <button
              type="button"
              onClick={onOpenPublish}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-violet-400 hover:text-violet-700 dark:border-slate-700 dark:bg-[#181B2C] dark:text-slate-200 whitespace-nowrap cursor-pointer"
            >
              <Share2 className="h-3.5 w-3.5" />
              Publicar y acceso
            </button>
          )}
          <button
            type="button"
            onClick={handleContinueWhereLeftOff}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-4.5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-violet-600/25 transition-all duration-150 hover:bg-violet-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            {nextPendingLesson ? 'Continuar donde lo dejé' : 'Ir al proyecto final'}
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
            {stats.completedLessons} de {stats.totalLessons} lecciones completadas
          </span>
          <span className="font-mono font-bold text-violet-700 dark:text-violet-400 tabular-nums">
            {stats.percent}%
          </span>
        </div>
        <div
          className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
          role="progressbar"
          aria-valuenow={stats.percent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-violet-600 to-purple-500 transition-all duration-500"
            style={{ width: `${stats.percent}%` }}
          />
        </div>
      </div>

      {course.proyectoIntegrador && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 min-w-0">
            <Briefcase className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
            <span className="font-semibold text-slate-800 dark:text-white shrink-0">
              Proyecto activo:
            </span>
            <span className="truncate">{course.proyectoIntegrador.titulo}</span>
          </span>
          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => selectSection({ type: 'audit' })}
              className={`inline-flex items-center gap-1 font-semibold cursor-pointer ${
                !course.auditoria
                  ? 'text-slate-500 hover:text-violet-700 dark:text-slate-400'
                  : course.auditoria.publicacion.cursoAprobadoPublicacion
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : course.auditoria.publicacion.estado === 'borrador_con_bloqueos'
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {!course.auditoria ? (
                <>
                  <ShieldQuestion className="h-3.5 w-3.5" />
                  Sin auditar
                </>
              ) : course.auditoria.publicacion.cursoAprobadoPublicacion ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {getPublicationStateLabel(course.auditoria.publicacion.estado)}
                </>
              ) : course.auditoria.publicacion.estado === 'borrador_con_bloqueos' ? (
                <>
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {getPublicationStateLabel(course.auditoria.publicacion.estado)}
                </>
              ) : (
                <>
                  <ShieldQuestion className="h-3.5 w-3.5" />
                  {getPublicationStateLabel(course.auditoria.publicacion.estado)}
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setEditingProject(true)}
              className="inline-flex items-center gap-1 font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-400 cursor-pointer shrink-0"
            >
              <Pencil className="h-3 w-3" />
              Ajustar
            </button>
          </div>
        </div>
      )}
    </section>
  );

  const renderProjectEditorModal = () =>
    editingProject && (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[2px]">
        <div className="w-full max-w-lg rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-slate-200 dark:bg-[#141624] dark:border-slate-700 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Definir tu proyecto integrador
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Este proyecto servirá de contexto en todas las lecciones, retos y en tu tutor ProfesorIA.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditingProject(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="edit-proj-title"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Nombre del proyecto
              </label>
              <input
                id="edit-proj-title"
                type="text"
                value={projectTitleDraft}
                onChange={(e) => setProjectTitleDraft(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-violet-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700 dark:bg-[#0F111C] dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-proj-desc"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Descripción breve y resultado esperado
              </label>
              <textarea
                id="edit-proj-desc"
                rows={3}
                value={projectDescDraft}
                onChange={(e) => setProjectDescDraft(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-violet-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700 dark:bg-[#0F111C] dark:text-slate-100"
              />
            </div>

            {course.proyectosFinales.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  O elegir una propuesta del curso:
                </p>
                <div className="flex flex-col gap-1.5">
                  {course.proyectosFinales.map((prop) => (
                    <button
                      key={prop.id}
                      type="button"
                      onClick={() => {
                        setProjectTitleDraft(prop.titulo);
                        setProjectDescDraft(prop.descripcion);
                      }}
                      className="text-left rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 hover:border-violet-400 hover:bg-violet-50 dark:border-slate-700 dark:bg-[#191C2E] dark:text-slate-200 transition-colors cursor-pointer"
                    >
                      {prop.titulo}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setEditingProject(false)}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSaveProjectEdit}
              className="rounded-xl bg-violet-600 px-5 py-2 text-xs font-semibold text-white hover:bg-violet-700 cursor-pointer"
            >
              Guardar proyecto
            </button>
          </div>
        </div>
      </div>
    );

  const renderOverview = () => (
    <div className="space-y-10">
      {/* Gamified Course Header Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-[#1A1333] shadow-[0_20px_50px_-20px_rgba(46,16,101,0.35)]">
        {!bannerError && (
          <img
            src={BANNER_IMAGE}
            alt="Rutas de aprendizaje estructuradas"
            referrerPolicy="no-referrer"
            onError={() => setBannerError(true)}
            className="absolute inset-0 h-full w-full object-cover opacity-45"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#120D26]/95 via-[#22154A]/80 to-[#2E1A66]/55" />

        <div className="relative z-10 p-7 sm:p-11 space-y-7">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-medium text-violet-100">
            <span className="font-semibold text-white">{course.nivel}</span>
            <span aria-hidden="true" className="text-violet-300/60">·</span>
            <span>{course.duracionEstimada}</span>
            <span aria-hidden="true" className="text-violet-300/60">·</span>
            <span className="tabular-nums">
              {course.unidades.length} unidades · {stats.totalLessons} lecciones
            </span>
            <span aria-hidden="true" className="text-violet-300/60">·</span>
            <span>{course.perfilObjetivo}</span>
          </div>

          <div className="space-y-3 max-w-3xl">
            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-white leading-[1.15]">
              {course.titulo}
            </h1>
            {course.subtitulo && (
              <p className="text-base sm:text-lg text-violet-100 font-medium leading-relaxed">
                {course.subtitulo}
              </p>
            )}
            <p className="text-sm sm:text-[15.5px] text-slate-200 leading-[1.7] pt-1 max-w-2xl">
              {course.descripcion}
            </p>
          </div>

          {/* Embedded global progress + CTA */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 pt-3 border-t border-white/15">
            <div className="flex-1 max-w-md space-y-2.5">
              <div className="flex items-center justify-between text-xs text-violet-100">
                <span className="font-medium tabular-nums">
                  {stats.completedLessons} de {stats.totalLessons} lecciones completadas ·{' '}
                  {stats.approvedDeliverables}/{stats.totalDeliverables} entregas
                </span>
                <span className="font-mono font-bold text-white tabular-nums">
                  {stats.percent}%
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-400 to-fuchsia-300 transition-all duration-500"
                  style={{ width: `${stats.percent}%` }}
                />
              </div>
            </div>

            {flatLessons.length > 0 && (
              <button
                type="button"
                onClick={handleContinueWhereLeftOff}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold text-violet-900 shadow-lg shadow-slate-950/25 transition-all duration-150 hover:bg-violet-50 hover:-translate-y-[1px] cursor-pointer whitespace-nowrap shrink-0"
              >
                <Play className="h-4 w-4 fill-current" />
                {nextPendingLesson
                  ? stats.completedLessons > 0
                    ? 'Continuar donde lo dejé'
                    : 'Empezar primera lección'
                  : 'Ver proyecto final'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Proyecto Integrador card */}
      <section className="rounded-3xl bg-white p-7 sm:p-9 shadow-[0_12px_36px_-18px_rgba(76,29,149,0.12)] border border-violet-200/80 dark:bg-[#141624] dark:border-violet-800/60 flex flex-col md:flex-row md:items-start md:justify-between gap-6">
        <div className="space-y-2.5 max-w-2xl">
          <p className="inline-flex items-center gap-2 text-xs font-semibold text-violet-700 dark:text-violet-400">
            <Briefcase className="h-4 w-4" />
            Proyecto integrador del curso
            {course.proyectoIntegrador?.origen === 'personalizado'
              ? ' · Personalizado'
              : ' · Propuesto'}
          </p>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            {course.proyectoIntegrador?.titulo || `Proyecto práctico de ${course.titulo}`}
          </h2>
          <p className="text-[15px] text-slate-600 dark:text-slate-300 leading-relaxed">
            {course.proyectoIntegrador?.descripcion ||
              'Elige o personaliza el proyecto real sobre el que aplicarás todas las unidades.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setEditingProject(true)}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-xs font-semibold text-violet-800 hover:bg-violet-100 dark:border-violet-700 dark:bg-violet-950/60 dark:text-violet-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Pencil className="h-3.5 w-3.5" />
          Cambiar o editar proyecto
        </button>
      </section>

      {/* Objetivos de aprendizaje */}
      <section className="rounded-3xl bg-white p-7 sm:p-9 shadow-[0_10px_35px_-16px_rgba(30,27,75,0.08)] border border-slate-200/80 dark:bg-[#141624] dark:border-slate-800/90 space-y-6">
        <div className="space-y-1.5">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            Objetivos de aprendizaje
          </h2>
          <p className="text-sm sm:text-[15px] text-slate-500 dark:text-slate-400">
            Al completar este recorrido serás capaz de:
          </p>
        </div>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-9 gap-y-4">
          {course.objetivosAprendizaje.map((obj, idx) => (
            <li
              key={idx}
              className="flex items-start gap-3 text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed"
            >
              <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-violet-600 dark:text-violet-400 mt-1" />
              <span>{obj}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Mapa general del curso */}
      <section className="space-y-6">
        <div className="space-y-1">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            Mapa general del curso
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
            {course.unidades.length} unidades · {stats.totalLessons} lecciones · Portfolio y presentación final
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {course.unidades.map((unit) => {
            const doneCount = unit.lecciones.filter((l) =>
              progress.completedLessons.includes(l.id)
            ).length;
            const allDone =
              unit.lecciones.length > 0 && doneCount === unit.lecciones.length;
            const unitPercent =
              unit.lecciones.length > 0
                ? Math.round((doneCount / unit.lecciones.length) * 100)
                : 0;

            return (
              <div
                key={unit.id}
                className="group flex flex-col justify-between rounded-2xl bg-white p-6 sm:p-7 shadow-[0_8px_28px_-14px_rgba(30,27,75,0.08)] border border-slate-200/80 transition-all duration-200 hover:-translate-y-0.5 hover:border-violet-300 hover:shadow-[0_14px_34px_-16px_rgba(109,40,217,0.16)] dark:bg-[#141624] dark:border-slate-800/90 dark:hover:border-violet-500/60"
              >
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-violet-700 dark:text-violet-400">
                      Unidad {unit.numero}
                    </span>
                    <span
                      className={`tabular-nums font-medium ${
                        allDone
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {doneCount} de {unit.lecciones.length} completadas
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-snug group-hover:text-violet-700 dark:group-hover:text-violet-300 transition-colors">
                    {unit.titulo}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {unit.resumen}
                  </p>
                </div>

                <div className="mt-6 space-y-3.5 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        allDone ? 'bg-emerald-500' : 'bg-violet-600 dark:bg-violet-500'
                      }`}
                      style={{ width: `${unitPercent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {allDone
                        ? 'Unidad completada'
                        : `${unit.lecciones.length} lecciones prácticas`}
                    </span>
                    {unit.lecciones[0] && (
                      <button
                        type="button"
                        onClick={() =>
                          selectSection({
                            type: 'lesson',
                            lessonId: unit.lecciones[0].id,
                          })
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-400 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Abrir unidad
                        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );

  const renderLesson = () => {
    if (!activeLessonEntry) return null;
    const { unit, lesson, prev, next } = activeLessonEntry;
    const isLessonDone = progress.completedLessons.includes(lesson.id);
    const {
      objetivosLeccion,
      ideaClave,
      ejemploAplicado,
      demostracionPasoAPaso,
      actividadPractica,
      retoProyecto,
      testRapido,
    } = lesson.bloques;
    const quizAnswers = progress.lessonQuizAnswers[lesson.id] ?? {};
    const quizChecked = Boolean(progress.lessonQuizChecked[lesson.id]);

    const activitySub = progress.submissions[makeSubmissionKey(lesson.id, 'actividad')];
    const challengeSub = progress.submissions[makeSubmissionKey(lesson.id, 'reto')];
    const activityDraft =
      progress.activityNotes[lesson.id] ?? activitySub?.textoEntregado ?? '';
    const challengeDraft =
      progress.challengeNotes[lesson.id] ?? challengeSub?.textoEntregado ?? '';

    const activityCriteria =
      actividadPractica.criteriosEvaluacion?.length
        ? actividadPractica.criteriosEvaluacion
        : [
            'Responde de forma directa a la consigna planteada.',
            'Aplica correctamente los conceptos explicados en la lección.',
            'Presenta un resultado claro, ordenado y práctico.',
          ];

    const BlockToggle = ({ blockKey }: { blockKey: BlockKey }) => {
      const viewed = isBlockViewed(lesson.id, blockKey);
      return (
        <button
          type="button"
          onClick={() => toggleBlockViewed(lesson.id, blockKey)}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
            viewed
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
              : 'bg-slate-100 text-slate-600 border border-transparent hover:bg-violet-50 hover:text-violet-700 dark:bg-slate-800/90 dark:text-slate-300 dark:hover:bg-violet-950/60 dark:hover:text-violet-300'
          }`}
        >
          <Check className="h-3.5 w-3.5" />
          {viewed ? 'Visto' : 'Marcar visto'}
        </button>
      );
    };

    const StatusPill = ({ approved, attempted }: { approved: boolean; attempted: boolean }) => (
      <span
        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
          approved
            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
            : attempted
            ? 'bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/45 dark:text-amber-300 dark:border-amber-800/70'
            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
        }`}
      >
        {approved ? (
          <>
            <CheckCircle2 className="h-3.5 w-3.5" />
            Aprobada
          </>
        ) : attempted ? (
          <>
            <AlertCircle className="h-3.5 w-3.5" />
            Por mejorar
          </>
        ) : (
          'Pendiente de entrega'
        )}
      </span>
    );

    return (
      <article className="space-y-8">
        {renderCompactCourseHeader()}

        {/* Lesson title header */}
        <header className="space-y-4 pt-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={() => selectSection({ type: 'overview' })}
              className="hover:text-violet-700 dark:hover:text-violet-400 transition-colors cursor-pointer"
            >
              Resumen
            </button>
            <span aria-hidden="true">/</span>
            <span>
              Unidad {unit.numero}: {unit.titulo}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{lesson.duracionMinutos} min</span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-5">
            <div className="space-y-2">
              <p className="font-mono text-xs font-semibold text-violet-700 dark:text-violet-400 tabular-nums">
                Lección {lesson.codigo}
              </p>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.16]">
                {lesson.titulo}
              </h1>
            </div>
            <button
              type="button"
              onClick={() => handleMarkLessonCompleted(lesson)}
              className={`inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                isLessonDone
                  ? 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700'
                  : 'bg-white text-slate-800 border border-slate-200 shadow-xs hover:border-violet-400 hover:text-violet-700 dark:bg-[#181B2C] dark:text-slate-100 dark:border-slate-700'
              }`}
            >
              <CheckCircle2 className="h-4 w-4" />
              {isLessonDone ? 'Lección completada' : 'Completar lección'}
            </button>
          </div>

          {completionNotice && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200"
            >
              <AlertCircle className="h-4.5 w-4.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>{completionNotice}</span>
            </div>
          )}
        </header>

        {/* 1. Objetivos de la lección */}
        {objetivosLeccion && objetivosLeccion.length > 0 && (
          <section className="rounded-2xl bg-violet-50/70 border border-violet-200/70 px-6 py-5 dark:bg-violet-950/25 dark:border-violet-800/50 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-violet-800 dark:text-violet-300">
              <Target className="h-4 w-4" />
              Objetivos de esta lección
            </div>
            <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-200">
              {objetivosLeccion.map((obj, idx) => (
                <li key={idx} className="flex items-start gap-2.5 leading-relaxed">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400 mt-0.5" />
                  <span>{obj}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* 2. Idea clave */}
        <section className="rounded-3xl bg-white p-7 sm:p-9 shadow-[0_12px_36px_-18px_rgba(76,29,149,0.12)] border border-slate-200/80 dark:bg-[#141624] dark:border-slate-800/90 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-violet-100 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300">
                <BookOpen className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
                  Idea clave
                </p>
                <h2 className="text-xl sm:text-[22px] font-bold text-slate-900 dark:text-white leading-snug">
                  {ideaClave.titulo}
                </h2>
              </div>
            </div>
            <BlockToggle blockKey="ideaClave" />
          </div>

          <div className="space-y-4 text-[16px] leading-[1.8] text-slate-700 dark:text-slate-200 max-w-prose">
            {ideaClave.contenido
              .split(/\n+/)
              .filter((p) => p.trim().length > 0)
              .map((paragraph, i) => (
                <p key={i}>{paragraph}</p>
              ))}
          </div>
        </section>

        {/* 3. Ejemplo aplicado */}
        <section className="rounded-3xl bg-white p-7 sm:p-9 shadow-[0_12px_36px_-18px_rgba(2,132,199,0.10)] border border-slate-200/80 dark:bg-[#141624] dark:border-slate-800/90 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                <Compass className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-semibold text-sky-700 dark:text-sky-400">
                  Ejemplo aplicado
                </p>
                <h2 className="text-xl sm:text-[22px] font-bold text-slate-900 dark:text-white leading-snug">
                  {ejemploAplicado.titulo}
                </h2>
              </div>
            </div>
            <BlockToggle blockKey="ejemploAplicado" />
          </div>

          <div className="space-y-5">
            <div className="rounded-2xl bg-sky-50/80 border border-sky-100 px-5 py-4 text-sm sm:text-[15px] text-sky-950 dark:bg-sky-950/35 dark:border-sky-800/50 dark:text-sky-100 leading-relaxed">
              <span className="font-semibold">Contexto: </span>
              {ejemploAplicado.contexto}
            </div>
            <div className="space-y-4 text-[16px] leading-[1.8] text-slate-700 dark:text-slate-200 max-w-prose">
              {ejemploAplicado.desarrollo
                .split(/\n+/)
                .filter((p) => p.trim().length > 0)
                .map((paragraph, i) => (
                  <p key={i}>{paragraph}</p>
                ))}
            </div>
          </div>
        </section>

        {/* 4. Demostración paso a paso */}
        {demostracionPasoAPaso && demostracionPasoAPaso.pasos?.length > 0 && (
          <section className="rounded-3xl bg-white p-7 sm:p-9 shadow-[0_12px_36px_-18px_rgba(79,70,229,0.10)] border border-slate-200/80 dark:bg-[#141624] dark:border-slate-800/90 space-y-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                  <ListChecks className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-indigo-700 dark:text-indigo-400">
                    Demostración paso a paso
                  </p>
                  <h2 className="text-xl sm:text-[22px] font-bold text-slate-900 dark:text-white leading-snug">
                    {demostracionPasoAPaso.titulo}
                  </h2>
                </div>
              </div>
              <BlockToggle blockKey="demostracionPasoAPaso" />
            </div>

            <ol className="space-y-3.5">
              {demostracionPasoAPaso.pasos.map((step, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-3.5 rounded-2xl bg-slate-50/70 border border-slate-200/70 px-4 py-3.5 text-[15px] text-slate-700 dark:bg-[#0F111C] dark:border-slate-800 dark:text-slate-200 leading-relaxed"
                >
                  <span className="font-mono text-xs font-bold text-indigo-700 bg-indigo-100 dark:bg-indigo-950/80 dark:text-indigo-300 rounded-lg px-2 py-0.5 shrink-0 tabular-nums mt-0.5">
                    {idx + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>

            {demostracionPasoAPaso.resultadoEsperado && (
              <div className="rounded-2xl bg-indigo-50/80 border border-indigo-100 px-5 py-3.5 text-sm text-indigo-950 dark:bg-indigo-950/35 dark:border-indigo-800/50 dark:text-indigo-100 leading-relaxed">
                <span className="font-semibold">Resultado esperado: </span>
                {demostracionPasoAPaso.resultadoEsperado}
              </div>
            )}
          </section>
        )}

        {/* 5. Actividad práctica con entrega y evaluación real */}
        <section className="rounded-3xl bg-white p-7 sm:p-9 shadow-[0_12px_36px_-18px_rgba(5,150,105,0.10)] border border-slate-200/80 dark:bg-[#141624] dark:border-slate-800/90 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <PenTool className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  Actividad práctica evaluable
                </p>
                <h2 className="text-xl sm:text-[22px] font-bold text-slate-900 dark:text-white leading-snug">
                  {actividadPractica.titulo}
                </h2>
              </div>
            </div>
            <StatusPill
              approved={Boolean(activitySub?.evaluacion?.aprobado)}
              attempted={Boolean(activitySub)}
            />
          </div>

          <div className="space-y-4">
            <p className="text-[16px] leading-[1.8] text-slate-700 dark:text-slate-200 max-w-prose">
              {actividadPractica.consigna}
            </p>
            <div className="rounded-2xl bg-emerald-50/80 border border-emerald-100 px-5 py-4 text-sm sm:text-[15px] text-emerald-950 dark:bg-emerald-950/35 dark:border-emerald-800/50 dark:text-emerald-100 leading-relaxed">
              <span className="font-semibold">Entregable esperado: </span>
              {actividadPractica.entregable}
            </div>
          </div>

          <SubmissionCard
            kind="actividad"
            lessonId={lesson.id}
            lessonCode={lesson.codigo}
            lessonTitle={lesson.titulo}
            unitNumber={unit.numero}
            unitTitle={unit.titulo}
            blockTitle={actividadPractica.titulo}
            consigna={actividadPractica.consigna}
            entregable={actividadPractica.entregable}
            criterios={activityCriteria}
            nivel={course.nivel}
            projectTitle={course.proyectoIntegrador?.titulo}
            draftText={activityDraft}
            onDraftChange={(val) => handleNoteChange(lesson.id, 'actividad', val)}
            existingSubmission={activitySub}
            onEvaluated={(sub) => handleSubmissionEvaluated(lesson, sub)}
            onAskTutor={(draft) => jumpToTutorWithDraft(actividadPractica.titulo, draft)}
          />
        </section>

        {/* 6. Reto aplicable al proyecto del alumno */}
        {retoProyecto && (
          <section className="rounded-3xl bg-white p-7 sm:p-9 shadow-[0_12px_36px_-18px_rgba(124,58,237,0.14)] border border-violet-200/80 dark:bg-[#141624] dark:border-violet-800/60 space-y-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-violet-100 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300">
                  <Rocket className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
                    Reto aplicable a tu proyecto
                  </p>
                  <h2 className="text-xl sm:text-[22px] font-bold text-slate-900 dark:text-white leading-snug">
                    {retoProyecto.titulo}
                  </h2>
                </div>
              </div>
              <StatusPill
                approved={Boolean(challengeSub?.evaluacion?.aprobado)}
                attempted={Boolean(challengeSub)}
              />
            </div>

            <div className="space-y-4">
              {course.proyectoIntegrador && (
                <p className="text-xs font-medium text-violet-700 dark:text-violet-300">
                  Aplicado a: «{course.proyectoIntegrador.titulo}»
                </p>
              )}
              <p className="text-[16px] leading-[1.8] text-slate-700 dark:text-slate-200 max-w-prose">
                {retoProyecto.consigna}
              </p>
              <div className="rounded-2xl bg-violet-50/80 border border-violet-100 px-5 py-4 text-sm sm:text-[15px] text-violet-950 dark:bg-violet-950/35 dark:border-violet-800/50 dark:text-violet-100 leading-relaxed">
                <span className="font-semibold">Avance para tu portfolio: </span>
                {retoProyecto.entregable}
              </div>
            </div>

            <SubmissionCard
              kind="reto"
              lessonId={lesson.id}
              lessonCode={lesson.codigo}
              lessonTitle={lesson.titulo}
              unitNumber={unit.numero}
              unitTitle={unit.titulo}
              blockTitle={retoProyecto.titulo}
              consigna={retoProyecto.consigna}
              entregable={retoProyecto.entregable}
              criterios={retoProyecto.criteriosEvaluacion}
              nivel={course.nivel}
              projectTitle={course.proyectoIntegrador?.titulo}
              draftText={challengeDraft}
              onDraftChange={(val) => handleNoteChange(lesson.id, 'reto', val)}
              existingSubmission={challengeSub}
              onEvaluated={(sub) => handleSubmissionEvaluated(lesson, sub)}
              onAskTutor={(draft) => jumpToTutorWithDraft(retoProyecto.titulo, draft)}
            />
          </section>
        )}

        {/* 7. Evaluación y retroalimentación (Test rápido) */}
        <section className="rounded-3xl bg-white p-7 sm:p-9 shadow-[0_12px_36px_-18px_rgba(124,58,237,0.12)] border border-slate-200/80 dark:bg-[#141624] dark:border-slate-800/90 space-y-7">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">
                <ClipboardCheck className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-semibold text-purple-700 dark:text-purple-400">
                  Evaluación y retroalimentación
                </p>
                <h2 className="text-xl sm:text-[22px] font-bold text-slate-900 dark:text-white leading-snug">
                  Test rápido de comprobación
                </h2>
              </div>
            </div>
            <BlockToggle blockKey="testRapido" />
          </div>

          <QuizBlock
            questions={testRapido}
            answers={quizAnswers}
            checked={quizChecked}
            onSelectAnswer={(qId, letter) =>
              handleLessonQuizAnswer(lesson.id, qId, letter)
            }
            onCheckAnswers={() => handleCheckLessonQuiz(lesson)}
            onReset={() => handleResetLessonQuiz(lesson.id)}
            submitLabel="Comprobar test rápido"
            compact
          />
        </section>

        {/* Asistente contextual Profesor IA */}
        <LessonTutorPanel
          courseTitle={course.titulo}
          nivel={course.nivel}
          lesson={lesson}
          project={course.proyectoIntegrador}
          messages={progress.tutorMessages[lesson.id] ?? []}
          onMessagesChange={(msgs) => handleTutorMessagesChange(lesson.id, msgs)}
          prefillPrompt={tutorPrefill}
          onConsumePrefill={() => setTutorPrefill(null)}
        />

        {/* Prev / Next lesson navigation */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 pt-6 border-t border-slate-200 dark:border-slate-800">
          {prev ? (
            <button
              type="button"
              onClick={() => selectSection({ type: 'lesson', lessonId: prev.lesson.id })}
              className="group flex items-center gap-3.5 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-left shadow-xs transition-all hover:border-violet-300 dark:border-slate-800 dark:bg-[#141624] cursor-pointer"
            >
              <ArrowLeft className="h-4.5 w-4.5 shrink-0 text-slate-400 group-hover:text-violet-600 transition-transform group-hover:-translate-x-0.5" />
              <div className="min-w-0">
                <p className="text-xs text-slate-400">Lección anterior</p>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {prev.lesson.codigo} {prev.lesson.titulo}
                </p>
              </div>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => selectSection({ type: 'overview' })}
              className="group flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm font-semibold text-slate-700 hover:border-violet-300 dark:border-slate-800 dark:bg-[#141624] dark:text-slate-200 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              Volver al resumen
            </button>
          )}

          {next ? (
            <button
              type="button"
              onClick={() => selectSection({ type: 'lesson', lessonId: next.lesson.id })}
              className="group flex items-center justify-end gap-3.5 rounded-2xl bg-violet-600 px-6 py-4 text-right text-white shadow-sm shadow-violet-600/25 transition-all hover:bg-violet-700 cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-xs text-violet-100">Siguiente lección</p>
                <p className="text-sm font-semibold truncate">
                  {next.lesson.codigo} {next.lesson.titulo}
                </p>
              </div>
              <ArrowRight className="h-4.5 w-4.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => selectSection({ type: 'projects' })}
              className="group flex items-center justify-end gap-3.5 rounded-2xl bg-violet-600 px-6 py-4 text-right text-white shadow-sm shadow-violet-600/25 transition-all hover:bg-violet-700 cursor-pointer"
            >
              <div>
                <p className="text-xs text-violet-100">Has llegado al cierre</p>
                <p className="text-sm font-semibold">Presentación del proyecto final</p>
              </div>
              <ArrowRight className="h-4.5 w-4.5 shrink-0" />
            </button>
          )}
        </div>
      </article>
    );
  };

  const renderExam = () => (
    <div className="space-y-8">
      {renderCompactCourseHeader()}

      <header className="space-y-2 pt-2">
        <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
          Cierre del curso
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Evaluación final
        </h1>
        <p className="text-sm sm:text-[15.5px] text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
          Pon a prueba lo aprendido a lo largo de todas las unidades. El resultado se
          integrará automáticamente en la presentación de tu proyecto final.
        </p>
      </header>

      <section className="rounded-3xl bg-white p-7 sm:p-9 shadow-[0_12px_36px_-18px_rgba(30,27,75,0.10)] border border-slate-200/80 dark:bg-[#141624] dark:border-slate-800/90">
        <QuizBlock
          questions={course.evaluacionFinal}
          answers={progress.finalExamAnswers}
          checked={progress.finalExamChecked}
          onSelectAnswer={handleFinalExamAnswer}
          onCheckAnswers={() =>
            onUpdateProgress((prev) => ({ ...prev, finalExamChecked: true }))
          }
          onReset={() =>
            onUpdateProgress((prev) => ({
              ...prev,
              finalExamAnswers: {},
              finalExamChecked: false,
            }))
          }
          submitLabel="Corregir evaluación final"
        />
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => selectSection({ type: 'projects' })}
          className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-violet-600 dark:hover:bg-violet-700 transition-colors cursor-pointer whitespace-nowrap"
        >
          Ir a la presentación del proyecto final
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );

  const renderSources = () => {
    const verifiedWebSources = course.fuentesWeb ?? [];
    const verifiedRefs = course.fuentes.filter((f) => Boolean(f.verificada && f.url));
    const recommendedRefs = course.fuentes.filter((f) => !(f.verificada && f.url));

    return (
      <div className="space-y-8">
        {renderCompactCourseHeader()}

        <header className="space-y-2 pt-2">
          <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
            Rigor y transparencia
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Fuentes y referencias
          </h1>
          <p className="text-sm sm:text-[15.5px] text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
            Diferenciamos claramente entre fuentes verificadas mediante búsqueda web en vivo
            y recomendaciones bibliográficas para ampliar tu estudio (sin enlaces inventados).
          </p>
          {course.notaBusquedaWeb && (
            <p className="mt-3 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200 max-w-2xl">
              {course.notaBusquedaWeb}
            </p>
          )}
        </header>

        {/* Bloque 1: Fuentes verificadas en la web */}
        <section className="rounded-3xl bg-white p-7 sm:p-8 shadow-[0_10px_35px_-16px_rgba(30,27,75,0.08)] border border-emerald-200/80 dark:bg-[#141624] dark:border-emerald-800/50 space-y-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Fuentes verificadas
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enlaces reales contrastados directamente durante la búsqueda web.
              </p>
            </div>
          </div>

          {verifiedWebSources.length === 0 && verifiedRefs.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              No hay enlaces verificados en vivo para este curso. Consulta las recomendaciones
              bibliográficas debajo para profundizar en fuentes oficiales y manuales de referencia.
            </p>
          ) : (
            <div className="space-y-4">
              {verifiedRefs.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {verifiedRefs.map((src, idx) => (
                    <div
                      key={idx}
                      className="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-5 dark:border-emerald-900/50 dark:bg-emerald-950/20 space-y-2.5"
                    >
                      <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
                        <span className="font-semibold">{src.tipo}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{src.autorOFuente}</span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        {src.titulo}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {src.descripcion}
                      </p>
                      {src.url && isSafeHttpUrl(src.url) && (
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-900 dark:text-emerald-400"
                        >
                          Abrir enlace verificado
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                      {src.ultimaComprobacionEn && (
                        <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                          Última comprobación: {formatAuditDate(src.ultimaComprobacionEn)}
                          {src.estadoEnlace === 'activo' || src.estadoEnlace === 'redireccion'
                            ? ` · Enlace activo${src.httpStatus ? ` (${src.httpStatus})` : ''}`
                            : src.estadoEnlace === 'roto'
                            ? ` · Enlace no funciona${src.httpStatus ? ` (${src.httpStatus})` : ''}`
                            : ''}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {verifiedWebSources.length > 0 && (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800 pt-1">
                  {verifiedWebSources
                    .filter((webSrc) => isSafeHttpUrl(webSrc.url))
                    .map((webSrc, idx) => (
                    <li key={idx} className="py-3">
                      <a
                        href={webSrc.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group flex items-center justify-between gap-4 text-sm text-slate-700 hover:text-emerald-700 dark:text-slate-300 dark:hover:text-emerald-300 transition-colors"
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <Globe className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span className="truncate font-medium">
                            {webSrc.title || webSrc.url}
                          </span>
                        </span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-emerald-600" />
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* Bloque 2: Recomendaciones bibliográficas */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Recomendaciones bibliográficas
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Obras clásicas, manuales y entidades sugeridas para estudiar con mayor profundidad.
              </p>
            </div>
            <button
              type="button"
              onClick={() => selectSection({ type: 'audit' })}
              className="text-xs font-semibold text-violet-700 hover:underline dark:text-violet-400 cursor-pointer"
            >
              Comprobar en Auditoría
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {recommendedRefs.map((src, idx) => (
              <div
                key={idx}
                className="flex flex-col justify-between rounded-2xl bg-white p-6 shadow-[0_8px_28px_-14px_rgba(30,27,75,0.08)] border border-slate-200/80 dark:bg-[#141624] dark:border-slate-800/90 space-y-3"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-violet-700 dark:text-violet-400">
                      {src.tipo}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{src.autorOFuente}</span>
                    {src.esFuentePrimaria && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          Oficial / primaria
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {src.titulo}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {src.descripcion}
                  </p>
                </div>
                <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {src.ultimaComprobacionEn
                    ? `Última comprobación: ${formatAuditDate(src.ultimaComprobacionEn)} · sin enlace verificado externamente`
                    : 'Recomendación editorial · sin enlace verificado en vivo'}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex flex-col">
      {/* Slim mobile bar to open syllabus drawer */}
      <div className="sticky top-16 z-20 flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/95 px-4 py-2.5 backdrop-blur-sm dark:border-slate-800/80 dark:bg-[#0F111C]/95 lg:hidden print:hidden">
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-[#181B2C] dark:text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Menu className="h-4 w-4 text-violet-600 dark:text-violet-400" />
          Plan de estudios
        </button>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-20 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800 shrink-0">
            <div
              className="h-full rounded-full bg-violet-600 transition-all duration-300"
              style={{ width: `${stats.percent}%` }}
            />
          </div>
          <span className="font-mono text-xs font-semibold text-violet-700 dark:text-violet-400 tabular-nums shrink-0">
            {stats.percent}%
          </span>
        </div>
      </div>

      {/* Main layout */}
      <div className="mx-auto flex w-full max-w-[1440px] flex-1">
        <aside className="hidden lg:block w-72 shrink-0 border-r border-slate-200/80 bg-white dark:border-slate-800/80 dark:bg-[#0F111C] transition-colors duration-200 print:hidden">
          <div className="sticky top-16 h-[calc(100vh-4rem)] overflow-hidden">
            {renderSidebarContent()}
          </div>
        </aside>

        {sidebarOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden print:hidden">
            <div
              className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl dark:bg-[#0F111C]">
              {renderSidebarContent()}
            </aside>
          </div>
        )}

        <main className="flex-1 min-w-0 px-5 sm:px-9 lg:px-14 py-9 sm:py-12">
          <div className="mx-auto max-w-4xl">
            {activeSection.type === 'overview' && renderOverview()}
            {activeSection.type === 'lesson' && renderLesson()}
            {activeSection.type === 'portfolio' && (
              <div className="space-y-8">
                {renderCompactCourseHeader()}
                <PortfolioView
                  course={course}
                  submissions={progress.submissions}
                  onOpenLesson={(lessonId) => selectSection({ type: 'lesson', lessonId })}
                  onGoToPresentation={() => selectSection({ type: 'projects' })}
                />
              </div>
            )}
            {activeSection.type === 'exam' && renderExam()}
            {activeSection.type === 'projects' && (
              <div className="space-y-8">
                {renderCompactCourseHeader()}
                <FinalPresentationView
                  course={course}
                  submissions={progress.submissions}
                  finalExamSummary={finalExamSummary}
                  presentation={progress.finalPresentation}
                  onPresentationGenerated={handlePresentationGenerated}
                  onGoToSources={() => selectSection({ type: 'sources' })}
                />
              </div>
            )}
            {activeSection.type === 'audit' && (
              <div className="space-y-8">
                {renderCompactCourseHeader()}
                {canExport && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleExportCourseJson}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141624] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-violet-400 transition-colors cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Exportar curso (JSON)
                    </button>
                  </div>
                )}
                {canAudit ? (
                  <CourseAuditPanel
                    course={course}
                    onUpdateAudit={onUpdateAudit}
                    onOpenLessonByCode={(codigo) => {
                      const match = flatLessons.find((entry) => entry.lesson.codigo === codigo);
                      if (match) {
                        selectSection({ type: 'lesson', lessonId: match.lesson.id });
                      }
                    }}
                    onGoToSources={() => selectSection({ type: 'sources' })}
                  />
                ) : (
                  <section className="rounded-3xl bg-white dark:bg-[#141624] border border-violet-200 dark:border-violet-800/70 p-10 text-center space-y-4">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                      <Lock className="h-6 w-6" />
                    </div>
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                      Auditoría disponible desde el plan PREMIUM
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto leading-relaxed">
                      Tu plan actual ({effectivePlan.nombre}) incluye el aula virtual básica y
                      cursos de demostración. La verificación de fuentes, afirmaciones y calidad
                      pedagógica se habilita en PREMIUM y PRO.
                    </p>
                    {onOpenPlans && (
                      <button
                        type="button"
                        onClick={onOpenPlans}
                        className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-700 transition-colors cursor-pointer"
                      >
                        Ver planes y límites
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    )}
                  </section>
                )}
              </div>
            )}
            {activeSection.type === 'sources' && (
              <div className="space-y-4">
                {canExport && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleExportCourseJson}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141624] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-violet-400 transition-colors cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Exportar curso (JSON)
                    </button>
                  </div>
                )}
                {renderSources()}
              </div>
            )}
            {activeSection.type === 'exports' && (
              <div className="space-y-8">
                {renderCompactCourseHeader()}
                <ExportsView
                  mode="classroom"
                  activeCourse={course}
                  activeCourseId={courseId}
                  activeCourseOwnerUid={ownerUid}
                  isOwner={isOwner}
                  onOpenPlans={onOpenPlans}
                  onOpenAuth={onOpenAuth}
                />
              </div>
            )}
          </div>
        </main>
      </div>

      {renderProjectEditorModal()}
    </div>
  );
}

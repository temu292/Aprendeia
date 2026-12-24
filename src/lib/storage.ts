import type { CourseProgressState, GeneratedCourse } from '../types/course';

const COURSE_KEY = 'profesoria_active_course_v1';
const PROGRESS_KEY = 'profesoria_course_progress_v1';

export function createEmptyProgress(): CourseProgressState {
  return {
    completedLessons: [],
    viewedBlocks: {},
    activityNotes: {},
    challengeNotes: {},
    submissions: {},
    tutorMessages: {},
    lessonQuizAnswers: {},
    lessonQuizChecked: {},
    finalExamAnswers: {},
    finalExamChecked: false,
    lastSection: { type: 'overview' },
  };
}

export function loadSavedCourse(): GeneratedCourse | null {
  try {
    const raw = localStorage.getItem(COURSE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.titulo === 'string' && Array.isArray(parsed.unidades)) {
      return parsed as GeneratedCourse;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCourse(course: GeneratedCourse): void {
  try {
    localStorage.setItem(COURSE_KEY, JSON.stringify(course));
  } catch {
    // Ignore storage quota issues silently
  }
}

export function clearSavedCourse(): void {
  try {
    localStorage.removeItem(COURSE_KEY);
    localStorage.removeItem(PROGRESS_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadCourseProgress(): CourseProgressState {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return createEmptyProgress();
    const parsed = JSON.parse(raw);
    return {
      ...createEmptyProgress(),
      ...parsed,
      submissions: parsed?.submissions && typeof parsed.submissions === 'object' ? parsed.submissions : {},
      tutorMessages: parsed?.tutorMessages && typeof parsed.tutorMessages === 'object' ? parsed.tutorMessages : {},
      challengeNotes: parsed?.challengeNotes && typeof parsed.challengeNotes === 'object' ? parsed.challengeNotes : {},
    };
  } catch {
    return createEmptyProgress();
  }
}

export function saveCourseProgress(progress: CourseProgressState): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage errors
  }
}

export function makeSubmissionKey(lessonId: string, kind: 'actividad' | 'reto'): string {
  return `${lessonId}:${kind}`;
}

export function isLessonVerifiedComplete(
  lessonId: string,
  progress: CourseProgressState,
  hasReto: boolean
): {
  activityApproved: boolean;
  challengeApproved: boolean;
  quizChecked: boolean;
  canComplete: boolean;
} {
  const activitySub = progress.submissions[makeSubmissionKey(lessonId, 'actividad')];
  const challengeSub = progress.submissions[makeSubmissionKey(lessonId, 'reto')];
  const activityApproved = Boolean(activitySub?.evaluacion?.aprobado);
  const challengeApproved = !hasReto || Boolean(challengeSub?.evaluacion?.aprobado);
  const quizChecked = Boolean(progress.lessonQuizChecked[lessonId]);
  const canComplete = activityApproved && challengeApproved;
  return { activityApproved, challengeApproved, quizChecked, canComplete };
}

export function calculateCourseProgressPercent(
  course: GeneratedCourse,
  progress: CourseProgressState
): {
  percent: number;
  completedBlocks: number;
  totalBlocks: number;
  completedLessons: number;
  totalLessons: number;
  approvedDeliverables: number;
  totalDeliverables: number;
} {
  let totalLessons = 0;
  let completedLessons = 0;
  let totalBlocks = 0;
  let completedBlocks = 0;
  let approvedDeliverables = 0;
  let totalDeliverables = 0;

  for (const unit of course.unidades) {
    for (const lesson of unit.lecciones) {
      totalLessons += 1;
      const hasReto = Boolean(lesson.bloques.retoProyecto);
      const hasDemo = Boolean(lesson.bloques.demostracionPasoAPaso?.pasos?.length);
      const lessonBlocksCount = 4 + (hasDemo ? 1 : 0) + (hasReto ? 1 : 0);

      totalDeliverables += hasReto ? 2 : 1;
      const actSub = progress.submissions[makeSubmissionKey(lesson.id, 'actividad')];
      if (actSub?.evaluacion?.aprobado) approvedDeliverables += 1;
      if (hasReto) {
        const retSub = progress.submissions[makeSubmissionKey(lesson.id, 'reto')];
        if (retSub?.evaluacion?.aprobado) approvedDeliverables += 1;
      }

      const lessonDone = progress.completedLessons.includes(lesson.id);
      if (lessonDone) completedLessons += 1;

      totalBlocks += lessonBlocksCount;
      if (lessonDone) {
        completedBlocks += lessonBlocksCount;
      } else {
        const viewed = new Set(progress.viewedBlocks[lesson.id] ?? []);
        if (actSub?.evaluacion?.aprobado) viewed.add('actividadPractica');
        if (hasReto && progress.submissions[makeSubmissionKey(lesson.id, 'reto')]?.evaluacion?.aprobado) {
          viewed.add('retoProyecto');
        }
        completedBlocks += Math.min(lessonBlocksCount, viewed.size);
      }
    }
  }

  const percent = totalBlocks > 0 ? Math.round((completedBlocks / totalBlocks) * 100) : 0;
  return {
    percent,
    completedBlocks,
    totalBlocks,
    completedLessons,
    totalLessons,
    approvedDeliverables,
    totalDeliverables,
  };
}

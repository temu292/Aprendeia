import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Clock,
  GraduationCap,
  Layers,
  Loader2,
  Target,
} from 'lucide-react';
import type {
  CourseModality,
  CourseRequest,
  GeneratedCourse,
  PreferredFormat,
  StudentLevel,
} from '../types/course';
import { DEMO_COURSES, type DemoCourseCatalogItem } from '../lib/demoCourses';

interface CourseDesignerHomeProps {
  onGenerate: (request: CourseRequest) => Promise<void>;
  isLoading: boolean;
  error: string | null;
  savedCourse: GeneratedCourse | null;
  onOpenSavedCourse: () => void;
  onOpenDemoCourse?: (demo: DemoCourseCatalogItem) => void;
}

const LEVELS: StudentLevel[] = ['Principiante', 'Intermedio', 'Avanzado'];
const FORMATS: PreferredFormat[] = [
  'Lecturas breves',
  'Lecturas + ejercicios',
  'Esquemas + problemas',
  'Mixto',
];

const MODALITIES: Array<{ id: CourseModality; label: string; hint: string }> = [
  { id: 'personal', label: 'Aprendizaje personal', hint: 'Curso a medida para estudiar a tu ritmo' },
  { id: 'propio', label: 'Enseñar mis conocimientos', hint: 'Estructura tu curso para alumnos' },
  { id: 'corporativo', label: 'Formación de empleados', hint: 'Capacitación para equipos y empresas' },
];

const QUICK_EXAMPLES: Array<{ label: string; preset: CourseRequest }> = [
  {
    label: 'Historia de España (EBAU)',
    preset: {
      tema: 'Historia de España del siglo XIX y XX',
      nivel: 'Intermedio',
      perfil: 'Estudiante de 2º de Bachillerato',
      objetivo: 'Preparar y aprobar el examen de la EBAU con seguridad',
      tiempoDisponible: '5 semanas, 45 min al día',
      formato: 'Esquemas + problemas',
      proyectoIntegrador: 'Dosier de comentarios de texto históricos resueltos para la EBAU',
    },
  },
  {
    label: 'Química orgánica',
    preset: {
      tema: 'Fundamentos de química orgánica y reacciones',
      nivel: 'Principiante',
      perfil: 'Estudiante de 1º de Química',
      objetivo: 'Comprender los mecanismos básicos de reacción y formulación',
      tiempoDisponible: '4 semanas, 40 min al día',
      formato: 'Lecturas + ejercicios',
      proyectoIntegrador: 'Guía visual de rutas de síntesis y mecanismos orgánicos básicos',
    },
  },
  {
    label: 'Productividad académica',
    preset: {
      tema: 'Gestión del tiempo y técnicas de estudio profundo',
      nivel: 'Principiante',
      perfil: 'Estudiante universitario en época de exámenes',
      objetivo: 'Organizar mi semana sin procrastinar y retener mejor el temario',
      tiempoDisponible: '3 semanas, 25 min al día',
      formato: 'Mixto',
      proyectoIntegrador: 'Sistema semanal personal de estudio profundo y repaso espaciado',
    },
  },
  {
    label: 'Marketing digital B2B',
    preset: {
      tema: 'Estrategia de contenidos y embudos B2B',
      nivel: 'Avanzado',
      perfil: 'Profesional de marketing en empresa tecnológica',
      objetivo: 'Diseñar una estrategia medible de captación y nutrición de clientes',
      tiempoDisponible: '4 semanas, 30 min al día',
      formato: 'Lecturas + ejercicios',
      proyectoIntegrador: 'Plan trimestral de contenidos y embudo de conversión B2B para un SaaS',
    },
  },
];

const LOADING_STAGES = [
  'Consultando fuentes y referencias actualizadas sobre el tema…',
  'Diseñando las rutas de aprendizaje y tu proyecto integrador…',
  'Redactando lecciones, demostraciones, ejemplos y retos prácticos…',
  'Preparando los test rápidos, las rúbricas y la evaluación final…',
];

const HERO_IMAGE = '/src/assets/images/hero_virtual_classroom_1798058290153.jpg';

export default function CourseDesignerHome({
  onGenerate,
  isLoading,
  error,
  savedCourse,
  onOpenSavedCourse,
  onOpenDemoCourse,
}: CourseDesignerHomeProps) {
  const [form, setForm] = useState<CourseRequest>({
    tema: '',
    nivel: 'Principiante',
    perfil: '',
    objetivo: '',
    tiempoDisponible: '',
    formato: 'Mixto',
    proyectoIntegrador: '',
    modalidad: 'personal',
    organizacion: '',
  });
  const [validationError, setValidationError] = useState<string | null>(null);
  const [stageIndex, setStageIndex] = useState(0);
  const [imageError, setImageError] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!isLoading) {
      setStageIndex(0);
      submittingRef.current = false;
      return;
    }
    const timer = window.setInterval(() => {
      setStageIndex((prev) => (prev + 1 < LOADING_STAGES.length ? prev + 1 : prev));
    }, 4500);
    return () => window.clearInterval(timer);
  }, [isLoading]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || submittingRef.current) {
      return;
    }
    if (
      !form.tema.trim() ||
      !form.perfil.trim() ||
      !form.objetivo.trim() ||
      !form.tiempoDisponible.trim()
    ) {
      setValidationError(
        'Completa todos los campos obligatorios para que podamos diseñar un plan ajustado a tu objetivo.'
      );
      return;
    }
    setValidationError(null);
    submittingRef.current = true;
    try {
      await onGenerate({
        tema: form.tema.trim(),
        nivel: form.nivel,
        perfil: form.perfil.trim(),
        objetivo: form.objetivo.trim(),
        tiempoDisponible: form.tiempoDisponible.trim(),
        formato: form.formato,
        proyectoIntegrador: form.proyectoIntegrador?.trim() || undefined,
        modalidad: form.modalidad ?? 'personal',
        organizacion: form.organizacion?.trim() || undefined,
      });
    } finally {
      submittingRef.current = false;
    }
  };

  const applyPreset = (preset: CourseRequest) => {
    setForm(preset);
    setValidationError(null);
    const formEl = document.getElementById('course-form-card');
    if (formEl) {
      formEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const activeError = validationError || error;

  const inputBaseClass =
    'w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-all duration-150 hover:border-violet-300 focus:border-violet-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700/80 dark:bg-[#0F111C] dark:text-slate-100 dark:placeholder:text-slate-500 dark:hover:border-violet-500/60 dark:focus:border-violet-400 dark:focus:bg-[#121422] dark:focus:ring-violet-400/25';

  return (
    <div className="mx-auto max-w-6xl px-5 sm:px-8 lg:px-10 pt-14 pb-24 space-y-20">
      {/* Hero section: airy 2-column split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-center space-y-7">
          <div className="space-y-5">
            <p className="text-sm font-semibold text-violet-700 dark:text-violet-400 tracking-tight">
              Planificación docente personalizada
            </p>
            <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-bold tracking-tight text-slate-900 dark:text-white leading-[1.1]">
              Crea tu aula virtual en minutos
            </h1>
            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-[1.7] max-w-xl">
              Indica qué quieres aprender, tu punto de partida y tu disponibilidad.
              Diseñamos un plan de estudio completo con unidades, lecciones claras,
              ejemplos reales, actividades y evaluaciones contrastadas con fuentes
              actuales.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-7 gap-y-3 text-sm text-slate-600 dark:text-slate-400 pt-1">
            <span className="inline-flex items-center gap-2">
              <Layers className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              6 a 8 unidades guiadas
            </span>
            <span className="inline-flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              Lecciones en 4 bloques
            </span>
            <span className="inline-flex items-center gap-2">
              <Target className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              Evaluación y fuentes reales
            </span>
          </div>

          {savedCourse && !isLoading && (
            <div className="pt-2">
              <button
                type="button"
                onClick={onOpenSavedCourse}
                className="group inline-flex items-center gap-2.5 text-sm font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-400 dark:hover:text-violet-300 transition-colors cursor-pointer"
              >
                <span className="border-b border-violet-300 dark:border-violet-600 group-hover:border-violet-700 dark:group-hover:border-violet-300 pb-0.5">
                  Retomar último curso: {savedCourse.titulo}
                </span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </button>
            </div>
          )}
        </div>

        <div className="lg:col-span-5">
          <div className="relative h-64 sm:h-72 lg:h-full min-h-[300px] overflow-hidden rounded-3xl bg-gradient-to-br from-violet-100 via-slate-100 to-indigo-100 dark:from-violet-950/60 dark:via-slate-900 dark:to-indigo-950/60 shadow-[0_20px_50px_-20px_rgba(76,29,149,0.18)] dark:shadow-[0_20px_50px_-20px_rgba(0,0,0,0.6)]">
            {!imageError ? (
              <img
                src={HERO_IMAGE}
                alt="Escritorio de estudio luminoso preparado para aprender"
                referrerPolicy="no-referrer"
                onError={() => setImageError(true)}
                className="h-full w-full object-cover object-center transition-transform duration-500 hover:scale-[1.02]"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center">
                <GraduationCap className="h-12 w-12 text-violet-400 mb-3" />
                <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                  Tu espacio de estudio estructurado
                </p>
              </div>
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/20 via-transparent to-transparent dark:from-slate-950/50" />
          </div>
        </div>
      </section>

      {/* Main designer card */}
      <section
        id="course-form-card"
        className="mx-auto max-w-4xl rounded-3xl bg-white p-7 sm:p-11 shadow-[0_18px_50px_-20px_rgba(30,27,75,0.10)] border border-slate-200/80 dark:bg-[#141624] dark:border-slate-800/90 dark:shadow-[0_20px_50px_-20px_rgba(0,0,0,0.65)] transition-colors duration-200"
      >
        {isLoading ? (
          <div className="py-14 px-4 text-center space-y-6">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
            <div className="space-y-2.5 max-w-lg mx-auto">
              <h2 className="text-2xl font-semibold text-slate-900 dark:text-white">
                Preparando tu aula sobre «{form.tema}»
              </h2>
              <p className="text-sm sm:text-[15px] text-slate-600 dark:text-slate-300 leading-relaxed min-h-[2.5rem]">
                {LOADING_STAGES[stageIndex]}
              </p>
            </div>
            <div className="mx-auto max-w-md space-y-3 pt-2">
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-violet-600 dark:bg-violet-500 transition-all duration-700"
                  style={{ width: `${((stageIndex + 1) / LOADING_STAGES.length) * 90}%` }}
                />
              </div>
              <p className="text-xs text-slate-400 dark:text-slate-500 leading-relaxed">
                Este proceso suele tardar entre 25 y 60 segundos al estructurar todas
                las unidades, ejercicios y referencias reales.
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-9" noValidate>
            <div className="space-y-2 border-b border-slate-100 dark:border-slate-800 pb-6">
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
                Configura tu plan de estudio
              </h2>
              <p className="text-sm sm:text-[15px] text-slate-500 dark:text-slate-400">
                Cuanto más concreto sea tu objetivo, más útil y práctico será el recorrido.
              </p>
            </div>

            {activeError && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200"
              >
                <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
                <span>{activeError}</span>
              </div>
            )}

            <div className="space-y-2.5">
              <p className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                ¿Para qué creas este curso?
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {MODALITIES.map((item) => {
                  const selected = (form.modalidad ?? 'personal') === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setForm({ ...form, modalidad: item.id })}
                      className={`rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-violet-500 bg-violet-50/70 dark:border-violet-500 dark:bg-violet-950/35'
                          : 'border-slate-200 bg-slate-50/50 hover:border-violet-300 dark:border-slate-700/80 dark:bg-[#0F111C]'
                      }`}
                    >
                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                        {item.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        {item.hint}
                      </p>
                    </button>
                  );
                })}
              </div>
              {(form.modalidad === 'propio' || form.modalidad === 'corporativo') && (
                <div className="pt-2">
                  <label
                    htmlFor="curso-organizacion"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    {form.modalidad === 'corporativo'
                      ? 'Empresa, área o equipo (opcional)'
                      : 'Nombre de tu academia o marca docente (opcional)'}
                  </label>
                  <input
                    id="curso-organizacion"
                    type="text"
                    value={form.organizacion ?? ''}
                    onChange={(e) => setForm({ ...form, organizacion: e.target.value })}
                    placeholder={
                      form.modalidad === 'corporativo'
                        ? 'Ej.: Operaciones · Onboarding comercial'
                        : 'Ej.: Academia de Finanzas'
                    }
                    className={inputBaseClass}
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-7">
              {/* Tema */}
              <div className="md:col-span-2 space-y-2.5">
                <label
                  htmlFor="curso-tema"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                >
                  Tema del curso
                </label>
                <input
                  id="curso-tema"
                  type="text"
                  value={form.tema}
                  onChange={(e) => setForm({ ...form, tema: e.target.value })}
                  placeholder="Ej.: Química orgánica básica, Historia contemporánea de España, Finanzas personales…"
                  className={inputBaseClass}
                />
              </div>

              {/* Nivel */}
              <div className="space-y-2.5">
                <label
                  htmlFor="curso-nivel"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                >
                  Nivel del alumno
                </label>
                <select
                  id="curso-nivel"
                  value={form.nivel}
                  onChange={(e) =>
                    setForm({ ...form, nivel: e.target.value as StudentLevel })
                  }
                  className={inputBaseClass}
                >
                  {LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>

              {/* Formato preferido */}
              <div className="space-y-2.5">
                <label
                  htmlFor="curso-formato"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                >
                  Formato preferido
                </label>
                <select
                  id="curso-formato"
                  value={form.formato}
                  onChange={(e) =>
                    setForm({ ...form, formato: e.target.value as PreferredFormat })
                  }
                  className={inputBaseClass}
                >
                  {FORMATS.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt}
                    </option>
                  ))}
                </select>
              </div>

              {/* Perfil */}
              <div className="space-y-2.5">
                <label
                  htmlFor="curso-perfil"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                >
                  Perfil del alumno
                </label>
                <input
                  id="curso-perfil"
                  type="text"
                  value={form.perfil}
                  onChange={(e) => setForm({ ...form, perfil: e.target.value })}
                  placeholder="Ej.: Estudiante de bachillerato, Profesional de marketing…"
                  className={inputBaseClass}
                />
              </div>

              {/* Tiempo disponible */}
              <div className="space-y-2.5">
                <label
                  htmlFor="curso-tiempo"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                >
                  Tiempo disponible
                </label>
                <div className="relative">
                  <Clock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-slate-500" />
                  <input
                    id="curso-tiempo"
                    type="text"
                    value={form.tiempoDisponible}
                    onChange={(e) =>
                      setForm({ ...form, tiempoDisponible: e.target.value })
                    }
                    placeholder="Ej.: 4 semanas, 30 min al día"
                    className={`${inputBaseClass} pl-10`}
                  />
                </div>
              </div>

              {/* Objetivo principal */}
              <div className="md:col-span-2 space-y-2.5">
                <label
                  htmlFor="curso-objetivo"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                >
                  Objetivo principal
                </label>
                <input
                  id="curso-objetivo"
                  type="text"
                  value={form.objetivo}
                  onChange={(e) => setForm({ ...form, objetivo: e.target.value })}
                  placeholder="Ej.: Aprobar la EBAU, entender los mecanismos básicos, organizar mejor mi tiempo…"
                  className={inputBaseClass}
                />
              </div>

              {/* Proyecto integrador (opcional) */}
              <div className="md:col-span-2 space-y-2.5">
                <label
                  htmlFor="curso-proyecto"
                  className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200"
                >
                  <span>Proyecto integrador que construirás</span>
                  <span className="text-xs font-normal text-slate-400 dark:text-slate-500">
                    Opcional — si lo dejas en blanco propondremos uno por ti
                  </span>
                </label>
                <input
                  id="curso-proyecto"
                  type="text"
                  value={form.proyectoIntegrador ?? ''}
                  onChange={(e) =>
                    setForm({ ...form, proyectoIntegrador: e.target.value })
                  }
                  placeholder="Ej.: Crear mi sistema semanal de estudio, preparar un dosier de comentarios de texto, lanzar un plan trimestral B2B…"
                  className={inputBaseClass}
                />
              </div>
            </div>

            {/* Quick presets */}
            <div className="space-y-3 pt-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                ¿Prefieres partir de un ejemplo rápido?
              </p>
              <div className="flex flex-wrap gap-2.5">
                {QUICK_EXAMPLES.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => applyPreset(item.preset)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700/80 dark:bg-[#1A1D2E] dark:text-slate-300 dark:hover:border-violet-500/70 dark:hover:bg-violet-950/50 dark:hover:text-violet-300 transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5 pt-6 border-t border-slate-100 dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md leading-relaxed">
                Cada curso incluye temario por unidades, casos aplicados, ejercicios,
                evaluación final y fuentes contrastadas.
              </p>
              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-7 py-3.5 text-sm font-semibold text-white shadow-sm shadow-violet-600/20 transition-all duration-150 hover:bg-violet-700 hover:-translate-y-[1px] active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#141624] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Diseñar curso ahora
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Demo courses showcase (available on FREE plan and for guests) */}
      {onOpenDemoCourse && (
        <section className="mx-auto max-w-6xl px-5 sm:px-8 lg:px-10 pb-16 pt-2 space-y-5">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
              Acceso inmediato · Plan gratuito
            </p>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Prueba el aula virtual con un curso de demostración
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {DEMO_COURSES.map((demo) => (
              <article
                key={demo.id}
                className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col justify-between gap-4 shadow-[0_8px_28px_-16px_rgba(76,29,149,0.1)]"
              >
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
                    {demo.categoria} · {demo.etiquetaNivel}
                  </p>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {demo.course.titulo}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {demo.resumenCorto}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenDemoCourse(demo)}
                  className="self-start inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#191C2E] px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-violet-400 hover:text-violet-700 transition-colors cursor-pointer"
                >
                  Abrir curso demo
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

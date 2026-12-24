import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  FolderOpen,
  XCircle,
} from 'lucide-react';
import type { ActivitySubmission, GeneratedCourse } from '../types/course';
import { useAuth } from '../lib/authContext';

interface PortfolioViewProps {
  course: GeneratedCourse;
  submissions: Record<string, ActivitySubmission>;
  onOpenLesson: (lessonId: string) => void;
  onGoToPresentation: () => void;
}

type PortfolioFilter = 'all' | 'approved' | 'reto' | 'actividad';

export default function PortfolioView({
  course,
  submissions,
  onOpenLesson,
  onGoToPresentation,
}: PortfolioViewProps) {
  const { effectivePlan, isAdmin } = useAuth();
  const [filter, setFilter] = useState<PortfolioFilter>('all');

  const allItems = useMemo(
    () =>
      Object.values(submissions).sort(
        (a, b) => new Date(b.entregadoEn).getTime() - new Date(a.entregadoEn).getTime()
      ),
    [submissions]
  );

  const filteredItems = useMemo(() => {
    if (filter === 'all') return allItems;
    if (filter === 'approved') return allItems.filter((i) => i.evaluacion.aprobado);
    return allItems.filter((i) => i.kind === filter);
  }, [allItems, filter]);

  const maxVisible =
    isAdmin || effectivePlan.caracteristicas.portfolioCompleto
      ? filteredItems.length
      : Math.max(1, effectivePlan.limites.entradasPortfolioVisibles);
  const visibleItems = filteredItems.slice(0, maxVisible);
  const hiddenCount = Math.max(0, filteredItems.length - visibleItems.length);

  const approvedCount = allItems.filter((i) => i.evaluacion.aprobado).length;
  const challengeCount = allItems.filter((i) => i.kind === 'reto' && i.evaluacion.aprobado).length;
  const averageScore =
    allItems.length > 0
      ? Math.round(allItems.reduce((sum, i) => sum + i.evaluacion.puntuacion, 0) / allItems.length)
      : 0;

  return (
    <div className="space-y-8">
      <header className="space-y-2 pt-2">
        <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
          Evidencias y entregas reales
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Portfolio del alumno
        </h1>
        <p className="text-sm sm:text-[15.5px] text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
          Aquí se recopilan todas tus actividades evaluadas y los avances aplicados a tu
          proyecto integrador durante el curso.
        </p>
      </header>

      {/* Active Integrative Project summary */}
      {course.proyectoIntegrador && (
        <section className="rounded-3xl bg-white p-6 sm:p-8 shadow-[0_10px_35px_-16px_rgba(76,29,149,0.12)] border border-violet-200/80 dark:bg-[#141624] dark:border-violet-800/60 flex flex-col md:flex-row md:items-center md:justify-between gap-5">
          <div className="space-y-1.5 max-w-2xl">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-400">
              <Briefcase className="h-3.5 w-3.5" />
              Proyecto integrador activo
            </p>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {course.proyectoIntegrador.titulo}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {course.proyectoIntegrador.descripcion}
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToPresentation}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ver presentación final
            <ArrowRight className="h-4 w-4" />
          </button>
        </section>
      )}

      {/* Summary metrics */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <div className="rounded-2xl bg-white p-5 border border-slate-200/80 shadow-xs dark:bg-[#141624] dark:border-slate-800/90 space-y-1">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Entregas aprobadas
          </p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {approvedCount}{' '}
            <span className="text-sm font-medium text-slate-400">/ {allItems.length}</span>
          </p>
        </div>
        <div className="rounded-2xl bg-white p-5 border border-slate-200/80 shadow-xs dark:bg-[#141624] dark:border-slate-800/90 space-y-1">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Retos del proyecto logrados
          </p>
          <p className="text-2xl font-bold text-violet-700 dark:text-violet-400 tabular-nums">
            {challengeCount}
          </p>
        </div>
        <div className="rounded-2xl bg-white p-5 border border-slate-200/80 shadow-xs dark:bg-[#141624] dark:border-slate-800/90 space-y-1">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Puntuación media
          </p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {allItems.length > 0 ? `${averageScore}/100` : '—'}
          </p>
        </div>
      </section>

      {/* Filter segmented controls */}
      {allItems.length > 0 && (
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#141624] border border-slate-200/70 dark:border-slate-800">
          {(
            [
              { id: 'all', label: 'Todo' },
              { id: 'approved', label: 'Aprobados' },
              { id: 'reto', label: 'Retos del proyecto' },
              { id: 'actividad', label: 'Actividades' },
            ] as Array<{ id: PortfolioFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                filter === tab.id
                  ? 'bg-white text-violet-700 shadow-xs dark:bg-violet-600 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* Entries list */}
      {filteredItems.length === 0 ? (
        <section className="rounded-3xl bg-white p-12 text-center border border-slate-200/80 dark:bg-[#141624] dark:border-slate-800/90 space-y-3">
          <FolderOpen className="h-10 w-10 text-violet-400 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Aún no hay entregas en esta vista
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Completa las actividades prácticas y retos del proyecto dentro de cada lección
            para recibir evaluación y guardar tu evolución aquí.
          </p>
        </section>
      ) : (
        <div className="space-y-5">
          {hiddenCount > 0 && (
            <div className="rounded-2xl border border-violet-200 bg-violet-50/70 dark:border-violet-800/60 dark:bg-violet-950/30 px-5 py-3.5 text-xs text-violet-900 dark:text-violet-200">
              Tu plan <strong>{effectivePlan.nombre}</strong> muestra las {maxVisible} entregas más
              recientes. Hay <strong>{hiddenCount}</strong> {hiddenCount === 1 ? 'entrega más guardada' : 'entregas más guardadas'} que se desbloquean con el portfolio completo (PREMIUM / PRO).
            </div>
          )}
          {visibleItems.map((item) => (
            <article
              key={item.id}
              className="rounded-3xl bg-white p-6 sm:p-7 shadow-[0_8px_28px_-14px_rgba(30,27,75,0.08)] border border-slate-200/80 dark:bg-[#141624] dark:border-slate-800/90 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-violet-700 dark:text-violet-400">
                      {item.kind === 'reto' ? 'Reto del proyecto' : 'Actividad práctica'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Lección {item.lessonCode}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {new Date(item.entregadoEn).toLocaleDateString('es-ES', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    {item.tituloBloque}
                  </h3>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {item.evaluacion.aprobado ? (
                    <CheckCircle2 className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <XCircle className="h-4.5 w-4.5 text-amber-500 dark:text-amber-400" />
                  )}
                  <span
                    className={`font-mono text-sm font-bold tabular-nums ${
                      item.evaluacion.aprobado
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {item.evaluacion.puntuacion}/100
                  </span>
                </div>
              </div>

              <div className="rounded-2xl bg-slate-50/80 border border-slate-200/70 px-4 py-3.5 text-sm text-slate-700 dark:bg-[#0F111C] dark:border-slate-800 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                {item.textoEntregado}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Evaluación:{' '}
                  </span>
                  {item.evaluacion.resumen}
                </p>
                <button
                  type="button"
                  onClick={() => onOpenLesson(item.lessonId)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-400 dark:hover:text-violet-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Ir a la lección
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

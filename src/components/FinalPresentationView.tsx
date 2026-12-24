import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Briefcase,
  CheckCircle2,
  Loader2,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import type {
  ActivitySubmission,
  FinalPresentation,
  GeneratedCourse,
} from '../types/course';

interface FinalPresentationViewProps {
  course: GeneratedCourse;
  submissions: Record<string, ActivitySubmission>;
  finalExamSummary?: string;
  presentation?: FinalPresentation;
  onPresentationGenerated: (presentation: FinalPresentation) => void;
  onGoToSources: () => void;
}

export default function FinalPresentationView({
  course,
  submissions,
  finalExamSummary,
  presentation,
  onPresentationGenerated,
  onGoToSources,
}: FinalPresentationViewProps) {
  const { apiFetch, refreshUsage } = useAuth();
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allItems = Object.values(submissions);

  const handleGenerate = async () => {
    if (isGenerating) return;
    setError(null);
    setIsGenerating(true);

    try {
      const response = await apiFetch('/api/projects/presentation', {
        method: 'POST',
        body: JSON.stringify({
          courseTitle: course.titulo,
          nivel: course.nivel,
          projectTitle: course.proyectoIntegrador?.titulo,
          projectDescription: course.proyectoIntegrador?.descripcion,
          examScore: finalExamSummary,
          portfolioItems: allItems.map((i) => ({
            lessonCode: i.lessonCode,
            tituloBloque: i.tituloBloque,
            kind: i.kind,
            puntuacion: i.evaluacion.puntuacion,
            aprobado: i.evaluacion.aprobado,
            textoEntregado: i.textoEntregado,
          })),
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          data?.error || 'No se pudo generar la presentación del proyecto.'
        );
      }

      void refreshUsage();
      onPresentationGenerated(data as FinalPresentation);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Error de conexión al generar la presentación.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="space-y-8">
      <header className="space-y-2 pt-2">
        <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
          Aplicación integradora y cierre
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Proyecto final y presentación
        </h1>
        <p className="text-sm sm:text-[15.5px] text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
          Reúne todos los trabajos entregados en tu portfolio para generar la presentación
          ejecutiva de tu proyecto integrador junto con su evaluación final.
        </p>
      </header>

      {/* Main integrative project showcase generator */}
      <section className="rounded-3xl bg-white p-7 sm:p-9 shadow-[0_14px_40px_-18px_rgba(76,29,149,0.14)] border border-violet-200/80 dark:bg-[#141624] dark:border-violet-800/60 space-y-6">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-400">
              <Briefcase className="h-3.5 w-3.5" />
              Tu proyecto integrador
            </p>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
              {course.proyectoIntegrador?.titulo || `Proyecto final de ${course.titulo}`}
            </h2>
            <p className="text-sm sm:text-[15px] text-slate-600 dark:text-slate-300 leading-relaxed">
              {course.proyectoIntegrador?.descripcion ||
                'Integra los aprendizajes y entregas del curso en un resultado real.'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 pt-1 tabular-nums">
              {allItems.length} entrega(s) registradas en el portfolio
              {finalExamSummary ? ` · Test final: ${finalExamSummary}` : ' · Test final pendiente'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0 print:hidden">
            {presentation && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:border-violet-300 hover:text-violet-700 dark:border-slate-700 dark:bg-[#181B2C] dark:text-slate-200 transition-colors cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Imprimir / PDF
              </button>
            )}
            <button
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-violet-600/20 hover:bg-violet-700 disabled:opacity-70 transition-all cursor-pointer whitespace-nowrap"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Generando…
                </>
              ) : presentation ? (
                <>
                  <RefreshCw className="h-4 w-4" />
                  Actualizar presentación
                </>
              ) : (
                <>
                  <Award className="h-4 w-4" />
                  Generar presentación del proyecto
                </>
              )}
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Generated Presentation Showcase */}
        {presentation && (
          <div className="space-y-6 pt-6 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-400">
                  Presentación generada
                </p>
                <h3 className="text-2xl font-bold text-slate-900 dark:text-white">
                  {presentation.tituloPresentacion}
                </h3>
              </div>
              <div className="rounded-2xl bg-violet-50 border border-violet-200 px-4 py-2.5 text-right dark:bg-violet-950/40 dark:border-violet-800/60">
                <p className="text-[11px] font-medium text-violet-700 dark:text-violet-300">
                  Evaluación global
                </p>
                <p className="font-mono text-2xl font-bold text-violet-800 dark:text-violet-200 tabular-nums">
                  {presentation.evaluacionFinal.puntuacionGlobal}/100
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="rounded-2xl bg-slate-50/80 border border-slate-200/70 p-5 dark:bg-[#0F111C] dark:border-slate-800 space-y-2">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Resumen ejecutivo
                </h4>
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {presentation.resumenEjecutivo}
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50/80 border border-slate-200/70 p-5 dark:bg-[#0F111C] dark:border-slate-800 space-y-2">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Problema y objetivo
                </h4>
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {presentation.problemaYObjetivo}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50/80 border border-slate-200/70 p-5 dark:bg-[#0F111C] dark:border-slate-800 space-y-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Solución desarrollada a partir de tus entregas
              </h4>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                {presentation.solucionDesarrollada}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {presentation.hitosCompletados.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Hitos completados
                  </h4>
                  <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
                    {presentation.hitosCompletados.map((h, i) => (
                      <li key={i} className="flex items-start gap-2.5 leading-relaxed">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {presentation.aprendizajesClave.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Aprendizajes clave
                  </h4>
                  <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300 list-disc pl-5 leading-relaxed">
                    {presentation.aprendizajesClave.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-violet-50/70 border border-violet-200/70 p-5 sm:p-6 dark:bg-violet-950/30 dark:border-violet-800/60 space-y-4">
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-violet-950 dark:text-violet-100">
                  Valoración final del tutor
                </h4>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  {presentation.evaluacionFinal.valoracion}
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {presentation.evaluacionFinal.fortalezas.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      Fortalezas demostradas
                    </p>
                    <ul className="text-xs text-slate-700 dark:text-slate-300 space-y-1 list-disc pl-4 leading-relaxed">
                      {presentation.evaluacionFinal.fortalezas.map((f, i) => (
                        <li key={i}>{f}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {presentation.evaluacionFinal.siguientesPasos.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-violet-700 dark:text-violet-300">
                      Siguientes pasos recomendados
                    </p>
                    <ul className="text-xs text-slate-700 dark:text-slate-300 space-y-1 list-disc pl-4 leading-relaxed">
                      {presentation.evaluacionFinal.siguientesPasos.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Original 2 project proposals preserved */}
      <section className="space-y-5">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Propuestas adicionales y ampliaciones
        </h2>
        <div className="grid grid-cols-1 gap-6">
          {course.proyectosFinales.map((project, idx) => (
            <div
              key={project.id || idx}
              className="rounded-3xl bg-white p-7 sm:p-8 shadow-[0_12px_36px_-18px_rgba(30,27,75,0.10)] border border-slate-200/80 dark:bg-[#141624] dark:border-slate-800/90 space-y-5"
            >
              <div className="space-y-1.5">
                <p className="font-mono text-xs font-semibold text-violet-700 dark:text-violet-400">
                  Propuesta 0{idx + 1}
                </p>
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                  {project.titulo}
                </h3>
                <p className="text-[15px] text-slate-600 dark:text-slate-300 leading-relaxed max-w-prose">
                  {project.descripcion}
                </p>
              </div>
              <ol className="space-y-2">
                {project.pasosClave.map((step, sIdx) => (
                  <li
                    key={sIdx}
                    className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300 leading-relaxed"
                  >
                    <span className="font-mono text-xs font-semibold text-violet-700 bg-violet-100 dark:text-violet-300 dark:bg-violet-950/70 rounded-lg px-2 py-0.5 shrink-0 tabular-nums mt-0.5">
                      {sIdx + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 px-4 py-3 text-sm text-slate-800 dark:bg-[#0F111C] dark:border-slate-800 dark:text-slate-200 leading-relaxed">
                <span className="font-semibold text-slate-900 dark:text-white">
                  Criterio de éxito:{' '}
                </span>
                {project.criterioExito}
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="flex justify-end print:hidden">
        <button
          type="button"
          onClick={onGoToSources}
          className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-violet-600 dark:hover:bg-violet-700 transition-colors cursor-pointer whitespace-nowrap"
        >
          Consultar fuentes y referencias
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

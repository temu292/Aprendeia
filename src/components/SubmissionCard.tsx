import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Send,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import type { ActivitySubmission, SubmissionEvaluation } from '../types/course';

interface SubmissionCardProps {
  kind: 'actividad' | 'reto';
  lessonId: string;
  lessonCode: string;
  lessonTitle: string;
  unitNumber: number;
  unitTitle: string;
  blockTitle: string;
  consigna: string;
  entregable: string;
  criterios: string[];
  nivel: string;
  projectTitle?: string;
  draftText: string;
  onDraftChange: (value: string) => void;
  existingSubmission?: ActivitySubmission;
  onEvaluated: (submission: ActivitySubmission) => void;
  onAskTutor?: (draft: string) => void;
}

export default function SubmissionCard({
  kind,
  lessonId,
  lessonCode,
  lessonTitle,
  unitNumber,
  unitTitle,
  blockTitle,
  consigna,
  entregable,
  criterios,
  nivel,
  projectTitle,
  draftText,
  onDraftChange,
  existingSubmission,
  onEvaluated,
  onAskTutor,
}: SubmissionCardProps) {
  const { apiFetch, refreshUsage } = useAuth();
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (isEvaluating) return;
    const trimmed = draftText.trim();
    if (trimmed.length < 15) {
      setError(
        'Desarrolla un poco más tu entrega (al menos una idea completa de 15 caracteres) antes de enviarla a evaluar.'
      );
      return;
    }

    setError(null);
    setIsEvaluating(true);
    try {
      const response = await apiFetch('/api/activities/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          kind,
          lessonTitle,
          blockTitle,
          consigna,
          entregable,
          criterios,
          submissionText: trimmed,
          nivel,
          projectTitle,
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          data?.error || 'No se pudo evaluar tu entrega en este momento.'
        );
      }

      void refreshUsage();
      const evaluation = data as SubmissionEvaluation;
      const now = new Date().toISOString();
      onEvaluated({
        id: `${lessonId}:${kind}`,
        lessonId,
        lessonCode,
        lessonTitle,
        unitNumber,
        unitTitle,
        kind,
        tituloBloque: blockTitle,
        textoEntregado: trimmed,
        entregadoEn: now,
        evaluacion: evaluation,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Error de conexión al evaluar tu entrega.'
      );
    } finally {
      setIsEvaluating(false);
    }
  };

  const ev = existingSubmission?.evaluacion;

  return (
    <div className="space-y-5">
      {/* Rubric criteria checklist */}
      <div className="rounded-2xl bg-slate-50/80 border border-slate-200/80 px-5 py-4 dark:bg-[#0F111C] dark:border-slate-800 space-y-2">
        <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
          Criterios con los que se evaluará tu entrega
        </p>
        <ul className="space-y-1.5">
          {criterios.map((c, idx) => (
            <li
              key={idx}
              className="flex items-start gap-2 text-xs sm:text-[13px] text-slate-700 dark:text-slate-300 leading-relaxed"
            >
              <span className="font-mono text-violet-600 dark:text-violet-400 font-semibold shrink-0 tabular-nums">
                {idx + 1}.
              </span>
              <span>{c}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Submission editor */}
      <div className="space-y-2.5">
        <label
          htmlFor={`sub-${lessonId}-${kind}`}
          className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600 dark:text-slate-400"
        >
          <span>
            {kind === 'reto'
              ? 'Escribe tu avance para el proyecto integrador'
              : 'Redacta tu entrega de la actividad práctica'}
          </span>
          <span className="tabular-nums text-slate-400">
            {draftText.trim().length} caracteres
          </span>
        </label>
        <textarea
          id={`sub-${lessonId}-${kind}`}
          rows={5}
          value={draftText}
          onChange={(e) => onDraftChange(e.target.value)}
          placeholder={
            kind === 'reto'
              ? 'Describe aquí lo que has diseñado, decidido o construido para tu proyecto…'
              : 'Desarrolla aquí tu resolución, esquema o análisis completo para recibir evaluación…'
          }
          className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 px-4 py-3.5 text-sm leading-relaxed text-slate-800 placeholder:text-slate-400 transition-colors focus:border-violet-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700/80 dark:bg-[#0F111C] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-violet-400 dark:focus:bg-[#121422]"
        />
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        {onAskTutor ? (
          <button
            type="button"
            onClick={() => onAskTutor(draftText)}
            className="text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-400 dark:hover:text-violet-200 transition-colors cursor-pointer"
          >
            Pedir orientación a ProfesorIA antes de entregar
          </button>
        ) : (
          <span />
        )}

        <button
          type="button"
          onClick={handleSubmit}
          disabled={isEvaluating}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-violet-600/20 transition-all duration-150 hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-70 cursor-pointer whitespace-nowrap"
        >
          {isEvaluating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Evaluando entrega…
            </>
          ) : (
            <>
              <Send className="h-4 w-4" />
              {existingSubmission ? 'Reenviar para evaluación' : 'Entregar y evaluar'}
            </>
          )}
        </button>
      </div>

      {/* Rubric Evaluation Feedback */}
      {ev && (
        <div
          className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${
            ev.aprobado
              ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-800/60 dark:bg-emerald-950/30'
              : 'border-amber-200 bg-amber-50/70 dark:border-amber-800/60 dark:bg-amber-950/30'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {ev.aprobado ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />
              )}
              <div>
                <p
                  className={`text-sm font-bold ${
                    ev.aprobado
                      ? 'text-emerald-900 dark:text-emerald-100'
                      : 'text-amber-900 dark:text-amber-100'
                  }`}
                >
                  {ev.aprobado
                    ? 'Entrega aprobada y guardada en tu portfolio'
                    : 'Necesita mejoras antes de marcarse como completada'}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {ev.resumen}
                </p>
              </div>
            </div>
            <span
              className={`font-mono text-lg font-bold tabular-nums ${
                ev.aprobado
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-amber-700 dark:text-amber-300'
              }`}
            >
              {ev.puntuacion}/100
            </span>
          </div>

          {/* Criteria breakdown */}
          {ev.criterios.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-200/60 dark:border-white/10">
              {ev.criterios.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-start justify-between gap-3 rounded-xl bg-white/80 dark:bg-[#141624]/80 px-4 py-3 text-xs sm:text-[13px]"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {item.cumplido ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                    ) : (
                      <XCircle className="h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400 mt-0.5" />
                    )}
                    <div className="space-y-0.5">
                      <p className="font-semibold text-slate-800 dark:text-slate-100">
                        {item.criterio}
                      </p>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                        {item.comentario}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                    {item.puntuacion}%
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Errors and suggestions */}
          {(ev.erroresDetectados.length > 0 || ev.mejorasSugeridas.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              {ev.erroresDetectados.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                    Aspectos por corregir
                  </p>
                  <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 leading-relaxed list-disc pl-4">
                    {ev.erroresDetectados.map((errText, idx) => (
                      <li key={idx}>{errText}</li>
                    ))}
                  </ul>
                </div>
              )}
              {ev.mejorasSugeridas.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-violet-700 dark:text-violet-300">
                    Cómo mejorarlo
                  </p>
                  <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 leading-relaxed list-disc pl-4">
                    {ev.mejorasSugeridas.map((sug, idx) => (
                      <li key={idx}>{sug}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

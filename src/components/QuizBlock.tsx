import { CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import type { OptionLetter, QuizQuestion } from '../types/course';

interface QuizBlockProps {
  questions: QuizQuestion[];
  answers: Record<string, OptionLetter>;
  checked: boolean;
  onSelectAnswer: (questionId: string, letter: OptionLetter) => void;
  onCheckAnswers: () => void;
  onReset: () => void;
  submitLabel?: string;
  compact?: boolean;
}

export default function QuizBlock({
  questions,
  answers,
  checked,
  onSelectAnswer,
  onCheckAnswers,
  onReset,
  submitLabel = 'Comprobar respuestas',
  compact = false,
}: QuizBlockProps) {
  const answeredCount = questions.filter((q) => Boolean(answers[q.id])).length;
  const correctCount = checked
    ? questions.filter((q) => answers[q.id] === q.respuestaCorrecta).length
    : 0;

  return (
    <div className="space-y-7">
      {checked && (
        <div
          className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border px-5 py-3.5 text-sm ${
            correctCount === questions.length
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/45 dark:text-emerald-100 dark:border-emerald-800/70'
              : 'bg-violet-50 text-violet-950 border-violet-200 dark:bg-violet-950/45 dark:text-violet-100 dark:border-violet-800/70'
          }`}
        >
          <div className="flex items-center gap-2.5 font-semibold">
            <CheckCircle2
              className={`h-4.5 w-4.5 shrink-0 ${
                correctCount === questions.length
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-violet-600 dark:text-violet-400'
              }`}
            />
            <span className="tabular-nums">
              Resultado: {correctCount} de {questions.length} respuestas correctas
            </span>
          </div>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-violet-700 hover:bg-white/70 hover:text-violet-900 dark:text-violet-300 dark:hover:bg-white/10 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reintentar
          </button>
        </div>
      )}

      <div className={compact ? 'space-y-7' : 'space-y-9'}>
        {questions.map((question, qIndex) => {
          const selected = answers[question.id];
          const isCorrect = checked && selected === question.respuestaCorrecta;
          const isWrong = checked && selected && selected !== question.respuestaCorrecta;

          return (
            <div key={question.id || qIndex} className="space-y-3.5">
              <div className="flex items-start gap-3">
                <span className="font-mono text-xs font-semibold text-violet-600 dark:text-violet-400 tabular-nums pt-1 shrink-0">
                  {String(qIndex + 1).padStart(2, '0')}.
                </span>
                <p className="text-[15.5px] font-medium leading-[1.6] text-slate-900 dark:text-slate-100">
                  {question.pregunta}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:pl-8">
                {question.opciones.map((opt) => {
                  const isSelected = selected === opt.letra;
                  const isRightOption = opt.letra === question.respuestaCorrecta;

                  let optionClasses =
                    'border-slate-200 bg-white text-slate-700 hover:border-violet-400 hover:bg-violet-50/50 dark:border-slate-700/80 dark:bg-[#191C2E] dark:text-slate-200 dark:hover:border-violet-500/80 dark:hover:bg-violet-950/35';
                  let letterClasses =
                    'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';

                  if (checked) {
                    if (isRightOption) {
                      optionClasses =
                        'border-emerald-300 bg-emerald-50/80 text-emerald-950 dark:border-emerald-700/80 dark:bg-emerald-950/40 dark:text-emerald-100';
                      letterClasses = 'bg-emerald-600 text-white';
                    } else if (isSelected && !isRightOption) {
                      optionClasses =
                        'border-rose-300 bg-rose-50/80 text-rose-950 dark:border-rose-700/80 dark:bg-rose-950/40 dark:text-rose-100';
                      letterClasses = 'bg-rose-600 text-white';
                    } else {
                      optionClasses =
                        'border-slate-200/80 bg-slate-50/70 text-slate-500 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-500';
                      letterClasses =
                        'bg-slate-200/70 text-slate-500 dark:bg-slate-800 dark:text-slate-500';
                    }
                  } else if (isSelected) {
                    optionClasses =
                      'border-violet-500 bg-violet-50 text-violet-950 ring-1 ring-violet-500/25 dark:border-violet-400 dark:bg-violet-950/55 dark:text-white dark:ring-violet-400/25';
                    letterClasses = 'bg-violet-600 text-white dark:bg-violet-500';
                  }

                  return (
                    <button
                      key={opt.letra}
                      type="button"
                      disabled={checked}
                      onClick={() => onSelectAnswer(question.id, opt.letra)}
                      className={`group flex w-full items-center gap-3.5 rounded-xl border px-4 py-3 text-left text-sm transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-[#141624] ${
                        checked ? 'cursor-default' : 'cursor-pointer hover:-translate-y-[1px]'
                      } ${optionClasses}`}
                    >
                      <span
                        className={`flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-semibold transition-colors ${letterClasses}`}
                      >
                        {opt.letra}
                      </span>
                      <span className="flex-1 leading-relaxed">{opt.texto}</span>
                      {checked && isRightOption && (
                        <CheckCircle2
                          className="h-4.5 w-4.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                          aria-label="Respuesta correcta"
                        />
                      )}
                      {checked && isSelected && !isRightOption && (
                        <XCircle
                          className="h-4.5 w-4.5 shrink-0 text-rose-600 dark:text-rose-400"
                          aria-label="Respuesta incorrecta"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {checked && (
                <div className="sm:pl-8">
                  <p
                    className={`rounded-xl px-4 py-3 text-xs leading-relaxed ${
                      isCorrect
                        ? 'bg-emerald-50/80 text-emerald-900 dark:bg-emerald-950/35 dark:text-emerald-200'
                        : isWrong
                        ? 'bg-rose-50/80 text-rose-900 dark:bg-rose-950/35 dark:text-rose-200'
                        : 'bg-slate-100 text-slate-700 dark:bg-slate-800/80 dark:text-slate-300'
                    }`}
                  >
                    <span className="font-semibold">
                      {isCorrect
                        ? 'Correcto. '
                        : `Respuesta correcta: ${question.respuestaCorrecta}. `}
                    </span>
                    {question.explicacion}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!checked && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {answeredCount} de {questions.length} preguntas respondidas
          </span>
          <button
            type="button"
            onClick={onCheckAnswers}
            disabled={answeredCount === 0}
            className="inline-flex items-center justify-center rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-all duration-150 hover:bg-violet-700 hover:-translate-y-[1px] active:translate-y-0 disabled:cursor-not-allowed disabled:bg-slate-300 dark:disabled:bg-slate-700 dark:disabled:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#141624] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {submitLabel}
          </button>
        </div>
      )}
    </div>
  );
}

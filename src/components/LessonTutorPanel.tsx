import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  MessageSquare,
  Send,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import type {
  CourseLesson,
  IntegrativeProject,
  TutorMessage,
} from '../types/course';

interface LessonTutorPanelProps {
  courseTitle: string;
  nivel: string;
  lesson: CourseLesson;
  project?: IntegrativeProject;
  messages: TutorMessage[];
  onMessagesChange: (nextMessages: TutorMessage[]) => void;
  prefillPrompt?: string | null;
  onConsumePrefill?: () => void;
}

const QUICK_PROMPTS = [
  'Explícamelo con una analogía cotidiana más sencilla',
  '¿Cómo aplico esta lección exactamente a mi proyecto?',
  'Dame un ejemplo extra resuelto paso a paso',
  'Hazme una pregunta difícil para comprobar si lo domino',
];

export default function LessonTutorPanel({
  courseTitle,
  nivel,
  lesson,
  project,
  messages,
  onMessagesChange,
  prefillPrompt,
  onConsumePrefill,
}: LessonTutorPanelProps) {
  const { apiFetch, refreshUsage } = useAuth();
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (prefillPrompt && prefillPrompt.trim()) {
      setInput(prefillPrompt);
      onConsumePrefill?.();
    }
  }, [prefillPrompt, onConsumePrefill]);

  useEffect(() => {
    if (messages.length > 0) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages.length, isSending]);

  const sendMessage = async (textOverride?: string) => {
    const content = (textOverride ?? input).trim();
    if (!content || isSending) return;

    setError(null);
    const userMsg: TutorMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content,
      createdAt: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    onMessagesChange(nextHistory);
    setInput('');
    setIsSending(true);

    try {
      const lessonSummary = [
        `Idea clave: ${lesson.bloques.ideaClave.titulo} — ${lesson.bloques.ideaClave.contenido}`,
        `Ejemplo aplicado: ${lesson.bloques.ejemploAplicado.titulo} — ${lesson.bloques.ejemploAplicado.desarrollo}`,
        lesson.bloques.retoProyecto
          ? `Reto del proyecto: ${lesson.bloques.retoProyecto.consigna}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const response = await apiFetch('/api/tutor/chat', {
        method: 'POST',
        body: JSON.stringify({
          courseTitle,
          nivel,
          lessonTitle: `${lesson.codigo} ${lesson.titulo}`,
          lessonSummary,
          projectTitle: project?.titulo,
          projectDescription: project?.descripcion,
          message: content,
          history: nextHistory.slice(-8).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          data?.error || 'No se pudo obtener respuesta del tutor.'
        );
      }

      void refreshUsage();
      const assistantMsg: TutorMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: String(data.reply || ''),
        createdAt: new Date().toISOString(),
      };
      onMessagesChange([...nextHistory, assistantMsg]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Error de conexión con ProfesorIA.'
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <section
      id="lesson-tutor-panel"
      className="rounded-3xl bg-white p-7 sm:p-9 shadow-[0_12px_36px_-18px_rgba(76,29,149,0.12)] border border-violet-200/80 dark:bg-[#141624] dark:border-violet-800/60 dark:shadow-[0_16px_40px_-20px_rgba(0,0,0,0.75)] space-y-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-violet-600 text-white shadow-sm shadow-violet-600/25">
            <MessageSquare className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
              ProfesorIA · Tutor de esta lección
            </p>
            <h2 className="text-xl sm:text-[22px] font-bold text-slate-900 dark:text-white leading-snug">
              Resuelve dudas y recibe orientación sobre tu proyecto
            </h2>
            {project?.titulo && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Contexto activo: lección {lesson.codigo} y proyecto «{project.titulo}»
              </p>
            )}
          </div>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => onMessagesChange([])}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Limpiar chat
          </button>
        )}
      </div>

      {/* Quick contextual prompts */}
      <div className="flex flex-wrap gap-2">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={isSending}
            onClick={() => sendMessage(q)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700/80 dark:bg-[#191C2E] dark:text-slate-300 dark:hover:border-violet-500/70 dark:hover:bg-violet-950/50 dark:hover:text-violet-300 transition-colors cursor-pointer disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Messages history */}
      {messages.length > 0 && (
        <div className="max-h-96 overflow-y-auto space-y-4 rounded-2xl bg-slate-50/70 border border-slate-200/70 p-4 sm:p-5 dark:bg-[#0F111C] dark:border-slate-800">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-violet-600 text-white'
                    : 'bg-white text-slate-800 border border-slate-200/80 dark:bg-[#181B2C] dark:text-slate-100 dark:border-slate-700/70'
                }`}
              >
                {msg.content}
              </div>
            </div>
          ))}
          {isSending && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-2xl bg-white border border-slate-200/80 px-4 py-3 text-xs text-slate-500 dark:bg-[#181B2C] dark:border-slate-700/70 dark:text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-600 dark:text-violet-400" />
                Preparando tu explicación…
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="flex items-end gap-3"
      >
        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              sendMessage();
            }
          }}
          placeholder="Pregunta una duda, pide otro ejemplo o pega un borrador para que te lo revise…"
          className="flex-1 rounded-2xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-sm text-slate-800 placeholder:text-slate-400 transition-colors focus:border-violet-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700/80 dark:bg-[#0F111C] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-violet-400"
        />
        <button
          type="submit"
          disabled={isSending || !input.trim()}
          className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-violet-600 px-5 text-sm font-semibold text-white shadow-sm shadow-violet-600/20 transition-all hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer shrink-0"
        >
          {isSending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
          <span className="hidden sm:inline">Enviar</span>
        </button>
      </form>
    </section>
  );
}

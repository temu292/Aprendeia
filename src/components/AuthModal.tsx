import { useState } from 'react';
import {
  Briefcase,
  GraduationCap,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import type { ProfileType } from '../types/saas';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onOpenPrivacy: () => void;
  reason?: string;
}

export default function AuthModal({
  open,
  onClose,
  onOpenPrivacy,
  reason,
}: AuthModalProps) {
  const { signInWithGoogle, authLoading, authError, clearAuthError } = useAuth();
  const [profileType, setProfileType] = useState<ProfileType>('estudiante');

  if (!open) return null;

  const handleSignIn = async () => {
    await signInWithGoogle(profileType);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="relative w-full max-w-md rounded-3xl bg-white dark:bg-[#141624] border border-slate-200 dark:border-slate-800 p-7 shadow-2xl space-y-6">
        <button
          type="button"
          onClick={() => {
            clearAuthError();
            onClose();
          }}
          className="absolute right-5 top-5 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
          aria-label="Cerrar ventana"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="space-y-2">
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-100 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300">
            <GraduationCap className="h-6 w-6" />
          </div>
          <h2
            id="auth-modal-title"
            className="text-xl font-bold tracking-tight text-slate-900 dark:text-white"
          >
            Accede a tu cuenta en ProfesorIA
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {reason ||
              'Guarda tus cursos y progreso en la nube, lleva tu historial de actividad y accede a los límites de tu plan desde cualquier dispositivo.'}
          </p>
        </div>

        <div className="space-y-2.5">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            ¿Cómo vas a utilizar la plataforma?
          </p>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setProfileType('estudiante')}
              className={`flex flex-col items-start gap-1.5 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                profileType === 'estudiante'
                  ? 'border-violet-500 bg-violet-50/70 text-violet-900 dark:border-violet-500 dark:bg-violet-950/40 dark:text-violet-100'
                  : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-[#191C2E] dark:text-slate-300'
              }`}
            >
              <GraduationCap className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              <span className="text-sm font-semibold">Estudiante</span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Exámenes, grado y estudio práctico
              </span>
            </button>
            <button
              type="button"
              onClick={() => setProfileType('emprendedor')}
              className={`flex flex-col items-start gap-1.5 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                profileType === 'emprendedor'
                  ? 'border-violet-500 bg-violet-50/70 text-violet-900 dark:border-violet-500 dark:bg-violet-950/40 dark:text-violet-100'
                  : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-[#191C2E] dark:text-slate-300'
              }`}
            >
              <Briefcase className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              <span className="text-sm font-semibold">Emprendedor</span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Proyectos, ventas y validación real
              </span>
            </button>
          </div>
        </div>

        {authError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {authError}
          </div>
        )}

        <button
          type="button"
          onClick={handleSignIn}
          disabled={authLoading}
          className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60 transition-colors cursor-pointer"
        >
          {authLoading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Conectando con Google…
            </>
          ) : (
            <>
              <ShieldCheck className="h-4 w-4" />
              Continuar con Google
            </>
          )}
        </button>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed text-center">
          Al continuar aceptas el tratamiento básico de tu cuenta para guardar tu progreso. Puedes
          revisar los detalles o exportar tus datos en{' '}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPrivacy();
            }}
            className="underline text-violet-700 dark:text-violet-400 hover:text-violet-900 cursor-pointer"
          >
            Privacidad y datos
          </button>
          .
        </p>
      </div>
    </div>
  );
}

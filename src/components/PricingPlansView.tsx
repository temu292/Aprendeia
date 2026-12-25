import { useEffect, useState } from 'react';
import { Check, Info, Lock, Minus, ShieldCheck } from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { formatEur, PLAN_ORDER } from '../lib/saasDefaults';
import type { BillingStatusInfo } from '../types/saas';

interface PricingPlansViewProps {
  onGoBilling: () => void;
  onOpenAuth: () => void;
}

export default function PricingPlansView({ onGoBilling, onOpenAuth }: PricingPlansViewProps) {
  const { firebaseUser, plans, effectivePlan } = useAuth();
  const [billingStatus, setBillingStatus] = useState<BillingStatusInfo | null>(null);

  useEffect(() => {
    fetch('/api/saas/billing/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setBillingStatus(data as BillingStatusInfo);
      })
      .catch(() => undefined);
  }, []);

  return (
    <div className="mx-auto max-w-6xl px-5 sm:px-8 lg:px-10 py-10 space-y-10">
      <header className="max-w-2xl space-y-2.5">
        <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
          Planes mensuales configurables
        </p>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
          Elige la capacidad que necesitas para aprender o emprender
        </h1>
        <p className="text-sm sm:text-[15px] text-slate-600 dark:text-slate-300 leading-relaxed">
          Todos los límites se gestionan desde administración y se aplican tanto en el aula virtual
          como en el servidor.
        </p>
      </header>

      {/* Transparent notice about live billing status */}
      <div className="rounded-2xl border border-amber-200 bg-amber-50/80 dark:border-amber-900/60 dark:bg-amber-950/30 p-5 flex items-start gap-3">
        <Info className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
          <p className="font-semibold">
            {billingStatus?.livePaymentsEnabled
              ? 'Pasarela de suscripciones activa'
              : 'Cobros reales pendientes de activación comercial y legal'}
          </p>
          <p className="text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
            {billingStatus?.notice ||
              'La arquitectura para Stripe y PayPal Business está preparada con verificación estricta en servidor. Ningún pago real está habilitado todavía y nunca se almacenan datos bancarios en la aplicación.'}
          </p>
        </div>
      </div>

      {/* Pricing cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {PLAN_ORDER.map((planId) => {
          const plan = plans[planId];
          const isCurrent = Boolean(firebaseUser && effectivePlan.id === planId);
          const featureRows = [
            { label: 'Cursos de demostración', ok: plan.caracteristicas.cursosDemo },
            { label: 'Cursos personalizados con IA', ok: plan.caracteristicas.cursosPersonalizados },
            { label: 'Evaluaciones avanzadas con rúbrica', ok: plan.caracteristicas.evaluacionesAvanzadas },
            { label: 'Portfolio completo', ok: plan.caracteristicas.portfolioCompleto },
            { label: 'Auditoría de calidad y fuentes', ok: plan.caracteristicas.auditoriaCursos },
            {
              label:
                plan.id === 'pro'
                  ? 'Exportación PDF, DOCX, PPTX y SCORM'
                  : plan.id === 'premium'
                  ? 'Exportación PDF, DOCX y PPTX'
                  : 'Exportación de cursos (no incluida)',
              ok: plan.caracteristicas.exportacionCursos,
            },
            { label: 'Informes adicionales', ok: plan.caracteristicas.informesAdicionales },
          ];
          return (
            <article
              key={plan.id}
              className={`rounded-3xl p-7 flex flex-col justify-between gap-6 border transition-all ${
                plan.destacado
                  ? 'bg-white dark:bg-[#16192C] border-violet-500 shadow-[0_18px_45px_-18px_rgba(109,40,217,0.28)]'
                  : 'bg-white dark:bg-[#141624] border-slate-200/80 dark:border-slate-800 shadow-[0_8px_30px_-18px_rgba(76,29,149,0.1)]'
              }`}
            >
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                      {plan.nombre}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      {plan.descripcion}
                    </p>
                  </div>
                </div>

                <div className="flex items-baseline gap-1.5">
                  <span className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                    {plan.precioMensualEur === 0 ? 'Gratis' : formatEur(plan.precioMensualEur)}
                  </span>
                  {plan.precioMensualEur > 0 && (
                    <span className="text-xs text-slate-500 dark:text-slate-400">/ mes</span>
                  )}
                </div>

                <div className="rounded-2xl bg-slate-50 dark:bg-[#0F111C] border border-slate-100 dark:border-slate-800/80 p-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Cursos / mes</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {plan.limites.cursosMes}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Cursos guardados</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {plan.limites.maxCursosGuardados}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Mensajes tutor / mes</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {plan.limites.mensajesTutorMes}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Evaluaciones / mes</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {plan.limites.evaluacionesMes}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Auditorías / mes</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {plan.limites.auditoriasMes}
                    </span>
                  </div>
                </div>

                <ul className="space-y-2.5 text-xs">
                  {featureRows.map((row) => (
                    <li
                      key={row.label}
                      className={`flex items-center gap-2 ${
                        row.ok
                          ? 'text-slate-700 dark:text-slate-200'
                          : 'text-slate-400 dark:text-slate-600'
                      }`}
                    >
                      {row.ok ? (
                        <Check className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                      ) : (
                        <Minus className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>{row.label}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {isCurrent ? (
                <button
                  type="button"
                  onClick={onGoBilling}
                  className="w-full rounded-xl border border-violet-300 bg-violet-50 px-4 py-2.5 text-xs font-semibold text-violet-800 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-200 cursor-pointer"
                >
                  Plan actual · Ver estado
                </button>
              ) : plan.id === 'free' ? (
                <button
                  type="button"
                  onClick={firebaseUser ? onGoBilling : onOpenAuth}
                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:border-violet-300 dark:border-slate-700 dark:bg-[#191C2E] dark:text-slate-200 transition-colors cursor-pointer"
                >
                  {firebaseUser ? 'Gestionar suscripción' : 'Crear cuenta gratuita'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onGoBilling}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-violet-600 dark:hover:bg-violet-700 transition-colors cursor-pointer"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Próximamente · Ver arquitectura
                </button>
              )}
            </article>
          );
        })}
      </div>

      {/* Security note */}
      <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col sm:flex-row items-start sm:items-center gap-4">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 shrink-0">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div className="space-y-1 text-xs sm:text-sm">
          <h3 className="font-bold text-slate-900 dark:text-white">
            Activación verificada exclusivamente en servidor
          </h3>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            Cuando se active Stripe o PayPal Business, los cambios de plan solo se confirmarán tras
            validar la firma criptográfica del webhook oficial del proveedor. Nunca se confía en
            confirmaciones del navegador ni se almacenan datos bancarios.
          </p>
        </div>
      </section>
    </div>
  );
}

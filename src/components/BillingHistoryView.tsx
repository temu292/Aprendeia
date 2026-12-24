import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Info,
  Loader2,
  Receipt,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { listUserPayments } from '../lib/saasService';
import { formatDateEs, formatEur } from '../lib/saasDefaults';
import type { BillingStatusInfo, PaymentRecord } from '../types/saas';

interface BillingHistoryViewProps {
  onGoPlans: () => void;
}

const STATUS_LABELS: Record<string, string> = {
  free: 'Plan gratuito',
  trialing: 'Periodo de prueba',
  active: 'Suscripción activa',
  past_due: 'Pago pendiente de reintento',
  canceled: 'Cancelada',
};

const PAYMENT_STATUS_LABELS: Record<PaymentRecord['status'], string> = {
  succeeded: 'Cobrado',
  failed: 'Fallido',
  pending: 'Pendiente',
  refunded: 'Reembolsado',
};

export default function BillingHistoryView({ onGoPlans }: BillingHistoryViewProps) {
  const {
    firebaseUser,
    subscription,
    serverSubscription,
    serverPayments,
    serverStorageEngine,
    effectivePlan,
  } = useAuth();
  const [firestorePayments, setFirestorePayments] = useState<PaymentRecord[]>([]);
  const [billingStatus, setBillingStatus] = useState<BillingStatusInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/saas/billing/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setBillingStatus(d as BillingStatusInfo);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!firebaseUser) {
      setFirestorePayments([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    listUserPayments(firebaseUser.uid)
      .then(setFirestorePayments)
      .catch(() => setFirestorePayments([]))
      .finally(() => setLoading(false));
  }, [firebaseUser?.uid]);

  const effectiveStatus = serverSubscription?.status ?? subscription?.status ?? 'free';
  const effectiveCancelAtPeriodEnd =
    serverSubscription?.cancelAtPeriodEnd ?? subscription?.cancelAtPeriodEnd ?? false;
  const effectiveFailureAt =
    serverSubscription?.lastPaymentFailureAt ?? subscription?.lastPaymentFailureAt;
  const effectiveProvider =
    serverSubscription?.provider ??
    (subscription?.provider && subscription.provider !== 'none' ? subscription.provider : 'none');

  const mergedPayments: PaymentRecord[] =
    serverPayments.length > 0
      ? serverPayments.map((p) => ({
          paymentId: p.eventId,
          uid: p.uid ?? firebaseUser?.uid ?? '',
          planId: p.planId ?? effectivePlan.id,
          amountCents: p.amountCents ?? 0,
          currency: p.currency ?? 'EUR',
          status: p.status,
          provider: p.provider,
          providerRef: p.providerRef,
          occurredAt: p.occurredAt,
        }))
      : firestorePayments;

  return (
    <div className="mx-auto max-w-5xl px-5 sm:px-8 lg:px-10 py-10 space-y-8">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
            Suscripción e historial de pagos
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Facturación
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Consulta el estado de tu plan y la preparación técnica de la pasarela mensual.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoPlans}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141624] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-violet-400 transition-colors cursor-pointer"
        >
          Ver planes y límites
        </button>
      </header>

      {/* Current subscription card */}
      <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 sm:p-7 grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="space-y-1.5 md:col-span-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-violet-700 dark:text-violet-400">
            <CreditCard className="h-4 w-4" />
            Plan vigente (validado en servidor)
          </div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
            {effectivePlan.nombre}{' '}
            <span className="text-base font-medium text-slate-500 dark:text-slate-400">
              · {effectivePlan.precioMensualEur === 0 ? '0 €/mes' : `${formatEur(effectivePlan.precioMensualEur)}/mes`}
            </span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            Estado:{' '}
            <strong>{STATUS_LABELS[effectiveStatus] ?? 'Plan gratuito'}</strong>
            {effectiveCancelAtPeriodEnd
              ? ' (cancelación programada al finalizar el periodo)'
              : ''}
          </p>
          {effectiveFailureAt && (
            <p className="inline-flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400 pt-1">
              <AlertCircle className="h-3.5 w-3.5" />
              Último fallo de cobro registrado: {formatDateEs(effectiveFailureAt)}
            </p>
          )}
        </div>
        <div className="rounded-2xl bg-slate-50 dark:bg-[#0F111C] border border-slate-100 dark:border-slate-800 p-4 space-y-2 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Proveedor</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200 uppercase">
              {effectiveProvider !== 'none' ? effectiveProvider : 'Sin pasarela activa'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Autoridad de plan</span>
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {serverStorageEngine === 'cloudflare-d1'
                ? 'Cloudflare Workers + D1'
                : 'Servidor Express'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Última actualización</span>
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {formatDateEs(serverSubscription?.updatedAt ?? subscription?.updatedAt)}
            </span>
          </div>
        </div>
      </section>

      {/* Architecture preparation notice */}
      <section className="rounded-3xl border border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/25 p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Info className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
              Pasarela de pagos en espera de configuración comercial y legal
            </h3>
            <p className="text-xs sm:text-sm text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
              {billingStatus?.notice ||
                'Los cobros reales están desactivados. No se aceptan ni guardan tarjetas o cuentas bancarias en la aplicación.'}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
          {(billingStatus?.supportedEvents ?? [
            'Suscripción mensual iniciada',
            'Renovación automática confirmada',
            'Cancelación al final del periodo',
            'Gestión de pago fallido (past_due)',
            'Cambio de plan (upgrade / downgrade)',
            'Historial de facturas y reembolsos',
          ]).map((evt) => (
            <div
              key={evt}
              className="flex items-center gap-2 rounded-xl bg-white/80 dark:bg-[#141624]/80 border border-amber-200/70 dark:border-amber-900/50 px-3 py-2 text-slate-700 dark:text-slate-200"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{evt}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-amber-900/80 dark:text-amber-300/80 pt-1">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" />
            Los planes y permisos los decide el servidor (compatible con Firebase gratuito sin permisos IAM)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <RefreshCw className="h-3.5 w-3.5" />
            Endpoint preparado: <code>{billingStatus?.webhookEndpoint || '/api/billing/webhook/paypal'}</code>
          </span>
        </div>
      </section>

      {/* Payment history table */}
      <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Receipt className="h-4 w-4 text-violet-600 dark:text-violet-400" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Historial de pagos</h2>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-10 gap-2 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            Cargando registros…
          </div>
        ) : mergedPayments.length === 0 ? (
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
            No existen pagos registrados en tu cuenta. Cuando se active la pasarela comercial, aquí
            aparecerán tus facturas verificadas.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4 font-semibold">Fecha</th>
                  <th className="py-2.5 pr-4 font-semibold">Plan</th>
                  <th className="py-2.5 pr-4 font-semibold">Importe</th>
                  <th className="py-2.5 pr-4 font-semibold">Proveedor</th>
                  <th className="py-2.5 font-semibold">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {mergedPayments.map((p) => (
                  <tr key={p.paymentId} className="text-slate-700 dark:text-slate-200">
                    <td className="py-3 pr-4">{formatDateEs(p.occurredAt)}</td>
                    <td className="py-3 pr-4 uppercase font-semibold">{p.planId}</td>
                    <td className="py-3 pr-4">
                      {p.amountCents > 0 ? formatEur(p.amountCents / 100) : '—'}
                    </td>
                    <td className="py-3 pr-4 uppercase">{p.provider}</td>
                    <td className="py-3 font-medium">
                      {PAYMENT_STATUS_LABELS[p.status]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

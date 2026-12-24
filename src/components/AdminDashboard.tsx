import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  CreditCard,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
  Users,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import {
  adminListAllSubscriptions,
  adminListAllUsers,
  adminUpdateUserPlan,
  savePlanConfig,
} from '../lib/saasService';
import { formatDateEs, formatDateTimeEs, formatEur, PLAN_ORDER } from '../lib/saasDefaults';
import type {
  AdminBillingOverview,
  AdminMetricsSnapshot,
  PlanConfig,
  PlanId,
  SubscriptionRecord,
  UserProfile,
} from '../types/saas';

type AdminTab = 'users' | 'subscriptions' | 'plans' | 'costs' | 'activity' | 'errors';

export default function AdminDashboard() {
  const { isAdmin, apiFetch, plans, refreshPlans, refreshUsage } = useAuth();
  const [tab, setTab] = useState<AdminTab>('costs');
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [metrics, setMetrics] = useState<AdminMetricsSnapshot | null>(null);
  const [billingOverview, setBillingOverview] = useState<AdminBillingOverview | null>(null);
  const [planDrafts, setPlanDrafts] = useState<Record<PlanId, PlanConfig>>(plans);
  const [rateInput, setRateInput] = useState('0.35');
  const [rateOutput, setRateOutput] = useState('2.5');
  const [savingPlanId, setSavingPlanId] = useState<PlanId | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  useEffect(() => {
    setPlanDrafts(plans);
  }, [plans]);

  const loadAll = async () => {
    if (!isAdmin) return;
    setLoading(true);
    setErrorNotice(null);
    try {
      const [u, s, mRes, bRes] = await Promise.all([
        adminListAllUsers().catch(() => []),
        adminListAllSubscriptions().catch(() => []),
        apiFetch('/api/admin/metrics'),
        apiFetch('/api/admin/billing/overview'),
      ]);
      setUsers(u);
      setSubscriptions(s);
      if (mRes.ok) {
        const snap = (await mRes.json()) as AdminMetricsSnapshot;
        setMetrics(snap);
        setRateInput(String(snap.costRatesEurPerMillion.input));
        setRateOutput(String(snap.costRatesEurPerMillion.output));
      } else {
        setErrorNotice('No se pudieron cargar las métricas del servidor.');
      }
      if (bRes.ok) {
        setBillingOverview((await bRes.json()) as AdminBillingOverview);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-2xl px-5 py-16 text-center space-y-3">
        <ShieldCheck className="mx-auto h-10 w-10 text-rose-500" />
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Acceso restringido</h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          El panel de administración solo está disponible para cuentas administradoras verificadas.
        </p>
      </div>
    );
  }

  const handlePlanChangeForUser = async (uid: string, planId: PlanId) => {
    setErrorNotice(null);
    setSavedNotice(null);
    try {
      await adminUpdateUserPlan(uid, planId);
      const res = await apiFetch(`/api/admin/users/${uid}/plan`, {
        method: 'PUT',
        body: JSON.stringify({ planId }),
      });
      if (!res.ok) throw new Error('No se pudo actualizar el plan en el servidor.');
      setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, planId } : u)));
      setSubscriptions((prev) =>
        prev.map((s) =>
          s.uid === uid ? { ...s, planId, status: planId === 'free' ? 'free' : 'active' } : s
        )
      );
      setSavedNotice('Plan del usuario actualizado en base de datos y servidor.');
      await refreshUsage();
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Error al cambiar el plan.');
    }
  };

  const handleSavePlan = async (planId: PlanId) => {
    setSavingPlanId(planId);
    setErrorNotice(null);
    setSavedNotice(null);
    try {
      const draft = planDrafts[planId];
      await savePlanConfig(draft);
      const res = await apiFetch(`/api/admin/plans/${planId}`, {
        method: 'PUT',
        body: JSON.stringify(draft),
      });
      if (!res.ok) throw new Error('No se pudo sincronizar el plan con el servidor.');
      await refreshPlans();
      setSavedNotice(`Plan ${draft.nombre} guardado y aplicado en vivo.`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Error guardando plan.');
    } finally {
      setSavingPlanId(null);
    }
  };

  const handleSaveRates = async () => {
    setErrorNotice(null);
    setSavedNotice(null);
    const res = await apiFetch('/api/admin/cost-rates', {
      method: 'PUT',
      body: JSON.stringify({ input: Number(rateInput), output: Number(rateOutput) }),
    });
    if (!res.ok) {
      setErrorNotice('No se pudieron actualizar las tarifas estimadas.');
      return;
    }
    setSavedNotice('Tarifas de estimación de coste actualizadas.');
    await loadAll();
  };

  const tabs: Array<{ id: AdminTab; label: string; icon: typeof Users }> = [
    { id: 'costs', label: 'Consumo y costes', icon: BarChart3 },
    { id: 'users', label: 'Usuarios', icon: Users },
    { id: 'subscriptions', label: 'Suscripciones', icon: CreditCard },
    { id: 'plans', label: 'Planes y límites', icon: Sliders },
    { id: 'activity', label: 'Actividad IA', icon: Activity },
    { id: 'errors', label: 'Errores', icon: AlertTriangle },
  ];

  return (
    <div className="mx-auto max-w-6xl px-5 sm:px-8 lg:px-10 py-10 space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
            Panel de administración SaaS
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Control de plataforma
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Gestiona usuarios, planes, límites de uso, consumo estimado de IA y errores técnicos.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141624] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-violet-400 transition-colors cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualizar datos
        </button>
      </header>

      {/* Tabs */}
      <nav className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </nav>

      {savedNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300 inline-flex items-center gap-2">
          <Check className="h-4 w-4" />
          {savedNotice}
        </div>
      )}
      {errorNotice && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
          {errorNotice}
        </div>
      )}

      {loading && !metrics ? (
        <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Cargando panel de administración…
        </div>
      ) : null}

      {/* TAB: Costs & Usage */}
      {tab === 'costs' && metrics && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Llamadas IA ({metrics.monthKey})</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{metrics.totalCalls}</p>
              <p className="text-[11px] text-slate-400 mt-1">
                {metrics.blockedCalls} bloqueadas por límite
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Coste IA estimado</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                {formatEur(metrics.totalEstimatedCostEur)}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                {metrics.exactCalls} exactas · {metrics.estimatedCalls} estimadas
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Tokens entrada / salida</p>
              <p className="text-lg font-bold text-slate-900 dark:text-white mt-1">
                {metrics.totalInputTokens.toLocaleString('es-ES')} /{' '}
                {metrics.totalOutputTokens.toLocaleString('es-ES')}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">Acumulado mensual</p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Errores registrados</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{metrics.errorCalls}</p>
              <p className="text-[11px] text-slate-400 mt-1">En el mes actual</p>
            </div>
          </div>

          <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Coste estimado por nivel de suscripción
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {PLAN_ORDER.map((id) => {
                const row = metrics.byPlan[id];
                return (
                  <div
                    key={id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0F111C] p-4 space-y-2 text-xs"
                  >
                    <p className="font-bold text-sm uppercase text-slate-900 dark:text-white">
                      {plans[id]?.nombre || id}
                    </p>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Usuarios activos mes</span>
                      <span className="font-semibold text-slate-900 dark:text-white">{row.users}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Ingreso de referencia</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {formatEur(row.referenceRevenueEur)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Coste IA estimado</span>
                      <span className="font-semibold text-amber-600 dark:text-amber-400">
                        {formatEur(row.estimatedCostEur)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 dark:border-slate-800 pt-2">
                      <span className="text-slate-500">Margen estimado</span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {formatEur(row.estimatedMarginEur)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Tarifa entrada (€ / 1M tokens)
                </label>
                <input
                  type="number"
                  step="0.05"
                  value={rateInput}
                  onChange={(e) => setRateInput(e.target.value)}
                  className="w-36 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F111C] px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Tarifa salida (€ / 1M tokens)
                </label>
                <input
                  type="number"
                  step="0.05"
                  value={rateOutput}
                  onChange={(e) => setRateOutput(e.target.value)}
                  className="w-36 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F111C] px-3 py-1.5 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={handleSaveRates}
                className="rounded-xl bg-slate-900 dark:bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Actualizar tarifas
              </button>
            </div>
          </section>

          <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Consumo por usuario
            </h2>
            {metrics.byUser.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Aún no hay llamadas de IA contabilizadas este mes.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2 pr-4">Usuario</th>
                      <th className="py-2 pr-4">Plan</th>
                      <th className="py-2 pr-4">Cursos</th>
                      <th className="py-2 pr-4">Tutor</th>
                      <th className="py-2 pr-4">Eval.</th>
                      <th className="py-2 pr-4">Aud.</th>
                      <th className="py-2 text-right">Coste est.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {metrics.byUser.map((u) => (
                      <tr key={u.uid}>
                        <td className="py-2.5 pr-4 font-medium">{u.email || u.uid}</td>
                        <td className="py-2.5 pr-4 uppercase">{u.planId}</td>
                        <td className="py-2.5 pr-4">{u.cursos}</td>
                        <td className="py-2.5 pr-4">{u.tutor}</td>
                        <td className="py-2.5 pr-4">{u.evaluaciones}</td>
                        <td className="py-2.5 pr-4">{u.auditorias}</td>
                        <td className="py-2.5 text-right font-semibold">
                          {formatEur(u.estimatedCostEur)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB: Users */}
      {tab === 'users' && (
        <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Usuarios registrados ({users.length})
          </h2>
          {users.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No hay usuarios visibles todavía.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 pr-4">Nombre</th>
                    <th className="py-2.5 pr-4">Correo</th>
                    <th className="py-2.5 pr-4">Perfil</th>
                    <th className="py-2.5 pr-4">Rol</th>
                    <th className="py-2.5 pr-4">Alta</th>
                    <th className="py-2.5">Plan asignado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {users.map((u) => (
                    <tr key={u.uid}>
                      <td className="py-3 pr-4 font-semibold">{u.displayName}</td>
                      <td className="py-3 pr-4">{u.email}</td>
                      <td className="py-3 pr-4 capitalize">{u.profileType}</td>
                      <td className="py-3 pr-4 uppercase">{u.role}</td>
                      <td className="py-3 pr-4">{formatDateEs(u.createdAt)}</td>
                      <td className="py-3">
                        <select
                          value={u.planId}
                          onChange={(e) => handlePlanChangeForUser(u.uid, e.target.value as PlanId)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F111C] px-2.5 py-1 text-xs font-semibold uppercase"
                        >
                          <option value="free">FREE</option>
                          <option value="premium">PREMIUM</option>
                          <option value="pro">PRO</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB: Subscriptions */}
      {tab === 'subscriptions' && (
        <div className="space-y-6">
          {billingOverview && (
            <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Estado PayPal y autoridad del servidor
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Modo compatible con Firebase Spark gratuito: los permisos los valida{' '}
                    {billingOverview.storageEngine === 'cloudflare-d1'
                      ? 'Cloudflare Workers + D1'
                      : 'Express (archivo local)'}{' '}
                    sin necesitar Admin SDK ni claves IAM.
                  </p>
                </div>
                <span
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                    billingOverview.envReady.BILLING_LIVE_ENABLED
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                  }`}
                >
                  {billingOverview.envReady.BILLING_LIVE_ENABLED
                    ? 'Cobros activos'
                    : 'BILLING_LIVE_ENABLED = false'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-2xl bg-slate-50 dark:bg-[#0F111C] border border-slate-100 dark:border-slate-800 p-3.5">
                  <p className="text-slate-500 dark:text-slate-400">Suscripciones servidor</p>
                  <p className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                    {billingOverview.subscriptionsCount}
                  </p>
                </div>
                <div className="rounded-2xl bg-slate-50 dark:bg-[#0F111C] border border-slate-100 dark:border-slate-800 p-3.5">
                  <p className="text-slate-500 dark:text-slate-400">Pagos verificados</p>
                  <p className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                    {billingOverview.paymentsCount}
                  </p>
                </div>
                <div className="rounded-2xl bg-slate-50 dark:bg-[#0F111C] border border-slate-100 dark:border-slate-800 p-3.5">
                  <p className="text-slate-500 dark:text-slate-400">Webhooks procesados</p>
                  <p className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                    {billingOverview.processedEventsCount}
                  </p>
                </div>
                <div className="rounded-2xl bg-slate-50 dark:bg-[#0F111C] border border-slate-100 dark:border-slate-800 p-3.5">
                  <p className="text-slate-500 dark:text-slate-400">Entorno PayPal</p>
                  <p className="text-sm font-bold uppercase text-slate-900 dark:text-white mt-1.5">
                    {billingOverview.envReady.PAYPAL_ENV}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-[11px]">
                {(
                  [
                    ['PAYPAL_CLIENT_ID', billingOverview.envReady.PAYPAL_CLIENT_ID],
                    ['PAYPAL_CLIENT_SECRET', billingOverview.envReady.PAYPAL_CLIENT_SECRET],
                    ['PAYPAL_WEBHOOK_ID', billingOverview.envReady.PAYPAL_WEBHOOK_ID],
                    ['PLAN_PREMIUM', billingOverview.envReady.PAYPAL_PLAN_ID_PREMIUM],
                    ['PLAN_PRO', billingOverview.envReady.PAYPAL_PLAN_ID_PRO],
                  ] as Array<[string, boolean]>
                ).map(([label, ok]) => (
                  <div
                    key={label}
                    className={`rounded-xl border px-3 py-2 flex items-center justify-between ${
                      ok
                        ? 'border-emerald-200 bg-emerald-50/60 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                        : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-[#0F111C] dark:text-slate-400'
                    }`}
                  >
                    <span className="font-mono truncate">{label}</span>
                    <span className="font-semibold ml-2">{ok ? 'OK' : 'Falta'}</span>
                  </div>
                ))}
              </div>

              {billingOverview.subscriptions.length > 0 && (
                <div className="pt-2 space-y-2">
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Registro autoritativo en servidor ({billingOverview.subscriptions.length})
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <th className="py-2 pr-4">UID</th>
                          <th className="py-2 pr-4">Plan</th>
                          <th className="py-2 pr-4">Estado</th>
                          <th className="py-2 pr-4">Proveedor</th>
                          <th className="py-2">Actualizada</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {billingOverview.subscriptions.map((s) => (
                          <tr key={`srv-${s.uid}`}>
                            <td className="py-2 pr-4 font-mono text-[11px]">{s.uid}</td>
                            <td className="py-2 pr-4 uppercase font-semibold">{s.planId}</td>
                            <td className="py-2 pr-4">{s.status}</td>
                            <td className="py-2 pr-4 uppercase">{s.provider}</td>
                            <td className="py-2">{formatDateTimeEs(s.updatedAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {billingOverview.recentPayments.length > 0 && (
                <div className="pt-2 space-y-2">
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Últimos pagos registrados en servidor
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <th className="py-2 pr-4">Fecha</th>
                          <th className="py-2 pr-4">Evento</th>
                          <th className="py-2 pr-4">Plan</th>
                          <th className="py-2 pr-4">Importe</th>
                          <th className="py-2">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {billingOverview.recentPayments.map((p) => (
                          <tr key={p.eventId}>
                            <td className="py-2 pr-4 whitespace-nowrap">{formatDateTimeEs(p.occurredAt)}</td>
                            <td className="py-2 pr-4 font-mono text-[11px]">{p.rawEventType}</td>
                            <td className="py-2 pr-4 uppercase font-semibold">{p.planId || '—'}</td>
                            <td className="py-2 pr-4">
                              {typeof p.amountCents === 'number' ? formatEur(p.amountCents / 100) : '—'}
                            </td>
                            <td className="py-2">{p.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          )}

          <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Suscripciones en Firestore ({subscriptions.length})
            </h2>
            {subscriptions.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No hay suscripciones registradas.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2.5 pr-4">UID</th>
                      <th className="py-2.5 pr-4">Plan</th>
                      <th className="py-2.5 pr-4">Estado</th>
                      <th className="py-2.5 pr-4">Proveedor</th>
                      <th className="py-2.5">Actualizada</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {subscriptions.map((s) => (
                      <tr key={s.uid}>
                        <td className="py-3 pr-4 font-mono text-[11px]">{s.uid}</td>
                        <td className="py-3 pr-4 uppercase font-semibold">{s.planId}</td>
                        <td className="py-3 pr-4">{s.status}</td>
                        <td className="py-3 pr-4 uppercase">{s.provider}</td>
                        <td className="py-3">{formatDateTimeEs(s.updatedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB: Editable Plans */}
      {tab === 'plans' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {PLAN_ORDER.map((id) => {
            const p = planDrafts[id];
            const updateLim = (key: keyof PlanConfig['limites'], value: number) =>
              setPlanDrafts((prev) => ({
                ...prev,
                [id]: { ...prev[id], limites: { ...prev[id].limites, [key]: value } },
              }));
            const updateCar = (key: keyof PlanConfig['caracteristicas'], value: boolean) =>
              setPlanDrafts((prev) => ({
                ...prev,
                [id]: { ...prev[id], caracteristicas: { ...prev[id].caracteristicas, [key]: value } },
              }));

            return (
              <section
                key={id}
                className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-5 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">{p.nombre}</h2>
                  <button
                    type="button"
                    onClick={() => handleSavePlan(id)}
                    disabled={savingPlanId === id}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60 cursor-pointer"
                  >
                    {savingPlanId === id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    Guardar
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  <label className="block text-slate-500">
                    Precio mensual referencia (€)
                    <input
                      type="number"
                      min={0}
                      value={p.precioMensualEur}
                      onChange={(e) =>
                        setPlanDrafts((prev) => ({
                          ...prev,
                          [id]: { ...prev[id], precioMensualEur: Number(e.target.value) || 0 },
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0F111C] px-2.5 py-1.5"
                    />
                  </label>
                  {(
                    [
                      ['cursosMes', 'Cursos / mes'],
                      ['maxCursosGuardados', 'Máx. guardados'],
                      ['mensajesTutorMes', 'Mensajes tutor / mes'],
                      ['evaluacionesMes', 'Evaluaciones / mes'],
                      ['auditoriasMes', 'Auditorías / mes'],
                      ['presentacionesMes', 'Presentaciones / mes'],
                      ['entradasPortfolioVisibles', 'Entradas portfolio'],
                    ] as Array<[keyof PlanConfig['limites'], string]>
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                      <span>{label}</span>
                      <input
                        type="number"
                        min={0}
                        value={p.limites[key]}
                        onChange={(e) => updateLim(key, Number(e.target.value) || 0)}
                        className="w-24 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0F111C] px-2 py-1 text-right"
                      />
                    </label>
                  ))}
                </div>

                <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2 text-xs">
                  {(
                    [
                      ['cursosPersonalizados', 'Cursos personalizados'],
                      ['evaluacionesAvanzadas', 'Evaluaciones avanzadas'],
                      ['portfolioCompleto', 'Portfolio completo'],
                      ['auditoriaCursos', 'Auditoría de cursos'],
                      ['exportacionCursos', 'Exportación de cursos'],
                      ['informesAdicionales', 'Informes adicionales'],
                    ] as Array<[keyof PlanConfig['caracteristicas'], string]>
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="text-slate-700 dark:text-slate-200">{label}</span>
                      <input
                        type="checkbox"
                        checked={p.caracteristicas[key]}
                        onChange={(e) => updateCar(key, e.target.checked)}
                        className="h-4 w-4 accent-violet-600"
                      />
                    </label>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* TAB: Recent AI activity */}
      {tab === 'activity' && metrics && (
        <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Últimas operaciones de IA
          </h2>
          {metrics.recentLogs.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">Sin actividad registrada todavía.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-4">Fecha</th>
                    <th className="py-2 pr-4">Usuario</th>
                    <th className="py-2 pr-4">Ruta</th>
                    <th className="py-2 pr-4">Estado</th>
                    <th className="py-2 pr-4">Origen tokens</th>
                    <th className="py-2 text-right">Coste est.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {metrics.recentLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2.5 pr-4 whitespace-nowrap">{formatDateTimeEs(l.createdAt)}</td>
                      <td className="py-2.5 pr-4">{l.email || l.uid}</td>
                      <td className="py-2.5 pr-4 font-mono text-[11px]">{l.endpoint}</td>
                      <td className="py-2.5 pr-4">{l.status}</td>
                      <td className="py-2.5 pr-4">{l.tokenSource === 'exact' ? 'Exacto' : 'Estimado'}</td>
                      <td className="py-2.5 text-right">{formatEur(l.estimatedCostEur)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB: Errors */}
      {tab === 'errors' && metrics && (
        <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Registro de errores técnicos
          </h2>
          {metrics.recentErrors.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No hay errores registrados recientemente.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {metrics.recentErrors.map((e) => (
                <li key={e.id} className="py-3 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                      {e.code} · {e.endpoint}
                    </span>
                    <span className="text-slate-400">{formatDateTimeEs(e.createdAt)}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{e.message}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

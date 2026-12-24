import { useState } from 'react';
import { Check, Download, Loader2, Shield, Trash2 } from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { deletePersonalAccountData, exportPersonalDataBundle } from '../lib/saasService';
import { formatDateTimeEs } from '../lib/saasDefaults';

export default function PrivacyLegalView({ onAccountDeleted }: { onAccountDeleted: () => void }) {
  const { firebaseUser, profile, updateProfile, signOut } = useAuth();
  const [exporting, setExporting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleExportData = async () => {
    if (!firebaseUser) return;
    setExporting(true);
    setStatusMsg(null);
    try {
      const bundle = await exportPersonalDataBundle(firebaseUser.uid);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `profesoria-mis-datos-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg('Copia de tus datos descargada correctamente.');
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteData = async () => {
    if (!firebaseUser) return;
    setDeleting(true);
    try {
      await updateProfile({ requestDeletion: true });
      await deletePersonalAccountData(firebaseUser.uid);
      await signOut();
      onAccountDeleted();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-5 sm:px-8 lg:px-10 py-10 space-y-8">
      <header className="space-y-2">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-400">
          <Shield className="h-3.5 w-3.5" />
          Seguridad y protección de datos
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Privacidad, términos y control de tus datos
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          Texto base preparado para revisión legal definitiva antes del lanzamiento comercial.
        </p>
      </header>

      <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 space-y-5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
        <div className="space-y-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            1. Datos que almacenamos
          </h2>
          <p>
            Guardamos únicamente tu correo verificado, nombre visible, perfil elegido
            (estudiante o emprendedor), cursos generados, entregas evaluadas, historial de
            actividad y contadores mensuales de uso para aplicar los límites de tu plan.
          </p>
        </div>
        <div className="space-y-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            2. Datos bancarios y claves
          </h2>
          <p>
            ProfesorIA nunca almacena números de tarjeta, IBAN ni credenciales bancarias. Todas las
            claves de servicios externos se mantienen exclusivamente en el servidor.
          </p>
        </div>
        <div className="space-y-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            3. Separación de permisos
          </h2>
          <p>
            Cada usuario solo puede consultar y modificar sus propios cursos y perfil. Los roles de
            administración, límites de plan y estado de suscripción no pueden modificarse desde el
            navegador.
          </p>
        </div>
        <div className="space-y-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            4. Próxima activación comercial
          </h2>
          <p>
            Antes de aceptar suscripciones reales, esta sección se completará con la razón social,
            NIF/CIF, domicilio fiscal, política de desistimiento y condiciones definitivas de
            cancelación y reembolso conforme al RGPD.
          </p>
        </div>
      </section>

      {firebaseUser && (
        <section className="rounded-3xl bg-white dark:bg-[#141624] border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 space-y-5">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Derechos sobre tu cuenta
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Consentimiento registrado: {formatDateTimeEs(profile?.privacyAcceptedAt)}
            </p>
          </div>

          {statusMsg && (
            <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
              <Check className="h-4 w-4" />
              {statusMsg}
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleExportData}
              disabled={exporting}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#191C2E] px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-violet-400 transition-colors cursor-pointer"
            >
              {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              Descargar mis datos (JSON)
            </button>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Eliminar mis datos y cuenta
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/40 px-3.5 py-2">
                <span className="text-xs font-medium text-rose-800 dark:text-rose-200">
                  Esta acción borrará tus cursos y perfil guardados. ¿Confirmas?
                </span>
                <button
                  type="button"
                  onClick={handleDeleteData}
                  disabled={deleting}
                  className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer"
                >
                  {deleting ? 'Borrando…' : 'Sí, eliminar'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

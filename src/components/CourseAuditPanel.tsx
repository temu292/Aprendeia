import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookCheck,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSearch,
  FlaskConical,
  Globe,
  History,
  Info,
  Link2Off,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Sparkles,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type {
  AuditClaim,
  AuditIssue,
  AuditTestSuiteResult,
  CourseAuditReport,
  GeneratedCourse,
  NormalizedClaimStatus,
  SourceAuditEntry,
  SourceFreshnessStatus,
  VerificationMethod,
} from '../types/course';
import {
  formatAuditDate,
  getClaimStatusLabel,
  getPublicationStateLabel,
  isSafeHttpUrl,
  normalizeClaimStatus,
  recomputeAuditReportSummary,
} from '../lib/auditUtils';
import { useAuth } from '../lib/authContext';

interface CourseAuditPanelProps {
  course: GeneratedCourse;
  onUpdateAudit: (report: CourseAuditReport, recordInHistory?: boolean) => void;
  onOpenLessonByCode: (codigo: string) => void;
  onGoToSources: () => void;
}

type AuditTab = 'findings' | 'claims' | 'sources' | 'pedagogy' | 'history' | 'tests';
type ClaimFilter = 'all' | NormalizedClaimStatus | 'alta';

const METHOD_META: Record<
  VerificationMethod,
  { label: string; className: string }
> = {
  inspeccion_contenido_fuente: {
    label: 'Inspección real de fuente',
    className:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  },
  verificacion_web_externa: {
    label: 'Verificación web externa',
    className:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  },
  comprobacion_externa_http: {
    label: 'Comprobación HTTP real',
    className:
      'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70',
  },
  comprobacion_local_estructural: {
    label: 'Comprobación estructural',
    className:
      'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  analisis_automatico_ia: {
    label: 'Revisión automática de IA',
    className:
      'bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/70',
  },
  verificacion_manual_usuario: {
    label: 'Revisión humana',
    className:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
  },
};

const CLAIM_TYPE_LABELS: Record<AuditClaim['tipo'], string> = {
  dato: 'Dato',
  estadistica: 'Estadística',
  fecha: 'Fecha',
  hecho_tecnico: 'Hecho técnico',
  contradiccion: 'Contradicción',
  posible_error: 'Posible error',
};

const PRIORITY_LABELS: Record<SourceAuditEntry['prioridadFuente'], string> = {
  oficial_primaria: 'Fuente oficial / primaria',
  secundaria: 'Fuente secundaria',
  complementaria: 'Recurso complementario',
};

const FRESHNESS_META: Record<SourceFreshnessStatus, { label: string; className: string }> = {
  actualizada: {
    label: 'Actualizada',
    className: 'text-emerald-700 dark:text-emerald-400',
  },
  posiblemente_desactualizada: {
    label: 'Revisar vigencia',
    className: 'text-amber-700 dark:text-amber-400',
  },
  desactualizada: {
    label: 'Desactualizada',
    className: 'text-rose-700 dark:text-rose-400',
  },
  desconocida: {
    label: 'Fecha no detectada',
    className: 'text-slate-500 dark:text-slate-400',
  },
};

function renderLinkBadge(status: SourceAuditEntry['estadoEnlace'], httpStatus?: number) {
  if (status === 'activo') {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300">
        <CheckCircle2 className="h-3 w-3" />
        Activa {httpStatus ? `(${httpStatus})` : ''}
      </span>
    );
  }
  if (status === 'redireccion') {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-300">
        <CheckCircle2 className="h-3 w-3" />
        Redirección {httpStatus ? `(${httpStatus})` : ''}
      </span>
    );
  }
  if (status === 'roto' || status === 'no_permitido') {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300">
        <Link2Off className="h-3 w-3" />
        {status === 'no_permitido' ? 'Bloqueado' : `No funciona${httpStatus ? ` (${httpStatus})` : ''}`}
      </span>
    );
  }
  if (status === 'error_conexion') {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300">
        <AlertTriangle className="h-3 w-3" />
        Inaccesible {httpStatus ? `(${httpStatus})` : ''}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
      Sin URL
    </span>
  );
}

function renderClaimBadge(claim: AuditClaim) {
  const norm = normalizeClaimStatus(claim.estado);
  const label = getClaimStatusLabel(claim.estado, claim.revisadaPorHumano);
  if (norm === 'verificada') {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
        <CheckCircle2 className="h-3 w-3" />
        {label}
      </span>
    );
  }
  if (norm === 'parcialmente_respaldada') {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
        <Info className="h-3 w-3" />
        {label}
      </span>
    );
  }
  if (norm === 'contradicha') {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
        <XCircle className="h-3 w-3" />
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
      <AlertTriangle className="h-3 w-3" />
      {label}
    </span>
  );
}

export default function CourseAuditPanel({
  course,
  onUpdateAudit,
  onOpenLessonByCode,
  onGoToSources,
}: CourseAuditPanelProps) {
  const { apiFetch, refreshUsage } = useAuth();
  const report = course.auditoria;
  const history = course.historialAuditoria ?? [];

  const [activeTab, setActiveTab] = useState<AuditTab>('findings');
  const [claimFilter, setClaimFilter] = useState<ClaimFilter>('all');
  const [isAuditing, setIsAuditing] = useState(false);
  const [isCheckingLinks, setIsCheckingLinks] = useState(false);
  const [isRunningTests, setIsRunningTests] = useState(false);
  const [testSuite, setTestSuite] = useState<AuditTestSuiteResult | null>(null);
  const [checkingClaimId, setCheckingClaimId] = useState<string | null>(null);
  const [sourceUrlByClaim, setSourceUrlByClaim] = useState<Record<string, string>>({});
  const [manualClaimId, setManualClaimId] = useState<string | null>(null);
  const [manualUrl, setManualUrl] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualStatus, setManualStatus] = useState<NormalizedClaimStatus>('verificada');
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [approvalName, setApprovalName] = useState('');
  const [approvalNote, setApprovalNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const auditInFlightRef = useRef(false);

  const normalizedReport = useMemo(
    () => (report ? recomputeAuditReportSummary(report) : undefined),
    [report]
  );

  const handleRunFullAudit = async () => {
    if (auditInFlightRef.current) return;
    auditInFlightRef.current = true;
    setIsAuditing(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await apiFetch('/api/courses/audit', {
        method: 'POST',
        body: JSON.stringify({
          course,
          previousAuditEntry: history[0],
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.report) {
        throw new Error(
          typeof data?.error === 'string'
            ? data.error
            : 'No se pudo completar la auditoría del curso.'
        );
      }
      void refreshUsage();
      onUpdateAudit(data.report as CourseAuditReport, true);
      setStatusMessage(
        'Auditoría completada y registrada en el historial. Revisa las 4 condiciones antes de aprobar la publicación.'
      );
      if (activeTab === 'tests') setActiveTab('findings');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Ocurrió un error al ejecutar la auditoría.'
      );
    } finally {
      auditInFlightRef.current = false;
      setIsAuditing(false);
    }
  };

  const handleRecheckLinks = async () => {
    if (!normalizedReport || isCheckingLinks) return;
    setIsCheckingLinks(true);
    setError(null);
    setStatusMessage(null);
    try {
      const verifiedUrls = (course.fuentesWeb ?? []).map((s) => s.url);
      const response = await apiFetch('/api/courses/audit/links', {
        method: 'POST',
        body: JSON.stringify({ fuentes: course.fuentes, verifiedUrls }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(data?.fuentesAuditadas)) {
        throw new Error(
          typeof data?.error === 'string' ? data.error : 'No se pudieron comprobar los enlaces.'
        );
      }
      const nextReport = recomputeAuditReportSummary({
        ...normalizedReport,
        fuentesAuditadas: data.fuentesAuditadas,
        ultimaComprobacionFuentesEn: data.ultimaComprobacionFuentesEn,
      });
      onUpdateAudit(nextReport, false);
      setStatusMessage(
        'Fuentes comprobadas en vivo (existencia, accesibilidad, identidad y fecha).'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al comprobar las fuentes.');
    } finally {
      setIsCheckingLinks(false);
    }
  };

  const handleRunTests = async () => {
    if (isRunningTests) return;
    setIsRunningTests(true);
    setError(null);
    try {
      const response = await apiFetch('/api/courses/audit/run-tests', {
        method: 'POST',
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(data?.casos)) {
        throw new Error(
          typeof data?.error === 'string'
            ? data.error
            : 'No se pudo ejecutar la batería de pruebas automáticas.'
        );
      }
      setTestSuite(data as AuditTestSuiteResult);
      setActiveTab('tests');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error ejecutando pruebas automáticas.');
    } finally {
      setIsRunningTests(false);
    }
  };

  const handleCheckSingleClaim = async (claim: AuditClaim, explicitUrl?: string) => {
    if (!normalizedReport || checkingClaimId) return;
    const cleanUrl = (explicitUrl ?? sourceUrlByClaim[claim.id] ?? '').trim();
    if (cleanUrl && !isSafeHttpUrl(cleanUrl)) {
      setError('Introduce una URL válida que comience por http:// o https://.');
      return;
    }

    setCheckingClaimId(claim.id);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await apiFetch('/api/courses/audit/claim-check', {
        method: 'POST',
        body: JSON.stringify({
          afirmacion: claim.textoExacto || claim.afirmacion,
          sourceUrl: cleanUrl || undefined,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          typeof data?.error === 'string' ? data.error : 'No se pudo contrastar la afirmación.'
        );
      }
      const firstSource =
        Array.isArray(data?.fuentes) && data.fuentes[0]?.url ? data.fuentes[0] : null;
      const updatedClaims = normalizedReport.afirmaciones.map((c) => {
        if (c.id !== claim.id) return c;
        const nextStatus = (data.estado || 'no_verificada') as AuditClaim['estado'];
        return {
          ...c,
          estado: nextStatus,
          metodo: (data.metodo || 'verificacion_web_externa') as VerificationMethod,
          fuenteAsociadaUrl: firstSource?.url || c.fuenteAsociadaUrl,
          fuenteAsociadaTitulo: firstSource?.title || c.fuenteAsociadaTitulo,
          evidenciaFragmento:
            typeof data.evidenciaFragmento === 'string' ? data.evidenciaFragmento : undefined,
          origenEvidencia: data.origenEvidencia || 'sin_evidencia_externa',
          notaVerificacionExterna: data.nota,
          fechaConsulta: data.ultimaComprobacionEn,
          ultimaComprobacionEn: data.ultimaComprobacionEn,
          revisadaPorHumano: false,
        };
      });
      onUpdateAudit(
        recomputeAuditReportSummary({ ...normalizedReport, afirmaciones: updatedClaims }),
        false
      );
      setStatusMessage(
        data.estado === 'verificada'
          ? 'Afirmación verificada con evidencia literal extraída de la fuente.'
          : data.estado === 'contradicha'
          ? 'Atención: la fuente consultada contradice esta afirmación.'
          : data.estado === 'parcialmente_respaldada'
          ? 'Afirmación parcialmente respaldada; revisa el fragmento extraído.'
          : 'No se encontró respaldo verificable; permanece como no verificada.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al contrastar la afirmación.');
    } finally {
      setCheckingClaimId(null);
    }
  };

  const handleSaveManualVerification = (claimId: string) => {
    if (!normalizedReport) return;
    const trimmedUrl = manualUrl.trim();
    if (trimmedUrl && !isSafeHttpUrl(trimmedUrl)) {
      setError('Introduce una URL válida que comience por http:// o https://.');
      return;
    }
    const now = new Date().toISOString();
    const updatedClaims = normalizedReport.afirmaciones.map((c) => {
      if (c.id !== claimId) return c;
      return {
        ...c,
        estado: manualStatus,
        metodo: 'verificacion_manual_usuario' as const,
        fuenteAsociadaUrl: trimmedUrl || c.fuenteAsociadaUrl,
        origenEvidencia: 'revision_manual' as const,
        notaVerificacionExterna:
          manualNote.trim() || 'Revisada manualmente por el responsable del curso.',
        fechaConsulta: now,
        ultimaComprobacionEn: now,
        revisadaPorHumano: true,
      };
    });
    onUpdateAudit(
      recomputeAuditReportSummary({ ...normalizedReport, afirmaciones: updatedClaims }),
      false
    );
    setManualClaimId(null);
    setManualUrl('');
    setManualNote('');
    setError(null);
  };

  const handleConfirmHumanApproval = () => {
    if (!normalizedReport || !normalizedReport.publicacion.verificacionExternaCompletada) {
      return;
    }
    const updated = recomputeAuditReportSummary({
      ...normalizedReport,
      aprobacionHumana: {
        aprobada: true,
        aprobadaEn: new Date().toISOString(),
        responsable: approvalName.trim() || 'Revisor humano',
        nota: approvalNote.trim() || 'Revisión final completada antes de publicación.',
      },
    });
    onUpdateAudit(updated, true);
    setApprovalOpen(false);
    setApprovalName('');
    setApprovalNote('');
    setStatusMessage('Curso aprobado para publicación tras revisión humana.');
  };

  const filteredClaims = useMemo(() => {
    if (!normalizedReport) return [];
    return normalizedReport.afirmaciones.filter((c) => {
      if (claimFilter === 'all') return true;
      if (claimFilter === 'alta') return c.importancia === 'alta';
      return normalizeClaimStatus(c.estado) === claimFilter;
    });
  }, [normalizedReport, claimFilter]);

  const renderIssueCard = (issue: AuditIssue, tone: 'critico' | 'advertencia') => {
    const meta = METHOD_META[issue.metodo];
    return (
      <div
        key={issue.id}
        className={`rounded-2xl border p-5 space-y-2.5 ${
          tone === 'critico'
            ? 'border-rose-200/90 bg-rose-50/45 dark:border-rose-900/60 dark:bg-rose-950/20'
            : 'border-amber-200/90 bg-amber-50/40 dark:border-amber-900/60 dark:bg-amber-950/20'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`font-semibold ${
                tone === 'critico'
                  ? 'text-rose-700 dark:text-rose-300'
                  : 'text-amber-800 dark:text-amber-300'
              }`}
            >
              {issue.area === 'contenido'
                ? 'Contenido'
                : issue.area === 'fuentes'
                ? 'Fuentes'
                : 'Pedagogía'}
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
              ·
            </span>
            <span className="font-medium text-slate-600 dark:text-slate-300">
              {issue.ubicacion}
            </span>
          </div>
          <span
            className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[11px] font-medium ${meta.className}`}
          >
            {meta.label}
          </span>
        </div>
        <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
          {issue.titulo}
        </h3>
        <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-300 leading-relaxed">
          {issue.descripcion}
        </p>
        <p className="text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
          <strong className="font-semibold text-slate-800 dark:text-slate-200">
            Recomendación:
          </strong>{' '}
          {issue.recomendacion}
        </p>
      </div>
    );
  };

  return (
    <div className="space-y-8">
      <header className="space-y-2 pt-2">
        <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
          Control de calidad y evidencia verificable
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Auditoría y verificación del curso
        </h1>
        <p className="text-sm sm:text-[15.5px] text-slate-600 dark:text-slate-300 max-w-3xl leading-relaxed">
          Inspecciona el contenido real de las fuentes, extrae evidencia literal para cada
          afirmación, conserva el historial de auditorías y exige cuatro controles
          independientes antes de aprobar la publicación.
        </p>
      </header>

      {/* Publication Safety Banner with 4 Independent Gates */}
      <section
        className={`rounded-3xl border p-6 sm:p-8 shadow-[0_12px_36px_-18px_rgba(30,27,75,0.10)] space-y-5 ${
          !normalizedReport
            ? 'border-slate-200/90 bg-white dark:border-slate-800 dark:bg-[#141624]'
            : normalizedReport.publicacion.cursoAprobadoPublicacion
            ? 'border-emerald-200 bg-emerald-50/55 dark:border-emerald-800/70 dark:bg-emerald-950/25'
            : normalizedReport.publicacion.estado === 'borrador_con_bloqueos'
            ? 'border-rose-200 bg-rose-50/50 dark:border-rose-800/70 dark:bg-rose-950/25'
            : 'border-amber-200 bg-amber-50/50 dark:border-amber-800/70 dark:bg-amber-950/25'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="flex items-start gap-4">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
                !normalizedReport
                  ? 'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300'
                  : normalizedReport.publicacion.cursoAprobadoPublicacion
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : normalizedReport.publicacion.estado === 'borrador_con_bloqueos'
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {!normalizedReport ? (
                <FileSearch className="h-6 w-6" />
              ) : normalizedReport.publicacion.cursoAprobadoPublicacion ? (
                <ShieldCheck className="h-6 w-6" />
              ) : normalizedReport.publicacion.estado === 'borrador_con_bloqueos' ? (
                <ShieldAlert className="h-6 w-6" />
              ) : (
                <ShieldQuestion className="h-6 w-6" />
              )}
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Estado de publicación segura
              </p>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {!normalizedReport
                  ? 'Curso pendiente de auditoría'
                  : getPublicationStateLabel(normalizedReport.publicacion.estado)}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                {!normalizedReport
                  ? 'Ejecuta una auditoría completa para inspeccionar el texto real de cada fuente, detectar afirmaciones contradichas o sin respaldo y comparar resultados entre revisiones.'
                  : normalizedReport.resumenEjecutivo}
              </p>
              {normalizedReport && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-1">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    Última auditoría: {formatAuditDate(normalizedReport.ejecutadoEn)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5" />
                    Fuentes inspeccionadas:{' '}
                    {formatAuditDate(normalizedReport.ultimaComprobacionFuentesEn)}
                  </span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                    Índice editorial: {normalizedReport.publicacion.puntuacionCalidad}/100
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {normalizedReport && (
              <button
                type="button"
                onClick={handleRecheckLinks}
                disabled={isCheckingLinks || isAuditing}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:border-violet-300 hover:text-violet-800 disabled:opacity-60 dark:border-slate-700 dark:bg-[#181B2C] dark:text-slate-200 cursor-pointer whitespace-nowrap"
              >
                {isCheckingLinks ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Reinspeccionar fuentes
              </button>
            )}
            <button
              type="button"
              onClick={handleRunFullAudit}
              disabled={isAuditing}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-violet-600/25 hover:bg-violet-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              {isAuditing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Auditando curso...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  {normalizedReport ? 'Volver a auditar' : 'Ejecutar auditoría completa'}
                </>
              )}
            </button>
          </div>
        </div>

        {/* 4 Independent Publication Gates */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          {[
            {
              title: 'Auditoría automática completada',
              ok: Boolean(normalizedReport?.publicacion.auditoriaAutomaticaCompletada),
              desc: 'Análisis de contenido y pedagogía (NO certifica exactitud).',
            },
            {
              title: 'Verificación externa completada',
              ok: Boolean(normalizedReport?.publicacion.verificacionExternaCompletada),
              desc: 'Evidencia real accesible y sin afirmaciones críticas pendientes.',
            },
            {
              title: 'Revisión humana pendiente',
              ok: Boolean(normalizedReport && !normalizedReport.publicacion.revisionHumanaPendiente),
              pendingLabel: normalizedReport?.publicacion.revisionHumanaPendiente
                ? 'Pendiente'
                : 'Sin auditar',
              doneLabel: 'Aprobada',
              desc: 'Validación final explícita del responsable del curso.',
            },
            {
              title: 'Curso aprobado para publicación',
              ok: Boolean(normalizedReport?.publicacion.cursoAprobadoPublicacion),
              desc: 'Solo se activa si los tres controles anteriores se cumplen.',
            },
          ].map((gate) => (
            <div
              key={gate.title}
              className={`rounded-2xl border p-3.5 space-y-1 ${
                gate.ok
                  ? 'border-emerald-200 bg-white/85 dark:border-emerald-800/70 dark:bg-[#0F111C]/70'
                  : 'border-slate-200/80 bg-white/75 dark:border-slate-700/70 dark:bg-[#0F111C]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                {gate.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <Clock className="h-4 w-4 text-slate-400 shrink-0" />
                )}
                <span
                  className={`text-[11px] font-semibold ${
                    gate.ok
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {gate.ok ? gate.doneLabel || 'Completada' : gate.pendingLabel || 'Pendiente'}
                </span>
              </div>
              <p className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                {gate.title}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                {gate.desc}
              </p>
            </div>
          ))}
        </div>

        {/* Human sign-off panel (enabled only once external verification completes) */}
        {normalizedReport && !normalizedReport.publicacion.cursoAprobadoPublicacion && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/80 px-4 py-3 dark:border-slate-700/70 dark:bg-[#0F111C]/70">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {normalizedReport.publicacion.verificacionExternaCompletada
                ? 'La verificación externa está completa. Un revisor humano puede aprobar la publicación final.'
                : 'La aprobación humana de publicación está bloqueada hasta resolver los errores críticos y completar la verificación externa.'}
            </p>
            <button
              type="button"
              disabled={!normalizedReport.publicacion.verificacionExternaCompletada}
              onClick={() => setApprovalOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed dark:bg-violet-600 dark:hover:bg-violet-700 cursor-pointer whitespace-nowrap"
            >
              <UserCheck className="h-3.5 w-3.5" />
              Aprobar revisión humana
            </button>
          </div>
        )}

        {approvalOpen && normalizedReport?.publicacion.verificacionExternaCompletada && (
          <div className="rounded-2xl border border-emerald-200 bg-white p-4 dark:border-emerald-800/70 dark:bg-[#0F111C] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={approvalName}
                onChange={(e) => setApprovalName(e.target.value)}
                placeholder="Nombre del revisor responsable"
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#141624] dark:text-slate-100"
              />
              <input
                type="text"
                value={approvalNote}
                onChange={(e) => setApprovalNote(e.target.value)}
                placeholder="Nota breve de aprobación"
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#141624] dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApprovalOpen(false)}
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmHumanApproval}
                className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                Confirmar aprobación de publicación
              </button>
            </div>
          </div>
        )}

        {normalizedReport && normalizedReport.publicacion.motivosBloqueo.length > 0 && (
          <div className="rounded-2xl border border-slate-200/80 bg-white/80 p-4 dark:border-slate-700/70 dark:bg-[#0F111C]/70 space-y-1.5">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              Pendientes antes de aprobar el curso para publicación:
            </p>
            <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300 list-disc pl-5">
              {normalizedReport.publicacion.motivosBloqueo.map((m, idx) => (
                <li key={idx}>{m}</li>
              ))}
            </ul>
          </div>
        )}

        {normalizedReport?.notaVerificacionWeb && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200/90 bg-amber-50/90 px-4 py-3 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
            <Info className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>{normalizedReport.notaVerificacionWeb}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {statusMessage && !error && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{statusMessage}</span>
          </div>
        )}
      </section>

      {/* Always-available Sub-navigation Tabs (so History & Automated Tests are always reachable) */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {(
          [
            {
              id: 'findings',
              label: normalizedReport
                ? `Hallazgos (${normalizedReport.contadores.criticos + normalizedReport.contadores.advertencias})`
                : 'Hallazgos',
            },
            {
              id: 'claims',
              label: normalizedReport
                ? `Afirmaciones (${normalizedReport.afirmaciones.length})`
                : 'Afirmaciones',
            },
            {
              id: 'sources',
              label: normalizedReport
                ? `Fuentes y enlaces (${normalizedReport.fuentesAuditadas.length})`
                : 'Fuentes y enlaces',
            },
            { id: 'pedagogy', label: 'Pedagogía' },
            { id: 'history', label: `Historial (${history.length})` },
            {
              id: 'tests',
              label: testSuite
                ? `Pruebas automáticas (${testSuite.aprobados}/${testSuite.total})`
                : 'Pruebas automáticas',
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-violet-600 text-white shadow-xs'
                : 'bg-white text-slate-600 border border-slate-200 hover:border-violet-300 hover:text-violet-800 dark:bg-[#141624] dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Summary Metric Cards when report exists */}
      {normalizedReport && (activeTab === 'findings' || activeTab === 'claims' || activeTab === 'sources') && (
        <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
          {[
            {
              label: 'Errores críticos',
              value: normalizedReport.contadores.criticos,
              tone:
                normalizedReport.contadores.criticos > 0
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400',
            },
            {
              label: 'Contradichas',
              value: normalizedReport.contadores.afirmacionesContradichas ?? 0,
              tone:
                (normalizedReport.contadores.afirmacionesContradichas ?? 0) > 0
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-slate-700 dark:text-slate-200',
            },
            {
              label: 'No verificadas',
              value: normalizedReport.contadores.afirmacionesPendientes,
              tone:
                normalizedReport.contadores.afirmacionesPendientes > 0
                  ? 'text-violet-700 dark:text-violet-400'
                  : 'text-emerald-700 dark:text-emerald-400',
            },
            {
              label: 'Fuentes accesibles',
              value: normalizedReport.contadores.fuentesAccesibles ?? 0,
              tone: 'text-slate-900 dark:text-white',
            },
            {
              label: 'Enlaces rotos',
              value: normalizedReport.contadores.enlacesRotos,
              tone:
                normalizedReport.contadores.enlacesRotos > 0
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400',
            },
            {
              label: 'Desactualizadas',
              value: normalizedReport.contadores.fuentesDesactualizadas ?? 0,
              tone:
                (normalizedReport.contadores.fuentesDesactualizadas ?? 0) > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-slate-700 dark:text-slate-200',
            },
          ].map((card) => (
            <div
              key={card.label}
              className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#141624]"
            >
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 leading-snug">
                {card.label}
              </p>
              <p className={`mt-2 text-2xl font-bold tabular-nums ${card.tone}`}>
                {card.value}
              </p>
            </div>
          ))}
        </section>
      )}

      {/* Placeholder when no audit has been executed yet on report tabs */}
      {!normalizedReport && activeTab !== 'history' && activeTab !== 'tests' && (
        <section className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-[#141624] space-y-3">
          <FileSearch className="mx-auto h-8 w-8 text-violet-500" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Aún no hay ningún informe de auditoría para este curso
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
            Pulsa «Ejecutar auditoría completa» arriba para analizar todas las lecciones y fuentes,
            o abre «Pruebas automáticas» para comprobar cómo el verificador detecta errores reales.
          </p>
        </section>
      )}

      {/* Tab 1: Findings */}
      {normalizedReport && activeTab === 'findings' && (
        <div className="space-y-8">
          <section className="space-y-4">
            <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
              <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-400" />
              Errores críticos ({normalizedReport.erroresCriticos.length})
            </h3>
            {normalizedReport.erroresCriticos.length === 0 ? (
              <p className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 px-5 py-4 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-300">
                No se detectaron errores críticos en esta revisión.
              </p>
            ) : (
              <div className="space-y-3">
                {normalizedReport.erroresCriticos.map((issue) =>
                  renderIssueCard(issue, 'critico')
                )}
              </div>
            )}
          </section>

          <section className="space-y-4">
            <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
              <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              Advertencias ({normalizedReport.advertencias.length})
            </h3>
            {normalizedReport.advertencias.length === 0 ? (
              <p className="rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-[#141624] dark:text-slate-300">
                Sin advertencias adicionales en esta auditoría.
              </p>
            ) : (
              <div className="space-y-3">
                {normalizedReport.advertencias.map((issue) =>
                  renderIssueCard(issue, 'advertencia')
                )}
              </div>
            )}
          </section>

          <section className="rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-7 dark:border-slate-800 dark:bg-[#141624] space-y-4">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Recomendaciones de mejora ({normalizedReport.recomendacionesMejora.length})
            </h3>
            {normalizedReport.recomendacionesMejora.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No se generaron recomendaciones adicionales.
              </p>
            ) : (
              <ul className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
                {normalizedReport.recomendacionesMejora.map((rec, idx) => (
                  <li key={idx} className="flex items-start gap-3">
                    <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-100 text-[11px] font-bold text-violet-700 dark:bg-violet-950/60 dark:text-violet-300 tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="leading-relaxed">{rec}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* Tab 2: Individual Claim Verification with Exact Text, Source URL & Literal Evidence */}
      {normalizedReport && activeTab === 'claims' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cada afirmación conserva el texto exacto comprobado, la fuente y el fragmento literal
              extraído (nunca inventado).
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'Todas'],
                  ['no_verificada', 'No verificadas'],
                  ['parcialmente_respaldada', 'Parciales'],
                  ['contradicha', 'Contradichas'],
                  ['verificada', 'Verificadas'],
                  ['alta', 'Importancia alta'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setClaimFilter(id)}
                  className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold cursor-pointer ${
                    claimFilter === id
                      ? 'bg-slate-900 text-white dark:bg-violet-600'
                      : 'bg-white border border-slate-200 text-slate-600 hover:border-violet-300 dark:bg-[#141624] dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredClaims.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-white px-5 py-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-[#141624] dark:text-slate-400">
              No hay afirmaciones que coincidan con este filtro.
            </p>
          ) : (
            <div className="space-y-4">
              {filteredClaims.map((claim) => {
                const methodMeta = METHOD_META[claim.metodo];
                const safeSourceUrl =
                  claim.fuenteAsociadaUrl && isSafeHttpUrl(claim.fuenteAsociadaUrl)
                    ? claim.fuenteAsociadaUrl
                    : undefined;
                return (
                  <div
                    key={claim.id}
                    className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-xs dark:border-slate-800 dark:bg-[#141624] space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => onOpenLessonByCode(claim.leccionCodigo)}
                          className="font-mono font-semibold text-violet-700 hover:underline dark:text-violet-400 cursor-pointer"
                        >
                          Lección {claim.leccionCodigo}
                        </button>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {CLAIM_TYPE_LABELS[claim.tipo]}
                        </span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span
                          className={`font-semibold ${
                            claim.importancia === 'alta'
                              ? 'text-rose-700 dark:text-rose-400'
                              : claim.importancia === 'media'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          Importancia {claim.importancia}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[11px] font-medium ${methodMeta.className}`}
                        >
                          {methodMeta.label}
                        </span>
                        {renderClaimBadge(claim)}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Texto exacto comprobado
                      </p>
                      <p className="text-sm font-medium text-slate-900 dark:text-white leading-relaxed">
                        {claim.textoExacto || claim.afirmacion}
                      </p>
                    </div>

                    {claim.evidenciaFragmento ? (
                      <blockquote className="rounded-xl border-l-4 border-emerald-500 bg-emerald-50/60 px-4 py-3 text-xs text-emerald-950 dark:border-emerald-500 dark:bg-emerald-950/30 dark:text-emerald-100 space-y-1">
                        <span className="block text-[10.5px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                          Evidencia literal extraída de la fuente
                        </span>
                        <span className="italic leading-relaxed block">
                          «{claim.evidenciaFragmento}»
                        </span>
                      </blockquote>
                    ) : (
                      <p className="text-[11.5px] text-slate-400 dark:text-slate-500 italic">
                        Sin fragmento literal extraído de una fuente externa todavía.
                      </p>
                    )}

                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      <strong className="font-semibold">Evaluación:</strong> {claim.motivo}
                    </p>

                    {(claim.fuenteAsociadaTitulo || safeSourceUrl) && (
                      <div className="flex flex-wrap items-center gap-2 text-xs pt-0.5">
                        <BookOpen className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                        <span className="text-slate-700 dark:text-slate-300">
                          Fuente:{' '}
                          <strong>{claim.fuenteAsociadaTitulo || 'Enlace externo'}</strong>
                        </span>
                        {safeSourceUrl && (
                          <a
                            href={safeSourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                          >
                            {safeSourceUrl}
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        )}
                      </div>
                    )}

                    {claim.notaVerificacionExterna && (
                      <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-[#0F111C] dark:text-slate-300 leading-relaxed">
                        {claim.notaVerificacionExterna}
                      </p>
                    )}

                    {/* Direct real-source URL check (works even without Search quota!) */}
                    <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <input
                        type="url"
                        value={sourceUrlByClaim[claim.id] ?? safeSourceUrl ?? ''}
                        onChange={(e) =>
                          setSourceUrlByClaim((prev) => ({ ...prev, [claim.id]: e.target.value }))
                        }
                        placeholder="URL oficial para comprobar contenido real (https://...)"
                        className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0F111C] dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => handleCheckSingleClaim(claim)}
                        disabled={checkingClaimId === claim.id}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-[11px] font-semibold text-violet-800 hover:bg-violet-100 disabled:opacity-60 dark:border-violet-800/70 dark:bg-violet-950/40 dark:text-violet-300 cursor-pointer whitespace-nowrap"
                      >
                        {checkingClaimId === claim.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Globe className="h-3 w-3" />
                        )}
                        Contrastar ahora
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setManualClaimId(manualClaimId === claim.id ? null : claim.id);
                          setManualUrl(claim.fuenteAsociadaUrl ?? '');
                          setManualNote(claim.notaVerificacionExterna ?? '');
                          setManualStatus(normalizeClaimStatus(claim.estado));
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-[#181B2C] dark:text-slate-200 cursor-pointer whitespace-nowrap"
                      >
                        <BookCheck className="h-3 w-3" />
                        Revisión humana
                      </button>
                    </div>

                    <p className="text-[11px] text-slate-400 dark:text-slate-500">
                      Fecha de consulta:{' '}
                      {formatAuditDate(claim.fechaConsulta || claim.ultimaComprobacionEn)}
                    </p>

                    {manualClaimId === claim.id && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-4 dark:border-slate-700 dark:bg-[#0F111C] space-y-3">
                        <div className="flex flex-wrap gap-2">
                          {(
                            [
                              ['verificada', 'Verificada'],
                              ['parcialmente_respaldada', 'Parcialmente respaldada'],
                              ['no_verificada', 'No verificada'],
                              ['contradicha', 'Contradicha'],
                            ] as const
                          ).map(([val, lbl]) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => setManualStatus(val)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                                manualStatus === val
                                  ? 'bg-slate-900 text-white dark:bg-violet-600'
                                  : 'bg-white border border-slate-200 text-slate-600 dark:bg-[#141624] dark:border-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                        <input
                          type="url"
                          value={manualUrl}
                          onChange={(e) => setManualUrl(e.target.value)}
                          placeholder="URL de respaldo verificada (https://...)"
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#141624] dark:text-slate-100"
                        />
                        <textarea
                          rows={2}
                          value={manualNote}
                          onChange={(e) => setManualNote(e.target.value)}
                          placeholder="Evidencia o nota de revisión humana"
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#141624] dark:text-slate-100"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setManualClaimId(null)}
                            className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveManualVerification(claim.id)}
                            className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-violet-600 dark:hover:bg-violet-700 cursor-pointer"
                          >
                            Guardar revisión humana
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Deep Source Inspection (existence, accessibility, identity, support, freshness) */}
      {normalizedReport && activeTab === 'sources' && (
        <div className="space-y-6">
          {normalizedReport.enlacesRotos.length > 0 && (
            <section className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5 dark:border-rose-900/60 dark:bg-rose-950/25 space-y-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-rose-800 dark:text-rose-300">
                <Link2Off className="h-4 w-4" />
                Enlaces con problemas ({normalizedReport.enlacesRotos.length})
              </h3>
              <ul className="space-y-1.5 text-xs text-rose-900 dark:text-rose-200">
                {normalizedReport.enlacesRotos.map((s) => (
                  <li key={s.index}>
                    <strong>{s.titulo}</strong>: {s.motivoInaccesible || s.detalle}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              Última inspección de fuentes:{' '}
              <strong className="text-slate-700 dark:text-slate-200">
                {formatAuditDate(normalizedReport.ultimaComprobacionFuentesEn)}
              </strong>
            </span>
            <button
              type="button"
              onClick={onGoToSources}
              className="font-semibold text-violet-700 hover:underline dark:text-violet-400 cursor-pointer"
            >
              Ver sección completa de Fuentes
            </button>
          </div>

          <div className="space-y-4">
            {normalizedReport.fuentesAuditadas.map((src) => {
              const safeUrl = src.url && isSafeHttpUrl(src.url) ? src.url : undefined;
              const freshMeta = FRESHNESS_META[src.actualizacionEstado || 'desconocida'];
              return (
                <div
                  key={src.index}
                  className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#141624] space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`font-semibold ${
                            src.categoria === 'fuente_verificada'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {src.categoria === 'fuente_verificada'
                            ? 'Fuente verificada'
                            : 'Recomendación bibliográfica'}
                        </span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="font-medium text-violet-700 dark:text-violet-400">
                          {PRIORITY_LABELS[src.prioridadFuente]}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        {src.titulo}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {src.autorOFuente}
                        {src.sitioIdentificado ? ` · Sitio detectado: ${src.sitioIdentificado}` : ''}
                      </p>
                    </div>
                    {renderLinkBadge(src.estadoEnlace, src.httpStatus)}
                  </div>

                  {/* 5 real source inspection criteria */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
                    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-[#0F111C]">
                      <span className="block text-slate-400">Página existe</span>
                      <span
                        className={`font-semibold ${
                          src.paginaExiste
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {src.paginaExiste ? 'Sí' : 'No'}
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-[#0F111C]">
                      <span className="block text-slate-400">Accesible</span>
                      <span
                        className={`font-semibold ${
                          src.contenidoAccesible
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {src.contenidoAccesible ? 'Sí (texto)' : 'No legible'}
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-[#0F111C]">
                      <span className="block text-slate-400">Identificable</span>
                      <span
                        className={`font-semibold ${
                          src.fuenteIdentificable
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {src.fuenteIdentificable ? 'Sí' : 'No'}
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-[#0F111C]">
                      <span className="block text-slate-400">Respaldo</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {src.respaldoAfirmacion === 'respalda'
                          ? 'Respalda'
                          : src.respaldoAfirmacion === 'parcial'
                          ? 'Parcial'
                          : src.respaldoAfirmacion === 'contradice'
                          ? 'Contradice'
                          : src.respaldoAfirmacion === 'no_respalda'
                          ? 'No respalda'
                          : 'Sin evaluar'}
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-[#0F111C]">
                      <span className="block text-slate-400">Actualización</span>
                      <span className={`font-semibold ${freshMeta.className}`}>
                        {freshMeta.label}
                      </span>
                    </div>
                  </div>

                  {src.fechaPublicacionDetectada && (
                    <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <Calendar className="h-3.5 w-3.5" />
                      Fecha detectada en la fuente: {src.fechaPublicacionDetectada}
                    </p>
                  )}

                  {src.evidenciaExtracto && (
                    <blockquote className="rounded-xl border-l-4 border-violet-400 bg-violet-50/50 px-3.5 py-2.5 text-xs italic text-slate-700 dark:bg-violet-950/25 dark:text-slate-200">
                      «{src.evidenciaExtracto}»
                    </blockquote>
                  )}

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {src.motivoInaccesible || src.detalle}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400 dark:text-slate-500">
                    <span>Comprobada: {formatAuditDate(src.ultimaComprobacionEn)}</span>
                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-violet-700 hover:underline dark:text-violet-400"
                      >
                        Abrir enlace
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 4: Pedagogy */}
      {normalizedReport && activeTab === 'pedagogy' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <section className="md:col-span-2 rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#141624] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Alineación de objetivos con las lecciones
              </h3>
              <span
                className={`rounded-lg px-2.5 py-0.5 text-xs font-semibold ${
                  normalizedReport.pedagogia.alineacionObjetivosOk
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {normalizedReport.pedagogia.alineacionObjetivosOk
                  ? 'Alineados (IA)'
                  : 'Revisar alineación'}
              </span>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {normalizedReport.pedagogia.alineacionObjetivosResumen}
            </p>
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#141624] space-y-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Contenido repetido o solapado
            </h3>
            {normalizedReport.pedagogia.contenidoRepetido.length === 0 ? (
              <p className="text-xs text-emerald-700 dark:text-emerald-400">
                No se detectaron duplicidades significativas entre lecciones.
              </p>
            ) : (
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4">
                {normalizedReport.pedagogia.contenidoRepetido.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#141624] space-y-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Evaluaciones y respuestas justificadas
            </h3>
            {normalizedReport.pedagogia.evaluacionesProblemas.length === 0 ? (
              <p className="text-xs text-emerald-700 dark:text-emerald-400">
                Todas las preguntas revisadas tienen estructura válida y justificación.
              </p>
            ) : (
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4">
                {normalizedReport.pedagogia.evaluacionesProblemas.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#141624] space-y-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Revisión de ejercicios y soluciones
            </h3>
            {normalizedReport.pedagogia.ejerciciosYSoluciones.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sin observaciones específicas sobre ejercicios y demostraciones.
              </p>
            ) : (
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4">
                {normalizedReport.pedagogia.ejerciciosYSoluciones.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#141624] space-y-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Actividades con bajo valor práctico
            </h3>
            {normalizedReport.pedagogia.actividadesBajoValor.length === 0 ? (
              <p className="text-xs text-emerald-700 dark:text-emerald-400">
                Las actividades planteadas aportan práctica aplicada al proyecto.
              </p>
            ) : (
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4">
                {normalizedReport.pedagogia.actividadesBajoValor.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* Tab 5: Audit History & Comparison Diff */}
      {activeTab === 'history' && (
        <div className="space-y-6">
          {normalizedReport?.comparativaAnterior && (
            <section className="rounded-3xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#141624] space-y-5">
              <div className="space-y-1">
                <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                  <History className="h-4.5 w-4.5 text-violet-600 dark:text-violet-400" />
                  Comparativa frente a la auditoría anterior
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Anterior: {formatAuditDate(normalizedReport.comparativaAnterior.fechaAnterior)} ·
                  Actual: {formatAuditDate(normalizedReport.comparativaAnterior.fechaActual)}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#0F111C] space-y-2">
                  <p className="font-bold text-slate-700 dark:text-slate-200">
                    Errores anteriores ({normalizedReport.comparativaAnterior.erroresAnteriores.length})
                  </p>
                  <ul className="space-y-1 text-slate-600 dark:text-slate-400 list-disc pl-4">
                    {normalizedReport.comparativaAnterior.erroresAnteriores.slice(0, 6).map((e, i) => (
                      <li key={i}>{e.titulo}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/40 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20 space-y-2">
                  <p className="font-bold text-emerald-800 dark:text-emerald-300">
                    Errores corregidos ({normalizedReport.comparativaAnterior.erroresCorregidos.length})
                  </p>
                  {normalizedReport.comparativaAnterior.erroresCorregidos.length === 0 ? (
                    <p className="text-slate-500">Sin cambios cerrados aún.</p>
                  ) : (
                    <ul className="space-y-1 text-emerald-900 dark:text-emerald-200 list-disc pl-4">
                      {normalizedReport.comparativaAnterior.erroresCorregidos.map((e, i) => (
                        <li key={i}>{e.titulo}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="rounded-2xl border border-rose-200/70 bg-rose-50/40 p-4 dark:border-rose-900/50 dark:bg-rose-950/20 space-y-2">
                  <p className="font-bold text-rose-800 dark:text-rose-300">
                    Nuevos problemas ({normalizedReport.comparativaAnterior.nuevosProblemas.length})
                  </p>
                  {normalizedReport.comparativaAnterior.nuevosProblemas.length === 0 ? (
                    <p className="text-slate-500">No aparecieron nuevos problemas.</p>
                  ) : (
                    <ul className="space-y-1 text-rose-900 dark:text-rose-200 list-disc pl-4">
                      {normalizedReport.comparativaAnterior.nuevosProblemas.map((e, i) => (
                        <li key={i}>{e.titulo}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="rounded-2xl border border-amber-200/70 bg-amber-50/40 p-4 dark:border-amber-900/50 dark:bg-amber-950/20 space-y-2">
                  <p className="font-bold text-amber-900 dark:text-amber-300">
                    Cambios en fuentes ({normalizedReport.comparativaAnterior.cambiosFuentes.length})
                  </p>
                  {normalizedReport.comparativaAnterior.cambiosFuentes.length === 0 ? (
                    <p className="text-slate-500">Sin variaciones en las fuentes.</p>
                  ) : (
                    <ul className="space-y-1 text-amber-950 dark:text-amber-200 list-disc pl-4">
                      {normalizedReport.comparativaAnterior.cambiosFuentes.map((c, i) => (
                        <li key={i}>
                          <strong>{c.titulo}</strong> ({c.campo}): {c.anterior} → {c.actual}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>
          )}

          {history.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-white px-5 py-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-[#141624] dark:text-slate-400">
              Todavía no hay auditorías guardadas en el historial de este curso.
            </p>
          ) : (
            <section className="space-y-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Registro de auditorías ejecutadas ({history.length})
              </h3>
              {history.map((entry, idx) => (
                <div
                  key={entry.id}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-4 dark:border-slate-800 dark:bg-[#141624]"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-violet-700 dark:text-violet-400">
                        #{history.length - idx}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {getPublicationStateLabel(entry.estadoPublicacion)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {formatAuditDate(entry.ejecutadoEn)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                    <span className="text-rose-700 dark:text-rose-400 font-semibold">
                      {entry.criticos} críticos
                    </span>
                    <span className="text-amber-700 dark:text-amber-400">
                      {entry.advertencias} advertencias
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      {entry.enlacesRotos} rotos
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      {entry.afirmacionesVerificadas} verificadas
                    </span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {entry.puntuacionCalidad}/100
                    </span>
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>
      )}

      {/* Tab 6: Live Automated Verification Test Suite */}
      {activeTab === 'tests' && (
        <div className="space-y-5">
          <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#141624]">
            <div className="space-y-1">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                <FlaskConical className="h-4.5 w-4.5 text-violet-600 dark:text-violet-400" />
                Batería de pruebas automáticas del verificador
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
                Ejecuta 6 casos reales directamente sobre el motor de auditoría: afirmación
                verdadera, afirmación falsa, dato desactualizado, referencia inexistente, enlace
                roto y fuente que no respalda la afirmación.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRunTests}
              disabled={isRunningTests}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isRunningTests ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Ejecutando pruebas...
                </>
              ) : (
                <>
                  <FlaskConical className="h-3.5 w-3.5" />
                  Ejecutar pruebas automáticas
                </>
              )}
            </button>
          </section>

          {testSuite && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Resultado: {testSuite.aprobados} de {testSuite.total} casos detectados
                  correctamente
                </span>
                <span className="text-slate-400 dark:text-slate-500">
                  Ejecutado: {formatAuditDate(testSuite.ejecutadoEn)}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {testSuite.casos.map((tc) => (
                  <div
                    key={tc.id}
                    className={`rounded-2xl border p-5 space-y-2.5 ${
                      tc.aprobado
                        ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/60 dark:bg-emerald-950/20'
                        : 'border-rose-200 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        {tc.nombre}
                      </h4>
                      <span
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold shrink-0 ${
                          tc.aprobado
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                        }`}
                      >
                        {tc.aprobado ? 'Superada' : 'Fallida'}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-slate-600 dark:text-slate-300">
                      <strong>Entrada:</strong> {tc.entrada}
                    </p>
                    <p className="text-[11.5px] text-slate-600 dark:text-slate-300">
                      <strong>Esperado:</strong> {tc.resultadoEsperado}
                    </p>
                    <p className="text-[11.5px] text-slate-800 dark:text-slate-100">
                      <strong>Obtenido:</strong> {tc.resultadoObtenido}
                    </p>
                    <p className="text-[11px] italic text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                      Evidencia: {tc.evidencia}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

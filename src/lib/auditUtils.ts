import type {
  AuditClaimStatus,
  AuditComparisonDiff,
  AuditHistoryEntry,
  AuditHistoryIssueSnapshot,
  CourseAuditReport,
  NormalizedClaimStatus,
  PublicationGateState,
} from '../types/course';

/**
 * Validates that a dynamic URL uses strictly http: or https: before rendering in href.
 */
export function isSafeHttpUrl(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function formatAuditDate(iso?: string): string {
  if (!iso) return 'Sin comprobar';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Sin comprobar';
  return date.toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function normalizeClaimStatus(status?: AuditClaimStatus): NormalizedClaimStatus {
  if (status === 'verificada' || status === 'respaldada_externamente') {
    return 'verificada';
  }
  if (status === 'parcialmente_respaldada') {
    return 'parcialmente_respaldada';
  }
  if (status === 'contradicha' || status === 'cuestionada') {
    return 'contradicha';
  }
  if (status === 'verificada_manualmente') {
    return 'verificada';
  }
  return 'no_verificada';
}

export function getClaimStatusLabel(
  status?: AuditClaimStatus,
  revisadaPorHumano?: boolean
): string {
  const norm = normalizeClaimStatus(status);
  if (norm === 'verificada') {
    return revisadaPorHumano || status === 'verificada_manualmente'
      ? 'Verificada (revisión humana)'
      : 'Verificada';
  }
  if (norm === 'parcialmente_respaldada') return 'Parcialmente respaldada';
  if (norm === 'contradicha') return 'Contradicha';
  return 'No verificada';
}

export function getPublicationStateLabel(state?: PublicationGateState): string {
  switch (state) {
    case 'curso_aprobado_publicacion':
    case 'verificado_externamente':
      return 'Curso aprobado para publicación';
    case 'revision_humana_pendiente':
    case 'verificacion_externa_completada':
      return 'Revisión humana pendiente';
    case 'auditoria_automatica_completada':
    case 'revision_parcial':
      return 'Auditoría automática completada';
    case 'borrador_con_bloqueos':
    default:
      return 'Con bloqueos pendientes';
  }
}

function makeIssueKey(ubicacion: string, titulo: string): string {
  return `${ubicacion.trim().toLowerCase()}::${titulo.trim().toLowerCase()}`;
}

export function createAuditHistoryEntry(report: CourseAuditReport): AuditHistoryEntry {
  const issues: AuditHistoryIssueSnapshot[] = [
    ...report.erroresCriticos.map((i) => ({
      clave: makeIssueKey(i.ubicacion, i.titulo),
      area: i.area,
      severidad: 'critico' as const,
      ubicacion: i.ubicacion,
      titulo: i.titulo,
    })),
    ...report.advertencias.map((i) => ({
      clave: makeIssueKey(i.ubicacion, i.titulo),
      area: i.area,
      severidad: 'advertencia' as const,
      ubicacion: i.ubicacion,
      titulo: i.titulo,
    })),
  ];

  const fuentes = report.fuentesAuditadas.map((f) => ({
    titulo: f.titulo,
    url: f.url,
    estadoEnlace: f.estadoEnlace,
    paginaExiste: Boolean(f.paginaExiste),
    contenidoAccesible: Boolean(f.contenidoAccesible),
    actualizacionEstado: f.actualizacionEstado || 'desconocida',
    existenciaEstado: f.existenciaEstado,
  }));

  const normCounts = report.afirmaciones.reduce(
    (acc, a) => {
      const s = normalizeClaimStatus(a.estado);
      if (s === 'verificada') acc.verificadas += 1;
      else if (s === 'contradicha') acc.contradichas += 1;
      else acc.noVerificadas += 1;
      return acc;
    },
    { verificadas: 0, contradichas: 0, noVerificadas: 0 }
  );

  return {
    id: `audit-${Date.now()}`,
    ejecutadoEn: report.ejecutadoEn,
    estadoPublicacion: report.publicacion.estado,
    puntuacionCalidad: report.publicacion.puntuacionCalidad,
    criticos: report.erroresCriticos.length,
    advertencias: report.advertencias.length,
    afirmacionesNoVerificadas: normCounts.noVerificadas,
    afirmacionesContradichas: normCounts.contradichas,
    afirmacionesVerificadas: normCounts.verificadas,
    enlacesActivos: report.fuentesAuditadas.filter(
      (f) => f.estadoEnlace === 'activo' || f.estadoEnlace === 'redireccion'
    ).length,
    enlacesRotos: report.enlacesRotos.length,
    fuentesIdentificadas: report.fuentesAuditadas.filter((f) => f.fuenteIdentificable).length,
    issues,
    fuentes,
  };
}

export function compareAuditWithPrevious(
  current: CourseAuditReport,
  previous?: AuditHistoryEntry
): AuditComparisonDiff | undefined {
  if (!previous) return undefined;

  const currentIssues: AuditHistoryIssueSnapshot[] = [
    ...current.erroresCriticos.map((i) => ({
      clave: makeIssueKey(i.ubicacion, i.titulo),
      area: i.area,
      severidad: 'critico' as const,
      ubicacion: i.ubicacion,
      titulo: i.titulo,
    })),
    ...current.advertencias.map((i) => ({
      clave: makeIssueKey(i.ubicacion, i.titulo),
      area: i.area,
      severidad: 'advertencia' as const,
      ubicacion: i.ubicacion,
      titulo: i.titulo,
    })),
  ];

  const prevKeys = new Set(previous.issues.map((i) => i.clave));
  const currKeys = new Set(currentIssues.map((i) => i.clave));

  const erroresCorregidos = previous.issues.filter((i) => !currKeys.has(i.clave));
  const nuevosProblemas = currentIssues.filter((i) => !prevKeys.has(i.clave));

  const prevSourcesByTitle = new Map(
    previous.fuentes.map((f) => [f.titulo.trim().toLowerCase(), f])
  );
  const cambiosFuentes: AuditComparisonDiff['cambiosFuentes'] = [];

  for (const src of current.fuentesAuditadas) {
    const prev = prevSourcesByTitle.get(src.titulo.trim().toLowerCase());
    if (!prev) {
      cambiosFuentes.push({
        titulo: src.titulo,
        campo: 'Referencia',
        anterior: 'No presente',
        actual: 'Añadida en esta auditoría',
      });
      continue;
    }
    if (prev.estadoEnlace !== src.estadoEnlace) {
      cambiosFuentes.push({
        titulo: src.titulo,
        campo: 'Estado del enlace',
        anterior: prev.estadoEnlace,
        actual: src.estadoEnlace,
      });
    }
    if (prev.contenidoAccesible !== Boolean(src.contenidoAccesible)) {
      cambiosFuentes.push({
        titulo: src.titulo,
        campo: 'Contenido accesible',
        anterior: prev.contenidoAccesible ? 'Sí' : 'No',
        actual: src.contenidoAccesible ? 'Sí' : 'No',
      });
    }
    if (prev.actualizacionEstado !== (src.actualizacionEstado || 'desconocida')) {
      cambiosFuentes.push({
        titulo: src.titulo,
        campo: 'Actualización',
        anterior: prev.actualizacionEstado,
        actual: src.actualizacionEstado || 'desconocida',
      });
    }
  }

  for (const prevSrc of previous.fuentes) {
    const existsNow = current.fuentesAuditadas.some(
      (s) => s.titulo.trim().toLowerCase() === prevSrc.titulo.trim().toLowerCase()
    );
    if (!existsNow) {
      cambiosFuentes.push({
        titulo: prevSrc.titulo,
        campo: 'Referencia',
        anterior: 'Presente en auditoría previa',
        actual: 'Retirada del curso',
      });
    }
  }

  return {
    fechaAnterior: previous.ejecutadoEn,
    fechaActual: current.ejecutadoEn,
    erroresAnteriores: previous.issues,
    erroresCorregidos,
    nuevosProblemas,
    cambiosFuentes,
  };
}

/**
 * Deterministically recomputes counters and the 4 independent publication gates.
 * NEVER lets an automated AI audit self-certify accuracy or approve publication!
 */
export function recomputeAuditReportSummary(
  report: CourseAuditReport
): CourseAuditReport {
  const criticos = report.erroresCriticos.length;
  const advertencias = report.advertencias.length;
  const enlacesRotos = report.fuentesAuditadas.filter(
    (f) =>
      f.estadoEnlace === 'roto' ||
      f.estadoEnlace === 'error_conexion' ||
      f.estadoEnlace === 'no_permitido' ||
      (f.url && !f.paginaExiste)
  );
  const enlacesActivos = report.fuentesAuditadas.filter(
    (f) => (f.estadoEnlace === 'activo' || f.estadoEnlace === 'redireccion') && f.paginaExiste !== false
  ).length;
  const fuentesAccesibles = report.fuentesAuditadas.filter((f) => Boolean(f.contenidoAccesible)).length;
  const fuentesDesactualizadas = report.fuentesAuditadas.filter(
    (f) => f.actualizacionEstado === 'desactualizada'
  ).length;
  const fuentesVerificadasExternamente = report.fuentesAuditadas.filter(
    (f) => f.existenciaEstado === 'confirmada_externamente'
  ).length;

  let afirmacionesNoVerificadas = 0;
  let afirmacionesParciales = 0;
  let afirmacionesContradichas = 0;
  let afirmacionesVerificadas = 0;
  let importantesSinVerificar = 0;

  for (const a of report.afirmaciones) {
    const status = normalizeClaimStatus(a.estado);
    if (status === 'verificada') afirmacionesVerificadas += 1;
    else if (status === 'parcialmente_respaldada') afirmacionesParciales += 1;
    else if (status === 'contradicha') afirmacionesContradichas += 1;
    else afirmacionesNoVerificadas += 1;

    const isImportant =
      a.importancia === 'alta' || a.tipo === 'contradiccion' || a.tipo === 'posible_error';
    if (isImportant && status !== 'verificada') {
      importantesSinVerificar += 1;
    }
  }

  const auditoriaAutomaticaCompletada = Boolean(report.ejecutadoEn);

  // External verification gate requires real evidence, ZERO broken links,
  // ZERO contradicted claims, and ZERO important unverified claims.
  const tieneEvidenciaExternaReal =
    fuentesAccesibles > 0 ||
    report.afirmaciones.some(
      (a) =>
        a.origenEvidencia === 'pagina_real_extraida' ||
        a.origenEvidencia === 'busqueda_web_externa'
    );

  const verificacionExternaCompletada =
    criticos === 0 &&
    enlacesRotos.length === 0 &&
    afirmacionesContradichas === 0 &&
    importantesSinVerificar === 0 &&
    tieneEvidenciaExternaReal;

  const humanApprovedValid =
    Boolean(report.aprobacionHumana?.aprobada) &&
    criticos === 0 &&
    enlacesRotos.length === 0 &&
    afirmacionesContradichas === 0 &&
    verificacionExternaCompletada;

  const revisionHumanaPendiente = !humanApprovedValid;
  const cursoAprobadoPublicacion =
    auditoriaAutomaticaCompletada && verificacionExternaCompletada && humanApprovedValid;

  const motivosBloqueo: string[] = [];
  if (criticos > 0) {
    motivosBloqueo.push(
      `${criticos} ${criticos === 1 ? 'error crítico sin resolver' : 'errores críticos sin resolver'}.`
    );
  }
  if (afirmacionesContradichas > 0) {
    motivosBloqueo.push(
      `${afirmacionesContradichas} ${
        afirmacionesContradichas === 1
          ? 'afirmación contradicha por la evidencia'
          : 'afirmaciones contradichas por la evidencia'
      }.`
    );
  }
  if (enlacesRotos.length > 0) {
    motivosBloqueo.push(
      `${enlacesRotos.length} ${enlacesRotos.length === 1 ? 'enlace roto o inaccesible' : 'enlaces rotos o inaccesibles'}.`
    );
  }
  if (importantesSinVerificar > 0) {
    motivosBloqueo.push(
      `${importantesSinVerificar} ${
        importantesSinVerificar === 1
          ? 'afirmación importante sin respaldo externo verificado'
          : 'afirmaciones importantes sin respaldo externo verificado'
      }.`
    );
  }
  if (fuentesDesactualizadas > 0) {
    motivosBloqueo.push(
      `${fuentesDesactualizadas} ${
        fuentesDesactualizadas === 1 ? 'fuente detectada como desactualizada' : 'fuentes detectadas como desactualizadas'
      }.`
    );
  }
  if (!tieneEvidenciaExternaReal) {
    motivosBloqueo.push(
      'No se ha podido contrastar el contenido real de ninguna fuente externa accesible.'
    );
  }
  if (verificacionExternaCompletada && revisionHumanaPendiente) {
    motivosBloqueo.push(
      'Falta la aprobación explícita de revisión humana antes de publicar el curso.'
    );
  }

  let estado: PublicationGateState;
  if (cursoAprobadoPublicacion) {
    estado = 'curso_aprobado_publicacion';
  } else if (verificacionExternaCompletada && revisionHumanaPendiente) {
    estado = 'revision_humana_pendiente';
  } else if (criticos > 0 || enlacesRotos.length > 0 || afirmacionesContradichas > 0) {
    estado = 'borrador_con_bloqueos';
  } else {
    estado = 'auditoria_automatica_completada';
  }

  const penalty =
    criticos * 18 +
    afirmacionesContradichas * 15 +
    enlacesRotos.length * 12 +
    importantesSinVerificar * 6 +
    fuentesDesactualizadas * 5 +
    advertencias * 3;
  const puntuacionCalidad = Math.max(0, Math.min(100, 100 - penalty));

  return {
    ...report,
    aprobacionHumana: humanApprovedValid ? report.aprobacionHumana : undefined,
    enlacesRotos,
    publicacion: {
      estado,
      puedePublicarComoVerificado: cursoAprobadoPublicacion,
      auditoriaAutomaticaCompletada,
      verificacionExternaCompletada,
      revisionHumanaPendiente,
      cursoAprobadoPublicacion,
      motivosBloqueo,
      puntuacionCalidad,
    },
    contadores: {
      ...report.contadores,
      criticos,
      advertencias,
      afirmacionesPendientes: afirmacionesNoVerificadas + afirmacionesParciales,
      afirmacionesParciales,
      afirmacionesContradichas,
      afirmacionesRespaldadasExternamente: afirmacionesVerificadas,
      fuentesComprobadas: report.fuentesAuditadas.length,
      fuentesVerificadasExternamente,
      fuentesAccesibles,
      fuentesDesactualizadas,
      enlacesActivos,
      enlacesRotos: enlacesRotos.length,
      recomendaciones: report.recomendacionesMejora.length,
    },
  };
}

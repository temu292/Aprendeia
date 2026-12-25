export type StudentLevel = 'Principiante' | 'Intermedio' | 'Avanzado';

export type PreferredFormat =
  | 'Lecturas breves'
  | 'Lecturas + ejercicios'
  | 'Esquemas + problemas'
  | 'Mixto';

export type OptionLetter = 'A' | 'B' | 'C' | 'D';

export interface IntegrativeProject {
  titulo: string;
  descripcion: string;
  metaFinal?: string;
  origen: 'propuesto' | 'personalizado';
}

export type CourseModality = 'personal' | 'propio' | 'corporativo';
export type CoursePublicationStatus = 'borrador' | 'publicado' | 'archivado';
export type CourseAccessMode = 'privado' | 'enlace' | 'restringido';

export interface CourseStudioMeta {
  modalidad?: CourseModality;
  estado?: CoursePublicationStatus;
  acceso?: CourseAccessMode;
  organizacion?: string;
  alumnosAutorizados?: string[];
  publicadoId?: string;
  publicadoEn?: string;
  ultimaEdicionEn?: string;
}

export interface CourseRequest {
  tema: string;
  nivel: StudentLevel;
  perfil: string;
  objetivo: string;
  tiempoDisponible: string;
  formato: PreferredFormat;
  proyectoIntegrador?: string;
  modalidad?: CourseModality;
  organizacion?: string;
}

export interface QuizOption {
  letra: OptionLetter;
  texto: string;
}

export interface QuizQuestion {
  id: string;
  pregunta: string;
  opciones: QuizOption[];
  respuestaCorrecta: OptionLetter;
  explicacion: string;
}

export interface IdeaClaveBlock {
  titulo: string;
  contenido: string;
}

export interface EjemploAplicadoBlock {
  titulo: string;
  contexto: string;
  desarrollo: string;
}

export interface DemostracionBlock {
  titulo: string;
  pasos: string[];
  resultadoEsperado?: string;
}

export interface ActividadPracticaBlock {
  titulo: string;
  consigna: string;
  entregable: string;
  criteriosEvaluacion?: string[];
}

export interface RetoProyectoBlock {
  titulo: string;
  consigna: string;
  entregable: string;
  criteriosEvaluacion: string[];
}

export interface LessonBlocks {
  objetivosLeccion?: string[];
  ideaClave: IdeaClaveBlock;
  ejemploAplicado: EjemploAplicadoBlock;
  demostracionPasoAPaso?: DemostracionBlock;
  actividadPractica: ActividadPracticaBlock;
  retoProyecto?: RetoProyectoBlock;
  testRapido: QuizQuestion[];
}

export interface CourseLesson {
  id: string;
  codigo: string;
  titulo: string;
  duracionMinutos: number;
  bloques: LessonBlocks;
}

export interface CourseUnit {
  id: string;
  numero: number;
  titulo: string;
  resumen: string;
  lecciones: CourseLesson[];
}

export interface FinalProjectProposal {
  id: string;
  titulo: string;
  descripcion: string;
  pasosClave: string[];
  criterioExito: string;
}

export interface CourseReference {
  titulo: string;
  tipo: string;
  autorOFuente: string;
  descripcion: string;
  url?: string;
  verificada?: boolean;
  esFuentePrimaria?: boolean;
  estadoEnlace?: 'sin_enlace' | 'pendiente' | 'activo' | 'roto' | 'redireccion' | 'error_conexion' | 'no_permitido';
  httpStatus?: number;
  finalUrl?: string;
  ultimaComprobacionEn?: string;
  existenciaVerificadaExternamente?: boolean;
}

export interface GroundedWebSource {
  url: string;
  title?: string;
}

export type AuditSeverity = 'critico' | 'advertencia' | 'sugerencia';

export type VerificationMethod =
  | 'comprobacion_local_estructural'
  | 'analisis_automatico_ia'
  | 'comprobacion_externa_http'
  | 'inspeccion_contenido_fuente'
  | 'verificacion_web_externa'
  | 'verificacion_manual_usuario';

export type AuditClaimStatus =
  | 'verificada'
  | 'parcialmente_respaldada'
  | 'no_verificada'
  | 'contradicha'
  // Legacy Phase 1 values preserved for backwards compatibility with saved courses
  | 'pendiente_verificacion'
  | 'respaldada_externamente'
  | 'cuestionada'
  | 'verificada_manualmente';

export type NormalizedClaimStatus =
  | 'verificada'
  | 'parcialmente_respaldada'
  | 'no_verificada'
  | 'contradicha';

export interface AuditClaim {
  id: string;
  leccionCodigo: string;
  leccionTitulo: string;
  textoExacto: string;
  afirmacion: string;
  tipo: 'dato' | 'estadistica' | 'fecha' | 'hecho_tecnico' | 'contradiccion' | 'posible_error';
  importancia: 'alta' | 'media' | 'baja';
  estado: AuditClaimStatus;
  metodo: VerificationMethod;
  fuenteAsociadaTitulo?: string;
  fuenteAsociadaUrl?: string;
  evidenciaFragmento?: string;
  origenEvidencia?:
    | 'pagina_real_extraida'
    | 'busqueda_web_externa'
    | 'revision_manual'
    | 'sin_evidencia_externa';
  fechaConsulta?: string;
  motivo: string;
  sugerencia: string;
  notaVerificacionExterna?: string;
  ultimaComprobacionEn?: string;
  revisadaPorHumano?: boolean;
}

export type SourceFreshnessStatus =
  | 'actualizada'
  | 'posiblemente_desactualizada'
  | 'desactualizada'
  | 'desconocida';

export type SourceClaimSupport =
  | 'respalda'
  | 'parcial'
  | 'no_respalda'
  | 'contradice'
  | 'sin_evaluar';

export interface SourceAuditEntry {
  index: number;
  titulo: string;
  autorOFuente: string;
  tipo: string;
  categoria: 'fuente_verificada' | 'recomendacion_bibliografica';
  prioridadFuente: 'oficial_primaria' | 'secundaria' | 'complementaria';
  url?: string;
  estadoEnlace:
    | 'sin_enlace'
    | 'activo'
    | 'roto'
    | 'redireccion'
    | 'error_conexion'
    | 'no_permitido'
    | 'sin_comprobar';
  httpStatus?: number;
  finalUrl?: string;
  // Phase 2 deep source checks
  paginaExiste: boolean;
  contenidoAccesible: boolean;
  motivoInaccesible?: string;
  fuenteIdentificable: boolean;
  sitioIdentificado?: string;
  autorDetectado?: string;
  tituloPagina?: string;
  respaldoAfirmacion: SourceClaimSupport;
  evidenciaExtracto?: string;
  actualizacionEstado: SourceFreshnessStatus;
  fechaPublicacionDetectada?: string;
  existenciaEstado:
    | 'confirmada_externamente'
    | 'no_verificada_externamente'
    | 'requiere_revision';
  metodoExistencia: VerificationMethod;
  detalle: string;
  ultimaComprobacionEn: string;
  evidenciaWebUrl?: string;
}

export interface AuditIssue {
  id: string;
  area: 'contenido' | 'fuentes' | 'pedagogia';
  severidad: AuditSeverity;
  ubicacion: string;
  titulo: string;
  descripcion: string;
  recomendacion: string;
  metodo: VerificationMethod;
}

export interface PedagogicalCheckResult {
  alineacionObjetivosResumen: string;
  alineacionObjetivosOk: boolean;
  contenidoRepetido: string[];
  ejerciciosYSoluciones: string[];
  evaluacionesJustificadasOk: boolean;
  evaluacionesProblemas: string[];
  actividadesBajoValor: string[];
}

export type PublicationGateState =
  | 'borrador_con_bloqueos'
  | 'auditoria_automatica_completada'
  | 'verificacion_externa_completada'
  | 'revision_humana_pendiente'
  | 'curso_aprobado_publicacion'
  // Legacy Phase 1 compatibility
  | 'revision_parcial'
  | 'verificado_externamente';

export interface HumanApprovalRecord {
  aprobada: boolean;
  aprobadaEn: string;
  responsable?: string;
  nota?: string;
}

export interface PublicationReadiness {
  estado: PublicationGateState;
  puedePublicarComoVerificado: boolean;
  // Phase 2 independent 4-gate tracking
  auditoriaAutomaticaCompletada: boolean;
  verificacionExternaCompletada: boolean;
  revisionHumanaPendiente: boolean;
  cursoAprobadoPublicacion: boolean;
  motivosBloqueo: string[];
  puntuacionCalidad: number;
}

export interface AuditHistoryIssueSnapshot {
  clave: string;
  area: 'contenido' | 'fuentes' | 'pedagogia';
  severidad: AuditSeverity;
  ubicacion: string;
  titulo: string;
}

export interface AuditHistorySourceSnapshot {
  titulo: string;
  url?: string;
  estadoEnlace: SourceAuditEntry['estadoEnlace'];
  paginaExiste: boolean;
  contenidoAccesible: boolean;
  actualizacionEstado: SourceFreshnessStatus;
  existenciaEstado: SourceAuditEntry['existenciaEstado'];
}

export interface AuditHistoryEntry {
  id: string;
  ejecutadoEn: string;
  estadoPublicacion: PublicationGateState;
  puntuacionCalidad: number;
  criticos: number;
  advertencias: number;
  afirmacionesNoVerificadas: number;
  afirmacionesContradichas: number;
  afirmacionesVerificadas: number;
  enlacesActivos: number;
  enlacesRotos: number;
  fuentesIdentificadas: number;
  issues: AuditHistoryIssueSnapshot[];
  fuentes: AuditHistorySourceSnapshot[];
}

export interface AuditComparisonDiff {
  fechaAnterior: string;
  fechaActual: string;
  erroresAnteriores: AuditHistoryIssueSnapshot[];
  erroresCorregidos: AuditHistoryIssueSnapshot[];
  nuevosProblemas: AuditHistoryIssueSnapshot[];
  cambiosFuentes: Array<{
    titulo: string;
    campo: string;
    anterior: string;
    actual: string;
  }>;
}

export interface AuditTestCaseResult {
  id: string;
  categoria:
    | 'afirmacion_verdadera'
    | 'afirmacion_falsa'
    | 'dato_desactualizado'
    | 'referencia_inexistente'
    | 'enlace_roto'
    | 'fuente_no_respalda';
  nombre: string;
  entrada: string;
  resultadoEsperado: string;
  resultadoObtenido: string;
  evidencia: string;
  aprobado: boolean;
}

export interface AuditTestSuiteResult {
  ejecutadoEn: string;
  total: number;
  aprobados: number;
  fallidos: number;
  casos: AuditTestCaseResult[];
}

export interface CourseAuditReport {
  ejecutadoEn: string;
  ultimaComprobacionFuentesEn?: string;
  verificacionWebDisponible: boolean;
  notaVerificacionWeb?: string;
  resumenEjecutivo: string;
  publicacion: PublicationReadiness;
  aprobacionHumana?: HumanApprovalRecord;
  comparativaAnterior?: AuditComparisonDiff;
  erroresCriticos: AuditIssue[];
  advertencias: AuditIssue[];
  recomendacionesMejora: string[];
  afirmaciones: AuditClaim[];
  fuentesAuditadas: SourceAuditEntry[];
  enlacesRotos: SourceAuditEntry[];
  pedagogia: PedagogicalCheckResult;
  contadores: {
    leccionesAnalizadas: number;
    criticos: number;
    advertencias: number;
    afirmacionesPendientes: number;
    afirmacionesParciales?: number;
    afirmacionesContradichas?: number;
    afirmacionesRespaldadasExternamente: number;
    fuentesComprobadas: number;
    fuentesVerificadasExternamente: number;
    fuentesAccesibles?: number;
    fuentesDesactualizadas?: number;
    enlacesActivos: number;
    enlacesRotos: number;
    recomendaciones: number;
  };
}

export interface CriterionEvaluation {
  criterio: string;
  cumplido: boolean;
  puntuacion: number;
  comentario: string;
}

export interface SubmissionEvaluation {
  aprobado: boolean;
  puntuacion: number;
  resumen: string;
  criterios: CriterionEvaluation[];
  erroresDetectados: string[];
  mejorasSugeridas: string[];
  evaluadoEn: string;
}

export interface ActivitySubmission {
  id: string;
  lessonId: string;
  lessonCode: string;
  lessonTitle: string;
  unitNumber: number;
  unitTitle: string;
  kind: 'actividad' | 'reto';
  tituloBloque: string;
  textoEntregado: string;
  entregadoEn: string;
  evaluacion: SubmissionEvaluation;
}

export interface TutorMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface FinalPresentation {
  tituloPresentacion: string;
  resumenEjecutivo: string;
  problemaYObjetivo: string;
  solucionDesarrollada: string;
  hitosCompletados: string[];
  aprendizajesClave: string[];
  evaluacionFinal: {
    puntuacionGlobal: number;
    valoracion: string;
    fortalezas: string[];
    siguientesPasos: string[];
  };
  generadaEn: string;
}

export interface GeneratedCourse {
  titulo: string;
  subtitulo: string;
  descripcion: string;
  nivel: string;
  duracionEstimada: string;
  perfilObjetivo: string;
  formatoPreferido: string;
  proyectoIntegrador?: IntegrativeProject;
  objetivosAprendizaje: string[];
  unidades: CourseUnit[];
  evaluacionFinal: QuizQuestion[];
  proyectosFinales: FinalProjectProposal[];
  fuentes: CourseReference[];
  fuentesWeb?: GroundedWebSource[];
  busquedaWebActiva?: boolean;
  notaBusquedaWeb?: string;
  auditoria?: CourseAuditReport;
  historialAuditoria?: AuditHistoryEntry[];
  ultimaAuditoriaEn?: string;
  creadoEn?: string;
  estudio?: CourseStudioMeta;
}

export type BlockKey =
  | 'ideaClave'
  | 'ejemploAplicado'
  | 'demostracionPasoAPaso'
  | 'actividadPractica'
  | 'retoProyecto'
  | 'testRapido';

export type ClassroomSectionState =
  | { type: 'overview' }
  | { type: 'lesson'; lessonId: string }
  | { type: 'portfolio' }
  | { type: 'exam' }
  | { type: 'projects' }
  | { type: 'audit' }
  | { type: 'sources' }
  | { type: 'exports' };

export interface CourseProgressState {
  completedLessons: string[];
  viewedBlocks: Record<string, BlockKey[]>;
  activityNotes: Record<string, string>;
  challengeNotes: Record<string, string>;
  submissions: Record<string, ActivitySubmission>; // key: `${lessonId}:actividad` | `${lessonId}:reto`
  tutorMessages: Record<string, TutorMessage[]>;
  lessonQuizAnswers: Record<string, Record<string, OptionLetter>>;
  lessonQuizChecked: Record<string, boolean>;
  finalExamAnswers: Record<string, OptionLetter>;
  finalExamChecked: boolean;
  finalPresentation?: FinalPresentation;
  lastSection?: ClassroomSectionState;
}

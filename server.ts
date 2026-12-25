import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  COURSE_AUDITOR_PROMPT,
  COURSE_BUILDER_PROMPT,
  EVALUATOR_SYSTEM_PROMPT,
  PRESENTATION_SYSTEM_PROMPT,
  TUTOR_SYSTEM_PROMPT,
} from './src/lib/coursePrompt.ts';
import {
  auditResponseSchema,
  buildAuditDigestForPrompt,
  checkCourseSources,
  inspectExternalSourceSafely,
  mergeAuditResults,
  runStructuralCourseChecks,
  verifyClaimAgainstPageText,
} from './serverAudit.ts';
import { runBuiltInAuditVerificationSuite } from './serverAuditTests.ts';
import {
  attachOptionalAuth,
  requireAdmin,
  requireAuth,
  type AuthenticatedRequest,
} from './serverAuth.ts';
import {
  getEffectivePlanConfig,
  getServerPlans,
  getUserPlanAssignments,
  setAuthoritativeUserPlan,
  updateServerPlan,
} from './serverPlans.ts';
import {
  checkMonthlyQuota,
  extractGeminiUsage,
  getAdminMetricsSnapshot,
  getCurrentMonthKey,
  getUserMonthlyCounters,
  recordServerError,
  recordUsageLog,
  updateCostRates,
  type MeteredFeature,
} from './serverUsageMeter.ts';
import {
  getBillingAdapter,
  getBillingStatusInfo,
  getServerBillingOverview,
  getUserServerBilling,
  hasProcessedWebhookEvent,
  markWebhookEventProcessed,
  recordServerBillingEvent,
} from './serverBillingAdapter.ts';
import type { PlanConfig, PlanId } from './src/types/saas.ts';
import type {
  AuditHistoryEntry,
  CourseModality,
  CourseReference,
  GeneratedCourse,
} from './src/types/course.ts';
import { generateCourseExport } from './shared/courseExporter.ts';
import {
  checkExportPermission,
  normalizeExportFormat,
  sanitizeAllowedEmails,
} from './shared/exportPermissions.ts';
import {
  deletePublishedCourseLocal,
  getPublishedCourseDetailLocal,
  getPublishedCourseRawLocal,
  listOwnerPublishedCoursesLocal,
  listSharedCoursesLocal,
  listUserExportLogsLocal,
  recordExportLogLocal,
  updatePublishedCourseAccessLocal,
  upsertPublishedCourseLocal,
  type StudioAccess,
  type StudioStatus,
} from './serverCourseStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
    retryOptions: { attempts: 1 },
    timeout: 240_000,
  },
});

// Evita perder ~30s en cada solicitud cuando la cuota de la herramienta google_search está agotada en el plan actual.
const SEARCH_COOLDOWN_MS = 10 * 60 * 1000;
let searchQuotaCooldownUntil = 0;

const quizQuestionSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    pregunta: { type: 'string' },
    opciones: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          letra: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
          texto: { type: 'string' },
        },
        required: ['letra', 'texto'],
      },
    },
    respuestaCorrecta: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
    explicacion: { type: 'string' },
  },
  required: ['id', 'pregunta', 'opciones', 'respuestaCorrecta', 'explicacion'],
};

const courseResponseSchema = {
  type: 'object',
  properties: {
    titulo: { type: 'string' },
    subtitulo: { type: 'string' },
    descripcion: { type: 'string' },
    nivel: { type: 'string' },
    duracionEstimada: { type: 'string' },
    perfilObjetivo: { type: 'string' },
    formatoPreferido: { type: 'string' },
    proyectoIntegrador: {
      type: 'object',
      properties: {
        titulo: { type: 'string' },
        descripcion: { type: 'string' },
        metaFinal: { type: 'string' },
        origen: { type: 'string', enum: ['propuesto', 'personalizado'] },
      },
      required: ['titulo', 'descripcion', 'origen'],
    },
    objetivosAprendizaje: { type: 'array', items: { type: 'string' } },
    unidades: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          numero: { type: 'integer' },
          titulo: { type: 'string' },
          resumen: { type: 'string' },
          lecciones: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                codigo: { type: 'string' },
                titulo: { type: 'string' },
                duracionMinutos: { type: 'integer' },
                bloques: {
                  type: 'object',
                  properties: {
                    objetivosLeccion: { type: 'array', items: { type: 'string' } },
                    ideaClave: {
                      type: 'object',
                      properties: {
                        titulo: { type: 'string' },
                        contenido: { type: 'string' },
                      },
                      required: ['titulo', 'contenido'],
                    },
                    ejemploAplicado: {
                      type: 'object',
                      properties: {
                        titulo: { type: 'string' },
                        contexto: { type: 'string' },
                        desarrollo: { type: 'string' },
                      },
                      required: ['titulo', 'contexto', 'desarrollo'],
                    },
                    demostracionPasoAPaso: {
                      type: 'object',
                      properties: {
                        titulo: { type: 'string' },
                        pasos: { type: 'array', items: { type: 'string' } },
                        resultadoEsperado: { type: 'string' },
                      },
                      required: ['titulo', 'pasos'],
                    },
                    actividadPractica: {
                      type: 'object',
                      properties: {
                        titulo: { type: 'string' },
                        consigna: { type: 'string' },
                        entregable: { type: 'string' },
                        criteriosEvaluacion: { type: 'array', items: { type: 'string' } },
                      },
                      required: ['titulo', 'consigna', 'entregable'],
                    },
                    retoProyecto: {
                      type: 'object',
                      properties: {
                        titulo: { type: 'string' },
                        consigna: { type: 'string' },
                        entregable: { type: 'string' },
                        criteriosEvaluacion: { type: 'array', items: { type: 'string' } },
                      },
                      required: ['titulo', 'consigna', 'entregable', 'criteriosEvaluacion'],
                    },
                    testRapido: {
                      type: 'array',
                      items: quizQuestionSchema,
                    },
                  },
                  required: [
                    'objetivosLeccion',
                    'ideaClave',
                    'ejemploAplicado',
                    'demostracionPasoAPaso',
                    'actividadPractica',
                    'retoProyecto',
                    'testRapido',
                  ],
                },
              },
              required: ['id', 'codigo', 'titulo', 'duracionMinutos', 'bloques'],
            },
          },
        },
        required: ['id', 'numero', 'titulo', 'resumen', 'lecciones'],
      },
    },
    evaluacionFinal: {
      type: 'array',
      items: quizQuestionSchema,
    },
    proyectosFinales: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          titulo: { type: 'string' },
          descripcion: { type: 'string' },
          pasosClave: { type: 'array', items: { type: 'string' } },
          criterioExito: { type: 'string' },
        },
        required: ['id', 'titulo', 'descripcion', 'pasosClave', 'criterioExito'],
      },
    },
    fuentes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          titulo: { type: 'string' },
          tipo: { type: 'string' },
          autorOFuente: { type: 'string' },
          descripcion: { type: 'string' },
          url: { type: 'string' },
        },
        required: ['titulo', 'tipo', 'autorOFuente', 'descripcion'],
      },
    },
  },
  required: [
    'titulo',
    'subtitulo',
    'descripcion',
    'nivel',
    'duracionEstimada',
    'perfilObjetivo',
    'formatoPreferido',
    'proyectoIntegrador',
    'objetivosAprendizaje',
    'unidades',
    'evaluacionFinal',
    'proyectosFinales',
    'fuentes',
  ],
};

const evaluationResponseSchema = {
  type: 'object',
  properties: {
    aprobado: { type: 'boolean' },
    puntuacion: { type: 'integer' },
    resumen: { type: 'string' },
    criterios: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          criterio: { type: 'string' },
          cumplido: { type: 'boolean' },
          puntuacion: { type: 'integer' },
          comentario: { type: 'string' },
        },
        required: ['criterio', 'cumplido', 'puntuacion', 'comentario'],
      },
    },
    erroresDetectados: { type: 'array', items: { type: 'string' } },
    mejorasSugeridas: { type: 'array', items: { type: 'string' } },
  },
  required: ['aprobado', 'puntuacion', 'resumen', 'criterios', 'erroresDetectados', 'mejorasSugeridas'],
};

const presentationResponseSchema = {
  type: 'object',
  properties: {
    tituloPresentacion: { type: 'string' },
    resumenEjecutivo: { type: 'string' },
    problemaYObjetivo: { type: 'string' },
    solucionDesarrollada: { type: 'string' },
    hitosCompletados: { type: 'array', items: { type: 'string' } },
    aprendizajesClave: { type: 'array', items: { type: 'string' } },
    evaluacionFinal: {
      type: 'object',
      properties: {
        puntuacionGlobal: { type: 'integer' },
        valoracion: { type: 'string' },
        fortalezas: { type: 'array', items: { type: 'string' } },
        siguientesPasos: { type: 'array', items: { type: 'string' } },
      },
      required: ['puntuacionGlobal', 'valoracion', 'fortalezas', 'siguientesPasos'],
    },
  },
  required: [
    'tituloPresentacion',
    'resumenEjecutivo',
    'problemaYObjetivo',
    'solucionDesarrollada',
    'hitosCompletados',
    'aprendizajesClave',
    'evaluacionFinal',
  ],
};

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function extractFullOutputText(interaction: any): string {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim().length > 0) {
    return interaction.output_text.trim();
  }
  let combined = '';
  for (const step of interaction?.steps ?? []) {
    if (step?.type === 'model_output') {
      for (const block of step?.content ?? []) {
        if (block?.type === 'text' && typeof block?.text === 'string') {
          combined += block.text;
        }
      }
    }
  }
  return combined.trim();
}

function extractGroundedSources(interaction: any): Array<{ url: string; title?: string }> {
  const byUrl = new Map<string, { url: string; title?: string }>();
  for (const step of interaction?.steps ?? []) {
    if (step?.type === 'model_output') {
      for (const block of step?.content ?? []) {
        if (block?.type === 'text') {
          for (const ann of block?.annotations ?? []) {
            if (ann?.type === 'url_citation' && typeof ann?.url === 'string' && ann.url.startsWith('http')) {
              if (!byUrl.has(ann.url)) {
                byUrl.set(ann.url, {
                  url: ann.url,
                  title: typeof ann.title === 'string' ? ann.title : undefined,
                });
              }
            }
          }
        }
      }
    }
  }
  return Array.from(byUrl.values());
}

function parseJsonFromText(rawText: string): any {
  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```json\s*([\s\S]*?)\s*```/i) || trimmed.match(/```([\s\S]*?)```/);
    if (fenced && fenced[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const startIdx = trimmed.indexOf('{');
    const endIdx = trimmed.lastIndexOf('}');
    if (startIdx !== -1 && endIdx > startIdx) {
      return JSON.parse(trimmed.slice(startIdx, endIdx + 1));
    }
    throw new Error('No se pudo interpretar el JSON devuelto.');
  }
}

function isValidCourseShape(course: any): course is GeneratedCourse {
  return Boolean(
    course &&
      typeof course === 'object' &&
      typeof course.titulo === 'string' &&
      Array.isArray(course.unidades) &&
      course.unidades.length > 0 &&
      Array.isArray(course.evaluacionFinal)
  );
}

function getHttpStatus(err: any): number {
  const status = err?.status ?? err?.statusCode ?? err?.code;
  if (typeof status === 'number' && status >= 400 && status < 600) return status;
  const msg = String(err?.message || '').toUpperCase();
  if (msg.includes('API_KEY_INVALID') || msg.includes('INVALID_ARGUMENT')) return 400;
  if (msg.includes('PERMISSION_DENIED')) return 403;
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) return 429;
  return 500;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientError(err: any): boolean {
  const status = getHttpStatus(err);
  if (status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = String(err?.message || '').toLowerCase();
  if (msg.includes('timeout') || msg.includes('timed out') || msg.includes('abort')) {
    return false;
  }
  return (
    msg.includes('econnreset') ||
    msg.includes('enotfound') ||
    msg.includes('fetch failed') ||
    msg.includes('socket hang up')
  );
}

async function runWithControlledRetries<T>(
  operation: () => Promise<T>,
  label: string,
  maxRetries = 1
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err: any) {
      const canRetry = attempt < maxRetries && isTransientError(err);
      if (!canRetry) {
        throw err;
      }
      attempt += 1;
      const delayMs = 2000 * attempt;
      console.warn(
        `[ProfesorIA] Reintento controlado ${attempt}/${maxRetries} en "${label}" tras ${delayMs}ms (status=${getHttpStatus(err)})`
      );
      await sleep(delayMs);
    }
  }
}

function buildFriendlyApiError(err: any, actionLabel: string): { status: number; code: string; error: string } {
  const status = getHttpStatus(err);
  const rawMsg = String(err?.message || '');
  const upperMsg = rawMsg.toUpperCase();

  if (status === 403 || upperMsg.includes('API_KEY_INVALID') || upperMsg.includes('PERMISSION_DENIED')) {
    return {
      status,
      code: 'API_KEY_INVALID',
      error: 'La clave de API (GEMINI_API_KEY) no es válida o no tiene permisos. Revísala en Settings > Secrets.',
    };
  }
  if (status === 429) {
    return {
      status,
      code: 'QUOTA_EXCEEDED',
      error:
        'Se ha alcanzado el límite de solicitudes de tu clave de API de Gemini. Espera un minuto o revisa tu cuota en Settings > Secrets.',
    };
  }
  if (status === 408 || upperMsg.includes('TIMEOUT') || upperMsg.includes('ABORT')) {
    return {
      status: 408,
      code: 'TIMEOUT',
      error: `La solicitud para ${actionLabel} tardó demasiado en responder. Inténtalo de nuevo.`,
    };
  }
  if (rawMsg.includes('JSON')) {
    return {
      status: 502,
      code: 'JSON_PARSE_ERROR',
      error: `Hubo un problema al interpretar la respuesta al ${actionLabel}. Vuelve a intentarlo.`,
    };
  }
  if (status >= 500) {
    return {
      status,
      code: 'UPSTREAM_ERROR',
      error: 'El servicio está temporalmente saturado. Inténtalo de nuevo en unos segundos.',
    };
  }
  return {
    status,
    code: 'SERVER_ERROR',
    error: `No se pudo completar la acción (${actionLabel}). Inténtalo de nuevo.`,
  };
}

const app = express();
app.use(
  express.json({
    limit: '2mb',
    verify: (req: any, _res, buf) => {
      if (req.originalUrl?.startsWith('/api/billing/webhook/')) {
        req.rawBody = buf.toString('utf8');
      }
    },
  })
);
app.use(attachOptionalAuth);

function enforcePlanQuota(
  req: AuthenticatedRequest,
  res: express.Response,
  feature: MeteredFeature,
  endpoint: string
): { uid: string; email: string; plan: PlanConfig; startedAt: number } | null {
  const user = req.authUser;
  if (!user) {
    res.status(401).json({
      code: 'AUTH_REQUIRED',
      error: 'Inicia sesión para utilizar esta función de ProfesorIA.',
    });
    return null;
  }

  const plan = getEffectivePlanConfig(user.uid, user.isAdmin);
  // Admins bypass hard plan caps so they can test and audit freely
  if (!user.isAdmin) {
    if (feature === 'cursos' && !plan.caracteristicas.cursosPersonalizados) {
      recordUsageLog({
        uid: user.uid,
        email: user.email,
        planId: plan.id,
        endpoint,
        model: 'gemini-helium',
        inputTokens: 0,
        outputTokens: 0,
        tokenSource: 'estimated',
        status: 'blocked_quota',
        durationMs: 0,
      });
      res.status(403).json({
        code: 'PLAN_UPGRADE_REQUIRED',
        error: `Tu plan ${plan.nombre} solo incluye cursos de demostración. Actualiza a PREMIUM o PRO para crear cursos personalizados.`,
      });
      return null;
    }
    if (feature === 'auditorias' && !plan.caracteristicas.auditoriaCursos) {
      recordUsageLog({
        uid: user.uid,
        email: user.email,
        planId: plan.id,
        endpoint,
        model: 'gemini-helium',
        inputTokens: 0,
        outputTokens: 0,
        tokenSource: 'estimated',
        status: 'blocked_quota',
        durationMs: 0,
      });
      res.status(403).json({
        code: 'PLAN_UPGRADE_REQUIRED',
        error: `La auditoría completa de cursos está disponible a partir del plan PREMIUM.`,
      });
      return null;
    }
    const quota = checkMonthlyQuota({ uid: user.uid, plan, feature });
    if (!quota.allowed) {
      recordUsageLog({
        uid: user.uid,
        email: user.email,
        planId: plan.id,
        endpoint,
        model: 'gemini-helium',
        inputTokens: 0,
        outputTokens: 0,
        tokenSource: 'estimated',
        status: 'blocked_quota',
        durationMs: 0,
      });
      res.status(403).json({
        code: 'PLAN_QUOTA_EXCEEDED',
        error: quota.reason || 'Has alcanzado el límite mensual de tu plan.',
      });
      return null;
    }
  }

  return { uid: user.uid, email: user.email, plan, startedAt: Date.now() };
}

// 1. Generar curso completo basado en proyecto integrador
app.post('/api/courses/generate', async (req: AuthenticatedRequest, res) => {
  req.setTimeout(300_000);
  res.setTimeout(300_000);

  const meterCtx = enforcePlanQuota(req, res, 'cursos', '/api/courses/generate');
  if (!meterCtx) return;

  const tema = sanitizeString(req.body?.tema, 200);
  const nivel = sanitizeString(req.body?.nivel, 40);
  const perfil = sanitizeString(req.body?.perfil, 200);
  const objetivo = sanitizeString(req.body?.objetivo, 260);
  const tiempoDisponible = sanitizeString(req.body?.tiempoDisponible, 160);
  const formato = sanitizeString(req.body?.formato, 80);
  const proyectoIntegrador = sanitizeString(req.body?.proyectoIntegrador, 320);
  const rawModalidad = sanitizeString(req.body?.modalidad, 30);
  const modalidad: CourseModality =
    rawModalidad === 'propio' || rawModalidad === 'corporativo' ? rawModalidad : 'personal';
  const organizacion = sanitizeString(req.body?.organizacion, 120);

  if (!tema || !nivel || !perfil || !objetivo || !tiempoDisponible || !formato) {
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'Por favor, completa todos los campos del formulario antes de diseñar el curso.',
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({
      code: 'MISSING_API_KEY',
      error: 'Falta configurar GEMINI_API_KEY en el servidor. Revísala en Settings > Secrets.',
    });
    return;
  }

  const projectLine = proyectoIntegrador
    ? `Proyecto integrador elegido por el alumno (origen: "personalizado"): ${proyectoIntegrador}`
    : 'Proyecto integrador: No especificado por el alumno. Propón tú un proyecto realista, concreto y motivador conectado con el objetivo (origen: "propuesto").';

  const modalityLine =
    modalidad === 'corporativo'
      ? `Enfoque del curso: Formación corporativa para empleados y equipos${organizacion ? ` de "${organizacion}"` : ''}. Orienta ejemplos, actividades y entregables a situaciones laborales reales, procedimientos internos y métricas de desempeño en equipo.`
      : modalidad === 'propio'
      ? `Enfoque del curso: Formación estructurada para enseñar los conocimientos propios del creador a sus alumnos${organizacion ? ` (marca/autor: "${organizacion}")` : ''}. Redacta las explicaciones con voz docente clara y estructura transferible a aula o comunidad.`
      : 'Enfoque del curso: Aprendizaje personal práctico.';

  const userPrompt = [
    'Diseña ahora un curso completo de aprendizaje práctico basado en proyectos siguiendo exactamente todas las instrucciones pedagógicas y de estructura JSON.',
    `Tema del curso: ${tema}`,
    `Nivel del alumno: ${nivel}`,
    `Perfil del alumno: ${perfil}`,
    `Objetivo principal: ${objetivo}`,
    `Tiempo disponible: ${tiempoDisponible}`,
    `Formato preferido: ${formato}`,
    modalityLine,
    projectLine,
    '',
    'Recuerda:',
    '- Redacción ágil, clara y directa: evita el relleno y prioriza explicaciones breves pero rigurosas.',
    '- Incluye exactamente 6 unidades con 3 lecciones por unidad.',
    '- Cada lección debe incluir: objetivosLeccion (2-3), ideaClave (4-5 frases), ejemploAplicado, demostracionPasoAPaso (3-4 pasos + resultadoEsperado), actividadPractica (con 3 criteriosEvaluacion), retoProyecto (aplicado al proyecto integrador, con 3 criteriosEvaluacion) y testRapido (3 preguntas A-D con explicación de 1 frase).',
    '- Incluye 8 preguntas en evaluacionFinal, 2 proyectosFinales y 6 fuentes bibliográficas reales.',
    '- NO inventes URLs ni enlaces. Si no has verificado un enlace en vivo, deja "url" vacío ("").',
    '- Idioma obligatorio: español de España.',
  ].join('\n');

  const callWithoutSearch = async () =>
    runWithControlledRetries(
      () =>
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: COURSE_BUILDER_PROMPT,
          input: userPrompt,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: courseResponseSchema,
          },
          store: false,
        }),
      'gemini-helium-sin-search',
      1
    );

  try {
    let interaction: any;
    let busquedaWebActiva = false;
    let notaBusquedaWeb: string | undefined;

    const searchInCooldown = Date.now() < searchQuotaCooldownUntil;

    if (searchInCooldown) {
      notaBusquedaWeb =
        'La búsqueda web en vivo no está disponible por límite de cuota en tu plan actual. Las referencias listadas son recomendaciones bibliográficas del temario sin enlaces verificados automáticamente.';
      interaction = await callWithoutSearch();
    } else {
      try {
        interaction = await runWithControlledRetries(
          () =>
            ai.interactions.create({
              model: 'gemini-helium',
              system_instruction: COURSE_BUILDER_PROMPT,
              input: userPrompt,
              tools: [{ type: 'google_search' }],
              generation_config: { thinking_level: 'low' },
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: courseResponseSchema,
              },
              store: false,
            }),
          'google_search+schema',
          0
        );
        busquedaWebActiva = true;
      } catch (firstErr: any) {
        const status = getHttpStatus(firstErr);
        const errMsg = String(firstErr?.message || '').toLowerCase();

        const isSearchQuotaError =
          status === 429 &&
          (errMsg.includes('quota') || errMsg.includes('rate') || errMsg.includes('429'));
        const isSchemaOrToolConflict =
          status === 400 &&
          (errMsg.includes('response_format') ||
            errMsg.includes('schema') ||
            errMsg.includes('json') ||
            errMsg.includes('tool'));

        if (isSearchQuotaError) {
          searchQuotaCooldownUntil = Date.now() + SEARCH_COOLDOWN_MS;
          console.warn(
            '[ProfesorIA] Cuota de Google Search grounding alcanzada (429). Enfriamiento temporal (10 min) y generación real sin herramienta web.'
          );
          notaBusquedaWeb =
            'La búsqueda web en vivo no estaba disponible por límite de cuota en tu plan actual. Las referencias listadas son recomendaciones bibliográficas del temario sin enlaces verificados automáticamente.';
          interaction = await callWithoutSearch();
        } else if (isSchemaOrToolConflict) {
          interaction = await runWithControlledRetries(
            () =>
              ai.interactions.create({
                model: 'gemini-helium',
                system_instruction:
                  COURSE_BUILDER_PROMPT +
                  '\n\nIMPORTANTE: Devuelve EXCLUSIVAMENTE el objeto JSON puro, sin texto previo ni posterior.',
                input: userPrompt,
                tools: [{ type: 'google_search' }],
                generation_config: { thinking_level: 'low' },
                store: false,
              }),
            'google_search-sin-schema',
            1
          );
          busquedaWebActiva = true;
        } else {
          throw firstErr;
        }
      }
    }

    const rawText = extractFullOutputText(interaction);
    if (!rawText) {
      res.status(502).json({
        code: 'EMPTY_RESPONSE',
        error: 'No se recibió contenido al diseñar el curso. Inténtalo de nuevo en unos segundos.',
      });
      return;
    }

    const parsed = parseJsonFromText(rawText);
    if (!isValidCourseShape(parsed)) {
      res.status(502).json({
        code: 'INVALID_STRUCTURE',
        error: 'La estructura del curso recibido estaba incompleta. Vuelve a intentarlo.',
      });
      return;
    }

    // Diferencia estricta entre fuentes verificadas en búsqueda web y recomendaciones bibliográficas
    const fuentesWeb = busquedaWebActiva ? extractGroundedSources(interaction) : [];
    const verifiedUrlSet = new Set(fuentesWeb.map((f) => f.url));

    parsed.fuentes = Array.isArray(parsed.fuentes)
      ? parsed.fuentes.map((ref: any) => {
          const rawUrl = typeof ref?.url === 'string' ? ref.url.trim() : '';
          const isVerifiedUrl = Boolean(busquedaWebActiva && rawUrl && verifiedUrlSet.has(rawUrl));
          return {
            titulo: sanitizeString(ref?.titulo, 220),
            tipo: sanitizeString(ref?.tipo, 60) || 'Recomendación',
            autorOFuente: sanitizeString(ref?.autorOFuente, 160),
            descripcion: sanitizeString(ref?.descripcion, 420),
            url: isVerifiedUrl ? rawUrl : undefined,
            verificada: isVerifiedUrl,
          };
        })
      : [];

    if (proyectoIntegrador && parsed.proyectoIntegrador) {
      parsed.proyectoIntegrador.origen = 'personalizado';
    } else if (!parsed.proyectoIntegrador) {
      parsed.proyectoIntegrador = {
        titulo: proyectoIntegrador || `Proyecto práctico de ${tema}`,
        descripcion: `Aplicación real e integradora de los contenidos del curso orientada a: ${objetivo}.`,
        metaFinal: objetivo,
        origen: proyectoIntegrador ? 'personalizado' : 'propuesto',
      };
    }

    parsed.fuentesWeb = fuentesWeb;
    parsed.busquedaWebActiva = busquedaWebActiva;
    if (notaBusquedaWeb) {
      parsed.notaBusquedaWeb = notaBusquedaWeb;
    }
    parsed.creadoEn = new Date().toISOString();

    const usage = extractGeminiUsage(interaction, userPrompt, rawText);
    recordUsageLog({
      uid: meterCtx.uid,
      email: meterCtx.email,
      planId: meterCtx.plan.id,
      endpoint: '/api/courses/generate',
      model: 'gemini-helium',
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      tokenSource: usage.tokenSource,
      status: 'ok',
      durationMs: Date.now() - meterCtx.startedAt,
    });

    res.json(parsed);
  } catch (err: any) {
    console.error('[ProfesorIA] Error generando curso:', {
      status: getHttpStatus(err),
      message: err?.message,
    });
    const mapped = buildFriendlyApiError(err, 'diseñar el curso');
    recordServerError({
      endpoint: '/api/courses/generate',
      uid: meterCtx.uid,
      planId: meterCtx.plan.id,
      code: mapped.code,
      message: String(err?.message || mapped.error),
    });
    recordUsageLog({
      uid: meterCtx.uid,
      email: meterCtx.email,
      planId: meterCtx.plan.id,
      endpoint: '/api/courses/generate',
      model: 'gemini-helium',
      inputTokens: 0,
      outputTokens: 0,
      tokenSource: 'estimated',
      status: 'error',
      durationMs: Date.now() - meterCtx.startedAt,
    });
    res.status(mapped.status).json({ code: mapped.code, error: mapped.error });
  }
});

// 2. Profesor IA contextual dentro de cada lección
app.post('/api/tutor/chat', async (req: AuthenticatedRequest, res) => {
  const meterCtx = enforcePlanQuota(req, res, 'tutor', '/api/tutor/chat');
  if (!meterCtx) return;
  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({
      code: 'MISSING_API_KEY',
      error: 'Falta configurar GEMINI_API_KEY en el servidor. Revísala en Settings > Secrets.',
    });
    return;
  }

  const courseTitle = sanitizeString(req.body?.courseTitle, 200);
  const nivel = sanitizeString(req.body?.nivel, 40);
  const lessonTitle = sanitizeString(req.body?.lessonTitle, 200);
  const lessonSummary = sanitizeString(req.body?.lessonSummary, 1800);
  const projectTitle = sanitizeString(req.body?.projectTitle, 220);
  const projectDesc = sanitizeString(req.body?.projectDescription, 500);
  const message = sanitizeString(req.body?.message, 2500);
  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];

  if (!message) {
    res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Escribe tu pregunta o borrador antes de enviarlo.' });
    return;
  }

  const historyLines = history
    .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m?.content === 'string')
    .map((m: any) => `${m.role === 'user' ? 'Alumno' : 'ProfesorIA'}: ${sanitizeString(m.content, 1200)}`)
    .join('\n\n');

  const input = [
    `CONTEXTO DEL AULA:`,
    `- Curso: ${courseTitle || 'Curso actual'} (Nivel: ${nivel || 'Intermedio'})`,
    `- Lección actual: ${lessonTitle}`,
    lessonSummary ? `- Contenido de referencia de la lección:\n${lessonSummary}` : '',
    projectTitle
      ? `- Proyecto integrador del alumno: ${projectTitle}${projectDesc ? ` — ${projectDesc}` : ''}`
      : '- Proyecto integrador: todavía no definido.',
    historyLines ? `\nCONVERSACIÓN PREVIA:\n${historyLines}` : '',
    `\nMENSAJE ACTUAL DEL ALUMNO:\n${message}`,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const interaction = await runWithControlledRetries(
      () =>
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: TUTOR_SYSTEM_PROMPT,
          input,
          generation_config: { thinking_level: 'low' },
          store: false,
        }),
      'tutor-chat',
      1
    );

    const reply = extractFullOutputText(interaction);
    if (!reply) {
      res.status(502).json({
        code: 'EMPTY_RESPONSE',
        error: 'No se pudo generar la respuesta del tutor. Inténtalo de nuevo.',
      });
      return;
    }

    const usage = extractGeminiUsage(interaction, input, reply);
    recordUsageLog({
      uid: meterCtx.uid,
      email: meterCtx.email,
      planId: meterCtx.plan.id,
      endpoint: '/api/tutor/chat',
      model: 'gemini-helium',
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      tokenSource: usage.tokenSource,
      status: 'ok',
      durationMs: Date.now() - meterCtx.startedAt,
    });

    res.json({ reply });
  } catch (err: any) {
    console.error('[ProfesorIA] Error en tutor:', { status: getHttpStatus(err), message: err?.message });
    const mapped = buildFriendlyApiError(err, 'responder tu consulta');
    recordServerError({
      endpoint: '/api/tutor/chat',
      uid: meterCtx.uid,
      planId: meterCtx.plan.id,
      code: mapped.code,
      message: String(err?.message || mapped.error),
    });
    res.status(mapped.status).json({ code: mapped.code, error: mapped.error });
  }
});

// 3. Evaluación real de entregas (actividades prácticas y retos del proyecto) con rúbrica
app.post('/api/activities/evaluate', async (req: AuthenticatedRequest, res) => {
  const meterCtx = enforcePlanQuota(req, res, 'evaluaciones', '/api/activities/evaluate');
  if (!meterCtx) return;
  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({
      code: 'MISSING_API_KEY',
      error: 'Falta configurar GEMINI_API_KEY en el servidor. Revísala en Settings > Secrets.',
    });
    return;
  }

  const kind = req.body?.kind === 'reto' ? 'reto' : 'actividad';
  const lessonTitle = sanitizeString(req.body?.lessonTitle, 200);
  const blockTitle = sanitizeString(req.body?.blockTitle, 200);
  const consigna = sanitizeString(req.body?.consigna, 1200);
  const entregable = sanitizeString(req.body?.entregable, 600);
  const nivel = sanitizeString(req.body?.nivel, 40) || 'Intermedio';
  const projectTitle = sanitizeString(req.body?.projectTitle, 220);
  const submissionText = sanitizeString(req.body?.submissionText, 6000);
  const rawCriterios = Array.isArray(req.body?.criterios) ? req.body.criterios : [];
  const criterios = rawCriterios
    .map((c: unknown) => sanitizeString(c, 220))
    .filter(Boolean)
    .slice(0, 6);

  if (submissionText.length < 15) {
    res.status(400).json({
      code: 'SUBMISSION_TOO_SHORT',
      error:
        'Tu entrega es demasiado breve para poder evaluarla. Desarrolla tu respuesta con al menos una idea clara antes de enviarla.',
    });
    return;
  }

  const finalCriterios =
    criterios.length > 0
      ? criterios
      : [
          'Responde directamente a la consigna planteada.',
          'Aplica los conceptos estudiados en la lección con rigor.',
          'Presenta un resultado claro, ordenado y accionable.',
        ];

  const input = [
    `Evalúa esta entrega de tipo "${kind === 'reto' ? 'Reto aplicable al proyecto' : 'Actividad práctica'}".`,
    `Nivel del alumno: ${nivel}`,
    `Lección: ${lessonTitle}`,
    `Bloque: ${blockTitle}`,
    projectTitle ? `Proyecto integrador del alumno: ${projectTitle}` : '',
    `Consigna: ${consigna}`,
    `Entregable esperado: ${entregable}`,
    '',
    'CRITERIOS DE EVALUACIÓN:',
    ...finalCriterios.map((c: string, i: number) => `${i + 1}. ${c}`),
    '',
    'ENTREGA DEL ALUMNO:',
    submissionText,
    '',
    'Evalúa cada criterio con puntuación de 0 a 100, indica errores concretos y cómo mejorarlos. Solo aprueba (aprobado: true) si la entrega demuestra trabajo real y cumple la consigna (>= 60 puntos).',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const interaction = await runWithControlledRetries(
      () =>
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: EVALUATOR_SYSTEM_PROMPT,
          input,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: evaluationResponseSchema,
          },
          store: false,
        }),
      'evaluate-activity',
      1
    );

    const rawText = extractFullOutputText(interaction);
    const parsed = parseJsonFromText(rawText);
    const score = typeof parsed?.puntuacion === 'number' ? Math.max(0, Math.min(100, Math.round(parsed.puntuacion))) : 0;

    const usage = extractGeminiUsage(interaction, input, rawText);
    recordUsageLog({
      uid: meterCtx.uid,
      email: meterCtx.email,
      planId: meterCtx.plan.id,
      endpoint: '/api/activities/evaluate',
      model: 'gemini-helium',
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      tokenSource: usage.tokenSource,
      status: 'ok',
      durationMs: Date.now() - meterCtx.startedAt,
    });

    res.json({
      aprobado: Boolean(parsed?.aprobado && score >= 60),
      puntuacion: score,
      resumen: sanitizeString(parsed?.resumen, 600),
      criterios: Array.isArray(parsed?.criterios) ? parsed.criterios : [],
      erroresDetectados: Array.isArray(parsed?.erroresDetectados) ? parsed.erroresDetectados : [],
      mejorasSugeridas: Array.isArray(parsed?.mejorasSugeridas) ? parsed.mejorasSugeridas : [],
      evaluadoEn: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[ProfesorIA] Error evaluando entrega:', { status: getHttpStatus(err), message: err?.message });
    const mapped = buildFriendlyApiError(err, 'evaluar tu entrega');
    recordServerError({
      endpoint: '/api/activities/evaluate',
      uid: meterCtx.uid,
      planId: meterCtx.plan.id,
      code: mapped.code,
      message: String(err?.message || mapped.error),
    });
    res.status(mapped.status).json({ code: mapped.code, error: mapped.error });
  }
});

// 4. Presentación del proyecto final con todos los trabajos del portfolio y evaluación final
app.post('/api/projects/presentation', async (req: AuthenticatedRequest, res) => {
  const meterCtx = enforcePlanQuota(req, res, 'presentaciones', '/api/projects/presentation');
  if (!meterCtx) return;
  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({
      code: 'MISSING_API_KEY',
      error: 'Falta configurar GEMINI_API_KEY en el servidor. Revísala en Settings > Secrets.',
    });
    return;
  }

  const courseTitle = sanitizeString(req.body?.courseTitle, 200);
  const nivel = sanitizeString(req.body?.nivel, 40) || 'Intermedio';
  const projectTitle = sanitizeString(req.body?.projectTitle, 240);
  const projectDescription = sanitizeString(req.body?.projectDescription, 600);
  const examScore = sanitizeString(req.body?.examScore, 80);
  const rawPortfolio = Array.isArray(req.body?.portfolioItems) ? req.body.portfolioItems : [];

  const portfolioSummary = rawPortfolio
    .slice(0, 30)
    .map((item: any, idx: number) => {
      const kindLabel = item?.kind === 'reto' ? 'Reto del proyecto' : 'Actividad práctica';
      return `${idx + 1}. [${item?.lessonCode || ''}] ${item?.tituloBloque || kindLabel} (${kindLabel}, nota: ${item?.puntuacion ?? 'N/D'}/100, aprobado: ${item?.aprobado ? 'Sí' : 'No'})\nExtracto: ${sanitizeString(item?.textoEntregado, 420)}`;
    })
    .join('\n\n');

  const input = [
    `Genera la presentación final del proyecto integrador del alumno.`,
    `Curso: ${courseTitle}`,
    `Nivel: ${nivel}`,
    `Proyecto integrador: ${projectTitle || `Proyecto final de ${courseTitle}`}`,
    projectDescription ? `Descripción del proyecto: ${projectDescription}` : '',
    examScore ? `Resultado de evaluación final tipo test: ${examScore}` : 'Evaluación final tipo test: pendiente.',
    '',
    `TRABAJOS REALES DEL PORTFOLIO (${rawPortfolio.length} entregas registradas):`,
    portfolioSummary || 'Todavía no se han entregado actividades o retos evaluados.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const interaction = await runWithControlledRetries(
      () =>
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: PRESENTATION_SYSTEM_PROMPT,
          input,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: presentationResponseSchema,
          },
          store: false,
        }),
      'project-presentation',
      1
    );

    const rawText = extractFullOutputText(interaction);
    const parsed = parseJsonFromText(rawText);

    const usage = extractGeminiUsage(interaction, input, rawText);
    recordUsageLog({
      uid: meterCtx.uid,
      email: meterCtx.email,
      planId: meterCtx.plan.id,
      endpoint: '/api/projects/presentation',
      model: 'gemini-helium',
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      tokenSource: usage.tokenSource,
      status: 'ok',
      durationMs: Date.now() - meterCtx.startedAt,
    });

    res.json({
      tituloPresentacion: sanitizeString(parsed?.tituloPresentacion, 220),
      resumenEjecutivo: sanitizeString(parsed?.resumenEjecutivo, 900),
      problemaYObjetivo: sanitizeString(parsed?.problemaYObjetivo, 900),
      solucionDesarrollada: sanitizeString(parsed?.solucionDesarrollada, 1200),
      hitosCompletados: Array.isArray(parsed?.hitosCompletados) ? parsed.hitosCompletados : [],
      aprendizajesClave: Array.isArray(parsed?.aprendizajesClave) ? parsed.aprendizajesClave : [],
      evaluacionFinal: {
        puntuacionGlobal:
          typeof parsed?.evaluacionFinal?.puntuacionGlobal === 'number'
            ? Math.max(0, Math.min(100, Math.round(parsed.evaluacionFinal.puntuacionGlobal)))
            : 0,
        valoracion: sanitizeString(parsed?.evaluacionFinal?.valoracion, 700),
        fortalezas: Array.isArray(parsed?.evaluacionFinal?.fortalezas) ? parsed.evaluacionFinal.fortalezas : [],
        siguientesPasos: Array.isArray(parsed?.evaluacionFinal?.siguientesPasos)
          ? parsed.evaluacionFinal.siguientesPasos
          : [],
      },
      generadaEn: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[ProfesorIA] Error generando presentación:', {
      status: getHttpStatus(err),
      message: err?.message,
    });
    const mapped = buildFriendlyApiError(err, 'generar la presentación del proyecto');
    res.status(mapped.status).json({ code: mapped.code, error: mapped.error });
  }
});

// 5. Auditoría completa de calidad, exactitud, fuentes y pedagogía
app.post('/api/courses/audit', async (req: AuthenticatedRequest, res) => {
  req.setTimeout(300_000);
  res.setTimeout(300_000);

  const meterCtx = enforcePlanQuota(req, res, 'auditorias', '/api/courses/audit');
  if (!meterCtx) return;

  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({
      code: 'MISSING_API_KEY',
      error: 'Falta configurar GEMINI_API_KEY en el servidor. Revísala en Settings > Secrets.',
    });
    return;
  }

  const course = req.body?.course as GeneratedCourse | undefined;
  if (!isValidCourseShape(course)) {
    res.status(400).json({
      code: 'INVALID_COURSE',
      error: 'Los datos del curso están incompletos para ejecutar la auditoría.',
    });
    return;
  }

  const courseFuentes: CourseReference[] = Array.isArray(course!.fuentes) ? course!.fuentes : [];
  const existingWebUrls = new Set(
    (Array.isArray(course!.fuentesWeb) ? course!.fuentesWeb : [])
      .map((s) => s?.url)
      .filter((u): u is string => typeof u === 'string' && u.startsWith('http'))
  );

  try {
    // 1. Deterministic structural & pedagogical checks on actual course data
    const structural = runStructuralCourseChecks(course!);

    // 2. Real external web verification of sources (only if search quota is available)
    let verificacionWebDisponible = false;
    let notaVerificacionWeb: string | undefined;
    const groundedFromAudit: Array<{ url: string; title?: string }> = [];

    if (Date.now() < searchQuotaCooldownUntil) {
      notaVerificacionWeb =
        'La verificación externa mediante búsqueda web en vivo no está disponible temporalmente por límite de cuota. Los enlaces existentes sí se comprobaron por HTTP real, pero los libros, autores y afirmaciones sin enlace quedan pendientes de contraste externo.';
    } else if (courseFuentes.length > 0) {
      try {
        const sourcesList = courseFuentes
          .slice(0, 10)
          .map((f, i) => `${i + 1}. "${f.titulo}" (${f.autorOFuente || 'sin autor'})`)
          .join('\n');
        const verifyInteraction = await runWithControlledRetries(
          () =>
            ai.interactions.create({
              model: 'gemini-helium',
              system_instruction:
                'Comprueba mediante búsqueda web real si existen las siguientes obras, autores, normas o documentos oficiales. Cita únicamente enlaces reales encontrados en la búsqueda.',
              input: `Verifica la existencia real y prioriza documentación oficial o fuentes primarias para:\n${sourcesList}`,
              tools: [{ type: 'google_search' }],
              generation_config: { thinking_level: 'low' },
              store: false,
            }),
          'audit-source-grounding',
          0
        );
        const found = extractGroundedSources(verifyInteraction);
        if (found.length > 0) {
          verificacionWebDisponible = true;
          groundedFromAudit.push(...found);
          for (const item of found) {
            existingWebUrls.add(item.url);
          }
        } else {
          notaVerificacionWeb =
            'La búsqueda web no devolvió citas externas verificables para las referencias de este curso.';
        }
      } catch (searchErr: any) {
        const status = getHttpStatus(searchErr);
        const errMsg = String(searchErr?.message || '').toLowerCase();
        if (status === 429 && (errMsg.includes('quota') || errMsg.includes('rate') || errMsg.includes('429'))) {
          searchQuotaCooldownUntil = Date.now() + SEARCH_COOLDOWN_MS;
          notaVerificacionWeb =
            'La búsqueda web en vivo alcanzó el límite de cuota de tu plan actual. Los enlaces con URL sí se comprobaron mediante conexión HTTP real, pero las afirmaciones y referencias sin enlace externo permanecen pendientes de verificación.';
        } else {
          notaVerificacionWeb =
            'No se pudo completar la verificación web externa en este momento. Las comprobaciones mostradas combinan análisis automático de IA y validación HTTP real de enlaces.';
        }
      }
    }

    // 3. Real safe page inspection (existence, accessibility, identity, freshness & plain text)
    const {
      entries: sourceEntries,
      pageTextByUrl,
      checkedAt: sourcesCheckedAt,
    } = await checkCourseSources(courseFuentes, existingWebUrls);

    // 4. Automated AI editorial, factual-risk, and pedagogical review (never self-marks external verification!)
    const digest = buildAuditDigestForPrompt(course!);
    const aiInteraction = await runWithControlledRetries(
      () =>
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: COURSE_AUDITOR_PROMPT,
          input: `Audita el siguiente curso completo antes de su publicación:\n\n${digest}\n\nRecuerda: sé riguroso y honesto, señala entre 4 y 12 afirmaciones o datos concretos que merezcan comprobación externa, revisa contradicciones entre lecciones, alineación de objetivos, contenido repetido, ejercicios/soluciones y justificaciones de evaluación.`,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: auditResponseSchema,
          },
          store: false,
        }),
      'course-ai-audit',
      1
    );

    const rawText = extractFullOutputText(aiInteraction);
    const aiParsed = parseJsonFromText(rawText);

    const allGroundedUrls = [
      ...(Array.isArray(course!.fuentesWeb) ? course!.fuentesWeb : []),
      ...groundedFromAudit,
    ];

    const previousAuditEntry = req.body?.previousAuditEntry as AuditHistoryEntry | undefined;

    const report = mergeAuditResults({
      structural,
      sourceEntries,
      pageTextByUrl,
      sourcesCheckedAt,
      aiParsed,
      verificacionWebDisponible,
      notaVerificacionWeb,
      groundedUrls: allGroundedUrls,
      courseSources: courseFuentes,
      previousAuditEntry,
    });

    const usage = extractGeminiUsage(aiInteraction, digest, rawText);
    recordUsageLog({
      uid: meterCtx.uid,
      email: meterCtx.email,
      planId: meterCtx.plan.id,
      endpoint: '/api/courses/audit',
      model: 'gemini-helium',
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      tokenSource: usage.tokenSource,
      status: 'ok',
      durationMs: Date.now() - meterCtx.startedAt,
    });

    res.json({ report });
  } catch (err: any) {
    console.error('[ProfesorIA] Error auditando curso:', {
      status: getHttpStatus(err),
      message: err?.message,
    });
    const mapped = buildFriendlyApiError(err, 'auditar el curso');
    recordServerError({
      endpoint: '/api/courses/audit',
      uid: meterCtx.uid,
      planId: meterCtx.plan.id,
      code: mapped.code,
      message: String(err?.message || mapped.error),
    });
    res.status(mapped.status).json({ code: mapped.code, error: mapped.error });
  }
});

// 6. Comprobación rápida de enlaces HTTP reales (sin consumir cuota de IA)
app.post('/api/courses/audit/links', async (req, res) => {
  const fuentes = Array.isArray(req.body?.fuentes) ? (req.body.fuentes as CourseReference[]) : [];
  const verifiedUrlsInput = Array.isArray(req.body?.verifiedUrls) ? req.body.verifiedUrls : [];
  const knownVerifiedUrls = new Set<string>(
    verifiedUrlsInput.filter((u: unknown): u is string => typeof u === 'string' && u.startsWith('http'))
  );

  try {
    const { entries, checkedAt } = await checkCourseSources(fuentes, knownVerifiedUrls);
    const enlacesRotos = entries.filter(
      (f) => f.estadoEnlace === 'roto' || f.estadoEnlace === 'error_conexion' || f.estadoEnlace === 'no_permitido'
    );
    res.json({
      fuentesAuditadas: entries,
      enlacesRotos,
      ultimaComprobacionFuentesEn: checkedAt,
    });
  } catch (err: any) {
    console.error('[ProfesorIA] Error comprobando enlaces:', err?.message);
    res.status(500).json({
      code: 'LINK_CHECK_ERROR',
      error: 'No se pudieron comprobar los enlaces en este momento.',
    });
  }
});

// 7. Verificación externa puntual de una afirmación concreta (contenido real de fuente + búsqueda web real)
app.post('/api/courses/audit/claim-check', async (req, res) => {
  const claim = sanitizeString(req.body?.afirmacion, 600);
  const candidateUrl = sanitizeString(req.body?.sourceUrl, 500);
  if (claim.length < 10) {
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'La afirmación es demasiado corta para comprobarla.',
    });
    return;
  }

  const checkedAt = new Date().toISOString();

  // First: if a real source URL is provided, inspect its ACTUAL content safely (zero hallucination)
  if (candidateUrl) {
    const inspected = await inspectExternalSourceSafely(candidateUrl);
    if (!inspected.paginaExiste || !inspected.contenidoAccesible) {
      res.json({
        verificadaExternamente: false,
        webDisponible: false,
        estado: 'no_verificada',
        origenEvidencia: 'sin_evidencia_externa',
        metodo: 'inspeccion_contenido_fuente',
        evidenciaFragmento: undefined,
        nota: inspected.motivoInaccesible || inspected.detalle,
        fuentes: [],
        ultimaComprobacionEn: checkedAt,
      });
      return;
    }

    const match = verifyClaimAgainstPageText(claim, inspected.plainText);
    res.json({
      verificadaExternamente: match.estadoAfirmacion === 'verificada',
      webDisponible: true,
      estado: match.estadoAfirmacion,
      origenEvidencia: match.evidenciaFragmento ? 'pagina_real_extraida' : 'sin_evidencia_externa',
      metodo: 'inspeccion_contenido_fuente',
      evidenciaFragmento: match.evidenciaFragmento,
      nota: `${match.motivo}${inspected.fechaPublicacionDetectada ? ` (Fecha detectada en la fuente: ${inspected.fechaPublicacionDetectada})` : ''}`,
      fuentes: [
        {
          url: inspected.finalUrl || candidateUrl,
          title: inspected.tituloPagina || inspected.sitioIdentificado || candidateUrl,
        },
      ],
      ultimaComprobacionEn: checkedAt,
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({
      code: 'MISSING_API_KEY',
      error: 'Falta configurar GEMINI_API_KEY en el servidor. Revísala en Settings > Secrets.',
    });
    return;
  }

  if (Date.now() < searchQuotaCooldownUntil) {
    res.json({
      verificadaExternamente: false,
      webDisponible: false,
      estado: 'no_verificada',
      origenEvidencia: 'sin_evidencia_externa',
      metodo: 'verificacion_web_externa',
      nota: 'La búsqueda web en vivo no está disponible por límite de cuota en tu plan actual. Puedes indicar una URL real de una fuente oficial para comprobar su contenido directamente.',
      fuentes: [],
      ultimaComprobacionEn: checkedAt,
    });
    return;
  }

  try {
    const interaction = await runWithControlledRetries(
      () =>
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'Contrasta esta afirmación con fuentes externas primarias u oficiales usando búsqueda web real. Responde de forma concisa en español de España indicando si está respaldada, parcialmente respaldada, no verificada o contradicha, SIN inventar enlaces ni citas.',
          input: `Afirmación a contrastar: «${claim}»`,
          tools: [{ type: 'google_search' }],
          generation_config: { thinking_level: 'low' },
          store: false,
        }),
      'audit-single-claim',
      0
    );

    const sources = extractGroundedSources(interaction);
    const note = extractFullOutputText(interaction).slice(0, 900);
    const hasRealExternalSources = sources.length > 0;

    // If web search returned a real URL, also inspect the actual page text for verbatim evidence!
    let verifiedExcerpt: string | undefined;
    let computedState: 'verificada' | 'parcialmente_respaldada' | 'no_verificada' | 'contradicha' = 'no_verificada';
    let origenEvidencia: 'pagina_real_extraida' | 'busqueda_web_externa' | 'sin_evidencia_externa' = 'sin_evidencia_externa';

    if (hasRealExternalSources) {
      origenEvidencia = 'busqueda_web_externa';
      computedState = 'parcialmente_respaldada';
      const firstPage = await inspectExternalSourceSafely(sources[0].url);
      if (firstPage.contenidoAccesible && firstPage.plainText) {
        const match = verifyClaimAgainstPageText(claim, firstPage.plainText);
        verifiedExcerpt = match.evidenciaFragmento;
        computedState = match.estadoAfirmacion;
        if (match.evidenciaFragmento) origenEvidencia = 'pagina_real_extraida';
      }
    }

    res.json({
      verificadaExternamente: computedState === 'verificada',
      webDisponible: true,
      estado: computedState,
      origenEvidencia,
      metodo: origenEvidencia === 'pagina_real_extraida' ? 'inspeccion_contenido_fuente' : 'verificacion_web_externa',
      evidenciaFragmento: verifiedExcerpt,
      nota:
        note ||
        (hasRealExternalSources
          ? 'Se encontraron fuentes externas relacionadas para contrastar esta afirmación.'
          : 'No se obtuvieron citas externas verificables; la afirmación sigue marcada como no verificada.'),
      fuentes: sources.slice(0, 5),
      ultimaComprobacionEn: checkedAt,
    });
  } catch (err: any) {
    const status = getHttpStatus(err);
    const errMsg = String(err?.message || '').toLowerCase();
    if (status === 429 && (errMsg.includes('quota') || errMsg.includes('rate') || errMsg.includes('429'))) {
      searchQuotaCooldownUntil = Date.now() + SEARCH_COOLDOWN_MS;
      res.json({
        verificadaExternamente: false,
        webDisponible: false,
        estado: 'no_verificada',
        origenEvidencia: 'sin_evidencia_externa',
        metodo: 'verificacion_web_externa',
        nota: 'La cuota de búsqueda web en vivo está temporalmente agotada. No se ha marcado la afirmación como verificada.',
        fuentes: [],
        ultimaComprobacionEn: checkedAt,
      });
      return;
    }
    const mapped = buildFriendlyApiError(err, 'contrastar la afirmación');
    res.status(mapped.status).json({ code: mapped.code, error: mapped.error });
  }
});

// 8. Batería de pruebas automáticas reales del sistema de verificación
app.post('/api/courses/audit/run-tests', async (_req, res) => {
  try {
    const result = await runBuiltInAuditVerificationSuite();
    res.json(result);
  } catch (err: any) {
    console.error('[ProfesorIA] Error ejecutando pruebas de auditoría:', err?.message);
    res.status(500).json({
      code: 'AUDIT_TEST_ERROR',
      error: 'No se pudo ejecutar la batería de pruebas automáticas.',
    });
  }
});

// ---------------------------------------------------------------------------
// SaaS API Routes: Planes, Uso, Administración y Webhooks (sin cobros reales)
// ---------------------------------------------------------------------------

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'ProfesorIA – Aula Virtual',
    runtime: 'express',
    billingLiveEnabled: process.env.BILLING_LIVE_ENABLED === 'true',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/saas/plans', (_req, res) => {
  res.json({ plans: getServerPlans() });
});

app.get('/api/saas/billing/status', (_req, res) => {
  res.json(getBillingStatusInfo());
});

app.get('/api/saas/me/usage', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const plan = getEffectivePlanConfig(user.uid, user.isAdmin);
  const monthKey = getCurrentMonthKey();
  const counters = getUserMonthlyCounters(user.uid, monthKey);
  res.json({
    monthKey,
    planId: plan.id,
    plan,
    counters,
  });
});

app.get('/api/saas/me/billing', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const plan = getEffectivePlanConfig(user.uid, user.isAdmin);
  const billing = getUserServerBilling(user.uid);
  res.json({
    planId: plan.id,
    plan,
    subscription: billing.subscription,
    payments: billing.payments,
    source: 'express-authoritative',
  });
});

app.get('/api/admin/metrics', requireAdmin, (_req, res) => {
  const plans = getServerPlans();
  res.json(getAdminMetricsSnapshot(plans));
});

app.get('/api/admin/plans', requireAdmin, (_req, res) => {
  res.json({ plans: getServerPlans() });
});

app.put('/api/admin/plans/:planId', requireAdmin, (req, res) => {
  const planId = String(req.params.planId) as PlanId;
  if (planId !== 'free' && planId !== 'premium' && planId !== 'pro') {
    res.status(400).json({ error: 'Identificador de plan inválido.' });
    return;
  }
  try {
    const updated = updateServerPlan({ ...req.body, id: planId } as PlanConfig);
    res.json({ plans: updated });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'No se pudo actualizar el plan.' });
  }
});

app.get('/api/admin/users/plans', requireAdmin, (_req, res) => {
  res.json({ assignments: getUserPlanAssignments() });
});

app.put('/api/admin/users/:uid/plan', requireAdmin, (req: AuthenticatedRequest, res) => {
  const targetUid = String(req.params.uid || '').trim();
  const planId = String(req.body?.planId || '') as PlanId;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
    res.status(400).json({ error: 'UID de usuario inválido.' });
    return;
  }
  if (planId !== 'free' && planId !== 'premium' && planId !== 'pro') {
    res.status(400).json({ error: 'Plan inválido.' });
    return;
  }
  setAuthoritativeUserPlan(targetUid, planId, req.authUser!.email || req.authUser!.uid);
  res.json({ uid: targetUid, planId });
});

app.put('/api/admin/cost-rates', requireAdmin, (req, res) => {
  const rates = updateCostRates({
    input: Number(req.body?.input),
    output: Number(req.body?.output),
  });
  res.json({ rates });
});

app.get('/api/admin/billing/overview', requireAdmin, (_req, res) => {
  res.json(getServerBillingOverview());
});

// Fail-closed webhook endpoint prepared for Stripe / PayPal Business
app.post('/api/billing/webhook/:provider', async (req: any, res) => {
  const provider = String(req.params.provider || '').toLowerCase();
  const adapter = getBillingAdapter(provider);
  if (!adapter) {
    res.status(404).json({ error: 'Proveedor de pago no soportado.' });
    return;
  }
  if (process.env.BILLING_LIVE_ENABLED !== 'true' || !adapter.isConfigured()) {
    res.status(503).json({
      code: 'BILLING_DISABLED',
      error:
        'La pasarela de pagos reales está desactivada hasta completar la configuración comercial y legal.',
    });
    return;
  }
  const rawBody: string = typeof req.rawBody === 'string' ? req.rawBody : '';
  if (!rawBody) {
    res.status(400).json({ error: 'Cuerpo del webhook vacío.' });
    return;
  }
  const verified = await adapter.verifyWebhookSignature(rawBody, {
    stripeSignature: req.headers['stripe-signature'] as string | undefined,
    paypalTransmissionId: req.headers['paypal-transmission-id'] as string | undefined,
    paypalTransmissionTime: req.headers['paypal-transmission-time'] as string | undefined,
    paypalCertUrl: req.headers['paypal-cert-url'] as string | undefined,
    paypalAuthAlgo: req.headers['paypal-auth-algo'] as string | undefined,
    paypalTransmissionSig: req.headers['paypal-transmission-sig'] as string | undefined,
  });
  if (!verified) {
    recordServerError({
      endpoint: `/api/billing/webhook/${provider}`,
      code: 'INVALID_WEBHOOK_SIG',
      message: 'Firma de webhook rechazada.',
    });
    res.status(400).json({ error: 'Firma de webhook inválida.' });
    return;
  }

  const event = adapter.parseWebhookEvent(rawBody);
  if (!event) {
    // Valid signature for an event type we don't act on — acknowledge 200 so provider stops retrying.
    res.json({ received: true, processed: false });
    return;
  }

  // Idempotency guard: never process the same provider event ID twice.
  if (hasProcessedWebhookEvent(event.provider, event.eventId)) {
    res.json({ received: true, duplicate: true, eventId: event.eventId });
    return;
  }

  const resolvedEvent = recordServerBillingEvent(event);

  // Update server-authoritative quota plan when the event resolves to a valid user UID and mapped plan.
  // NOTE: On Google-hosted Starter Tier projects, Firestore cannot be written via firebase-admin from Express;
  // mirror updates into Firestore once upgraded to a user-owned GCP/Firebase project or Cloud Function.
  if (
    resolvedEvent.uid &&
    resolvedEvent.planId &&
    (resolvedEvent.type === 'subscription.activated' ||
      resolvedEvent.type === 'subscription.canceled' ||
      resolvedEvent.type === 'payment.refunded' ||
      (resolvedEvent.type === 'subscription.updated' && resolvedEvent.status === 'active') ||
      (resolvedEvent.type === 'payment.succeeded' && resolvedEvent.planId !== 'free'))
  ) {
    setAuthoritativeUserPlan(
      resolvedEvent.uid,
      resolvedEvent.planId,
      `${resolvedEvent.provider}-webhook:${resolvedEvent.eventId}`
    );
  }

  markWebhookEventProcessed(resolvedEvent);
  res.json({
    received: true,
    processed: true,
    eventId: resolvedEvent.eventId,
    type: resolvedEvent.type,
    authorityMode: 'express-authoritative',
    firestoreSyncPendingOwnership: true,
  });
});

// ---------------------------------------------------------------------------
// Exportaciones reales (PDF, DOCX, PPTX, SCORM) y estudio de publicación
// ---------------------------------------------------------------------------
app.get('/api/courses/exports/history', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  res.json({ exports: listUserExportLogsLocal(user.uid) });
});

app.post('/api/courses/export', requireAuth, async (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const format = normalizeExportFormat(req.body?.format);
  if (!format) {
    res.status(400).json({
      code: 'INVALID_FORMAT',
      error: 'Formato de exportación no válido. Usa pdf, docx, pptx o scorm.',
    });
    return;
  }

  const course = req.body?.course as GeneratedCourse | undefined;
  if (!isValidCourseShape(course)) {
    res.status(400).json({
      code: 'INVALID_COURSE',
      error: 'Los datos del curso no son válidos para exportar.',
    });
    return;
  }

  const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId.trim() : undefined;
  const declaredOwnerUid =
    typeof req.body?.ownerUid === 'string' ? req.body.ownerUid.trim() : undefined;
  const plan = getEffectivePlanConfig(user.uid, user.isAdmin);

  if (declaredOwnerUid && declaredOwnerUid !== user.uid && !user.isAdmin) {
    recordExportLogLocal({
      uid: user.uid,
      email: user.email,
      planId: plan.id,
      courseId,
      courseTitle: course.titulo,
      format,
      status: 'blocked_owner',
      errorCode: 'FORBIDDEN_OWNER',
    });
    res.status(403).json({
      code: 'FORBIDDEN_OWNER',
      error: 'No tienes permiso para exportar cursos privados de otro usuario.',
    });
    return;
  }

  if (courseId) {
    const existingPub = getPublishedCourseRawLocal(courseId);
    if (existingPub && existingPub.ownerUid !== user.uid && !user.isAdmin) {
      recordExportLogLocal({
        uid: user.uid,
        email: user.email,
        planId: plan.id,
        courseId,
        courseTitle: existingPub.titulo,
        format,
        status: 'blocked_owner',
        errorCode: 'FORBIDDEN_OWNER',
      });
      res.status(403).json({
        code: 'FORBIDDEN_OWNER',
        error: 'Solo el propietario del curso puede exportarlo.',
      });
      return;
    }
  }

  const perm = checkExportPermission({
    planId: plan.id,
    plan,
    isAdmin: user.isAdmin,
    format,
  });
  if (!perm.allowed) {
    recordExportLogLocal({
      uid: user.uid,
      email: user.email,
      planId: plan.id,
      courseId,
      courseTitle: course.titulo,
      format,
      status: 'blocked_plan',
      errorCode: 'PLAN_UPGRADE_REQUIRED',
    });
    res.status(403).json({
      code: 'PLAN_UPGRADE_REQUIRED',
      requiredPlan: perm.requiredPlan,
      error: perm.reason || 'Tu plan actual no permite esta exportación.',
    });
    return;
  }

  try {
    const exported = await generateCourseExport(course, format, {
      ownerName: user.name || user.email || course.estudio?.organizacion,
      includeAnswerKey: req.body?.includeAnswerKey !== false,
    });
    recordExportLogLocal({
      uid: user.uid,
      email: user.email,
      planId: plan.id,
      courseId,
      courseTitle: course.titulo,
      format,
      status: 'ok',
      sizeBytes: exported.bytes.byteLength,
    });
    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(Buffer.from(exported.bytes));
  } catch (err: any) {
    recordExportLogLocal({
      uid: user.uid,
      email: user.email,
      planId: plan.id,
      courseId,
      courseTitle: course.titulo,
      format,
      status: 'error',
      errorCode: 'EXPORT_FAILED',
    });
    recordServerError({
      endpoint: '/api/courses/export',
      uid: user.uid,
      planId: plan.id,
      code: 'EXPORT_FAILED',
      message: String(err?.message || 'Error al generar archivo exportado'),
    });
    res.status(500).json({
      code: 'EXPORT_FAILED',
      error: 'No se pudo generar el archivo de exportación. Inténtalo de nuevo.',
    });
  }
});

app.post('/api/studio/courses/publish', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const course = req.body?.course as GeneratedCourse | undefined;
  if (!isValidCourseShape(course)) {
    res.status(400).json({ error: 'Datos del curso incompletos o inválidos.' });
    return;
  }
  const id =
    sanitizeString(req.body?.id, 120) ||
    `pub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const modalidadRaw = String(req.body?.modalidad || course.estudio?.modalidad || 'personal');
  const modalidad: CourseModality =
    modalidadRaw === 'propio' || modalidadRaw === 'corporativo' ? modalidadRaw : 'personal';
  const statusRaw = String(req.body?.status || 'draft');
  const status: StudioStatus =
    statusRaw === 'published' || statusRaw === 'archived' ? statusRaw : 'draft';
  const accessRaw = String(req.body?.accessMode || 'private');
  const accessMode: StudioAccess =
    accessRaw === 'link' || accessRaw === 'restricted' ? accessRaw : 'private';
  const organizacion = sanitizeString(req.body?.organizacion || course.estudio?.organizacion, 120);
  const allowedEmails = sanitizeAllowedEmails(req.body?.allowedEmails);

  const saved = upsertPublishedCourseLocal({
    id,
    ownerUid: user.uid,
    ownerEmail: user.email,
    ownerName: user.name,
    isAdmin: user.isAdmin,
    course,
    modalidad,
    organizacion,
    status,
    accessMode,
    allowedEmails,
  });
  if (!saved.ok) {
    res.status(saved.status).json({ error: saved.error });
    return;
  }
  res.json({ course: saved.summary });
});

app.get('/api/studio/courses/mine', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  res.json({ courses: listOwnerPublishedCoursesLocal(user.uid, user.isAdmin) });
});

app.get('/api/studio/courses/shared', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  res.json({
    courses: listSharedCoursesLocal(user.uid, user.email, user.emailVerified, user.isAdmin),
  });
});

app.put('/api/studio/courses/:id/access', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const courseId = String(req.params.id || '').trim();
  const statusRaw = String(req.body?.status || 'draft');
  const status: StudioStatus =
    statusRaw === 'published' || statusRaw === 'archived' ? statusRaw : 'draft';
  const accessRaw = String(req.body?.accessMode || 'private');
  const accessMode: StudioAccess =
    accessRaw === 'link' || accessRaw === 'restricted' ? accessRaw : 'private';
  const allowedEmails = sanitizeAllowedEmails(req.body?.allowedEmails);
  const updated = updatePublishedCourseAccessLocal({
    courseId,
    requesterUid: user.uid,
    isAdmin: user.isAdmin,
    status,
    accessMode,
    allowedEmails,
  });
  if (!updated.ok) {
    res.status(updated.status).json({ error: updated.error });
    return;
  }
  res.json({ course: updated.summary });
});

app.get('/api/studio/courses/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const courseId = String(req.params.id || '').trim();
  const result = getPublishedCourseDetailLocal(
    courseId,
    user.uid,
    user.email,
    user.emailVerified,
    user.isAdmin
  );
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ course: result.detail });
});

app.delete('/api/studio/courses/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const courseId = String(req.params.id || '').trim();
  const result = deletePublishedCourseLocal(courseId, user.uid, user.isAdmin);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ ok: true, id: courseId });
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ProfesorIA – Aula Virtual disponible en http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Error al iniciar el servidor:', err);
  process.exit(1);
});

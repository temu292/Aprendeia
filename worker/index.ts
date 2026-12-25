import {
  COURSE_AUDITOR_PROMPT,
  COURSE_BUILDER_PROMPT,
  EVALUATOR_SYSTEM_PROMPT,
  PRESENTATION_SYSTEM_PROMPT,
  TUTOR_SYSTEM_PROMPT,
} from '../src/lib/coursePrompt.ts';
import type {
  AuditHistoryEntry,
  CourseModality,
  CourseReference,
  GeneratedCourse,
} from '../src/types/course.ts';
import type { PlanConfig, PlanId } from '../src/types/saas.ts';
import { generateCourseExport } from '../shared/courseExporter.ts';
import {
  checkExportPermission,
  normalizeExportFormat,
  sanitizeAllowedEmails,
} from '../shared/exportPermissions.ts';
import {
  deletePublishedCourseInD1,
  getPublishedCourseDetailForViewerInD1,
  getPublishedCourseRowByIdInD1,
  listOwnerPublishedCoursesInD1,
  listSharedCoursesForUserInD1,
  listUserExportLogsInD1,
  recordExportLogInD1,
  updatePublishedCourseAccessInD1,
  upsertPublishedCourseInD1,
  type StudioDbAccess,
  type StudioDbStatus,
} from './studio.ts';
import {
  buildAuditDigestForPrompt,
  checkCourseSources,
  inspectExternalSourceSafely,
  mergeAuditResults,
  runBuiltInAuditVerificationSuite,
  runStructuralCourseChecks,
  verifyClaimAgainstPageText,
} from './audit.ts';
import { resolveOptionalAuth } from './auth.ts';
import {
  getWorkerBillingOverview,
  getWorkerBillingStatusInfo,
  isPayPalConfigured,
  isStripeConfigured,
  parsePayPalWebhookEvent,
  processVerifiedWebhookD1,
  verifyPayPalWebhookSignature,
  verifyStripeWebhookSignature,
} from './billing.ts';
import {
  checkMonthlyQuotaInD1,
  extractGeminiUsage,
  getAdminMetricsFromD1,
  getCurrentMonthKey,
  getEffectivePlanFromD1,
  ensureFreeUserPlanInD1,
  getPlansFromD1,
  getUserBillingFromD1,
  getUserMonthlyCountersFromD1,
  getUserPlanAssignmentsFromD1,
  isValidUid,
  recordServerErrorInD1,
  recordUsageLogInD1,
  setAuthoritativeUserPlanInD1,
  updateCostRatesInD1,
  updatePlanInD1,
} from './db.ts';
import {
  buildFriendlyApiError,
  createGeminiClient,
  extractFullOutputText,
  extractGroundedSources,
  getHttpStatus,
  isSearchInCooldown,
  isValidCourseShape,
  parseJsonFromText,
  runWithControlledRetries,
  sanitizeString,
  triggerSearchCooldown,
} from './gemini.ts';
import {
  auditResponseSchema,
  courseResponseSchema,
  evaluationResponseSchema,
  presentationResponseSchema,
} from './schemas.ts';
import type { Env, MeteredFeature, VerifiedAuthUser } from './types.ts';

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

async function readJsonBody<T = Record<string, any>>(
  request: Request,
  maxBytes = 2 * 1024 * 1024
): Promise<{ ok: true; data: T; rawBody: string } | { ok: false; response: Response }> {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return {
      ok: false,
      response: json({ error: 'El cuerpo de la solicitud supera el tamaño máximo permitido.' }, 413),
    };
  }
  const rawBody = await request.text();
  if (rawBody.length > maxBytes) {
    return {
      ok: false,
      response: json({ error: 'El cuerpo de la solicitud supera el tamaño máximo permitido.' }, 413),
    };
  }
  if (!rawBody.trim()) {
    return { ok: true, data: {} as T, rawBody };
  }
  try {
    return { ok: true, data: JSON.parse(rawBody) as T, rawBody };
  } catch {
    return {
      ok: false,
      response: json({ error: 'JSON inválido en la solicitud.' }, 400),
    };
  }
}

async function requireAuth(
  request: Request,
  env: Env
): Promise<{ user: VerifiedAuthUser } | { response: Response }> {
  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { response: json({ error: 'Inicia sesión para realizar esta operación.' }, 401) };
  }

  const result = await resolveOptionalAuth(request, env);

  if (!result.user) {
    return { response: json({ error: result.error || 'Sesión inválida o caducada.' }, 401) };
  }

  if (!result.user.isAdmin) {
    await ensureFreeUserPlanInD1(env.DB, result.user.uid);
  }

  return { user: result.user };
}


async function requireAdmin(
  request: Request,
  env: Env
): Promise<{ user: VerifiedAuthUser } | { response: Response }> {
  const auth = await requireAuth(request, env);
  if ('response' in auth) return auth;
  if (!auth.user.isAdmin) {
    return { response: json({ error: 'Acceso restringido a administradores.' }, 403) };
  }
  return auth;
}

async function enforcePlanQuota(
  request: Request,
  env: Env,
  feature: MeteredFeature,
  endpoint: string
): Promise<
  | { uid: string; email: string; plan: PlanConfig; startedAt: number }
  | { response: Response }
> {
  const optional = await resolveOptionalAuth(request, env);
  if (optional.error) {
    return { response: json({ error: optional.error }, 401) };
  }
  const user = optional.user;
  if (!user) {
    return {
      response: json(
        {
          code: 'AUTH_REQUIRED',
          error: 'Inicia sesión para utilizar esta función de ProfesorIA.',
        },
        401
      ),
    };
  }
  if (!user.isAdmin) {
    await ensureFreeUserPlanInD1(env.DB, user.uid);
  }
  const plan = await getEffectivePlanFromD1(env.DB, user.uid, user.isAdmin);
  if (!user.isAdmin) {
    if (feature === 'cursos' && !plan.caracteristicas.cursosPersonalizados) {
      await recordUsageLogInD1(env.DB, {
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
      return {
        response: json(
          {
            code: 'PLAN_UPGRADE_REQUIRED',
            error: `Tu plan ${plan.nombre} solo incluye cursos de demostración. Actualiza a PREMIUM o PRO para crear cursos personalizados.`,
          },
          403
        ),
      };
    }
    if (feature === 'auditorias' && !plan.caracteristicas.auditoriaCursos) {
      await recordUsageLogInD1(env.DB, {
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
      return {
        response: json(
          {
            code: 'PLAN_UPGRADE_REQUIRED',
            error: 'La auditoría completa de cursos está disponible a partir del plan PREMIUM.',
          },
          403
        ),
      };
    }
    const quota = await checkMonthlyQuotaInD1(env.DB, { uid: user.uid, plan, feature });
    if (!quota.allowed) {
      await recordUsageLogInD1(env.DB, {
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
      return {
        response: json(
          {
            code: 'PLAN_QUOTA_EXCEEDED',
            error: quota.reason || 'Has alcanzado el límite mensual de tu plan.',
          },
          403
        ),
      };
    }
  }

  return { uid: user.uid, email: user.email, plan, startedAt: Date.now() };
}

async function handleApiRequest(request: Request, env: Env, url: URL): Promise<Response> {
  const { pathname } = url;
  const method = request.method.toUpperCase();

  // Healthcheck (GET /api/health)
  if (pathname === '/api/health' && method === 'GET') {
    let d1Connected = false;
    try {
      const row = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
      d1Connected = row?.ok === 1;
    } catch {
      d1Connected = false;
    }
    return json({
      ok: d1Connected,
      service: 'ProfesorIA – Aula Virtual',
      runtime: 'cloudflare-workers',
      d1Connected,
      billingLiveEnabled: env.BILLING_LIVE_ENABLED === 'true',
      timestamp: new Date().toISOString(),
    });
  }

  // Public SaaS catalog & billing readiness
  if (pathname === '/api/saas/plans' && method === 'GET') {
    const plans = await getPlansFromD1(env.DB);
    return json({ plans });
  }

  if (pathname === '/api/saas/billing/status' && method === 'GET') {
    return json(getWorkerBillingStatusInfo(env));
  }

  // Authenticated user usage & billing
  if (pathname === '/api/saas/me/usage' && method === 'GET') {
    const auth = await requireAuth(request, env);
    if ('response' in auth) return auth.response;
    const plan = await getEffectivePlanFromD1(env.DB, auth.user.uid, auth.user.isAdmin);
    const monthKey = getCurrentMonthKey();
    const counters = await getUserMonthlyCountersFromD1(env.DB, auth.user.uid, monthKey);
    return json({ monthKey, planId: plan.id, plan, counters });
  }

  if (pathname === '/api/saas/me/billing' && method === 'GET') {
    const auth = await requireAuth(request, env);
    if ('response' in auth) return auth.response;
    const plan = await getEffectivePlanFromD1(env.DB, auth.user.uid, auth.user.isAdmin);
    const billing = await getUserBillingFromD1(env.DB, auth.user.uid);
    return json({
      planId: plan.id,
      plan,
      subscription: billing.subscription,
      payments: billing.payments,
      source: 'worker-d1-authoritative',
      storageEngine: 'cloudflare-d1',
    });
  }

  // Admin routes
  if (pathname === '/api/admin/metrics' && method === 'GET') {
    const auth = await requireAdmin(request, env);
    if ('response' in auth) return auth.response;
    const plans = await getPlansFromD1(env.DB);
    return json(await getAdminMetricsFromD1(env.DB, plans));
  }

  if (pathname === '/api/admin/plans' && method === 'GET') {
    const auth = await requireAdmin(request, env);
    if ('response' in auth) return auth.response;
    return json({ plans: await getPlansFromD1(env.DB) });
  }

  const adminPlanMatch = pathname.match(/^\/api\/admin\/plans\/(free|premium|pro)$/);
  if (adminPlanMatch && method === 'PUT') {
    const auth = await requireAdmin(request, env);
    if ('response' in auth) return auth.response;
    const body = await readJsonBody<PlanConfig>(request);
    if (!body.ok) return body.response;
    try {
      const planId = adminPlanMatch[1] as PlanId;
      const plans = await updatePlanInD1(env.DB, { ...body.data, id: planId });
      return json({ plans });
    } catch (err: any) {
      return json({ error: err?.message || 'No se pudo actualizar el plan.' }, 400);
    }
  }

  if (pathname === '/api/admin/users/plans' && method === 'GET') {
    const auth = await requireAdmin(request, env);
    if ('response' in auth) return auth.response;
    return json({ assignments: await getUserPlanAssignmentsFromD1(env.DB) });
  }

  const adminUserPlanMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/plan$/);
  if (adminUserPlanMatch && method === 'PUT') {
    const auth = await requireAdmin(request, env);
    if ('response' in auth) return auth.response;
    const targetUid = decodeURIComponent(adminUserPlanMatch[1]).trim();
    if (!isValidUid(targetUid)) {
      return json({ error: 'UID de usuario inválido.' }, 400);
    }
    const body = await readJsonBody<{ planId?: string }>(request);
    if (!body.ok) return body.response;
    const planId = String(body.data?.planId || '') as PlanId;
    if (planId !== 'free' && planId !== 'premium' && planId !== 'pro') {
      return json({ error: 'Plan inválido.' }, 400);
    }
    await setAuthoritativeUserPlanInD1(env.DB, targetUid, planId, auth.user.email || auth.user.uid);
    return json({ uid: targetUid, planId });
  }

  if (pathname === '/api/admin/cost-rates' && method === 'PUT') {
    const auth = await requireAdmin(request, env);
    if ('response' in auth) return auth.response;
    const body = await readJsonBody<{ input?: number; output?: number }>(request);
    if (!body.ok) return body.response;
    const rates = await updateCostRatesInD1(env.DB, {
      input: Number(body.data?.input),
      output: Number(body.data?.output),
    });
    return json({ rates });
  }

  if (pathname === '/api/admin/billing/overview' && method === 'GET') {
    const auth = await requireAdmin(request, env);
    if ('response' in auth) return auth.response;
    return json(await getWorkerBillingOverview(env));
  }

  // Webhook endpoint (PayPal Business / Stripe) - fail-closed
  const webhookMatch = pathname.match(/^\/api\/billing\/webhook\/(paypal|stripe)$/i);
  if (webhookMatch) {
    if (method !== 'POST') {
      return json({ error: 'Método no permitido. Usa POST.' }, 405);
    }
    const provider = webhookMatch[1].toLowerCase() as 'paypal' | 'stripe';
    const configured = provider === 'paypal' ? isPayPalConfigured(env) : isStripeConfigured(env);
    if (env.BILLING_LIVE_ENABLED !== 'true' || !configured) {
      return json(
        {
          code: 'BILLING_DISABLED',
          error:
            'La pasarela de pagos reales está desactivada hasta completar la configuración comercial y legal.',
        },
        503
      );
    }

    const rawBody = await request.text();
    if (!rawBody.trim()) {
      return json({ error: 'Cuerpo del webhook vacío.' }, 400);
    }

    const verified =
      provider === 'paypal'
        ? await verifyPayPalWebhookSignature(
            rawBody,
            {
              paypalTransmissionId: request.headers.get('paypal-transmission-id'),
              paypalTransmissionTime: request.headers.get('paypal-transmission-time'),
              paypalCertUrl: request.headers.get('paypal-cert-url'),
              paypalAuthAlgo: request.headers.get('paypal-auth-algo'),
              paypalTransmissionSig: request.headers.get('paypal-transmission-sig'),
            },
            env
          )
        : await verifyStripeWebhookSignature(rawBody, request.headers.get('stripe-signature'), env);

    if (!verified) {
      await recordServerErrorInD1(env.DB, {
        endpoint: `/api/billing/webhook/${provider}`,
        code: 'INVALID_WEBHOOK_SIG',
        message: 'Firma de webhook rechazada.',
      });
      return json({ error: 'Firma de webhook inválida.' }, 400);
    }

    const parsedEvent = provider === 'paypal' ? parsePayPalWebhookEvent(rawBody, env) : null;
    if (!parsedEvent) {
      return json({ received: true, processed: false });
    }

    const outcome = await processVerifiedWebhookD1(env, parsedEvent, rawBody);
    if (outcome.duplicate) {
      return json({ received: true, duplicate: true, eventId: outcome.event.eventId });
    }

    return json({
      received: true,
      processed: true,
      eventId: outcome.event.eventId,
      type: outcome.event.type,
      authorityMode: 'worker-d1-authoritative',
      storageEngine: 'cloudflare-d1',
      firestoreSyncPendingOwnership: true,
    });
  }

  // 1. Generar curso completo
  if (pathname === '/api/courses/generate' && method === 'POST') {
    const quota = await enforcePlanQuota(request, env, 'cursos', '/api/courses/generate');
    if ('response' in quota) return quota.response;
    const body = await readJsonBody(request);
    if (!body.ok) return body.response;

    const tema = sanitizeString(body.data?.tema, 200);
    const nivel = sanitizeString(body.data?.nivel, 40);
    const perfil = sanitizeString(body.data?.perfil, 200);
    const objetivo = sanitizeString(body.data?.objetivo, 260);
    const tiempoDisponible = sanitizeString(body.data?.tiempoDisponible, 160);
    const formato = sanitizeString(body.data?.formato, 80);
    const proyectoIntegrador = sanitizeString(body.data?.proyectoIntegrador, 320);
    const rawModalidad = sanitizeString(body.data?.modalidad, 30);
    const modalidad: CourseModality =
      rawModalidad === 'propio' || rawModalidad === 'corporativo' ? rawModalidad : 'personal';
    const organizacion = sanitizeString(body.data?.organizacion, 120);

    if (!tema || !nivel || !perfil || !objetivo || !tiempoDisponible || !formato) {
      return json(
        {
          code: 'VALIDATION_ERROR',
          error: 'Por favor, completa todos los campos del formulario antes de diseñar el curso.',
        },
        400
      );
    }
    if (!env.GEMINI_API_KEY) {
      return json(
        {
          code: 'MISSING_API_KEY',
          error: 'Falta configurar GEMINI_API_KEY en los secretos de Cloudflare Workers.',
        },
        500
      );
    }

    const ai = createGeminiClient(env);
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

    const callWithoutSearch = () =>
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

      if (isSearchInCooldown()) {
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
          if (
            status === 429 &&
            (errMsg.includes('quota') || errMsg.includes('rate') || errMsg.includes('429'))
          ) {
            triggerSearchCooldown();
            notaBusquedaWeb =
              'La búsqueda web en vivo no estaba disponible por límite de cuota en tu plan actual. Las referencias listadas son recomendaciones bibliográficas del temario sin enlaces verificados automáticamente.';
            interaction = await callWithoutSearch();
          } else if (
            status === 400 &&
            (errMsg.includes('response_format') ||
              errMsg.includes('schema') ||
              errMsg.includes('json') ||
              errMsg.includes('tool'))
          ) {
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
        return json(
          {
            code: 'EMPTY_RESPONSE',
            error: 'No se recibió contenido al diseñar el curso. Inténtalo de nuevo en unos segundos.',
          },
          502
        );
      }
      const parsed = parseJsonFromText(rawText);
      if (!isValidCourseShape(parsed)) {
        return json(
          {
            code: 'INVALID_STRUCTURE',
            error: 'La estructura del curso recibido estaba incompleta. Vuelve a intentarlo.',
          },
          502
        );
      }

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
      if (notaBusquedaWeb) parsed.notaBusquedaWeb = notaBusquedaWeb;
      parsed.creadoEn = new Date().toISOString();

      const usage = extractGeminiUsage(interaction, userPrompt, rawText);
      await recordUsageLogInD1(env.DB, {
        uid: quota.uid,
        email: quota.email,
        planId: quota.plan.id,
        endpoint: '/api/courses/generate',
        model: 'gemini-helium',
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        tokenSource: usage.tokenSource,
        status: 'ok',
        durationMs: Date.now() - quota.startedAt,
      });
      return json(parsed);
    } catch (err: any) {
      const mapped = buildFriendlyApiError(err, 'diseñar el curso');
      await recordServerErrorInD1(env.DB, {
        endpoint: '/api/courses/generate',
        uid: quota.uid,
        planId: quota.plan.id,
        code: mapped.code,
        message: String(err?.message || mapped.error),
      });
      await recordUsageLogInD1(env.DB, {
        uid: quota.uid,
        email: quota.email,
        planId: quota.plan.id,
        endpoint: '/api/courses/generate',
        model: 'gemini-helium',
        inputTokens: 0,
        outputTokens: 0,
        tokenSource: 'estimated',
        status: 'error',
        durationMs: Date.now() - quota.startedAt,
      });
      return json({ code: mapped.code, error: mapped.error }, mapped.status);
    }
  }

  // 2. Profesor IA contextual dentro de cada lección
  if (pathname === '/api/tutor/chat' && method === 'POST') {
    const quota = await enforcePlanQuota(request, env, 'tutor', '/api/tutor/chat');
    if ('response' in quota) return quota.response;
    if (!env.GEMINI_API_KEY) {
      return json(
        {
          code: 'MISSING_API_KEY',
          error: 'Falta configurar GEMINI_API_KEY en los secretos de Cloudflare Workers.',
        },
        500
      );
    }
    const body = await readJsonBody(request);
    if (!body.ok) return body.response;

    const courseTitle = sanitizeString(body.data?.courseTitle, 200);
    const nivel = sanitizeString(body.data?.nivel, 40);
    const lessonTitle = sanitizeString(body.data?.lessonTitle, 200);
    const lessonSummary = sanitizeString(body.data?.lessonSummary, 1800);
    const projectTitle = sanitizeString(body.data?.projectTitle, 220);
    const projectDesc = sanitizeString(body.data?.projectDescription, 500);
    const message = sanitizeString(body.data?.message, 2500);
    const history = Array.isArray(body.data?.history) ? body.data.history.slice(-8) : [];

    if (!message) {
      return json(
        { code: 'VALIDATION_ERROR', error: 'Escribe tu pregunta o borrador antes de enviarlo.' },
        400
      );
    }

    const historyLines = history
      .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m?.content === 'string')
      .map((m: any) => `${m.role === 'user' ? 'Alumno' : 'ProfesorIA'}: ${sanitizeString(m.content, 1200)}`)
      .join('\n\n');

    const input = [
      'CONTEXTO DEL AULA:',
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
      const ai = createGeminiClient(env);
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
        return json(
          { code: 'EMPTY_RESPONSE', error: 'No se pudo generar la respuesta del tutor.' },
          502
        );
      }
      const usage = extractGeminiUsage(interaction, input, reply);
      await recordUsageLogInD1(env.DB, {
        uid: quota.uid,
        email: quota.email,
        planId: quota.plan.id,
        endpoint: '/api/tutor/chat',
        model: 'gemini-helium',
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        tokenSource: usage.tokenSource,
        status: 'ok',
        durationMs: Date.now() - quota.startedAt,
      });
      return json({ reply });
    } catch (err: any) {
      const mapped = buildFriendlyApiError(err, 'responder tu consulta');
      await recordServerErrorInD1(env.DB, {
        endpoint: '/api/tutor/chat',
        uid: quota.uid,
        planId: quota.plan.id,
        code: mapped.code,
        message: String(err?.message || mapped.error),
      });
      return json({ code: mapped.code, error: mapped.error }, mapped.status);
    }
  }

  // 3. Evaluación real de entregas
  if (pathname === '/api/activities/evaluate' && method === 'POST') {
    const quota = await enforcePlanQuota(request, env, 'evaluaciones', '/api/activities/evaluate');
    if ('response' in quota) return quota.response;
    if (!env.GEMINI_API_KEY) {
      return json(
        {
          code: 'MISSING_API_KEY',
          error: 'Falta configurar GEMINI_API_KEY en los secretos de Cloudflare Workers.',
        },
        500
      );
    }
    const body = await readJsonBody(request);
    if (!body.ok) return body.response;

    const kind = body.data?.kind === 'reto' ? 'reto' : 'actividad';
    const lessonTitle = sanitizeString(body.data?.lessonTitle, 200);
    const blockTitle = sanitizeString(body.data?.blockTitle, 200);
    const consigna = sanitizeString(body.data?.consigna, 1200);
    const entregable = sanitizeString(body.data?.entregable, 600);
    const nivel = sanitizeString(body.data?.nivel, 40) || 'Intermedio';
    const projectTitle = sanitizeString(body.data?.projectTitle, 220);
    const submissionText = sanitizeString(body.data?.submissionText, 6000);
    const rawCriterios = Array.isArray(body.data?.criterios) ? body.data.criterios : [];
    const criterios = rawCriterios
      .map((c: unknown) => sanitizeString(c, 220))
      .filter(Boolean)
      .slice(0, 6);

    if (submissionText.length < 15) {
      return json(
        {
          code: 'SUBMISSION_TOO_SHORT',
          error:
            'Tu entrega es demasiado breve para poder evaluarla. Desarrolla tu respuesta con al menos una idea clara antes de enviarla.',
        },
        400
      );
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
      const ai = createGeminiClient(env);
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
      const score =
        typeof parsed?.puntuacion === 'number'
          ? Math.max(0, Math.min(100, Math.round(parsed.puntuacion)))
          : 0;
      const usage = extractGeminiUsage(interaction, input, rawText);
      await recordUsageLogInD1(env.DB, {
        uid: quota.uid,
        email: quota.email,
        planId: quota.plan.id,
        endpoint: '/api/activities/evaluate',
        model: 'gemini-helium',
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        tokenSource: usage.tokenSource,
        status: 'ok',
        durationMs: Date.now() - quota.startedAt,
      });
      return json({
        aprobado: Boolean(parsed?.aprobado && score >= 60),
        puntuacion: score,
        resumen: sanitizeString(parsed?.resumen, 600),
        criterios: Array.isArray(parsed?.criterios) ? parsed.criterios : [],
        erroresDetectados: Array.isArray(parsed?.erroresDetectados) ? parsed.erroresDetectados : [],
        mejorasSugeridas: Array.isArray(parsed?.mejorasSugeridas) ? parsed.mejorasSugeridas : [],
        evaluadoEn: new Date().toISOString(),
      });
    } catch (err: any) {
      const mapped = buildFriendlyApiError(err, 'evaluar tu entrega');
      await recordServerErrorInD1(env.DB, {
        endpoint: '/api/activities/evaluate',
        uid: quota.uid,
        planId: quota.plan.id,
        code: mapped.code,
        message: String(err?.message || mapped.error),
      });
      return json({ code: mapped.code, error: mapped.error }, mapped.status);
    }
  }

  // 4. Presentación del proyecto final
  if (pathname === '/api/projects/presentation' && method === 'POST') {
    const quota = await enforcePlanQuota(request, env, 'presentaciones', '/api/projects/presentation');
    if ('response' in quota) return quota.response;
    if (!env.GEMINI_API_KEY) {
      return json(
        {
          code: 'MISSING_API_KEY',
          error: 'Falta configurar GEMINI_API_KEY en los secretos de Cloudflare Workers.',
        },
        500
      );
    }
    const body = await readJsonBody(request);
    if (!body.ok) return body.response;

    const courseTitle = sanitizeString(body.data?.courseTitle, 200);
    const nivel = sanitizeString(body.data?.nivel, 40) || 'Intermedio';
    const projectTitle = sanitizeString(body.data?.projectTitle, 240);
    const projectDescription = sanitizeString(body.data?.projectDescription, 600);
    const examScore = sanitizeString(body.data?.examScore, 80);
    const rawPortfolio = Array.isArray(body.data?.portfolioItems) ? body.data.portfolioItems : [];

    const portfolioSummary = rawPortfolio
      .slice(0, 30)
      .map((item: any, idx: number) => {
        const kindLabel = item?.kind === 'reto' ? 'Reto del proyecto' : 'Actividad práctica';
        return `${idx + 1}. [${item?.lessonCode || ''}] ${item?.tituloBloque || kindLabel} (${kindLabel}, nota: ${item?.puntuacion ?? 'N/D'}/100, aprobado: ${item?.aprobado ? 'Sí' : 'No'})\nExtracto: ${sanitizeString(item?.textoEntregado, 420)}`;
      })
      .join('\n\n');

    const input = [
      'Genera la presentación final del proyecto integrador del alumno.',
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
      const ai = createGeminiClient(env);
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
      await recordUsageLogInD1(env.DB, {
        uid: quota.uid,
        email: quota.email,
        planId: quota.plan.id,
        endpoint: '/api/projects/presentation',
        model: 'gemini-helium',
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        tokenSource: usage.tokenSource,
        status: 'ok',
        durationMs: Date.now() - quota.startedAt,
      });
      return json({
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
          fortalezas: Array.isArray(parsed?.evaluacionFinal?.fortalezas)
            ? parsed.evaluacionFinal.fortalezas
            : [],
          siguientesPasos: Array.isArray(parsed?.evaluacionFinal?.siguientesPasos)
            ? parsed.evaluacionFinal.siguientesPasos
            : [],
        },
        generadaEn: new Date().toISOString(),
      });
    } catch (err: any) {
      const mapped = buildFriendlyApiError(err, 'generar la presentación del proyecto');
      await recordServerErrorInD1(env.DB, {
        endpoint: '/api/projects/presentation',
        uid: quota.uid,
        planId: quota.plan.id,
        code: mapped.code,
        message: String(err?.message || mapped.error),
      });
      return json({ code: mapped.code, error: mapped.error }, mapped.status);
    }
  }

  // 5. Auditoría completa de calidad
  if (pathname === '/api/courses/audit' && method === 'POST') {
    const quota = await enforcePlanQuota(request, env, 'auditorias', '/api/courses/audit');
    if ('response' in quota) return quota.response;
    if (!env.GEMINI_API_KEY) {
      return json(
        {
          code: 'MISSING_API_KEY',
          error: 'Falta configurar GEMINI_API_KEY en los secretos de Cloudflare Workers.',
        },
        500
      );
    }
    const body = await readJsonBody(request);
    if (!body.ok) return body.response;
    const course = body.data?.course as GeneratedCourse | undefined;
    if (!isValidCourseShape(course)) {
      return json(
        {
          code: 'INVALID_COURSE',
          error: 'Los datos del curso están incompletos para ejecutar la auditoría.',
        },
        400
      );
    }

    const courseFuentes: CourseReference[] = Array.isArray(course!.fuentes) ? course!.fuentes : [];
    const existingWebUrls = new Set(
      (Array.isArray(course!.fuentesWeb) ? course!.fuentesWeb : [])
        .map((s) => s?.url)
        .filter((u): u is string => typeof u === 'string' && u.startsWith('http'))
    );

    try {
      const structural = runStructuralCourseChecks(course!);
      let verificacionWebDisponible = false;
      let notaVerificacionWeb: string | undefined;
      const groundedFromAudit: Array<{ url: string; title?: string }> = [];
      const ai = createGeminiClient(env);

      if (isSearchInCooldown()) {
        notaVerificacionWeb =
          'La verificación externa mediante búsqueda web en vivo no está disponible temporalmente por límite de cuota.';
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
            for (const item of found) existingWebUrls.add(item.url);
          } else {
            notaVerificacionWeb =
              'La búsqueda web no devolvió citas externas verificables para las referencias de este curso.';
          }
        } catch (searchErr: any) {
          const status = getHttpStatus(searchErr);
          const errMsg = String(searchErr?.message || '').toLowerCase();
          if (
            status === 429 &&
            (errMsg.includes('quota') || errMsg.includes('rate') || errMsg.includes('429'))
          ) {
            triggerSearchCooldown();
            notaVerificacionWeb =
              'La búsqueda web en vivo alcanzó el límite de cuota de tu plan actual.';
          } else {
            notaVerificacionWeb =
              'No se pudo completar la verificación web externa en este momento.';
          }
        }
      }

      const { entries: sourceEntries, pageTextByUrl, checkedAt: sourcesCheckedAt } =
        await checkCourseSources(courseFuentes, existingWebUrls);

      const digest = buildAuditDigestForPrompt(course!);
      const aiInteraction = await runWithControlledRetries(
        () =>
          ai.interactions.create({
            model: 'gemini-helium',
            system_instruction: COURSE_AUDITOR_PROMPT,
            input: `Audita el siguiente curso completo antes de su publicación:\n\n${digest}`,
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
      const report = mergeAuditResults({
        structural,
        sourceEntries,
        pageTextByUrl,
        sourcesCheckedAt,
        aiParsed,
        verificacionWebDisponible,
        notaVerificacionWeb,
        groundedUrls: [...(Array.isArray(course!.fuentesWeb) ? course!.fuentesWeb : []), ...groundedFromAudit],
        courseSources: courseFuentes,
        previousAuditEntry: body.data?.previousAuditEntry as AuditHistoryEntry | undefined,
      });

      const usage = extractGeminiUsage(aiInteraction, digest, rawText);
      await recordUsageLogInD1(env.DB, {
        uid: quota.uid,
        email: quota.email,
        planId: quota.plan.id,
        endpoint: '/api/courses/audit',
        model: 'gemini-helium',
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        tokenSource: usage.tokenSource,
        status: 'ok',
        durationMs: Date.now() - quota.startedAt,
      });
      return json({ report });
    } catch (err: any) {
      const mapped = buildFriendlyApiError(err, 'auditar el curso');
      await recordServerErrorInD1(env.DB, {
        endpoint: '/api/courses/audit',
        uid: quota.uid,
        planId: quota.plan.id,
        code: mapped.code,
        message: String(err?.message || mapped.error),
      });
      return json({ code: mapped.code, error: mapped.error }, mapped.status);
    }
  }

  // 6. Comprobación rápida de enlaces HTTP reales
  if (pathname === '/api/courses/audit/links' && method === 'POST') {
    const body = await readJsonBody(request);
    if (!body.ok) return body.response;
    const fuentes = Array.isArray(body.data?.fuentes) ? (body.data.fuentes as CourseReference[]) : [];
    const verifiedUrlsInput = Array.isArray(body.data?.verifiedUrls) ? body.data.verifiedUrls : [];
    const knownVerifiedUrls = new Set<string>(
      verifiedUrlsInput.filter((u: unknown): u is string => typeof u === 'string' && u.startsWith('http'))
    );
    const { entries, checkedAt } = await checkCourseSources(fuentes, knownVerifiedUrls);
    const enlacesRotos = entries.filter(
      (f) =>
        f.estadoEnlace === 'roto' ||
        f.estadoEnlace === 'error_conexion' ||
        f.estadoEnlace === 'no_permitido'
    );
    return json({
      fuentesAuditadas: entries,
      enlacesRotos,
      ultimaComprobacionFuentesEn: checkedAt,
    });
  }

  // 7. Verificación puntual de afirmación
  if (pathname === '/api/courses/audit/claim-check' && method === 'POST') {
    const body = await readJsonBody(request);
    if (!body.ok) return body.response;
    const claim = sanitizeString(body.data?.afirmacion, 600);
    const candidateUrl = sanitizeString(body.data?.sourceUrl, 500);
    if (claim.length < 10) {
      return json(
        { code: 'VALIDATION_ERROR', error: 'La afirmación es demasiado corta para comprobarla.' },
        400
      );
    }
    const checkedAt = new Date().toISOString();
    if (candidateUrl) {
      const inspected = await inspectExternalSourceSafely(candidateUrl);
      if (!inspected.paginaExiste || !inspected.contenidoAccesible) {
        return json({
          verificadaExternamente: false,
          webDisponible: false,
          estado: 'no_verificada',
          origenEvidencia: 'sin_evidencia_externa',
          metodo: 'inspeccion_contenido_fuente',
          nota: inspected.motivoInaccesible || inspected.detalle,
          fuentes: [],
          ultimaComprobacionEn: checkedAt,
        });
      }
      const match = verifyClaimAgainstPageText(claim, inspected.plainText);
      return json({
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
    }
    if (!env.GEMINI_API_KEY) {
      return json(
        {
          code: 'MISSING_API_KEY',
          error: 'Falta configurar GEMINI_API_KEY en los secretos de Cloudflare Workers.',
        },
        500
      );
    }
    if (isSearchInCooldown()) {
      return json({
        verificadaExternamente: false,
        webDisponible: false,
        estado: 'no_verificada',
        origenEvidencia: 'sin_evidencia_externa',
        metodo: 'verificacion_web_externa',
        nota: 'La búsqueda web en vivo no está disponible por límite de cuota en tu plan actual.',
        fuentes: [],
        ultimaComprobacionEn: checkedAt,
      });
    }
    try {
      const ai = createGeminiClient(env);
      const interaction = await runWithControlledRetries(
        () =>
          ai.interactions.create({
            model: 'gemini-helium',
            system_instruction:
              'Contrasta esta afirmación con fuentes externas primarias u oficiales usando búsqueda web real. Responde de forma concisa en español de España SIN inventar enlaces ni citas.',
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
      let verifiedExcerpt: string | undefined;
      let computedState: 'verificada' | 'parcialmente_respaldada' | 'no_verificada' | 'contradicha' =
        'no_verificada';
      let origenEvidencia: 'pagina_real_extraida' | 'busqueda_web_externa' | 'sin_evidencia_externa' =
        'sin_evidencia_externa';
      if (sources.length > 0) {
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
      return json({
        verificadaExternamente: computedState === 'verificada',
        webDisponible: true,
        estado: computedState,
        origenEvidencia,
        metodo:
          origenEvidencia === 'pagina_real_extraida'
            ? 'inspeccion_contenido_fuente'
            : 'verificacion_web_externa',
        evidenciaFragmento: verifiedExcerpt,
        nota:
          note ||
          'No se obtuvieron citas externas verificables; la afirmación sigue marcada como no verificada.',
        fuentes: sources.slice(0, 5),
        ultimaComprobacionEn: checkedAt,
      });
    } catch (err: any) {
      const status = getHttpStatus(err);
      const errMsg = String(err?.message || '').toLowerCase();
      if (
        status === 429 &&
        (errMsg.includes('quota') || errMsg.includes('rate') || errMsg.includes('429'))
      ) {
        triggerSearchCooldown();
        return json({
          verificadaExternamente: false,
          webDisponible: false,
          estado: 'no_verificada',
          origenEvidencia: 'sin_evidencia_externa',
          metodo: 'verificacion_web_externa',
          nota: 'La cuota de búsqueda web en vivo está temporalmente agotada.',
          fuentes: [],
          ultimaComprobacionEn: checkedAt,
        });
      }
      const mapped = buildFriendlyApiError(err, 'contrastar la afirmación');
      return json({ code: mapped.code, error: mapped.error }, mapped.status);
    }
  }

  // 8. Batería de pruebas automáticas del sistema de verificación
  if (pathname === '/api/courses/audit/run-tests' && method === 'POST') {
    const result = await runBuiltInAuditVerificationSuite();
    return json(result);
  }

  // 9. Exportaciones reales de cursos (PDF, DOCX, PPTX, SCORM) — validación estricta en servidor
  if (pathname === '/api/courses/exports/history' && method === 'GET') {
    const auth = await requireAuth(request, env);
    if ('response' in auth) return auth.response;
    const logs = await listUserExportLogsInD1(env.DB, auth.user.uid);
    return json({ exports: logs });
  }

  if (pathname === '/api/courses/export' && method === 'POST') {
    const auth = await requireAuth(request, env);
    if ('response' in auth) return auth.response;

    const body = await readJsonBody<{
      format?: string;
      course?: GeneratedCourse;
      courseId?: string;
      ownerUid?: string;
      includeAnswerKey?: boolean;
    }>(request, 3 * 1024 * 1024);
    if (!body.ok) return body.response;

    const format = normalizeExportFormat(body.data?.format);
    if (!format) {
      return json(
        {
          code: 'INVALID_FORMAT',
          error: 'Formato de exportación no válido. Usa pdf, docx, pptx o scorm.',
        },
        400
      );
    }

        const courseId =
      typeof body.data?.courseId === 'string'
        ? body.data.courseId.trim()
        : '';

    const plan = await getEffectivePlanFromD1(
      env.DB,
      auth.user.uid,
      auth.user.isAdmin
    );

    if (!courseId) {
      return json(
        {
          code: 'COURSE_ID_REQUIRED',
          error: 'Debes seleccionar un curso publicado para exportarlo.',
        },
        400
      );
    }

    const published = await getPublishedCourseDetailForViewerInD1(
      env.DB,
      courseId,
      auth.user.uid,
      auth.user.email,
      auth.user.emailVerified,
      auth.user.isAdmin
    );

    if (!published.ok) {
      return json(
        {
          code: 'COURSE_ACCESS_DENIED',
          error: published.error,
        },
        published.status
      );
    }

    if (published.detail.status !== 'published') {
      return json(
        {
          code: 'COURSE_NOT_PUBLISHED',
          error: 'Solo puedes exportar cursos publicados.',
        },
        403
      );
    }

    const course = published.detail.course;

    if (!isValidCourseShape(course)) {
      return json(
        {
          code: 'INVALID_STORED_COURSE',
          error: 'El curso guardado no tiene una estructura válida.',
        },
        500
      );
    }
    // Ownership enforcement: never allow exporting another user's private or published course
    if (declaredOwnerUid && declaredOwnerUid !== auth.user.uid && !auth.user.isAdmin) {
      await recordExportLogInD1(env.DB, {
        uid: auth.user.uid,
        email: auth.user.email,
        planId: plan.id,
        courseId,
        courseTitle: course.titulo,
        format,
        status: 'blocked_owner',
        errorCode: 'FORBIDDEN_OWNER',
      });
      return json(
        {
          code: 'FORBIDDEN_OWNER',
          error: 'No tienes permiso para exportar cursos privados de otro usuario.',
        },
        403
      );
    }

    if (courseId) {
      const existingPub = await getPublishedCourseRowByIdInD1(env.DB, courseId);
      if (existingPub && existingPub.owner_uid !== auth.user.uid && !auth.user.isAdmin) {
        await recordExportLogInD1(env.DB, {
          uid: auth.user.uid,
          email: auth.user.email,
          planId: plan.id,
          courseId,
          courseTitle: existingPub.titulo,
          format,
          status: 'blocked_owner',
          errorCode: 'FORBIDDEN_OWNER',
        });
        return json(
          {
            code: 'FORBIDDEN_OWNER',
            error: 'Solo el propietario del curso puede exportarlo.',
          },
          403
        );
      }
    }

    // Server-side plan check (FREE: none, PREMIUM: pdf/docx/pptx, PRO/Admin: all + scorm)
    const perm = checkExportPermission({
      planId: plan.id,
      plan,
      isAdmin: auth.user.isAdmin,
      format,
    });
    if (!perm.allowed) {
      await recordExportLogInD1(env.DB, {
        uid: auth.user.uid,
        email: auth.user.email,
        planId: plan.id,
        courseId,
        courseTitle: course.titulo,
        format,
        status: 'blocked_plan',
        errorCode: 'PLAN_UPGRADE_REQUIRED',
      });
      return json(
        {
          code: 'PLAN_UPGRADE_REQUIRED',
          requiredPlan: perm.requiredPlan,
          error: perm.reason || 'Tu plan actual no permite esta exportación.',
        },
        403
      );
    }

    try {
      const exported = await generateCourseExport(course, format, {
        ownerName: auth.user.name || auth.user.email || course.estudio?.organizacion,
        includeAnswerKey: body.data?.includeAnswerKey !== false,
      });

      await recordExportLogInD1(env.DB, {
        uid: auth.user.uid,
        email: auth.user.email,
        planId: plan.id,
        courseId,
        courseTitle: course.titulo,
        format,
        status: 'ok',
        sizeBytes: exported.bytes.byteLength,
      });

      return new Response(exported.bytes.slice() as unknown as BodyInit, {
        status: 200,
        headers: {
          'content-type': exported.contentType,
          'content-disposition': `attachment; filename="${exported.filename}"`,
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
        },
      });
    } catch (err: any) {
      await recordExportLogInD1(env.DB, {
        uid: auth.user.uid,
        email: auth.user.email,
        planId: plan.id,
        courseId,
        courseTitle: course.titulo,
        format,
        status: 'error',
        errorCode: 'EXPORT_FAILED',
      });
      await recordServerErrorInD1(env.DB, {
        endpoint: '/api/courses/export',
        uid: auth.user.uid,
        planId: plan.id,
        code: 'EXPORT_FAILED',
        message: String(err?.message || 'Error al generar archivo exportado'),
      });
      return json(
        {
          code: 'EXPORT_FAILED',
          error: 'No se pudo generar el archivo de exportación. Inténtalo de nuevo.',
        },
        500
      );
    }
  }

  // 10. Publicación de cursos y gestión de acceso de alumnos (D1)
  if (pathname === '/api/studio/courses/publish' && method === 'POST') {
    const auth = await requireAuth(request, env);
    if ('response' in auth) return auth.response;

    const body = await readJsonBody<{
      id?: string;
      course?: GeneratedCourse;
      modalidad?: string;
      organizacion?: string;
      status?: string;
      accessMode?: string;
      allowedEmails?: string[] | string;
    }>(request, 3 * 1024 * 1024);
    if (!body.ok) return body.response;

    if (!isValidCourseShape(body.data?.course)) {
      return json({ error: 'Datos del curso incompletos o inválidos.' }, 400);
    }
    const plan = await getEffectivePlanFromD1(
      env.DB,
      auth.user.uid,
      auth.user.isAdmin
    );

    if (!plan.caracteristicas.cursosPersonalizados) {
      return json(
        {
          code: 'PLAN_UPGRADE_REQUIRED',
          error: 'Tu plan FREE solo permite cursos de demostración. Necesitas PREMIUM o PRO para publicar cursos personalizados.',
        },
        403
      );
    }
    const id = sanitizeString(body.data?.id, 120) || `pub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const modalidadRaw = String(body.data?.modalidad || body.data.course.estudio?.modalidad || 'personal');
    const modalidad: CourseModality =
      modalidadRaw === 'propio' || modalidadRaw === 'corporativo' ? modalidadRaw : 'personal';
    const statusRaw = String(body.data?.status || 'draft');
    const status: StudioDbStatus =
      statusRaw === 'published' || statusRaw === 'archived' ? statusRaw : 'draft';
    const accessRaw = String(body.data?.accessMode || 'private');
    const accessMode: StudioDbAccess =
      accessRaw === 'link' || accessRaw === 'restricted' ? accessRaw : 'private';
    const organizacion = sanitizeString(body.data?.organizacion || body.data.course.estudio?.organizacion, 120);
    const allowedEmails = sanitizeAllowedEmails(body.data?.allowedEmails);

    const saved = await upsertPublishedCourseInD1(env.DB, {
      id,
      ownerUid: auth.user.uid,
      ownerEmail: auth.user.email,
      ownerName: auth.user.name,
      isAdmin: auth.user.isAdmin,
      course: body.data.course,
      modalidad,
      organizacion,
      status,
      accessMode,
      allowedEmails,
    });
    if (!saved.ok) {
      return json({ error: saved.error }, saved.status);
    }
    return json({ course: saved.summary });
  }

  if (pathname === '/api/studio/courses/mine' && method === 'GET') {
    const auth = await requireAuth(request, env);
    if ('response' in auth) return auth.response;
    const courses = await listOwnerPublishedCoursesInD1(env.DB, auth.user.uid, auth.user.isAdmin);
    return json({ courses });
  }

  if (pathname === '/api/studio/courses/shared' && method === 'GET') {
    const auth = await requireAuth(request, env);
    if ('response' in auth) return auth.response;
    const courses = await listSharedCoursesForUserInD1(
      env.DB,
      auth.user.uid,
      auth.user.email,
      auth.user.emailVerified,
      auth.user.isAdmin
    );
    return json({ courses });
  }

  const studioAccessMatch = pathname.match(/^\/api\/studio\/courses\/([^/]+)\/access$/);
  if (studioAccessMatch && method === 'PUT') {
    const auth = await requireAuth(request, env);
    if ('response' in auth) return auth.response;
    const courseId = decodeURIComponent(studioAccessMatch[1]).trim();
    const body = await readJsonBody<{
      status?: string;
      accessMode?: string;
      allowedEmails?: string[] | string;
    }>(request);
    if (!body.ok) return body.response;
    const statusRaw = String(body.data?.status || 'draft');
    const status: StudioDbStatus =
      statusRaw === 'published' || statusRaw === 'archived' ? statusRaw : 'draft';
    const accessRaw = String(body.data?.accessMode || 'private');
    const accessMode: StudioDbAccess =
      accessRaw === 'link' || accessRaw === 'restricted' ? accessRaw : 'private';
    const allowedEmails = sanitizeAllowedEmails(body.data?.allowedEmails);
    const updated = await updatePublishedCourseAccessInD1(env.DB, {
      courseId,
      requesterUid: auth.user.uid,
      isAdmin: auth.user.isAdmin,
      status,
      accessMode,
      allowedEmails,
    });
    if (!updated.ok) return json({ error: updated.error }, updated.status);
    return json({ course: updated.summary });
  }

  const studioCourseMatch = pathname.match(/^\/api\/studio\/courses\/([^/]+)$/);
  if (studioCourseMatch && method === 'GET') {
    const auth = await requireAuth(request, env);
    if ('response' in auth) return auth.response;
    const courseId = decodeURIComponent(studioCourseMatch[1]).trim();
    const res = await getPublishedCourseDetailForViewerInD1(
      env.DB,
      courseId,
      auth.user.uid,
      auth.user.email,
      auth.user.emailVerified,
      auth.user.isAdmin
    );
    if (!res.ok) return json({ error: res.error }, res.status);
    return json({ course: res.detail });
  }

  if (studioCourseMatch && method === 'DELETE') {
    const auth = await requireAuth(request, env);
    if ('response' in auth) return auth.response;
    const courseId = decodeURIComponent(studioCourseMatch[1]).trim();
    const res = await deletePublishedCourseInD1(
      env.DB,
      courseId,
      auth.user.uid,
      auth.user.isAdmin
    );
    if (!res.ok) return json({ error: res.error }, res.status);
    return json({ ok: true, id: courseId });
  }

  // Unknown /api/* NEVER falls back to index.html
  return json({ error: `Ruta de API no encontrada: ${method} ${pathname}` }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApiRequest(request, env, url);
      } catch (err: any) {
        console.error('[ProfesorIA-Worker] Error no controlado:', err?.message || err);
        return json(
          { code: 'WORKER_INTERNAL_ERROR', error: 'Error interno en el servidor.' },
          500
        );
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Assets binding no configurado.', { status: 500 });
  },
};

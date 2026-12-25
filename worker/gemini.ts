import { GoogleGenAI } from '@google/genai';
import type { GeneratedCourse } from '../src/types/course.ts';
import type { Env } from './types.ts';

export const SEARCH_COOLDOWN_MS = 10 * 60 * 1000;
let searchQuotaCooldownUntil = 0;

export function isSearchInCooldown(): boolean {
  return Date.now() < searchQuotaCooldownUntil;
}

export function triggerSearchCooldown(): void {
  searchQuotaCooldownUntil = Date.now() + SEARCH_COOLDOWN_MS;
}

export function createGeminiClient(env: Env): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: env.GEMINI_API_KEY,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build-cf-worker' },
      retryOptions: { attempts: 1 },
      timeout: 180_000,
    },
  });
}

export function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function extractFullOutputText(interaction: any): string {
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

export function extractGroundedSources(
  interaction: any
): Array<{ url: string; title?: string }> {
  const byUrl = new Map<string, { url: string; title?: string }>();
  for (const step of interaction?.steps ?? []) {
    if (step?.type === 'model_output') {
      for (const block of step?.content ?? []) {
        if (block?.type === 'text') {
          for (const ann of block?.annotations ?? []) {
            if (
              ann?.type === 'url_citation' &&
              typeof ann?.url === 'string' &&
              ann.url.startsWith('http')
            ) {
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

export function parseJsonFromText(rawText: string): any {
  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced =
      trimmed.match(/```json\s*([\s\S]*?)\s*```/i) || trimmed.match(/```([\s\S]*?)```/);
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

export function isValidCourseShape(course: any): course is GeneratedCourse {
  return Boolean(
    course &&
      typeof course === 'object' &&
      typeof course.titulo === 'string' &&
      Array.isArray(course.unidades) &&
      course.unidades.length > 0 &&
      Array.isArray(course.evaluacionFinal)
  );
}

export function getHttpStatus(err: any): number {
  const status = err?.status ?? err?.statusCode ?? err?.code;
  if (typeof status === 'number' && status >= 400 && status < 600) return status;
  const msg = String(err?.message || '').toUpperCase();
  if (msg.includes('API_KEY_INVALID') || msg.includes('INVALID_ARGUMENT')) return 400;
  if (msg.includes('PERMISSION_DENIED')) return 403;
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) return 429;
  return 500;
}

function isTransientError(err: any): boolean {
  const status = getHttpStatus(err);
  if (status === 500 || status === 502 || status === 503 || status === 504) return true;
  const msg = String(err?.message || '').toLowerCase();
  if (msg.includes('timeout') || msg.includes('timed out') || msg.includes('abort')) return false;
  return (
    msg.includes('econnreset') ||
    msg.includes('enotfound') ||
    msg.includes('fetch failed') ||
    msg.includes('socket hang up')
  );
}

export async function runWithControlledRetries<T>(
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
      if (!canRetry) throw err;
      attempt += 1;
      const delayMs = 2000 * attempt;
      console.warn(
        `[ProfesorIA-Worker] Reintento ${attempt}/${maxRetries} en "${label}" tras ${delayMs}ms`
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export function buildFriendlyApiError(
  err: any,
  actionLabel: string
): { status: number; code: string; error: string } {
  const status = getHttpStatus(err);
  const rawMsg = String(err?.message || '');
  const upperMsg = rawMsg.toUpperCase();

  if (
    status === 403 ||
    upperMsg.includes('API_KEY_INVALID') ||
    upperMsg.includes('PERMISSION_DENIED')
  ) {
    return {
      status,
      code: 'API_KEY_INVALID',
      error: 'La clave GEMINI_API_KEY configurada en Cloudflare no es válida o no tiene permisos.',
    };
  }
  if (status === 429) {
    return {
      status,
      code: 'QUOTA_EXCEEDED',
      error:
        'Se ha alcanzado el límite de solicitudes de tu clave de API de Gemini. Espera un minuto o revisa tu cuota.',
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

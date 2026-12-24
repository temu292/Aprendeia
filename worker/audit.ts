import {
  compareAuditWithPrevious,
  recomputeAuditReportSummary,
} from '../src/lib/auditUtils.ts';
import type {
  AuditClaim,
  AuditHistoryEntry,
  AuditIssue,
  AuditTestCaseResult,
  AuditTestSuiteResult,
  CourseAuditReport,
  CourseReference,
  GeneratedCourse,
  PedagogicalCheckResult,
  SourceAuditEntry,
  SourceClaimSupport,
  SourceFreshnessStatus,
} from '../src/types/course.ts';

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

const MAX_RESPONSE_BYTES = 256 * 1024;
const ALLOWED_CONTENT_TYPES = [
  'text/html',
  'text/plain',
  'application/xhtml+xml',
  'application/json',
  'application/xml',
  'text/xml',
];

function isIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

function isIpv6(host: string): boolean {
  return host.includes(':') && /^[0-9a-fA-F:.]+$/.test(host);
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && parts[2] === 100) return true;
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  return false;
}

function isBlockedIpv6(rawIp: string): boolean {
  const ip = rawIp.toLowerCase();
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
  if (
    ip.startsWith('fe8') ||
    ip.startsWith('fe9') ||
    ip.startsWith('fea') ||
    ip.startsWith('feb') ||
    ip.startsWith('ff')
  ) {
    return true;
  }
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length);
    return isIpv4(mapped) ? isBlockedIpv4(mapped) : true;
  }
  return false;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, '');
  if (!lower) return true;
  if (lower === 'localhost' || lower.endsWith('.localhost')) return true;
  if (lower.endsWith('.local') || lower.endsWith('.internal')) return true;
  if (lower === 'metadata.google.internal' || lower === 'metadata.goog') return true;
  return false;
}

function validatePublicUrl(
  rawUrl: string
): { ok: true; url: URL } | { ok: false; reason: string; isDns: boolean } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'La dirección no tiene un formato de URL válido.', isDns: false };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      reason: 'Solo se permiten enlaces con protocolo http:// o https://.',
      isDns: false,
    };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'El enlace contiene credenciales no permitidas.', isDns: false };
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(host)) {
    return {
      ok: false,
      reason: 'No se permite comprobar direcciones internas o locales.',
      isDns: false,
    };
  }
  if (host.toLowerCase().endsWith('.invalid')) {
    return { ok: false, reason: 'El dominio no existe (TLD reservado .invalid).', isDns: true };
  }
  if (isIpv4(host)) {
    if (isBlockedIpv4(host)) {
      return {
        ok: false,
        reason: 'La dirección IP apunta a una red privada o reservada.',
        isDns: false,
      };
    }
    return { ok: true, url: parsed };
  }
  if (isIpv6(host)) {
    if (isBlockedIpv6(host)) {
      return {
        ok: false,
        reason: 'La dirección IPv6 apunta a una red privada o reservada.',
        isDns: false,
      };
    }
    return { ok: true, url: parsed };
  }
  return { ok: true, url: parsed };
}

async function readResponseTextCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } catch {
    await reader.cancel().catch(() => undefined);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

function decodeBasicHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
    .replace(/&#(\d+);/g, (_m, code) => {
      const num = Number(code);
      return Number.isFinite(num) && num >= 32 && num <= 126 ? String.fromCharCode(num) : ' ';
    });
}

export function extractPlainTextFromHtml(html: string): string {
  const withoutBlocks = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');
  const spaced = withoutBlocks.replace(
    /<\/?(?:p|div|li|h[1-6]|br|tr|section|article|header|footer)[^>]*>/gi,
    '. '
  );
  const stripped = spaced.replace(/<[^>]+>/g, ' ');
  return decodeBasicHtmlEntities(stripped)
    .replace(/\s+/g, ' ')
    .replace(/([.!?])\s*\./g, '$1')
    .trim();
}

function extractMetaContent(html: string, pattern: RegExp): string | undefined {
  const match = html.match(pattern);
  if (!match || !match[1]) return undefined;
  const cleaned = decodeBasicHtmlEntities(match[1]).replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, 180) : undefined;
}

export function classifyFreshnessFromDate(
  isoOrRawDate?: string,
  referenceYear = new Date().getUTCFullYear()
): { status: SourceFreshnessStatus; normalizedDate?: string } {
  if (!isoOrRawDate) return { status: 'desconocida' };
  const trimmed = isoOrRawDate.trim();
  const parsed = Date.parse(trimmed);
  let year: number | null = null;
  let normalizedDate: string | undefined;

  if (!Number.isNaN(parsed)) {
    const dt = new Date(parsed);
    year = dt.getUTCFullYear();
    normalizedDate = dt.toISOString().slice(0, 10);
  } else {
    const yearMatch = trimmed.match(/\b(19\d{2}|20\d{2})\b/);
    if (yearMatch) {
      year = Number(yearMatch[1]);
      normalizedDate = String(year);
    }
  }
  if (year === null || year < 1950 || year > referenceYear + 1) {
    return { status: 'desconocida' };
  }
  const age = referenceYear - year;
  if (age <= 2) return { status: 'actualizada', normalizedDate };
  if (age <= 4) return { status: 'posiblemente_desactualizada', normalizedDate };
  return { status: 'desactualizada', normalizedDate };
}

export function analyzeFetchedPageContent(
  rawBody: string,
  contentType: string,
  hostname: string,
  lastModifiedHeader?: string | null,
  referenceYear = new Date().getUTCFullYear()
) {
  const isHtml = contentType.includes('html') || contentType.includes('xml');
  const tituloPagina = isHtml
    ? extractMetaContent(rawBody, /<title[^>]*>([\s\S]*?)<\/title>/i)
    : undefined;
  const ogSiteName = isHtml
    ? extractMetaContent(
        rawBody,
        /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i
      ) ||
      extractMetaContent(
        rawBody,
        /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i
      )
    : undefined;
  const autorDetectado = isHtml
    ? extractMetaContent(rawBody, /<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i) ||
      extractMetaContent(rawBody, /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']author["']/i) ||
      extractMetaContent(rawBody, /"author"\s*:\s*\{[^}]*"name"\s*:\s*"([^"]+)"/i)
    : undefined;
  const rawDate = isHtml
    ? extractMetaContent(
        rawBody,
        /<meta[^>]+property=["']article:modified_time["'][^>]+content=["']([^"']+)["']/i
      ) ||
      extractMetaContent(
        rawBody,
        /<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i
      ) ||
      extractMetaContent(
        rawBody,
        /<meta[^>]+name=["'](?:date|pubdate|last-modified)["'][^>]+content=["']([^"']+)["']/i
      ) ||
      extractMetaContent(rawBody, /"dateModified"\s*:\s*"([^"]+)"/i) ||
      extractMetaContent(rawBody, /"datePublished"\s*:\s*"([^"]+)"/i) ||
      extractMetaContent(rawBody, /<time[^>]+datetime=["']([^"']+)["']/i) ||
      lastModifiedHeader ||
      undefined
    : lastModifiedHeader || undefined;

  const plainText = isHtml ? extractPlainTextFromHtml(rawBody) : rawBody.replace(/\s+/g, ' ').trim();
  const sampleLower = `${tituloPagina || ''} ${plainText.slice(0, 600)}`.toLowerCase();

  const esSoft404 =
    plainText.length < 1200 &&
    /\b(404|page not found|página no encontrada|pagina no encontrada|document not found|error 404|no existe esta página)\b/i.test(
      sampleLower
    );

  const esBloqueoAcceso =
    plainText.length < 1500 &&
    /\b(enable javascript|just a moment|cloudflare|captcha|access denied|acceso denegado|sign in to continue|inicia sesión para leer|suscríbete para seguir leyendo|paywall)\b/i.test(
      sampleLower
    );

  const contenidoAccesible = !esSoft404 && !esBloqueoAcceso && plainText.length >= 60;
  const sitioIdentificado = ogSiteName || autorDetectado || hostname;
  const fuenteIdentificable = Boolean(
    ogSiteName ||
      autorDetectado ||
      (tituloPagina && tituloPagina.length >= 5) ||
      (hostname && hostname.includes('.') && !isIpv4(hostname) && !isIpv6(hostname))
  );

  const freshness = classifyFreshnessFromDate(rawDate, referenceYear);
  const motivoInaccesible = esSoft404
    ? 'La página devuelve HTTP 200 pero muestra un mensaje de contenido no encontrado (soft 404).'
    : esBloqueoAcceso
    ? 'El contenido está bloqueado por verificación de bot, muro de pago o inicio de sesión.'
    : plainText.length < 60
    ? 'La página no contiene texto legible suficiente para comprobar afirmaciones.'
    : undefined;

  return {
    tituloPagina,
    sitioIdentificado,
    autorDetectado,
    fechaPublicacionDetectada: freshness.normalizedDate,
    plainText,
    esSoft404,
    esBloqueoAcceso,
    contenidoAccesible,
    fuenteIdentificable,
    actualizacionEstado: freshness.status,
    motivoInaccesible,
  };
}

export interface InspectedSourceResult {
  estadoEnlace: SourceAuditEntry['estadoEnlace'];
  httpStatus?: number;
  finalUrl?: string;
  paginaExiste: boolean;
  contenidoAccesible: boolean;
  motivoInaccesible?: string;
  fuenteIdentificable: boolean;
  sitioIdentificado?: string;
  autorDetectado?: string;
  tituloPagina?: string;
  actualizacionEstado: SourceFreshnessStatus;
  fechaPublicacionDetectada?: string;
  plainText: string;
  detalle: string;
  ultimaComprobacionEn: string;
}

export async function inspectExternalSourceSafely(rawUrl: string): Promise<InspectedSourceResult> {
  const now = new Date().toISOString();
  let currentUrl = rawUrl.trim();
  const maxRedirects = 3;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const check = validatePublicUrl(currentUrl);
    if (!check.ok) {
      return {
        estadoEnlace: check.isDns ? 'error_conexion' : 'no_permitido',
        paginaExiste: false,
        contenidoAccesible: false,
        motivoInaccesible: check.reason,
        fuenteIdentificable: false,
        actualizacionEstado: 'desconocida',
        plainText: '',
        detalle: check.reason,
        ultimaComprobacionEn: now,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(check.url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'ProfesorIA-SourceVerifier/2.0',
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => undefined);
        const location = res.headers.get('location');
        if (!location || hop === maxRedirects) {
          return {
            estadoEnlace: 'roto',
            httpStatus: res.status,
            paginaExiste: false,
            contenidoAccesible: false,
            motivoInaccesible: !location
              ? `Redirección (${res.status}) sin cabecera Location.`
              : 'Demasiadas redirecciones seguidas.',
            fuenteIdentificable: false,
            actualizacionEstado: 'desconocida',
            plainText: '',
            detalle: !location
              ? `El servidor devolvió una redirección (${res.status}) sin destino.`
              : 'Demasiadas redirecciones seguidas al comprobar el enlace.',
            ultimaComprobacionEn: now,
          };
        }
        try {
          currentUrl = new URL(location, check.url).toString();
        } catch {
          return {
            estadoEnlace: 'roto',
            httpStatus: res.status,
            paginaExiste: false,
            contenidoAccesible: false,
            motivoInaccesible: 'Redirección hacia URL no válida.',
            fuenteIdentificable: false,
            actualizacionEstado: 'desconocida',
            plainText: '',
            detalle: 'La redirección apunta a una dirección no válida.',
            ultimaComprobacionEn: now,
          };
        }
        continue;
      }

      if (res.status >= 200 && res.status < 300) {
        const contentType = (res.headers.get('content-type') || 'text/plain').toLowerCase();
        const isReadableType = ALLOWED_CONTENT_TYPES.some((t) => contentType.includes(t));
        if (!isReadableType) {
          await res.body?.cancel().catch(() => undefined);
          const fresh = classifyFreshnessFromDate(res.headers.get('last-modified') || undefined);
          return {
            estadoEnlace: hop > 0 ? 'redireccion' : 'activo',
            httpStatus: res.status,
            finalUrl: hop > 0 ? check.url.toString() : undefined,
            paginaExiste: true,
            contenidoAccesible: false,
            motivoInaccesible: `Tipo de archivo no textual (${contentType.split(';')[0]}).`,
            fuenteIdentificable: Boolean(check.url.hostname),
            sitioIdentificado: check.url.hostname,
            actualizacionEstado: fresh.status,
            fechaPublicacionDetectada: fresh.normalizedDate,
            plainText: '',
            detalle: `La página existe (HTTP ${res.status}), pero el formato (${contentType.split(';')[0]}) no permite inspección automática de texto.`,
            ultimaComprobacionEn: now,
          };
        }

        const rawBody = await readResponseTextCapped(res, MAX_RESPONSE_BYTES);
        const meta = analyzeFetchedPageContent(
          rawBody,
          contentType,
          check.url.hostname,
          res.headers.get('last-modified')
        );

        if (meta.esSoft404) {
          return {
            estadoEnlace: 'roto',
            httpStatus: res.status,
            finalUrl: hop > 0 ? check.url.toString() : undefined,
            paginaExiste: false,
            contenidoAccesible: false,
            motivoInaccesible: meta.motivoInaccesible,
            fuenteIdentificable: false,
            tituloPagina: meta.tituloPagina,
            actualizacionEstado: 'desconocida',
            plainText: '',
            detalle: meta.motivoInaccesible || 'Página no encontrada (soft 404).',
            ultimaComprobacionEn: now,
          };
        }

        return {
          estadoEnlace: hop > 0 ? 'redireccion' : 'activo',
          httpStatus: res.status,
          finalUrl: hop > 0 ? check.url.toString() : undefined,
          paginaExiste: true,
          contenidoAccesible: meta.contenidoAccesible,
          motivoInaccesible: meta.motivoInaccesible,
          fuenteIdentificable: meta.fuenteIdentificable,
          sitioIdentificado: meta.sitioIdentificado,
          autorDetectado: meta.autorDetectado,
          tituloPagina: meta.tituloPagina,
          actualizacionEstado: meta.actualizacionEstado,
          fechaPublicacionDetectada: meta.fechaPublicacionDetectada,
          plainText: meta.plainText,
          detalle: meta.contenidoAccesible
            ? `Página accesible (HTTP ${res.status})${meta.sitioIdentificado ? ` · ${meta.sitioIdentificado}` : ''}${
                meta.fechaPublicacionDetectada ? ` · Fecha detectada: ${meta.fechaPublicacionDetectada}` : ''
              }.`
            : meta.motivoInaccesible || `Página alcanzada (HTTP ${res.status}) sin texto suficiente.`,
          ultimaComprobacionEn: now,
        };
      }

      await res.body?.cancel().catch(() => undefined);
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        return {
          estadoEnlace: 'error_conexion',
          httpStatus: res.status,
          paginaExiste: true,
          contenidoAccesible: false,
          motivoInaccesible: `Acceso restringido o limitado por el sitio (HTTP ${res.status}).`,
          fuenteIdentificable: Boolean(check.url.hostname),
          sitioIdentificado: check.url.hostname,
          actualizacionEstado: 'desconocida',
          plainText: '',
          detalle: `El sitio restringió el acceso automático (HTTP ${res.status}). No se pudo verificar el contenido.`,
          ultimaComprobacionEn: now,
        };
      }

      return {
        estadoEnlace: 'roto',
        httpStatus: res.status,
        paginaExiste: false,
        contenidoAccesible: false,
        motivoInaccesible: `El enlace devolvió error HTTP ${res.status}.`,
        fuenteIdentificable: false,
        actualizacionEstado: 'desconocida',
        plainText: '',
        detalle: `La página no existe o devuelve error (HTTP ${res.status}).`,
        ultimaComprobacionEn: now,
      };
    } catch (err: any) {
      const msg = String(err?.name || err?.message || '').toLowerCase();
      const reason = msg.includes('abort')
        ? 'Tiempo de espera agotado al acceder a la fuente.'
        : 'No se pudo establecer conexión con el servidor remoto.';
      return {
        estadoEnlace: 'error_conexion',
        paginaExiste: false,
        contenidoAccesible: false,
        motivoInaccesible: reason,
        fuenteIdentificable: false,
        actualizacionEstado: 'desconocida',
        plainText: '',
        detalle: reason,
        ultimaComprobacionEn: now,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    estadoEnlace: 'error_conexion',
    paginaExiste: false,
    contenidoAccesible: false,
    motivoInaccesible: 'No se pudo completar la comprobación de la página.',
    fuenteIdentificable: false,
    actualizacionEstado: 'desconocida',
    plainText: '',
    detalle: 'No se pudo completar la comprobación de la página.',
    ultimaComprobacionEn: now,
  };
}

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isVerbatimExcerptInText(excerpt: string, pageText: string): boolean {
  const normExcerpt = normalizeForMatch(excerpt);
  const normPage = normalizeForMatch(pageText);
  if (normExcerpt.length < 15 || normPage.length < 15) return false;
  return normPage.includes(normExcerpt);
}

function tokenizeSignificant(text: string): string[] {
  const stop = new Set([
    'para', 'como', 'esta', 'este', 'estos', 'estas', 'sobre', 'entre', 'desde',
    'hasta', 'donde', 'cuando', 'porque', 'pero', 'sino', 'toda', 'todo', 'todos',
    'todas', 'cada', 'otro', 'otra', 'otros', 'otras', 'muy', 'mas', 'menos',
    'una', 'uno', 'unas', 'unos', 'del', 'las', 'los', 'que', 'con', 'por', 'sin',
    'sus', 'son', 'ser', 'estar', 'tiene', 'puede', 'hacer', 'solo', 'tambien',
    'segun', 'sobre', 'fue', 'eran', 'esto', 'aqui', 'alli', 'bien', 'the', 'and',
    'for', 'that', 'with', 'this', 'from', 'are', 'was', 'were',
  ]);
  return Array.from(
    new Set(
      normalizeForMatch(text)
        .replace(/[^a-z0-9%\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !stop.has(w))
    )
  );
}

function extractNumbersAndPercents(text: string): string[] {
  return Array.from(
    new Set(
      (text.match(/\b\d+(?:[.,]\d+)?\s*%|\b(?:19|20)\d{2}\b|\b\d+(?:[.,]\d+)?\b/g) || []).map((n) =>
        n.replace(/\s+/g, '').replace(',', '.')
      )
    )
  );
}

const NEGATION_PATTERN =
  /\b(no|nunca|jamás|jamas|falso|desmiente|ninguno|ninguna|sin|incorrecto|prohibid[oa]|contradice|not|never|false)\b/i;

export function verifyClaimAgainstPageText(
  claimText: string,
  pageText: string
): {
  soporte: SourceClaimSupport;
  estadoAfirmacion: 'verificada' | 'parcialmente_respaldada' | 'no_verificada' | 'contradicha';
  evidenciaFragmento?: string;
  motivo: string;
} {
  if (!pageText || pageText.trim().length < 40) {
    return {
      soporte: 'sin_evaluar',
      estadoAfirmacion: 'no_verificada',
      motivo: 'El contenido de la fuente no está disponible o es demasiado corto para contrastar la afirmación.',
    };
  }
  const claimTokens = tokenizeSignificant(claimText);
  if (claimTokens.length === 0) {
    return {
      soporte: 'sin_evaluar',
      estadoAfirmacion: 'no_verificada',
      motivo: 'La afirmación no contiene términos clave suficientes para buscar evidencia.',
    };
  }
  const claimNums = extractNumbersAndPercents(claimText);
  const claimNegated = NEGATION_PATTERN.test(normalizeForMatch(claimText));
  const sentences = pageText
    .split(/(?<=[.!?])\s+|\s+\|\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25 && s.length <= 500);

  let bestSentence = '';
  let bestScore = 0;
  let bestMatchedTokens = 0;
  let bestMatchedNums = 0;
  let bestConflictingNum = false;
  let bestNegationFlip = false;

  for (const sentence of sentences) {
    const sNorm = normalizeForMatch(sentence);
    const sTokens = new Set(tokenizeSignificant(sentence));
    const matchedTokens = claimTokens.filter((t) => sTokens.has(t) || sNorm.includes(t)).length;
    const tokenRatio = matchedTokens / claimTokens.length;
    if (matchedTokens === 0) continue;

    const sNums = extractNumbersAndPercents(sentence);
    const matchedNums = claimNums.filter((n) => sNums.includes(n)).length;
    const conflictingNum =
      claimNums.length > 0 && sNums.length > 0 && matchedNums === 0 && tokenRatio >= 0.45;
    const sNegated = NEGATION_PATTERN.test(sNorm);
    const negationFlip = tokenRatio >= 0.5 && sNegated !== claimNegated;
    const score =
      tokenRatio * 0.7 + (claimNums.length > 0 ? (matchedNums / claimNums.length) * 0.3 : 0.15);

    if (score > bestScore || (score === bestScore && (conflictingNum || negationFlip))) {
      bestScore = score;
      bestSentence = sentence;
      bestMatchedTokens = matchedTokens;
      bestMatchedNums = matchedNums;
      bestConflictingNum = conflictingNum;
      bestNegationFlip = negationFlip;
    }
  }

  if (!bestSentence || bestMatchedTokens < 2 || bestScore < 0.28) {
    return {
      soporte: 'no_respalda',
      estadoAfirmacion: 'no_verificada',
      motivo: 'El contenido real de la fuente no aborda ni respalda esta afirmación.',
    };
  }

  const verifiedExcerpt = isVerbatimExcerptInText(bestSentence, pageText)
    ? bestSentence.slice(0, 320)
    : undefined;

  if (bestConflictingNum || bestNegationFlip) {
    return {
      soporte: 'contradice',
      estadoAfirmacion: 'contradicha',
      evidenciaFragmento: verifiedExcerpt,
      motivo: bestConflictingNum
        ? 'La fuente trata el mismo asunto pero aporta cifras o fechas distintas a las de la afirmación.'
        : 'La fuente contiene una formulación contraria (negación/afirmación opuesta) respecto a la afirmación.',
    };
  }

  const allNumsMatch = claimNums.length === 0 || bestMatchedNums === claimNums.length;
  const tokenRatio = bestMatchedTokens / claimTokens.length;
  if (tokenRatio >= 0.55 && allNumsMatch) {
    return {
      soporte: 'respalda',
      estadoAfirmacion: 'verificada',
      evidenciaFragmento: verifiedExcerpt,
      motivo: 'Se encontró evidencia literal concordante dentro del contenido real de la fuente.',
    };
  }
  return {
    soporte: 'parcial',
    estadoAfirmacion: 'parcialmente_respaldada',
    evidenciaFragmento: verifiedExcerpt,
    motivo: 'La fuente aborda parcialmente la afirmación, pero no confirma todos los detalles o cifras exactas.',
  };
}

export function classifySourcePriority(
  tipo: string,
  autorOFuente: string,
  url?: string
): 'oficial_primaria' | 'secundaria' | 'complementaria' {
  const combined = `${tipo} ${autorOFuente} ${url || ''}`.toLowerCase();
  if (
    /documentación|documentacion|oficial|estándar|estandar|normativa|institucional|\.gov|\.gob\.|\.edu|\.org|europa\.eu|w3\.org|mdn|iso /.test(
      combined
    )
  ) {
    return 'oficial_primaria';
  }
  if (/libro|artículo|articulo|guía académica|guia academica|manual|paper|revista/.test(combined)) {
    return 'secundaria';
  }
  return 'complementaria';
}

export async function checkCourseSources(
  fuentes: CourseReference[],
  knownVerifiedUrls: Set<string>
): Promise<{ entries: SourceAuditEntry[]; pageTextByUrl: Map<string, string>; checkedAt: string }> {
  const checkedAt = new Date().toISOString();
  const capped = fuentes.slice(0, 20);
  const pageTextByUrl = new Map<string, string>();

  const entries = await Promise.all(
    capped.map(async (ref, index): Promise<SourceAuditEntry> => {
      const cleanUrl = typeof ref.url === 'string' && ref.url.trim() ? ref.url.trim() : undefined;
      const priority = classifySourcePriority(ref.tipo || '', ref.autorOFuente || '', cleanUrl);
      const isVerifiedByGrounding = Boolean(
        cleanUrl && (knownVerifiedUrls.has(cleanUrl) || ref.verificada)
      );

      if (!cleanUrl) {
        return {
          index,
          titulo: sanitizeText(ref.titulo, 220) || `Fuente ${index + 1}`,
          autorOFuente: sanitizeText(ref.autorOFuente, 160) || 'Autor o entidad no especificado',
          tipo: sanitizeText(ref.tipo, 60) || 'Recomendación',
          categoria: 'recomendacion_bibliografica',
          prioridadFuente: priority,
          estadoEnlace: 'sin_enlace',
          paginaExiste: false,
          contenidoAccesible: false,
          motivoInaccesible: 'No incluye enlace URL consultable.',
          fuenteIdentificable: false,
          respaldoAfirmacion: 'sin_evaluar',
          actualizacionEstado: 'desconocida',
          existenciaEstado: 'no_verificada_externamente',
          metodoExistencia: 'comprobacion_local_estructural',
          detalle:
            'Esta referencia no incluye un enlace URL; se conserva como recomendación bibliográfica sin verificar externamente.',
          ultimaComprobacionEn: checkedAt,
        };
      }

      const inspected = await inspectExternalSourceSafely(cleanUrl);
      if (inspected.plainText && inspected.contenidoAccesible) {
        pageTextByUrl.set(cleanUrl, inspected.plainText);
        if (inspected.finalUrl) pageTextByUrl.set(inspected.finalUrl, inspected.plainText);
      }

      const existenceConfirmed =
        inspected.paginaExiste &&
        inspected.contenidoAccesible &&
        inspected.fuenteIdentificable &&
        (isVerifiedByGrounding ||
          inspected.estadoEnlace === 'activo' ||
          inspected.estadoEnlace === 'redireccion');

      return {
        index,
        titulo: sanitizeText(ref.titulo, 220) || `Fuente ${index + 1}`,
        autorOFuente: sanitizeText(ref.autorOFuente, 160) || 'Autor o entidad no especificado',
        tipo: sanitizeText(ref.tipo, 60) || 'Recomendación',
        categoria: isVerifiedByGrounding ? 'fuente_verificada' : 'recomendacion_bibliografica',
        prioridadFuente: priority,
        url: cleanUrl,
        estadoEnlace: inspected.estadoEnlace,
        httpStatus: inspected.httpStatus,
        finalUrl: inspected.finalUrl,
        paginaExiste: inspected.paginaExiste,
        contenidoAccesible: inspected.contenidoAccesible,
        motivoInaccesible: inspected.motivoInaccesible,
        fuenteIdentificable: inspected.fuenteIdentificable,
        sitioIdentificado: inspected.sitioIdentificado,
        autorDetectado: inspected.autorDetectado,
        tituloPagina: inspected.tituloPagina,
        respaldoAfirmacion: 'sin_evaluar',
        actualizacionEstado: inspected.actualizacionEstado,
        fechaPublicacionDetectada: inspected.fechaPublicacionDetectada,
        existenciaEstado:
          !inspected.paginaExiste ||
          inspected.estadoEnlace === 'roto' ||
          inspected.estadoEnlace === 'no_permitido'
            ? 'requiere_revision'
            : existenceConfirmed
            ? 'confirmada_externamente'
            : 'no_verificada_externamente',
        metodoExistencia:
          isVerifiedByGrounding && knownVerifiedUrls.has(cleanUrl)
            ? 'verificacion_web_externa'
            : inspected.contenidoAccesible
            ? 'inspeccion_contenido_fuente'
            : 'comprobacion_externa_http',
        detalle: inspected.detalle,
        ultimaComprobacionEn: inspected.ultimaComprobacionEn,
        evidenciaWebUrl: existenceConfirmed ? inspected.finalUrl || cleanUrl : undefined,
      };
    })
  );

  return { entries, pageTextByUrl, checkedAt };
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export interface StructuralCheckOutput {
  criticalIssues: AuditIssue[];
  warnings: AuditIssue[];
  detectedClaims: AuditClaim[];
  repeatedContent: string[];
  quizProblems: string[];
  lessonsCount: number;
}

export function runStructuralCourseChecks(course: GeneratedCourse): StructuralCheckOutput {
  const criticalIssues: AuditIssue[] = [];
  const warnings: AuditIssue[] = [];
  const detectedClaims: AuditClaim[] = [];
  const repeatedContent: string[] = [];
  const quizProblems: string[] = [];
  const flatLessons: Array<{ codigo: string; tokens: Set<string> }> = [];
  const seenTitles = new Map<string, string>();
  const answerDistribution: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
  let totalQuestions = 0;
  let idCounter = 1;
  const now = new Date().toISOString();

  for (const unit of course.unidades ?? []) {
    for (const lesson of unit.lecciones ?? []) {
      const loc = `Lección ${lesson.codigo} (${lesson.titulo})`;
      const idea = lesson.bloques?.ideaClave?.contenido || '';
      const ejemplo = lesson.bloques?.ejemploAplicado?.desarrollo || '';
      const combinedText = `${idea} ${ejemplo}`;

      if (!lesson.bloques?.objetivosLeccion?.length) {
        warnings.push({
          id: `struct-w-${idCounter++}`,
          area: 'pedagogia',
          severidad: 'advertencia',
          ubicacion: loc,
          titulo: 'Lección sin objetivos específicos',
          descripcion: 'Esta lección no enumera objetivos propios medibles.',
          recomendacion: 'Añade 2 o 3 objetivos concretos alineados con las actividades de la lección.',
          metodo: 'comprobacion_local_estructural',
        });
      }
      if (!lesson.bloques?.actividadPractica?.criteriosEvaluacion?.length) {
        warnings.push({
          id: `struct-w-${idCounter++}`,
          area: 'pedagogia',
          severidad: 'advertencia',
          ubicacion: loc,
          titulo: 'Actividad práctica sin criterios de evaluación',
          descripcion: 'No se definieron criterios explícitos para evaluar la entrega práctica.',
          recomendacion: 'Define al menos 3 criterios observables y medibles para la rúbrica.',
          metodo: 'comprobacion_local_estructural',
        });
      }
      for (const q of lesson.bloques?.testRapido ?? []) {
        totalQuestions += 1;
        if (answerDistribution[q.respuestaCorrecta] !== undefined) {
          answerDistribution[q.respuestaCorrecta] += 1;
        }
        const optTexts = (q.opciones ?? []).map((o) => o.texto.trim().toLowerCase());
        const hasCorrect = (q.opciones ?? []).some((o) => o.letra === q.respuestaCorrecta);
        if (!hasCorrect || (q.opciones ?? []).length < 4) {
          const msg = `${loc}: pregunta «${q.pregunta.slice(0, 60)}» con opciones incompletas o respuesta inválida.`;
          quizProblems.push(msg);
          criticalIssues.push({
            id: `struct-c-${idCounter++}`,
            area: 'pedagogia',
            severidad: 'critico',
            ubicacion: loc,
            titulo: 'Pregunta de test con estructura inválida',
            descripcion: msg,
            recomendacion: 'Corrige las 4 opciones (A-D) y verifica que la respuesta correcta coincide.',
            metodo: 'comprobacion_local_estructural',
          });
        }
        if (new Set(optTexts).size < optTexts.length) {
          quizProblems.push(`${loc}: pregunta «${q.pregunta.slice(0, 55)}» tiene opciones repetidas.`);
        }
        if (!q.explicacion || q.explicacion.trim().length < 15) {
          const msg = `${loc}: pregunta «${q.pregunta.slice(0, 60)}» sin justificación didáctica suficiente.`;
          quizProblems.push(msg);
          warnings.push({
            id: `struct-w-${idCounter++}`,
            area: 'pedagogia',
            severidad: 'advertencia',
            ubicacion: loc,
            titulo: 'Pregunta sin justificación completa',
            descripcion: msg,
            recomendacion: 'Incluye una explicación clara de por qué la respuesta correcta lo es.',
            metodo: 'comprobacion_local_estructural',
          });
        }
      }

      const normalizedTitle = lesson.titulo.trim().toLowerCase();
      if (seenTitles.has(normalizedTitle)) {
        const msg = `Título duplicado entre ${seenTitles.get(normalizedTitle)} y ${loc}.`;
        repeatedContent.push(msg);
        warnings.push({
          id: `struct-w-${idCounter++}`,
          area: 'pedagogia',
          severidad: 'advertencia',
          ubicacion: loc,
          titulo: 'Título de lección duplicado',
          descripcion: msg,
          recomendacion: 'Diferencia ambos títulos y asegura progresión sin solapamiento.',
          metodo: 'comprobacion_local_estructural',
        });
      } else {
        seenTitles.set(normalizedTitle, loc);
      }

      const statMatches = combinedText.match(/(\b\d{1,3}(?:[.,]\d+)?\s*%|\b(?:19|20)\d{2}\b)/gi);
      if (statMatches?.length) {
        for (const match of Array.from(new Set(statMatches.map((m) => m.trim()))).slice(0, 2)) {
          const idx = combinedText.toLowerCase().indexOf(match.toLowerCase());
          const snippet = combinedText
            .slice(Math.max(0, idx - 60), Math.min(combinedText.length, idx + 85))
            .trim();
          detectedClaims.push({
            id: `struct-claim-${idCounter++}`,
            leccionCodigo: lesson.codigo,
            leccionTitulo: lesson.titulo,
            textoExacto: snippet,
            afirmacion: snippet,
            tipo: match.includes('%') ? 'estadistica' : 'fecha',
            importancia: match.includes('%') ? 'alta' : 'media',
            estado: 'no_verificada',
            metodo: 'comprobacion_local_estructural',
            origenEvidencia: 'sin_evidencia_externa',
            fechaConsulta: now,
            motivo: `Contiene un dato cuantitativo o temporal (${match}) detectado automáticamente.`,
            sugerencia: 'Contrasta esta cifra o fecha con una fuente oficial primaria antes de publicar.',
          });
        }
      }

      flatLessons.push({
        codigo: lesson.codigo,
        tokens: new Set(tokenizeSignificant(`${lesson.titulo} ${idea}`)),
      });
    }
  }

  for (let i = 0; i < flatLessons.length; i += 1) {
    for (let j = i + 1; j < flatLessons.length; j += 1) {
      const sim = jaccardSimilarity(flatLessons[i].tokens, flatLessons[j].tokens);
      if (sim >= 0.42) {
        repeatedContent.push(
          `Posible solapamiento textual (${Math.round(sim * 100)}%) entre Lección ${flatLessons[i].codigo} y Lección ${flatLessons[j].codigo}.`
        );
      }
    }
  }

  for (const q of course.evaluacionFinal ?? []) {
    totalQuestions += 1;
    if (answerDistribution[q.respuestaCorrecta] !== undefined) {
      answerDistribution[q.respuestaCorrecta] += 1;
    }
    const hasCorrect = (q.opciones ?? []).some((o) => o.letra === q.respuestaCorrecta);
    if (!hasCorrect || (q.opciones ?? []).length < 4) {
      const msg = `Evaluación final: pregunta «${q.pregunta.slice(0, 60)}» con opciones incompletas o respuesta inválida.`;
      quizProblems.push(msg);
      criticalIssues.push({
        id: `struct-c-${idCounter++}`,
        area: 'pedagogia',
        severidad: 'critico',
        ubicacion: 'Evaluación final',
        titulo: 'Pregunta de evaluación final inválida',
        descripcion: msg,
        recomendacion: 'Verifica que la pregunta tenga 4 opciones (A-D) y respuesta correcta válida.',
        metodo: 'comprobacion_local_estructural',
      });
    }
  }

  if (totalQuestions >= 10) {
    for (const letter of ['A', 'B', 'C', 'D']) {
      const share = answerDistribution[letter] / totalQuestions;
      if (share > 0.5) {
        warnings.push({
          id: `struct-w-${idCounter++}`,
          area: 'pedagogia',
          severidad: 'advertencia',
          ubicacion: 'Tests y evaluación final',
          titulo: `Distribución desequilibrada de respuestas (${letter})`,
          descripcion: `El ${Math.round(share * 100)}% de las preguntas correctas usan la opción ${letter}.`,
          recomendacion: 'Equilibra la posición de las respuestas correctas entre A, B, C y D.',
          metodo: 'comprobacion_local_estructural',
        });
      }
    }
  }

  const primarySources = (course.fuentes ?? []).filter(
    (f) => classifySourcePriority(f.tipo, f.autorOFuente, f.url) === 'oficial_primaria'
  );
  if (primarySources.length === 0) {
    warnings.push({
      id: `struct-w-${idCounter++}`,
      area: 'fuentes',
      severidad: 'advertencia',
      ubicacion: 'Fuentes y referencias',
      titulo: 'Faltan fuentes oficiales o primarias',
      descripcion: 'El curso no incluye documentación oficial, estándares ni webs institucionales clasificadas como fuentes primarias.',
      recomendacion: 'Incorpora al menos 1 o 2 fuentes primarias oficiales.',
      metodo: 'comprobacion_local_estructural',
    });
  }

  return {
    criticalIssues,
    warnings,
    detectedClaims: detectedClaims.slice(0, 10),
    repeatedContent: repeatedContent.slice(0, 8),
    quizProblems: quizProblems.slice(0, 12),
    lessonsCount: flatLessons.length,
  };
}

export function buildAuditDigestForPrompt(course: GeneratedCourse): string {
  const parts: string[] = [
    `TÍTULO DEL CURSO: ${course.titulo}`,
    `NIVEL: ${course.nivel}`,
    `DESCRIPCIÓN: ${course.descripcion}`,
    `PROYECTO INTEGRADOR: ${course.proyectoIntegrador?.titulo || 'No definido'}`,
    '',
    'OBJETIVOS DE APRENDIZAJE DEL CURSO:',
    ...(course.objetivosAprendizaje ?? []).map((o, i) => `${i + 1}. ${o}`),
    '',
    'UNIDADES Y LECCIONES COMPLETAS:',
  ];
  for (const unit of course.unidades ?? []) {
    parts.push(`\n## Unidad ${unit.numero}: ${unit.titulo}\nResumen: ${unit.resumen}`);
    for (const l of unit.lecciones ?? []) {
      const obj = (l.bloques?.objetivosLeccion ?? []).join(' | ');
      const demoPasos = (l.bloques?.demostracionPasoAPaso?.pasos ?? []).slice(0, 4).join(' -> ');
      const act = l.bloques?.actividadPractica;
      const reto = l.bloques?.retoProyecto;
      const quizSummary = (l.bloques?.testRapido ?? [])
        .map((q) => `  - Q: ${q.pregunta} [Resp: ${q.respuestaCorrecta}] Justificación: ${q.explicacion}`)
        .join('\n');
      parts.push(
        `### Lección ${l.codigo}: ${l.titulo} (${l.duracionMinutos} min)` +
          `\nObjetivos: ${obj || '(ninguno)'}` +
          `\nIdea clave: ${sanitizeText(l.bloques?.ideaClave?.contenido, 450)}` +
          `\nEjemplo: ${sanitizeText(l.bloques?.ejemploAplicado?.desarrollo, 320)}` +
          (demoPasos ? `\nDemo pasos: ${sanitizeText(demoPasos, 280)}` : '') +
          `\nActividad práctica: ${sanitizeText(act?.consigna, 240)} | Entregable: ${sanitizeText(act?.entregable, 160)}` +
          (reto ? `\nReto proyecto: ${sanitizeText(reto.consigna, 220)}` : '') +
          (quizSummary ? `\nTest rápido:\n${quizSummary}` : '')
      );
    }
  }
  parts.push('\nEVALUACIÓN FINAL:');
  for (const q of course.evaluacionFinal ?? []) {
    parts.push(`- ${q.pregunta} [Resp: ${q.respuestaCorrecta}] Justificación: ${q.explicacion}`);
  }
  parts.push('\nFUENTES ACTUALES DEL CURSO:');
  (course.fuentes ?? []).forEach((f, idx) => {
    parts.push(
      `${idx + 1}. [${f.tipo}] "${f.titulo}" — ${f.autorOFuente}${f.url ? ` (${f.url})` : ' (sin enlace)'}`
    );
  });
  return parts.join('\n');
}

export function mergeAuditResults(params: {
  structural: StructuralCheckOutput;
  sourceEntries: SourceAuditEntry[];
  pageTextByUrl: Map<string, string>;
  sourcesCheckedAt: string;
  aiParsed: any;
  verificacionWebDisponible: boolean;
  notaVerificacionWeb?: string;
  groundedUrls: Array<{ url: string; title?: string }>;
  courseSources: CourseReference[];
  previousAuditEntry?: AuditHistoryEntry;
}): CourseAuditReport {
  const now = new Date().toISOString();
  const {
    structural,
    sourceEntries,
    pageTextByUrl,
    sourcesCheckedAt,
    aiParsed,
    verificacionWebDisponible,
    notaVerificacionWeb,
    courseSources,
    previousAuditEntry,
  } = params;

  let issueId = 1;
  const erroresCriticos: AuditIssue[] = [...structural.criticalIssues];
  const advertencias: AuditIssue[] = [...structural.warnings];

  for (const src of sourceEntries) {
    if (
      src.estadoEnlace === 'roto' ||
      src.estadoEnlace === 'no_permitido' ||
      (src.url && !src.paginaExiste)
    ) {
      erroresCriticos.push({
        id: `http-c-${issueId++}`,
        area: 'fuentes',
        severidad: 'critico',
        ubicacion: `Fuente: ${src.titulo}`,
        titulo:
          src.estadoEnlace === 'no_permitido'
            ? 'Enlace bloqueado por seguridad'
            : 'Enlace roto o página inexistente',
        descripcion: src.detalle,
        recomendacion: 'Sustituye este enlace por una URL oficial activa o retíralo.',
        metodo: 'inspeccion_contenido_fuente',
      });
    } else if (src.url && !src.contenidoAccesible) {
      advertencias.push({
        id: `http-w-${issueId++}`,
        area: 'fuentes',
        severidad: 'advertencia',
        ubicacion: `Fuente: ${src.titulo}`,
        titulo: 'Contenido de fuente no accesible automáticamente',
        descripcion: src.motivoInaccesible || src.detalle,
        recomendacion: 'Comprueba la fuente manualmente antes de usarla como respaldo.',
        metodo: 'inspeccion_contenido_fuente',
      });
    }
    if (src.actualizacionEstado === 'desactualizada') {
      advertencias.push({
        id: `fresh-w-${issueId++}`,
        area: 'fuentes',
        severidad: 'advertencia',
        ubicacion: `Fuente: ${src.titulo}`,
        titulo: 'Fuente potencialmente desactualizada',
        descripcion: `Se detectó fecha ${src.fechaPublicacionDetectada || 'antigua'} en el contenido real de la fuente.`,
        recomendacion: 'Contrasta si la información sigue vigente o actualízala.',
        metodo: 'inspeccion_contenido_fuente',
      });
    }
  }

  for (const item of Array.isArray(aiParsed?.erroresCriticos) ? aiParsed.erroresCriticos : []) {
    erroresCriticos.push({
      id: `ai-c-${issueId++}`,
      area: item?.area === 'fuentes' || item?.area === 'pedagogia' ? item.area : 'contenido',
      severidad: 'critico',
      ubicacion: sanitizeText(item?.ubicacion, 160) || 'Curso',
      titulo: sanitizeText(item?.titulo, 180) || 'Hallazgo crítico detectado en revisión',
      descripcion: sanitizeText(item?.descripcion, 600),
      recomendacion: sanitizeText(item?.recomendacion, 500),
      metodo: 'analisis_automatico_ia',
    });
  }

  for (const item of Array.isArray(aiParsed?.advertencias) ? aiParsed.advertencias : []) {
    advertencias.push({
      id: `ai-w-${issueId++}`,
      area: item?.area === 'fuentes' || item?.area === 'pedagogia' ? item.area : 'contenido',
      severidad: 'advertencia',
      ubicacion: sanitizeText(item?.ubicacion, 160) || 'Curso',
      titulo: sanitizeText(item?.titulo, 180) || 'Advertencia detectada en revisión',
      descripcion: sanitizeText(item?.descripcion, 600),
      recomendacion: sanitizeText(item?.recomendacion, 500),
      metodo: 'analisis_automatico_ia',
    });
  }

  const sourceByTitle = new Map<string, SourceAuditEntry>();
  for (const src of sourceEntries) sourceByTitle.set(src.titulo.trim().toLowerCase(), src);
  const rawSourceByTitle = new Map<string, CourseReference>();
  for (const ref of courseSources) {
    if (ref?.titulo) rawSourceByTitle.set(ref.titulo.trim().toLowerCase(), ref);
  }

  const afirmaciones: AuditClaim[] = [];
  const seenClaimKeys = new Set<string>();
  let claimId = 1;
  const rawClaimsList = [
    ...(Array.isArray(aiParsed?.afirmaciones) ? aiParsed.afirmaciones : []),
    ...structural.detectedClaims,
  ];

  for (const item of rawClaimsList) {
    const exactText = sanitizeText(item?.textoExacto || item?.afirmacion, 500);
    if (!exactText) continue;
    const dedupeKey = `${sanitizeText(item?.leccionCodigo, 20)}:${exactText.slice(0, 60).toLowerCase()}`;
    if (seenClaimKeys.has(dedupeKey)) continue;
    seenClaimKeys.add(dedupeKey);

    const associatedTitle = sanitizeText(item?.fuenteAsociadaTitulo, 220);
    const matchedAudited = associatedTitle
      ? sourceByTitle.get(associatedTitle.toLowerCase())
      : undefined;
    const matchedRef = associatedTitle
      ? rawSourceByTitle.get(associatedTitle.toLowerCase())
      : undefined;

    let finalState: AuditClaim['estado'] = 'no_verificada';
    let finalMethod: AuditClaim['metodo'] =
      item?.metodo === 'comprobacion_local_estructural'
        ? 'comprobacion_local_estructural'
        : 'analisis_automatico_ia';
    let evidenciaFragmento: string | undefined;
    let origenEvidencia: AuditClaim['origenEvidencia'] = 'sin_evidencia_externa';
    let sourceTitleForClaim = matchedAudited?.titulo || matchedRef?.titulo;
    let sourceUrlForClaim: string | undefined;
    let motivo = sanitizeText(item?.motivo, 400);

    const candidateSources: SourceAuditEntry[] = matchedAudited
      ? [matchedAudited]
      : sourceEntries.filter((s) => s.contenidoAccesible && s.url);

    for (const candidate of candidateSources) {
      if (!candidate.url) continue;
      const pageText =
        pageTextByUrl.get(candidate.url) ||
        (candidate.finalUrl ? pageTextByUrl.get(candidate.finalUrl) : undefined);
      if (!pageText) continue;
      const evalResult = verifyClaimAgainstPageText(exactText, pageText);
      if (candidate === matchedAudited) {
        candidate.respaldoAfirmacion = evalResult.soporte;
        if (evalResult.evidenciaFragmento) candidate.evidenciaExtracto = evalResult.evidenciaFragmento;
      }
      if (
        evalResult.soporte === 'respalda' ||
        evalResult.soporte === 'contradice' ||
        evalResult.soporte === 'parcial'
      ) {
        finalState = evalResult.estadoAfirmacion;
        finalMethod = 'inspeccion_contenido_fuente';
        evidenciaFragmento = evalResult.evidenciaFragmento;
        origenEvidencia = 'pagina_real_extraida';
        sourceTitleForClaim = candidate.titulo;
        sourceUrlForClaim = candidate.finalUrl || candidate.url;
        motivo = evalResult.motivo;
        if (evalResult.soporte === 'contradice' || evalResult.soporte === 'respalda') break;
      }
    }

    afirmaciones.push({
      id: `claim-${claimId++}`,
      leccionCodigo: sanitizeText(item?.leccionCodigo, 24) || 'General',
      leccionTitulo: sanitizeText(item?.leccionTitulo, 160) || 'Curso',
      textoExacto: exactText,
      afirmacion: exactText,
      tipo:
        item?.tipo === 'dato' ||
        item?.tipo === 'estadistica' ||
        item?.tipo === 'fecha' ||
        item?.tipo === 'hecho_tecnico' ||
        item?.tipo === 'contradiccion' ||
        item?.tipo === 'posible_error'
          ? item.tipo
          : 'hecho_tecnico',
      importancia:
        item?.importancia === 'alta' || item?.importancia === 'media' || item?.importancia === 'baja'
          ? item.importancia
          : 'media',
      estado: finalState,
      metodo: finalMethod,
      fuenteAsociadaTitulo: sourceTitleForClaim || undefined,
      fuenteAsociadaUrl: sourceUrlForClaim || undefined,
      evidenciaFragmento,
      origenEvidencia,
      fechaConsulta: now,
      motivo,
      sugerencia: sanitizeText(item?.sugerencia, 400),
      ultimaComprobacionEn: now,
    });
  }

  const pedagogiaRaw = aiParsed?.pedagogia ?? {};
  const pedagogia: PedagogicalCheckResult = {
    alineacionObjetivosResumen:
      sanitizeText(pedagogiaRaw.alineacionObjetivosResumen, 700) ||
      'No se devolvió un resumen detallado de alineación de objetivos.',
    alineacionObjetivosOk: Boolean(pedagogiaRaw.alineacionObjetivosOk),
    contenidoRepetido: Array.from(
      new Set([
        ...structural.repeatedContent,
        ...(Array.isArray(pedagogiaRaw.contenidoRepetido)
          ? pedagogiaRaw.contenidoRepetido.map((x: any) => sanitizeText(x, 300)).filter(Boolean)
          : []),
      ])
    ),
    ejerciciosYSoluciones: Array.isArray(pedagogiaRaw.ejerciciosYSoluciones)
      ? pedagogiaRaw.ejerciciosYSoluciones.map((x: any) => sanitizeText(x, 320)).filter(Boolean)
      : [],
    evaluacionesJustificadasOk:
      Boolean(pedagogiaRaw.evaluacionesJustificadasOk) && structural.quizProblems.length === 0,
    evaluacionesProblemas: Array.from(
      new Set([
        ...structural.quizProblems,
        ...(Array.isArray(pedagogiaRaw.evaluacionesProblemas)
          ? pedagogiaRaw.evaluacionesProblemas.map((x: any) => sanitizeText(x, 320)).filter(Boolean)
          : []),
      ])
    ),
    actividadesBajoValor: Array.isArray(pedagogiaRaw.actividadesBajoValor)
      ? pedagogiaRaw.actividadesBajoValor.map((x: any) => sanitizeText(x, 320)).filter(Boolean)
      : [],
  };

  const recomendacionesMejora: string[] = Array.isArray(aiParsed?.recomendacionesMejora)
    ? aiParsed.recomendacionesMejora.map((x: any) => sanitizeText(x, 360)).filter(Boolean)
    : [];

  const finalized = recomputeAuditReportSummary({
    ejecutadoEn: now,
    ultimaComprobacionFuentesEn: sourcesCheckedAt,
    verificacionWebDisponible,
    notaVerificacionWeb,
    resumenEjecutivo:
      sanitizeText(aiParsed?.resumenEjecutivo, 800) ||
      'Se completó la revisión automática del curso junto con la inspección real del contenido de las fuentes accesibles.',
    publicacion: {
      estado: 'auditoria_automatica_completada',
      puedePublicarComoVerificado: false,
      auditoriaAutomaticaCompletada: true,
      verificacionExternaCompletada: false,
      revisionHumanaPendiente: true,
      cursoAprobadoPublicacion: false,
      motivosBloqueo: [],
      puntuacionCalidad: 0,
    },
    erroresCriticos,
    advertencias,
    recomendacionesMejora,
    afirmaciones,
    fuentesAuditadas: sourceEntries,
    enlacesRotos: [],
    pedagogia,
    contadores: {
      leccionesAnalizadas: structural.lessonsCount,
      criticos: 0,
      advertencias: 0,
      afirmacionesPendientes: 0,
      afirmacionesRespaldadasExternamente: 0,
      fuentesComprobadas: sourceEntries.length,
      fuentesVerificadasExternamente: 0,
      enlacesActivos: 0,
      enlacesRotos: 0,
      recomendaciones: recomendacionesMejora.length,
    },
  });
  if (previousAuditEntry) {
    finalized.comparativaAnterior = compareAuditWithPrevious(finalized, previousAuditEntry);
  }
  return finalized;
}

export async function runBuiltInAuditVerificationSuite(): Promise<AuditTestSuiteResult> {
  const executedAt = new Date().toISOString();
  const casos: AuditTestCaseResult[] = [];
  const referenceYear = new Date().getUTCFullYear();

  {
    const claim = 'El protocolo HTTPS cifra las comunicaciones web utilizando TLS en puerto 443.';
    const html = `<html><head><title>Guía oficial HTTPS</title><meta property="og:site_name" content="MDN Web Docs" /><meta property="article:modified_time" content="${referenceYear}-02-15" /></head><body><p>El protocolo HTTPS cifra las comunicaciones web utilizando TLS en puerto 443 para proteger la integridad y privacidad de los datos entre navegador y servidor.</p></body></html>`;
    const meta = analyzeFetchedPageContent(html, 'text/html', 'developer.mozilla.org', null, referenceYear);
    const res = verifyClaimAgainstPageText(claim, meta.plainText);
    const excerptValid = Boolean(
      res.evidenciaFragmento && isVerbatimExcerptInText(res.evidenciaFragmento, meta.plainText)
    );
    casos.push({
      id: 'test-true-claim',
      categoria: 'afirmacion_verdadera',
      nombre: 'Detección de afirmación verdadera con evidencia literal',
      entrada: claim,
      resultadoEsperado: 'estado: verificada + evidencia literal presente en la fuente',
      resultadoObtenido: `estado: ${res.estadoAfirmacion} · soporte: ${res.soporte} · evidencia literal válida: ${excerptValid ? 'Sí' : 'No'}`,
      evidencia: res.evidenciaFragmento || '(sin fragmento)',
      aprobado: res.estadoAfirmacion === 'verificada' && res.soporte === 'respalda' && excerptValid,
    });
  }

  {
    const claim = 'El estándar HTTP/2 utiliza exclusivamente 12 puertos obligatorios simultáneos.';
    const html = `<html><head><title>RFC HTTP/2</title></head><body><p>El estándar HTTP/2 no utiliza 12 puertos obligatorios simultáneos; opera sobre una única conexión TCP multiplexada en el puerto habitual.</p></body></html>`;
    const meta = analyzeFetchedPageContent(html, 'text/html', 'datatracker.ietf.org', null, referenceYear);
    const res = verifyClaimAgainstPageText(claim, meta.plainText);
    casos.push({
      id: 'test-false-claim',
      categoria: 'afirmacion_falsa',
      nombre: 'Detección de afirmación falsa o contradicha',
      entrada: claim,
      resultadoEsperado: 'estado: contradicha · soporte: contradice',
      resultadoObtenido: `estado: ${res.estadoAfirmacion} · soporte: ${res.soporte}`,
      evidencia: res.evidenciaFragmento || res.motivo,
      aprobado: res.estadoAfirmacion === 'contradicha' && res.soporte === 'contradice',
    });
  }

  {
    const oldYear = referenceYear - 7;
    const html = `<html><head><title>Estadísticas históricas</title><meta property="article:published_time" content="${oldYear}-04-10" /></head><body><p>Informe anual de uso de navegadores publicado en ${oldYear} con datos correspondientes a ese ejercicio fiscal.</p></body></html>`;
    const meta = analyzeFetchedPageContent(html, 'text/html', 'informe-ejemplo.org', null, referenceYear);
    casos.push({
      id: 'test-outdated-data',
      categoria: 'dato_desactualizado',
      nombre: 'Detección de fuente o dato desactualizado',
      entrada: `Publicación fechada en ${oldYear}-04-10`,
      resultadoEsperado: 'actualizacionEstado: desactualizada',
      resultadoObtenido: `actualizacionEstado: ${meta.actualizacionEstado} · fecha detectada: ${meta.fechaPublicacionDetectada || 'ninguna'}`,
      evidencia: `Antigüedad aproximada: ${referenceYear - oldYear} años respecto a ${referenceYear}.`,
      aprobado:
        meta.actualizacionEstado === 'desactualizada' &&
        Boolean(meta.fechaPublicacionDetectada?.startsWith(String(oldYear))),
    });
  }

  {
    const missingUrl = 'https://referencia-inexistente-profesoria-test.invalid/manual-no-existe';
    const inspected = await inspectExternalSourceSafely(missingUrl);
    casos.push({
      id: 'test-missing-reference',
      categoria: 'referencia_inexistente',
      nombre: 'Rechazo de referencia con dominio inexistente',
      entrada: missingUrl,
      resultadoEsperado: 'paginaExiste: false · contenidoAccesible: false',
      resultadoObtenido: `paginaExiste: ${inspected.paginaExiste} · contenidoAccesible: ${inspected.contenidoAccesible} · estadoEnlace: ${inspected.estadoEnlace}`,
      evidencia: inspected.detalle,
      aprobado:
        !inspected.paginaExiste &&
        !inspected.contenidoAccesible &&
        inspected.estadoEnlace !== 'activo',
    });
  }

  {
    const soft404Html = `<html><head><title>404 - Página no encontrada</title></head><body><h1>Error 404</h1><p>Lo sentimos, la página no encontrada no existe en este servidor.</p></body></html>`;
    const softMeta = analyzeFetchedPageContent(soft404Html, 'text/html', 'ejemplo.org', null, referenceYear);
    const ssrfBlocked = await inspectExternalSourceSafely('http://127.0.0.1:3000/interno');
    casos.push({
      id: 'test-broken-link',
      categoria: 'enlace_roto',
      nombre: 'Detección de enlace roto (soft 404) y bloqueo de dirección interna',
      entrada: 'HTML HTTP 200 "404 Página no encontrada" + http://127.0.0.1:3000/interno',
      resultadoEsperado: 'esSoft404: true · contenidoAccesible: false · dirección interna bloqueada',
      resultadoObtenido: `esSoft404: ${softMeta.esSoft404} · contenidoAccesible: ${softMeta.contenidoAccesible} · interna: ${ssrfBlocked.estadoEnlace}`,
      evidencia: `${softMeta.motivoInaccesible || ''} ${ssrfBlocked.detalle}`.trim(),
      aprobado:
        softMeta.esSoft404 &&
        !softMeta.contenidoAccesible &&
        ssrfBlocked.estadoEnlace === 'no_permitido',
    });
  }

  {
    const claim = 'La tasa media de abandono de carrito en tiendas de electrónica fue del 69% en 2024.';
    const unrelatedHtml = `<html><head><title>Recetas tradicionales de panadería</title><meta property="og:site_name" content="Cocina Casera" /></head><body><p>Para preparar pan de masa madre necesitas harina de fuerza, agua templada, sal marina y una fermentación lenta en nevera durante doce horas.</p></body></html>`;
    const meta = analyzeFetchedPageContent(unrelatedHtml, 'text/html', 'cocina-ejemplo.org', null, referenceYear);
    const res = verifyClaimAgainstPageText(claim, meta.plainText);
    casos.push({
      id: 'test-unsupported-source',
      categoria: 'fuente_no_respalda',
      nombre: 'Detección de fuente accesible que no respalda la afirmación',
      entrada: claim,
      resultadoEsperado: 'soporte: no_respalda · estado: no_verificada',
      resultadoObtenido: `soporte: ${res.soporte} · estado: ${res.estadoAfirmacion}`,
      evidencia: res.motivo,
      aprobado: res.soporte === 'no_respalda' && res.estadoAfirmacion === 'no_verificada',
    });
  }

  const aprobados = casos.filter((c) => c.aprobado).length;
  return {
    ejecutadoEn: executedAt,
    total: casos.length,
    aprobados,
    fallidos: casos.length - aprobados,
    casos,
  };
}

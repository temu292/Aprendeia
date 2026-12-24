import type { Env, VerifiedAuthUser } from './types.ts';

const BOOTSTRAP_ADMIN_EMAIL = 'h52219438@gmail.com';
const DEFAULT_FIREBASE_PROJECT_ID = 'gen-lang-client-0630217237';
const CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function base64UrlToBytes(str: string): Uint8Array {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return base64ToBytes(normalized + '='.repeat(padLen));
}

function pemToDerBytes(pem: string): Uint8Array {
  const clean = pem
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, '')
    .replace(/-----END [A-Z0-9 ]+-----/g, '')
    .replace(/\s+/g, '');
  return base64ToBytes(clean);
}

// Minimal DER TLV reader to extract SubjectPublicKeyInfo (SPKI) from an X.509 certificate
// so Web Crypto `crypto.subtle.importKey('spki', ...)` works natively in Cloudflare Workers.
function readDerElement(bytes: Uint8Array, offset: number): {
  tag: number;
  headerLength: number;
  length: number;
  start: number;
  end: number;
} {
  if (offset >= bytes.length) throw new Error('DER truncado');
  const tag = bytes[offset];
  let lenByte = bytes[offset + 1];
  let headerLength = 2;
  let length = 0;
  if ((lenByte & 0x80) === 0) {
    length = lenByte;
  } else {
    const numOctets = lenByte & 0x7f;
    if (numOctets === 0 || offset + 2 + numOctets > bytes.length) {
      throw new Error('Longitud DER inválida');
    }
    headerLength = 2 + numOctets;
    for (let i = 0; i < numOctets; i += 1) {
      length = (length << 8) | bytes[offset + 2 + i];
    }
  }
  const start = offset;
  const end = offset + headerLength + length;
  if (end > bytes.length) throw new Error('Elemento DER fuera de límites');
  return { tag, headerLength, length, start, end };
}

export function extractSpkiFromX509CertificatePem(pem: string): Uint8Array {
  const certBytes = pemToDerBytes(pem);
  const certSeq = readDerElement(certBytes, 0);
  if (certSeq.tag !== 0x30) throw new Error('Certificado X.509 inválido');

  const tbsSeq = readDerElement(certBytes, certSeq.start + certSeq.headerLength);
  if (tbsSeq.tag !== 0x30) throw new Error('TBSCertificate inválido');

  let pos = tbsSeq.start + tbsSeq.headerLength;
  const first = readDerElement(certBytes, pos);
  // Optional version field [0] EXPLICIT
  if (first.tag === 0xa0) {
    pos = first.end;
  }
  // Skip serialNumber, signature, issuer, validity, subject (5 elements)
  for (let i = 0; i < 5; i += 1) {
    const el = readDerElement(certBytes, pos);
    pos = el.end;
  }
  const spkiEl = readDerElement(certBytes, pos);
  if (spkiEl.tag !== 0x30) throw new Error('SubjectPublicKeyInfo inválido');
  return certBytes.slice(spkiEl.start, spkiEl.end);
}

async function getGoogleCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(CERTS_URL);
  if (!resp.ok) {
    throw new Error(`No se pudieron obtener los certificados de Firebase (${resp.status})`);
  }
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600 * 1000;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + ttlMs;
  return cachedCerts;
}

export async function verifyFirebaseIdToken(
  token: string,
  env: Env
): Promise<VerifiedAuthUser> {
  const projectId = (env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID).trim();
  if (!projectId) {
    throw new Error('FIREBASE_PROJECT_ID no está configurado en el Worker.');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Token de sesión con formato inválido.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const decoder = new TextDecoder();
  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  try {
    header = JSON.parse(decoder.decode(base64UrlToBytes(headerB64)));
    payload = JSON.parse(decoder.decode(base64UrlToBytes(payloadB64)));
  } catch {
    throw new Error('Token de sesión con formato inválido.');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algoritmo o identificador de firma no válido.');
  }

  const certs = await getGoogleCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Clave pública de firma no reconocida.');
  }

  const spkiBytes = extractSpkiFromX509CertificatePem(certPem);
  const key = await crypto.subtle.importKey(
    'spki',
    spkiBytes.buffer.slice(spkiBytes.byteOffset, spkiBytes.byteOffset + spkiBytes.byteLength) as ArrayBuffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signedData = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const sigBytes = base64UrlToBytes(signatureB64);
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer,
    signedData
  );
  if (!ok) {
    throw new Error('Firma criptográfica del token inválida.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) {
    throw new Error('Audiencia del token no coincide con el proyecto.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Emisor del token no válido.');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Identificador de usuario (sub) inválido.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('La sesión ha expirado. Vuelve a iniciar sesión.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Fecha de emisión del token no válida.');
  }

  const email = typeof payload.email === 'string' ? payload.email : '';
  const emailVerified = payload.email_verified === true;
  const isAdmin =
    emailVerified && email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

  return {
    uid: payload.sub,
    email,
    emailVerified,
    isAdmin,
    name: typeof payload.name === 'string' ? payload.name : undefined,
  };
}

export async function resolveOptionalAuth(
  request: Request,
  env: Env
): Promise<{ user?: VerifiedAuthUser; error?: string }> {
  const authHeader = request.headers.get('authorization');
  if (!authHeader) return {};
  if (!authHeader.startsWith('Bearer ')) {
    return { error: 'Cabecera Authorization inválida.' };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return { error: 'Token de autenticación vacío.' };
  }
  try {
    const user = await verifyFirebaseIdToken(token, env);
    return { user };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Sesión no válida.' };
  }
}

import {
  analyzeFetchedPageContent,
  inspectExternalSourceSafely,
  isVerbatimExcerptInText,
  verifyClaimAgainstPageText,
} from './serverAudit.ts';
import type {
  AuditTestCaseResult,
  AuditTestSuiteResult,
} from './src/types/course.ts';

/**
 * Executes the 6 mandatory real verification test cases directly against the
 * production audit functions (evidence extraction, contradiction detection,
 * freshness parsing, DNS non-existence, soft-404/broken link, and unrelated source).
 */
export async function runBuiltInAuditVerificationSuite(): Promise<AuditTestSuiteResult> {
  const executedAt = new Date().toISOString();
  const casos: AuditTestCaseResult[] = [];
  const referenceYear = new Date().getUTCFullYear();

  // 1. Afirmación verdadera (respaldada con evidencia literal exacta)
  {
    const claim = 'El protocolo HTTPS cifra las comunicaciones web utilizando TLS en puerto 443.';
    const html = `<html><head><title>Guía oficial HTTPS</title><meta property="og:site_name" content="MDN Web Docs" /><meta property="article:modified_time" content="${referenceYear}-02-15" /></head><body><p>El protocolo HTTPS cifra las comunicaciones web utilizando TLS en puerto 443 para proteger la integridad y privacidad de los datos entre navegador y servidor.</p></body></html>`;
    const meta = analyzeFetchedPageContent(html, 'text/html', 'developer.mozilla.org', null, referenceYear);
    const res = verifyClaimAgainstPageText(claim, meta.plainText);
    const excerptValid = Boolean(res.evidenciaFragmento && isVerbatimExcerptInText(res.evidenciaFragmento, meta.plainText));
    const passed = res.estadoAfirmacion === 'verificada' && res.soporte === 'respalda' && excerptValid;
    casos.push({
      id: 'test-true-claim',
      categoria: 'afirmacion_verdadera',
      nombre: 'Detección de afirmación verdadera con evidencia literal',
      entrada: claim,
      resultadoEsperado: 'estado: verificada + evidencia literal presente en la fuente',
      resultadoObtenido: `estado: ${res.estadoAfirmacion} · soporte: ${res.soporte} · evidencia literal válida: ${excerptValid ? 'Sí' : 'No'}`,
      evidencia: res.evidenciaFragmento || '(sin fragmento)',
      aprobado: passed,
    });
  }

  // 2. Afirmación falsa (contradicha por cifras o negación en la fuente)
  {
    const claim = 'El estándar HTTP/2 utiliza exclusivamente 12 puertos obligatorios simultáneos.';
    const html = `<html><head><title>RFC HTTP/2</title></head><body><p>El estándar HTTP/2 no utiliza 12 puertos obligatorios simultáneos; opera sobre una única conexión TCP multiplexada en el puerto habitual.</p></body></html>`;
    const meta = analyzeFetchedPageContent(html, 'text/html', 'datatracker.ietf.org', null, referenceYear);
    const res = verifyClaimAgainstPageText(claim, meta.plainText);
    const passed = res.estadoAfirmacion === 'contradicha' && res.soporte === 'contradice';
    casos.push({
      id: 'test-false-claim',
      categoria: 'afirmacion_falsa',
      nombre: 'Detección de afirmación falsa o contradicha',
      entrada: claim,
      resultadoEsperado: 'estado: contradicha · soporte: contradice',
      resultadoObtenido: `estado: ${res.estadoAfirmacion} · soporte: ${res.soporte}`,
      evidencia: res.evidenciaFragmento || res.motivo,
      aprobado: passed,
    });
  }

  // 3. Dato desactualizado (fecha de publicación antigua > 4 años)
  {
    const oldYear = referenceYear - 7;
    const html = `<html><head><title>Estadísticas históricas</title><meta property="article:published_time" content="${oldYear}-04-10" /></head><body><p>Informe anual de uso de navegadores publicado en ${oldYear} con datos correspondientes a ese ejercicio fiscal.</p></body></html>`;
    const meta = analyzeFetchedPageContent(html, 'text/html', 'informe-ejemplo.org', null, referenceYear);
    const passed = meta.actualizacionEstado === 'desactualizada' && Boolean(meta.fechaPublicacionDetectada?.startsWith(String(oldYear)));
    casos.push({
      id: 'test-outdated-data',
      categoria: 'dato_desactualizado',
      nombre: 'Detección de fuente o dato desactualizado',
      entrada: `Publicación fechada en ${oldYear}-04-10`,
      resultadoEsperado: 'actualizacionEstado: desactualizada',
      resultadoObtenido: `actualizacionEstado: ${meta.actualizacionEstado} · fecha detectada: ${meta.fechaPublicacionDetectada || 'ninguna'}`,
      evidencia: `Antigüedad aproximada: ${referenceYear - oldYear} años respecto a ${referenceYear}.`,
      aprobado: passed,
    });
  }

  // 4. Referencia inexistente (dominio inexistente en DNS)
  {
    const missingUrl = 'https://referencia-inexistente-profesoria-test.invalid/manual-no-existe';
    const inspected = await inspectExternalSourceSafely(missingUrl);
    const passed = !inspected.paginaExiste && !inspected.contenidoAccesible && inspected.estadoEnlace !== 'activo';
    casos.push({
      id: 'test-missing-reference',
      categoria: 'referencia_inexistente',
      nombre: 'Rechazo de referencia con dominio inexistente',
      entrada: missingUrl,
      resultadoEsperado: 'paginaExiste: false · contenidoAccesible: false',
      resultadoObtenido: `paginaExiste: ${inspected.paginaExiste} · contenidoAccesible: ${inspected.contenidoAccesible} · estadoEnlace: ${inspected.estadoEnlace}`,
      evidencia: inspected.detalle,
      aprobado: passed,
    });
  }

  // 5. Enlace roto (soft-404 + protección contra dirección local)
  {
    const soft404Html = `<html><head><title>404 - Página no encontrada</title></head><body><h1>Error 404</h1><p>Lo sentimos, la página no encontrada no existe en este servidor.</p></body></html>`;
    const softMeta = analyzeFetchedPageContent(soft404Html, 'text/html', 'ejemplo.org', null, referenceYear);
    const ssrfBlocked = await inspectExternalSourceSafely('http://127.0.0.1:3000/interno');
    const passed = softMeta.esSoft404 && !softMeta.contenidoAccesible && ssrfBlocked.estadoEnlace === 'no_permitido';
    casos.push({
      id: 'test-broken-link',
      categoria: 'enlace_roto',
      nombre: 'Detección de enlace roto (soft 404) y bloqueo de dirección interna',
      entrada: 'HTML HTTP 200 "404 Página no encontrada" + http://127.0.0.1:3000/interno',
      resultadoEsperado: 'esSoft404: true · contenidoAccesible: false · dirección interna bloqueada',
      resultadoObtenido: `esSoft404: ${softMeta.esSoft404} · contenidoAccesible: ${softMeta.contenidoAccesible} · interna: ${ssrfBlocked.estadoEnlace}`,
      evidencia: `${softMeta.motivoInaccesible || ''} ${ssrfBlocked.detalle}`.trim(),
      aprobado: passed,
    });
  }

  // 6. Fuente real accesible que NO respalda la afirmación
  {
    const claim = 'La tasa media de abandono de carrito en tiendas de electrónica fue del 69% en 2024.';
    const unrelatedHtml = `<html><head><title>Recetas tradicionales de panadería</title><meta property="og:site_name" content="Cocina Casera" /></head><body><p>Para preparar pan de masa madre necesitas harina de fuerza, agua templada, sal marina y una fermentación lenta en nevera durante doce horas.</p></body></html>`;
    const meta = analyzeFetchedPageContent(unrelatedHtml, 'text/html', 'cocina-ejemplo.org', null, referenceYear);
    const res = verifyClaimAgainstPageText(claim, meta.plainText);
    const passed = res.soporte === 'no_respalda' && res.estadoAfirmacion === 'no_verificada';
    casos.push({
      id: 'test-unsupported-source',
      categoria: 'fuente_no_respalda',
      nombre: 'Detección de fuente accesible que no respalda la afirmación',
      entrada: claim,
      resultadoEsperado: 'soporte: no_respalda · estado: no_verificada',
      resultadoObtenido: `soporte: ${res.soporte} · estado: ${res.estadoAfirmacion}`,
      evidencia: res.motivo,
      aprobado: passed,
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

// Allow direct CLI execution via `npx tsx serverAuditTests.ts`
const isDirectRun =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.includes('serverAuditTests');

if (isDirectRun) {
  runBuiltInAuditVerificationSuite()
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
      if (result.fallidos > 0) process.exit(1);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

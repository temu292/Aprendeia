import { strToU8, zipSync, type Zippable } from 'fflate';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { CourseLesson, CourseUnit, GeneratedCourse, QuizQuestion } from '../src/types/course.ts';
import {
  EXPORT_FORMAT_META,
  sanitizeExportFilename,
  type ExportFormat,
} from './exportPermissions.ts';

export interface CourseExportOptions {
  ownerName?: string;
  includeAnswerKey?: boolean;
}

export interface CourseExportResult {
  bytes: Uint8Array;
  contentType: string;
  filename: string;
  extension: string;
  format: ExportFormat;
}

const MODALITY_LABELS: Record<string, string> = {
  personal: 'Aprendizaje personal',
  propio: 'Formación de autor / instructor',
  corporativo: 'Formación para empresas y equipos',
};

const STATUS_LABELS: Record<string, string> = {
  borrador: 'Borrador',
  publicado: 'Publicado',
  archivado: 'Archivado',
};

// ---------------------------------------------------------------------------
// Text / XML / HTML / PDF-WinAnsi Sanitizers
// ---------------------------------------------------------------------------
function stripControlChars(input: unknown): string {
  return String(input ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

function escapeXml(input: unknown): string {
  return stripControlChars(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(input: unknown): string {
  return stripControlChars(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Ensures text uses only WinAnsi (Windows-1252) compatible characters so pdf-lib
 * StandardFonts never throw while preserving all Spanish accents and punctuation.
 */
function toWinAnsiSafe(input: unknown): string {
  const cleaned = stripControlChars(input)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\t/g, '  ')
    .replace(/\u2192|\u279C|\u27A1/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2022|\u25AA|\u25CF/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u2713|\u2714|\u2705/g, '[OK]')
    .replace(/\u2717|\u2718|\u274C/g, '[X]')
    .replace(/\u00A0/g, ' ');

  const allowedExtras = new Set([
    0x20ac, // €
    0x2013, // –
    0x2014, // —
    0x2026, // …
    0x00ab, // «
    0x00bb, // »
    0x00b7, // ·
    0x00ba, // º
    0x00aa, // ª
    0x00bf, // ¿
    0x00a1, // ¡
    0x00b0, // °
  ]);

  let out = '';
  for (const ch of cleaned) {
    const cp = ch.codePointAt(0) ?? 32;
    if (
      ch === '\n' ||
      (cp >= 0x20 && cp <= 0x7e) ||
      (cp >= 0xa0 && cp <= 0xff) ||
      allowedExtras.has(cp)
    ) {
      out += ch;
    } else if (cp > 0xff) {
      out += ' ';
    }
  }
  return out;
}

function safeList(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  return arr.map((item) => stripControlChars(item).trim()).filter(Boolean);
}

function countCourseTotals(course: GeneratedCourse): { units: number; lessons: number; minutes: number } {
  const units = Array.isArray(course.unidades) ? course.unidades : [];
  let lessons = 0;
  let minutes = 0;
  for (const u of units) {
    const lList = Array.isArray(u.lecciones) ? u.lecciones : [];
    lessons += lList.length;
    for (const l of lList) {
      minutes += Number(l.duracionMinutos) > 0 ? Number(l.duracionMinutos) : 20;
    }
  }
  return { units: units.length, lessons, minutes };
}

function formatModality(course: GeneratedCourse): string {
  const mod = course.estudio?.modalidad;
  return mod && MODALITY_LABELS[mod] ? MODALITY_LABELS[mod] : MODALITY_LABELS.personal;
}

function formatStatus(course: GeneratedCourse): string {
  const st = course.estudio?.estado;
  return st && STATUS_LABELS[st] ? STATUS_LABELS[st] : 'Borrador';
}

// ---------------------------------------------------------------------------
// 1. PDF Generator (pdf-lib, A4 portrait, Spanish WinAnsi safe)
// ---------------------------------------------------------------------------
const PDF_PAGE_W = 595.28;
const PDF_PAGE_H = 841.89;
const PDF_MARGIN_X = 48;
const PDF_MARGIN_TOP = 56;
const PDF_MARGIN_BOTTOM = 54;
const PDF_CONTENT_W = PDF_PAGE_W - PDF_MARGIN_X * 2;

const COLOR_VIOLET = rgb(0.357, 0.129, 0.714); // #5B21B6
const COLOR_VIOLET_SOFT = rgb(0.957, 0.945, 0.996); // #F4F1FE
const COLOR_INK = rgb(0.082, 0.094, 0.153); // #151827
const COLOR_MUTED = rgb(0.388, 0.427, 0.502); // #636D80
const COLOR_BORDER = rgb(0.878, 0.894, 0.925); // #E0E4EC
const COLOR_WHITE = rgb(1, 1, 1);

function wrapTextToLines(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const safe = toWinAnsiSafe(text);
  const paragraphs = safe.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Handle very long unbroken tokens (e.g. URLs)
        if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export async function generateCoursePdf(
  course: GeneratedCourse,
  options: CourseExportOptions = {}
): Promise<Uint8Array> {
  const includeAnswerKey = options.includeAnswerKey !== false;
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toWinAnsiSafe(course.titulo || 'Curso ProfesorIA'));
  pdfDoc.setAuthor(toWinAnsiSafe(options.ownerName || course.estudio?.organizacion || 'ProfesorIA'));
  pdfDoc.setSubject(toWinAnsiSafe(course.subtitulo || course.descripcion || 'Material formativo'));
  pdfDoc.setCreator('ProfesorIA');
  pdfDoc.setProducer('ProfesorIA Export Engine');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

  const pages: PDFPage[] = [];
  let page = pdfDoc.addPage([PDF_PAGE_W, PDF_PAGE_H]);
  pages.push(page);
  let y = PDF_PAGE_H;

  const newPage = () => {
    page = pdfDoc.addPage([PDF_PAGE_W, PDF_PAGE_H]);
    pages.push(page);
    y = PDF_PAGE_H - PDF_MARGIN_TOP;
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < PDF_MARGIN_BOTTOM) {
      newPage();
    }
  };

  const drawLines = (
    text: string,
    opts: {
      font?: PDFFont;
      size?: number;
      color?: ReturnType<typeof rgb>;
      lineHeight?: number;
      indent?: number;
      maxWidth?: number;
      spaceAfter?: number;
    } = {}
  ) => {
    const font = opts.font ?? fontRegular;
    const size = opts.size ?? 10;
    const lineHeight = opts.lineHeight ?? size * 1.42;
    const indent = opts.indent ?? 0;
    const maxWidth = opts.maxWidth ?? PDF_CONTENT_W - indent;
    const color = opts.color ?? COLOR_INK;
    const lines = wrapTextToLines(text, font, size, maxWidth);

    for (const line of lines) {
      ensureSpace(lineHeight);
      if (line) {
        page.drawText(line, {
          x: PDF_MARGIN_X + indent,
          y: y - size,
          size,
          font,
          color,
        });
      }
      y -= lineHeight;
    }
    if (opts.spaceAfter) y -= opts.spaceAfter;
  };

  const drawBullet = (text: string, prefix = '-', size = 9.5) => {
    const font = fontRegular;
    const lineHeight = size * 1.42;
    const lines = wrapTextToLines(text, font, size, PDF_CONTENT_W - 18);
    if (lines.length === 0) return;
    ensureSpace(lineHeight);
    page.drawText(toWinAnsiSafe(prefix), {
      x: PDF_MARGIN_X + 4,
      y: y - size,
      size,
      font: fontBold,
      color: COLOR_VIOLET,
    });
    for (let i = 0; i < lines.length; i += 1) {
      if (i > 0) ensureSpace(lineHeight);
      page.drawText(lines[i], {
        x: PDF_MARGIN_X + 18,
        y: y - size,
        size,
        font,
        color: COLOR_INK,
      });
      y -= lineHeight;
    }
    y -= 2;
  };

  const drawQuizList = (questions: QuizQuestion[], headingLabel: string) => {
    if (!Array.isArray(questions) || questions.length === 0) return;
    ensureSpace(26);
    drawLines(headingLabel, { font: fontBold, size: 10.5, color: COLOR_VIOLET, spaceAfter: 4 });
    questions.forEach((q, qIdx) => {
      ensureSpace(44);
      drawLines(`${qIdx + 1}. ${q.pregunta}`, { font: fontBold, size: 9.5, spaceAfter: 2 });
      const opts = Array.isArray(q.opciones) ? q.opciones : [];
      for (const opt of opts) {
        drawLines(`${opt.letra}) ${opt.texto}`, { size: 9, indent: 12, color: COLOR_INK, spaceAfter: 1 });
      }
      if (includeAnswerKey && q.respuestaCorrecta) {
        drawLines(
          `Respuesta correcta: ${q.respuestaCorrecta}${q.explicacion ? ` - ${q.explicacion}` : ''}`,
          { font: fontItalic, size: 8.5, indent: 12, color: COLOR_MUTED, spaceAfter: 5 }
        );
      } else {
        y -= 4;
      }
    });
  };

  const totals = countCourseTotals(course);

  // --- Cover Page ---
  page.drawRectangle({
    x: 0,
    y: PDF_PAGE_H - 270,
    width: PDF_PAGE_W,
    height: 270,
    color: COLOR_VIOLET,
  });

  page.drawText(toWinAnsiSafe('PROFESORIA · AULA VIRTUAL'), {
    x: PDF_MARGIN_X,
    y: PDF_PAGE_H - 64,
    size: 10,
    font: fontBold,
    color: rgb(0.86, 0.82, 0.99),
  });

  let coverY = PDF_PAGE_H - 110;
  const titleLines = wrapTextToLines(course.titulo || 'Curso', fontBold, 24, PDF_CONTENT_W).slice(0, 4);
  for (const line of titleLines) {
    page.drawText(line, { x: PDF_MARGIN_X, y: coverY, size: 24, font: fontBold, color: COLOR_WHITE });
    coverY -= 30;
  }

  if (course.subtitulo) {
    coverY -= 6;
    const subLines = wrapTextToLines(course.subtitulo, fontRegular, 12.5, PDF_CONTENT_W).slice(0, 3);
    for (const line of subLines) {
      page.drawText(line, {
        x: PDF_MARGIN_X,
        y: coverY,
        size: 12.5,
        font: fontRegular,
        color: rgb(0.92, 0.90, 0.99),
      });
      coverY -= 18;
    }
  }

  y = PDF_PAGE_H - 308;

  // Metadata card
  page.drawRectangle({
    x: PDF_MARGIN_X,
    y: y - 96,
    width: PDF_CONTENT_W,
    height: 96,
    color: COLOR_VIOLET_SOFT,
    borderColor: COLOR_BORDER,
    borderWidth: 0.8,
  });

  const metaRows: Array<[string, string]> = [
    ['Nivel', course.nivel || 'General'],
    ['Duración', course.duracionEstimada || `${totals.minutes} min aprox.`],
    ['Estructura', `${totals.units} módulos · ${totals.lessons} lecciones`],
    ['Modalidad', formatModality(course)],
    ['Perfil objetivo', course.perfilObjetivo || 'Estudiantes y profesionales'],
    ['Estado', formatStatus(course)],
  ];
  metaRows.forEach(([label, value], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = PDF_MARGIN_X + 16 + col * (PDF_CONTENT_W / 2 - 8);
    const rowY = y - 24 - row * 28;
    page.drawText(toWinAnsiSafe(label.toUpperCase()), {
      x,
      y: rowY,
      size: 7,
      font: fontBold,
      color: COLOR_MUTED,
    });
    const clippedVal = wrapTextToLines(value, fontBold, 9.5, PDF_CONTENT_W / 2 - 28)[0] || '';
    page.drawText(clippedVal, { x, y: rowY - 12, size: 9.5, font: fontBold, color: COLOR_INK });
  });

  y -= 126;

  if (course.estudio?.organizacion) {
    drawLines(`Organización / Autor: ${course.estudio.organizacion}`, {
      font: fontBold,
      size: 10,
      color: COLOR_VIOLET,
      spaceAfter: 8,
    });
  } else if (options.ownerName) {
    drawLines(`Autor: ${options.ownerName}`, {
      font: fontBold,
      size: 10,
      color: COLOR_VIOLET,
      spaceAfter: 8,
    });
  }

  if (course.descripcion) {
    drawLines('Descripción del curso', { font: fontBold, size: 12, color: COLOR_INK, spaceAfter: 4 });
    drawLines(course.descripcion, { size: 10, spaceAfter: 12 });
  }

  if (course.proyectoIntegrador?.titulo) {
    ensureSpace(64);
    drawLines('Proyecto integrador', { font: fontBold, size: 12, color: COLOR_VIOLET, spaceAfter: 4 });
    drawLines(course.proyectoIntegrador.titulo, { font: fontBold, size: 10.5, spaceAfter: 2 });
    if (course.proyectoIntegrador.descripcion) {
      drawLines(course.proyectoIntegrador.descripcion, { size: 9.5, spaceAfter: 4 });
    }
    if (course.proyectoIntegrador.metaFinal) {
      drawLines(`Meta final: ${course.proyectoIntegrador.metaFinal}`, {
        font: fontItalic,
        size: 9,
        color: COLOR_MUTED,
        spaceAfter: 10,
      });
    }
  }

  const objetivos = safeList(course.objetivosAprendizaje);
  if (objetivos.length > 0) {
    ensureSpace(48);
    drawLines('Objetivos de aprendizaje', { font: fontBold, size: 12, color: COLOR_INK, spaceAfter: 5 });
    for (const obj of objetivos) drawBullet(obj, '-');
    y -= 8;
  }

  // --- Índice / Mapa del curso ---
  const units = Array.isArray(course.unidades) ? course.unidades : [];
  if (units.length > 0) {
    newPage();
    drawLines('Mapa general del curso', { font: fontBold, size: 16, color: COLOR_VIOLET, spaceAfter: 10 });
    for (const unit of units) {
      ensureSpace(36);
      drawLines(`Módulo ${unit.numero}: ${unit.titulo}`, { font: fontBold, size: 11, color: COLOR_INK, spaceAfter: 2 });
      if (unit.resumen) {
        drawLines(unit.resumen, { size: 9, color: COLOR_MUTED, indent: 8, spaceAfter: 3 });
      }
      for (const lesson of Array.isArray(unit.lecciones) ? unit.lecciones : []) {
        drawLines(
          `   ${lesson.codigo} ${lesson.titulo} (${lesson.duracionMinutos || 20} min)`,
          { size: 9, indent: 8, spaceAfter: 1.5 }
        );
      }
      y -= 6;
    }
  }

  // --- Units & Lessons ---
  for (const unit of units) {
    newPage();
    page.drawRectangle({
      x: PDF_MARGIN_X,
      y: y - 48,
      width: PDF_CONTENT_W,
      height: 48,
      color: COLOR_VIOLET_SOFT,
      borderColor: COLOR_VIOLET,
      borderWidth: 1,
    });
    page.drawText(toWinAnsiSafe(`MÓDULO ${unit.numero}`), {
      x: PDF_MARGIN_X + 14,
      y: y - 16,
      size: 8.5,
      font: fontBold,
      color: COLOR_VIOLET,
    });
    const unitTitleLine = wrapTextToLines(unit.titulo || '', fontBold, 14, PDF_CONTENT_W - 28)[0] || '';
    page.drawText(unitTitleLine, {
      x: PDF_MARGIN_X + 14,
      y: y - 36,
      size: 14,
      font: fontBold,
      color: COLOR_INK,
    });
    y -= 62;

    if (unit.resumen) {
      drawLines(unit.resumen, { font: fontItalic, size: 10, color: COLOR_MUTED, spaceAfter: 12 });
    }

    const lessons = Array.isArray(unit.lecciones) ? unit.lecciones : [];
    for (const lesson of lessons) {
      ensureSpace(64);
      drawLines(`${lesson.codigo} · ${lesson.titulo}`, {
        font: fontBold,
        size: 13,
        color: COLOR_VIOLET,
        spaceAfter: 2,
      });
      drawLines(`Duración estimada: ${lesson.duracionMinutos || 20} min`, {
        size: 8.5,
        color: COLOR_MUTED,
        spaceAfter: 6,
      });

      const b = lesson.bloques;
      if (!b) continue;

      const objL = safeList(b.objetivosLeccion);
      if (objL.length > 0) {
        drawLines('Objetivos de la lección', { font: fontBold, size: 10, color: COLOR_INK, spaceAfter: 2 });
        objL.forEach((o) => drawBullet(o, '-', 9));
        y -= 4;
      }

      if (b.ideaClave?.contenido) {
        drawLines(`Idea clave: ${b.ideaClave.titulo || ''}`, { font: fontBold, size: 10, color: COLOR_INK, spaceAfter: 2 });
        drawLines(b.ideaClave.contenido, { size: 9.5, spaceAfter: 7 });
      }

      if (b.ejemploAplicado?.desarrollo) {
        drawLines(`Ejemplo aplicado: ${b.ejemploAplicado.titulo || ''}`, {
          font: fontBold,
          size: 10,
          color: COLOR_INK,
          spaceAfter: 2,
        });
        if (b.ejemploAplicado.contexto) {
          drawLines(`Contexto: ${b.ejemploAplicado.contexto}`, {
            font: fontItalic,
            size: 9,
            color: COLOR_MUTED,
            spaceAfter: 2,
          });
        }
        drawLines(b.ejemploAplicado.desarrollo, { size: 9.5, spaceAfter: 7 });
      }

      if (b.demostracionPasoAPaso?.pasos?.length) {
        drawLines(`Demostración paso a paso: ${b.demostracionPasoAPaso.titulo || ''}`, {
          font: fontBold,
          size: 10,
          color: COLOR_INK,
          spaceAfter: 2,
        });
        b.demostracionPasoAPaso.pasos.forEach((paso, idx) => drawBullet(paso, `${idx + 1}.`, 9));
        if (b.demostracionPasoAPaso.resultadoEsperado) {
          drawLines(`Resultado esperado: ${b.demostracionPasoAPaso.resultadoEsperado}`, {
            font: fontItalic,
            size: 9,
            color: COLOR_MUTED,
            spaceAfter: 6,
          });
        }
      }

      if (b.actividadPractica?.consigna) {
        drawLines(`Actividad práctica: ${b.actividadPractica.titulo || ''}`, {
          font: fontBold,
          size: 10,
          color: COLOR_INK,
          spaceAfter: 2,
        });
        drawLines(b.actividadPractica.consigna, { size: 9.5, spaceAfter: 2 });
        if (b.actividadPractica.entregable) {
          drawLines(`Entregable: ${b.actividadPractica.entregable}`, {
            font: fontBold,
            size: 9,
            color: COLOR_MUTED,
            spaceAfter: 2,
          });
        }
        safeList(b.actividadPractica.criteriosEvaluacion).forEach((c) => drawBullet(c, '-', 8.5));
        y -= 4;
      }

      if (b.retoProyecto?.consigna) {
        drawLines(`Reto de proyecto: ${b.retoProyecto.titulo || ''}`, {
          font: fontBold,
          size: 10,
          color: COLOR_INK,
          spaceAfter: 2,
        });
        drawLines(b.retoProyecto.consigna, { size: 9.5, spaceAfter: 2 });
        if (b.retoProyecto.entregable) {
          drawLines(`Entregable: ${b.retoProyecto.entregable}`, {
            font: fontBold,
            size: 9,
            color: COLOR_MUTED,
            spaceAfter: 2,
          });
        }
        safeList(b.retoProyecto.criteriosEvaluacion).forEach((c) => drawBullet(c, '-', 8.5));
        y -= 4;
      }

      if (Array.isArray(b.testRapido) && b.testRapido.length > 0) {
        drawQuizList(b.testRapido, 'Test rápido de comprobación');
      }

      // Subtle divider between lessons
      ensureSpace(16);
      page.drawLine({
        start: { x: PDF_MARGIN_X, y: y - 4 },
        end: { x: PDF_PAGE_W - PDF_MARGIN_X, y: y - 4 },
        thickness: 0.6,
        color: COLOR_BORDER,
      });
      y -= 18;
    }
  }

  // --- Final Exam ---
  if (Array.isArray(course.evaluacionFinal) && course.evaluacionFinal.length > 0) {
    newPage();
    drawLines('Evaluación final del curso', { font: fontBold, size: 16, color: COLOR_VIOLET, spaceAfter: 8 });
    drawQuizList(course.evaluacionFinal, `${course.evaluacionFinal.length} preguntas integradoras`);
  }

  // --- Final Projects & References ---
  const finalProjects = Array.isArray(course.proyectosFinales) ? course.proyectosFinales : [];
  const refs = Array.isArray(course.fuentes) ? course.fuentes : [];
  if (finalProjects.length > 0 || refs.length > 0) {
    newPage();
    if (finalProjects.length > 0) {
      drawLines('Proyectos finales propuestos', { font: fontBold, size: 16, color: COLOR_VIOLET, spaceAfter: 8 });
      for (const proj of finalProjects) {
        ensureSpace(48);
        drawLines(proj.titulo, { font: fontBold, size: 11, color: COLOR_INK, spaceAfter: 2 });
        if (proj.descripcion) drawLines(proj.descripcion, { size: 9.5, spaceAfter: 3 });
        safeList(proj.pasosClave).forEach((p, idx) => drawBullet(p, `${idx + 1}.`, 9));
        if (proj.criterioExito) {
          drawLines(`Criterio de éxito: ${proj.criterioExito}`, {
            font: fontItalic,
            size: 9,
            color: COLOR_MUTED,
            spaceAfter: 10,
          });
        }
      }
    }

    if (refs.length > 0) {
      ensureSpace(42);
      drawLines('Fuentes y referencias', { font: fontBold, size: 16, color: COLOR_VIOLET, spaceAfter: 8 });
      for (const ref of refs) {
        ensureSpace(32);
        drawLines(`${ref.titulo} (${ref.tipo} · ${ref.autorOFuente})`, {
          font: fontBold,
          size: 9.5,
          color: COLOR_INK,
          spaceAfter: 1.5,
        });
        if (ref.descripcion) drawLines(ref.descripcion, { size: 8.5, color: COLOR_MUTED, spaceAfter: 1.5 });
        if (ref.url) drawLines(ref.url, { size: 8, color: COLOR_VIOLET, spaceAfter: 5 });
        else y -= 4;
      }
    }
  }

  // Add running headers (skip cover) and page numbers on all pages
  const totalPages = pages.length;
  const headerText = toWinAnsiSafe((course.titulo || 'ProfesorIA').slice(0, 75));
  pages.forEach((p, idx) => {
    if (idx > 0) {
      p.drawText(headerText, {
        x: PDF_MARGIN_X,
        y: PDF_PAGE_H - 30,
        size: 7.5,
        font: fontRegular,
        color: COLOR_MUTED,
      });
      p.drawLine({
        start: { x: PDF_MARGIN_X, y: PDF_PAGE_H - 36 },
        end: { x: PDF_PAGE_W - PDF_MARGIN_X, y: PDF_PAGE_H - 36 },
        thickness: 0.4,
        color: COLOR_BORDER,
      });
    }
    p.drawText(toWinAnsiSafe(`ProfesorIA · Exportado el ${new Date().toLocaleDateString('es-ES')}`), {
      x: PDF_MARGIN_X,
      y: 26,
      size: 7.5,
      font: fontRegular,
      color: COLOR_MUTED,
    });
    const pageLabel = `Página ${idx + 1} de ${totalPages}`;
    const labelW = fontRegular.widthOfTextAtSize(pageLabel, 7.5);
    p.drawText(toWinAnsiSafe(pageLabel), {
      x: PDF_PAGE_W - PDF_MARGIN_X - labelW,
      y: 26,
      size: 7.5,
      font: fontRegular,
      color: COLOR_MUTED,
    });
  });

  return pdfDoc.save();
}

// ---------------------------------------------------------------------------
// 2. DOCX Generator (Valid ECMA-376 WordprocessingML ZIP via fflate)
// ---------------------------------------------------------------------------
function docxRun(
  text: string,
  opts: { bold?: boolean; italic?: boolean; sizePt?: number; color?: string } = {}
): string {
  const sizeHalfPt = Math.round((opts.sizePt ?? 10.5) * 2);
  const rPr = [
    opts.bold ? '<w:b/>' : '',
    opts.italic ? '<w:i/>' : '',
    opts.color ? `<w:color w:val="${opts.color}"/>` : '',
    `<w:sz w:val="${sizeHalfPt}"/><w:szCs w:val="${sizeHalfPt}"/>`,
  ].join('');
  return `<w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

function docxParagraph(
  text: string,
  opts: {
    style?: string;
    bold?: boolean;
    italic?: boolean;
    sizePt?: number;
    color?: string;
    spaceBefore?: number;
    spaceAfter?: number;
    indentLeft?: number;
    shadingFill?: string;
    borderLeftColor?: string;
    pageBreakBefore?: boolean;
  } = {}
): string {
  const pPrParts: string[] = [];
  if (opts.style) pPrParts.push(`<w:pStyle w:val="${opts.style}"/>`);
  if (opts.pageBreakBefore) pPrParts.push('<w:pageBreakBefore/>');
  if (opts.spaceBefore !== undefined || opts.spaceAfter !== undefined) {
    pPrParts.push(
      `<w:spacing w:before="${opts.spaceBefore ?? 0}" w:after="${opts.spaceAfter ?? 120}" w:line="276" w:lineRule="auto"/>`
    );
  }
  if (opts.indentLeft !== undefined) {
    pPrParts.push(`<w:ind w:left="${opts.indentLeft}"/>`);
  }
  if (opts.shadingFill) {
    pPrParts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${opts.shadingFill}"/>`);
  }
  if (opts.borderLeftColor) {
    pPrParts.push(
      `<w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="${opts.borderLeftColor}"/></w:pBdr>`
    );
  }
  const pPr = pPrParts.length ? `<w:pPr>${pPrParts.join('')}</w:pPr>` : '';

  const lines = stripControlChars(text).split(/\r?\n/);
  const runs = lines
    .map((line, idx) => {
      const r = docxRun(line, opts);
      return idx > 0 ? `<w:r><w:br/></w:r>${r}` : r;
    })
    .join('');

  return `<w:p>${pPr}${runs}</w:p>`;
}

export function generateCourseDocx(
  course: GeneratedCourse,
  options: CourseExportOptions = {}
): Uint8Array {
  const includeAnswerKey = options.includeAnswerKey !== false;
  const nowIso = new Date().toISOString();
  const totals = countCourseTotals(course);
  const body: string[] = [];

  body.push(
    docxParagraph('PROFESORIA · AULA VIRTUAL', {
      bold: true,
      sizePt: 9,
      color: '5B21B6',
      spaceAfter: 80,
    })
  );
  body.push(docxParagraph(course.titulo || 'Curso', { style: 'Title', bold: true, sizePt: 26, color: '151827', spaceAfter: 120 }));
  if (course.subtitulo) {
    body.push(docxParagraph(course.subtitulo, { style: 'Subtitle', italic: true, sizePt: 13, color: '475569', spaceAfter: 240 }));
  }

  // Metadata summary box
  const metaSummary = [
    `Nivel: ${course.nivel || 'General'}`,
    `Duración estimada: ${course.duracionEstimada || `${totals.minutes} min`}`,
    `Estructura: ${totals.units} módulos · ${totals.lessons} lecciones`,
    `Modalidad: ${formatModality(course)}`,
    `Perfil objetivo: ${course.perfilObjetivo || 'General'}`,
    `Estado: ${formatStatus(course)}`,
    ...(course.estudio?.organizacion ? [`Organización: ${course.estudio.organizacion}`] : []),
    ...(options.ownerName ? [`Autor: ${options.ownerName}`] : []),
  ];
  for (const line of metaSummary) {
    body.push(
      docxParagraph(line, {
        sizePt: 10,
        color: '1E293B',
        shadingFill: 'F4F1FE',
        borderLeftColor: '5B21B6',
        spaceAfter: 40,
        indentLeft: 180,
      })
    );
  }

  if (course.descripcion) {
    body.push(docxParagraph('Descripción del curso', { style: 'Heading1', bold: true, sizePt: 15, color: '5B21B6', spaceBefore: 280, spaceAfter: 100 }));
    body.push(docxParagraph(course.descripcion, { sizePt: 10.5, spaceAfter: 140 }));
  }

  if (course.proyectoIntegrador?.titulo) {
    body.push(docxParagraph('Proyecto integrador', { style: 'Heading1', bold: true, sizePt: 15, color: '5B21B6', spaceBefore: 200, spaceAfter: 80 }));
    body.push(docxParagraph(course.proyectoIntegrador.titulo, { bold: true, sizePt: 11.5, spaceAfter: 60 }));
    if (course.proyectoIntegrador.descripcion) {
      body.push(docxParagraph(course.proyectoIntegrador.descripcion, { sizePt: 10.5, spaceAfter: 60 }));
    }
    if (course.proyectoIntegrador.metaFinal) {
      body.push(docxParagraph(`Meta final: ${course.proyectoIntegrador.metaFinal}`, { italic: true, sizePt: 10, color: '475569', spaceAfter: 140 }));
    }
  }

  const objetivos = safeList(course.objetivosAprendizaje);
  if (objetivos.length > 0) {
    body.push(docxParagraph('Objetivos de aprendizaje', { style: 'Heading1', bold: true, sizePt: 15, color: '5B21B6', spaceBefore: 200, spaceAfter: 80 }));
    for (const obj of objetivos) {
      body.push(docxParagraph(`• ${obj}`, { sizePt: 10.5, indentLeft: 260, spaceAfter: 50 }));
    }
  }

  // Units & lessons
  for (const unit of Array.isArray(course.unidades) ? course.unidades : []) {
    body.push(
      docxParagraph(`Módulo ${unit.numero}: ${unit.titulo}`, {
        style: 'Heading1',
        bold: true,
        sizePt: 16,
        color: '5B21B6',
        spaceBefore: 240,
        spaceAfter: 80,
        pageBreakBefore: true,
      })
    );
    if (unit.resumen) {
      body.push(docxParagraph(unit.resumen, { italic: true, sizePt: 10.5, color: '475569', spaceAfter: 180 }));
    }

    for (const lesson of Array.isArray(unit.lecciones) ? unit.lecciones : []) {
      body.push(
        docxParagraph(`${lesson.codigo} · ${lesson.titulo}`, {
          style: 'Heading2',
          bold: true,
          sizePt: 13,
          color: '151827',
          spaceBefore: 200,
          spaceAfter: 40,
        })
      );
      body.push(
        docxParagraph(`Duración estimada: ${lesson.duracionMinutos || 20} minutos`, {
          sizePt: 9,
          color: '64748B',
          spaceAfter: 100,
        })
      );

      const b = lesson.bloques;
      if (!b) continue;

      const objL = safeList(b.objetivosLeccion);
      if (objL.length > 0) {
        body.push(docxParagraph('Objetivos de la lección', { style: 'Heading3', bold: true, sizePt: 10.5, color: '5B21B6', spaceBefore: 80, spaceAfter: 40 }));
        objL.forEach((o) => body.push(docxParagraph(`• ${o}`, { sizePt: 10, indentLeft: 260, spaceAfter: 30 })));
      }

      if (b.ideaClave?.contenido) {
        body.push(docxParagraph(`Idea clave: ${b.ideaClave.titulo || ''}`, { style: 'Heading3', bold: true, sizePt: 10.5, color: '5B21B6', spaceBefore: 100, spaceAfter: 40 }));
        body.push(
          docxParagraph(b.ideaClave.contenido, {
            sizePt: 10.5,
            shadingFill: 'F8FAFC',
            borderLeftColor: '5B21B6',
            indentLeft: 180,
            spaceAfter: 100,
          })
        );
      }

      if (b.ejemploAplicado?.desarrollo) {
        body.push(docxParagraph(`Ejemplo aplicado: ${b.ejemploAplicado.titulo || ''}`, { style: 'Heading3', bold: true, sizePt: 10.5, color: '5B21B6', spaceBefore: 100, spaceAfter: 40 }));
        if (b.ejemploAplicado.contexto) {
          body.push(docxParagraph(`Contexto: ${b.ejemploAplicado.contexto}`, { italic: true, sizePt: 10, color: '475569', spaceAfter: 40 }));
        }
        body.push(docxParagraph(b.ejemploAplicado.desarrollo, { sizePt: 10.5, spaceAfter: 100 }));
      }

      if (b.demostracionPasoAPaso?.pasos?.length) {
        body.push(docxParagraph(`Demostración paso a paso: ${b.demostracionPasoAPaso.titulo || ''}`, { style: 'Heading3', bold: true, sizePt: 10.5, color: '5B21B6', spaceBefore: 100, spaceAfter: 40 }));
        b.demostracionPasoAPaso.pasos.forEach((paso, idx) =>
          body.push(docxParagraph(`${idx + 1}. ${paso}`, { sizePt: 10, indentLeft: 260, spaceAfter: 35 }))
        );
        if (b.demostracionPasoAPaso.resultadoEsperado) {
          body.push(docxParagraph(`Resultado esperado: ${b.demostracionPasoAPaso.resultadoEsperado}`, { italic: true, sizePt: 9.5, color: '475569', spaceAfter: 90 }));
        }
      }

      if (b.actividadPractica?.consigna) {
        body.push(docxParagraph(`Actividad práctica: ${b.actividadPractica.titulo || ''}`, { style: 'Heading3', bold: true, sizePt: 10.5, color: '5B21B6', spaceBefore: 100, spaceAfter: 40 }));
        body.push(docxParagraph(b.actividadPractica.consigna, { sizePt: 10, spaceAfter: 40 }));
        if (b.actividadPractica.entregable) {
          body.push(docxParagraph(`Entregable: ${b.actividadPractica.entregable}`, { bold: true, sizePt: 9.5, color: '334155', spaceAfter: 40 }));
        }
        safeList(b.actividadPractica.criteriosEvaluacion).forEach((c) =>
          body.push(docxParagraph(`- Criterio: ${c}`, { sizePt: 9.5, indentLeft: 240, spaceAfter: 25 }))
        );
      }

      if (b.retoProyecto?.consigna) {
        body.push(docxParagraph(`Reto del proyecto: ${b.retoProyecto.titulo || ''}`, { style: 'Heading3', bold: true, sizePt: 10.5, color: '5B21B6', spaceBefore: 100, spaceAfter: 40 }));
        body.push(docxParagraph(b.retoProyecto.consigna, { sizePt: 10, spaceAfter: 40 }));
        if (b.retoProyecto.entregable) {
          body.push(docxParagraph(`Entregable: ${b.retoProyecto.entregable}`, { bold: true, sizePt: 9.5, color: '334155', spaceAfter: 40 }));
        }
        safeList(b.retoProyecto.criteriosEvaluacion).forEach((c) =>
          body.push(docxParagraph(`- Criterio: ${c}`, { sizePt: 9.5, indentLeft: 240, spaceAfter: 25 }))
        );
      }

      if (Array.isArray(b.testRapido) && b.testRapido.length > 0) {
        body.push(docxParagraph('Test rápido', { style: 'Heading3', bold: true, sizePt: 10.5, color: '5B21B6', spaceBefore: 100, spaceAfter: 40 }));
        b.testRapido.forEach((q, qIdx) => {
          body.push(docxParagraph(`${qIdx + 1}. ${q.pregunta}`, { bold: true, sizePt: 10, spaceAfter: 25 }));
          (q.opciones ?? []).forEach((opt) =>
            body.push(docxParagraph(`${opt.letra}) ${opt.texto}`, { sizePt: 9.5, indentLeft: 260, spaceAfter: 20 }))
          );
          if (includeAnswerKey) {
            body.push(
              docxParagraph(`Clave: ${q.respuestaCorrecta}${q.explicacion ? ` — ${q.explicacion}` : ''}`, {
                italic: true,
                sizePt: 9,
                color: '64748B',
                indentLeft: 260,
                spaceAfter: 60,
              })
            );
          }
        });
      }
    }
  }

  // Final Exam
  if (Array.isArray(course.evaluacionFinal) && course.evaluacionFinal.length > 0) {
    body.push(
      docxParagraph('Evaluación final', {
        style: 'Heading1',
        bold: true,
        sizePt: 16,
        color: '5B21B6',
        pageBreakBefore: true,
        spaceAfter: 100,
      })
    );
    course.evaluacionFinal.forEach((q, idx) => {
      body.push(docxParagraph(`${idx + 1}. ${q.pregunta}`, { bold: true, sizePt: 10.5, spaceBefore: 60, spaceAfter: 30 }));
      (q.opciones ?? []).forEach((opt) =>
        body.push(docxParagraph(`${opt.letra}) ${opt.texto}`, { sizePt: 10, indentLeft: 260, spaceAfter: 20 }))
      );
      if (includeAnswerKey) {
        body.push(
          docxParagraph(`Respuesta correcta: ${q.respuestaCorrecta}${q.explicacion ? ` — ${q.explicacion}` : ''}`, {
            italic: true,
            sizePt: 9,
            color: '64748B',
            indentLeft: 260,
            spaceAfter: 60,
          })
        );
      }
    });
  }

  // Final Projects & Sources
  if (Array.isArray(course.proyectosFinales) && course.proyectosFinales.length > 0) {
    body.push(
      docxParagraph('Proyectos finales propuestos', {
        style: 'Heading1',
        bold: true,
        sizePt: 16,
        color: '5B21B6',
        pageBreakBefore: true,
        spaceAfter: 100,
      })
    );
    for (const proj of course.proyectosFinales) {
      body.push(docxParagraph(proj.titulo, { style: 'Heading2', bold: true, sizePt: 12, color: '151827', spaceBefore: 100, spaceAfter: 40 }));
      if (proj.descripcion) body.push(docxParagraph(proj.descripcion, { sizePt: 10, spaceAfter: 40 }));
      safeList(proj.pasosClave).forEach((p, idx) =>
        body.push(docxParagraph(`${idx + 1}. ${p}`, { sizePt: 9.5, indentLeft: 260, spaceAfter: 25 }))
      );
      if (proj.criterioExito) {
        body.push(docxParagraph(`Criterio de éxito: ${proj.criterioExito}`, { italic: true, sizePt: 9.5, color: '475569', spaceAfter: 80 }));
      }
    }
  }

  if (Array.isArray(course.fuentes) && course.fuentes.length > 0) {
    body.push(
      docxParagraph('Fuentes y referencias', {
        style: 'Heading1',
        bold: true,
        sizePt: 16,
        color: '5B21B6',
        spaceBefore: 240,
        spaceAfter: 80,
      })
    );
    for (const ref of course.fuentes) {
      body.push(docxParagraph(`${ref.titulo} (${ref.tipo} · ${ref.autorOFuente})`, { bold: true, sizePt: 10, spaceAfter: 20 }));
      if (ref.descripcion) body.push(docxParagraph(ref.descripcion, { sizePt: 9.5, color: '475569', spaceAfter: 20 }));
      if (ref.url) body.push(docxParagraph(ref.url, { sizePt: 9, color: '5B21B6', spaceAfter: 60 }));
    }
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${body.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
        <w:sz w:val="21"/>
        <w:szCs w:val="21"/>
        <w:lang w:val="es-ES"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:qFormat/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:rPr><w:b/><w:color w:val="151827"/><w:sz w:val="52"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Subtitle">
    <w:name w:val="Subtitle"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:rPr><w:i/><w:color w:val="475569"/><w:sz w:val="26"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr><w:outlineLvl w:val="0"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="5B21B6"/><w:sz w:val="32"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr><w:outlineLvl w:val="1"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="151827"/><w:sz w:val="26"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr><w:outlineLvl w:val="2"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="5B21B6"/><w:sz w:val="21"/></w:rPr>
  </w:style>
</w:styles>`;

  const settingsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:compat>
    <w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>
  </w:compat>
</w:settings>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
</Relationships>`;

  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${escapeXml(course.titulo || 'Curso ProfesorIA')}</dc:title>
  <dc:subject>${escapeXml(course.subtitulo || 'Curso formativo')}</dc:subject>
  <dc:creator>${escapeXml(options.ownerName || course.estudio?.organizacion || 'ProfesorIA')}</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:modified>
</cp:coreProperties>`;

  const appXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>ProfesorIA</Application>
</Properties>`;

  const files: Zippable = {
    '[Content_Types].xml': strToU8(contentTypesXml),
    '_rels/.rels': strToU8(rootRelsXml),
    'word/_rels/document.xml.rels': strToU8(docRelsXml),
    'word/document.xml': strToU8(documentXml),
    'word/styles.xml': strToU8(stylesXml),
    'word/settings.xml': strToU8(settingsXml),
    'docProps/core.xml': strToU8(coreXml),
    'docProps/app.xml': strToU8(appXml),
  };

  return zipSync(files, { level: 6 });
}

// ---------------------------------------------------------------------------
// 3. PPTX Generator (Valid ECMA-376 PresentationML 16:9 ZIP via fflate)
// ---------------------------------------------------------------------------
interface SlideContentSpec {
  kind: 'cover' | 'divider' | 'content';
  kicker?: string;
  title: string;
  subtitle?: string;
  bullets?: string[];
  footerLeft?: string;
  footerRight?: string;
}

function buildTextBoxXml(
  id: number,
  name: string,
  x: number,
  y: number,
  cx: number,
  cy: number,
  paragraphs: Array<{ text: string; sizePt: number; bold?: boolean; italic?: boolean; colorHex: string; spaceAfterPt?: number }>
): string {
  const parasXml = paragraphs
    .map((p) => {
      const sz = Math.round(p.sizePt * 100);
      const spcAft = Math.round((p.spaceAfterPt ?? 6) * 100);
      return `<a:p>
        <a:pPr><a:spcAft><a:spcPts val="${spcAft}"/></a:spcAft></a:pPr>
        <a:r>
          <a:rPr lang="es-ES" sz="${sz}" b="${p.bold ? 1 : 0}" i="${p.italic ? 1 : 0}" dirty="0">
            <a:solidFill><a:srgbClr val="${p.colorHex}"/></a:solidFill>
            <a:latin typeface="Calibri"/>
          </a:rPr>
          <a:t>${escapeXml(p.text)}</a:t>
        </a:r>
      </a:p>`;
    })
    .join('\n');

  return `<p:sp>
    <p:nvSpPr>
      <p:cNvPr id="${id}" name="${escapeXml(name)}"/>
      <p:cNvSpPr txBox="1"/>
      <p:nvPr/>
    </p:nvSpPr>
    <p:spPr>
      <a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
      <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
      <a:noFill/>
    </p:spPr>
    <p:txBody>
      <a:bodyPr wrap="square" rtlCol="0"/>
      <a:lstStyle/>
      ${parasXml}
    </p:txBody>
  </p:sp>`;
}

function buildRectShapeXml(id: number, name: string, x: number, y: number, cx: number, cy: number, fillHex: string): string {
  return `<p:sp>
    <p:nvSpPr>
      <p:cNvPr id="${id}" name="${escapeXml(name)}"/>
      <p:cNvSpPr/>
      <p:nvPr/>
    </p:nvSpPr>
    <p:spPr>
      <a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
      <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
      <a:solidFill><a:srgbClr val="${fillHex}"/></a:solidFill>
      <a:ln><a:noFill/></a:ln>
    </p:spPr>
  </p:sp>`;
}

function chunkTextForSlide(text: string, maxChars = 480): string[] {
  const clean = stripControlChars(text).trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (!buf) {
      buf = s;
    } else if (buf.length + 1 + s.length <= maxChars) {
      buf += ' ' + s;
    } else {
      chunks.push(buf);
      buf = s;
    }
  }
  if (buf) chunks.push(buf);
  return chunks.flatMap((c) => (c.length <= maxChars + 80 ? [c] : [c.slice(0, maxChars) + '...']));
}

function renderSlideXml(spec: SlideContentSpec): string {
  const W = 12192000;
  const H = 6858000;
  const shapes: string[] = [];
  let shapeId = 2;

  if (spec.kind === 'cover' || spec.kind === 'divider') {
    const bgHex = spec.kind === 'cover' ? '3B0764' : '5B21B6';
    shapes.push(buildRectShapeXml(shapeId++, 'Background', 0, 0, W, H, bgHex));
    shapes.push(buildRectShapeXml(shapeId++, 'AccentBar', 0, H - 180000, W, 180000, 'C4B5FD'));

    if (spec.kicker) {
      shapes.push(
        buildTextBoxXml(shapeId++, 'Kicker', 820000, 1200000, W - 1640000, 420000, [
          { text: spec.kicker.toUpperCase(), sizePt: 13, bold: true, colorHex: 'DDD6FE' },
        ])
      );
    }

    shapes.push(
      buildTextBoxXml(shapeId++, 'Title', 820000, 1750000, W - 1640000, 2200000, [
        { text: spec.title, sizePt: spec.kind === 'cover' ? 40 : 34, bold: true, colorHex: 'FFFFFF', spaceAfterPt: 14 },
        ...(spec.subtitle
          ? [{ text: spec.subtitle, sizePt: 18, italic: false, colorHex: 'EDE9FE', spaceAfterPt: 6 }]
          : []),
      ])
    );

    if (spec.footerLeft) {
      shapes.push(
        buildTextBoxXml(shapeId++, 'Footer', 820000, 5950000, W - 1640000, 450000, [
          { text: spec.footerLeft, sizePt: 12, colorHex: 'DDD6FE' },
        ])
      );
    }
  } else {
    // Light editorial content slide
    shapes.push(buildRectShapeXml(shapeId++, 'Background', 0, 0, W, H, 'FFFFFF'));
    shapes.push(buildRectShapeXml(shapeId++, 'TopStripe', 0, 0, W, 95000, '5B21B6'));

    if (spec.kicker) {
      shapes.push(
        buildTextBoxXml(shapeId++, 'Kicker', 760000, 360000, W - 1520000, 360000, [
          { text: spec.kicker.toUpperCase(), sizePt: 11, bold: true, colorHex: '6D28D9' },
        ])
      );
    }

    shapes.push(
      buildTextBoxXml(shapeId++, 'Title', 760000, 740000, W - 1520000, 860000, [
        { text: spec.title, sizePt: 25, bold: true, colorHex: '0F172A' },
      ])
    );

    shapes.push(buildRectShapeXml(shapeId++, 'DividerLine', 760000, 1660000, W - 1520000, 22000, 'E2E8F0'));

    const bodyItems = (spec.bullets ?? []).filter(Boolean);
    const bodySize = bodyItems.length > 5 || bodyItems.join(' ').length > 550 ? 14 : 16;
    shapes.push(
      buildTextBoxXml(
        shapeId++,
        'Body',
        760000,
        1920000,
        W - 1520000,
        4200000,
        bodyItems.map((line) => ({
          text: line,
          sizePt: bodySize,
          colorHex: '1E293B',
          spaceAfterPt: 10,
        }))
      )
    );

    if (spec.footerLeft || spec.footerRight) {
      shapes.push(
        buildTextBoxXml(shapeId++, 'FooterLeft', 760000, 6280000, 7600000, 360000, [
          { text: spec.footerLeft || '', sizePt: 10, colorHex: '64748B' },
        ])
      );
      shapes.push(
        buildTextBoxXml(shapeId++, 'FooterRight', W - 2600000, 6280000, 1840000, 360000, [
          { text: spec.footerRight || '', sizePt: 10, colorHex: '64748B' },
        ])
      );
    }
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm>
      </p:grpSpPr>
      ${shapes.join('\n      ')}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`;
}

export function generateCoursePptx(
  course: GeneratedCourse,
  options: CourseExportOptions = {}
): Uint8Array {
  const totals = countCourseTotals(course);
  const nowIso = new Date().toISOString();
  const slides: SlideContentSpec[] = [];
  const deckTitle = (course.titulo || 'Curso').slice(0, 72);

  // Slide 1: Cover
  slides.push({
    kind: 'cover',
    kicker: `ProfesorIA · ${formatModality(course)}`,
    title: course.titulo || 'Curso',
    subtitle: course.subtitulo || course.descripcion?.slice(0, 180) || '',
    footerLeft: [
      course.nivel || 'General',
      course.duracionEstimada || `${totals.minutes} min`,
      `${totals.units} módulos · ${totals.lessons} lecciones`,
      course.estudio?.organizacion || options.ownerName || '',
    ]
      .filter(Boolean)
      .join('  ·  '),
  });

  // Slide 2: Objetivos
  const objetivos = safeList(course.objetivosAprendizaje);
  if (course.descripcion || objetivos.length > 0) {
    slides.push({
      kind: 'content',
      kicker: 'Presentación del curso',
      title: 'Objetivos de aprendizaje',
      bullets: [
        ...(course.descripcion ? [course.descripcion.slice(0, 260)] : []),
        ...objetivos.slice(0, 6).map((o) => `• ${o}`),
      ],
      footerLeft: deckTitle,
    });
  }

  // Slide 3: Mapa del curso
  const units = Array.isArray(course.unidades) ? course.unidades : [];
  if (units.length > 0) {
    slides.push({
      kind: 'content',
      kicker: 'Estructura curricular',
      title: 'Mapa general de módulos',
      bullets: units.slice(0, 8).map(
        (u) => `Módulo ${u.numero}: ${u.titulo} (${Array.isArray(u.lecciones) ? u.lecciones.length : 0} lecciones)`
      ),
      footerLeft: deckTitle,
    });
  }

  // Module & lesson slides
  for (const unit of units) {
    slides.push({
      kind: 'divider',
      kicker: `Módulo ${unit.numero} de ${units.length}`,
      title: unit.titulo,
      subtitle: unit.resumen || '',
      footerLeft: deckTitle,
    });

    for (const lesson of Array.isArray(unit.lecciones) ? unit.lecciones : []) {
      const b = lesson.bloques;
      if (!b) continue;

      const ideaChunks = chunkTextForSlide(b.ideaClave?.contenido || '', 420);
      slides.push({
        kind: 'content',
        kicker: `Módulo ${unit.numero} · Lección ${lesson.codigo} (${lesson.duracionMinutos || 20} min)`,
        title: lesson.titulo,
        bullets: [
          ...(b.ideaClave?.titulo ? [`Idea clave: ${b.ideaClave.titulo}`] : []),
          ...(ideaChunks.length ? [ideaChunks[0]] : []),
          ...safeList(b.objetivosLeccion)
            .slice(0, 3)
            .map((o) => `• Objetivo: ${o}`),
        ],
        footerLeft: deckTitle,
      });

      const practiceBullets: string[] = [];
      if (b.ejemploAplicado?.titulo) {
        practiceBullets.push(`Ejemplo aplicado: ${b.ejemploAplicado.titulo}`);
        if (b.ejemploAplicado.desarrollo) {
          practiceBullets.push(chunkTextForSlide(b.ejemploAplicado.desarrollo, 280)[0]);
        }
      }
      if (b.demostracionPasoAPaso?.pasos?.length) {
        practiceBullets.push('Pasos clave:');
        b.demostracionPasoAPaso.pasos.slice(0, 4).forEach((p, idx) =>
          practiceBullets.push(`${idx + 1}. ${p}`)
        );
      }
      if (practiceBullets.length > 0) {
        slides.push({
          kind: 'content',
          kicker: `Lección ${lesson.codigo} · Aplicación práctica`,
          title: b.ejemploAplicado?.titulo || b.demostracionPasoAPaso?.titulo || lesson.titulo,
          bullets: practiceBullets,
          footerLeft: deckTitle,
        });
      }

      if (b.actividadPractica?.consigna || b.retoProyecto?.consigna) {
        const actBullets: string[] = [];
        if (b.actividadPractica?.consigna) {
          actBullets.push(`Actividad: ${b.actividadPractica.titulo || ''}`);
          actBullets.push(chunkTextForSlide(b.actividadPractica.consigna, 240)[0]);
          if (b.actividadPractica.entregable) {
            actBullets.push(`Entregable: ${b.actividadPractica.entregable}`);
          }
        }
        if (b.retoProyecto?.consigna) {
          actBullets.push(`Reto de proyecto: ${b.retoProyecto.titulo || ''}`);
          actBullets.push(chunkTextForSlide(b.retoProyecto.consigna, 240)[0]);
        }
        slides.push({
          kind: 'content',
          kicker: `Lección ${lesson.codigo} · Práctica y entregable`,
          title: 'Actividades para consolidar',
          bullets: actBullets,
          footerLeft: deckTitle,
        });
      }
    }
  }

  // Final exam summary slide
  if (Array.isArray(course.evaluacionFinal) && course.evaluacionFinal.length > 0) {
    slides.push({
      kind: 'content',
      kicker: 'Cierre del curso',
      title: `Evaluación final (${course.evaluacionFinal.length} preguntas)`,
      bullets: course.evaluacionFinal
        .slice(0, 5)
        .map((q, idx) => `${idx + 1}. ${q.pregunta}`),
      footerLeft: deckTitle,
    });
  }

  // Final projects slide
  if (Array.isArray(course.proyectosFinales) && course.proyectosFinales.length > 0) {
    slides.push({
      kind: 'content',
      kicker: 'Cierre aplicado',
      title: 'Proyectos finales propuestos',
      bullets: course.proyectosFinales.flatMap((p) => [
        `• ${p.titulo}`,
        ...(p.descripcion ? [`  ${p.descripcion.slice(0, 200)}`] : []),
      ]),
      footerLeft: deckTitle,
    });
  }

  // Sources slide
  if (Array.isArray(course.fuentes) && course.fuentes.length > 0) {
    slides.push({
      kind: 'content',
      kicker: 'Rigor y bibliografía',
      title: 'Fuentes y referencias',
      bullets: course.fuentes
        .slice(0, 7)
        .map((f) => `• ${f.titulo} — ${f.autorOFuente} (${f.tipo})`),
      footerLeft: deckTitle,
    });
  }

  // Build slide XML + rels
  const files: Zippable = {};
  const slideOverrides: string[] = [];
  const presSlideIds: string[] = [];
  const presRels: string[] = [
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/>',
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/>',
    '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>',
    '<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/>',
  ];

  slides.forEach((spec, idx) => {
    const num = idx + 1;
    const rId = `rId${num + 5}`;
    const withPageNum: SlideContentSpec = {
      ...spec,
      footerRight: spec.kind === 'content' ? `${num} / ${slides.length}` : undefined,
    };
    files[`ppt/slides/slide${num}.xml`] = strToU8(renderSlideXml(withPageNum));
    files[`ppt/slides/_rels/slide${num}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>`);
    slideOverrides.push(
      `<Override PartName="/ppt/slides/slide${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    );
    presSlideIds.push(`<p:sldId id="${256 + idx}" r:id="${rId}"/>`);
    presRels.push(
      `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${num}.xml"/>`
    );
  });

  files['[Content_Types].xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  <Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>
  <Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>
  <Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
  ${slideOverrides.join('\n  ')}
</Types>`);

  files['_rels/.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`);

  files['ppt/presentation.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>${presSlideIds.join('')}</p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000" type="screen16x9"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`);

  files['ppt/_rels/presentation.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${presRels.join('\n  ')}
</Relationships>`);

  files['ppt/slideMasters/slideMaster1.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`);

  files['ppt/slideMasters/_rels/slideMaster1.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`);

  files['ppt/slideLayouts/slideLayout1.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
  <p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`);

  files['ppt/slideLayouts/_rels/slideLayout1.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`);

  files['ppt/theme/theme1.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="ProfesorIA">
  <a:themeElements>
    <a:clrScheme name="ProfesorIA">
      <a:dk1><a:srgbClr val="0F172A"/></a:dk1>
      <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="1E293B"/></a:dk2>
      <a:lt2><a:srgbClr val="F4F1FE"/></a:lt2>
      <a:accent1><a:srgbClr val="5B21B6"/></a:accent1>
      <a:accent2><a:srgbClr val="7C3AED"/></a:accent2>
      <a:accent3><a:srgbClr val="4F46E5"/></a:accent3>
      <a:accent4><a:srgbClr val="0EA5E9"/></a:accent4>
      <a:accent5><a:srgbClr val="10B981"/></a:accent5>
      <a:accent6><a:srgbClr val="F59E0B"/></a:accent6>
      <a:hlink><a:srgbClr val="6D28D9"/></a:hlink>
      <a:folHlink><a:srgbClr val="4C1D95"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="ProfesorIA">
      <a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>
      <a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="ProfesorIA">
      <a:fillStyleLst>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
      </a:fillStyleLst>
      <a:lnStyleLst>
        <a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
        <a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
        <a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
      </a:lnStyleLst>
      <a:effectStyleLst>
        <a:effectStyle><a:effectLst/></a:effectStyle>
        <a:effectStyle><a:effectLst/></a:effectStyle>
        <a:effectStyle><a:effectLst/></a:effectStyle>
      </a:effectStyleLst>
      <a:bgFillStyleLst>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
      </a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>`);

  files['ppt/presProps.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentationPr xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>`);

  files['ppt/viewProps.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:viewPr xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>`);

  files['ppt/tableStyles.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`);

  files['docProps/core.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${escapeXml(course.titulo || 'Curso ProfesorIA')}</dc:title>
  <dc:creator>${escapeXml(options.ownerName || course.estudio?.organizacion || 'ProfesorIA')}</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:modified>
</cp:coreProperties>`);

  files['docProps/app.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>ProfesorIA</Application>
  <Slides>${slides.length}</Slides>
</Properties>`);

  return zipSync(files, { level: 6 });
}

// ---------------------------------------------------------------------------
// 4. SCORM 1.2 LMS Package Generator (ZIP via fflate)
// ---------------------------------------------------------------------------
export function generateCourseScormZip(
  course: GeneratedCourse,
  options: CourseExportOptions = {}
): Uint8Array {
  const pkgId = `profesoria_${(course.titulo || 'curso')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .slice(0, 32)}_${Date.now().toString(36)}`;

  const units = Array.isArray(course.unidades) ? course.unidades : [];
  const manifestItemsXml = units
    .map(
      (u: CourseUnit, uIdx: number) => `
      <item identifier="UNIT_${uIdx + 1}" isvisible="true">
        <title>${escapeXml(`Módulo ${u.numero}: ${u.titulo}`)}</title>
        ${(Array.isArray(u.lecciones) ? u.lecciones : [])
          .map(
            (l: CourseLesson, lIdx: number) => `
        <item identifier="LES_${uIdx + 1}_${lIdx + 1}" identifierref="RES_SCO_MAIN" isvisible="true" parameters="?lesson=${encodeURIComponent(l.id)}">
          <title>${escapeXml(`${l.codigo} ${l.titulo}`)}</title>
        </item>`
          )
          .join('')}
      </item>`
    )
    .join('');

  const imsManifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${escapeXml(pkgId)}" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="ORG_1">
    <organization identifier="ORG_1">
      <title>${escapeXml(course.titulo || 'Curso ProfesorIA')}</title>
      <item identifier="ITEM_INTRO" identifierref="RES_SCO_MAIN" isvisible="true">
        <title>${escapeXml(course.titulo || 'Inicio del curso')}</title>
      </item>
      ${manifestItemsXml}
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_SCO_MAIN" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html"/>
      <file href="styles.css"/>
      <file href="scorm-api.js"/>
    </resource>
  </resources>
</manifest>`;

  const scormApiJs = `(function () {
  var api = null;
  var initialized = false;
  function findAPI(win) {
    var attempts = 0;
    while (win && !win.API && win.parent && win.parent !== win && attempts < 10) {
      attempts++;
      win = win.parent;
    }
    return win && win.API ? win.API : null;
  }
  function getAPI() {
    if (api) return api;
    api = findAPI(window);
    if (!api && window.opener) api = findAPI(window.opener);
    return api;
  }
  window.ProfesorIASCORM = {
    init: function () {
      var a = getAPI();
      if (!a) return false;
      try { initialized = a.LMSInitialize('') === 'true'; } catch (e) { initialized = false; }
      return initialized;
    },
    setValue: function (key, val) {
      var a = getAPI();
      if (!a || !initialized) return false;
      try { return a.LMSSetValue(String(key), String(val)) === 'true'; } catch (e) { return false; }
    },
    getValue: function (key) {
      var a = getAPI();
      if (!a || !initialized) return '';
      try { return a.LMSGetValue(String(key)) || ''; } catch (e) { return ''; }
    },
    commit: function () {
      var a = getAPI();
      if (!a || !initialized) return false;
      try { return a.LMSCommit('') === 'true'; } catch (e) { return false; }
    },
    finish: function () {
      var a = getAPI();
      if (!a || !initialized) return false;
      try {
        initialized = false;
        return a.LMSFinish('') === 'true';
      } catch (e) { return false; }
    }
  };
})();`;

  const stylesCss = `:root { --violet: #5b21b6; --violet-soft: #f4f1fe; --ink: #0f172a; --muted: #64748b; --border: #e2e8f0; --bg: #f8fafc; --white: #ffffff; --ok: #047857; --bad: #be123c; }
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: var(--ink); background: var(--bg); line-height: 1.55; }
.layout { display: grid; grid-template-columns: 290px 1fr; min-height: 100vh; }
aside { background: var(--white); border-right: 1px solid var(--border); padding: 18px; overflow-y: auto; }
.brand { font-weight: 800; color: var(--violet); font-size: 14px; letter-spacing: 0.02em; margin-bottom: 4px; }
.course-title { font-weight: 700; font-size: 15px; margin: 0 0 12px; }
.progress-wrap { margin-bottom: 16px; }
.progress-bar { height: 8px; background: #e2e8f0; border-radius: 99px; overflow: hidden; }
.progress-fill { height: 100%; background: var(--violet); width: 0%; transition: width .25s ease; }
.progress-label { font-size: 12px; color: var(--muted); margin-top: 4px; }
.unit-title { font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--muted); margin: 16px 0 6px; }
.nav-btn { display: flex; justify-content: space-between; align-items: center; width: 100%; border: 0; background: transparent; text-align: left; padding: 8px 10px; border-radius: 8px; font-size: 13px; color: var(--ink); cursor: pointer; margin-bottom: 2px; }
.nav-btn:hover { background: var(--violet-soft); }
.nav-btn.active { background: var(--violet); color: var(--white); font-weight: 600; }
.done-mark { font-size: 11px; opacity: 0.85; margin-left: 6px; }
main { padding: 32px; max-width: 900px; width: 100%; margin: 0 auto; }
.card { background: var(--white); border: 1px solid var(--border); border-radius: 16px; padding: 24px; margin-bottom: 20px; }
h1 { margin: 0 0 8px; font-size: 26px; }
h2 { margin: 0 0 10px; font-size: 18px; color: var(--violet); }
h3 { margin: 14px 0 6px; font-size: 15px; }
.meta { font-size: 13px; color: var(--muted); margin-bottom: 12px; }
.callout { background: var(--violet-soft); border-left: 4px solid var(--violet); padding: 14px 16px; border-radius: 8px; margin: 12px 0; }
.btn { display: inline-flex; align-items: center; gap: 6px; border: 0; border-radius: 10px; padding: 10px 16px; background: var(--violet); color: #fff; font-weight: 600; font-size: 13px; cursor: pointer; }
.btn-secondary { background: var(--white); color: var(--ink); border: 1px solid var(--border); }
.quiz-q { border: 1px solid var(--border); border-radius: 10px; padding: 14px; margin: 10px 0; }
.quiz-opt { display: block; margin: 6px 0; font-size: 13px; cursor: pointer; }
.quiz-fb { margin-top: 8px; font-size: 12px; font-weight: 600; }
.ok { color: var(--ok); }
.bad { color: var(--bad); }
.actions { display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; margin-top: 20px; }
@media (max-width: 820px) { .layout { grid-template-columns: 1fr; } aside { border-right: 0; border-bottom: 1px solid var(--border); } main { padding: 18px; } }`;

  // Embed sanitized JSON payload inside <script type="application/json"> avoiding </script> breakouts
  const safeJson = JSON.stringify({
    course,
    ownerName: options.ownerName || course.estudio?.organizacion || 'ProfesorIA',
    includeAnswerKey: options.includeAnswerKey !== false,
  })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');

  const indexHtml = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(course.titulo || 'Curso ProfesorIA')}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="layout">
    <aside>
      <div class="brand">PROFESORIA · SCORM 1.2</div>
      <div class="course-title">${escapeHtml(course.titulo || 'Curso')}</div>
      <div class="progress-wrap">
        <div class="progress-bar"><div class="progress-fill" id="progress-fill"></div></div>
        <div class="progress-label" id="progress-label">0% completado</div>
      </div>
      <div id="nav"></div>
    </aside>
    <main id="content"></main>
  </div>
  <script type="application/json" id="course-data">${safeJson}</script>
  <script src="scorm-api.js"></script>
  <script>
  (function () {
    var payload = JSON.parse(document.getElementById('course-data').textContent || '{}');
    var course = payload.course || {};
    var units = Array.isArray(course.unidades) ? course.unidades : [];
    var flat = [];
    units.forEach(function (u) {
      (Array.isArray(u.lecciones) ? u.lecciones : []).forEach(function (l) {
        flat.push({ unit: u, lesson: l });
      });
    });

    var completed = {};
    var currentView = { type: 'intro' };
    var examScore = null;

    if (window.ProfesorIASCORM) {
      window.ProfesorIASCORM.init();
      window.ProfesorIASCORM.setValue('cmi.core.lesson_status', 'incomplete');
      var savedLoc = window.ProfesorIASCORM.getValue('cmi.core.lesson_location');
      if (savedLoc) {
        var exists = flat.some(function (f) { return f.lesson.id === savedLoc; });
        if (exists) currentView = { type: 'lesson', id: savedLoc };
      }
      window.ProfesorIASCORM.commit();
    }

    function esc(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function syncProgress() {
      var doneCount = flat.filter(function (f) { return completed[f.lesson.id]; }).length;
      var pct = flat.length ? Math.round((doneCount / flat.length) * 100) : 100;
      document.getElementById('progress-fill').style.width = pct + '%';
      document.getElementById('progress-label').textContent = doneCount + ' de ' + flat.length + ' lecciones (' + pct + '%)';
      if (window.ProfesorIASCORM) {
        var finalScore = examScore != null ? examScore : pct;
        window.ProfesorIASCORM.setValue('cmi.core.score.raw', finalScore);
        window.ProfesorIASCORM.setValue('cmi.core.score.min', 0);
        window.ProfesorIASCORM.setValue('cmi.core.score.max', 100);
        window.ProfesorIASCORM.setValue('cmi.core.lesson_status', pct >= 100 ? 'completed' : 'incomplete');
        if (currentView.type === 'lesson') {
          window.ProfesorIASCORM.setValue('cmi.core.lesson_location', currentView.id);
        }
        window.ProfesorIASCORM.commit();
      }
    }

    function renderNav() {
      var html = '<button class="nav-btn ' + (currentView.type === 'intro' ? 'active' : '') + '" data-view="intro">Inicio y objetivos</button>';
      units.forEach(function (u) {
        html += '<div class="unit-title">Módulo ' + esc(u.numero) + ': ' + esc(u.titulo) + '</div>';
        (u.lecciones || []).forEach(function (l) {
          var active = currentView.type === 'lesson' && currentView.id === l.id;
          html += '<button class="nav-btn ' + (active ? 'active' : '') + '" data-lesson="' + esc(l.id) + '">'
            + '<span>' + esc(l.codigo) + ' ' + esc(l.titulo) + '</span>'
            + '<span class="done-mark">' + (completed[l.id] ? '✓' : '') + '</span></button>';
        });
      });
      if (Array.isArray(course.evaluacionFinal) && course.evaluacionFinal.length) {
        html += '<div class="unit-title">Cierre</div>';
        html += '<button class="nav-btn ' + (currentView.type === 'exam' ? 'active' : '') + '" data-view="exam">Evaluación final</button>';
      }
      if (Array.isArray(course.fuentes) && course.fuentes.length) {
        html += '<button class="nav-btn ' + (currentView.type === 'sources' ? 'active' : '') + '" data-view="sources">Fuentes y referencias</button>';
      }
      var nav = document.getElementById('nav');
      nav.innerHTML = html;
      Array.prototype.forEach.call(nav.querySelectorAll('[data-view]'), function (btn) {
        btn.addEventListener('click', function () {
          currentView = { type: btn.getAttribute('data-view') };
          render();
        });
      });
      Array.prototype.forEach.call(nav.querySelectorAll('[data-lesson]'), function (btn) {
        btn.addEventListener('click', function () {
          currentView = { type: 'lesson', id: btn.getAttribute('data-lesson') };
          render();
        });
      });
    }

    function renderQuiz(questions, containerId, onScored) {
      var wrap = document.getElementById(containerId);
      if (!wrap) return;
      var qHtml = questions.map(function (q, i) {
        var opts = (q.opciones || []).map(function (o) {
          return '<label class="quiz-opt"><input type="radio" name="' + containerId + '_q' + i + '" value="' + esc(o.letra) + '" /> ' + esc(o.letra) + ') ' + esc(o.texto) + '</label>';
        }).join('');
        return '<div class="quiz-q"><strong>' + (i + 1) + '. ' + esc(q.pregunta) + '</strong>' + opts + '<div class="quiz-fb" id="' + containerId + '_fb' + i + '"></div></div>';
      }).join('');
      wrap.innerHTML = qHtml + '<button class="btn" id="' + containerId + '_check">Comprobar respuestas</button> <span id="' + containerId + '_summary" class="meta"></span>';
      document.getElementById(containerId + '_check').addEventListener('click', function () {
        var ok = 0;
        questions.forEach(function (q, i) {
          var sel = document.querySelector('input[name="' + containerId + '_q' + i + '"]:checked');
          var fb = document.getElementById(containerId + '_fb' + i);
          if (sel && sel.value === q.respuestaCorrecta) {
            ok++;
            fb.className = 'quiz-fb ok';
            fb.textContent = 'Correcta. ' + (q.explicacion || '');
          } else {
            fb.className = 'quiz-fb bad';
            fb.textContent = (payload.includeAnswerKey ? 'Respuesta correcta: ' + q.respuestaCorrecta + '. ' : 'Revisa la lección. ') + (payload.includeAnswerKey && q.explicacion ? q.explicacion : '');
          }
        });
        var score = questions.length ? Math.round((ok / questions.length) * 100) : 0;
        document.getElementById(containerId + '_summary').textContent = ok + ' / ' + questions.length + ' (' + score + '%)';
        if (onScored) onScored(score);
      });
    }

    function render() {
      renderNav();
      var root = document.getElementById('content');
      if (currentView.type === 'intro') {
        var objs = (course.objetivosAprendizaje || []).map(function (o) { return '<li>' + esc(o) + '</li>'; }).join('');
        root.innerHTML = '<div class="card"><div class="meta">' + esc(course.nivel || '') + ' · ' + esc(course.duracionEstimada || '') + '</div>'
          + '<h1>' + esc(course.titulo || '') + '</h1>'
          + (course.subtitulo ? '<p><strong>' + esc(course.subtitulo) + '</strong></p>' : '')
          + '<p>' + esc(course.descripcion || '') + '</p>'
          + (objs ? '<h3>Objetivos de aprendizaje</h3><ul>' + objs + '</ul>' : '')
          + (flat.length ? '<div class="actions"><span></span><button class="btn" id="start-btn">Comenzar lección 1</button></div>' : '')
          + '</div>';
        var sb = document.getElementById('start-btn');
        if (sb) sb.addEventListener('click', function () { currentView = { type: 'lesson', id: flat[0].lesson.id }; render(); });
      } else if (currentView.type === 'lesson') {
        var idx = flat.findIndex(function (f) { return f.lesson.id === currentView.id; });
        if (idx === -1) return;
        var entry = flat[idx];
        var l = entry.lesson;
        var b = l.bloques || {};
        var html = '<div class="card"><div class="meta">Módulo ' + esc(entry.unit.numero) + ' · Lección ' + esc(l.codigo) + ' · ' + esc(l.duracionMinutos || 20) + ' min</div>'
          + '<h1>' + esc(l.titulo) + '</h1>';
        if (b.objetivosLeccion && b.objetivosLeccion.length) {
          html += '<h3>Objetivos</h3><ul>' + b.objetivosLeccion.map(function (o) { return '<li>' + esc(o) + '</li>'; }).join('') + '</ul>';
        }
        if (b.ideaClave && b.ideaClave.contenido) {
          html += '<div class="callout"><h3>Idea clave: ' + esc(b.ideaClave.titulo) + '</h3><p>' + esc(b.ideaClave.contenido) + '</p></div>';
        }
        if (b.ejemploAplicado && b.ejemploAplicado.desarrollo) {
          html += '<h3>Ejemplo aplicado: ' + esc(b.ejemploAplicado.titulo) + '</h3>'
            + (b.ejemploAplicado.contexto ? '<p class="meta">' + esc(b.ejemploAplicado.contexto) + '</p>' : '')
            + '<p>' + esc(b.ejemploAplicado.desarrollo) + '</p>';
        }
        if (b.demostracionPasoAPaso && b.demostracionPasoAPaso.pasos && b.demostracionPasoAPaso.pasos.length) {
          html += '<h3>Demostración paso a paso: ' + esc(b.demostracionPasoAPaso.titulo) + '</h3><ol>'
            + b.demostracionPasoAPaso.pasos.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ol>';
        }
        if (b.actividadPractica && b.actividadPractica.consigna) {
          html += '<h3>Actividad práctica: ' + esc(b.actividadPractica.titulo) + '</h3><p>' + esc(b.actividadPractica.consigna) + '</p>'
            + (b.actividadPractica.entregable ? '<p><strong>Entregable:</strong> ' + esc(b.actividadPractica.entregable) + '</p>' : '');
        }
        if (b.retoProyecto && b.retoProyecto.consigna) {
          html += '<h3>Reto del proyecto: ' + esc(b.retoProyecto.titulo) + '</h3><p>' + esc(b.retoProyecto.consigna) + '</p>';
        }
        if (b.testRapido && b.testRapido.length) {
          html += '<h2>Test rápido</h2><div id="lesson-quiz"></div>';
        }
        html += '<div class="actions">'
          + '<button class="btn btn-secondary" id="done-btn">' + (completed[l.id] ? '✓ Completada' : 'Marcar como completada') + '</button>'
          + '<div>'
          + (idx > 0 ? '<button class="btn btn-secondary" id="prev-btn">Anterior</button> ' : '')
          + (idx < flat.length - 1 ? '<button class="btn" id="next-btn">Siguiente lección</button>' : '<button class="btn" id="exam-btn">Ir a evaluación final</button>')
          + '</div></div></div>';
        root.innerHTML = html;
        if (b.testRapido && b.testRapido.length) renderQuiz(b.testRapido, 'lesson-quiz');
        document.getElementById('done-btn').addEventListener('click', function () {
          completed[l.id] = !completed[l.id];
          syncProgress();
          render();
        });
        var pb = document.getElementById('prev-btn');
        if (pb) pb.addEventListener('click', function () { currentView = { type: 'lesson', id: flat[idx - 1].lesson.id }; render(); });
        var nb = document.getElementById('next-btn');
        if (nb) nb.addEventListener('click', function () { completed[l.id] = true; syncProgress(); currentView = { type: 'lesson', id: flat[idx + 1].lesson.id }; render(); });
        var eb = document.getElementById('exam-btn');
        if (eb) eb.addEventListener('click', function () { completed[l.id] = true; syncProgress(); currentView = { type: 'exam' }; render(); });
      } else if (currentView.type === 'exam') {
        root.innerHTML = '<div class="card"><h1>Evaluación final</h1><div id="final-quiz"></div></div>';
        renderQuiz(course.evaluacionFinal || [], 'final-quiz', function (score) {
          examScore = score;
          syncProgress();
        });
      } else if (currentView.type === 'sources') {
        var refs = (course.fuentes || []).map(function (f) {
          var safeUrl = f.url && /^https?:\\/\\//i.test(f.url) ? '<br/><a href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer">' + esc(f.url) + '</a>' : '';
          return '<li><strong>' + esc(f.titulo) + '</strong> (' + esc(f.tipo) + ' · ' + esc(f.autorOFuente) + ')<br/>' + esc(f.descripcion || '') + safeUrl + '</li>';
        }).join('');
        root.innerHTML = '<div class="card"><h1>Fuentes y referencias</h1><ul>' + refs + '</ul></div>';
      }
      syncProgress();
    }

    window.addEventListener('beforeunload', function () {
      if (window.ProfesorIASCORM) window.ProfesorIASCORM.finish();
    });

    render();
  })();
  </script>
</body>
</html>`;

  const files: Zippable = {
    'imsmanifest.xml': strToU8(imsManifestXml),
    'index.html': strToU8(indexHtml),
    'styles.css': strToU8(stylesCss),
    'scorm-api.js': strToU8(scormApiJs),
  };

  return zipSync(files, { level: 6 });
}

// ---------------------------------------------------------------------------
// Unified entry point
// ---------------------------------------------------------------------------
export async function generateCourseExport(
  course: GeneratedCourse,
  format: ExportFormat,
  options: CourseExportOptions = {}
): Promise<CourseExportResult> {
  const meta = EXPORT_FORMAT_META[format];
  const filename = sanitizeExportFilename(course.titulo, format);
  let bytes: Uint8Array;

  switch (format) {
    case 'pdf':
      bytes = await generateCoursePdf(course, options);
      break;
    case 'docx':
      bytes = generateCourseDocx(course, options);
      break;
    case 'pptx':
      bytes = generateCoursePptx(course, options);
      break;
    case 'scorm':
      bytes = generateCourseScormZip(course, options);
      break;
  }

  return {
    bytes,
    contentType: meta.mimeType,
    filename,
    extension: meta.extension,
    format,
  };
}

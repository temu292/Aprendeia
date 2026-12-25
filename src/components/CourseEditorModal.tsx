import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Layers,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CourseLesson,
  CourseModality,
  CourseUnit,
  GeneratedCourse,
} from '../types/course';

interface CourseEditorModalProps {
  open: boolean;
  course: GeneratedCourse;
  onClose: () => void;
  onSave: (updatedCourse: GeneratedCourse) => void;
}

const MODALITY_LABELS: Record<CourseModality, string> = {
  personal: 'Aprendizaje personal',
  propio: 'Enseñar mis conocimientos',
  corporativo: 'Formación de empleados',
};

function cloneCourse(course: GeneratedCourse): GeneratedCourse {
  return JSON.parse(JSON.stringify(course)) as GeneratedCourse;
}

function makeLessonCode(unitNumber: number, lessonIndex: number): string {
  return `${unitNumber}.${lessonIndex + 1}`;
}

function createEmptyLesson(unitNumber: number, lessonIndex: number): CourseLesson {
  const id = `lec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    codigo: makeLessonCode(unitNumber, lessonIndex),
    titulo: `Nueva lección ${lessonIndex + 1}`,
    duracionMinutos: 20,
    bloques: {
      objetivosLeccion: ['Comprender el concepto principal de la lección.'],
      ideaClave: {
        titulo: 'Idea clave',
        contenido: 'Describe aquí la explicación principal, clara y estructurada de la lección.',
      },
      ejemploAplicado: {
        titulo: 'Ejemplo aplicado',
        contexto: 'Contexto práctico o caso real.',
        desarrollo: 'Explica paso a paso cómo se aplica este concepto en la práctica.',
      },
      demostracionPasoAPaso: {
        titulo: 'Demostración paso a paso',
        pasos: ['Paso 1: Define el objetivo.', 'Paso 2: Ejecuta la acción principal.'],
        resultadoEsperado: 'Resultado observable al finalizar los pasos.',
      },
      actividadPractica: {
        titulo: 'Actividad práctica',
        consigna: 'Indica qué debe realizar el alumno para poner en práctica lo aprendido.',
        entregable: 'Breve documento o respuesta práctica.',
        criteriosEvaluacion: ['Claridad en la explicación', 'Aplicación correcta del concepto'],
      },
      testRapido: [],
    },
  };
}

function createEmptyUnit(unitNumber: number): CourseUnit {
  const id = `uni_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    numero: unitNumber,
    titulo: `Nueva unidad ${unitNumber}`,
    resumen: 'Resumen breve de los objetivos y contenidos de esta unidad.',
    lecciones: [createEmptyLesson(unitNumber, 0)],
  };
}

function renumberUnits(units: CourseUnit[]): CourseUnit[] {
  return units.map((unit, uIdx) => {
    const numero = uIdx + 1;
    return {
      ...unit,
      numero,
      lecciones: unit.lecciones.map((lec, lIdx) => ({
        ...lec,
        codigo: makeLessonCode(numero, lIdx),
      })),
    };
  });
}

export default function CourseEditorModal({
  open,
  course,
  onClose,
  onSave,
}: CourseEditorModalProps) {
  const [draft, setDraft] = useState<GeneratedCourse>(() => cloneCourse(course));
  const [selectedUnitIdx, setSelectedUnitIdx] = useState<number>(0);
  const [selectedLessonIdx, setSelectedLessonIdx] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(cloneCourse(course));
      setSelectedUnitIdx(0);
      setSelectedLessonIdx(course.unidades[0]?.lecciones.length ? 0 : null);
      setError(null);
    }
  }, [open, course]);

  if (!open) return null;

  const activeUnit = draft.unidades[selectedUnitIdx] ?? null;
  const activeLesson =
    activeUnit && selectedLessonIdx !== null
      ? activeUnit.lecciones[selectedLessonIdx] ?? null
      : null;

  const inputClass =
    'w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-violet-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500/15 dark:border-slate-700 dark:bg-[#0F111C] dark:text-slate-100 dark:focus:bg-[#121422]';
  const labelClass = 'block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5';

  const updateMeta = (patch: Partial<GeneratedCourse>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const updateStudioMeta = (patch: Partial<NonNullable<GeneratedCourse['estudio']>>) => {
    setDraft((prev) => ({
      ...prev,
      estudio: {
        ...prev.estudio,
        ...patch,
      },
    }));
  };

  const updateUnit = (uIdx: number, patch: Partial<CourseUnit>) => {
    setDraft((prev) => ({
      ...prev,
      unidades: prev.unidades.map((u, idx) => (idx === uIdx ? { ...u, ...patch } : u)),
    }));
  };

  const addUnit = () => {
    setDraft((prev) => {
      const next = renumberUnits([...prev.unidades, createEmptyUnit(prev.unidades.length + 1)]);
      setSelectedUnitIdx(next.length - 1);
      setSelectedLessonIdx(0);
      return { ...prev, unidades: next };
    });
  };

  const deleteUnit = (uIdx: number) => {
    if (draft.unidades.length <= 1) {
      setError('El curso debe conservar al menos una unidad.');
      return;
    }
    setError(null);
    setDraft((prev) => {
      const next = renumberUnits(prev.unidades.filter((_, idx) => idx !== uIdx));
      const nextUnitIdx = Math.max(0, Math.min(uIdx, next.length - 1));
      setSelectedUnitIdx(nextUnitIdx);
      setSelectedLessonIdx(next[nextUnitIdx]?.lecciones.length ? 0 : null);
      return { ...prev, unidades: next };
    });
  };

  const moveUnit = (uIdx: number, dir: -1 | 1) => {
    const target = uIdx + dir;
    if (target < 0 || target >= draft.unidades.length) return;
    setDraft((prev) => {
      const copy = [...prev.unidades];
      const [item] = copy.splice(uIdx, 1);
      copy.splice(target, 0, item);
      setSelectedUnitIdx(target);
      return { ...prev, unidades: renumberUnits(copy) };
    });
  };

  const addLesson = (uIdx: number) => {
    setDraft((prev) => {
      const nextUnits = prev.unidades.map((u, idx) => {
        if (idx !== uIdx) return u;
        const added = createEmptyLesson(u.numero, u.lecciones.length);
        return { ...u, lecciones: [...u.lecciones, added] };
      });
      const updated = renumberUnits(nextUnits);
      setSelectedUnitIdx(uIdx);
      setSelectedLessonIdx(updated[uIdx].lecciones.length - 1);
      return { ...prev, unidades: updated };
    });
  };

  const deleteLesson = (uIdx: number, lIdx: number) => {
    const unit = draft.unidades[uIdx];
    if (!unit || unit.lecciones.length <= 1) {
      setError('Cada unidad debe conservar al menos una lección.');
      return;
    }
    setError(null);
    setDraft((prev) => {
      const nextUnits = prev.unidades.map((u, idx) =>
        idx === uIdx
          ? { ...u, lecciones: u.lecciones.filter((_, j) => j !== lIdx) }
          : u
      );
      const updated = renumberUnits(nextUnits);
      setSelectedLessonIdx(Math.max(0, Math.min(lIdx, updated[uIdx].lecciones.length - 1)));
      return { ...prev, unidades: updated };
    });
  };

  const moveLesson = (uIdx: number, lIdx: number, dir: -1 | 1) => {
    const unit = draft.unidades[uIdx];
    if (!unit) return;
    const target = lIdx + dir;
    if (target < 0 || target >= unit.lecciones.length) return;
    setDraft((prev) => {
      const nextUnits = prev.unidades.map((u, idx) => {
        if (idx !== uIdx) return u;
        const copy = [...u.lecciones];
        const [item] = copy.splice(lIdx, 1);
        copy.splice(target, 0, item);
        return { ...u, lecciones: copy };
      });
      setSelectedLessonIdx(target);
      return { ...prev, unidades: renumberUnits(nextUnits) };
    });
  };

  const updateLesson = (uIdx: number, lIdx: number, updater: (lesson: CourseLesson) => CourseLesson) => {
    setDraft((prev) => ({
      ...prev,
      unidades: prev.unidades.map((u, idx) =>
        idx === uIdx
          ? {
              ...u,
              lecciones: u.lecciones.map((lec, j) => (j === lIdx ? updater(lec) : lec)),
            }
          : u
      ),
    }));
  };

  const handleSave = () => {
    if (!draft.titulo.trim()) {
      setError('El título del curso es obligatorio.');
      return;
    }
    if (!draft.unidades.length) {
      setError('El curso debe incluir al menos una unidad.');
      return;
    }
    const nowIso = new Date().toISOString();
    const cleaned: GeneratedCourse = {
      ...draft,
      titulo: draft.titulo.trim(),
      subtitulo: draft.subtitulo.trim(),
      descripcion: draft.descripcion.trim(),
      unidades: renumberUnits(draft.unidades),
      estudio: {
        ...draft.estudio,
        estado: draft.estudio?.estado ?? 'borrador',
        acceso: draft.estudio?.acceso ?? 'privado',
        ultimaEdicionEn: nowIso,
      },
    };
    onSave(cleaned);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-6 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="course-editor-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#141624]">
        {/* Header */}
        <header className="flex items-center justify-between gap-4 border-b border-slate-200/80 px-6 py-4 dark:border-slate-800">
          <div className="space-y-0.5 min-w-0">
            <h2
              id="course-editor-title"
              className="text-lg font-bold text-slate-900 dark:text-white truncate"
            >
              Editar curso, módulos y lecciones
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Personaliza el contenido antes de publicarlo o exportarlo a PDF, DOCX, PPTX o SCORM.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar editor"
            className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {error && (
          <div className="mx-6 mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200">
            {error}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Course general metadata */}
          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-5 dark:border-slate-800 dark:bg-[#0F111C]/70 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-violet-700 dark:text-violet-400">
              Datos generales del curso
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Título del curso</label>
                <input
                  type="text"
                  value={draft.titulo}
                  onChange={(e) => updateMeta({ titulo: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Subtítulo</label>
                <input
                  type="text"
                  value={draft.subtitulo}
                  onChange={(e) => updateMeta({ subtitulo: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Descripción</label>
                <textarea
                  rows={2}
                  value={draft.descripcion}
                  onChange={(e) => updateMeta({ descripcion: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Nivel</label>
                <input
                  type="text"
                  value={draft.nivel}
                  onChange={(e) => updateMeta({ nivel: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Duración estimada</label>
                <input
                  type="text"
                  value={draft.duracionEstimada}
                  onChange={(e) => updateMeta({ duracionEstimada: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Finalidad del curso</label>
                <select
                  value={draft.estudio?.modalidad ?? 'personal'}
                  onChange={(e) =>
                    updateStudioMeta({ modalidad: e.target.value as CourseModality })
                  }
                  className={inputClass}
                >
                  {(Object.keys(MODALITY_LABELS) as CourseModality[]).map((mod) => (
                    <option key={mod} value={mod}>
                      {MODALITY_LABELS[mod]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Empresa / Academia (opcional)</label>
                <input
                  type="text"
                  value={draft.estudio?.organizacion ?? ''}
                  onChange={(e) => updateStudioMeta({ organizacion: e.target.value })}
                  placeholder="Ej.: Equipo de Ventas · Academia Norte"
                  className={inputClass}
                />
              </div>
            </div>
          </section>

          {/* Modules & lessons split editor */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left tree */}
            <aside className="lg:col-span-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <Layers className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                  Módulos ({draft.unidades.length})
                </span>
                <button
                  type="button"
                  onClick={addUnit}
                  className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Unidad
                </button>
              </div>

              <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                {draft.unidades.map((unit, uIdx) => {
                  const isUnitSelected = uIdx === selectedUnitIdx;
                  return (
                    <div
                      key={unit.id}
                      className={`rounded-2xl border p-3 transition-colors ${
                        isUnitSelected
                          ? 'border-violet-400 bg-violet-50/50 dark:border-violet-700 dark:bg-violet-950/25'
                          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0F111C]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedUnitIdx(uIdx);
                            setSelectedLessonIdx(null);
                          }}
                          className="text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <p className="text-[11px] font-semibold text-violet-700 dark:text-violet-400">
                            Unidad {unit.numero}
                          </p>
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {unit.titulo}
                          </p>
                        </button>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => moveUnit(uIdx, -1)}
                            disabled={uIdx === 0}
                            title="Subir unidad"
                            className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveUnit(uIdx, 1)}
                            disabled={uIdx === draft.unidades.length - 1}
                            title="Bajar unidad"
                            className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteUnit(uIdx)}
                            title="Eliminar unidad"
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-2.5 space-y-1 pl-2 border-l border-slate-200 dark:border-slate-700">
                        {unit.lecciones.map((lec, lIdx) => {
                          const isLessonSelected =
                            isUnitSelected && selectedLessonIdx === lIdx;
                          return (
                            <div
                              key={lec.id}
                              className={`flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-xs ${
                                isLessonSelected
                                  ? 'bg-violet-600 text-white font-semibold'
                                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedUnitIdx(uIdx);
                                  setSelectedLessonIdx(lIdx);
                                }}
                                className="flex-1 truncate text-left cursor-pointer"
                              >
                                {lec.codigo} · {lec.titulo}
                              </button>
                              <div className="flex items-center shrink-0">
                                <button
                                  type="button"
                                  onClick={() => moveLesson(uIdx, lIdx, -1)}
                                  disabled={lIdx === 0}
                                  title="Subir lección"
                                  className="p-0.5 opacity-75 hover:opacity-100 disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveLesson(uIdx, lIdx, 1)}
                                  disabled={lIdx === unit.lecciones.length - 1}
                                  title="Bajar lección"
                                  className="p-0.5 opacity-75 hover:opacity-100 disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteLesson(uIdx, lIdx)}
                                  title="Eliminar lección"
                                  className="p-0.5 opacity-75 hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => addLesson(uIdx)}
                          className="mt-1 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-violet-700 hover:underline dark:text-violet-400 cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                          Añadir lección
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </aside>

            {/* Right editor */}
            <div className="lg:col-span-8 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#0F111C] space-y-4">
              {activeLesson && activeUnit ? (
                <>
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                    <BookOpen className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Editando lección {activeLesson.codigo} (Unidad {activeUnit.numero})
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                    <div className="sm:col-span-3">
                      <label className={labelClass}>Título de la lección</label>
                      <input
                        type="text"
                        value={activeLesson.titulo}
                        onChange={(e) =>
                          updateLesson(selectedUnitIdx, selectedLessonIdx!, (lec) => ({
                            ...lec,
                            titulo: e.target.value,
                          }))
                        }
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Minutos</label>
                      <input
                        type="number"
                        min={5}
                        max={240}
                        value={activeLesson.duracionMinutos}
                        onChange={(e) =>
                          updateLesson(selectedUnitIdx, selectedLessonIdx!, (lec) => ({
                            ...lec,
                            duracionMinutos: Math.max(1, Number(e.target.value) || 15),
                          }))
                        }
                        className={inputClass}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={labelClass}>Objetivos de la lección (uno por línea)</label>
                    <textarea
                      rows={2}
                      value={(activeLesson.bloques.objetivosLeccion ?? []).join('\n')}
                      onChange={(e) =>
                        updateLesson(selectedUnitIdx, selectedLessonIdx!, (lec) => ({
                          ...lec,
                          bloques: {
                            ...lec.bloques,
                            objetivosLeccion: e.target.value
                              .split('\n')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    <div>
                      <label className={labelClass}>Idea clave — Título</label>
                      <input
                        type="text"
                        value={activeLesson.bloques.ideaClave.titulo}
                        onChange={(e) =>
                          updateLesson(selectedUnitIdx, selectedLessonIdx!, (lec) => ({
                            ...lec,
                            bloques: {
                              ...lec.bloques,
                              ideaClave: { ...lec.bloques.ideaClave, titulo: e.target.value },
                            },
                          }))
                        }
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Idea clave — Contenido</label>
                      <textarea
                        rows={4}
                        value={activeLesson.bloques.ideaClave.contenido}
                        onChange={(e) =>
                          updateLesson(selectedUnitIdx, selectedLessonIdx!, (lec) => ({
                            ...lec,
                            bloques: {
                              ...lec.bloques,
                              ideaClave: { ...lec.bloques.ideaClave, contenido: e.target.value },
                            },
                          }))
                        }
                        className={inputClass}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelClass}>Ejemplo aplicado — Contexto</label>
                      <textarea
                        rows={3}
                        value={activeLesson.bloques.ejemploAplicado.contexto}
                        onChange={(e) =>
                          updateLesson(selectedUnitIdx, selectedLessonIdx!, (lec) => ({
                            ...lec,
                            bloques: {
                              ...lec.bloques,
                              ejemploAplicado: {
                                ...lec.bloques.ejemploAplicado,
                                contexto: e.target.value,
                              },
                            },
                          }))
                        }
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Ejemplo aplicado — Desarrollo</label>
                      <textarea
                        rows={3}
                        value={activeLesson.bloques.ejemploAplicado.desarrollo}
                        onChange={(e) =>
                          updateLesson(selectedUnitIdx, selectedLessonIdx!, (lec) => ({
                            ...lec,
                            bloques: {
                              ...lec.bloques,
                              ejemploAplicado: {
                                ...lec.bloques.ejemploAplicado,
                                desarrollo: e.target.value,
                              },
                            },
                          }))
                        }
                        className={inputClass}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={labelClass}>
                      Demostración paso a paso (un paso por línea)
                    </label>
                    <textarea
                      rows={3}
                      value={(activeLesson.bloques.demostracionPasoAPaso?.pasos ?? []).join('\n')}
                      onChange={(e) =>
                        updateLesson(selectedUnitIdx, selectedLessonIdx!, (lec) => ({
                          ...lec,
                          bloques: {
                            ...lec.bloques,
                            demostracionPasoAPaso: {
                              titulo:
                                lec.bloques.demostracionPasoAPaso?.titulo ||
                                'Demostración paso a paso',
                              pasos: e.target.value.split('\n'),
                              resultadoEsperado:
                                lec.bloques.demostracionPasoAPaso?.resultadoEsperado,
                            },
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelClass}>Actividad práctica — Consigna</label>
                      <textarea
                        rows={3}
                        value={activeLesson.bloques.actividadPractica.consigna}
                        onChange={(e) =>
                          updateLesson(selectedUnitIdx, selectedLessonIdx!, (lec) => ({
                            ...lec,
                            bloques: {
                              ...lec.bloques,
                              actividadPractica: {
                                ...lec.bloques.actividadPractica,
                                consigna: e.target.value,
                              },
                            },
                          }))
                        }
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Actividad práctica — Entregable</label>
                      <textarea
                        rows={3}
                        value={activeLesson.bloques.actividadPractica.entregable}
                        onChange={(e) =>
                          updateLesson(selectedUnitIdx, selectedLessonIdx!, (lec) => ({
                            ...lec,
                            bloques: {
                              ...lec.bloques,
                              actividadPractica: {
                                ...lec.bloques.actividadPractica,
                                entregable: e.target.value,
                              },
                            },
                          }))
                        }
                        className={inputClass}
                      />
                    </div>
                  </div>
                </>
              ) : activeUnit ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                    <Layers className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Editando unidad {activeUnit.numero}
                    </h3>
                  </div>
                  <div>
                    <label className={labelClass}>Título de la unidad</label>
                    <input
                      type="text"
                      value={activeUnit.titulo}
                      onChange={(e) => updateUnit(selectedUnitIdx, { titulo: e.target.value })}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Resumen de la unidad</label>
                    <textarea
                      rows={4}
                      value={activeUnit.resumen}
                      onChange={(e) => updateUnit(selectedUnitIdx, { resumen: e.target.value })}
                      className={inputClass}
                    />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Selecciona una lección en la columna izquierda para editar sus bloques, o pulsa «Añadir lección».
                  </p>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-end gap-3 border-t border-slate-200/80 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-[#0F111C]/70">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#141624] dark:text-slate-200 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-5 py-2 text-xs font-semibold text-white hover:bg-violet-700 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            Guardar cambios
          </button>
        </footer>
      </div>
    </div>
  );
}

export const quizQuestionSchema = {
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

export const courseResponseSchema = {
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

export const evaluationResponseSchema = {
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
  required: [
    'aprobado',
    'puntuacion',
    'resumen',
    'criterios',
    'erroresDetectados',
    'mejorasSugeridas',
  ],
};

export const presentationResponseSchema = {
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

export const auditResponseSchema = {
  type: 'object',
  properties: {
    resumenEjecutivo: { type: 'string' },
    erroresCriticos: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          area: { type: 'string', enum: ['contenido', 'fuentes', 'pedagogia'] },
          ubicacion: { type: 'string' },
          titulo: { type: 'string' },
          descripcion: { type: 'string' },
          recomendacion: { type: 'string' },
        },
        required: ['area', 'ubicacion', 'titulo', 'descripcion', 'recomendacion'],
      },
    },
    advertencias: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          area: { type: 'string', enum: ['contenido', 'fuentes', 'pedagogia'] },
          ubicacion: { type: 'string' },
          titulo: { type: 'string' },
          descripcion: { type: 'string' },
          recomendacion: { type: 'string' },
        },
        required: ['area', 'ubicacion', 'titulo', 'descripcion', 'recomendacion'],
      },
    },
    afirmaciones: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          leccionCodigo: { type: 'string' },
          leccionTitulo: { type: 'string' },
          afirmacion: { type: 'string' },
          tipo: {
            type: 'string',
            enum: ['dato', 'estadistica', 'fecha', 'hecho_tecnico', 'contradiccion', 'posible_error'],
          },
          importancia: { type: 'string', enum: ['alta', 'media', 'baja'] },
          fuenteAsociadaTitulo: { type: 'string' },
          motivo: { type: 'string' },
          sugerencia: { type: 'string' },
        },
        required: [
          'leccionCodigo',
          'leccionTitulo',
          'afirmacion',
          'tipo',
          'importancia',
          'motivo',
          'sugerencia',
        ],
      },
    },
    pedagogia: {
      type: 'object',
      properties: {
        alineacionObjetivosResumen: { type: 'string' },
        alineacionObjetivosOk: { type: 'boolean' },
        contenidoRepetido: { type: 'array', items: { type: 'string' } },
        ejerciciosYSoluciones: { type: 'array', items: { type: 'string' } },
        evaluacionesJustificadasOk: { type: 'boolean' },
        evaluacionesProblemas: { type: 'array', items: { type: 'string' } },
        actividadesBajoValor: { type: 'array', items: { type: 'string' } },
      },
      required: [
        'alineacionObjetivosResumen',
        'alineacionObjetivosOk',
        'contenidoRepetido',
        'ejerciciosYSoluciones',
        'evaluacionesJustificadasOk',
        'evaluacionesProblemas',
        'actividadesBajoValor',
      ],
    },
    recomendacionesMejora: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'resumenEjecutivo',
    'erroresCriticos',
    'advertencias',
    'afirmaciones',
    'pedagogia',
    'recomendacionesMejora',
  ],
};

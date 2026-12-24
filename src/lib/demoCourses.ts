import type { GeneratedCourse } from '../types/course';

export interface DemoCourseCatalogItem {
  id: string;
  categoria: string;
  etiquetaNivel: string;
  resumenCorto: string;
  course: GeneratedCourse;
}

export const DEMO_COURSES: DemoCourseCatalogItem[] = [
  {
    id: 'demo_productividad_estudio',
    categoria: 'Estudiantes',
    etiquetaNivel: 'Principiante',
    resumenCorto: 'Aprende a planificar tu semana, estudiar en bloques profundos y retener mejor con repaso espaciado.',
    course: {
      titulo: 'Estudio Profundo y Gestión del Tiempo Académico',
      subtitulo: 'Curso de demostración para organizar tu semana sin procrastinar y recordar lo que estudias',
      descripcion:
        'Un curso práctico de demostración diseñado para que compruebes cómo funciona el aula virtual completa de ProfesorIA: lecciones con objetivos, ejemplos reales, actividades evaluables, tutor integrado y proyecto integrador.',
      nivel: 'Principiante',
      duracionEstimada: '2 semanas · 25 min al día',
      perfilObjetivo: 'Estudiante de bachillerato o universidad',
      formatoPreferido: 'Mixto',
      proyectoIntegrador: {
        titulo: 'Sistema semanal personal de estudio profundo y repaso espaciado',
        descripcion:
          'Diseñarás tu propia plantilla semanal realista con bloques de concentración, prioridades de examen y calendario de repaso activo.',
        metaFinal: 'Un plan semanal listo para aplicar durante tus próximas tres semanas de clase.',
        origen: 'propuesto',
      },
      objetivosAprendizaje: [
        'Priorizar tareas académicas diferenciando lo urgente de lo que realmente aporta nota.',
        'Estructurar bloques de estudio profundo libres de interrupciones digitales.',
        'Aplicar recuperación activa y repaso espaciado para preparar exámenes con menos estrés.',
      ],
      unidades: [
        {
          id: 'demo-u1',
          numero: 1,
          titulo: 'Claridad y foco antes de estudiar',
          resumen: 'Convierte una lista caótica de apuntes en un mapa priorizado y alcanzable.',
          lecciones: [
            {
              id: 'demo-u1-l1',
              codigo: '1.1',
              titulo: 'Priorizar asignaturas con impacto real',
              duracionMinutos: 20,
              bloques: {
                objetivosLeccion: [
                  'Clasificar tus tareas de la semana por impacto en evaluación y dificultad.',
                  'Definir un máximo de tres prioridades críticas por día.',
                ],
                ideaClave: {
                  titulo: 'Estudiar más horas no equivale a aprender mejor',
                  contenido:
                    'Cuando tratas todas las asignaturas por igual, acabas dedicando tiempo a lo más cómodo (subrayar o pasar apuntes a limpio) en lugar de atacar los temas donde realmente pierdes puntos. Elegir tres prioridades concretas cada mañana multiplica el retorno de cada hora invertida.',
                },
                ejemploAplicado: {
                  titulo: 'Semana previa a tres exámenes',
                  contexto: 'Laura tiene examen de Historia el viernes, práctica de Química el jueves y lectura de Inglés el lunes.',
                  desarrollo:
                    'En lugar de leer las tres materias todos los días, asigna dos bloques de 45 minutos al bloque de comentarios de texto de Historia (mayor peso en nota), un bloque de ejercicios de Química y una lectura rápida guiada para Inglés.',
                },
                demostracionPasoAPaso: {
                  titulo: 'Cómo crear tu matriz de prioridades en 5 minutos',
                  pasos: [
                    'Anota todas las entregas y temas pendientes de los próximos 7 días.',
                    'Asigna a cada tema una puntuación de 1 a 3 en peso de evaluación y otra en nivel de dificultad personal.',
                    'Multiplica ambos valores y ordena tu lista de mayor a menor.',
                    'Reserva tus horas de mayor energía mental para los dos temas con puntuación más alta.',
                  ],
                  resultadoEsperado: 'Una lista ordenada con foco diario claro y realista.',
                },
                actividadPractica: {
                  titulo: 'Tu matriz semanal de asignaturas',
                  consigna:
                    'Escribe al menos 4 temas o tareas que tengas pendientes ahora mismo, asígnales peso (1-3) y dificultad (1-3), y explica qué dos harás primero mañana.',
                  entregable: 'Lista priorizada con justificación breve de tus dos bloques iniciales.',
                  criteriosEvaluacion: [
                    'Incluye al menos 4 tareas o temas concretos.',
                    'Justifica el orden usando impacto y dificultad.',
                    'Define una acción realista para el primer bloque.',
                  ],
                },
                retoProyecto: {
                  titulo: 'Integración en tu sistema semanal',
                  consigna:
                    'Traslada tus dos prioridades principales a los bloques de la mañana o de mayor energía de tu plan semanal.',
                  entregable: 'Esquema de dos días con horario aproximado y objetivo medible por bloque.',
                  criteriosEvaluacion: [
                    'Indica duración concreta del bloque.',
                    'Especifica el resultado observable al terminar.',
                  ],
                },
                testRapido: [
                  {
                    id: 'demo-q1',
                    pregunta: '¿Qué criterio debe guiar qué tema estudiar primero?',
                    opciones: [
                      { letra: 'A', texto: 'El que resulte más fácil para terminar rápido' },
                      { letra: 'B', texto: 'La combinación de peso en la evaluación y dificultad actual' },
                      { letra: 'C', texto: 'El orden alfabético de los apuntes' },
                      { letra: 'D', texto: 'Estudiar todas las materias el mismo número de minutos' },
                    ],
                    respuestaCorrecta: 'B',
                    explicacion:
                      'Priorizar por impacto en la evaluación y dificultad real concentra el esfuerzo donde más mejora tu rendimiento.',
                  },
                ],
              },
            },
            {
              id: 'demo-u1-l2',
              codigo: '1.2',
              titulo: 'Recuperación activa frente a relectura pasiva',
              duracionMinutos: 25,
              bloques: {
                objetivosLeccion: [
                  'Diferenciar técnicas pasivas de estrategias de recuerdo activo.',
                  'Diseñar una tarjeta de repaso eficaz para un concepto difícil.',
                ],
                ideaClave: {
                  titulo: 'La memoria se fortalece al recuperar, no al releer',
                  contenido:
                    'Releer genera una ilusión de dominio porque el texto nos resulta familiar. Cuando cierras el libro e intentas explicar la idea con tus propias palabras o responder preguntas sin mirar, obligas al cerebro a reconstruir el conocimiento.',
                },
                ejemploAplicado: {
                  titulo: 'Repaso de un tema de Biología o Economía',
                  contexto: 'Un alumno lee 4 veces el resumen de oferta y demanda y se bloquea en el examen.',
                  desarrollo:
                    'Al cambiar la sesión a 10 minutos de lectura y 20 minutos respondiendo en hoja en blanco «¿qué desplaza la curva?» y corrigiendo los huecos después, retiene el mecanismo durante semanas.',
                },
                actividadPractica: {
                  titulo: 'Convierte un apunte en preguntas activas',
                  consigna:
                    'Elige un tema que estés estudiando y redacta 3 preguntas abiertas que obliguen a explicar el porqué o aplicar el concepto, junto con su respuesta breve.',
                  entregable: 'Tres pares de pregunta-respuesta de recuperación activa.',
                  criteriosEvaluacion: [
                    'Las preguntas exigen explicación o aplicación, no solo copiar un título.',
                    'Las respuestas son claras y verificables.',
                  ],
                },
                retoProyecto: {
                  titulo: 'Calendario de repaso espaciado 1-3-7',
                  consigna:
                    'Programa cuándo volverás a probar esas 3 preguntas: al día siguiente, a los 3 días y a la semana.',
                  entregable: 'Mini calendario con fechas exactas y método de comprobación.',
                  criteriosEvaluacion: [
                    'Define al menos tres momentos de repaso espaciado.',
                    'Incluye cómo evaluarás si recuerdas el contenido.',
                  ],
                },
                testRapido: [
                  {
                    id: 'demo-q2',
                    pregunta: '¿Por qué la relectura repetida suele fallar en el examen?',
                    opciones: [
                      { letra: 'A', texto: 'Porque genera familiaridad superficial sin entrenar la recuperación' },
                      { letra: 'B', texto: 'Porque solo funciona en idiomas' },
                      { letra: 'C', texto: 'Porque los exámenes no evalúan memoria' },
                      { letra: 'D', texto: 'Porque requiere demasiado silencio' },
                    ],
                    respuestaCorrecta: 'A',
                    explicacion:
                      'Reconocer un texto al leerlo no equivale a poder recuperarlo y explicarlo sin apoyo durante una prueba.',
                  },
                ],
              },
            },
          ],
        },
      ],
      evaluacionFinal: [
        {
          id: 'demo-final-1',
          pregunta: '¿Cuál es el objetivo principal de definir solo 2 o 3 prioridades críticas al día?',
          opciones: [
            { letra: 'A', texto: 'Hacer menos cosas para no abrir los apuntes' },
            { letra: 'B', texto: 'Asegurar energía y foco en los temas con mayor impacto real' },
            { letra: 'C', texto: 'Evitar usar calendario' },
            { letra: 'D', texto: 'Sustituir los exámenes por resúmenes' },
          ],
          respuestaCorrecta: 'B',
          explicacion:
            'Limitar el foco diario reduce la dispersión y garantiza progreso medible en lo verdaderamente importante.',
        },
      ],
      proyectosFinales: [
        {
          id: 'demo-proj-1',
          titulo: 'Tablero semanal de estudio activo',
          descripcion:
            'Reúne tus prioridades, bloques de foco y sesiones de repaso 1-3-7 en un único sistema revisable cada domingo.',
          pasosClave: [
            'Listar exámenes y entregas de las próximas 2 semanas.',
            'Priorizar con matriz impacto × dificultad.',
            'Asignar bloques de estudio profundo y descansos.',
            'Añadir repasos activos en días 1, 3 y 7.',
          ],
          criterioExito: 'Completar una semana entera cumpliendo al menos el 80 % de los bloques críticos.',
        },
      ],
      fuentes: [
        {
          titulo: 'Make It Stick: The Science of Successful Learning',
          tipo: 'Libro divulgativo',
          autorOFuente: 'Peter C. Brown, Henry L. Roediger III y Mark A. McDaniel',
          descripcion: 'Referencia clásica sobre recuperación activa, práctica intercalada y repaso espaciado.',
          esFuentePrimaria: false,
          estadoEnlace: 'sin_enlace',
        },
        {
          titulo: 'Learning Scientists — Materiales de estudio basados en evidencia',
          tipo: 'Recurso educativo',
          autorOFuente: 'The Learning Scientists',
          descripcion: 'Guías gratuitas sobre seis estrategias eficaces de aprendizaje.',
          url: 'https://www.learningscientists.org/',
          esFuentePrimaria: true,
          estadoEnlace: 'pendiente',
        },
      ],
      creadoEn: '2026-01-15T10:00:00.000Z',
    },
  },
  {
    id: 'demo_validacion_mvp',
    categoria: 'Emprendedores',
    etiquetaNivel: 'Intermedio',
    resumenCorto: 'Valida una idea de negocio digital antes de invertir tiempo y dinero en desarrollarla.',
    course: {
      titulo: 'Validación Rápida de Ideas de Negocio Digital',
      subtitulo: 'Curso de demostración para pasar de una hipótesis a tus primeros clientes reales',
      descripcion:
        'Aprende a entrevistar clientes potenciales, definir tu propuesta de valor y ejecutar un experimento de validación medible en una semana.',
      nivel: 'Intermedio',
      duracionEstimada: '3 semanas · 30 min al día',
      perfilObjetivo: 'Emprendedor o creador digital',
      formatoPreferido: 'Esquemas + problemas',
      proyectoIntegrador: {
        titulo: 'Plan de validación de MVP en 7 días',
        descripcion:
          'Construirás el mapa de hipótesis, guion de entrevistas y prueba de interés real para tu propia idea de servicio o producto digital.',
        metaFinal: 'Obtener evidencia cuantitativa y cualitativa antes de invertir en desarrollo.',
        origen: 'propuesto',
      },
      objetivosAprendizaje: [
        'Formular hipótesis de problema y cliente verificables en lugar de opiniones.',
        'Conducir entrevistas breves centradas en comportamientos pasados reales.',
        'Definir una métrica de éxito clara para decidir si avanzar, ajustar o descartar.',
      ],
      unidades: [
        {
          id: 'demo-emp-u1',
          numero: 1,
          titulo: 'El problema real antes que la solución',
          resumen: 'Evita construir algo que nadie necesita validando primero el dolor y el hábito actual.',
          lecciones: [
            {
              id: 'demo-emp-u1-l1',
              codigo: '1.1',
              titulo: 'Hipótesis claras y entrevista sin sesgo',
              duracionMinutos: 25,
              bloques: {
                objetivosLeccion: [
                  'Redactar una hipótesis de problema falsable.',
                  'Sustituir preguntas hipotéticas por preguntas sobre hechos pasados.',
                ],
                ideaClave: {
                  titulo: 'No preguntes si comprarían tu idea; pregunta cómo resuelven el problema hoy',
                  contenido:
                    'La gente suele responder por cortesía que «sí usaría» una aplicación nueva. La evidencia real aparece cuando descubres qué hicieron la última vez que tuvieron el problema y cuánto tiempo o dinero les costó.',
                },
                ejemploAplicado: {
                  titulo: 'Asistente de reservas para clínicas pequeñas',
                  contexto: 'Un emprendedor quiere crear una app móvil antes de hablar con clínicas.',
                  desarrollo:
                    'Al preguntar «¿cuántas citas perdiste este mes por no confirmar y cómo lo gestionaste?», descubre que el problema real no es una app nueva sino el recordatorio automático por mensajería.',
                },
                actividadPractica: {
                  titulo: 'Guion de 5 preguntas sin sesgo',
                  consigna:
                    'Define una idea de negocio en 2 líneas y redacta 5 preguntas de entrevista enfocadas exclusivamente en experiencias pasadas reales del cliente.',
                  entregable: 'Hipótesis inicial + 5 preguntas abiertas de validación.',
                  criteriosEvaluacion: [
                    'Ninguna pregunta vende la solución ni usa futuro hipotético («¿usarías...?»).',
                    'Cada pregunta busca hechos o costes concretos del pasado.',
                  ],
                },
                retoProyecto: {
                  titulo: 'Define tu métrica de decisión en 7 días',
                  consigna:
                    'Indica a cuántas personas entrevistarás y qué resultado mínimo te hará avanzar al prototipo.',
                  entregable: 'Regla de decisión (avanzar / iterar / pivotar) con números concretos.',
                  criteriosEvaluacion: [
                    'Define un número concreto de entrevistas o registros.',
                    'Especifica criterio claro para descartar o ajustar la hipótesis.',
                  ],
                },
                testRapido: [
                  {
                    id: 'demo-emp-q1',
                    pregunta: '¿Qué pregunta aporta evidencia más fiable en una entrevista de validación?',
                    opciones: [
                      { letra: 'A', texto: '¿Pagarías 15 € al mes si lanzo esta plataforma?' },
                      { letra: 'B', texto: '¿Qué hiciste la última vez que te ocurrió este problema?' },
                      { letra: 'C', texto: '¿Te parece bonita mi idea?' },
                      { letra: 'D', texto: '¿Se la recomendarías a un amigo?' },
                    ],
                    respuestaCorrecta: 'B',
                    explicacion:
                      'Los hechos pasados revelan dolor real y disposición actual a actuar; las opiniones futuras suelen estar sesgadas por cortesía.',
                  },
                ],
              },
            },
          ],
        },
      ],
      evaluacionFinal: [
        {
          id: 'demo-emp-final-1',
          pregunta: '¿Cuándo tiene sentido invertir en desarrollar un producto completo?',
          opciones: [
            { letra: 'A', texto: 'En cuanto se tiene un logotipo atractivo' },
            { letra: 'B', texto: 'Tras validar evidencia real de problema, demanda y criterio de pago' },
            { letra: 'C', texto: 'Sin hablar con usuarios para mantener el secreto' },
            { letra: 'D', texto: 'Cuando varios amigos dicen que les gusta' },
          ],
          respuestaCorrecta: 'B',
          explicacion:
            'Validar antes de construir reduce drásticamente el riesgo de invertir tiempo y capital sin demanda real.',
        },
      ],
      proyectosFinales: [
        {
          id: 'demo-emp-proj-1',
          titulo: 'Dossier de validación de MVP',
          descripcion: 'Resumen ejecutivo con hipótesis, aprendizajes de entrevistas y siguiente experimento.',
          pasosClave: [
            'Formular hipótesis de cliente y problema.',
            'Ejecutar al menos 5 entrevistas sin sesgo.',
            'Lanzar una prueba simple de interés.',
            'Decidir avanzar, iterar o pivotar con datos.',
          ],
          criterioExito: 'Completar la ronda de entrevistas y documentar al menos una decisión basada en evidencia.',
        },
      ],
      fuentes: [
        {
          titulo: 'The Mom Test',
          tipo: 'Libro de referencia',
          autorOFuente: 'Rob Fitzpatrick',
          descripcion: 'Guía práctica para conversar con clientes y descubrir la verdad sobre tu idea.',
          esFuentePrimaria: false,
          estadoEnlace: 'sin_enlace',
        },
      ],
      creadoEn: '2026-01-16T10:00:00.000Z',
    },
  },
];

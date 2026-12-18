import type { ChecklistQuestion, ChecklistTemplate } from './completion'

function question(id: string, text: string): ChecklistQuestion {
  return { id, text, required: true, allowsNotApplicable: true, photoPolicy: 'optional' }
}

const defaultQuestions = [
  question('extintores-operativos', 'Extintores operativos, señalizados y con mantención'),
  question('vias-evacuacion-libres', 'Vías de evacuación libres de obstrucción.'),
  question('uso-epp-adecuado', 'Uso de EPP adecuado en tareas.'),
  question('senalizacion-visible', 'Señalización de seguridad visible y en buen estado.'),
  question('salidas-emergencia', 'Salidas de emergencia accesibles y señalizadas.'),
  question('botiquin-disponible', 'Botiquín disponible y con insumos vigentes.'),
  question('equipos-herramientas-seguros', 'Equipos y herramientas en condiciones seguras.'),
  question('pisos-limpios', 'Pisos limpios, secos y sin obstáculos.'),
  question('productos-quimicos', 'Productos químicos identificados y almacenados correctamente.'),
  question('procedimiento-emergencia', 'Personal conoce el procedimiento de emergencia.'),
  question('tableros-electricos', 'Tableros eléctricos despejados y protegidos.'),
  question('epp-disponibles', 'Elementos de protección personal disponibles.'),
  question('escaleras-plataformas', 'Escaleras y plataformas en buen estado.'),
  question('iluminacion-adecuada', 'Iluminación adecuada en las áreas de trabajo.'),
  question('residuos-contenedores', 'Residuos depositados en contenedores correspondientes.'),
  question('zonas-transito', 'Zonas de tránsito señalizadas y despejadas.'),
  question('equipos-emergencia', 'Equipos de emergencia accesibles.'),
  question('condiciones-comunicadas', 'Condiciones inseguras comunicadas al responsable.'),
] as const

export const defaultTemplate: ChecklistTemplate = {
  id: 'inspeccion-general', title: 'Checklist de inspección', version: 1, status: 'published', questions: defaultQuestions,
}

export const templates: ChecklistTemplate[] = [
  defaultTemplate,
  {
    id: 'orden-limpieza', title: 'Orden y limpieza', version: 2, status: 'published',
    questions: [
      question('pasillos-salidas', 'Pasillos y salidas libres de obstáculos.'),
      question('pisos-sin-derrames', 'Pisos limpios y sin derrames.'),
      question('materiales-almacenados', 'Materiales almacenados en zonas definidas.'),
      question('residuos-correctos', 'Residuos en contenedores correspondientes.'),
    ],
  },
  {
    id: 'equipos-proteccion', title: 'Equipos de protección', version: 1, status: 'draft',
    questions: [question('epp-en-buen-estado', 'Elementos de protección disponibles y en buen estado.')],
  },
]

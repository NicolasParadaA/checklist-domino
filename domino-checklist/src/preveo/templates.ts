import type { ChecklistTemplate } from './completion'

const questions = [
  'Extintores operativos, señalizados y con mantención',
  'Vías de evacuación libres de obstrucción.',
  'Uso de EPP adecuado en tareas.',
  'Señalización de seguridad visible y en buen estado.',
  'Salidas de emergencia accesibles y señalizadas.',
  'Botiquín disponible y con insumos vigentes.',
  'Equipos y herramientas en condiciones seguras.',
  'Pisos limpios, secos y sin obstáculos.',
  'Productos químicos identificados y almacenados correctamente.',
  'Personal conoce el procedimiento de emergencia.',
  'Tableros eléctricos despejados y protegidos.',
  'Elementos de protección personal disponibles.',
  'Escaleras y plataformas en buen estado.',
  'Iluminación adecuada en las áreas de trabajo.',
  'Residuos depositados en contenedores correspondientes.',
  'Zonas de tránsito señalizadas y despejadas.',
  'Equipos de emergencia accesibles.',
  'Condiciones inseguras comunicadas al responsable.',
]

export const defaultTemplate: ChecklistTemplate = {
  id: 'inspeccion-general', title: 'Checklist de inspección', version: 1, status: 'published', questions,
}

export const templates: ChecklistTemplate[] = [
  defaultTemplate,
  {
    id: 'orden-limpieza', title: 'Orden y limpieza', version: 2, status: 'published',
    questions: [
      'Pasillos y salidas libres de obstáculos.',
      'Pisos limpios y sin derrames.',
      'Materiales almacenados en zonas definidas.',
      'Residuos en contenedores correspondientes.',
    ],
  },
  {
    id: 'equipos-proteccion', title: 'Equipos de protección', version: 1, status: 'draft',
    questions: ['Elementos de protección disponibles y en buen estado.'],
  },
]

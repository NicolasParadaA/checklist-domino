export const TEMPLATE_AREAS = ['premises', 'vehicles', 'prevention'] as const
export type TemplateArea = (typeof TEMPLATE_AREAS)[number]

/** Product labels for the work areas (requisitos-v1.md, §2). */
export const AREA_LABELS: Record<TemplateArea, string> = {
  premises: 'Instalaciones', vehicles: 'Vehículos', prevention: 'Prevención',
}

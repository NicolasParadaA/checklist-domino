// Penpot MCP execute_code body. Supply expectedFileId and expectedPageId before running.
// Draw only in a confirmed empty PREVEO draft. Do not run on a file containing unrelated work.
if (penpot.currentFile?.id !== expectedFileId || penpot.currentPage?.id !== expectedPageId) {
  throw new Error('This design may only be drawn in the new PREVEO draft.')
}
if ((penpot.currentPage.layers?.length ?? 0) !== 0 || (penpot.currentPage.root?.children?.length ?? 0) !== 0) {
  throw new Error('The PREVEO draft is not empty.')
}

const C = {
  ink: '#0F172B', muted: '#475569', subtle: '#64748B', canvas: '#F5F7F8', navy: '#162351',
  primary: '#1447E6', active: '#155DFB', bluePale: '#EFF6FF', blueBorder: '#93C5FD',
  white: '#FFFFFF', border: '#DBE4EE', line: '#E2E8F0', soft: '#F8FAFC', inputBorder: '#CBD5E1',
  green: '#14532D', greenBg: '#DCFCE7', greenBorder: '#86EFAC', greenPale: '#F0FDF4',
  amber: '#92400E', amberBg: '#FEF3C7', amberBorder: '#FCD34D', amberPale: '#FFFBEB',
  red: '#991B1B', redBg: '#FEE2E2', redBorder: '#FCA5A5',
  disabledBg: '#E2E8F0', disabledFg: '#94A3B8',
}
const icons = {
  shield: 'M12 1.5c3 2 7 2.6 10.3 3-.1 9.2-4.3 15-10.3 18C5.2 19.5 1.8 13.5 1.7 4.5c3.8-.4 7.2-1.1 10.3-3Z',
  home: 'M2 11l10-8 10 8M5 9v11h14V9m-10 11v-7h6v7',
  checkSquare: 'M20 12v8H4V4h11m-7 7 4 4 8-11',
  calendar: 'M4 5h16v16H4zM8 2v6m8-6v6M4 11h16',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1',
  warn: 'm12 2 10 19H2L12 2Zm0 7v4m0 4h.1',
  file: 'M9 5H5v16h14V5h-4M9 3h6v4H9z',
  cog: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-6v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19',
  plus: 'M12 5v14M5 12h14',
  arrowLeft: 'M20 12H4m6-6-6 6 6 6',
  arrowUp: 'M12 19V5m-6 6 6-6 6 6',
  arrowDown: 'M12 5v14m-6-6 6 6 6-6',
  chevronDown: 'm6 9 6 6 6-6',
  trash: 'M4 7h16M9 7V4h6v3m-8 0 1 14h8l1-14M10 11v6m4-6v6',
  info: 'M12 11v6m0-10h.1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  check: 'M5 12l5 5L20 7',
  user: 'M4 20a8 5 0 0 1 16 0M8 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  lock: 'M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3',
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  menu: 'M3 6h18M3 12h18M3 18h18',
  search: 'M17 16l5 5M19 10a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
}
const boards = []
const font = penpot.fonts.findByName('Inter') || penpot.fonts.findByName('Roboto')
if (!font) throw new Error('Inter/Roboto font is unavailable.')

function place(parent, shape, x, y) {
  parent.appendChild(shape)
  shape.x = parent.x + x
  shape.y = parent.y + y
  return shape
}
function board(name, x, y, w, h) {
  const b = penpot.createBoard()
  b.name = name
  b.resize(w, h)
  b.x = x; b.y = y
  b.fills = [{ fillColor: C.canvas, fillOpacity: 1 }]
  boards.push(b)
  return b
}
function box(b, name, x, y, w, h, color, radius = 0, stroke, strokeWidth = 1) {
  const s = penpot.createRectangle()
  s.name = name
  s.resize(w, h)
  s.fills = color ? [{ fillColor: color, fillOpacity: 1 }] : []
  if (radius) s.borderRadius = radius
  if (stroke) s.strokes = [{ strokeColor: stroke, strokeOpacity: 1, strokeWidth, strokeAlignment: 'inner', strokeStyle: 'solid' }]
  return place(b, s, x, y)
}
function text(b, value, x, y, size = 14, color = C.ink, weight = '400') {
  const s = penpot.createText(value)
  s.name = value.replace(/\n/g, ' / ')
  const variant = font.variants.find(entry => entry.fontWeight === weight && entry.fontStyle === 'normal')
    || font.variants.find(entry => entry.fontWeight === '400' && entry.fontStyle === 'normal')
  if (variant) font.applyToText(s, variant)
  s.fontSize = String(size)
  s.growType = 'auto-width'
  s.fills = [{ fillColor: color, fillOpacity: 1 }]
  return place(b, s, x, y)
}
function icon(b, name, x, y, size, color) {
  const path = icons[name]
  if (!path) throw new Error(`Unknown icon ${name}`)
  const shape = penpot.createShapeFromSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}"><path d="${path}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`)
  shape.name = `Icono / ${name}`
  return place(b, shape, x, y)
}
function hline(b, x, y, w, color = C.line) {
  return box(b, 'Separador', x, y, w, 1, color)
}
function pillWidth(label, size = 12, padX = 10) {
  return Math.ceil(label.length * size * 0.58 + padX * 2)
}
function pill(b, label, x, y, bg, fg, opts = {}) {
  const size = opts.size ?? 12
  const h = opts.h ?? 24
  const pad = opts.pad ?? 10
  const w = opts.w ?? pillWidth(label, size, pad)
  box(b, `Etiqueta / ${label}`, x, y, w, h, bg, h / 2, opts.border || null)
  text(b, label, x + pad, y + Math.round((h - size) / 2) - 1, size, fg, opts.weight || '600')
  return w
}
const buttonStyles = {
  primary: { bg: C.primary, fg: C.white, border: null },
  outlined: { bg: C.white, fg: C.ink, border: C.inputBorder },
  outlinedBlue: { bg: C.white, fg: C.primary, border: C.blueBorder },
  disabled: { bg: C.disabledBg, fg: C.disabledFg, border: null },
  soft: { bg: C.bluePale, fg: C.primary, border: null },
}
function button(b, label, x, y, w, opts = {}) {
  const h = opts.h ?? 44
  const style = buttonStyles[opts.tone || 'primary']
  box(b, `Acción / ${label}`, x, y, w, h, style.bg, 10, style.border)
  let textX = x + 16
  if (opts.iconName) {
    icon(b, opts.iconName, x + 14, y + Math.round((h - 18) / 2), 18, style.fg)
    textX = x + 40
  }
  text(b, label, textX, y + Math.round((h - 14) / 2) - 1, opts.size ?? 14, style.fg, '600')
  return { x, y, w, h }
}
function inputField(b, x, y, w, value, opts = {}) {
  const h = opts.h ?? 44
  box(b, `Campo / ${opts.name || value}`, x, y, w, h, opts.disabled ? C.soft : C.white, 8, opts.disabled ? C.line : C.inputBorder)
  let textX = x + 14
  if (opts.leftIcon) { icon(b, opts.leftIcon, x + 12, y + 13, 18, C.muted); textX = x + 38 }
  text(b, value, textX, y + 13, opts.size ?? 14, opts.disabled ? C.disabledFg : (opts.placeholder ? C.disabledFg : C.ink), opts.weight || '400')
  if (opts.chevron) icon(b, 'chevronDown', x + w - 28, y + 15, 14, C.muted)
  if (opts.required) text(b, '*', x + w - 18, y + 11, 14, '#DC2626', '600')
  return { x, y, w, h }
}
function checkbox(b, x, y, checked, opts = {}) {
  const size = opts.size ?? 20
  if (checked) {
    box(b, 'Casilla marcada', x, y, size, size, C.primary, 4)
    icon(b, 'check', x + 3, y + 3, size - 6, C.white)
  } else {
    box(b, 'Casilla sin marcar', x, y, size, size, C.white, 4, C.inputBorder, 1.5)
  }
}
function radio(b, x, y, selected) {
  box(b, 'Opción radial', x, y, 18, 18, C.white, 9, selected ? C.primary : '#94A3B8', selected ? 2 : 1.5)
  if (selected) box(b, 'Opción seleccionada', x + 4, y + 4, 10, 10, C.primary, 5)
}
function numberBadge(b, n, x, y, bg = C.bluePale, fg = C.primary) {
  box(b, `Paso ${n}`, x, y, 28, 28, bg, 14)
  text(b, String(n), x + 10, y + 5, 13, fg, '700')
}
function rail(b, selected, height) {
  box(b, 'Barra lateral azul', 0, 0, 256, height, C.navy)
  icon(b, 'shield', 28, 31, 30, C.white)
  text(b, 'PREVEO', 67, 31, 24, C.white, '700')
  const nav = [
    ['Inicio', 'home'], ['Checklists', 'checkSquare'],
    ['Asignaciones', 'calendar'], ['Historial de inspecciones', 'list'],
  ]
  for (const [i, [label, glyph]] of nav.entries()) {
    const top = 102 + i * 54
    if (label === selected) box(b, 'Entrada activa', 16, top, 224, 44, C.active, 12)
    icon(b, glyph, 28, top + 12, 20, C.white)
    text(b, label, 58, top + 12, i === 3 ? 13 : 14, C.white, '600')
  }
  text(b, 'Próximamente', 28, 344, 12, '#CBD5E1', '600')
  const upcoming = [['Hallazgos', 'warn'], ['Plan de acción', 'list'], ['Documentos', 'file'], ['Configuración', 'cog']]
  for (const [i, [label, glyph]] of upcoming.entries()) {
    const top = 376 + i * 46
    icon(b, glyph, 28, top, 20, '#E2E8F0')
    text(b, label, 58, top, 14, '#E2E8F0', '600')
  }
}
function shellHeader(b) {
  text(b, 'Hola, equipo', 288, 30, 30, C.ink, '700')
  text(b, 'Tu prevención, simple y bajo control.', 288, 73, 16, C.muted)
  pill(b, 'Sesión de administrador', 1228, 44, '#E2E8F0', C.muted, { size: 12, h: 28, weight: '600' })
}
function sectionTitle(b, number, title, x, y) {
  numberBadge(b, number, x, y - 2)
  text(b, title, x + 40, y + 2, 18, C.ink, '600')
}

// 01 · Checklists · Escritorio
const b1 = board('01 · Checklists · Escritorio (+)', 0, 0, 1440, 900)
rail(b1, 'Checklists', 900)
shellHeader(b1)
box(b1, 'Panel de plantillas', 288, 132, 1120, 676, C.white, 16, C.border)
text(b1, 'Plantillas versionadas', 312, 158, 24, C.ink, '700')
text(b1, 'Administra versiones con respuestas configurables (v2).', 312, 198, 14, C.muted)
text(b1, 'Las versiones v1 se muestran solo para consulta.', 312, 218, 14, C.muted)
button(b1, 'Actualizar lista', 1018, 158, 148, { tone: 'outlined' })
box(b1, 'Acción / + Nueva plantilla', 1180, 158, 204, 44, C.primary, 10)
text(b1, '+ Nueva plantilla', 1230, 172, 14, C.white, '600')
// fila 1 publicada
box(b1, 'Versión publicada', 312, 260, 1072, 106, C.white, 14, C.border)
text(b1, 'Orden y limpieza', 336, 282, 18, C.ink, '600')
text(b1, 'Versión v3 · Instalaciones', 336, 312, 14, C.muted)
text(b1, 'Esquema v2 · Publicada · Solo lectura', 336, 334, 13, C.subtle)
pill(b1, 'Publicada', 1284, 284, C.greenBg, C.green, { size: 12, h: 26 })
// fila 2 borrador
box(b1, 'Borrador editable', 312, 382, 1072, 132, C.white, 14, C.border)
text(b1, 'Revisión de vehículos', 336, 404, 18, C.ink, '600')
text(b1, 'Versión v2 · Vehículos', 336, 434, 14, C.muted)
text(b1, 'Esquema v2 · Borrador', 336, 456, 13, C.subtle)
button(b1, 'Editar borrador', 1204, 426, 156, { tone: 'outlined' })
// fila 3 v1 solo lectura
box(b1, 'Versión v1 de solo lectura', 312, 530, 1072, 108, C.soft, 14, C.border)
text(b1, 'Checklist de apertura', 336, 552, 18, C.ink, '600')
text(b1, 'Versión v1 · Prevención', 336, 582, 14, C.muted)
text(b1, 'Solo lectura: las versiones v1 no se editan ni publican desde este panel.', 336, 604, 13, C.subtle)
pill(b1, 'v1 · Solo lectura', 1262, 552, '#E2E8F0', C.muted, { size: 12, h: 26 })
// nota inferior de entrega (anotación de diseño, no copy de producto)
box(b1, 'Nota informativa', 312, 672, 1072, 90, C.bluePale, 12, '#BFDBFE')
icon(b1, 'info', 334, 690, 20, C.primary)
text(b1, 'Nueva plantilla abre una pantalla dedicada', 366, 684, 14, C.ink, '600')
text(b1, 'Allí defines título, respuestas, preguntas y auditoría, y decidís cuándo guardar y publicar.', 366, 708, 13, C.muted)
text(b1, 'El botón «+ Nueva plantilla» se mantiene visible en la cabecera del panel.', 366, 728, 12, C.subtle)

// 02 · Crear checklist · Escritorio
const b2 = board('02 · Crear checklist · Escritorio', 1480, 0, 1440, 1390)
rail(b2, 'Checklists', 1390)
shellHeader(b2)
icon(b2, 'arrowLeft', 288, 125, 16, C.primary)
text(b2, 'Volver a checklists', 310, 122, 14, C.primary, '600')
box(b2, 'Cabecera de creación', 288, 158, 1120, 112, C.white, 16, C.border)
pill(b2, 'Nueva plantilla', 312, 180, C.bluePale, C.primary, { size: 12, h: 26 })
text(b2, 'Crear checklist', 312, 216, 28, C.ink, '700')
text(b2, 'Define el título, las respuestas y las preguntas. Guarda el borrador y publícalo cuando esté listo.', 312, 254, 14, C.muted)
// main column
box(b2, 'Datos generales', 288, 294, 744, 190, C.white, 16, C.border)
sectionTitle(b2, 1, 'Datos generales', 312, 318)
text(b2, 'Título *', 312, 368, 13, C.ink, '600')
inputField(b2, 312, 390, 430, 'Ej. Orden y limpieza', { placeholder: true, name: 'Título' })
text(b2, 'Área *', 766, 368, 13, C.ink, '600')
inputField(b2, 766, 390, 242, 'Instalaciones', { chevron: true, name: 'Área' })
text(b2, 'El título aparecerá en la bandeja del trabajador.', 312, 448, 12, C.subtle)
text(b2, 'Elige el área operativa que corresponde al checklist.', 766, 448, 12, C.subtle)
// respuestas predeterminadas
box(b2, 'Respuestas predeterminadas', 288, 506, 744, 288, C.white, 16, C.border)
sectionTitle(b2, 2, 'Respuestas predeterminadas', 312, 530)
button(b2, 'Agregar respuesta', 858, 524, 150, { tone: 'outlinedBlue', iconName: 'plus', h: 38, size: 13 })
text(b2, 'Se aplican a todas las preguntas que usen la configuración predeterminada.', 312, 566, 13, C.muted)
const responseRows = [
  ['Conforme', 'Favorable', 'Otorga puntaje completo', C.green, C.greenBg],
  ['No conforme', 'Desfavorable', 'No otorga puntaje', C.red, C.redBg],
  ['No aplica', 'No aplica', 'Se excluye del puntaje total', C.muted, '#E2E8F0'],
]
for (const [i, [label, outcome, behavior, fg, bg]] of responseRows.entries()) {
  const y = 590 + i * 60
  box(b2, `Respuesta ${i + 1}`, 312, y, 696, 52, C.soft, 10, C.line)
  inputField(b2, 322, y + 6, 208, label, { h: 40, name: `Etiqueta respuesta ${i + 1}` })
  box(b2, 'Tipo de respuesta', 544, y + 6, 176, 40, C.white, 8, C.inputBorder)
  text(b2, outcome, 556, y + 17, 13, C.ink)
  icon(b2, 'chevronDown', 694, y + 19, 13, C.muted)
  pill(b2, behavior, 738, y + 12, bg, fg, { size: 11, h: 26, pad: 8 })
  icon(b2, 'trash', 974, y + 16, 17, C.subtle)
}
// preguntas
box(b2, 'Preguntas', 288, 818, 744, 408, C.white, 16, C.border)
sectionTitle(b2, 3, 'Preguntas', 312, 842)
button(b2, 'Agregar pregunta', 856, 836, 156, { tone: 'outlinedBlue', iconName: 'plus', h: 38, size: 13 })
text(b2, 'Cada pregunta puede usar las respuestas predeterminadas o personalizar las suyas.', 312, 878, 13, C.muted)
box(b2, 'Pregunta 1', 312, 906, 696, 214, C.white, 12, C.border)
text(b2, 'Pregunta 1', 332, 924, 14, C.ink, '600')
icon(b2, 'arrowUp', 888, 927, 16, C.subtle)
icon(b2, 'arrowDown', 922, 927, 16, C.subtle)
icon(b2, 'trash', 956, 927, 16, C.subtle)
text(b2, 'Texto de la pregunta *', 332, 958, 13, C.ink, '600')
inputField(b2, 332, 980, 656, '¿Los extintores están operativos y señalizados?', { name: 'Pregunta 1' })
text(b2, 'Respuestas', 332, 1040, 13, C.ink, '600')
inputField(b2, 332, 1060, 332, 'Usar respuestas predeterminadas', { chevron: true, name: 'Respuestas pregunta 1' })
text(b2, 'Puntaje', 684, 1040, 13, C.ink, '600')
inputField(b2, 684, 1060, 112, '0', { disabled: true, name: 'Puntaje pregunta 1' })
text(b2, 'Activa auditoría para editar el puntaje.', 812, 1073, 12, C.subtle)
box(b2, 'Agregar otra pregunta', 312, 1136, 696, 56, C.soft, 12, C.inputBorder)
icon(b2, 'plus', 496, 1154, 18, C.primary)
text(b2, 'Agregar otra pregunta', 522, 1155, 14, C.primary, '600')
// barra de acciones
box(b2, 'Barra de guardado y publicación', 288, 1250, 1120, 104, C.white, 16, C.border)
text(b2, 'Guardar y publicar', 312, 1272, 16, C.ink, '600')
text(b2, 'Guardar y publicar son acciones separadas: se publica la última versión guardada.', 312, 1298, 13, C.muted)
pill(b2, 'Borrador sin guardar', 312, 1322, C.amberBg, C.amber, { size: 11, h: 22, pad: 8 })
button(b2, 'Publicar versión', 972, 1280, 176, { tone: 'disabled' })
button(b2, 'Guardar borrador', 1164, 1280, 220, { tone: 'primary' })
// aside resumen
box(b2, 'Resumen', 1056, 294, 352, 214, C.white, 16, C.border)
text(b2, 'Resumen del checklist', 1080, 318, 16, C.ink, '600')
hline(b2, 1080, 350, 304)
const summaryRows = [['Estado', 'Borrador nuevo'], ['Preguntas', '1'], ['Respuestas', '3 predeterminadas'], ['Auditoría', 'Desactivada']]
for (const [i, [label, value]] of summaryRows.entries()) {
  const y = 370 + i * 32
  text(b2, label, 1080, y, 13, C.muted)
  text(b2, value, 1188, y, 13, C.ink, '600')
}
// aside auditoria
box(b2, 'Auditoría', 1056, 532, 352, 286, C.white, 16, C.border)
sectionTitle(b2, 4, 'Auditoría', 1080, 556)
checkbox(b2, 1080, 602, false)
text(b2, 'Activar auditoría', 1110, 603, 14, C.ink, '600')
text(b2, 'Define si el checklist tendrá puntaje y veredicto.', 1080, 634, 12, C.subtle)
text(b2, 'Umbral de aprobación (%)', 1080, 668, 13, C.ink, '600')
inputField(b2, 1080, 690, 304, '—', { disabled: true, name: 'Umbral' })
text(b2, 'Si la auditoría está desactivada, el umbral', 1080, 750, 13, C.muted)
text(b2, 'se guarda como nulo. Los puntajes se conservan', 1080, 770, 13, C.muted)
text(b2, 'y no se recalculan automáticamente.', 1080, 790, 13, C.muted)
// aside publicacion
box(b2, 'Publicación', 1056, 842, 352, 178, C.white, 16, C.border)
text(b2, 'Publicación', 1080, 866, 16, C.ink, '600')
text(b2, 'Guardar crea o actualiza el borrador.', 1080, 900, 13, C.muted)
text(b2, 'Publicar lo deja disponible para asignar.', 1080, 922, 13, C.muted)
box(b2, 'Aviso de publicación', 1080, 950, 304, 48, C.bluePale, 10, '#BFDBFE')
icon(b2, 'info', 1092, 964, 16, C.primary)
text(b2, 'Podrás publicar cuando esté guardado y sin cambios.', 1116, 961, 11, C.ink, '600')
text(b2, 'Se publicará la versión guardada.', 1116, 978, 11, C.muted)

// Catálogo compartido por los tableros de asignaciones (03 y 04): cada checklist
// con su versión publicada más reciente y sus versiones publicadas anteriores.
const checklistCatalog = [
  { title: 'Orden y limpieza', area: 'Instalaciones', latest: 'v3', older: ['v2', 'v1'] },
  { title: 'Revisión de vehículos', area: 'Vehículos', latest: 'v4', older: [] },
  { title: 'Checklist de apertura', area: 'Prevención', latest: 'v2', older: [] },
]
const latestPublished = checklistCatalog.map(({ title, area, latest }) => ({
  title,
  meta: `${area} · ${latest}`,
}))
const olderPublished = checklistCatalog.flatMap(entry => entry.older.map(version => ({
  title: entry.title,
  meta: `${entry.area} · ${version}`,
  version,
  latest: entry.latest,
})))
const selectedLatest = latestPublished[0]
const selectedOlder = olderPublished[0]

// 03 · Asignaciones · Escritorio (últimas versiones)
const b3 = board('03 · Asignaciones · Escritorio (últimas)', 2960, 0, 1440, 1000)
rail(b3, 'Asignaciones', 1000)
shellHeader(b3)
box(b3, 'Cabecera de asignaciones', 288, 132, 1120, 106, C.white, 16, C.border)
text(b3, 'Asignar checklist versionada', 312, 156, 24, C.ink, '700')
text(b3, 'Elige la checklist publicada, el trabajador y la fecha de vencimiento.', 312, 196, 14, C.muted)
// left card 1
box(b3, 'Selector de checklist', 288, 262, 704, 430, C.white, 16, C.border)
sectionTitle(b3, 1, 'Checklist a asignar', 312, 286)
text(b3, 'Se muestra solo la última versión publicada de cada checklist.', 312, 326, 13, C.muted)
for (const [i, { title, meta }] of latestPublished.entries()) {
  const selected = i === 0
  const y = 358 + i * 74
  box(b3, `Opción ${title}`, 312, y, 656, 64, selected ? C.bluePale : C.white, 12, selected ? C.primary : C.inputBorder, selected ? 2 : 1)
  radio(b3, 330, y + 23, selected)
  text(b3, title, 364, y + 12, 15, C.ink, '600')
  text(b3, meta, 364, y + 34, 13, C.muted)
  pill(b3, 'Última publicada', 818, y + 19, C.greenBg, C.green, { size: 11, h: 24 })
}
box(b3, 'Filtro de versiones antiguas', 312, 594, 656, 78, C.soft, 12, C.line)
checkbox(b3, 328, 616, false)
text(b3, 'Ver versiones antiguas', 358, 608, 14, C.ink, '600')
text(b3, 'Muéstralas para asignar explícitamente una versión anterior.', 358, 632, 12, C.subtle)
// left card 2
box(b3, 'Trabajador y vencimiento', 288, 716, 704, 242, C.white, 16, C.border)
sectionTitle(b3, 2, 'Trabajador y vencimiento', 312, 740)
text(b3, 'Trabajador *', 312, 786, 13, C.ink, '600')
inputField(b3, 312, 808, 376, 'camila.torres@dominos.cl', { chevron: true, name: 'Trabajador' })
text(b3, 'Fecha de vencimiento *', 712, 786, 13, C.ink, '600')
inputField(b3, 712, 808, 256, '2027-01-05', { leftIcon: 'calendar', name: 'Vencimiento' })
text(b3, 'Fecha del calendario; se guarda tal cual, sin convertirla a otra zona horaria.', 312, 876, 12, C.subtle)
text(b3, 'Solo se asignan versiones publicadas con respuestas configurables.', 312, 906, 12, C.subtle)
// right summary
box(b3, 'Resumen de asignación', 1016, 262, 392, 446, C.white, 16, C.border)
text(b3, 'Resumen de la asignación', 1040, 286, 18, C.ink, '600')
hline(b3, 1040, 324, 344)
text(b3, 'CHECKLIST', 1040, 344, 11, C.subtle, '600')
text(b3, selectedLatest.title, 1040, 364, 16, C.ink, '600')
text(b3, `${selectedLatest.meta} · Última publicada`, 1040, 388, 13, C.muted)
text(b3, 'TRABAJADOR', 1040, 424, 11, C.subtle, '600')
text(b3, 'camila.torres@dominos.cl', 1040, 444, 14, C.ink, '600')
text(b3, 'VENCE EL', 1040, 482, 11, C.subtle, '600')
text(b3, '2027-01-05', 1040, 502, 14, C.ink, '600')
box(b3, 'Aviso de bandeja', 1040, 540, 344, 54, C.bluePale, 10, '#BFDBFE')
icon(b3, 'info', 1052, 556, 16, C.primary)
text(b3, 'Al confirmar, la asignación aparecerá', 1078, 548, 12, C.ink, '600')
text(b3, 'en la bandeja del trabajador.', 1078, 566, 12, C.muted)
button(b3, 'Asignar checklist versionada', 1040, 616, 344, { tone: 'primary' })
text(b3, 'Guardar no reenvía una asignación ya confirmada.', 1040, 666, 11, C.subtle)
button(b3, 'Actualizar opciones', 1016, 732, 392, { tone: 'outlined' })
text(b3, 'Vuelve a consultar las listas autoritativas sin reenviar asignaciones.', 1016, 790, 12, C.subtle)
text(b3, 'Si no se puede confirmar el envío, no se reenviará automáticamente.', 1016, 810, 12, C.subtle)

// 04 · Asignaciones · Ver versiones antiguas
const b4 = board('04 · Asignaciones · Ver versiones antiguas', 4440, 0, 1440, 1220)
rail(b4, 'Asignaciones', 1220)
shellHeader(b4)
box(b4, 'Cabecera de asignaciones', 288, 132, 1120, 106, C.white, 16, C.border)
text(b4, 'Asignar checklist versionada', 312, 156, 24, C.ink, '700')
text(b4, 'Elige la checklist publicada, el trabajador y la fecha de vencimiento.', 312, 196, 14, C.muted)
box(b4, 'Selector de checklist', 288, 262, 704, 636, C.white, 16, C.border)
sectionTitle(b4, 1, 'Checklist a asignar', 312, 286)
text(b4, 'Se muestran todas las versiones publicadas porque activaste «Ver versiones antiguas».', 312, 326, 13, C.muted)
text(b4, 'ÚLTIMA VERSIÓN PUBLICADA', 312, 356, 11, C.subtle, '600')
for (const [i, { title, meta }] of latestPublished.entries()) {
  const y = 374 + i * 70
  box(b4, `Última opción ${title}`, 312, y, 656, 62, C.white, 12, C.inputBorder)
  radio(b4, 330, y + 22, false)
  text(b4, title, 364, y + 11, 15, C.ink, '600')
  text(b4, meta, 364, y + 33, 13, C.muted)
  pill(b4, 'Última publicada', 818, y + 18, C.greenBg, C.green, { size: 11, h: 24 })
}
box(b4, 'Filtro de versiones antiguas', 312, 594, 656, 78, C.bluePale, 12, C.blueBorder)
checkbox(b4, 328, 616, true)
text(b4, 'Ver versiones antiguas', 358, 608, 14, C.ink, '600')
text(b4, 'Mostrando versiones anteriores publicadas.', 358, 632, 12, C.muted)
text(b4, 'VERSIONES ANTIGUAS', 312, 698, 11, C.amber, '600')
for (const [i, { title, meta }] of olderPublished.entries()) {
  const selected = i === 0
  const y = 718 + i * 78
  box(b4, `Versión antigua ${title} ${meta}`, 312, y, 656, 68, selected ? C.amberPale : C.white, 12, selected ? '#F59E0B' : C.inputBorder, selected ? 2 : 1)
  radio(b4, 330, y + 25, selected)
  text(b4, title, 364, y + 13, 15, C.ink, '600')
  text(b4, meta, 364, y + 36, 13, C.muted)
  pill(b4, 'Versión antigua', 822, y + 21, C.amberBg, C.amber, { size: 11, h: 24 })
}
// left trabajador card
box(b4, 'Trabajador y vencimiento', 288, 922, 704, 242, C.white, 16, C.border)
sectionTitle(b4, 2, 'Trabajador y vencimiento', 312, 946)
text(b4, 'Trabajador *', 312, 992, 13, C.ink, '600')
inputField(b4, 312, 1014, 376, 'camila.torres@dominos.cl', { chevron: true, name: 'Trabajador' })
text(b4, 'Fecha de vencimiento *', 712, 992, 13, C.ink, '600')
inputField(b4, 712, 1014, 256, '2027-01-05', { leftIcon: 'calendar', name: 'Vencimiento' })
text(b4, 'Fecha del calendario; se guarda tal cual, sin convertirla a otra zona horaria.', 312, 1082, 12, C.subtle)
text(b4, 'Solo se asignan versiones publicadas con respuestas configurables.', 312, 1112, 12, C.subtle)
// right summary
box(b4, 'Resumen de asignación', 1016, 262, 392, 566, C.white, 16, C.border)
text(b4, 'Resumen de la asignación', 1040, 286, 18, C.ink, '600')
hline(b4, 1040, 324, 344)
text(b4, 'CHECKLIST', 1040, 344, 11, C.subtle, '600')
text(b4, selectedOlder.title, 1040, 364, 16, C.ink, '600')
pill(b4, `Versión antigua · ${selectedOlder.version}`, 1040, 392, C.amberBg, C.amber, { size: 11, h: 24 })
text(b4, selectedOlder.meta, 1040, 426, 13, C.muted)
box(b4, 'Aviso de versión antigua', 1040, 456, 344, 62, C.amberPale, 10, C.amberBorder)
icon(b4, 'warn', 1052, 474, 17, C.amber)
text(b4, 'Asignarás una versión antigua.', 1078, 466, 12, C.amber, '600')
text(b4, `La última publicada de esta checklist es ${selectedOlder.latest}.`, 1078, 486, 12, C.amber)
text(b4, 'TRABAJADOR', 1040, 544, 11, C.subtle, '600')
text(b4, 'camila.torres@dominos.cl', 1040, 564, 14, C.ink, '600')
text(b4, 'VENCE EL', 1040, 602, 11, C.subtle, '600')
text(b4, '2027-01-05', 1040, 622, 14, C.ink, '600')
box(b4, 'Aviso de bandeja', 1040, 660, 344, 54, C.bluePale, 10, '#BFDBFE')
icon(b4, 'info', 1052, 676, 16, C.primary)
text(b4, 'Al confirmar, la asignación aparecerá', 1078, 668, 12, C.ink, '600')
text(b4, 'en la bandeja del trabajador.', 1078, 686, 12, C.muted)
button(b4, 'Asignar checklist versionada', 1040, 736, 344, { tone: 'primary' })
text(b4, 'Versión antigua seleccionada explícitamente.', 1040, 790, 11, C.amber, '600')
button(b4, 'Actualizar opciones', 1016, 852, 392, { tone: 'outlined' })
text(b4, 'Vuelve a consultar las listas autoritativas sin reenviar asignaciones.', 1016, 910, 12, C.subtle)
text(b4, 'Si no se puede confirmar el envío, no se reenviará automáticamente.', 1016, 930, 12, C.subtle)
box(b4, 'Nota de alcance', 1016, 970, 392, 112, C.soft, 12, C.line)
icon(b4, 'info', 1032, 986, 18, C.muted)
text(b4, 'Solo versiones publicadas con Esquema v2', 1060, 986, 13, C.ink, '600')
text(b4, 'La versión de checklist (vN) es independiente', 1060, 1010, 12, C.muted)
text(b4, 'del Esquema v2 del snapshot.', 1060, 1028, 12, C.muted)
text(b4, 'Desmarca la casilla para volver a la vista de últimas versiones.', 1060, 1052, 12, C.subtle)

// 05 · Historial · Detalle admin · Escritorio
const b5 = board('05 · Historial · Detalle admin · Escritorio', 5920, 0, 1440, 1120)
rail(b5, 'Historial de inspecciones', 1120)
shellHeader(b5)
icon(b5, 'arrowLeft', 464, 129, 16, C.primary)
text(b5, 'Volver al historial', 486, 126, 14, C.primary, '600')
text(b5, 'Orden y limpieza', 464, 158, 24, C.ink, '700')
pill(b5, 'Solo lectura · Admin', 1048, 158, '#E2E8F0', C.muted, { size: 12, h: 28 })
text(b5, 'Instalaciones · v3 · Intento 2', 464, 198, 14, C.muted)
text(b5, 'Autor: camila.torres@dominos.cl · Enviada: 24/12/2026 12:13 (Santiago)', 464, 220, 13, C.subtle)
box(b5, 'Estado de envío', 464, 250, 768, 50, C.greenPale, 12, C.greenBorder)
icon(b5, 'check', 482, 266, 18, C.green)
text(b5, 'Enviada el 24/12/2026 12:13', 512, 265, 14, C.green, '600')
// Pregunta 1
box(b5, 'Pregunta 1', 464, 322, 768, 198, C.white, 14, C.border)
text(b5, '¿Los extintores están operativos y señalizados?', 484, 346, 16, C.ink, '600')
box(b5, 'Opción registrada / Conforme', 484, 382, 348, 44, C.bluePale, 9, C.primary, 2)
radio(b5, 500, 395, true)
text(b5, 'Conforme', 528, 393, 14, '#1E3A8A', '600')
text(b5, 'Observación registrada', 484, 442, 12, C.subtle, '600')
box(b5, 'Observación 1', 484, 462, 728, 42, C.soft, 8, C.line)
text(b5, 'Extintores revisados y señalizados correctamente.', 498, 474, 13, C.ink)
// Pregunta 2
box(b5, 'Pregunta 2', 464, 536, 768, 214, C.white, 14, C.border)
text(b5, '¿Las vías de evacuación están libres de obstáculos?', 484, 560, 16, C.ink, '600')
box(b5, 'Opción registrada / No conforme', 484, 596, 348, 44, C.bluePale, 9, C.primary, 2)
radio(b5, 500, 609, true)
text(b5, 'No conforme', 528, 607, 14, '#1E3A8A', '600')
text(b5, 'Observación registrada', 484, 656, 12, C.subtle, '600')
box(b5, 'Observación 2', 484, 676, 728, 52, C.soft, 8, C.line)
text(b5, 'Caja de reposición bloquea la salida lateral.', 498, 692, 13, C.ink)
// Auditoria
box(b5, 'Auditoría', 464, 766, 768, 244, C.white, 14, C.border)
text(b5, 'Auditoría', 484, 790, 16, C.ink, '600')
text(b5, 'Puntaje', 484, 830, 12, C.subtle)
text(b5, '25 / 30', 484, 850, 18, C.ink, '600')
text(b5, 'Umbral de aprobación', 832, 830, 12, C.subtle)
text(b5, '80%', 832, 850, 18, C.ink, '600')
text(b5, 'Porcentaje obtenido', 484, 894, 12, C.subtle)
text(b5, '83,33%', 484, 914, 18, C.ink, '600')
text(b5, 'Resultado', 832, 894, 12, C.subtle)
pill(b5, 'Aprobado', 832, 912, C.greenBg, C.green, { size: 13, h: 28, weight: '700' })
hline(b5, 484, 958, 728)
text(b5, 'Los porcentajes se muestran redondeados. El porcentaje y el veredicto provienen', 484, 972, 12, C.muted)
text(b5, 'de la inspección guardada y no se recalculan.', 484, 990, 12, C.muted)

// 06 · Historial · Detalle admin · Móvil
const b6 = board('06 · Historial · Detalle admin · Móvil', 7400, 0, 390, 1240)
// shell mobile header
box(b6, 'Cabecera móvil', 0, 0, 390, 76, C.canvas)
icon(b6, 'menu', 16, 28, 20, C.primary)
text(b6, 'Hola, equipo', 50, 20, 22, C.ink, '700')
text(b6, 'Tu prevención, simple y bajo control.', 16, 54, 12, C.muted)
icon(b6, 'arrowLeft', 16, 102, 15, C.primary)
text(b6, 'Volver al historial', 37, 100, 13, C.primary, '600')
text(b6, 'Orden y limpieza', 16, 132, 22, C.ink, '700')
pill(b6, 'Solo lectura · Admin', 16, 168, '#E2E8F0', C.muted, { size: 11, h: 24 })
text(b6, 'Instalaciones · v3 · Intento 2', 16, 204, 13, C.muted)
text(b6, 'Autor: camila.torres@dominos.cl', 16, 226, 12, C.subtle)
text(b6, 'Enviada: 24/12/2026 12:13 (Santiago)', 16, 246, 12, C.subtle)
box(b6, 'Estado de envío', 16, 274, 358, 46, C.greenPale, 10, C.greenBorder)
icon(b6, 'check', 28, 288, 16, C.green)
text(b6, 'Enviada el 24/12/2026 12:13', 52, 288, 13, C.green, '600')
// mobile card 1
box(b6, 'Pregunta 1', 16, 338, 358, 220, C.white, 12, C.border)
text(b6, '¿Los extintores están operativos y', 32, 358, 15, C.ink, '600')
text(b6, 'señalizados?', 32, 380, 15, C.ink, '600')
box(b6, 'Opción registrada / Conforme', 32, 414, 326, 42, C.bluePale, 8, C.primary, 2)
radio(b6, 46, 426, true)
text(b6, 'Conforme', 72, 425, 14, '#1E3A8A', '600')
text(b6, 'Observación registrada', 32, 472, 11, C.subtle, '600')
box(b6, 'Observación 1', 32, 492, 326, 46, C.soft, 8, C.line)
text(b6, 'Extintores revisados y señalizados', 44, 500, 12, C.ink)
text(b6, 'correctamente.', 44, 516, 12, C.ink)
// mobile card 2
box(b6, 'Pregunta 2', 16, 574, 358, 254, C.white, 12, C.border)
text(b6, '¿Las vías de evacuación están libres', 32, 594, 15, C.ink, '600')
text(b6, 'de obstáculos?', 32, 616, 15, C.ink, '600')
box(b6, 'Opción registrada / No conforme', 32, 650, 326, 42, C.bluePale, 8, C.primary, 2)
radio(b6, 46, 662, true)
text(b6, 'No conforme', 72, 661, 14, '#1E3A8A', '600')
text(b6, 'Observación registrada', 32, 708, 11, C.subtle, '600')
box(b6, 'Observación 2', 32, 728, 326, 72, C.soft, 8, C.line)
text(b6, 'Caja de reposición bloquea la salida', 44, 742, 12, C.ink)
text(b6, 'lateral.', 44, 760, 12, C.ink)
// mobile audit
box(b6, 'Auditoría', 16, 844, 358, 242, C.white, 12, C.border)
text(b6, 'Auditoría', 32, 864, 15, C.ink, '600')
text(b6, 'Puntaje', 32, 900, 11, C.subtle)
text(b6, '25 / 30', 32, 918, 17, C.ink, '600')
text(b6, 'Umbral de aprobación', 202, 900, 11, C.subtle)
text(b6, '80%', 202, 918, 17, C.ink, '600')
text(b6, 'Porcentaje obtenido', 32, 962, 11, C.subtle)
text(b6, '83,33%', 32, 980, 17, C.ink, '600')
text(b6, 'Resultado', 202, 962, 11, C.subtle)
pill(b6, 'Aprobado', 202, 976, C.greenBg, C.green, { size: 12, h: 26, weight: '700' })
hline(b6, 32, 1018, 326)
text(b6, 'Los porcentajes se muestran redondeados. El porcentaje y el', 32, 1032, 11, C.muted)
text(b6, 'veredicto provienen de la inspección guardada y no se', 32, 1048, 11, C.muted)
text(b6, 'recalculan.', 32, 1064, 11, C.muted)

penpot.currentPage.name = 'PREVEO · Rediseño UI'
return boards.map(b => ({ id: b.id, name: b.name, width: b.width, height: b.height, layers: b.children?.length ?? null }))

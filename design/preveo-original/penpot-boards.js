// Penpot MCP execute_code body. Supply expectedFileId and expectedPageId before running.
if (penpot.currentFile?.id !== expectedFileId || penpot.currentPage?.id !== expectedPageId) {
  throw new Error('This design may only be drawn in the new PREVEO draft.')
}
if (penpot.currentPage.root.children.length !== 0) throw new Error('The PREVEO draft is not empty.')

const ink = '#0F172B', muted = '#475569', canvas = '#F5F7F8', navy = '#162351'
const primary = '#1447E6', active = '#155DFB', white = '#FFFFFF', border = '#DBE4EE'
const icons = {
  shield: 'M12 1.5c3 2 7 2.6 10.3 3-.1 9.2-4.3 15-10.3 18C5.2 19.5 1.8 13.5 1.7 4.5c3.8-.4 7.2-1.1 10.3-3Z',
  home: 'M2 11l10-8 10 8M5 9v11h14V9m-10 11v-7h6v7',
  check: 'M20 12v8H4V4h11m-7 7 4 4 8-11',
  warn: 'm12 2 10 19H2L12 2Zm0 7v4m0 4h.1',
  menu: 'M3 6h18M3 12h18M3 18h18',
  file: 'M9 5H5v16h14V5h-4M9 3h6v4H9z',
  bell: 'M5 16h14l-2-3V9a5 5 0 0 0-10 0v4l-2 3zm5 3a2 2 0 0 0 4 0',
  person: 'M4 20a8 5 0 0 1 16 0M8 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  calendar: 'M4 5h16v16H4zM8 2v6m8-6v6M4 11h16',
  arrow: 'M3 12h17m-6-6 6 6-6 6',
  search: 'M17 16l5 5M19 10a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
}
const metricData = [
  ['Cumplimiento', '86%', '#ECFDF3', '#078148', 'check'],
  ['Inspecciones realizadas', '24', '#EFF6FF', primary, 'file'],
  ['Hallazgos abiertos', '8', '#FFFBEB', '#9A4200', 'warn'],
  ['Acciones pendientes', '5', '#F5F3FF', '#7209E4', 'calendar'],
]
const recent = [
  ['Sucursal Centro', '24 dic, 12:13', '92%'], ['Commissary', '23 dic, 15:39', '78%'],
  ['Sucursal Oriente', '23 dic, 15:38', '100%'], ['Sucursal Norte', '23 dic, 15:37', '80%'],
]
const boards = []
const font = penpot.fonts.findByName('Inter') || penpot.fonts.findByName('Roboto')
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
  b.fills = [{ fillColor: canvas, fillOpacity: 1 }]
  boards.push(b)
  return b
}
function box(b, name, x, y, w, h, color, radius = 0, stroke) {
  const s = penpot.createRectangle()
  s.name = name
  s.resize(w, h)
  s.fills = [{ fillColor: color, fillOpacity: 1 }]
  if (radius) s.borderRadius = radius
  if (stroke) s.strokes = [{ strokeColor: stroke, strokeOpacity: 1, strokeWidth: 1, strokeAlignment: 'inner', strokeStyle: 'solid' }]
  return place(b, s, x, y)
}
function text(b, value, x, y, size = 14, color = ink, weight = '400') {
  const s = penpot.createText(value)
  s.name = value
  const variant = font?.variants.find(entry => entry.fontWeight === weight && entry.fontStyle === 'normal')
  if (font) font.applyToText(s, variant)
  s.fontSize = String(size)
  s.growType = 'auto-width'
  s.fills = [{ fillColor: color, fillOpacity: 1 }]
  return place(b, s, x, y)
}
function icon(b, name, x, y, size, color) {
  const path = icons[name]
  const shape = penpot.createShapeFromSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}"><path d="${path}" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`)
  shape.name = `Icono / ${name}`
  return place(b, shape, x, y)
}
function panel(b, name, x, y, w, h) { return box(b, name, x, y, w, h, white, 16, border) }
function button(b, label, x, y, width, glyph, color = primary) {
  box(b, `Acción / ${label}`, x, y, width, 44, color, 12)
  if (glyph) icon(b, glyph, x + 16, y + 13, 18, white)
  text(b, label, x + (glyph ? 40 : 16), y + 13, 14, white, '600')
}
function field(b, label, x, y, width, glyph) {
  box(b, `Control / ${label}`, x, y, width, 48, white, 6, '#CBD5E1')
  if (glyph) icon(b, glyph, x + 12, y + 15, 18, muted)
  if (label) text(b, label, x + (glyph ? 38 : 14), y + 14, 15, muted)
}
function rail(b, selected, height) {
  box(b, 'Barra lateral azul', 0, 0, 256, height, navy)
  icon(b, 'shield', 28, 34, 30, white)
  text(b, 'PREVEO', 67, 34, 24, white, '700')
  const nav = [['Inicio', 'home'], ['Checklists', 'check']]
  for (const [i, [label, glyph]] of nav.entries()) {
    const top = 104 + i * 68
    if (label === selected) box(b, 'Entrada activa', 16, top, 224, 44, active, 12)
    icon(b, glyph, 28, top + 12, 20, white)
    text(b, label, 60, top + 12, 14, white, '600')
  }
  text(b, 'Próximamente', 28, 242, 12, '#CBD5E1', '600')
  for (const [i, [label, glyph]] of [['Hallazgos', 'warn'], ['Plan de acción', 'menu'], ['Documentos', 'file'], ['Configuración', 'menu']].entries()) {
    icon(b, glyph, 28, 275 + i * 48, 20, '#E2E8F0')
    text(b, label, 60, 275 + i * 48, 14, '#E2E8F0', '600')
  }
}
function metric(b, [label, value, background, color, glyph], x, y, w, h) {
  box(b, label, x, y, w, h, background, 12)
  icon(b, glyph, x + 16, y + 16, 24, color)
  text(b, label, x + 52, y + 18, 14, ink, '600')
  text(b, value, x + 16, y + 65, 30, ink, '700')
  if (label === 'Cumplimiento') {
    box(b, 'Pista', x + 16, y + h - 35, w - 32, 12, '#E2E8F0', 6)
    box(b, 'Progreso', x + 16, y + h - 35, (w - 32) * .86, 12, '#3B82F6', 6)
  } else if (label === 'Inspecciones realizadas') text(b, 'Últimos 7 días', x + 16, y + h - 32, 13, muted)
}
function recentPanel(b, x, y, w) {
  panel(b, 'Últimas inspecciones', x, y, w, 380)
  text(b, 'Últimas inspecciones', x + 24, y + 26, 18, ink, '600')
  text(b, 'Ver todas', x + w - 108, y + 30, 14, primary, '600')
  icon(b, 'arrow', x + w - 39, y + 31, 14, primary)
  for (const [i, [placeName, date, value]] of recent.entries()) {
    const top = y + 82 + 65 * i
    box(b, 'Fondo de icono', x + 24, top, 34, 34, '#F1F5F9', 12)
    icon(b, 'file', x + 32, top + 8, 18, muted)
    text(b, placeName, x + 70, top, 14, ink, '700')
    text(b, date, x + 70, top + 20, 13, muted)
    const good = i % 2 === 0
    box(b, `Etiqueta / ${value}`, x + w - 84, top + 3, 60, 28, good ? '#DCFCE7' : '#FFEDD5', 6)
    text(b, value, x + w - 72, top + 7, 14, good ? '#14532D' : '#7C2D12', '700')
    if (i < 3) box(b, 'Separador', x + 24, top + 49, w - 48, 1, '#E2E8F0')
  }
}
function activity(b, x, y, w) {
  panel(b, 'Actividad de inspecciones', x, y, w, 380)
  text(b, 'Actividad de inspecciones', x + 24, y + 26, 18, ink, '600')
  if (w >= 440) field(b, 'Últimos 7 días  ⌄', x + w - 178, y + 24, 154)
  else text(b, 'Últimos 7 días', x + 24, y + 59, 14, muted, '600')
  text(b, 'Respuestas por día · Solo inspecciones finalizadas', x + 24, y + 88, 13, muted)
  const graphW = w - 76, baseY = y + 292, unit = 3.4
  for (let i = 0; i <= 5; i++) box(b, 'Línea de rejilla', x + 48, baseY - i * 34, graphW, 1, '#E2E8F0')
  for (const [i, [day, passed, failed]] of [['vie',25,5],['sáb',25,5],['dom',43,7],['lun',34,6],['mar',44,6],['mié',24,4],['jue',11,1]].entries()) {
    const stride = graphW / 7, left = x + 54 + i * stride, bar = stride - 14
    box(b, `${day} / cumple`, left, baseY - passed * unit, bar, passed * unit, '#9ACFEE')
    box(b, `${day} / no cumple`, left, baseY - (passed + failed) * unit, bar, failed * unit, '#FFADBE')
    text(b, day, left + 6, baseY + 8, 12, muted)
  }
  box(b, 'Leyenda / Cumple', x + 100, y + 337, 25, 12, '#9ACFEE')
  text(b, 'Cumple', x + 132, y + 333, 12, muted)
  box(b, 'Leyenda / No cumple', x + 194, y + 337, 25, 12, '#FFADBE')
  text(b, 'No cumple', x + 226, y + 333, 12, muted)
}

const home = board('01 · Inicio · Escritorio', 0, 0, 1440, 900)
rail(home, 'Inicio', 900)
text(home, 'Hola, equipo', 288, 34, 30, ink, '700')
text(home, 'Tu prevención, simple y bajo control.', 288, 76, 16, muted)
field(home, 'Todas las sucursales  ⌄', 918, 40, 210)
icon(home, 'bell', 1153, 54, 22, muted)
box(home, 'Aviso de ejemplo', 1174, 46, 14, 14, '#EF4444', 7)
box(home, 'Cuenta de demostración', 1206, 48, 32, 32, '#E2E8F0', 16)
icon(home, 'person', 1213, 55, 18, primary)
text(home, 'Datos de prueba', 1254, 56, 12, muted, '600')
button(home, 'Iniciar checklist · Sucursal Centro', 288, 120, 270, 'check')
for (const [i, data] of metricData.entries()) metric(home, data, 288 + i * 284, 188, 268, 152)
activity(home, 288, 364, 552)
recentPanel(home, 856, 364, 552)

const mobile = board('02 · Inicio · Móvil', 1512, 0, 390, 1670)
icon(mobile, 'menu', 30, 36, 18, primary)
text(mobile, 'Hola, equipo', 72, 29, 24, ink, '700')
text(mobile, 'Tu prevención, simple y bajo control.', 16, 68, 16, muted)
field(mobile, 'Todas las sucursales  ⌄', 16, 108, 202)
icon(mobile, 'bell', 241, 122, 20, muted)
icon(mobile, 'person', 279, 122, 20, primary)
text(mobile, 'Datos de prueba', 16, 167, 12, muted, '600')
button(mobile, 'Iniciar checklist · Sucursal Centro', 16, 196, 270, 'check')
for (const [i, data] of metricData.entries()) metric(mobile, data, 16, 264 + i * 156, 358, 140)
activity(mobile, 16, 888, 358)
recentPanel(mobile, 16, 1284, 358)

const library = board('03 · Biblioteca · Escritorio', 0, 972, 1440, 880)
rail(library, 'Checklists', 880)
text(library, 'Hola, equipo', 288, 34, 30, ink, '700')
text(library, 'Tu prevención, simple y bajo control.', 288, 76, 16, muted)
text(library, 'Datos de prueba', 1264, 56, 12, muted, '600')
panel(library, 'Biblioteca de checklists', 288, 132, 1120, 550)
text(library, 'Checklists', 312, 159, 22, ink, '700')
text(library, 'Plantillas de la demo. Solo podés iniciar versiones publicadas.', 312, 191, 14, muted)
button(library, 'Crear checklist', 1201, 154, 182, 'check')
text(library, 'Buscar por nombre', 312, 235, 14, ink, '600')
field(library, '', 312, 258, 522, 'search')
text(library, 'Estado', 850, 235, 14, ink, '600')
field(library, 'Todos los estados  ⌄', 850, 258, 534)
text(library, '3 resultados', 312, 325, 14, muted)
box(library, 'Encabezado de tabla', 312, 361, 1072, 55, canvas)
text(library, 'Nombre', 328, 378, 16, ink, '700')
text(library, 'Estado y versión', 720, 378, 16, ink, '700')
text(library, 'Acción', 1010, 378, 16, ink, '700')
for (const [i, [label, version]] of [['Checklist de inspección','v1'],['Orden y limpieza','v2']].entries()) {
  const y = 416 + 84 * i
  text(library, label, 328, y + 28, 16, ink)
  box(library, 'Estado publicado', 720, y + 22, 112, 28, '#DCFCE7', 6)
  text(library, `Publicado · ${version}`, 729, y + 27, 13, '#14532D', '600')
  text(library, 'Iniciar', 1010, y + 28, 15, primary, '600')
  text(library, 'Editar plantilla', 1110, y + 28, 15, primary, '600')
  box(library, 'Separador', 312, y + 83, 1072, 1, '#E2E8F0')
}
text(library, '‹    1 de 2    ›', 792, 622, 15, muted)

const inspection = board('04 · Inspección · Móvil', 1974, 0, 390, 900)
box(inspection, 'Cabecera de inspección', 0, 0, 390, 72, white)
text(inspection, '←', 28, 24, 18, primary, '600')
text(inspection, 'Checklist de inspección', 97, 24, 18, ink, '600')
text(inspection, '⋮', 352, 24, 18, primary, '600')
text(inspection, 'Sucursal Centro', 16, 92, 15, ink, '600')
text(inspection, 'Demo · v1', 307, 94, 13, muted)
text(inspection, '0 de 18 puntos', 16, 130, 14, ink, '600')
text(inspection, '0%', 351, 130, 14, ink, '600')
box(inspection, 'Progreso / sin respuestas', 16, 155, 358, 24, '#E2E8F0', 6)
text(inspection, 'El borrador de la demo se pierde al recargar.', 16, 200, 13, muted)
for (const [i, question] of ['Extintores operativos y señalizados', 'Vías de evacuación libres'].entries()) {
  const top = 228 + i * 180
  panel(inspection, question, 16, top, 358, 160)
  text(inspection, question, 32, top + 20, 15, ink, '600')
  field(inspection, 'Cumple', 32, top + 55, 96)
  field(inspection, 'No cumple', 139, top + 55, 108)
  field(inspection, 'No aplica', 258, top + 55, 100)
  text(inspection, 'Evidencia y nota', 32, top + 119, 14, primary, '600')
}
box(inspection, 'Pie de acciones de la demo', 0, 757, 390, 143, white)
field(inspection, 'Seguir después', 16, 774, 358)
button(inspection, 'Finalizar inspección', 16, 832, 358, 'check')

penpot.currentPage.name = 'PREVEO · Referencia original'
return boards.map(({ id, name, width, height, children }) => ({ id, name, width, height, layers: children.length }))

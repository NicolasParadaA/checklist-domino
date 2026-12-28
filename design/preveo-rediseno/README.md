# PREVEO · Rediseño de creación, asignaciones y detalle admin

Tableros editables creados en Penpot para la entrega `odd/tasks/preveo-rediseno-ui.md`.

- Archivo Penpot: **PREVEO · Rediseño UI** (`a26120bc-a30f-818e-8009-2ab76fde609d`)
- Página: **PREVEO · Rediseño UI** (`a26120bc-a30f-818e-8009-2ab76fde88cc`)
- Versión guardada: `PREVEO · Rediseño UI`
- MCP: `@penpot/mcp` oficial conectado al borrador vacío; el borrador ajeno «Nuevo Archivo 1» no se modificó.
- Receta reproducible: `penpot-boards.js` (cuerpo para `execute_code`; anteponer `expectedFileId` y `expectedPageId` de un borrador vacío).

## Tableros

| Tablero | ID | Tamaño | Intención |
| --- | --- | --- | --- |
| 01 · Checklists · Escritorio (+) | `e9732b43-90ee-808f-8009-2ab87470061d` | 1440×900 | Panel actual con botón `+ Nueva plantilla` en la cabecera; abre la ruta propia `/checklists/nueva`. La nota azul inferior es anotación de entrega, no copy de producto. |
| 02 · Crear checklist · Escritorio | `e9732b43-90ee-808f-8009-2ab877124e25` | 1440×1390 | Pantalla dedicada con miga «Volver a checklists», cabecera, secciones numeradas (datos, respuestas predeterminadas, preguntas, auditoría), resumen, publicación y barra Guardar/Publicar. |
| 03 · Asignaciones · Escritorio (últimas) | `e9732b43-90ee-808f-8009-2ab880c907a4` | 1440×1000 | Solo la última versión publicada por checklist; casilla «Ver versiones antiguas» desmarcada; pasos Checklist, Trabajador/vencimiento y resumen. |
| 04 · Asignaciones · Ver versiones antiguas | `e9732b43-90ee-808f-8009-2ab8896618b9` | 1440×1220 | Casilla marcada: aparecen versiones antiguas con etiqueta ámbar y aviso de que se asignará una versión anterior a la última publicada. La lista de últimas versiones se deriva del mismo catálogo que el tablero 03. |
| 05 · Historial · Detalle admin · Escritorio | `e9732b43-90ee-808f-8009-2ab896677411` | 1440×1120 | Misma jerarquía visual que el checklist del trabajador: título, metadatos compactos, estado verde, tarjetas de pregunta con opción registrada y observación, auditoría en tarjeta. Insignia «Solo lectura · Admin». |
| 06 · Historial · Detalle admin · Móvil | `e9732b43-90ee-808f-8009-2ab8a0162cc9` | 390×1240 | Equivalente móvil del detalle admin, alineado con la vista móvil del trabajador. |

## Decisiones de interfaz

- **Lenguaje visual:** se conserva la barra lateral azul marino `#162351`, navegación activa `#155DFB`, lienzo gris claro `#F5F7F8`, tarjetas blancas con borde `#DBE4EE`, radio 16 px, tipografía Inter y azul primario `#1447E6`. Los colores semánticos son verde para publicada/aprobado, ámbar para borrador/versión antigua y azul suave para selección.
- **Creación:** la ruta `/checklists/nueva` es una pantalla de administración con regreso a `/checklists`. Los pasos se leen como tarjetas numeradas; el resumen lateral y la barra inferior separan guardar de publicar. Se preservan todos los estados de error, recuperación, reintento y reconciliación existentes.
- **Asignaciones:** la selección de checklist usa tarjetas de opción accesibles con etiqueta «Última publicada»; las versiones antiguas solo aparecen al marcar «Ver versiones antiguas». Elegir una versión antigua se muestra explícitamente en el resumen y en un aviso ámbar. El filtro es por `templateId` y versión máxima publicada, nunca por título. La versión de checklist (`vN`) es independiente del esquema del snapshot (`Esquema vN`); las asignaciones solo ofrecen versiones publicadas con Esquema v2.
- **Detalle admin:** el snapshot v2 no guarda todas las opciones candidatas; por eso la tarjeta replica la estructura visual del formulario del trabajador mostrando la opción registrada en solo lectura y la observación guardada, sin reconstruir opciones ni recalcular auditoría. v1 conserva su presentación posicional con el mismo lenguaje de tarjetas.

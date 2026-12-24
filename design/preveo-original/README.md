# PREVEO · Referencia original

Referencia reconstruida desde la demo `feat/preveo-frontend` (`6ae8f04`). No es una segunda interfaz operativa: los indicadores, sucursales, fechas y acciones de ejemplo no provienen de Supabase.

- `01-panel.html`: panel adaptable, autocontenido, para comparar la composición con el original.
- `penpot-boards.js`: receta de las cuatro mesas editables de Penpot (inicio en escritorio y móvil, biblioteca e inspección móvil). Es un cuerpo para `execute_code`, no un script de arranque de la app.

Para recrear el diseño, prepará un borrador vacío y usá el MCP oficial de Penpot. Confirmá primero, con una lectura, los identificadores del archivo y la página. Anteponé al cuerpo `const expectedFileId = '…', expectedPageId = '…';` usando esos identificadores del borrador y ejecutalo una vez. La receta valida ambos antes de dibujar. No ejecutes sobre un archivo existente que contenga trabajo ajeno.

La implementación conectada conserva los controles nativos de PrimeReact, el tema Lara y la escala de Tailwind sin Preflight; los indicadores se calculan a partir de la consulta de historial. Las funciones no implementadas de la demo siguen sin acciones operativas.

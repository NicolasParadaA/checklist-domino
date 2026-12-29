# PREVEO conectado — Checklist Dominó

La aplicación de la demo usa una sola interfaz, **PREVEO**, con una ruta por sección:
`/` (inicio), `/checklists`, `/asignaciones`, `/inspecciones` e
`/inspecciones/:attemptId` para administración y `/bandeja` para el trabajador. Las
rutas conservan la sesión y el rol al recargar la
página; el inicio del trabajador lleva a su bandeja y su navegación muestra solo **Mi bandeja**. Los datos operativos provienen del
proyecto Supabase configurado; la interfaz no mezcla datos de ejemplo con plantillas,
asignaciones ni inspecciones guardadas.

| Rol | Qué puede hacer |
| --- | --- |
| Administrador | Buscar plantillas, editar y publicar versiones, archivar checklists, eliminar borradores v2 sin uso, asignar checklists y consultar el historial, su resumen y el detalle de cada intento (solo lectura). |
| Trabajador | Abrir su bandeja, completar un checklist asignado y comprobar el estado de un envío. |

No hay registro público. La navegación muestra las secciones disponibles una vez
confirmado el rol; los permisos sobre los datos siguen en Supabase. En pantallas anchas
usa la barra lateral azul de PREVEO; en el teléfono se abre con **Menú PREVEO**.
La [referencia visual original](../design/preveo-original/) es un material de diseño
con datos ficticios, separado de la navegación y los datos de la app.

## Variables gestionadas por el propietario

La aplicación solo lee variables de Vite que **el propietario** define en su entorno
(p. ej. `.env.local` sin versionar). Este repositorio no contiene ni crea archivos
`.env`:

| Variable | Formato aceptado |
| --- | --- |
| `VITE_SUPABASE_URL` | origen HTTPS del proyecto demo, p. ej. `https://<ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | clave publicable; debe empezar con `sb_publishable_` |

Las variables se validan al arrancar. Si faltan o no cumplen el formato, la app no
inicializa el SDK de Supabase y muestra un error de configuración; nunca se imprimen
ni se registran los valores.

La clave publicable viaja en el bundle del navegador por diseño. No uses la clave
`service_role` ni la clave secreta del proyecto.

## Comandos

```bash
npm ci             # instala las versiones fijadas en package-lock.json
npm run dev        # servidor de desarrollo de Vite
npm run lint       # ESLint
npm run build      # tsc -b && vite build
npm test           # pruebas con Vitest (una pasada)
```

## Arquitectura

La aplicación mantiene un solo proyecto npm y organiza el código por features con
dependencias en una sola dirección: **app → features → shared**. `npm run lint` aplica
estas reglas con ESLint (`eslint.config.js` y `eslint.architecture.js`).

| Capa | Responsabilidad y límite |
| --- | --- |
| `src/app` | Composición, rutas, shell y cableado de servicios. Importa features solo desde su `index.ts` (API pública) y shared; nunca sus carpetas internas. |
| `src/features/<feature>` | `components` y `hooks` presentan y coordinan; `model` concentra reglas puras; `api` aísla Supabase y contratos. Expone un contrato nombrado en `index.ts`; no importa `app` ni archivos internos de otra feature. |
| `src/shared` | `kernel` contiene conceptos puros compartidos; `config` valida el entorno; `infrastructure` inicializa el SDK. Nunca importa features ni app. |

- `components`, `hooks` y la UI de `app` no importan `@supabase/supabase-js` ni valores
  runtime de `api`/`infrastructure`; los DTO se importan con `import type`. Los
  servicios de `app` cablean `shared/infrastructure` y tampoco importan el SDK directamente.
- `model` y `shared/kernel` son puros: sin React, librerías de UI ni SDK, y sin imports
  runtime fuera de su capa pura; admiten `import type` para DTOs.
- Los barriles usan exportaciones nombradas; `export *` está prohibido.
- Las pruebas `*.test.ts(x)` pueden importar SDK/React y valores de `api` para su arnés,
  pero respetan las fronteras de importación.

El chequeo es estático: no detecta ciclos ni dependencias transitivas y no reemplaza la
revisión de arquitectura.

## Autenticación y rol

- Solo inicio de sesión con cuentas existentes (`signInWithPassword`); no hay
  registro público ni recuperación de contraseña en esta interfaz.
- La sesión se restaura al recargar mediante el evento de autenticación del SDK y
  puede cerrarse con **Cerrar sesión**, que sigue disponible aunque el rol falle.
- El rol **no** lo envía el navegador: tras autenticarse, el cliente lee su propia
  fila de `public.app_profiles` (`user_id uuid`, `role text` con `admin` o `worker`) y
  lo traduce a las etiquetas de producto `Administrador` / `Trabajador`.
- Si la fila no existe, la consulta falla, la fila pertenece a otro usuario o el rol
  está fuera del contrato, la interfaz falla cerrada: no muestra ningún rol.
- Al cambiar de usuario se descarta cualquier rol ya resuelto y se ignora una
  respuesta tardía del usuario anterior.

## Aislamiento de datos real/demo

La [migración 016](supabase/migrations/202612090016_demo_data_isolation.sql) agrega
`data_scope` (`real` o `demo`) a `app_profiles`, `checklist_templates` y
`checklist_assignments`. Ambos ámbitos viven en el mismo proyecto Supabase: RLS y los
RPC derivan el ámbito del perfil autenticado en el servidor, nunca del navegador.

| Regla | Comportamiento |
| --- | --- |
| Valor por defecto | `real`; las filas existentes quedan en `real` y no hay migración automática que las mueva a `demo`. |
| Marcado demo | Los perfiles demo, las plantillas raíz y las asignaciones raíz demo deben marcarse explícitamente con `data_scope = 'demo'` en el host. Las versiones e intentos heredan el ámbito de su plantilla o asignación. |
| Contrato | Las firmas de los RPC v1 y v2 no cambian; se conservan los contratos y datos v1/v2. |
| Escritura pública | No hay escritura pública de perfiles ni de `data_scope`; `app_profiles` sigue con lectura de la fila propia. |
| Cruce de ámbitos | RLS y RPC ocultan y rechazan lecturas y escrituras entre ámbitos, incluidas asignaciones con plantilla de otro ámbito, bandeja e historial. |

La aplicación no ejecuta migraciones ni marca datos demo por sí sola.

## Biblioteca y editor (administrador)

- **Checklists** abre la biblioteca. La búsqueda por título y el filtro de publicación
  funcionan sobre las versiones cargadas, sin una consulta por cada cambio de filtro.
- **Nueva plantilla** abre la pantalla dedicada `/checklists/nueva` en la parte
  superior. **Editar borrador** navega a esa misma pantalla con
  `/checklists/nueva?borrador=<id>` y carga el borrador existente para editar; el panel
  ya no muestra un editor incrustado. Guardá el borrador antes de publicar; editar una
  versión publicada crea un borrador nuevo. Esa pantalla de creación conserva la lista
  de plantillas anterior; el panel usa la lectura de metadatos de ciclo de vida sin
  reemplazar la ruta ni el contrato antiguos.
- Si un borrador no se puede leer, la lista está desactualizada o la fila no es un
  borrador editable, la pantalla de edición lo informa sin exponer el editor ni
  enviar escrituras; podés reintentar la lectura o usar **Actualizar lista** de forma
  manual.
- En la pantalla de edición, **Eliminar borrador** aparece en el encabezado solo cuando
  hay un borrador editable cargado. Usa la misma confirmación accesible y la revisión
  vigente del borrador; al confirmar la eliminación vuelve a `/checklists` reemplazando
  la entrada para recargar la lista. Cancelar, Escape o un rechazo conservan el editor y
  muestran el aviso correspondiente sin reintentar automáticamente.
- Si un guardado no se pudo confirmar, usá **Actualizar lista** antes de volver a editar.

### Ciclo de vida de plantillas

- **Archivar checklist** aparece una vez por plantilla publicada activa, no por cada
  versión; también alcanza a una plantilla publicada solo en v1. Archivar saca todas
  sus versiones de las nuevas asignaciones y deja de mostrarla entre las activas, pero
  **no** elimina asignaciones ni historial existentes. La casilla **Ver archivadas**
  muestra las plantillas archivadas y su estado **Archivada**.
- **Eliminar borrador** aparece solo en filas v2 sin publicar y en el encabezado de la
  pantalla de edición de ese borrador. Es una eliminación definitiva que afecta
  únicamente a ese borrador; si otras versiones o el resto de la plantilla siguen
  existiendo, permanecen. Los borradores de plantillas archivadas se pueden seguir
  editando, publicando o eliminando desde **Ver archivadas**.
- Cada acción abre una confirmación accesible que nombra la plantilla y la versión
  cuando corresponde; cancelar con **Cancelar** o Escape no envía ninguna escritura y
  el foco vuelve al control o al encabezado de la lista si la fila desaparece.
- Las acciones se bloquean mientras hay una actualización o una acción de ciclo de
  vida en curso o se está confirmando otra acción. Si el resultado no se puede
  confirmar, el panel solo relee la lista autoritativa: no supone la ausencia de la fila,
  no reintenta automáticamente y exige **Actualizar lista** y una confirmación nueva
  cuando corresponda. Si el borrador tiene referencias, se informa sin borrar ni
  reintentar.
- Límites: no hay flujo para restaurar plantillas archivadas ni para eliminar
  versiones publicadas o plantillas completas. Si faltan las migraciones 017 o 018, las
  acciones de ciclo de vida no están disponibles y la lista lo informa; la app no
  aplica migraciones.

## Asignación de checklists (administrador)

- El panel **Asignar checklist** se monta solo cuando el perfil resuelto es
  `admin`; un trabajador no consulta versiones publicadas ni la lista de
  trabajadores.
- Solo se ofrecen versiones **publicadas**, rotuladas `título · área · vN`, y los
  trabajadores por correo o, si el RPC no lo expone, por su identificador único.
- La fecha de vencimiento se envía como texto de calendario `AAAA-MM-DD`, sin
  convertirla a ninguna zona horaria.
- Las opciones se recargan solo con **Actualizar opciones**: una versión publicada
  después de abrir el formulario no aparece automáticamente.
- Si el servidor no confirma la creación, el formulario no permite reenviar;
  verificá primero la bandeja del trabajador, porque la asignación puede existir ya.

Requiere la [migración de perfiles](supabase/migrations/202612090001_demo_profiles.sql),
las migraciones `202612090002_checklist_templates.sql` y
`202612090003_checklist_assignments.sql`, y la
[016](supabase/migrations/202612090016_demo_data_isolation.sql) para el aislamiento
real/demo, aplicadas una sola vez en el proyecto demo. La 003 crea la tabla de
asignaciones con sus políticas RLS y los RPC `checklist_assignment_create` y
`checklist_assignment_workers`; sin ella el panel muestra un error de carga.

## Bandeja del trabajador

- El panel **Mi bandeja** se monta solo cuando el perfil resuelto es `worker`; el
  administrador no consulta asignaciones ni ve esta bandeja.
- La consulta no envía identificador de trabajador ni filtros: RLS devuelve solo las
  filas del usuario con sesión iniciada, ordenadas por vencimiento y por id.
- Cada fila muestra título, área, versión fijada (`vN`) y la fecha de vencimiento
  guardada (`AAAA-MM-DD`), sin convertirla a otra zona horaria.
- La etiqueta usa el calendario local del dispositivo: **Vencida** para ayer o antes,
  **Vence pronto** para hoy y mañana, **Pendiente** para el resto. Cambiar de zona
  horaria u horario de verano no mueve la fecha guardada.
- **Actualizar bandeja** vuelve a consultar y descarta respuestas atrasadas; al cambiar
  de cuenta no queda ninguna asignación de la cuenta anterior.

### Enviar una inspección

1. En **Mi bandeja**, elegí **Abrir**. Se muestra la versión asignada, incluso si la fila está **Vencida**.
2. Respondé todos los puntos, agregá una observación para cada **No conforme** y elegí **Enviar inspección**. La barra de avance cuenta los puntos completos, incluidas las observaciones obligatorias; no indica que el envío se haya guardado.
3. Cuando el servidor confirma el envío, el detalle queda en **Enviada** y la bandeja se actualiza sin cerrarlo. La fecha y hora se muestran cuando la lectura devuelve el momento registrado por el servidor.

El servidor guarda un solo intento válido por asignación. Si el resultado es incierto,
usá **Comprobar envío**: esa acción solo consulta y no vuelve a enviar. Esto también
se mantiene al volver a la bandeja y reabrir la misma asignación en esa sesión de la app.
Si el servidor rechaza las respuestas por inválidas, podés corregirlas y volver a enviarlas manualmente.

### Verificación de la bandeja

Después de aplicar, con autorización separada, `202612090003_checklist_assignments.sql`,
verificá en la demo con dos cuentas ficticias `worker` y una `admin`: asigná a cada
trabajador una versión publicada con fechas distintas (ayer, hoy, futura) y comprobá
que cada uno ve solo sus asignaciones con la versión fijada y la etiqueta `Vencida` /
`Vence pronto` / `Pendiente`. El administrador no ve la bandeja.

## Historial de inspecciones (administrador)

El historial lista cada intento registrado como una tarjeta resumen seleccionable con
título, versión, identificador del trabajador y hora de Santiago; la lista no muestra
respuestas ni observaciones. Cada tarjeta y los enlaces de **Últimas inspecciones**
abren la ruta canónica `/inspecciones/:attemptId` y conservan la búsqueda actual de la
lista cuando corresponde.

El detalle es de solo lectura y consulta únicamente el intento exacto de la URL, sin
usar la lista como respaldo ni modificar intentos guardados. Muestra el título, área,
número de intento, versión, trabajador y hora, además de las preguntas, respuestas y
observaciones originales. Su presentación replica la jerarquía visual del checklist
del trabajador en modo solo lectura: encabezado centrado, insignia **Solo lectura ·
Admin**, banner de envío, tarjetas de pregunta con la opción registrada y la
observación guardada, y tarjeta de auditoría con veredicto. No reconstruye opciones
candidatas ausentes del snapshot ni recalcula valores; las versiones v1 conservan sus
respuestas posicionales con el mismo lenguaje de tarjetas. El
enlace **Volver al historial** lleva a `/inspecciones` con la misma búsqueda.

La ruta de detalle solo se monta para un administrador con el servicio de historial
disponible; un trabajador es redirigido sin consultar el historial ni el detalle. Un
identificador inválido, inexistente o denegado muestra el mismo mensaje sin revelar si
existe y no consulta la ruta inválida; si la lectura no está disponible, se ofrece
**Reintentar**. Las lecturas pendientes o atrasadas no muestran un intento ni una
sesión anterior. Los enlaces antiguos con `#inspection-attempt-<uuid>` en
`/inspecciones` redirigen reemplazando la entrada a la URL canónica y conservan la
búsqueda; los hashes inválidos o no relacionados se ignoran.

Podés filtrar por área, trabajador y rango de fechas civiles de Santiago. La fecha
**Hasta** incluye todo el día indicado. Los filtros aplicados se guardan en la URL como
`area`, `workerId`, `fromDate` y `toDate` (fecha civil `AAAA-MM-DD`), por lo que al
recargar, volver desde el detalle o navegar con el historial del navegador se restauran
el formulario, la consulta exacta, el resumen y los enlaces filtrados. Escribir en el
formulario no consulta ni cambia la URL hasta elegir **Aplicar filtros**; **Restablecer**
limpia el filtro y la URL. Los parámetros desconocidos se ignoran y no llegan a la
consulta. Si un parámetro conocido es inválido o está duplicado, no se consulta el
historial: se muestra un mensaje correctivo en español con la acción **Limpiar filtros**
hasta corregir la dirección. Si el trabajador filtrado no está en la lista cargada, su
opción seleccionada se conserva en el selector.

El resumen usa los mismos resultados cargados: número de intentos y respuestas conformes
sobre el total de respuestas evaluadas. El gráfico agrupa las respuestas por fecha civil
de Santiago y muestra hasta los siete días con actividad más recientes de la consulta.
El resumen no mide cuántas asignaciones se completaron ni calcula cumplimiento por
sucursal. Si no hay respuestas evaluadas, no se muestra un porcentaje ni un gráfico.

En un proyecto nuevo, el envío y el historial requieren las migraciones
[004](supabase/migrations/202612090004_inspection_attempts.sql),
[005](supabase/migrations/202612090005_inspection_reads.sql) y
[006](supabase/migrations/202612090006_inspection_history.sql), después de las anteriores.
Comprobá cuáles faltan antes de aplicar cualquier migración. La aplicación no las ejecuta.

## Respuestas configurables y auditoría opcional (v2)

Las versiones v2 permiten definir por plantilla las opciones de respuesta (conjunto
predeterminado y ajustes por pregunta) y, opcionalmente, activar auditoría con puntaje
entero por pregunta y porcentaje mínimo de aprobación. El servidor conserva la
definición en una tabla privada ligada a la versión y decide el resultado de auditoría
al guardar el primer envío válido; la interfaz muestra el porcentaje, veredicto,
puntajes y etiquetas almacenados sin recalcularlos. Las inspecciones v1 conservan sus
respuestas posicionales y su porcentaje de cumplimiento separado de las auditorías v2.

`createAppServices` compone siempre, sobre un único cliente Supabase compartido, la
autenticación, el transporte schema 1 de apertura/lectura/envío de inspecciones y
ambos carriles versionados: la bandeja y el historial mixtos v1/v2 y los paneles v2
de plantillas y asignaciones. No hay opciones de composición, sondeo ni fallback a los
contratos v1 de plantillas, asignaciones o historial. Con la administración v2,
`/checklists` descubre el esquema de cada versión y publica solo borradores v2
con su revisión esperada. El botón **+ Nueva plantilla** abre la ruta dedicada
`/checklists/nueva`, con una pantalla semántica de creación (datos generales,
respuestas predeterminadas, preguntas, auditoría, resumen y publicación);
**Editar borrador** abre esa misma pantalla en `/checklists/nueva?borrador=<id>` con
el borrador validado cargado para editar, y la navegación **Checklists** permanece
activa en la subruta. `/asignaciones` ofrece únicamente versiones v2
publicadas y, por defecto, solo la última versión publicada de cada plantilla (por
`templateId` y versión numérica máxima, no por título). La casilla **Ver versiones
antiguas** revela explícitamente las versiones anteriores; si al ocultarlas se quita
una versión seleccionada, se limpia la selección y se renueva la clave de intención.
La versión antigua elegida se marca en el resumen y en un aviso ámbar. Las versiones v1
se muestran como solo lectura en el panel v2 y no se publican ni asignan por esa vía.

### Reintentar una asignación v2

Si se pierde la respuesta del servidor, mantené abierto el panel y conservá la
selección: **Actualizar opciones** solo consulta; el reintento manual reutiliza la
misma clave y devuelve la asignación original si ya existe. No hay reenvío automático.
Cambiar versión, trabajador o fecha inicia una intención nueva.

**La clave vive en memoria, no sobrevive a recargar la página ni a desmontar el
panel.** Después de perder ese contexto, volver a crear la misma selección puede
duplicar una asignación. El panel no ofrece una búsqueda de asignaciones creadas:
comprobá primero con el trabajador si ya la recibió, antes de crear otra.

El proyecto demo alojado `domino-checklist-demo` tiene aplicadas las migraciones
[007](supabase/migrations/202612090007_checklist_answer_models.sql) a
[015](supabase/migrations/202612090015_checklist_v2_assignment_idempotency.sql) además
de las 001–006, y la 016 está aplicada con los perfiles y datos demo separados del
ámbito real. La aplicación usa `createAppServices` con ambos carriles v2 y el
transporte schema 1 de inspecciones. Este repositorio agrega la
[017 de archivo](supabase/migrations/202612090017_checklist_template_archive.sql) y la
[018 de eliminación de borradores](supabase/migrations/202612090018_checklist_template_draft_deletion.sql):
para usar las acciones de ciclo de vida hay que aplicar **017 y luego 018** después de
016, antes de compilar o desplegar el frontend compatible; sin ellas el panel informa
que la administración versionada no está disponible. Para un proyecto nuevo se deben
aplicar 001–018 en orden antes de construir la aplicación; la aplicación no ejecuta
migraciones.

## Configuración de la demo en Supabase

1. En el proyecto dedicado `domino-checklist-demo`, comprobá que la Data API esté
   habilitada. Aplicá una sola vez las migraciones
   [001](supabase/migrations/202612090001_demo_profiles.sql) a
   [018](supabase/migrations/202612090018_checklist_template_draft_deletion.sql) en
   orden, con la 017 antes que la 018. La 017 y la 018 deben estar aplicadas antes de
   usar el frontend con archivo y eliminación de borradores. La aplicación no ejecuta
   migraciones.
2. Creá dos cuentas ficticias en **Authentication → Users** y asignales, desde el
   panel de administración, una fila de `public.app_profiles` con su UUID de
   Supabase Auth y el rol correspondiente (`admin` o `worker`). Para las cuentas demo,
   marcá explícitamente `data_scope = 'demo'`; sin eso quedan en `real` por defecto.
   No uses cuentas reales.
3. Marcá explícitamente con `data_scope = 'demo'` las plantillas raíz
   (`checklist_templates`) y asignaciones raíz (`checklist_assignments`) de la demo;
   las versiones e intentos quedan contenidos por esas raíces. No hay escritura
   pública de perfiles ni de ámbito desde la app.
4. Iniciá sesión con cada una. Confirmá que la otra fila sea inaccesible y que
   ninguna cuenta pueda escribir en la tabla desde la Data API. La migración
   habilita RLS, concede solo lectura a usuarios autenticados y limita esa lectura
   a la fila del usuario actual. Confirmá también que el administrador demo no ve ni
   modifica datos reales y que el trabajador demo solo ve sus asignaciones demo.

## Pendientes y mockups inactivos

Las secciones **Próximamente** y los mockups son informativos: no envían ni guardan datos.
Los controles operativos se limitan a lo que admite el backend actual.

| Pendiente | Antes de habilitarlo |
| --- | --- |
| Sucursales y métricas por sucursal | Asociar sucursales con usuarios, plantillas y asignaciones; definir permisos por sitio. |
| Editor avanzado | Definir persistencia y versionado de secciones, descripción y reglas por ítem. Adaptar la vista previa al mismo modelo. |
| Fotos y evidencia | Ampliar las reglas de respuesta, validación y almacenamiento por ítem o inspección. Las respuestas configurables y «No aplica» ya se admiten en versiones v2. |
| Borradores de inspección y «Seguir después» | Definir guardado y reanudación sin reemplazar una inspección enviada ni su versión fijada. |
| Hallazgos, planes de acción, documentos y configuración | Implementar datos, acciones y permisos. Definir metas y comparaciones antes de mostrar indicadores. |
| Nombres de trabajadores en el historial | Resolver cómo leer rótulos sin exponer datos de cuentas a roles no autorizados. Por ahora el historial muestra el identificador. |

## Verificación local

- `npm test` ejecuta pruebas con clientes simulados. No verifica la autenticación
  alojada, las políticas RLS aplicadas en remoto ni un envío real.
- Para probar el flujo de bandeja sin tocar Supabase:
  `npm test -- src/features/assignments/components/VersionedAssignmentInbox.test.tsx`.
- Las comprobaciones SQL locales con PGlite usan una sola conexión: verifican permisos
  con roles sintéticos, rechazos, rollback y reintentos secuenciales, pero no prueban
  carreras entre transacciones simultáneas ni el comportamiento alojado de PostgREST/JWT.
- En vistas de navegador de 390 y 1280 px, las rutas administrativas con clientes
  simulados permitieron crear, editar y publicar una versión v2; tras una respuesta
  perdida, el reintento manual envió la misma clave. La actualización de opciones no
  reenviaba la asignación. Esto no verifica un flujo completo contra Supabase.
- Las pruebas de ciclo de vida usan clientes simulados: verifican confirmación,
  cancelación sin escritura, relectura tras resultado incierto y bloqueo de acciones
  solapadas, pero no prueban las migraciones 017/018 ni carreras en el proyecto alojado.
- La app no aplica migraciones ni aprovisiona el proyecto remoto al iniciar. No permite
  corregir inspecciones ya enviadas, restaurar plantillas archivadas, registrar cuentas,
  enviar invitaciones o notificaciones. La validación local no autoriza aplicar
  migraciones, publicar la rama ni desplegarla.

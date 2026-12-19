# Checklist Dominó — cliente Vite

Frontend mínimo del proyecto **exclusivo para la demo**: inicio de sesión por correo y
contraseña, restauración de sesión, cierre de sesión, vista del rol asignado y
bandeja de asignaciones (`Administrador` / `Trabajador`). No incluye registro público,
administración de cuentas ni envío de inspecciones en la aplicación conectada.

## PREVEO · demo independiente

Con Node.js 22.22 o posterior, ejecutá `npm ci` y `npm run dev`. Abrí `/preveo`
en el servidor de Vite para ver el panel sin iniciar sesión. La ruta `/` conserva
la aplicación conectada. Solo PREVEO carga Tailwind; no necesita claves de Supabase.
Los filtros usan días del calendario local y las cifras son ficticias. El cumplimiento
cuenta solo respuestas evaluables de inspecciones finalizadas. El 90 % es una
referencia visual de prueba, no una certificación.

Desde el panel, elegí una sucursal y abrí **Iniciar checklist**. Con todas las
sucursales seleccionadas se usa Sucursal Centro. La primera respuesta o evidencia fija la
ubicación del borrador. **Seguir después** permite retomarlo desde el panel,
incluso si cambiás el filtro. Recargar o cerrar la pestaña borra el borrador.
El progreso incluye «No aplica» y no modifica los indicadores del panel.
La inspección y cada pregunta admiten una foto opcional y una observación.
Podés ver, reemplazar o quitar la foto. Nada se sube ni se conserva al recargar.
Cada «No cumple» indica que necesitás una observación en esa pregunta para finalizar.
Finalizar requiere responder todos los puntos y una observación no vacía (tras quitar
espacios) por cada «No cumple». La app confirma la finalización y muestra un resumen
con respuestas y evidencias; un hallazgo abierto queda ligado a cada incumplimiento.
«No aplica» cuenta para el progreso, no para el cumplimiento. Los resultados quedan
en la memoria de la sesión y se pierden al recargar; no se crean acciones.

En **Checklists** (`/preveo/checklists`) buscá por nombre o filtrá por estado.
La biblioteca permite crear y editar borradores con nombre, descripción, secciones,
preguntas ordenadas, obligatoriedad, tipo de respuesta y una regla de foto por pregunta.
Los borradores incompletos se pueden guardar; publicar valida los campos y requiere
confirmación. La vista previa reutiliza los controles móviles y mantiene respuestas y
evidencias separadas del borrador. Guardar no publica ni aumenta la versión. Al editar
una plantilla publicada se crea o reanuda un borrador vN+1,
y la versión publicada anterior sigue disponible para inspecciones ya iniciadas.
Solo se pueden iniciar las últimas versiones publicadas. Cada inspección conserva
la sucursal y la versión originales. **Seguir después** vuelve a la biblioteca si
empezaste ahí. Todo es una demostración en memoria: recargar pierde los cambios;
no hay persistencia ni servicios de plantillas.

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

La interfaz usa **PrimeReact 10.9.9** y **PrimeIcons 7.0.0**, instalados con `npm ci`.
`src/main.tsx` ya carga el tema Lara Light Blue y los estilos de los íconos;
no hace falta otro paso de configuración. Esta demo no usa PrimeReact 11.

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

Requiere, además de la migración de perfiles, las migraciones
`202612090002_checklist_templates.sql` y `202612090003_checklist_assignments.sql`
aplicadas una sola vez en el proyecto demo. La 003 crea la tabla de asignaciones con
sus políticas RLS y los RPC `checklist_assignment_create` y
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

Después de aplicar, con autorización separada, `202612090003_checklist_assignments.sql`,
verificá en la demo con dos cuentas ficticias `worker` y una `admin`: asigná a cada
trabajador una versión publicada con fechas distintas (ayer, hoy, futura) y comprobá
que cada uno ve solo sus asignaciones con la versión fijada y la etiqueta `Vencida` /
`Vence pronto` / `Pendiente`. El administrador no ve la bandeja.

## Configuración de la demo en Supabase

1. En el proyecto dedicado `domino-checklist-demo`, comprobá que la Data API esté
   habilitada. Aplicá una sola vez la [migración de perfiles](supabase/migrations/202612090001_demo_profiles.sql).
2. Creá dos cuentas ficticias en **Authentication → Users** y asignales, desde el
   panel de administración, una fila de `public.app_profiles` con su UUID de
   Supabase Auth y el rol correspondiente (`admin` o `worker`). No uses cuentas reales.
3. Iniciá sesión con cada una. Confirmá que la otra fila sea inaccesible y que
   ninguna cuenta pueda escribir en la tabla desde la Data API. La migración
   habilita RLS, concede solo lectura a usuarios autenticados y limita esa lectura
   a la fila del usuario actual.

## Limitaciones

- Las pruebas locales usan dobles deterministas y no verifican la autenticación
  alojada ni la ejecución de las políticas RLS.
- La app no aplica migraciones ni aprovisiona el proyecto remoto al iniciar.
- No hay notificaciones, envío de inspecciones, correcciones, roles adicionales,
  invitaciones ni enrutamiento.

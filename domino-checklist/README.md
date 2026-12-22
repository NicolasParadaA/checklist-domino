# Checklist Dominó — cliente Vite

Frontend mínimo del proyecto **exclusivo para la demo**: inicio de sesión por correo y
contraseña, restauración de sesión, cierre de sesión, vista del rol asignado y
bandeja de asignaciones (`Administrador` / `Trabajador`). El trabajador puede abrir
y enviar los checklists que tiene asignados. No incluye registro público, administración
de cuentas, notificaciones ni rutas.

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

### Enviar una inspección

1. En **Mi bandeja**, elegí **Abrir**. Se muestra la versión asignada, incluso si la fila está **Vencida**.
2. Respondé todos los puntos, agregá una observación para cada **No conforme** y elegí **Enviar inspección**.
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
  alojada, la ejecución de las políticas RLS ni un envío real. Para probar el flujo
  con datos ficticios: `npm test -- src/assignments/AssignmentInbox.test.tsx`.
- La app no aplica migraciones ni aprovisiona el proyecto remoto al iniciar.
- No hay notificaciones, corrección de inspecciones ya enviadas, roles adicionales,
  invitaciones ni enrutamiento.

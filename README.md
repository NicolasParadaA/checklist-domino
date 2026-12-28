# PREVEO

Aplicación web mobile-first de checklists operativos para equipos de tienda Domino's: centraliza plantillas versionadas, asignaciones por trabajador e inspecciones trazables con auditoría opcional.

## About

**PREVEO** convierte los checklists operativos en un flujo claro y trazable. El administrador define y versiona qué se debe verificar, asigna cada checklist con su fecha de vencimiento y revisa el historial; el trabajador completa sus inspecciones desde el teléfono y cada primer envío válido queda registrado como evidencia inmutable. Resuelve la dispersión de planillas y la falta de trazabilidad, con permisos y reglas de negocio aplicadas en Supabase.

🔗 **Página de la aplicación:** [https://preveo.duckdns.org](https://preveo.duckdns.org)

## Qué resuelve

- **Plantillas versionadas:** respuestas configurables, preguntas y auditoría con puntaje y umbral de aprobación.
- **Asignaciones controladas:** última versión publicada por defecto, vencimientos por trabajador y control de acceso mediante RLS.
- **Inspecciones confiables:** un único envío válido por asignación, estado de envío, lectura de solo lectura e historial administrativo con filtros.
- **Roles separados:** administrador para plantillas, asignaciones e historial; trabajador con **Mi bandeja** y solo sus propias asignaciones.

## Capturas

![Asignación de un checklist versionado](docs/screenshots/admin-asignaciones.png)

![Plantillas versionadas en administración](docs/screenshots/admin-checklists.png)

![Detalle de una inspección enviada con auditoría aprobada](docs/screenshots/worker-inspeccion.png)

## Demo para reclutadores

Cuentas demo dedicadas al proyecto de demostración (datos ficticios, sin información real). La asignación **Apertura de turno (demo)** ya tiene una inspección enviada; el administrador demo puede crear más asignaciones y el trabajador demo puede completar una nueva. El administrador demo accede al panel del proyecto de demostración completo; el trabajador demo solo ve sus propias asignaciones. No hay registro público: el acceso es con las cuentas demo anteriores.

| Rol | Correo | Contraseña |
| --- | --- | --- |
| Administrador | `admin.preveo.demo@example.com` | `PreveoDemo!Admin2026` |
| Trabajador | `worker.preveo.demo@example.com` | `PreveoDemo!Worker2026` |


## Stack y documentación

React + TypeScript + Vite + PrimeReact + Tailwind CSS, con Supabase (Auth, RLS y RPC) desplegado en OCI con Caddy HTTPS.

La documentación técnica y operativa completa está en [`domino-checklist/README.md`](domino-checklist/README.md).

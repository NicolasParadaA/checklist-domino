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

## Cuenta demo de prueba

Prueba el flujo con datos ficticios: el administrador demo solo ve las plantillas, trabajadores e historial demo, y gestiona plantillas y asignaciones de ese ámbito; el trabajador solo ve sus propias asignaciones demo. Los datos operativos quedan separados mediante permisos en Supabase. Estas cuentas son compartidas, no hay un entorno por visitante ni registro público.

| Rol | Correo | Contraseña |
| --- | --- | --- |
| Administrador | `admin@preveo.com` | `adminpreveo` |
| Trabajador | `trabajador@preveo.com` | `trabajadorpreveo` |


## Stack y documentación

React + TypeScript + Vite + PrimeReact + Tailwind CSS, con Supabase (Auth, RLS y RPC) desplegado en OCI con Caddy HTTPS.

La documentación técnica y operativa completa está en [`domino-checklist/README.md`](domino-checklist/README.md).

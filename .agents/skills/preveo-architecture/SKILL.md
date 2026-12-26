---
name: preveo-architecture
description: "Trigger: PREVEO, domino-checklist, arquitectura, nueva funcionalidad, refactor, componentes, rutas, Supabase, tests. Use for all project code changes and reviews to maintain feature-first boundaries."
metadata:
  author: PREVEO
  version: "1.0"
---

## Activation Contract

Read before planning, editing or reviewing PREVEO code. Skip unrelated tasks, deployment-only work and visual reference assets.

## Hard Rules

- Keep one npm project. Import app → features → shared, never upward. Compose features in app; expose narrow named contracts, never import another feature's internals. Avoid cycles and wildcard barrels.
- Keep routes thin. Wire services once after configuration validation, not in auth. Preserve user-keyed session isolation, role/capability gates, redirects, focus and attempt links.
- Keep components presentational with local interaction state, hooks for effects and coordination, model for pure TypeScript rules without React or SDK, api for Supabase calls, parsing and failure codes. Keep Spanish copy in presentation. Preserve PrimeReact and Tailwind tokens.
- Keep RLS, grants and checked RPCs authoritative. Preserve immutable versions, positional answers, complete pagination, local due dates versus Santiago history, synchronous single-send locks and fresh read-back after uncertainty. Never automatically resubmit.

## Decision Gates

| Change | Owner |
| --- | --- |
| Activity metric | inspections/model, not chart JSX |
| Same work area across features | shared/kernel; not shared just because shapes match |
| SDK initialization or generic controls | shared/infrastructure or shared/ui, not kernel |
| New capability | Smallest cohesive feature; add folders only as needed |

## Execution Steps

1. Trace callers, lifecycle and tests. Choose the owner before editing. Avoid new packages, caches, generic services and speculative layers.
2. Migrate incrementally. Colocate tests; exercise pure rules and public behavior, including failure and user changes where relevant.
3. From domino-checklist run lint, focused Vitest, full suite and build. Verify import direction and inspect the diff. Never test against hosted data.

## Output Contract

Report ownership, paths, checks, outstanding risks and exceptions.

## References

- ../../../domino-checklist/README.md

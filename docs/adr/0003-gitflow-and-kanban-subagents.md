# ADR-0003: Flujo GitFlow + Kanban con Subagentes en Worktrees Aislados

- **Estado:** Aceptado
- **Fecha:** 2026-12-13

## Decisión

- El coordinador gestiona el tablero Kanban (`docs/KANBAN.md` + GitHub Issues), controla el límite WIP (máximo 3 tareas activas), revisa e integra los PRs en `develop` y conduce la rama `release/1.0.0` hacia `main`.
- Cada subagente (`Gemini 4 Neon`, nivel `xhigh`) recibe un ticket atómico en un _worktree_ Git aislado (`isolation: "worktree"`), evitando conflictos de escritura simultánea.
- Antes del corte de release, un subagente en modo **solo lectura** ejecuta una revisión independiente de arquitectura, seguridad y pruebas.

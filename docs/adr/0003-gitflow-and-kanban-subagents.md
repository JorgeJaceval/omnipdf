# ADR-0003: Flujo GitFlow + Kanban con Subagentes Especializados

- **Estado:** Aceptado
- **Fecha:** 2026-12-13 (actualizado en `v1.0.0`: 2026-12-14)

## Decisión

- El coordinador gestiona el tablero Kanban (`docs/KANBAN.md` + GitHub Issues), controla el límite WIP (máximo 3 tareas activas), revisa e integra los PRs en `develop` y conduce la rama `release/1.0.0` hacia `main`.
- Cada subagente de implementación y QA (`Gemini 4 Neon`, nivel `xhigh`) recibe un ticket atómico con límites estrictos de escritura en directorios disjuntos (`packages/*`, `apps/api`, `apps/web`, `tests/*`), evitando conflictos de edición simultánea incluso durante la ola paralela `KAN-2` + `KAN-3` en entorno compartido (`isolation: "shared"`), donde el coordinador separa cada entrega mediante ramas GitFlow independientes.
- Antes del corte de release, un subagente en modo **solo lectura** de un proveedor/modelo distinto (`Nemotron 3 Ultra (free)` vía OpenCode) ejecuta una revisión independiente de arquitectura, seguridad y pruebas, cuyos hallazgos bloqueantes/altos se resuelven en `develop` antes de abrir `release/1.0.0`.

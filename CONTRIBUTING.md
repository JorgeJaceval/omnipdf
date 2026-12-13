# Guía de Contribución — OmniPDF

Este proyecto aplica **GitFlow**, **Conventional Commits**, **Semantic Versioning (SemVer)** y flujo de trabajo **Kanban** con límites de WIP y verificación automatizada en GitHub Actions.

## Ramas (GitFlow)

| Rama                      | Propósito                                    | Reglas                                                                                  |
| ------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------- |
| `main`                    | Producción y releases etiquetados (`vX.Y.Z`) | Solo recibe PRs desde `release/*` o `hotfix/*` con CI en verde.                         |
| `develop`                 | Integración continua de funcionalidades      | Recibe PRs desde `feature/*` y `test/*`, más back-merge desde `main` tras cada release. |
| `feature/<ticket>-<slug>` | Nuevas funcionalidades                       | Sale de `develop`, vuelve por PR a `develop`.                                           |
| `test/<ticket>-<slug>`    | Ampliación de pruebas y auditoría            | Sale de `develop`, vuelve por PR a `develop`.                                           |
| `release/<X.Y.Z>`         | Estabilización, bump SemVer y changelog      | Sale de `develop`, PR a `main` + tag `vX.Y.Z` + back-merge a `develop`.                 |
| `hotfix/<X.Y.Z>`          | Correcciones urgentes en producción          | Sale de `main`, PR a `main` y back-merge a `develop`.                                   |

## Conventional Commits

Obligatorio (verificado por Husky + Commitlint local y en GitHub Actions):

```text
<tipo>(<ámbito opcional>): <descripción imperativa>
```

Tipos permitidos: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`, `security`.

## Flujo Kanban

- **Columnas:** `Backlog` → `Ready` → `In Progress (WIP ≤ 3)` → `Review & CI Gate` → `Done`.
- Cada tarjeta corresponde a un Issue de GitHub y a una rama aislada (o _worktree_ dedicado por subagente).
- Ninguna tarjeta pasa a `Done` sin PR mergeado y checks de GitHub Actions en verde.

## Verificación local antes de abrir PR

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test:all
```

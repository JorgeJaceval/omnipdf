# Tablero Kanban — OmniPDF

Metodología: **Kanban continuo** con límite **WIP ≤ 3** en _In Progress_, integración vía **GitFlow** y ejecución de subagentes especializados **Gemini 4 Neon (`xhigh`)** en _worktrees_ aislados.

## Políticas de columnas (Definition of Ready / Done)

- **Ready:** alcance atómico, criterios de aceptación verificables, sin solapamiento de archivos.
- **In Progress (WIP ≤ 3):** rama `feature/*` o `test/*` activa, subagente asignado, commits convencionales.
- **Review & CI Gate:** PR abierto contra `develop` (o `main` para release), GitHub Actions CI + Security en verde.
- **Done:** PR mergeado, Issue cerrado y evidencia de pruebas registrada.

## Estado actual del tablero

| Ticket    | Issue                                                  | Rama GitFlow                            | Responsable (Modelo)                                        | Columna            | PR                                                   |
| --------- | ------------------------------------------------------ | --------------------------------------- | ----------------------------------------------------------- | ------------------ | ---------------------------------------------------- |
| **KAN-0** | [#1](https://github.com/JorgeJaceval/omnipdf/issues/1) | `feature/kan-0-engineering-foundation`  | Coordinador (`Gemini 4 Neon xhigh`)                         | `Review & CI Gate` | [#7](https://github.com/JorgeJaceval/omnipdf/pull/7) |
| **KAN-1** | [#2](https://github.com/JorgeJaceval/omnipdf/issues/2) | `feature/kan-1-shared-and-pdf-engine`   | Subagente Engine (`Gemini 4 Neon xhigh`)                    | `Ready`            | —                                                    |
| **KAN-2** | [#3](https://github.com/JorgeJaceval/omnipdf/issues/3) | `feature/kan-2-api-library-workbench`   | Subagente API (`Gemini 4 Neon xhigh`)                       | `Backlog`          | —                                                    |
| **KAN-3** | [#4](https://github.com/JorgeJaceval/omnipdf/issues/4) | `feature/kan-3-web-reader-studio`       | Subagente Web (`Gemini 4 Neon xhigh`)                       | `Backlog`          | —                                                    |
| **KAN-4** | [#5](https://github.com/JorgeJaceval/omnipdf/issues/5) | `test/kan-4-e2e-regression-adversarial` | Subagente QA (`Gemini 4 Neon xhigh`)                        | `Backlog`          | —                                                    |
| **KAN-5** | [#6](https://github.com/JorgeJaceval/omnipdf/issues/6) | `release/1.0.0`                         | Revisor Independiente + Coordinador (`Gemini 4 Neon xhigh`) | `Backlog`          | —                                                    |

## Matriz de cobertura funcional (fusión de los 5 repositorios)

| Capacidad                                                                                                                  | Inspiración           | Ticket              |
| -------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------- |
| Biblioteca permanente, colecciones, etiquetas, búsqueda FTS5                                                               | Zotero + Papermerge   | KAN-1, KAN-2, KAN-3 |
| Lector cómodo (Claro/Sepia/Oscuro/Invertido + Proteger imágenes), progreso guardado                                        | Zotero + PdfDing      | KAN-3               |
| Subrayado multicolor, notas adhesivas, áreas, dibujo libre, firmas, compartir enlace                                       | Zotero + PdfDing      | KAN-1, KAN-2, KAN-3 |
| Notas Markdown con enlaces bidireccionales `[[pdf:id#p=N]]`                                                                | SiYuan                | KAN-1, KAN-2, KAN-3 |
| Estudio visual de páginas (reordenar, rotar, borrar, extraer, dividir)                                                     | Papermerge            | KAN-1, KAN-2, KAN-3 |
| Workbench PDF (unir, marca de agua, numerar, firmar, censurar, comprimir, imágenes→PDF, OCR, diff, historial de versiones) | Stirling-PDF + PDF4QT | KAN-1, KAN-2, KAN-3 |

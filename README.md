# OmniPDF

Plataforma open-source todo-en-uno para **guardar, organizar, leer cómodamente, anotar, enlazar apuntes bidireccionales y manipular archivos PDF localmente** (o autoalojada con Docker), fusionando en una sola aplicación web/local lo mejor del ecosistema open-source de PDFs.

## Matriz de capacidades (fusión del ecosistema)

| Área                                | Inspiración           | Qué incluye OmniPDF v1.0.0                                                                                                                                                                                                                                            |
| ----------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Biblioteca y Archivo Documental** | Zotero + Papermerge   | Espacios de trabajo (_workspaces_), colecciones jerárquicas, etiquetas de color, favoritos, archivo y búsqueda _full-text_ SQLite FTS5 con _snippets_ resaltados.                                                                                                     |
| **Lector Cómodo y Progreso**        | Zotero + PdfDing      | Visor real `pdfjs-dist` sobre `<canvas>`, zoom y navegación de página persistidos automáticamente, y 4 temas de lectura (`Claro`, `Sepia`, `Oscuro`, `Invertido`) con filtro **Proteger imágenes**.                                                                   |
| **Anotaciones y Compartir**         | Zotero + PdfDing      | Subrayado multicolor, notas adhesivas, recuadros de área, dibujo a mano alzada, texto y firma; exportación a JSON/Markdown, quemado permanente al PDF, enlaces públicos revocables/expirables y código QR SVG generado localmente.                                    |
| **Notas Bidireccionales**           | SiYuan                | Editor Markdown en pantalla dividida junto al PDF con inserción de enlaces `[[pdf:<id>#p=<page>]]`, salto directo al documento/página, panel de _backlinks_ y renderizador React seguro sin `dangerouslySetInnerHTML`.                                                |
| **Estudio Visual de Páginas**       | Papermerge            | Miniaturas por página con reordenación, rotación (+90°), eliminación y extracción rápida por rangos creando versiones inmutables.                                                                                                                                     |
| **PDF Workbench & Versiones**       | Stirling-PDF + PDF4QT | Unir, dividir por rangos, marca de agua, numeración de páginas, firma visual, censura/redacción visual, compresión con métricas de ahorro, imágenes (PNG/JPEG) a PDF, OCR/extracción de texto, comparación visual (_diff_) e historial de versiones con restauración. |

## Arquitectura del monorepo

- `@omnipdf/shared` ([packages/shared](packages/shared)): contratos Zod v4, parseadores puros (`parsePageRange`, `parseBidirectionalLinks`, `sanitizeFtsQuery`) y constantes compartidas.
- `@omnipdf/pdf-engine` ([packages/pdf-engine](packages/pdf-engine)): motor PDF sobre `pdf-lib`, `pdfjs-dist`, `diff` y `tesseract.js` con validación estricta anti-políglotas/DoS.
- `@omnipdf/api` ([apps/api](apps/api)): API REST Express + `node:sqlite` (WAL + FTS5) + almacenamiento content-addressed `blobs/<sha256>.pdf` con _reference counting_ + OpenAPI 3.1 (`/api/openapi.json`).
- `@omnipdf/web` ([apps/web](apps/web)): SPA React 19 + Vite + Tailwind CSS v4 + vista pública `/share/:token`.

## Inicio rápido

### Requisitos

- **Node.js `>= 22.14.0`** (utiliza `node:sqlite` integrado sin compilación nativa) y **npm**.

### Ejecución local

```bash
npm ci
npm run build
npm run dev
```

- Frontend Vite en desarrollo: `http://127.0.0.1:5173`
- API Express + OpenAPI (`/api/openapi.json`): `http://127.0.0.1:4000`

En modo producción compilado (`node apps/api/dist/server.js` con `OMNIPDF_STATIC_DIR=./apps/web/dist`), el servidor sirve tanto la API como la interfaz web en el mismo puerto.

### Docker

```bash
docker compose up --build
```

Expone OmniPDF en `http://127.0.0.1:4000` persistiendo SQLite y blobs en el volumen `omnipdf_data` (`/data`).

### Variables de entorno (`.env.example`)

| Variable                  | Por defecto           | Descripción                                                                |
| ------------------------- | --------------------- | -------------------------------------------------------------------------- |
| `PORT`                    | `4000`                | Puerto HTTP del servidor API/Web                                           |
| `HOST`                    | `127.0.0.1`           | Interfaz de escucha (mantener local o detrás de reverse proxy autenticado) |
| `OMNIPDF_DATA_DIR`        | `./data`              | Directorio para `omnipdf.sqlite` y `blobs/`                                |
| `OMNIPDF_STATIC_DIR`      | —                     | Ruta al bundle compilado de `@omnipdf/web`                                 |
| `OMNIPDF_ALLOWED_ORIGINS` | `localhost:5173,4000` | Orígenes CORS permitidos separados por coma                                |

## Pirámide de pruebas (5 niveles + E2E)

```bash
npm run test:unit         # @omnipdf/shared y @omnipdf/pdf-engine
npm run test:component    # @omnipdf/web (Vitest + React Testing Library)
npm run test:integration  # @omnipdf/api (Supertest + SQLite FTS5 real)
npm run test:regression   # Invariantes de almacenamiento, ref-counting, FTS5 y backlinks
npm run test:adversarial  # Traversal, CRLF, XSS, SQLi/FTS5i, PDFs malformados, concurrencia y HTTP hardening
npm run test:e2e          # Playwright Chromium contra la aplicación compilada completa
npm run verify            # format:check + lint + typecheck + build + toda la pirámide
```

## Ingeniería, GitFlow y Kanban

- Flujo **GitFlow**: `main` (producción estable con tags `v*.*.*`), `develop` (integración), ramas `feature/*`, `test/*` y `release/1.0.0`.
- Tablero **Kanban** documentado en [docs/KANBAN.md](docs/KANBAN.md) y trazado en GitHub Issues (`#1`–`#6`) con commits convencionales (`Commitlint` + `Husky`), `ESLint 9`, `Prettier` y pipelines de **GitHub Actions** (`ci.yml`, `security.yml`, `release.yml`).
- Decisiones de arquitectura registradas en [docs/adr/](docs/adr).

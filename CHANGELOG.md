# Changelog

Todos los cambios relevantes de **OmniPDF** se documentan aquí siguiendo [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- El visor PDF dibuja cada página una sola vez, cancela renders y reintentos obsoletos, alinea anotaciones con la página ya dibujada y muestra carga/error fuera del filtro de tema.
- Con zoom mayor al ancho, la página conserva la proporción y el borde izquierdo sigue alcanzable. El Estudio de páginas respeta la rotación propia. En móvil hay barra inferior también en la vista pública, objetivos táctiles de 40 px y cabecera sin desborde desde 1024 px.
- Temas, zoom y tipografía viven en «Ajustes de lectura»; Escape cierra la capa superior aunque el foco esté en un input. El aviso flota sin mover el texto y el de éxito se oculta a los ~4 s.
- La barra del lector se compacta según su ancho real para no superponer controles, y las pestañas de la cabecera muestran su nombre siempre que el título conserve unos 160 px.

## [1.0.0] - 2026-12-14

### Added

- **Monorepo TypeScript completo (`@omnipdf/shared`, `@omnipdf/pdf-engine`, `@omnipdf/api`, `@omnipdf/web`):**
  - `@omnipdf/shared`: esquemas Zod v4, tipos de dominio, parseador de rangos de páginas (`parsePageRange`), parseador/formateador de enlaces bidireccionales (`[[pdf:<id>#p=<page>]]`) y sanitizador FTS5 (`sanitizeFtsQuery`).
  - `@omnipdf/pdf-engine`: motor sobre `pdf-lib`, `pdfjs-dist`, `diff` y `tesseract.js` con inspección, extracción de texto, unión, división/extracción, reordenación y rotación, borrado seguro, marca de agua, numeración, firma visual, redacción visual, quemado de anotaciones, compresión, imágenes a PDF, comparación línea a línea y OCR con `recognizer` inyectable.
  - `@omnipdf/api`: servidor Express con `node:sqlite` (WAL + llaves foráneas + tabla virtual FTS5 `documents_fts`), almacenamiento content-addressed por SHA-256 con _reference counting_, historial inmutable de versiones con restauración y reindexación FTS5, espacios de trabajo, colecciones, etiquetas, anotaciones (JSON/Markdown/burn), notas bidireccionales + _backlinks_, enlaces compartidos públicos revocables y documentación OpenAPI 3.1 (`/api/openapi.json`).
  - `@omnipdf/web`: aplicación React 19 + Tailwind CSS v4 + visor real `pdfjs-dist` que integra biblioteca, lector cómodo con 4 temas (`Claro`, `Sepia`, `Oscuro`, `Invertido`) + `Proteger imágenes` + progreso persistido, capa interactiva de anotaciones, notas Markdown bidireccionales en vista dividida sin `dangerouslySetInnerHTML`, estudio visual de páginas, workbench PDF completo con historial/diff y compartición con código QR SVG local + vista pública `/share/:token`.
- **Pirámide de verificación de 5 niveles + E2E (95 tests totales):**
  - Unit (`33`), Component (`16`), Integration (`19`), Regression (`7`), Adversarial (`17`) y Playwright Chromium E2E (`3`).
- **Ingeniería de software, GitFlow y CI/CD:**
  - Flujo GitFlow (`main`, `develop`, `feature/*`, `test/*`, `release/1.0.0`), tablero Kanban (`docs/KANBAN.md` + GitHub Issues `#1`–`#6`), Commitlint + Husky + `lint-staged`, ESLint 9, Prettier, Dockerfile multi-etapa y workflows de GitHub Actions (CI de 5 niveles, Auditoría de Seguridad y Release automático por tags SemVer).

### Security

- Endurecimiento HTTP completo: CSP estricto, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, lista blanca CORS configurable (`OMNIPDF_ALLOWED_ORIGINS`), _rate limiting_ dedicado en `/api/public/shares/*`, límites acotados en `images-to-pdf`, soporte `Content-Disposition` RFC 5987 y respuestas HTTP 400 uniformes ante cabeceras multipart malformadas.

# ADR-0001: Arquitectura Monorepo TypeScript, SQLite FTS5 y Almacenamiento por Hash

- **Estado:** Aceptado
- **Fecha:** 2026-12-13

## Contexto

OmniPDF unifica capacidades de gestión documental (Zotero, Papermerge), lectura y anotación (PdfDing, SiYuan) y manipulación binaria avanzada (Stirling-PDF, PDF4QT) en una sola aplicación instalable localmente en Windows/Linux/macOS y autoalojable vía Docker sin dependencias externas pagas.

## Decisión

1. **Monorepo TypeScript con npm workspaces:**
   - `@omnipdf/shared`: contratos Zod, tipos de dominio, parseadores puros (`[[pdf:id#p=N]]`, rangos de páginas).
   - `@omnipdf/pdf-engine`: motor PDF puro sobre `pdf-lib`, `pdfjs-dist`, `diff` y `tesseract.js`.
   - `@omnipdf/api`: servidor Express + SQLite nativo (`node:sqlite`, WAL + FTS5) + almacenamiento content-addressed (`blobs/<sha256>.pdf`) + snapshots de versión.
   - `@omnipdf/web`: SPA React 19 + Vite + Tailwind CSS v4 + visor real `pdfjs-dist`.
2. **Almacenamiento por hash SHA-256:** evita _path traversal_, deduplica binarios idénticos y permite historial de versiones instantáneo con restauración segura.
3. **Cero compilación nativa:** usar `node:sqlite` integrado en Node 22+ elimina fallos de `node-gyp` en Windows y acelera los runners de GitHub Actions.

## Consecuencias

- Un solo `npm install && npm run build` compila todo el sistema.
- En producción o Docker, `@omnipdf/api` sirve también los archivos estáticos de `@omnipdf/web` en el mismo puerto.

# ADR-0002: Pirámide de Pruebas de 5 Niveles

- **Estado:** Aceptado
- **Fecha:** 2026-12-13

## Decisión

Todo cambio integrado en `develop` o `main` debe superar cinco niveles diferenciados en CI:

1. **Pruebas Unitarias (`npm run test:unit`):** invariantes puros de `@omnipdf/shared` y operaciones binarias reales de `@omnipdf/pdf-engine`.
2. **Pruebas de Componentes (`npm run test:component`):** Vitest + React Testing Library sobre componentes interactivos de `@omnipdf/web`.
3. **Pruebas de Integración (`npm run test:integration`):** Supertest contra la app Express real, SQLite FTS5 real y sistema de archivos temporal.
4. **Pruebas de Regresión (`npm run test:regression`):** casos cerrados que protegen invariantes críticos (borrado en cascada sin dañar blobs compartidos, restauración de versiones + reindexación FTS5, anotaciones quemadas, enlaces bidireccionales).
5. **Pruebas Adversarias (`npm run test:adversarial`) y E2E (`npm run test:e2e`):** vectores de seguridad (_path traversal_, XSS, SQLi/FTS5i, PDFs corruptos/políglotas, rangos fuera de límite, concurrencia) más recorridos completos en Playwright Chromium contra la aplicación compilada.

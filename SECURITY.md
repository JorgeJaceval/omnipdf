# Política de Seguridad — OmniPDF

## Modelo de despliegue y amenazas cubierto

OmniPDF está diseñado como una **plataforma local / autoalojada de un único inquilino (single-tenant)** orientada a ejecutarse en `127.0.0.1` o detrás de un perímetro privado controlado. La aplicación no incluye autenticación multiusuario integrada; si decides exponerla fuera de `localhost`, debes proteger el acceso mediante un _reverse proxy_ con autenticación, túnel privado o VPN (y configurar `OMNIPDF_ALLOWED_ORIGINS`).

Sus defensas de seguridad integradas incluyen:

1. **Validación estricta de binarios PDF e imágenes:** verificación de cabecera `%PDF-` en el byte 0 y marcador `%%EOF`, rechazo de archivos políglotas/corruptos/truncados, límites de páginas (`MAX_PAGES_LIMIT = 5000`) y tamaño (`50 MB` por PDF; hasta `20` imágenes de `10 MB` con tope global de `50 MB` en `images-to-pdf`).
2. **Almacenamiento confinado por hash (content-addressed):** los binarios se almacenan únicamente como `blobs/<sha256>.pdf` con verificación de ruta resuelta y _reference counting_ en borrados; el nombre original nunca forma rutas en disco, eliminando _path traversal_.
3. **Consultas parametrizadas + sanitización FTS5:** todas las consultas en `node:sqlite` usan _prepared statements_, y las búsquedas FTS5 pasan por `sanitizeFtsQuery()` evitando operadores o inyección de sintaxis.
4. **Endurecimiento HTTP y prevención de XSS:**
   - Content Security Policy (CSP) estricto (`default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, ocultación de `X-Powered-By` y lista blanca CORS explícita.
   - El frontend (`@omnipdf/web`) no utiliza `dangerouslySetInnerHTML`; `SafeMarkdown` valida enlaces externos exclusivamente a `http:` / `https:`.
   - `Content-Disposition` sanitiza secuencias de control/CRLF e incluye soporte `filename*` RFC 5987 para nombres Unicode.
5. **Control y limitación de enlaces compartidos:** tokens criptográficos (`crypto.randomBytes(24)`), expiración verificada (`410 Gone`), revocación inmediata, banderas de descarga/anotación y _rate-limit_ dedicado para `/api/public/shares/*`.
6. **Nota sobre redacción:** la herramienta `redact` aplica un rectángulo opaco visual sobre el PDF (útil para presentación visual), pero no purga criptográficamente objetos de texto previos del _content stream_.
7. **Pruebas adversarias continuas:** `npm run test:adversarial` se ejecuta en cada PR y de forma semanal programada en GitHub Actions.

## Reporte de vulnerabilidades

Si detectas una vulnerabilidad, abre un reporte privado de seguridad en GitHub Security Advisories para `JorgeJaceval/omnipdf` o describe el vector sin publicar exploits en producción.

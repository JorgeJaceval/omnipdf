# Política de Seguridad — OmniPDF

## Modelo de amenazas cubierto

OmniPDF procesa archivos PDF binarios no confiables y contenido Markdown generado por usuarios. Sus defensas clave incluyen:

1. **Validación estricta de binarios PDF:** verificación de cabecera `%PDF-`, límite configurable de tamaño (`OMNIPDF_MAX_UPLOAD_MB`), límite de páginas y captura de PDFs corruptos, truncados o políglotas.
2. **Almacenamiento confinado por hash (content-addressed):** los archivos se guardan como `blobs/<sha256>.pdf` sin usar jamás el nombre original del archivo en rutas del sistema de archivos, eliminando _path traversal_ y colisiones.
3. **Consultas parametrizadas + sanitización FTS5:** todas las consultas SQL usan _prepared statements_ en `node:sqlite`, y las consultas FTS5 escapan operadores peligrosos.
4. **Prevención de XSS:** los visores de notas Markdown y anotaciones no inyectan HTML sin sanitizar ni URLs `javascript:`; Express aplica cabeceras seguras vía `helmet`.
5. **Control de enlaces compartidos:** tokens criptográficos (`crypto.randomBytes(24)`), expiración verificada y revocación inmediata.
6. **Pruebas adversarias continuas:** `npm run test:adversarial` se ejecuta en cada PR y en la auditoría programada de GitHub Actions.

## Reporte de vulnerabilidades

Si detectas una vulnerabilidad, abre un reporte privado de seguridad en GitHub Security Advisories para `JorgeJaceval/omnipdf` o describe el vector sin publicar exploits en producción.

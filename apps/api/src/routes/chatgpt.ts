import { Router } from 'express';
import { ChatGptUploadSchema } from '@omnipdf/shared';
import { asyncHandler, parseSchema } from '../errors.js';
import { buildChatGptOpenApiSpec } from '../openapi.js';
import {
  requireChatGptAuth,
  resolveChatGptToken,
  resolvePublicOrigin,
} from '../services/chatgptAuth.js';
import { ingestFromChatGptPayload } from '../services/chatgptUpload.js';
import type { AppContext } from '../services/documents.js';

export function createChatGptRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/chatgpt/status', (req, res) => {
    const origin = resolvePublicOrigin(req);
    res.json({
      enabled: true,
      authRequired: Boolean(resolveChatGptToken()),
      openApiUrl: `${origin}/api/chatgpt/openapi.json`,
      uploadUrl: `${origin}/api/chatgpt/upload`,
      mcpUrl: `${origin}/mcp`,
      privacyUrl: `${origin}/api/chatgpt/privacy`,
    });
  });

  router.get('/chatgpt/privacy', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(`<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>OmniPDF — Política de Privacidad para Conector ChatGPT</title>
  </head>
  <body>
    <h1>OmniPDF — Política de Privacidad</h1>
    <p>
      OmniPDF funciona como biblioteca PDF personal autoalojada. Los archivos PDF, URLs y textos
      enviados desde ChatGPT se almacenan únicamente dentro de esta instancia de OmniPDF y su
      base de datos SQLite configurada, sin compartirse con terceros ni utilizarse para entrenamiento.
    </p>
  </body>
</html>`);
  });

  router.get('/chatgpt/openapi.json', (req, res) => {
    const origin = resolvePublicOrigin(req);
    const spec = buildChatGptOpenApiSpec(origin, {
      requireAuth: Boolean(resolveChatGptToken()),
    });
    res.json(spec);
  });

  router.post(
    '/chatgpt/upload',
    requireChatGptAuth,
    asyncHandler(async (req, res) => {
      const input = parseSchema(ChatGptUploadSchema, req.body);
      const origin = resolvePublicOrigin(req);
      const result = await ingestFromChatGptPayload(ctx, input, origin);
      res.status(201).json(result);
    }),
  );

  return router;
}

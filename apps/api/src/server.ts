import path from 'node:path';
import { closeApp, createApp } from './app.js';

const PORT = Number(process.env.PORT ?? 4000);
const HOST = process.env.HOST ?? (process.env.WEBSITE_SITE_NAME ? '0.0.0.0' : '127.0.0.1');
const DATA_DIR = process.env.OMNIPDF_DATA_DIR;
const STATIC_DIR =
  process.env.OMNIPDF_STATIC_DIR ??
  (process.env.WEBSITE_SITE_NAME ? path.resolve(import.meta.dirname, '../../web/dist') : undefined);

const app = createApp({
  ...(DATA_DIR !== undefined ? { dataDir: DATA_DIR } : {}),
  ...(STATIC_DIR !== undefined ? { staticDir: STATIC_DIR } : {}),
});

const server = app.listen(PORT, HOST, () => {
  console.info(`[OmniPDF API] listening on http://${HOST}:${PORT}`);
});

function shutdown(signal: string): void {
  console.info(`[OmniPDF API] received ${signal}, shutting down...`);
  server.close(() => {
    closeApp(app);
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

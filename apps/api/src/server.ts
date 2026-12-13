import { createApp } from './app.js';

const PORT = Number(process.env.PORT ?? 4000);
const HOST = process.env.HOST ?? '127.0.0.1';
const STATIC_DIR = process.env.OMNIPDF_STATIC_DIR;

const app = createApp({ staticDir: STATIC_DIR });

app.listen(PORT, HOST, () => {
  console.info(`[OmniPDF API] listening on http://${HOST}:${PORT}`);
});

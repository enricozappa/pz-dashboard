import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { fileURLToPath } from 'node:url';
import type { Dashboard } from '@pz/shared';

export function createApp(read: () => Dashboard | undefined) {
  const app = express();
  app.use(helmet({ contentSecurityPolicy: { directives: { scriptSrc: ["'self'"], styleSrc: ["'self'"] } } }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  }, rateLimit({
    windowMs: 60_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { error: 'Too many requests.' }
  }));
  app.get('/api/v1/health', (_req, res) => { res.json({ status: 'ok' }); });
  app.get('/api/v1/dashboard', (_req, res) => {
    const snapshot = read();
    if (snapshot) res.json(snapshot);
    else res.status(503).json({ error: 'Dashboard observations are unavailable.' });
  });
  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Unknown endpoint.' }); });
  app.use(express.static(fileURLToPath(new URL('../../client/dist/', import.meta.url))));
  app.use((_req, res) => { res.status(404).send('Not found.'); });
  const onError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(500).json({ error: 'Request unavailable.' });
  };
  app.use(onError);
  return app;
}

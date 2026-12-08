import express, { type ErrorRequestHandler, type Response } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { fileURLToPath } from 'node:url';
import { backendRefreshHeader, browserRefreshHeader, type Dashboard } from '@pz/shared';

export function createApp(read: () => Dashboard | undefined, browserRefreshSeconds: number, backendRefreshSeconds: number) {
  const app = express();
  const viewers = new Set<Response>();
  let onViewerChange: ((watching: boolean) => void) | undefined;
  let nextTick = 0;
  let syncing = false;
  function sendSchedule(res: Response) {
    const remainingMs = Math.max(0, nextTick - Date.now());
    res.write(`event: schedule\ndata: ${JSON.stringify({ remainingMs, syncing })}\n\n`);
  }
  app.use(helmet({ contentSecurityPolicy: { directives: {
    scriptSrc: ["'self'", 'https://static.cloudflareinsights.com/beacon.min.js'],
    connectSrc: ["'self'", 'https://cloudflareinsights.com'],
    styleSrc: ["'self'"]
  } } }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  }, rateLimit({
    windowMs: 60_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { error: 'Too many requests.' }
  }));
  app.get('/api/v1/health', (_req, res) => { res.json({ status: 'ok' }); });
  app.head('/api/v1/dashboard/watch', (_req, res) => { res.status(200).end(); });
  app.get('/api/v1/dashboard/watch', (req, res) => {
    if (req.get('Accept') !== 'text/event-stream') {
      res.sendStatus(406);
      return;
    }
    res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
    res.write(': watching\n\n');
    viewers.add(res);
    if (viewers.size === 1) onViewerChange?.(true);
    if (nextTick) sendSchedule(res);
    // SSE comments keep idle proxies from closing a visible tab's connection.
    const heartbeat = setInterval(() => res.write(': watching\n\n'), 25_000);
    res.once('close', () => {
      clearInterval(heartbeat);
      viewers.delete(res);
      if (viewers.size === 0) onViewerChange?.(false);
    });
  });
  app.get('/api/v1/dashboard', (_req, res) => {
    res.set(browserRefreshHeader, String(browserRefreshSeconds));
    res.set(backendRefreshHeader, String(backendRefreshSeconds));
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
  return {
    app,
    watchViewers(listener: (watching: boolean) => void) {
      onViewerChange = listener;
      listener(viewers.size > 0);
      return () => { onViewerChange = undefined; };
    },
    publishSchedule(deadline: number, inProgress: boolean) {
      nextTick = deadline;
      syncing = inProgress;
      for (const viewer of viewers) sendSchedule(viewer);
    },
    hasViewers: () => viewers.size > 0,
    closeViewers() {
      for (const viewer of viewers) viewer.end();
    }
  };
}

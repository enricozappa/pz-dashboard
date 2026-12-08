import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { z } from 'zod';
import { defaultBrowserRefreshSeconds, refreshSecondsSchema, type Dashboard } from '@pz/shared';

export function loadProjectEnv() {
  const file = new URL('../../../../.env', import.meta.url);
  if (existsSync(file)) loadEnvFile(file);
  return process.env;
}

export function readRefreshSettings(env: NodeJS.ProcessEnv, mode: Dashboard['mode']) {
  return z.object({
    BROWSER_REFRESH_SECONDS: refreshSecondsSchema.default(mode === 'mock' ? defaultBrowserRefreshSeconds : 30),
    BACKEND_REFRESH_SECONDS: refreshSecondsSchema.default(mode === 'mock' ? 10 : 60),
    IDLE_REFRESH_SECONDS: refreshSecondsSchema.default(300)
  }).parse(env);
}

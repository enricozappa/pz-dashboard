import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { z } from 'zod';
import { defaultBrowserRefreshSeconds, refreshSecondsSchema } from '@pz/shared';

export function loadProjectEnv() {
  const file = new URL('../../../../.env', import.meta.url);
  if (existsSync(file)) loadEnvFile(file);
  return process.env;
}

export const refreshSettingsSchema = z.object({
  BROWSER_REFRESH_SECONDS: refreshSecondsSchema.default(defaultBrowserRefreshSeconds),
  BACKEND_REFRESH_SECONDS: refreshSecondsSchema.default(60)
});

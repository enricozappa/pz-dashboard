import type { AccessOptions } from 'basic-ftp';
import { loadProjectEnv } from './env.ts';

export function ftpsOptions(env = loadProjectEnv()): AccessOptions {
  function required(name: string) {
    const value = env[name];
    if (!value || /[\r\n\0]/.test(value)) throw new Error('Invalid FTPS configuration');
    return value;
  }
  const host = required('FTPS_HOST');
  const port = Number(required('FTPS_PORT'));
  const mode = required('FTPS_TLS_MODE');
  if ((mode !== 'explicit' && mode !== 'none') || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid FTPS configuration');
  }
  const connection = { host, port, user: required('FTPS_USER'), password: required('FTPS_PASSWORD') };
  if (mode === 'none') return { ...connection, secure: false };
  return { ...connection, secure: true, secureOptions: { servername: host, rejectUnauthorized: true } };
}

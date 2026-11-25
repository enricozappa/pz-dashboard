export function logEvent(message: string, level: 'info' | 'warn' = 'info') {
  console[level](`${new Date().toISOString()} ${message}`);
}

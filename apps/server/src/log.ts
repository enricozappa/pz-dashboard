export function logEvent(message: string, level: 'info' | 'warn' = 'info') {
  if (process.stdout.isTTY) {
    process.stdout.clearLine(0);
    process.stdout.cursorTo(0);
  }
  console[level](`${new Date().toISOString()} ${message}`);
}

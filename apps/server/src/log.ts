import { styleText } from 'node:util';

export function logEvent(message: string, level: 'info' | 'warn' | 'error' = 'info', color?: 'green' | 'yellow') {
  if (process.stdout.isTTY) {
    process.stdout.clearLine(0);
    process.stdout.cursorTo(0);
  }
  const style = level === 'error' ? 'red' : color;
  const stream = level === 'info' ? process.stdout : process.stderr;
  const text = style ? styleText(style, message, { stream }) : message;
  console[level](`${new Date().toISOString()} ${text}`);
}

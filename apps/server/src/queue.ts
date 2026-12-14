import { randomUUID } from 'node:crypto';
import { logEvent } from './log.ts';
import type { Sources } from './sources.ts';

const commands = ['sessions', 'status', 'playerstats'] as const;
export const jsonApiDirectory = 'mod_storage/jsonapi';
const queuePath = `${jsonApiDirectory}/jsonapi-queue.json`;

export interface QueueFiles {
  read(path: string, limit?: number): Promise<string>;
  upload(path: string, text: string): Promise<void>;
  remove(path: string): Promise<void>;
}

// Keep IDs across cycles. The dispatcher clears its queue before running handlers.
export function createBatchReader() {
  const pending = new Map<string, typeof commands[number]>();
  let pendingRestartThreshold = 0;

  async function collect(files: QueueFiles, result?: Sources) {
    for (const [id, command] of pending) {
      const path = `${jsonApiDirectory}/jsonapi-resp-${id}.json`;
      try {
        const response: unknown = JSON.parse(await files.read(path));
        if (result) result[command] = response;
        await files.remove(path);
        pending.delete(id);
      } catch {
        // Missing, incomplete or unremoved files stay pending for a later poll.
      }
    }
  }

  return async (files: QueueFiles, result: Sources) => {
    if (pending.size) await collect(files); // Discard late data from older cycles.
    if (pending.size && (result.restartMs === undefined || result.restartMs <= pendingRestartThreshold)) {
      logEvent('FTP batch skipped. Previous responses are still unresolved.', 'warn');
      return;
    }
    if ((await files.read(queuePath, 4096)).trim() !== '[]') {
      logEvent('FTP batch skipped. The mod queue is not idle.', 'warn');
      return;
    }
    if (pending.size) {
      logEvent(`Game server restarted. Resuming FTP batches. Unresolved requests from the previous startup: ${pending.size}.`);
      pending.clear();
    }
    const batch = commands.map(path => ({
      id: randomUUID(), path, ...(path === 'playerstats' && { username: 'all' })
    }));
    // A failed transfer may already have reached the dispatcher.
    // Without a ready marker, only a startup later than submission proves a restart.
    pendingRestartThreshold = result.restartMs ?? Date.now();
    for (const request of batch) pending.set(request.id, request.path);
    logEvent(`Sending FTP batch (${commands.join(', ')}).`);
    await files.upload(queuePath, JSON.stringify(batch));
    const deadline = Date.now() + 30_000;
    while (pending.size && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, Math.min(2000, deadline - Date.now())));
      await collect(files, result);
    }
    if (pending.size) logEvent(`FTP polling ended with ${pending.size} of ${batch.length} requests unresolved.`, 'error');
  };
}

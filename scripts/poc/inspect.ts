import { iniList } from '../../apps/server/src/config/ini.ts';

export type Source = 'ini' | 'startup' | 'world';

export function inspect(source: Source, input: string) {
  if (source === 'ini') {
    return {
      configuredMods: iniList(input, 'Mods')?.length ?? null,
      workshopItems: iniList(input, 'WorkshopItems')?.length ?? null
    };
  }
  const value: unknown = JSON.parse(input);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected JSON object');
  return { jsonObject: true };
}

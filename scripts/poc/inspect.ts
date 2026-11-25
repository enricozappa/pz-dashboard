export type Source = 'ini' | 'startup' | 'world';

export function inspect(source: Source, input: string) {
  if (source === 'ini') {
    const counts = new Map<string, number>();
    for (const line of input.split(/\r?\n/)) {
      const entry = /^\s*(Mods|WorkshopItems)\s*=(.*)$/.exec(line);
      if (!entry) continue;
      if (counts.has(entry[1])) throw new Error('Ambiguous repeated setting');
      counts.set(entry[1], entry[2].split(';').filter(id => id.trim()).length);
    }
    return { configuredMods: counts.get('Mods') ?? null, workshopItems: counts.get('WorkshopItems') ?? null };
  }
  const value: unknown = JSON.parse(input);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected JSON object');
  return { jsonObject: true };
}

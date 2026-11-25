export function iniList(input: string, key: 'Mods' | 'WorkshopItems') {
  let values: string[] | undefined;
  for (const line of input.split(/\r?\n/)) {
    const entry = /^\s*(Mods|WorkshopItems)\s*=(.*)$/.exec(line);
    if (entry?.[1] !== key) continue;
    if (values) throw new Error('Ambiguous repeated setting');
    values = entry[2].split(';').map(value => value.trim()).filter(Boolean);
  }
  return values;
}

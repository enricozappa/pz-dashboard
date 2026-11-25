import assert from 'node:assert/strict';
import test from 'node:test';
import { inspect } from './inspect.ts';

test('counts independent lists and omits private settings', () => {
  assert.deepEqual(inspect('ini', 'Password=private\r\nMods=A;B;\r\nWorkshopItems=1'), { configuredMods: 2, workshopItems: 1 });
  assert.deepEqual(inspect('ini', 'Mods='), { configuredMods: 0, workshopItems: null });
  assert.throws(() => inspect('ini', 'Mods=A\nMods=B'));
});

test('rejects incomplete JSON and non-object roots, emits no source values', () => {
  for (const input of ['{', '[]', 'null']) assert.throws(() => inspect('startup', input));
  assert.deepEqual(inspect('world', '{"private":"example"}'), { jsonObject: true });
});

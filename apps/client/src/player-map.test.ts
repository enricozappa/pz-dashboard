import { expect, test } from 'vitest';
import { projectSquareCenter } from './player-map.tsx';

test('centers the observed Oak St square and keeps the game axes aligned across a cell edge', () => {
  expect(projectSquareCenter(10961, 6684)).toEqual({ u: 4277, v: 8823 });
  expect(projectSquareCenter(299, 299)).toEqual({ u: 0, v: 299.5 });
  expect(projectSquareCenter(300, 299)).toEqual({ u: 1, v: 300 });
  expect(projectSquareCenter(299, 300)).toEqual({ u: -1, v: 300 });
});

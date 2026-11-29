import { expect, test } from 'vitest';
import { projectSquareCenter } from './player-map.tsx';
import { moveCamera } from './map-navigation.ts';

test('centers the observed Oak St square and keeps the game axes aligned across a cell edge', () => {
  expect(projectSquareCenter(10961, 6684)).toEqual({ u: 4277, v: 8823 });
  expect(projectSquareCenter(299, 299)).toEqual({ u: 0, v: 299.5 });
  expect(projectSquareCenter(300, 299)).toEqual({ u: 1, v: 300 });
  expect(projectSquareCenter(299, 300)).toEqual({ u: -1, v: 300 });
});

test('moves the grabbed map square to the new pinch midpoint while zooming', () => {
  const start = { u: 4277, v: 8823, width: 240 };
  const from = { x: 0.25, y: -0.125 };
  const to = { x: 0.125, y: 0 };
  const view = moveCamera(start, from, to, 0.5, 40000);
  expect(view.width).toBe(120);
  expect(view.u + to.x * view.width).toBe(start.u + from.x * start.width);
  expect(view.v + to.y * view.width).toBe(start.v + from.y * start.width);
});

test.each([[0.01, 32], [500, 40000]])('keeps the wheel anchor fixed at the zoom limit (%s)', (scale, width) => {
  const start = { u: 100, v: 200, width: 240 };
  const anchor = { x: -0.25, y: 0.125 };
  const view = moveCamera(start, anchor, anchor, scale, 40000);
  expect(view.width).toBe(width);
  expect(view.u + anchor.x * width).toBe(40);
  expect(view.v + anchor.y * width).toBe(230);
});

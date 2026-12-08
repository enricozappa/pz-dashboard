import { expect, test } from 'vitest';
import { projectSquareCenter } from './player-map.tsx';
import { moveCamera } from './map-navigation.ts';
import { layoutTownLabels } from './town-labels.tsx';

test('keeps labels readable while panning and zooming around a town annotation', () => {
  const westPoint = { name: 'West Point', u: 4790, v: 9259, scale: 4.5 };
  const overview = layoutTownLabels([westPoint], { u: 4790, v: 9259, width: 1000 }, { width: 400, height: 200 })[0];
  expect(overview.town).toMatchObject({ x: 200, y: 100 });
  const closer = layoutTownLabels([westPoint], { u: 4765, v: 9259, width: 250 }, { width: 400, height: 200 })[0];
  const portrait = layoutTownLabels([westPoint], { u: 4790, v: 9009, width: 1000 }, { width: 400, height: 500 })[0];
  expect(portrait.town).toMatchObject({ x: 200, y: 350 });
  expect(closer.town).toMatchObject({ x: 240, y: 100 });
  expect(closer.label?.fontSize).toBe(12);
  expect(closer.label?.textWidth).toBe(overview.label?.textWidth);
  const withPlayer = layoutTownLabels([westPoint], { u: 4790, v: 9259, width: 1000 }, { width: 400, height: 200 }, [
    { u: 4790, v: 9227 }
  ], 14)[0];
  expect(withPlayer.town).toEqual(overview.town);
  expect(withPlayer.label!.dy).toBeGreaterThan(0);
  expect(layoutTownLabels([westPoint], { u: 0, v: 0, width: 250 }, { width: 400, height: 200 })).toEqual([]);
});

test('fits nearby town names around their fixed dots and within a narrow viewport', () => {
  const towns = [
    { name: 'Rosewood', u: 0, v: 0, scale: 4.5 },
    { name: 'March Ridge', u: 3, v: 0, scale: 4.5 }
  ];
  const [a, b] = layoutTownLabels(towns, { u: 0, v: 0, width: 300 }, { width: 300, height: 150 });
  expect(a.label).toBeTruthy();
  expect(b.label).toBeTruthy();
  const boxA = a.label!, boxB = b.label!;
  expect(Math.abs(a.town.y + boxA.dy - b.town.y - boxB.dy)).toBeGreaterThanOrEqual(boxA.fontSize);
  const edge = layoutTownLabels([towns[0]], { u: 150, v: 75, width: 300 }, { width: 300, height: 150 })[0];
  expect(edge.town).toMatchObject({ x: 0, y: 0 });
  expect(edge.label!.dx).toBeGreaterThan(edge.label!.textWidth / 2);
  expect(edge.label!.dy).toBeGreaterThan(edge.label!.fontSize / 2);
});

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

// Offline converter for the inspected worldmap.xml 1.0 Polygon format.
// Run from the repository root with local copies of worldmap.xml and streets.xml.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [sourceDirectory, destination] = process.argv.slice(2);
if (!sourceDirectory) throw new Error('Usage: tsx scripts/poc/map-geometry.ts <map-directory> [output.json]');
const world = readFileSync(join(sourceDirectory, 'worldmap.xml'), 'utf8');
const streets = readFileSync(join(sourceDirectory, 'streets.xml'), 'utf8');
if (!world.includes('<world version="1.0">') || !streets.includes('<streets version="1">')) {
  throw new Error('Unknown map format');
}

type Point = [number, number];
type Polygon = Point[][];
const cellSize = 300;
const roadPolygons = new Map<string, Polygon[]>();
const layers = ['water', 'highway', 'railway', 'building'] as const;

function points(xml: string): Point[] {
  return Array.from(xml.matchAll(/<point x="(-?[\d.]+)" y="(-?[\d.]+)"\s*\/>/g),
    ([, x, y]) => [Number(x), Number(y)]);
}

const cells = Array.from(world.matchAll(/<cell x="(-?\d+)" y="(-?\d+)">([\s\S]*?)<\/cell>/g),
  ([, cx, cy, content]) => {
    const paths = { water: [] as string[], highway: [] as string[], railway: [] as string[], building: [] as string[] };
    const roads: Polygon[] = [];
    for (const [, feature] of content.matchAll(/<feature>([\s\S]*?)<\/feature>/g)) {
      const layer = layers.find(kind => feature.includes('<property name="' + kind + '"'));
      if (!layer || !feature.includes('<geometry type="Polygon">')) continue;
      const rings = Array.from(feature.matchAll(/<coordinates>([\s\S]*?)<\/coordinates>/g),
        ([, coordinates]) => points(coordinates)).filter(ring => ring.length >= 3);
      if (!rings.length) continue;
      paths[layer].push(rings.map(ring => 'M' + ring.map(point => point.join(',')).join(' ') + 'Z').join(''));
      if (layer === 'highway') roads.push(rings);
    }
    roadPolygons.set(cx + ',' + cy, roads);
    return { x: Number(cx) * cellSize, y: Number(cy) * cellSize, ...paths };
  });

function contains(ring: Point[], x: number, y: number) {
  let inside = false;
  let [ax, ay] = ring[ring.length - 1];
  for (const [bx, by] of ring) {
    if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
    [ax, ay] = [bx, by];
  }
  return inside;
}

function onRoad(x: number, y: number, size: number) {
  const cx = Math.floor(x / size);
  const cy = Math.floor(y / size);
  const roads = roadPolygons.get(cx + ',' + cy) ?? [];
  return roads.some(rings => rings.filter(ring => contains(ring, x - cx * size, y - cy * size)).length % 2 === 1);
}

const samples: Point[] = [];
for (const [, street] of streets.matchAll(/<street\s[^>]*>([\s\S]*?)<\/street>/g)) {
  const [a, b] = points(street);
  if (!a || !b) throw new Error('Incomplete street segment');
  samples.push([Math.floor((a[0] + b[0]) / 2) + 0.5, Math.floor((a[1] + b[1]) / 2) + 0.5]);
}
if (!cells.length || !samples.length) throw new Error('No registration data found');
for (const size of [cellSize, 256]) {
  const matches = samples.filter(([x, y]) => onRoad(x, y, size)).length;
  console.log(`${size} squares/cell: ${matches} of ${samples.length} street samples inside road polygons`);
}
if (destination) writeFileSync(destination, JSON.stringify({ cellSize, cells }) + '\n');

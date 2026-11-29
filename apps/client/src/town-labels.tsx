import { useLayoutEffect, useRef, useState } from 'react';
import type { MapCamera } from './map-navigation.ts';

type Position = { u: number; v: number };
type Town = Position & { name: string; scale: number };
type Box = { x: number; y: number; halfWidth: number; halfHeight: number };
const directions = [[0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1]];

// Lay out text in screen pixels; its dot always stays at the game's annotation anchor.
export function layoutTownLabels(towns: Town[], view: MapCamera, width: number, players: Position[] = []) {
  const height = width / 2;
  const pixelsPerUnit = width / view.width;
  function screenPoint({ u, v }: Position) {
    return { x: width / 2 + (u - view.u) * pixelsPerUnit, y: height / 2 + (v - view.v) * pixelsPerUnit };
  }
  const visible = towns.map(town => ({ ...town, ...screenPoint(town) }))
    .filter(p => p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height);
  const occupied: Box[] = visible.map(({ x, y }) => ({ x, y, halfWidth: 2, halfHeight: 2 }));
  const pinRadius = width * 0.015 + 1; // Includes the selected player's focus ring.
  for (const player of players) occupied.push({ ...screenPoint(player), halfWidth: pinRadius, halfHeight: pinRadius });
  return visible.map(town => {
    const fontSize = town.scale >= 8 ? 14 : 12;
    const textWidth = town.name.length * fontSize * 0.6;
    const halfWidth = textWidth / 2 + 3;
    const halfHeight = fontSize / 2 + 3;
    for (const gap of [4, 16]) {
      for (const [horizontal, vertical] of directions) {
        const dx = horizontal * (halfWidth + gap);
        const dy = vertical * (halfHeight + gap);
        const x = town.x + dx;
        const y = town.y + dy;
        if (x < halfWidth || x > width - halfWidth || y < halfHeight || y > height - halfHeight) continue;
        if (occupied.some(box => Math.abs(x - box.x) < halfWidth + box.halfWidth &&
          Math.abs(y - box.y) < halfHeight + box.halfHeight)) continue;
        occupied.push({ x, y, halfWidth, halfHeight });
        return { town, label: { dx, dy, fontSize, textWidth, lineX: horizontal * gap, lineY: vertical * gap } };
      }
    }
    return { town, label: null };
  });
}

export function TownLabels({ towns, view, players }: { towns: Town[]; view: MapCamera; players: Position[] }) {
  const layer = useRef<SVGGElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const svg = layer.current?.ownerSVGElement;
    if (!svg) return;
    setWidth(svg.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  return <g ref={layer} className="map-towns" role="group" aria-label="Cities and towns">
    {width > 0 && layoutTownLabels(towns, view, width, players).map(({ town, label }) =>
      <g key={town.name} transform={`translate(${town.u} ${town.v}) scale(${view.width / width})`}>
        {label && <line x2={label.lineX} y2={label.lineY}/>}
        <circle r="2"/>
        {label && <text x={label.dx} y={label.dy} textAnchor="middle" dominantBaseline="central"
          fontSize={label.fontSize} textLength={label.textWidth} lengthAdjust="spacingAndGlyphs">{town.name}</text>}
      </g>)}
  </g>;
}

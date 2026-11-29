import { memo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import type { Dashboard } from '@pz/shared';
import geometryUrl from '../knox-country.json?url';
import { minViewWidth, moveCamera, useMapGestures, type MapCamera } from './map-navigation.ts';

const paths = z.array(z.string());
const geometrySchema = z.object({
  cellSize: z.literal(300),
  cells: z.array(z.object({
    x: z.int(), y: z.int(), water: paths, highway: paths, railway: paths, building: paths
  })).min(1)
});
type Geometry = z.infer<typeof geometrySchema>;
const layers = ['water', 'highway', 'railway', 'building'] as const;
const center = { x: 0, y: 0 };

function project(x: number, y: number) {
  return { u: x - y, v: (x + y) / 2 };
}

export function projectSquareCenter(x: number, y: number) {
  return project(x + 0.5, y + 0.5);
}

function worldView({ cells, cellSize }: Geometry) {
  const origins = cells.map(cell => project(cell.x, cell.y));
  const left = Math.min(...origins.map(p => p.u)) - cellSize;
  const right = Math.max(...origins.map(p => p.u)) + cellSize;
  const top = Math.min(...origins.map(p => p.v));
  const bottom = Math.max(...origins.map(p => p.v)) + cellSize;
  return { u: (left + right) / 2, v: (top + bottom) / 2, width: Math.max(right - left, (bottom - top) * 2) * 1.04 };
}

async function loadGeometry({ signal }: { signal: AbortSignal }) {
  const response = await fetch(geometryUrl, { signal });
  if (!response.ok) throw new Error('Map unavailable');
  const geometry = geometrySchema.parse(await response.json());
  return { geometry, world: worldView(geometry) };
}

// A camera move only changes the SVG viewBox and which cells are visible.
const MapCell = memo(function MapCell({ cell }: { cell: Geometry['cells'][number] }) {
  const origin = project(cell.x, cell.y);
  return <g transform={`matrix(1 .5 -1 .5 ${origin.u} ${origin.v})`} fillRule="evenodd">
    {layers.map(layer => <g key={layer} className={'map-' + layer}>
      {cell[layer].map((d, index) => <path key={index} d={d}/>)}
    </g>)}
  </g>;
});

function MapView({ players, stale }: { players: Dashboard['players']; stale: boolean }) {
  const map = useQuery({ queryKey: ['knox-country-map', geometryUrl], queryFn: loadGeometry, staleTime: Infinity, retry: false });
  const [selection, setSelection] = useState<string | null>(null);
  const [followWidth, setFollowWidth] = useState(240);
  const [freeView, setFreeView] = useState<MapCamera | null>(null);
  const characters = players.value?.characters ?? [];
  // The public API deliberately has no persistent character ID.
  const occurrences = new Map<string, number>();
  const markers = characters.map(character => {
    const occurrence = occurrences.get(character.name) ?? 0;
    occurrences.set(character.name, occurrence + 1);
    return { character, id: JSON.stringify([character.name, occurrence]), ...projectSquareCenter(character.x, character.y) };
  });
  const focused = freeView || selection === 'world' ? undefined : markers.find(m => m.id === selection) ?? markers[0];
  const view = freeView ?? (focused ? { u: focused.u, v: focused.v, width: followWidth } : map.data?.world);
  const maxWidth = map.data?.world.width;
  const surface = useMapGestures((from, to, scale) => {
    if (!view || !maxWidth) return;
    setFreeView(previous => {
      const before = previous ?? view;
      const after = moveCamera(before, from, to, scale, maxWidth);
      return before.u === after.u && before.v === after.v && before.width === after.width ? previous : after;
    });
  });
  function zoomBy(scale: number) {
    if (!view || !maxWidth) return;
    if (focused) setFollowWidth(width => Math.max(minViewWidth, Math.min(maxWidth, width * scale)));
    else setFreeView(previous => moveCamera(previous ?? view, center, center, scale, maxWidth));
  }
  const height = view ? view.width / 2 : 0;
  const geometry = map.data?.geometry;
  const visibleCells = geometry && view ? geometry.cells.filter(cell => {
    const origin = project(cell.x, cell.y);
    return Math.abs(origin.u - view.u) <= view.width / 2 + geometry.cellSize &&
      origin.v <= view.v + height / 2 && origin.v + geometry.cellSize >= view.v - height / 2;
  }) : [];

  return <div className="map-content">
    <div className="map-controls">
      <label>Center on <select value={freeView ? 'free' : focused?.id ?? 'world'} onChange={event => {
        setSelection(event.target.value);
        setFreeView(null);
      }}>
        {freeView && <option value="free" disabled>Free view</option>}
        <option value="world">Whole map</option>
        {markers.map(({ character, id }) => <option key={id} value={id}>
          {character.name} · {character.x}, {character.y}
        </option>)}
      </select></label>
      {view && maxWidth && <div className="map-zoom">
        <button type="button" aria-label="Zoom out" disabled={view.width >= maxWidth} onClick={() => zoomBy(2)}>−</button>
        <button type="button" aria-label="Zoom in" disabled={view.width <= minViewWidth} onClick={() => zoomBy(0.5)}>+</button>
      </div>}
    </div>
    {map.isError ? <p>Map geometry is unavailable. <button type="button" onClick={() => void map.refetch()}>Retry</button></p>
      : !geometry || !view ? <p>Loading Knox Country…</p>
      : <svg ref={surface} className="map-plot" viewBox={`${view.u - view.width / 2} ${view.v - height / 2} ${view.width} ${height}`}
          role="img" aria-describedby="map-navigation-help"
          aria-label={focused ? 'Isometric map centered on ' + focused.character.name : 'Isometric map of Knox Country'}>
        {visibleCells.map(cell => <MapCell key={cell.x + ',' + cell.y} cell={cell}/>)}
        {markers.map(marker => <circle key={marker.id} cx={marker.u} cy={marker.v} r={view.width * 0.008}
          className={stale ? 'map-pin stale-pin' : 'map-pin'}>
          <title>{marker.character.name} · X {marker.character.x}, Y {marker.character.y}</title>
        </circle>)}
        {focused && <circle className="map-focus" cx={focused.u} cy={focused.v} r={view.width * 0.015}/>}
      </svg>}
    {geometry && <p id="map-navigation-help" className="map-caption">Drag with the mouse or one finger to pan. Zoom with the mouse wheel, a two-finger pinch, or the + and − buttons. Select a character to follow them again.</p>}
    {view && geometry && !visibleCells.length && <p>No mapped cells in this view.</p>}
    <p className="map-caption">{players.state === 'unavailable' ? 'Player positions are unavailable.'
      : characters.length === 0 ? (stale ? 'No players at the last observation.' : 'No connected players.')
      : <>{stale ? 'Last observed positions' : 'Observed positions'} · <time dateTime={players.at}>{new Date(players.at).toLocaleString()}</time>
        {focused && <> · {focused.character.z === null ? 'Floor unknown' : 'Reported floor ' + focused.character.z}</>}</>}
    </p>
  </div>;
}

export function PlayerMap({ players, stale }: { players: Dashboard['players']; stale: boolean }) {
  const [open, setOpen] = useState(false);
  return <details id="player-map" className="panel map-panel" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Player map <span>Knox Country · Ground view</span></summary>
    {open && <MapView players={players} stale={stale}/>}
  </details>;
}

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import type { Dashboard } from '@pz/shared';
import geometryUrl from '../knox-country.json?url';

const paths = z.array(z.string());
const geometrySchema = z.object({
  cellSize: z.literal(300),
  cells: z.array(z.object({
    x: z.int(), y: z.int(), water: paths, highway: paths, railway: paths, building: paths
  })).min(1)
});
type Geometry = z.infer<typeof geometrySchema>;
const layers = ['water', 'highway', 'railway', 'building'] as const;
const zoomWidths = [32, 96, 240, 640, 1600];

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

function MapView({ players, stale }: { players: Dashboard['players']; stale: boolean }) {
  const map = useQuery({ queryKey: ['knox-country-map', geometryUrl], queryFn: loadGeometry, staleTime: Infinity, retry: false });
  const [selection, setSelection] = useState<string | null>(null);
  const [zoom, setZoom] = useState(2);
  const characters = players.value?.characters ?? [];
  // The public API deliberately has no persistent character ID.
  const occurrences = new Map<string, number>();
  const markers = characters.map(character => {
    const occurrence = occurrences.get(character.name) ?? 0;
    occurrences.set(character.name, occurrence + 1);
    return { character, id: JSON.stringify([character.name, occurrence]), ...projectSquareCenter(character.x, character.y) };
  });
  const focused = selection === 'world' ? undefined : markers.find(m => m.id === selection) ?? markers[0];
  const view = focused ? { ...focused, width: zoomWidths[zoom] } : map.data?.world;
  const height = view ? view.width / 2 : 0;
  const geometry = map.data?.geometry;
  const visibleCells = geometry && view ? geometry.cells.filter(cell => {
    const origin = project(cell.x, cell.y);
    return Math.abs(origin.u - view.u) <= view.width / 2 + geometry.cellSize &&
      origin.v <= view.v + height / 2 && origin.v + geometry.cellSize >= view.v - height / 2;
  }) : [];

  return <div className="map-content">
    <div className="map-controls">
      <label>Center on <select value={focused?.id ?? 'world'} onChange={event => setSelection(event.target.value)}>
        <option value="world">Whole map</option>
        {markers.map(({ character, id }) => <option key={id} value={id}>
          {character.name} · {character.x}, {character.y}
        </option>)}
      </select></label>
      {focused && <div className="map-zoom">
        <button type="button" aria-label="Zoom out" disabled={zoom === zoomWidths.length - 1} onClick={() => setZoom(zoom + 1)}>−</button>
        <button type="button" aria-label="Zoom in" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>+</button>
      </div>}
    </div>
    {map.isError ? <p>Map geometry is unavailable. <button type="button" onClick={() => void map.refetch()}>Retry</button></p>
      : !geometry || !view ? <p>Loading Knox Country…</p>
      : <svg className="map-plot" viewBox={`${view.u - view.width / 2} ${view.v - height / 2} ${view.width} ${height}`}
          role="img" aria-label={focused ? 'Isometric map centered on ' + focused.character.name : 'Isometric map of Knox Country'}>
        {visibleCells.map(cell => {
          const origin = project(cell.x, cell.y);
          return <g key={cell.x + ',' + cell.y} transform={`matrix(1 .5 -1 .5 ${origin.u} ${origin.v})`} fillRule="evenodd">
            {layers.map(layer => <g key={layer} className={'map-' + layer}>
              {cell[layer].map((d, index) => <path key={index} d={d}/>)}
            </g>)}
          </g>;
        })}
        {markers.map(marker => <circle key={marker.id} cx={marker.u} cy={marker.v} r={view.width * 0.008}
          className={stale ? 'map-pin stale-pin' : 'map-pin'}>
          <title>{marker.character.name} · X {marker.character.x}, Y {marker.character.y}</title>
        </circle>)}
        {focused && <circle className="map-focus" cx={focused.u} cy={focused.v} r={view.width * 0.015}/>}
      </svg>}
    {view && geometry && !visibleCells.length && <p>No mapped cells in this view.</p>}
    <p className="map-caption">{players.state === 'unavailable' ? 'Player positions are unavailable.'
      : characters.length === 0 ? (stale ? 'No players at the last observation.' : 'No connected players.')
      : <>{stale ? 'Last observed positions' : 'Observed positions'} · <time dateTime={players.at}>{new Date(players.at).toLocaleString()}</time>
        {focused && <> · {focused.character.z === null ? 'Floor unknown' : 'Reported floor ' + focused.character.z}</>}</>}
    </p>
    <p className="map-credit">Thanks to The Indie Stone for creating <a href="https://projectzomboid.com/">Project Zomboid</a>, which made this possible.
      This is an unofficial fan production for non-commercial purposes made under the <a href="https://projectzomboid.com/blog/support/terms-conditions/">Indie Stone Terms</a>.</p>
  </div>;
}

export function PlayerMap({ players, stale }: { players: Dashboard['players']; stale: boolean }) {
  const [open, setOpen] = useState(false);
  return <details id="player-map" className="panel map-panel" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Player map <span>Knox Country · Ground view</span></summary>
    {open && <MapView players={players} stale={stale}/>}
  </details>;
}

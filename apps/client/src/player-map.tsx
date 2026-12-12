import { memo, useLayoutEffect, useMemo, useState, type MouseEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import type { Dashboard, Roster } from '@pz/shared';
import geometryUrl from '../knox-country.json?url';
import forestUrl from '../knox-forest.webp';
import overviewUrl from '../knox-overview.webp';
import './map-colors.css';
import { minViewWidth, moveCamera, useMapGestures, type MapCamera } from './map-navigation.ts';
import { TownLabels } from './town-labels.tsx';

const paths = z.array(z.string());
const classifiedPaths = z.array(z.tuple([z.string(), z.string()]));
const geometrySchema = z.object({
  cellSize: z.literal(300),
  towns: z.array(z.object({ name: z.string().min(1), x: z.number(), y: z.number(), scale: z.number().positive() })).default([]),
  cells: z.array(z.object({
    x: z.int(), y: z.int(), water: paths, highway: classifiedPaths, railway: paths, building: classifiedPaths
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
  const towns = geometry.towns.map(({ name, x, y, scale }) => ({ name, scale, ...project(x, y) }));
  return { geometry, world: worldView(geometry), towns };
}

// A camera move only changes the SVG viewBox and which cells are visible.
const MapCell = memo(function MapCell({ cell }: { cell: Geometry['cells'][number] }) {
  const origin = project(cell.x, cell.y);
  return <g transform={`matrix(1 .5 -1 .5 ${origin.u} ${origin.v})`} fillRule="evenodd">
    {layers.map(layer => <g key={layer} className={'map-' + layer}>
      {cell[layer].map((path, index) => typeof path === 'string'
        ? <path key={index} d={path}/>
        : <path key={index} d={path[0]} data-kind={path[1]}/>)}
    </g>)}
  </g>;
});

type PlayerMapProps = Pick<Dashboard, 'players' | 'lastSeenPlayers'> & { stale: boolean };

function MapView({ players, lastSeenPlayers, stale }: PlayerMapProps) {
  const map = useQuery({ queryKey: ['knox-country-map', geometryUrl], queryFn: loadGeometry, staleTime: Infinity, retry: false });
  const [selection, setSelection] = useState('world');
  const [identifiedIds, setIdentifiedIds] = useState<string[]>([]);
  const [followWidth, setFollowWidth] = useState(240);
  const [freeView, setFreeView] = useState<MapCamera | null>(null);
  const [surface, setSurface] = useState<SVGSVGElement | null>(null);
  const [viewport, setViewport] = useState({ width: 1000, height: 500 });
  useLayoutEffect(() => {
    if (!surface) return;
    function measure({ width, height }: DOMRectReadOnly) {
      if (width > 0 && height > 0) setViewport({ width, height });
    }
    measure(surface.getBoundingClientRect());
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect));
    observer.observe(surface);
    return () => observer.disconnect();
  }, [surface]);
  const characters = players.value?.characters ?? [];
  // The public API deliberately has no persistent character ID.
  const occurrences = new Map<string, number>();
  function makeMarker(character: Roster['characters'][number], lastSeenAt?: string) {
    const occurrence = occurrences.get(character.name) ?? 0;
    occurrences.set(character.name, occurrence + 1);
    const nameLabel = lastSeenAt ? `${character.name} · Last seen ${new Date(lastSeenAt).toLocaleString()}` : character.name;
    return { character, lastSeenAt, nameLabel, label: `${nameLabel} · X ${character.x}, Y ${character.y}`,
      id: JSON.stringify([character.name, occurrence]), ...projectSquareCenter(character.x, character.y) };
  }
  const rosterMarkers = characters.map(character => makeMarker(character));
  const historyMarkers = lastSeenPlayers.map(character => makeMarker(character, character.lastSeenAt));
  // Draw current positions on top when a last-seen position shares the same square.
  const markers = [...historyMarkers, ...rosterMarkers];
  const focused = freeView || selection === 'world' ? undefined : markers.find(m => m.id === selection);
  const view = freeView ?? (focused ? { u: focused.u, v: focused.v, width: followWidth } : map.data?.world);
  const maxWidth = map.data?.world.width;
  useMapGestures(surface, view?.width, maxWidth, (from, to, scale) => {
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
  const unitsPerPixel = (view?.width ?? 0) / viewport.width;
  const height = viewport.height * unitsPerPixel;
  const pinRadius = Math.max(9, viewport.width * 0.008) * unitsPerPixel;
  const focusRadius = Math.max(14, viewport.width * 0.015);
  const geometry = map.data?.geometry;
  const identified = markers.filter(marker => identifiedIds.includes(marker.id));
  const anchor = identified.length === 1 ? identified[0] : undefined;
  const labelX = anchor && view ? 0.5 + (anchor.u - view.u) / view.width : -1;
  const labelY = anchor && view ? 0.5 + (anchor.v - view.v) / height : -1;

  function identify(event: MouseEvent<SVGGElement>, id: string) {
    event.stopPropagation();
    const ids = new Set([id]);
    // At world zoom several markers can occupy the same screen pixel.
    if (event.detail > 0) {
      for (const element of document.elementsFromPoint(event.clientX, event.clientY)) {
        const hit = element.closest('[data-map-marker]')?.getAttribute('data-map-marker');
        if (hit) ids.add(hit);
      }
    }
    setIdentifiedIds([...ids]);
  }
  const u = view?.u, v = view?.v, width = view?.width;
  const visibleCells = useMemo(() => {
    if (!geometry || u === undefined || v === undefined || width === undefined) return [];
    return geometry.cells.filter(cell => {
      const origin = project(cell.x, cell.y);
      return Math.abs(origin.u - u) <= width / 2 + geometry.cellSize &&
        origin.v <= v + height / 2 && origin.v + geometry.cellSize >= v - height / 2;
    });
  }, [geometry, u, v, width, height]);
  // The raster already contains the complete terrain. Only mount vector paths at district scale.
  const overview = Math.max(width ?? 0, height) >= 3000;

  return <div className="map-content">
    <div className="map-controls">
      <label>Center on <select value={freeView ? 'free' : focused?.id ?? 'world'} onChange={event => {
        setSelection(event.target.value);
        setFreeView(null);
        setIdentifiedIds([]);
      }}>
        {freeView && <option value="free" disabled>Free view</option>}
        <option value="world">Whole map</option>
        {rosterMarkers.map(({ character, id }) => <option key={id} value={id}>
          {character.name} · {character.x}, {character.y}
        </option>)}
        {historyMarkers.length > 0 && <optgroup label="Last seen">
          {historyMarkers.map(({ character, id }) => <option key={id} value={id}>
            {character.name} · Last seen · {character.x}, {character.y}
          </option>)}
        </optgroup>}
      </select></label>
      {view && maxWidth && <div className="map-zoom">
        <button type="button" aria-label="Zoom out" disabled={view.width >= maxWidth} onClick={() => zoomBy(2)}>−</button>
        <button type="button" aria-label="Zoom in" disabled={view.width <= minViewWidth} onClick={() => zoomBy(0.5)}>+</button>
      </div>}
    </div>
    {map.isError ? <p>Map geometry is unavailable. <button type="button" onClick={() => void map.refetch()}>Retry</button></p>
      : !map.data || !view ? <p>Loading Knox Country…</p>
      : <div className="map-stage">
        <svg ref={setSurface} className="map-plot" viewBox={`${view.u - view.width / 2} ${view.v - height / 2} ${view.width} ${height}`}
          role="group" aria-describedby="map-navigation-help" onClick={() => setIdentifiedIds([])}
          onKeyDown={event => { if (event.key === 'Escape') setIdentifiedIds([]); }}
          aria-label={focused ? 'Isometric map centered on ' + focused.character.name : 'Isometric map of Knox Country'}>
          <image href={overview ? overviewUrl : forestUrl} width="19800" height="15900" preserveAspectRatio="none"
            transform="matrix(1 .5 -1 .5 0 0)" pointerEvents="none" aria-hidden="true"/>
          {!overview && visibleCells.map(cell => <MapCell key={cell.x + ',' + cell.y} cell={cell}/>)}
          <TownLabels towns={map.data.towns} view={view} viewport={viewport} players={markers} focusRadius={focusRadius}/>
          {markers.map(({ id, u, v, label, lastSeenAt }) => {
            const visible = Math.abs(u - view.u) <= view.width / 2 && Math.abs(v - view.v) <= height / 2;
            return <g key={id} data-map-marker={id} role="button" tabIndex={visible ? 0 : -1} aria-label={label}
              data-identified={identifiedIds.includes(id) || undefined} onClick={event => identify(event, id)}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setIdentifiedIds([id]);
                }
              }}>
              <title>{label}</title>
              <circle className="map-hit" cx={u} cy={v} r={pinRadius}/>
              <circle className={lastSeenAt ? 'map-pin last-seen-pin' : stale ? 'map-pin stale-pin' : 'map-pin'} cx={u} cy={v} r={pinRadius}/>
            </g>;
          })}
          {focused && <circle className="map-focus" cx={focused.u} cy={focused.v} r={focusRadius * unitsPerPixel}/>}
        </svg>
        {anchor && labelX >= 0 && labelX <= 1 && labelY >= 0 && labelY <= 1 &&
          <output className="map-name-label" data-left={labelX > 0.5} data-above={labelY > 0.5}
            style={{ left: `${labelX * 100}%`, top: `${labelY * 100}%` }}>
            {anchor.nameLabel}
          </output>}
        {identified.length > 1 && <output className="map-name-list" aria-label="Selected players">
          {identified.map(({ id, label }) => <span key={id}>{label}</span>)}
        </output>}
      </div>}
    {geometry && <>
      <div className="map-key" role="group" aria-label="Map legend">
        <h3 id="map-key-player">Player</h3>
        <ul aria-labelledby="map-key-player">
          <li><span className="legend-offline" aria-hidden="true"/>Offline (last seen)</li>
          <li><span className="legend-online" aria-hidden="true"/>Online</li>
        </ul>
        <h3 id="map-key-buildings">Buildings</h3>
        <ul className="map-building" aria-labelledby="map-key-buildings">{[
          ['Residential', 'Residential / unclassified'], ['CommunityServices', 'Community services'],
          ['Hospitality', 'Hospitality'], ['Industrial', 'Industrial'], ['Medical', 'Medical'],
          ['RestaurantsAndEntertainment', 'Restaurants & entertainment'], ['RetailAndCommercial', 'Retail & commercial']
        ].map(([kind, label]) => <li key={kind}><span data-kind={kind} aria-hidden="true"/>{label}</li>)}</ul>
      </div>
      <p id="map-navigation-help" className="map-caption">Drag to move. Pinch or use the mouse wheel to zoom.</p>
    </>}
    {view && geometry && !visibleCells.length && <p>No mapped roads, railways, water or buildings in this view.</p>}
    <p className="map-caption">{players.state === 'unavailable' ? 'Connected player positions are unavailable.'
      : characters.length === 0 ? (stale ? 'No players at the last observation.' : 'No connected players.')
      : <>{stale ? 'Last observed positions' : 'Observed positions'} · <time dateTime={players.at}>{new Date(players.at).toLocaleString()}</time></>}
    </p>
  </div>;
}

export function PlayerMap(props: PlayerMapProps) {
  const [open, setOpen] = useState(true);
  return <details id="player-map" className="panel map-panel" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>World map <span>Knox Country · Ground view</span></summary>
    {open && <MapView {...props}/>}
  </details>;
}

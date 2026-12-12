import { useEffect, useEffectEvent } from 'react';

export type MapCamera = { u: number; v: number; width: number };
type Point = { x: number; y: number };
type Gesture = (from: Point, to: Point, scale: number) => void;
export const minViewWidth = 32;

// Points are viewport offsets from the center, measured in viewport widths on both axes.
export function moveCamera(view: MapCamera, from: Point, to: Point, scale: number, maxWidth: number): MapCamera {
  const width = Math.max(minViewWidth, Math.min(maxWidth, view.width * scale));
  return {
    u: view.u + (from.x * view.width - to.x * width),
    v: view.v + (from.y * view.width - to.y * width),
    width
  };
}

function relativePoint(point: Point, rect: DOMRect): Point {
  return { x: (point.x - rect.left - rect.width / 2) / rect.width, y: (point.y - rect.top - rect.height / 2) / rect.width };
}

function contacts(points: Map<number, Point>) {
  const [first, second] = points.values();
  if (!second) return { ...first, span: 0 };
  return {
    x: (first.x + second.x) / 2, y: (first.y + second.y) / 2,
    span: Math.hypot(first.x - second.x, first.y - second.y)
  };
}

export function useMapGestures(svg: SVGSVGElement | null, width: number | undefined, maxWidth: number | undefined, onGesture: Gesture) {
  const navigate = useEffectEvent(onGesture);
  const canZoom = useEffectEvent((delta: number) => width !== undefined && maxWidth !== undefined &&
    (delta > 0 ? width < maxWidth : width > minViewWidth));

  useEffect(() => {
    if (!svg) return;
    const points = new Map<number, Point>();
    const controller = new AbortController();
    const { signal } = controller;
    const desktopPointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    let tapStart: Point | null = null;
    svg.addEventListener('pointerdown', event => {
      if (event.button !== 0 || points.size >= 2) return;
      const marker = event.target instanceof Element ? event.target.closest('[data-map-marker]') : null;
      (marker ?? svg).setPointerCapture(event.pointerId);
      const point = { x: event.clientX, y: event.clientY };
      tapStart = points.size === 0 ? point : null;
      points.set(event.pointerId, point);
    }, { signal });
    svg.addEventListener('pointermove', event => {
      if (!points.has(event.pointerId)) return;
      if (tapStart && Math.hypot(event.clientX - tapStart.x, event.clientY - tapStart.y) < 5) return;
      tapStart = null;
      const before = contacts(points);
      points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const after = contacts(points);
      if (before.x === after.x && before.y === after.y && before.span === after.span) return;
      const rect = svg.getBoundingClientRect();
      const scale = before.span >= 1 && after.span >= 1 ? before.span / after.span : 1;
      navigate(relativePoint(before, rect), relativePoint(after, rect), scale);
    }, { signal });
    function release(event: PointerEvent) {
      points.delete(event.pointerId);
    }
    svg.addEventListener('pointerup', release, { signal });
    svg.addEventListener('pointercancel', release, { signal });
    // A marker removed by a roster update loses capture at the document.
    svg.ownerDocument.addEventListener('lostpointercapture', release, { signal });
    // Browsers can dispatch a click after a captured drag or pinch ends.
    svg.addEventListener('click', event => {
      if (event.detail > 0 && !tapStart) event.stopPropagation();
    }, { signal, capture: true });
    svg.addEventListener('wheel', event => {
      if (!event.deltaY) return;
      // Hand ordinary scrolling back to the page at either limit. Trackpad pinches
      // use Ctrl+wheel and should stay on the map instead of zooming the browser.
      if (!canZoom(event.deltaY)) {
        if (event.ctrlKey) event.preventDefault();
        return;
      }
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      const point = relativePoint({ x: event.clientX, y: event.clientY }, rect);
      let delta = event.deltaY;
      if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
      if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) delta *= rect.height;
      // Desktop trackpads send pinch as a series of small Ctrl+wheel deltas.
      if (event.ctrlKey && desktopPointer.matches) delta *= 3;
      navigate(point, point, 2 ** (Math.min(1600, Math.max(-1600, delta)) / 400));
    }, { signal, passive: false });
    return () => controller.abort();
  }, [svg]);
}

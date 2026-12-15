import { Minus, Navigation2, Plus, Scan } from 'lucide-react'
import { LngLatBounds, setWorkerUrl } from 'maplibre-gl'
import type { FitBoundsOptions, Map as MapLibreMap } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import Map, { Layer, Marker, Source } from 'react-map-gl/maplibre'
import type { MapRef } from 'react-map-gl/maplibre'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useLanguage } from '../../i18n/useLanguage'
import { useTheme } from '../../lib/theme'
import type { LatLng } from '../../types'
import { buildDesertStyle } from '../map/desertStyle'
import { localizeMapLabels } from '../map/localizeMapLabels'

setWorkerUrl(workerUrl)

/** Out to the whole of the Emirates, in to the lanes of a village. */
const MIN_ZOOM = 6
const MAX_ZOOM = 16

/**
 * MapLibre's "Ctrl + scroll" notice, in our type and colours. Its stylesheet is not in a cascade layer, so it
 * outranks Tailwind's utilities: what it sets itself needs the important flag. The focus ring of the map goes
 * inside the box, which clips anything drawn outside it.
 */
const mapChrome = [
  '[&_.maplibregl-cooperative-gesture-screen]:bg-night/60!',
  '[&_.maplibregl-cooperative-gesture-screen]:px-8!',
  '[&_.maplibregl-cooperative-gesture-screen]:font-sans!',
  '[&_.maplibregl-cooperative-gesture-screen]:text-base!',
  '[&_.maplibregl-cooperative-gesture-screen]:font-semibold',
  '[&_.maplibregl-cooperative-gesture-screen]:text-center',
  '[&_.maplibregl-cooperative-gesture-screen]:text-balance',
  '[&_.maplibregl-canvas:focus-visible]:-outline-offset-4',
].join(' ')

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The route on our desert map, framed to fit: the road when the route has one, otherwise dashed straight
 * lines between the numbered stops. It handles like a map. On a phone one finger moves it and two pinch and
 * turn it (the page around it, a little narrower, still scrolls); with a mouse, drag it, turn it with the
 * right button, and Ctrl + scroll zooms, so the wheel keeps scrolling the page. The buttons zoom, the compass
 * puts north back up, and "Show whole route" frames the route again.
 */
export function RouteMap({ points, path }: { points: LatLng[]; path?: LatLng[] }) {
  const { t } = useTranslation()
  const { lang, dir } = useLanguage()
  const theme = useTheme()
  const mapStyle = useMemo(() => buildDesertStyle(theme), [theme])
  const mapRef = useRef<MapRef>(null)
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches)
  // Whether the map has moved off the whole route, its zoom (+ and − stop at the ends) and how far it is turned.
  const [away, setAway] = useState(false)
  const [zoom, setZoom] = useState<number | null>(null)
  const [bearing, setBearing] = useState(0)

  // A road drawn for the route has more points than the stops; otherwise the line is the stops in order.
  const road = path && path.length > points.length ? path : null

  const bounds = useMemo(() => {
    const box = new LngLatBounds()
    for (const point of [...(road ?? []), ...points]) box.extend([point.lng, point.lat])
    return box
  }, [road, points])

  // More room on the end side, so no stop sits under the zoom buttons.
  const fit = useMemo<FitBoundsOptions>(
    () => ({ padding: { top: 48, bottom: 48, left: dir === 'rtl' ? 64 : 40, right: dir === 'rtl' ? 40 : 64 }, maxZoom: 13 }),
    [dir],
  )

  const track = useMemo(
    () => ({
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'LineString' as const, coordinates: (road ?? points).map((point) => [point.lng, point.lat]) },
    }),
    [road, points],
  )

  if (points.length === 0) return null

  const settle = (map: MapLibreMap) => {
    setAway(!showsWhole(map, bounds, fit))
    setZoom(map.getZoom())
    setBearing(map.getBearing())
  }
  const atMax = zoom !== null && zoom >= MAX_ZOOM - 0.01
  const atMin = zoom !== null && zoom <= MIN_ZOOM + 0.01
  const zoomBy = (step: 1 | -1) => {
    const map = mapRef.current
    if (!map || (step > 0 ? atMax : atMin)) return
    map.easeTo({ zoom: map.getZoom() + step, duration: prefersReducedMotion() ? 0 : 250 })
  }
  // Buttons that go away once they have done their job hand the keyboard on to the map.
  const keepFocus = (button: HTMLButtonElement) => {
    if (button === document.activeElement) mapRef.current?.getCanvas().focus({ preventScroll: true })
  }

  return (
    <div className={`relative size-full ${mapChrome}`}>
      <Map
        ref={mapRef}
        initialViewState={{ bounds, fitBoundsOptions: fit }}
        mapStyle={mapStyle}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        // It turns but never tilts.
        maxPitch={0}
        pitchWithRotate={false}
        touchPitch={false}
        cooperativeGestures={!touch}
        // Map credits are in Settings → About, as for the main map: nothing in the corner.
        attributionControl={false}
        locale={{
          'Map.Title': t('routes.mapLabel'),
          'CooperativeGesturesHandler.MobileHelpText': t('routes.mapHintTouch'),
          'CooperativeGesturesHandler.WindowsHelpText': t('routes.mapHintCtrl'),
          'CooperativeGesturesHandler.MacHelpText': t('routes.mapHintCmd'),
        }}
        // Its own layer: MapLibre's notice (z-index 99999) stays inside the map, under our buttons.
        style={{ width: '100%', height: '100%', isolation: 'isolate' }}
        onLoad={({ target }) => {
          localizeMapLabels(target, lang)
          settle(target)
        }}
        onRotate={({ target }) => setBearing(target.getBearing())}
        onMoveEnd={({ target }) => settle(target)}
        // Until someone moves it, the map keeps the whole route in frame when its box changes size.
        onResize={({ target }) => {
          if (!away) target.fitBounds(bounds, { ...fit, duration: 0 })
        }}
        onStyleData={({ target }) => localizeMapLabels(target, lang)}
      >
        <Source id="route-track" type="geojson" data={track}>
          <Layer id="route-track-casing" type="line" paint={{ 'line-color': '#fffdf8', 'line-width': road ? 7 : 6, 'line-opacity': 0.85 }} layout={{ 'line-cap': 'round', 'line-join': 'round' }} />
          <Layer
            id="route-track-line"
            type="line"
            paint={road ? { 'line-color': '#1c211e', 'line-width': 3 } : { 'line-color': '#1c211e', 'line-width': 2.5, 'line-dasharray': [2, 1.5] }}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
          />
        </Source>
        {points.map((point, index) => (
          <Marker key={index} longitude={point.lng} latitude={point.lat} anchor="center">
            <span
              aria-hidden="true"
              className={`grid size-7 place-items-center rounded-full font-display text-xs font-bold shadow-float ring-2 ring-snow ${index === 0 ? 'bg-signal text-night' : 'bg-night text-snow'}`}
            >
              {index + 1}
            </span>
          </Marker>
        ))}
      </Map>

      {/* Before the zoom pair, as it reads: top-start, then top-end. */}
      {away && (
        <button
          type="button"
          onClick={(event) => {
            keepFocus(event.currentTarget)
            // North back up too: fitting always comes back unturned.
            mapRef.current?.fitBounds(bounds, { ...fit, duration: prefersReducedMotion() ? 0 : 600 })
          }}
          className="absolute start-2 top-2 inline-flex h-10 animate-rise touch-manipulation items-center gap-1.5 rounded-full border border-line bg-paper ps-3 pe-3.5 text-sm font-semibold text-basalt shadow-float transition-[background-color,transform] duration-150 ease-out hover:bg-chalk active:scale-[0.97]"
        >
          <Scan aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
          {t('routes.mapWhole')}
        </button>
      )}

      <div className="absolute end-2 top-2 flex flex-col items-end gap-2">
        <div className="flex flex-col overflow-hidden rounded-md border border-line bg-paper shadow-float">
          <ZoomButton label={t('routes.mapZoomIn')} disabled={atMax} onClick={() => zoomBy(1)}>
            <Plus aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
          </ZoomButton>
          <span aria-hidden="true" className="h-px bg-line" />
          <ZoomButton label={t('routes.mapZoomOut')} disabled={atMin} onClick={() => zoomBy(-1)}>
            <Minus aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
          </ZoomButton>
        </div>
        {/* Only once the map is turned: the needle points north, and a tap puts north back up. */}
        {Math.abs(bearing) > 0.5 && (
          <button
            type="button"
            aria-label={t('routes.mapNorth')}
            title={t('routes.mapNorth')}
            onClick={(event) => {
              keepFocus(event.currentTarget)
              mapRef.current?.easeTo({ bearing: 0, duration: prefersReducedMotion() ? 0 : 300 })
            }}
            className="grid size-10 animate-rise touch-manipulation place-items-center rounded-md border border-line bg-paper shadow-float transition-colors duration-150 hover:bg-chalk active:bg-dune focus-visible:-outline-offset-2"
          >
            <Navigation2 aria-hidden="true" className="size-[18px] fill-signal text-signal-ink" strokeWidth={1.75} style={{ transform: `rotate(${-bearing}deg)` }} />
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * One half of the zoom pair. At the end of the range it says so (aria-disabled) but stays focusable, so the
 * keyboard does not lose its place. The buttons sit outside the map's touch area, so a swipe that starts on one
 * scrolls the page; touch-manipulation keeps a quick double tap on iOS from zooming the page instead of the map.
 */
function ZoomButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-disabled={disabled}
      onClick={onClick}
      className={`grid size-10 touch-manipulation place-items-center transition-colors duration-150 focus-visible:-outline-offset-2 ${disabled ? 'cursor-default text-haze/60' : 'text-basalt hover:bg-chalk active:bg-dune'}`}
    >
      {children}
    </button>
  )
}

/** Whether the camera is where "Show whole route" puts it (unturned), give or take a few pixels. */
function showsWhole(map: MapLibreMap, bounds: LngLatBounds, fit: FitBoundsOptions) {
  if (Math.abs(map.getBearing()) > 0.5) return false
  const camera = map.cameraForBounds(bounds, fit)
  if (!camera?.center || camera.zoom === undefined) return true
  const there = map.project(camera.center)
  const here = map.project(map.getCenter())
  return Math.abs(camera.zoom - map.getZoom()) < 0.05 && Math.hypot(there.x - here.x, there.y - here.y) < 6
}

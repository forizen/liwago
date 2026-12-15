import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl'
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { Theme } from '../../lib/theme'
import { buildDesertStyle } from '../map/desertStyle'

setWorkerUrl(workerUrl)

/** A camera for a picture of the map: north up, flat, `width` × `height` CSS pixels. */
export interface MapFrame {
  center: [number, number]
  zoom: number
  width: number
  height: number
}

/**
 * Pictures of our desert map for the route cards. A list of cards must not open a WebGL map each: one hidden map
 * draws them one after another (move, wait for every tile, copy the canvas) and goes away once nothing is waiting.
 * Each picture is kept for the session, so coming back to the list draws nothing again.
 */
const pictures = new Map<string, Promise<string | null>>()
let queue: Promise<unknown> = Promise.resolve()
let waiting = 0
let disposeTimer: number | undefined
let map: MapLibreMap | null = null
let mapTheme: Theme | null = null

/** The picture as a data URL; null if the map could not be drawn (no WebGL, no network): the card shows its line alone. */
export function mapSnapshot(frame: MapFrame, theme: Theme): Promise<string | null> {
  const key = [theme, frame.width, frame.height, frame.center[0].toFixed(5), frame.center[1].toFixed(5), frame.zoom.toFixed(3)].join('|')
  const known = pictures.get(key)
  if (known) return known
  waiting++
  window.clearTimeout(disposeTimer)
  const job = queue
    .then(() => draw(frame, theme))
    .catch(() => null)
    .then((url) => {
      if (!url) pictures.delete(key) // try again next time
      if (--waiting === 0) disposeTimer = window.setTimeout(dispose, 15_000)
      return url
    })
  queue = job
  pictures.set(key, job)
  return job
}

/**
 * Our desert map as a small flat picture: no labels (at this size they only cover the roads), no 3D terrain or
 * sky, and the roads drawn wider than on the big map, since in a picture a few centimetres wide they are the map.
 */
function snapshotStyle(theme: Theme): StyleSpecification {
  const style = buildDesertStyle(theme)
  const sources = { ...style.sources }
  delete sources.terrain
  const layers = style.layers
    .filter((layer) => layer.type !== 'symbol' && layer.type !== 'fill-extrusion')
    .map((layer): LayerSpecification => {
      if (layer.type !== 'line' || !layer.id.startsWith('road-')) return layer
      return { ...layer, paint: { ...layer.paint, 'line-width': widen(layer.paint?.['line-width'], ROAD_SCALE) } }
    })
  const flat: StyleSpecification = { ...style, sources, layers }
  delete flat.terrain
  delete flat.sky
  return flat
}

const ROAD_SCALE = 1.8

/** A zoom-interpolated width (['interpolate', curve, ['zoom'], z, width, z, width…]) times `factor`. */
function widen<T>(width: T, factor: number): T {
  if (!Array.isArray(width) || width[0] !== 'interpolate') return width
  return width.map((value, index) => (index > 3 && index % 2 === 0 && typeof value === 'number' ? value * factor : value)) as T
}

async function draw(frame: MapFrame, theme: Theme): Promise<string> {
  const target = mapFor(frame, theme)
  target.jumpTo({ center: frame.center, zoom: frame.zoom })
  await settled(target)
  return target.getCanvas().toDataURL('image/jpeg', 0.86)
}

function mapFor(frame: MapFrame, theme: Theme): MapLibreMap {
  if (!map) {
    const container = document.createElement('div')
    container.setAttribute('aria-hidden', 'true')
    Object.assign(container.style, { position: 'fixed', top: '0', left: '-10000px', pointerEvents: 'none' })
    document.body.append(container)
    sizeTo(container, frame)
    map = new MapLibreMap({
      container,
      style: snapshotStyle(theme),
      center: frame.center,
      zoom: frame.zoom,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      renderWorldCopies: false,
      // Sharp on a phone, and still sharp when a wider screen shows the picture a little larger.
      pixelRatio: Math.min(3, Math.max(2, window.devicePixelRatio)),
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    })
    mapTheme = theme
    return map
  }
  const container = map.getContainer()
  if (container.offsetWidth !== frame.width || container.offsetHeight !== frame.height) {
    sizeTo(container, frame)
    map.resize()
  }
  if (mapTheme !== theme) {
    map.setStyle(snapshotStyle(theme))
    mapTheme = theme
  }
  return map
}

function sizeTo(container: HTMLElement, { width, height }: MapFrame) {
  container.style.width = `${width}px`
  container.style.height = `${height}px`
}

/** Once every tile is in and drawn; at most 10 seconds, then whatever has come. */
function settled(target: MapLibreMap): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer)
      target.off('idle', done)
      resolve()
    }
    const timer = window.setTimeout(done, 10_000)
    target.on('idle', done)
    target.triggerRepaint()
  })
}

function dispose() {
  if (!map) return
  const container = map.getContainer()
  map.remove()
  container.remove()
  map = null
  mapTheme = null
}

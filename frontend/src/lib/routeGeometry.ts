import type { LatLng, Place, Route, RouteLeg } from '../types'
import { distanceKm } from './geo'

export interface RouteStop {
  order: number
  place: Place
  legKm: number       // from the previous stop: along the way when `leg` is known, else a straight line
  totalKm: number     // from the start, the same way
  /** The server's leg to here (road, sand or the author's track); absent: legKm is a straight line. */
  leg?: RouteLeg
  /** Minutes planned at this stop. */
  dwellMin?: number
}

/**
 * Stops in order with their places; stops whose place is unknown (hidden, deleted) are skipped, and the
 * way through a skipped stop is added to the next leg, so the kilometres still add up to the route's.
 */
export function routeStops(route: Route, places: Place[]): RouteStop[] {
  const byId = new Map(places.map((place) => [place.id, place]))
  const ordered = [...route.stops].sort((a, b) => a.order - b.order)
  const result: RouteStop[] = []
  let skipped: RouteLeg | null | undefined // undefined: nothing skipped; null: skipped, its way unknown
  for (const stop of ordered) {
    const place = byId.get(stop.placeId)
    if (!place) {
      if (result.length > 0) skipped = skipped === undefined ? stop.leg ?? null : joinLegs(skipped, stop.leg)
      continue
    }
    const previous = result.at(-1)
    const leg = previous ? (skipped === undefined ? stop.leg : joinLegs(skipped, stop.leg) ?? undefined) : undefined
    skipped = undefined
    const legKm = !previous ? 0 : leg ? leg.km : distanceKm(previous.place.location, place.location)
    result.push({
      order: result.length + 1,
      place,
      legKm,
      totalKm: (previous?.totalKm ?? 0) + legKm,
      ...(leg && { leg }),
      ...(stop.dwellMin !== undefined && { dwellMin: stop.dwellMin }),
    })
  }
  return result
}

/** Two legs in a row as one; unknown if either is. Sand anywhere makes it sand. */
function joinLegs(first: RouteLeg | null, second: RouteLeg | undefined): RouteLeg | null {
  if (!first || !second) return null
  return {
    km: first.km + second.km,
    ...(first.min !== undefined && second.min !== undefined && { min: first.min + second.min }),
    surface: first.surface === 'sand' || second.surface === 'sand' ? 'sand' : first.surface === second.surface ? first.surface : 'track',
    requires4x4: first.requires4x4 || second.requires4x4,
  }
}

/**
 * The route's shape fitted into a box, for the little roadbook sketch on a card. Equirectangular:
 * at Liwa's latitude and a few dozen kilometres it is indistinguishable from the real map.
 */
export function sketchPoints(points: LatLng[], width: number, height: number, padding: number): [number, number][] {
  const box = fitBox(points, width, height, padding)
  return points.map(box.project)
}

/** One kilometre north–south, in degrees of latitude. */
const KM_PER_DEGREE = 111.32

/**
 * A projection that fits every point into the box with one scale for both axes (the shape stays true),
 * plus how many kilometres one unit of the box is, for a scale bar.
 */
export function fitBox(points: LatLng[], width: number, height: number, padding: number) {
  const scaleLng = Math.cos(((points[0]?.lat ?? 0) * Math.PI) / 180)
  const xs = points.map((point) => point.lng * scaleLng)
  const ys = points.map((point) => -point.lat)
  const [minX, maxX, minY, maxY] = xs.length ? [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] : [0, 0, 0, 0]
  const scale = Math.min((width - padding * 2) / (maxX - minX || Infinity), (height - padding * 2) / (maxY - minY || Infinity))
  const fit = Number.isFinite(scale) ? scale : 0
  const offsetX = (width - (maxX - minX) * fit) / 2
  const offsetY = (height - (maxY - minY) * fit) / 2
  return {
    project: (point: LatLng): [number, number] => [offsetX + (point.lng * scaleLng - minX) * fit, offsetY + (-point.lat - minY) * fit],
    /** Kilometres per unit of the box; 0 when every point is the same place. */
    kmPerUnit: fit ? KM_PER_DEGREE / fit : 0,
  }
}

/** Height over width of the points' outline on the map, the shape a box around them would take (1 for one place). */
export function shapeAspect(points: LatLng[]): number {
  const projected = points.map(fitBox(points, 1, 1, 0).project)
  const xs = projected.map(([x]) => x)
  const ys = projected.map(([, y]) => y)
  const width = Math.max(...xs) - Math.min(...xs)
  return width ? (Math.max(...ys) - Math.min(...ys)) / width : 1
}

type Point = [number, number]

/** Web Mercator as MapLibre draws it: x and y run from 0 to 1 across the world. */
function mercator({ lat, lng }: LatLng): Point {
  const sin = Math.sin((lat * Math.PI) / 180)
  return [(lng + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)]
}

/**
 * The map camera (centre and zoom, north up) that fits the points into a box of `width` × `height` pixels with
 * `padding` on every side, the zoom capped at `maxZoom`; and where any point lands in that box. It is MapLibre's
 * own projection (a world 512 × 2^zoom pixels wide), so a line drawn with `project` sits on the map's roads.
 */
export function mapFrame(points: LatLng[], width: number, height: number, padding: number, maxZoom: number) {
  const projected = points.map(mercator)
  const xs = projected.map(([x]) => x)
  const ys = projected.map(([, y]) => y)
  const [minX, maxX, minY, maxY] = xs.length ? [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] : [0.5, 0.5, 0.5, 0.5]
  const world = Math.min((width - padding * 2) / (maxX - minX || Infinity), (height - padding * 2) / (maxY - minY || Infinity), 512 * 2 ** maxZoom)
  const [cx, cy] = [(minX + maxX) / 2, (minY + maxY) / 2]
  return {
    center: [cx * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * cy))) * 180) / Math.PI] as Point,
    zoom: Math.log2(world / 512),
    project: (point: LatLng): Point => {
      const [x, y] = mercator(point)
      return [width / 2 + (x - cx) * world, height / 2 + (y - cy) * world]
    },
  }
}

/**
 * A road with hundreds of points, drawn a few dozen units wide, is a zigzag of sub-pixel kinks: keep only the
 * points that move the line more than `tolerance` units (Douglas–Peucker), so the shape stays and the noise goes.
 */
export function simplifyLine(points: Point[], tolerance: number): Point[] {
  const distinct = points.filter((point, index) => index === 0 || point[0] !== points[index - 1][0] || point[1] !== points[index - 1][1])
  if (distinct.length < 3) return distinct
  const keep = new Array<boolean>(distinct.length).fill(false)
  keep[0] = keep[distinct.length - 1] = true
  const stack: [number, number][] = [[0, distinct.length - 1]]
  for (let range = stack.pop(); range; range = stack.pop()) {
    const [first, last] = range
    const [ax, ay] = distinct[first]
    const [bx, by] = distinct[last]
    const length = Math.hypot(bx - ax, by - ay)
    let farthest = -1
    let farthestDistance = tolerance
    for (let index = first + 1; index < last; index++) {
      const [px, py] = distinct[index]
      const distance = length ? Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length : Math.hypot(px - ax, py - ay)
      if (distance > farthestDistance) [farthest, farthestDistance] = [index, distance]
    }
    if (farthest < 0) continue
    keep[farthest] = true
    stack.push([first, farthest], [farthest, last])
  }
  return distinct.filter((_, index) => keep[index])
}

/** An SVG path through the points with every corner rounded off (at most `radius` units), like a road bends. */
export function roundedPath(points: Point[], radius: number): string {
  const format = ([x, y]: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`
  if (points.length === 0) return ''
  let path = `M ${format(points[0])}`
  for (let index = 1; index < points.length - 1; index++) {
    const [px, py] = points[index - 1]
    const [x, y] = points[index]
    const [nx, ny] = points[index + 1]
    const into = Math.hypot(x - px, y - py)
    const out = Math.hypot(nx - x, ny - y)
    const r = Math.min(radius, into / 2, out / 2)
    if (!r) {
      path += ` L ${format(points[index])}`
      continue
    }
    path += ` L ${format([x - ((x - px) / into) * r, y - ((y - py) / into) * r])} Q ${format(points[index])} ${format([x + ((nx - x) / out) * r, y + ((ny - y) / out) * r])}`
  }
  if (points.length > 1) path += ` L ${format(points[points.length - 1])}`
  return path
}

/** Google Maps directions through every stop: the last is the destination, the rest waypoints. */
export function routeDirectionsUrl(points: LatLng[]): string {
  const format = ({ lat, lng }: LatLng) => `${lat},${lng}`
  const destination = points.at(-1)
  if (!destination) return 'https://www.google.com/maps'
  const query = new URLSearchParams({ api: '1', destination: format(destination), travelmode: 'driving' })
  if (points.length > 1) query.set('waypoints', points.slice(0, -1).map(format).join('|'))
  return `https://www.google.com/maps/dir/?${query}`
}

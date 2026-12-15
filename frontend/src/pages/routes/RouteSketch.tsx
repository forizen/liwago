import { useId } from 'react'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { LatLng } from '../../types'
import { fitBox } from '../../lib/routeGeometry'
import { formatNumber } from '../../i18n/format'

interface RouteSketchProps {
  /** The stops, in order. */
  points: LatLng[]
  /** The road the route takes, when the author drew one; otherwise straight lines between the stops. */
  path?: LatLng[]
  /** Straight lines rather than the road: drawn dashed, like the "≈" in front of the distance. */
  estimate?: boolean
  /** The same route always gets the same dunes (pass its id). */
  seed?: string | number
  className?: string
  /** A thumbnail in a list: no numbers or scale bar, dots only. */
  square?: boolean
}

/**
 * A roadbook map: the route's real shape over a field of dune ridges (Liwa's dunes run in long
 * west–east crests), the start in the accent, the finish dark, the stops numbered, a scale bar
 * underneath so "62 km" means something. The line draws itself when the card appears.
 */
export function RouteSketch({ points, path, estimate = false, seed = 0, className = '', square = false }: RouteSketchProps) {
  const { t } = useTranslation()
  const clipId = useId()
  const [WIDTH, HEIGHT] = square ? [64, 64] : [320, 150]
  // A road drawn by the author has more points than the stops; otherwise the route is the stops in order.
  const road = path && path.length > points.length ? path : null
  const box = fitBox([...(road ?? []), ...points], WIDTH, HEIGHT, square ? 10 : 26)
  const exact = points.map(box.project)
  // Stops a few hundred metres apart would sit on top of each other: they step aside, and stay inside the map.
  const edge = square ? 6 : 12
  const stops = spreadOut(exact, square ? 7 : 19).map(([x, y]): [number, number] => [
    Math.min(Math.max(x, edge), WIDTH - edge),
    Math.min(Math.max(y, edge), HEIGHT - edge),
  ])
  // The line runs through the markers as drawn, so every stop is on it. Along a real road, a stop that stepped
  // aside gets a short tie back to its spot on the road.
  const track = (road ? road.map(box.project) : stops).map(([x, y], index) => `${index ? 'L' : 'M'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  const ties = road ? stops.map((stop, index) => [exact[index], stop] as const).filter(([a, b]) => a[0] !== b[0] || a[1] !== b[1]) : []
  const scale = square ? null : scaleBar(box.kmPerUnit)

  return (
    <svg aria-hidden="true" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className={`block w-full ${className}`}>
      <clipPath id={clipId}><rect width={WIDTH} height={HEIGHT} /></clipPath>
      <rect width={WIDTH} height={HEIGHT} className="fill-dune" />
      <g clipPath={`url(#${clipId})`}>
        {ridges(hash(seed), WIDTH, HEIGHT).map((ridge, index) => (
          <g key={index}>
            <path d={ridge.shade} className="fill-dune-deep" opacity={0.42} />
            <path d={ridge.crest} fill="none" className="stroke-dune-deep" strokeWidth={square ? 0.6 : 1} />
          </g>
        ))}
      </g>

      {stops.length > 1 && (
        <>
          {/* A pale casing first, so the line reads on any dune. */}
          <path d={track} fill="none" className="stroke-paper" strokeOpacity={0.85} strokeWidth={square ? 4 : 7} strokeLinecap="round" strokeLinejoin="round" />
          <path
            d={track}
            pathLength={1}
            fill="none"
            className={`stroke-basalt ${estimate ? '' : 'drawable animate-draw'}`}
            strokeWidth={square ? 1.75 : 2.75}
            strokeDasharray={estimate ? (square ? '0.04 0.03' : '0.018 0.012') : undefined}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {ties.map(([[ax, ay], [bx, by]], index) => (
            <line key={index} x1={ax} y1={ay} x2={bx} y2={by} className="stroke-basalt" strokeWidth={1} strokeDasharray="2 2" />
          ))}
        </>
      )}

      {stops.map(([x, y], index) => {
        const first = index === 0
        const last = index === stops.length - 1 && stops.length > 1
        const r = square ? (first || last ? 4 : 2.75) : first || last ? 10 : 8.5
        return (
          <g key={index} className="stagger animate-drop" style={{ '--i': index, '--stagger-base': '250ms', transformOrigin: `${x}px ${y}px` } as CSSProperties}>
            <circle cx={x} cy={y} r={r} className={first ? 'fill-signal stroke-snow' : last ? 'fill-night stroke-snow' : 'fill-paper stroke-basalt'} strokeWidth={square ? 1.25 : 2} />
            {!square && (
              <text x={x} y={y} dy="0.35em" textAnchor="middle" className={`font-display text-[10px] font-bold ${first ? 'fill-night' : last ? 'fill-snow' : 'fill-basalt'}`}>
                {formatNumber(index + 1)}
              </text>
            )}
          </g>
        )
      })}

      {scale && (
        <g transform={`translate(12 ${HEIGHT - 12})`} className="text-basalt">
          <rect x={-4} y={-15} width={scale.width + 8} height={20} rx={4} className="fill-paper" opacity={0.8} />
          <path d={`M 0 -3 V 0 H ${scale.width} V -3`} fill="none" stroke="currentColor" strokeWidth={1.25} />
          <text x={scale.width / 2} y={-5} textAnchor="middle" className="fill-basalt text-[9px] font-semibold">
            {t('routes.km', { value: formatNumber(scale.km) })}
          </text>
        </g>
      )}
    </svg>
  )
}

/**
 * Two stops a few hundred metres apart land on the same spot at this scale: a marker that would
 * cover an earlier one steps aside (up and to the side, turning a little more each time) so every
 * number stays readable. The line still runs through the true positions.
 */
function spreadOut(points: [number, number][], gap: number): [number, number][] {
  const placed: [number, number][] = []
  for (const [x, y] of points) {
    let spot: [number, number] = [x, y]
    for (let attempt = 0; attempt < 8 && placed.some(([px, py]) => Math.hypot(px - spot[0], py - spot[1]) < gap); attempt++) {
      const angle = -Math.PI / 2 + attempt * (Math.PI / 4)
      spot = [x + Math.cos(angle) * gap, y + Math.sin(angle) * gap]
    }
    placed.push(spot)
  }
  return placed
}

/** A round length (1, 2, 5, 10, 20, 50… km) whose bar is about 50 units long. */
function scaleBar(kmPerUnit: number) {
  if (!kmPerUnit) return null
  const steps = [0.5, 1, 2, 5, 10, 20, 50, 100, 200]
  const km = steps.find((step) => step / kmPerUnit >= 36) ?? steps[steps.length - 1]
  const width = km / kmPerUnit
  return width > 120 ? null : { km, width }
}

/** A small stable hash, so a route's dunes don't change between visits. */
function hash(seed: string | number) {
  let value = 2166136261
  for (const char of String(seed)) value = Math.imul(value ^ char.charCodeAt(0), 16777619)
  return value >>> 0
}

/** Crests running roughly west–east, each with a shaded lee slope below it. */
function ridges(seed: number, width: number, height: number) {
  let state = seed || 1
  const random = () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507) ^ Math.imul(state ^ (state >>> 13), 3266489909)
    return ((state >>> 0) % 1000) / 1000
  }
  const gap = height / 5.5
  return Array.from({ length: 7 }, (_, index) => {
    const y = -gap / 2 + index * gap + random() * gap * 0.4
    const tilt = (random() - 0.5) * gap * 0.9
    const bend = (random() - 0.5) * gap * 1.2
    const c1 = width * (0.2 + random() * 0.2)
    const c2 = width * (0.55 + random() * 0.2)
    const crest = `M -10 ${y} C ${c1} ${y - bend}, ${c2} ${y + bend + tilt}, ${width + 10} ${y + tilt}`
    const depth = gap * (0.35 + random() * 0.2)
    const shade = `${crest} L ${width + 10} ${y + tilt + depth} C ${c2} ${y + bend + tilt + depth * 0.6}, ${c1} ${y - bend + depth * 1.3}, -10 ${y + depth} Z`
    return { crest, shade }
  })
}

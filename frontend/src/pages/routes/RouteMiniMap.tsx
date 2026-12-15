import { useEffect, useRef, useState } from 'react'
import { formatNumber } from '../../i18n/format'
import { mapFrame, roundedPath, simplifyLine } from '../../lib/routeGeometry'
import { useTheme } from '../../lib/theme'
import type { LatLng } from '../../types'

// The picture is drawn at this size (CSS pixels), the tile's width on a phone; the line is drawn in the same box.
const WIDTH = 112
const HEIGHT = 84
const PADDING = 12
/** Numbered stop markers: their radius, and how far from the edge their centre stays. */
const MARKER = 5.5
const EDGE = 7
/** A short route still shows a few streets around it. */
const MAX_ZOOM = 13

interface RouteMiniMapProps {
  /** The stops, in order. */
  points: LatLng[]
  /** The road the route takes, when it has one; otherwise straight lines between the stops. */
  path?: LatLng[]
  /** Straight lines rather than the road: dashed. */
  estimate?: boolean
}

/**
 * A small map of the route for its card: our desert map (roads, sand, oases, relief) with the route over it as on
 * the route's own map, the stops numbered: the start in the accent, the finish dark, the others pale. The line is
 * drawn at once; the map comes in under it when the card is close to the screen (see mapSnapshot).
 */
export function RouteMiniMap({ points, path, estimate = false }: RouteMiniMapProps) {
  const theme = useTheme()
  const box = useRef<HTMLSpanElement>(null)
  const road = path && path.length > points.length ? path : null
  const frame = mapFrame([...(road ?? []), ...points], WIDTH, HEIGHT, PADDING, MAX_ZOOM)
  const [lng, lat] = frame.center
  const { zoom } = frame
  const pictureKey = `${theme}|${lng}|${lat}|${zoom}`

  // The map is drawn only for cards near the screen.
  const [near, setNear] = useState(false)
  useEffect(() => {
    const element = box.current
    if (!element || near) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setNear(true)
      },
      { rootMargin: '300px 0px' },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [near])

  const [picture, setPicture] = useState<{ key: string; url: string } | null>(null)
  useEffect(() => {
    if (!near) return
    let live = true
    void import('./mapSnapshot')
      .then(({ mapSnapshot }) => mapSnapshot({ center: [lng, lat], zoom, width: WIDTH, height: HEIGHT }, theme))
      .then((url) => {
        if (live && url) setPicture({ key: `${theme}|${lng}|${lat}|${zoom}`, url })
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [near, theme, lng, lat, zoom])

  const exact = points.map(frame.project)
  // Nearly every bend of the road: only what is under a third of a pixel goes.
  const line = roundedPath(road ? simplifyLine(road.map(frame.project), 0.3) : exact, 0)
  // Stops close together (or a loop's finish on its start) overlap a little, like a stack, so every number reads and they
  // still look like one place. Markers stay inside the tile.
  const markers = spreadOut(exact, MARKER * 2 - 2).map(([x, y]): [number, number] => [
    Math.min(Math.max(x, EDGE), WIDTH - EDGE),
    Math.min(Math.max(y, EDGE), HEIGHT - EDGE),
  ])
  const map = picture?.key === pictureKey ? picture.url : null

  return (
    <span ref={box} className="relative block aspect-[4/3] w-full bg-dune">
      {map && <img src={map} alt="" className="absolute inset-0 size-full animate-[fade-in_300ms_ease-out]" />}
      <svg aria-hidden="true" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="absolute inset-0 size-full">
        {exact.length > 1 && (
          <>
            {/* As on the route's own map: a dark line in a pale casing, so it reads over any road. */}
            <path d={line} fill="none" className="stroke-snow" strokeOpacity={0.9} strokeWidth={3.6} strokeLinecap="round" strokeLinejoin="round" />
            <path
              d={line}
              pathLength={estimate ? undefined : 1}
              fill="none"
              className={`stroke-night ${estimate ? '' : 'drawable animate-draw'}`}
              strokeWidth={1.8}
              strokeDasharray={estimate ? '4 3' : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
        {/* Drawn last first, so the start sits on top. */}
        {markers
          .map(([x, y], index) => {
            const first = index === 0
            const last = index === markers.length - 1 && markers.length > 1
            return (
              <g key={index}>
                <circle cx={x} cy={y} r={MARKER} className={first ? 'fill-signal stroke-snow' : last ? 'fill-night stroke-snow' : 'fill-snow stroke-night'} strokeWidth={1.1} />
                <text x={x} y={y} dy="0.35em" textAnchor="middle" className={`font-display text-[7px] font-bold ${first ? 'fill-night' : last ? 'fill-snow' : 'fill-night'}`}>
                  {formatNumber(index + 1)}
                </text>
              </g>
            )
          })
          .reverse()}
      </svg>
    </span>
  )
}

/** A marker that would cover an earlier one steps aside (up first, then round), as on the route's sketch. */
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

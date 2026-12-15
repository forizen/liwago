import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { Flag } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePlaces, useRoute, useRoutes } from '../../api/hooks'
import { HapticPressable } from '../../components/HapticPressable'
import { formatDistance, formatNumber } from '../../i18n/format'
import { useLanguage } from '../../i18n/useLanguage'
import { drive, fx } from '../../lib/haptics'
import { prefersReducedMotion } from './frame'
import type { ChapterProps } from './types'

type Turn = 'right' | 'left' | 'straight'
const turns: Turn[] = ['right', 'left', 'straight']
const TOTAL_KM = 38.4
const SAMPLES = 320
// Waypoints sit at these points along the route (0..1).
const marks = [0.3, 0.63, 0.94]
const ROUTE = 'M 74 366 C 60 290, 285 318, 268 240 S 62 190, 92 126 S 268 92, 272 40'
// A map tile wider than tall (a phone on its side, a short window) gets its own drawing: the road snakes across the
// dunes from the start side to the end side instead of climbing up the tile.
const ROUTE_WIDE = 'M 34 286 C 110 300, 82 70, 160 84 S 210 300, 290 276 S 330 70, 426 64'
const VIEW = '0 0 340 420'
const VIEW_WIDE = '0 0 460 360'

interface Point { x: number; y: number }

/** Chapter 3: the roadbook. The 4×4 drives the road by itself; the roadbook ticks off the turns. */
export function RoadbookAct({ next, sound }: ChapterProps) {
  const { t } = useTranslation()
  const { dir } = useLanguage()
  const root = useRef<HTMLDivElement>(null)
  const path = useRef<SVGPathElement>(null)
  const car = useRef<SVGGElement>(null)
  const samples = useRef<Point[]>([])
  const index = useRef(0)
  const reached = useRef(0)
  const finished = useRef(false)
  const autopilot = useRef<gsap.core.Tween | null>(null)
  const [arrived, setArrived] = useState(0)
  const [done, setDone] = useState(false)

  const { data: routes = [] } = useRoutes()
  const { data: route } = useRoute(routes[0]?.id ?? '')
  const { data: places = [] } = usePlaces()
  const stops = useMemo(() => {
    const names = route?.stops.map((stop) => places.find((place) => place.id === stop.placeId)?.name).filter(Boolean) as string[] | undefined
    return (names?.length ? names : places.map((place) => place.name)).slice(0, 3)
  }, [route, places])

  // The tile's own shape picks the drawing: on a laptop the wide cut's map tile is still about square or upright.
  const tile = useRef<HTMLDivElement>(null)
  const [across, setAcross] = useState(false)
  useLayoutEffect(() => {
    const element = tile.current
    if (!element) return
    const measure = () => setAcross(element.clientWidth > element.clientHeight * 1.15)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const road = across ? ROUTE_WIDE : ROUTE
  const markPoints = useMemo(() => {
    const probe = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    probe.setAttribute('d', road)
    const length = probe.getTotalLength()
    return marks.map((mark) => probe.getPointAtLength(length * mark))
  }, [road])

  useEffect(() => () => {
    autopilot.current?.kill()
    drive.stop()
  }, [])

  /** Put the car at sample `i`, facing along the road. */
  function place(i: number) {
    const at = samples.current[i]
    const ahead = samples.current[Math.min(SAMPLES - 1, i + 2)]
    const behind = samples.current[Math.max(0, i - 2)]
    if (!at || !car.current) return
    const angle = (Math.atan2(ahead.y - behind.y, ahead.x - behind.x) * 180) / Math.PI
    car.current.setAttribute('transform', `translate(${at.x} ${at.y}) rotate(${angle + 90})`)
    const progress = i / (SAMPLES - 1)
    const driven = root.current?.querySelector('.route-driven')
    if (driven) gsap.set(driven, { strokeDashoffset: 1 - progress })
    const odometer = root.current?.querySelector('.odometer')
    if (odometer) odometer.textContent = formatDistance(TOTAL_KM * progress)
  }

  useLayoutEffect(() => {
    const line = path.current
    if (!line) return
    const length = line.getTotalLength()
    samples.current = Array.from({ length: SAMPLES }, (_, i) => {
      const point = line.getPointAtLength((length * i) / (SAMPLES - 1))
      return { x: point.x, y: point.y }
    })
    // The cut can flip while the car drives: it carries on from the same point of the new drawing.
    place(index.current)
  }, [road])

  // Intro, then the car sets off on its own.
  useGSAP(() => {
    gsap.timeline()
      .from('.rb-title-word', { yPercent: 110, duration: 0.8, ease: 'expo.out', stagger: { each: 0.06, onStart: () => setTimeout(() => fx.land(0.5), 80) } })
      .from('.rb-map', { y: 30, autoAlpha: 0, duration: 0.7, ease: 'expo.out', onStart: () => fx.whoosh(0.6) }, 0.15)
      .from('.route-ghost', { strokeDashoffset: 1, duration: 1.2, ease: 'power2.inOut' }, 0.4)
      .from('.rb-mark', { scale: 0, transformOrigin: '50% 50%', duration: 0.4, ease: 'back.out(3)', stagger: { each: 0.15, onStart: () => fx.land(0.4) } }, 1)
      .from('.car', { scale: 0, transformOrigin: '50% 50%', duration: 0.5, ease: 'back.out(3)', onStart: () => setTimeout(fx.press, 150) }, 1.3)
      .from('.rb-step', { y: 16, autoAlpha: 0, duration: 0.5, ease: 'expo.out', stagger: 0.07 }, 1.3)
      .call(() => startAutopilot(), [], 1.9)

  }, { scope: root })

  function advanceTo(i: number) {
    if (i <= index.current || finished.current) return
    const before = index.current
    index.current = i
    place(i)
    const progress = i / (SAMPLES - 1)
    const stepKm = (TOTAL_KM * (i - before)) / (SAMPLES - 1)
    // Engine: the faster the stretch, the harder the hum. Odometer clicks every half kilometre.
    drive.update(Math.min(1, 0.2 + stepKm * 1.4), 0.25 + progress * 0.4)
    if (Math.floor(progress * TOTAL_KM * 2) !== Math.floor((before / (SAMPLES - 1)) * TOTAL_KM * 2)) {
      fx.tick()
      sound.tick(900, 0.05)
    }
    const nowReached = marks.filter((mark) => progress >= mark).length
    if (nowReached > reached.current) {
      reached.current = nowReached
      setArrived(nowReached)
      fx.slam()
      sound.thud(140)
      const step = root.current?.querySelectorAll('.rb-step')[nowReached - 1]
      if (step) {
        gsap.timeline()
          .fromTo(step.querySelector('.tulip-path'), { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.45, ease: 'power2.out' })
          .to(step.querySelector('.tulip-head'), { opacity: 1, duration: 0.12 })
        gsap.fromTo(step, { y: -6, scale: 1.05 }, { y: 0, scale: 1, duration: 0.6, ease: 'elastic.out(1, 0.5)' })
      }
      const turn = turns[nowReached - 1]
      const lean = (turn === 'right' ? 1 : turn === 'left' ? -1 : 0) * (dir === 'rtl' ? -1 : 1)
      // Reduced motion: the world does not tilt with the turns.
      if (!prefersReducedMotion()) gsap.fromTo('.rb-world', { rotation: lean * 2.5 }, { rotation: 0, transformOrigin: '50% 50%', duration: 0.9, ease: 'elastic.out(1, 0.4)' })
    }
    if (i >= SAMPLES - 1) finish()
  }

  function finish() {
    finished.current = true
    drive.stop()
    fx.burst()
    sound.shimmer()
    setDone(true)
  }

  function startAutopilot() {
    if (finished.current || autopilot.current) return
    drive.start(0.3, 0.3)
    const state = { i: index.current }
    autopilot.current = gsap.to(state, {
      i: SAMPLES - 1, duration: 4.4, ease: 'power1.inOut',
      onUpdate: () => advanceTo(Math.round(state.i)),
    })
  }

  const title = t('onboarding.roadbookTitle').trim().split(/\s+/)

  return (
    // Tall: title, map, roadbook strip, button, top to bottom. Wide: the roadbook is a column on the start side (title,
    // odometer, the turns as rows, the button) and the map fills the end side, top to bottom.
    <div ref={root} className="absolute inset-0 flex flex-col bg-chalk pt-[calc(4.25rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-basalt select-none wide:grid wide:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] wide:grid-rows-[1fr_auto_auto_1fr] wide:gap-x-[clamp(2rem,5vw,6rem)] wide:px-(--film-gutter) wide:pt-[calc(5.5rem+env(safe-area-inset-top))] wide:pb-[clamp(1.5rem,6vh,4rem)] short:pt-12 short:pb-4">
      <div className="px-5 wide:col-start-1 wide:row-start-1 wide:self-end wide:px-0">
        <h2 className="flex flex-wrap gap-x-[0.25em] font-display text-[8vw] leading-[1.02] font-bold sm:text-5xl wide:text-[clamp(2.25rem,4.2vw,4.5rem)] short:text-[clamp(1.375rem,7vh,1.875rem)]">
          {title.map((word, i) => (
            <span key={i} className="min-w-0 max-w-full overflow-hidden pb-[0.08em]"><span className="rb-title-word inline-block max-w-full [overflow-wrap:anywhere]">{word}</span></span>
          ))}
        </h2>
        <p className="mt-2 flex items-baseline gap-2 wide:mt-4 short:mt-1">
          <span className="odometer font-display text-2xl font-bold tabular-nums text-signal-ink wide:text-3xl short:text-xl" />
          <span className="text-sm text-haze">{t('onboarding.roadbookOf', { total: formatDistance(TOTAL_KM) })}</span>
        </p>
      </div>

      {/* The map tile: dunes in contour lines, the road, the car */}
      <div ref={tile} className="rb-map relative mx-4 mt-3 min-h-0 flex-1 overflow-hidden rounded-xl bg-dune wide:col-start-2 wide:row-span-4 wide:row-start-1 wide:m-0">
        <Contours />
        <svg
          viewBox={across ? VIEW_WIDE : VIEW}
          className="absolute inset-0 size-full"
          aria-hidden="true"
        >
          <g className="rb-world">
            <path d={road} fill="none" stroke="var(--color-dune-deep)" strokeWidth="14" strokeLinecap="round" opacity="0.55" />
            <path d={road} fill="none" stroke="var(--color-paper)" strokeWidth="2" strokeDasharray="1 0.03" pathLength={1} className="route-ghost" strokeLinecap="round" opacity="0.9" />
            <path ref={path} d={road} fill="none" stroke="var(--color-olive)" strokeWidth="7" pathLength={1} strokeDasharray={1} strokeDashoffset={1} className="route-driven" strokeLinecap="round" />
            {markPoints.map((point, i) => (
              <g key={i} className="rb-mark" transform={`translate(${point.x} ${point.y})`}>
                <circle r="14" fill={arrived > i ? 'var(--color-signal)' : 'var(--color-paper)'} stroke="var(--color-night)" strokeWidth="2.5" />
                <text textAnchor="middle" dominantBaseline="central" className="font-display" fontSize="14" fontWeight="700" fill="var(--color-night)">{formatNumber(i + 1)}</text>
              </g>
            ))}
            <g ref={car} className="car">
              <SuvTopDown />
            </g>
          </g>
        </svg>
      </div>

      {/* Roadbook strip: one cell per turn, numbered like the map */}
      <ol className="mx-4 mt-3 grid grid-cols-3 gap-2 wide:col-start-1 wide:row-start-2 wide:mx-0 wide:mt-8 wide:max-w-md wide:grid-cols-1 wide:gap-2.5 short:mt-3 short:gap-1.5">
        {stops.map((name, i) => (
          <li key={i} className={`rb-step flex flex-col gap-1 rounded-md border px-2.5 py-2 transition-colors duration-300 wide:flex-row wide:items-center wide:gap-4 wide:px-4 wide:py-3 short:py-1.5 ${arrived > i ? 'border-signal bg-signal/10' : 'border-line bg-paper'}`}>
            <span className="flex items-center justify-between wide:shrink-0 wide:gap-3">
              <span className={`grid size-5 place-items-center rounded-full font-display text-[11px] font-bold ${arrived > i ? 'bg-signal text-night' : 'bg-dune text-basalt'}`}>{formatNumber(i + 1)}</span>
              <Tulip turn={turns[i]} />
            </span>
            <span className="font-display text-sm font-semibold whitespace-nowrap tabular-nums wide:w-20 wide:shrink-0 wide:text-base">{formatDistance(TOTAL_KM * marks[i])}</span>
            <span className="line-clamp-2 text-xs leading-tight text-haze wide:line-clamp-1 wide:text-sm">{name}</span>
          </li>
        ))}
      </ol>

      <div className="mt-4 grid h-12 place-items-center px-5 wide:col-start-1 wide:row-start-3 wide:mt-8 wide:h-14 wide:place-items-start wide:px-0 short:mt-3 short:h-12">
        {done && (
          <HapticPressable
            label={t('onboarding.next')}
            onPress={() => {
              fx.press()
              fx.whoosh(0.5)
              sound.whoosh(0.6)
              next()
            }}
            className="relative grid h-12 w-full place-items-center rounded-md bg-signal font-semibold text-night transition-transform active:scale-[0.97] wide:h-14 wide:w-64 wide:text-lg short:h-12 short:w-52 short:text-base"
          >
            <span aria-hidden="true" className="flex items-center gap-2"><Flag className="size-4" strokeWidth={2} />{t('onboarding.next')}</span>
          </HapticPressable>
        )}
      </div>
    </div>
  )
}

/** Top-down 4×4, facing up: boxy body, roof rack, spare wheel on the back, chunky tyres. */
function SuvTopDown() {
  return (
    <g transform="scale(1.15)">
      {[[-15, -16], [11, -16], [-15, 8], [11, 8]].map(([x, y], i) => (
        <rect key={i} x={x} y={y} width="4" height="10" rx="1.5" fill="var(--color-night)" />
      ))}
      <rect x="-12" y="-22" width="24" height="44" rx="6" fill="var(--color-olive)" stroke="var(--color-night)" strokeWidth="1.5" />
      <rect x="-9" y="-14" width="18" height="7" rx="2" fill="#8fa7ad" />
      <rect x="-9" y="-4" width="18" height="17" rx="2" fill="none" stroke="var(--color-sand)" strokeWidth="1.3" />
      <path d="M -9 1 H 9 M -9 5 H 9 M -9 9 H 9" stroke="var(--color-sand)" strokeWidth="1" />
      <circle cy="23" r="5" fill="var(--color-night)" />
      <rect x="-10" y="-23" width="5" height="2.5" rx="1" fill="var(--color-signal)" />
      <rect x="5" y="-23" width="5" height="2.5" rx="1" fill="var(--color-signal)" />
    </g>
  )
}

/** Topographic contour lines: dunes seen from above. */
function Contours() {
  return (
    <svg aria-hidden="true" viewBox="0 0 340 420" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 size-full">
      <g fill="none" stroke="var(--color-dune-deep)" strokeWidth="1.2" opacity="0.7">
        {[0, 1, 2, 3, 4].map((i) => (
          <ellipse key={`a${i}`} cx="250" cy="120" rx={22 + i * 20} ry={12 + i * 13} transform="rotate(-18 250 120)" />
        ))}
        {[0, 1, 2, 3].map((i) => (
          <ellipse key={`b${i}`} cx="90" cy="300" rx={18 + i * 18} ry={10 + i * 12} transform="rotate(14 90 300)" />
        ))}
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <path key={`c${i}`} d={`M -10 ${40 + i * 70} C 80 ${10 + i * 70}, 160 ${70 + i * 70}, 350 ${30 + i * 70}`} opacity="0.45" />
        ))}
      </g>
    </svg>
  )
}

/** Rally tulip: where you come in (the dot) and where you leave (the arrow). */
function Tulip({ turn }: { turn: Turn }) {
  const exit = turn === 'right' ? 'L 20 18 L 34 10' : turn === 'left' ? 'L 20 18 L 6 10' : 'L 20 6'
  const head = turn === 'right' ? 'M 28 8 L 34 10 L 30 15' : turn === 'left' ? 'M 12 8 L 6 10 L 10 15' : 'M 15 11 L 20 5 L 25 11'
  return (
    <svg aria-hidden="true" viewBox="0 0 40 40" className="size-7 shrink-0 rtl:-scale-x-100">
      <circle cx="20" cy="33" r="3.5" fill="var(--color-basalt)" />
      <path d={`M 20 33 ${exit}`} fill="none" stroke="var(--color-line)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <path className="tulip-path" d={`M 20 33 ${exit}`} fill="none" stroke="var(--color-basalt)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1} />
      <path className="tulip-head opacity-0" d={head} fill="none" stroke="var(--color-basalt)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

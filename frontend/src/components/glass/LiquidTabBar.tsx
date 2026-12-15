import type { LucideIcon } from 'lucide-react'
import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { useLanguage } from '../../i18n/useLanguage'
import { fx } from '../../lib/haptics'
import { useTheme } from '../../lib/theme'
import { LensRenderer } from './lensRenderer'

export interface TabItem {
  label: string
  to: string
  Icon: LucideIcon
  /** Other screens that belong to this tab (the passport sits under Profile). */
  includes?: readonly string[]
}

// The canvas reaches past the bar: a lifted droplet is taller than the bar, like on iOS.
const MX = 12
const MY = 20
const DRAG_START = 5
/** How far past an end tab the droplet may be pulled. */
const RUBBER_MAX = 12

interface Sim {
  x: number
  vx: number
  targetX: number
  press: number
  vpress: number
  targetPress: number
  finger: number | null
  show: boolean
  ready: boolean
  /** A tap sends the droplet flying on its own (see FLIGHT below); a drag never does. */
  flight: { from: number; to: number; start: number; duration: number; lift0: number } | null
  /** The bar itself swells a little while touched and wobbles back: the whole slab is liquid. */
  bar: number
  vbar: number
  targetBar: number
}

// The flight, measured frame by frame from iOS 26 (60 fps screen recording of a tab tap):
//   ~35 ms   the droplet swells in place, the bar swells with it;
//   ~110 ms  per two tabs it travels on an S-curve (slow, fast, slow), stretched mid-way,
//            growing into a lifted lens taller than the bar as it nears the target;
//   ~100 ms  it lands big, overshoots a hair, and collapses to the resting pill; the rim colours
//            fade with the size. About 300 ms in all.
// Dev only: localStorage['glass-slow'] = '10' plays the physics ten times slower, to inspect frames.
const SLOW = import.meta.env.DEV ? Math.max(1, Number(localStorage.getItem('glass-slow') ?? 1) || 1) : 1
const FLIGHT_BASE_MS = 150
const FLIGHT_PER_TAB_MS = 55
const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2)
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

interface Geometry {
  slots: { cx: number; width: number }[]
  barW: number
  barH: number
}

/**
 * The tab bar with a liquid-glass droplet that is actually rendered: the icons and labels under it
 * are refracted by a WebGL lens (see lensRenderer.ts), it lifts and grows under the finger, follows
 * it on a spring, stretches with speed and lands on release. The frosted bar body is CSS
 * (styles/glass.css). Without WebGL the same physics drive a plain CSS droplet.
 */
export function LiquidTabBar({ tabs }: { tabs: readonly TabItem[] }) {
  const { t } = useTranslation()
  const { lang, dir } = useLanguage()
  const theme = useTheme()
  const { pathname } = useLocation()
  const navigate = useNavigate()

  const bar = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const fallbackDrop = useRef<HTMLSpanElement>(null)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const renderer = useRef<LensRenderer | null>(null)
  const geometry = useRef<Geometry>({ slots: [], barW: 0, barH: 0 })
  const sim = useRef<Sim>({ x: 0, vx: 0, targetX: 0, press: 0, vpress: 0, targetPress: 0, finger: null, show: false, ready: false, flight: null, bar: 0, vbar: 0, targetBar: 0 })
  const frame = useRef<number | null>(null)
  const [webgl, setWebgl] = useState(true)

  const routeActive = tabs.findIndex(({ to, includes = [] }) => [to, ...includes].some((path) => pathname === path || pathname.startsWith(`${path}/`)))
  // The tapped tab, right away: the page behind it renders as a transition and may take a few frames,
  // but the droplet leaves at once.
  const [heading, setHeading] = useState<number | null>(null)
  const active = heading ?? routeActive
  useEffect(() => {
    if (heading !== null && heading === routeActive) setHeading(null)
  }, [heading, routeActive])
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  // ── Drawing ──

  const draw = useCallback(() => {
    const { slots, barH, barW } = geometry.current
    const state = sim.current
    const slotWidth = slots[0]?.width ?? 0
    const speed = Math.abs(state.vx)
    const stretch = 1 + Math.min(speed / 2400, 0.28)
    const squash = 1 - Math.min(speed / 7000, 0.1)
    // The droplet never leaves the bar: as wide as it may get, its edges stay inside the bar's edges
    // (the canvas reaches only MX past them, so anything further out was cut off).
    const wide = ((slotWidth / 2 - 3) * (1 + 0.3 * state.press)) * stretch
    const halfW = barW > 0 ? Math.min(wide, barW / 2) : wide
    const x = barW > 0 ? Math.min(Math.max(state.x, halfW), barW - halfW) : state.x
    const restH = barH / 2 - 4
    const liftH = barH / 2 + 6
    const halfH = (restH + (liftH - restH) * state.press) * squash
    const lens = { x: x + MX, y: MY + barH / 2, halfW, halfH, press: Math.min(Math.max(state.press, 0), 1), show: state.show }

    // The whole bar breathes with the touch (a slab of liquid, not a frame around the droplet).
    if (bar.current) bar.current.style.transform = state.bar ? `scale(${1 + 0.028 * state.bar}, ${1 + 0.045 * state.bar})` : ''

    if (renderer.current) renderer.current.render(lens)
    else if (fallbackDrop.current) {
      const drop = fallbackDrop.current
      drop.style.opacity = state.show ? '1' : '0'
      drop.style.width = `${halfW * 2}px`
      drop.style.height = `${halfH * 2}px`
      drop.style.transform = `translate(${x - halfW}px, ${barH / 2 - halfH}px)`
      drop.toggleAttribute('data-pressed', state.press > 0.5)
    }
  }, [])

  const step = useCallback((dt: number, now: number) => {
    const state = sim.current
    const k = 420
    const c = 2 * Math.sqrt(k) * 0.66
    const flight = state.flight
    if (flight && state.finger === null) {
      // On its own: an S-curve across, lifting into a lens on the way, landing big.
      const p = Math.min(1, (now - flight.start) / flight.duration)
      const next = flight.from + (flight.to - flight.from) * easeInOut(p)
      state.vx = (next - state.x) / Math.max(dt, 1 / 240)
      state.x = next
      state.press = flight.lift0 + (1 - flight.lift0) * smoothstep(0.1, 0.75, p)
      state.vpress = 0
      if (p >= 1) {
        // Landed: collapse to the resting pill on a bouncy spring (the overshoot and wobble).
        state.flight = null
        state.vx = 0
        state.targetPress = 0
        state.vpress = -1.5
      }
    } else if (state.finger !== null) {
      // Under the finger: follow closely, but with mass (a droplet, not a cursor).
      const next = state.x + (state.finger - state.x) * Math.min(1, dt * 26)
      state.vx = (next - state.x) / Math.max(dt, 1 / 240)
      state.x = next
    } else if (reduceMotion) {
      state.x = state.targetX
      state.vx = 0
    } else {
      const ax = k * (state.targetX - state.x) - c * state.vx
      state.vx += ax * dt
      state.x += state.vx * dt
    }
    if (!state.flight) {
      // Press: a bouncier spring, so the droplet wobbles as it lifts and settles.
      const kp = 420
      const cp = 2 * Math.sqrt(kp) * 0.42
      const ap = kp * (state.targetPress - state.press) - cp * state.vpress
      state.vpress += ap * dt
      state.press += state.vpress * dt
    }
    // The bar: swells while touched or while the droplet flies, jiggles back.
    state.targetBar = state.finger !== null || state.targetPress > 0 || state.flight ? 1 : 0
    const kb = 520
    const cb = 2 * Math.sqrt(kb) * 0.32
    state.vbar += (kb * (state.targetBar - state.bar) - cb * state.vbar) * dt
    state.bar += state.vbar * dt
    if (reduceMotion) {
      state.press = state.targetPress
      state.vpress = 0
      state.bar = 0
      state.vbar = 0
    }
  }, [reduceMotion])

  const kick = useCallback(() => {
    if (frame.current !== null) return
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 1 / 30) / SLOW
      last = now
      step(dt, now)
      draw()
      const state = sim.current
      const moving = state.finger !== null || state.flight !== null
        || Math.abs(state.targetX - state.x) > 0.05 || Math.abs(state.vx) > 0.5
        || Math.abs(state.targetPress - state.press) > 0.002 || Math.abs(state.vpress) > 0.01
        || Math.abs(state.targetBar - state.bar) > 0.002 || Math.abs(state.vbar) > 0.01
      frame.current = moving ? requestAnimationFrame(tick) : null
      if (!moving) {
        state.x = state.targetX
        state.press = state.targetPress
        state.bar = state.targetBar
        draw()
      }
    }
    frame.current = requestAnimationFrame(tick)
  }, [draw, step])

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null // or a remount (React StrictMode) would think a loop is still running
  }, [])

  // ── The tab row as a texture ──

  const generation = useRef(0)
  // Decoded icon images by their markup (colour included): decoding is the slow part, do it once.
  const iconCache = useRef(new Map<string, HTMLImageElement>())

  const paintContent = useCallback(async () => {
    const element = bar.current
    const renderer_ = renderer.current
    if (!element || !renderer_) return
    const run = ++generation.current
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    const { barW, barH } = geometry.current
    const source = document.createElement('canvas')
    source.width = Math.round((barW + MX * 2) * dpr)
    source.height = Math.round((barH + MY * 2) * dpr)
    const context = source.getContext('2d')!
    context.scale(dpr, dpr)

    // Positions in the bar's own layout. The bar may be swollen (a scale transform) right now, so
    // screen rectangles are divided back by that scale; otherwise the row would be painted off-centre.
    const box = element.getBoundingClientRect()
    const scaleX = box.width / element.offsetWidth || 1
    const scaleY = box.height / element.offsetHeight || 1
    const local = (rect: DOMRect) => ({
      x: (rect.left - box.left) / scaleX,
      y: (rect.top - box.top) / scaleY,
      width: rect.width / scaleX,
      height: rect.height / scaleY,
    })

    const icons = buttons.current.map((button) => {
      const svg = button?.querySelector('svg')
      if (!svg) return null
      const color = getComputedStyle(svg).color
      const markup = new XMLSerializer().serializeToString(svg).replaceAll('currentColor', color)
      let image = iconCache.current.get(markup)
      if (!image) {
        image = new Image()
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
        iconCache.current.set(markup, image)
      }
      return { image, rect: local(svg.getBoundingClientRect()) }
    })
    const labels = buttons.current.map((button) => {
      const label = button?.querySelector('[data-label]')
      if (!label) return null
      const style = getComputedStyle(label)
      return { text: label.textContent ?? '', style, rect: local(label.getBoundingClientRect()) }
    })
    // Only new images wait for decoding; cached ones are drawn in the same frame.
    const pending = icons.filter((icon) => icon && !icon.image.complete).map((icon) => icon!.image.decode().catch(() => undefined))
    if (pending.length) await Promise.all(pending)
    if (run !== generation.current) return

    context.direction = dir
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    icons.forEach((icon) => {
      if (icon) context.drawImage(icon.image, icon.rect.x + MX, icon.rect.y + MY, icon.rect.width, icon.rect.height)
    })
    labels.forEach((label) => {
      if (!label) return
      context.font = `${label.style.fontWeight} ${label.style.fontSize} ${label.style.fontFamily}`
      context.fillStyle = label.style.color
      context.fillText(label.text, label.rect.x + MX + label.rect.width / 2, label.rect.y + MY + label.rect.height / 2, label.rect.width - 8)
    })
    renderer_.setContent(source, theme === 'dark')
    draw()
  }, [dir, draw, theme])

  // ── Setup and measuring ──

  useLayoutEffect(() => {
    if (!canvas.current) return
    renderer.current = LensRenderer.create(canvas.current)
    if (!renderer.current) setWebgl(false)
  }, [])

  const measure = useCallback(() => {
    const element = bar.current
    if (!element) return
    // Layout size, not the screen box: the bar may be mid-swell (scaled) when this runs.
    const width = element.offsetWidth
    const height = element.offsetHeight
    geometry.current = {
      barW: width,
      barH: height,
      slots: buttons.current.map((button) => ({
        cx: (button?.offsetLeft ?? 0) + (button?.offsetWidth ?? 0) / 2,
        width: button?.offsetWidth ?? 0,
      })),
    }
    renderer.current?.resize(width + MX * 2, height + MY * 2, Math.min(window.devicePixelRatio || 1, 3))
  }, [])

  useLayoutEffect(() => {
    measure()
    const observer = new ResizeObserver(() => {
      measure()
      void paintContent()
    })
    if (bar.current) observer.observe(bar.current)
    return () => observer.disconnect()
  }, [measure, paintContent])

  // Repaint the row when the current tab, theme or language changes (colours and text differ).
  useEffect(() => {
    void document.fonts.ready.then(() => paintContent())
  }, [active, theme, lang, paintContent, webgl])

  // Follow the current tab. The first time, appear in place rather than fly in. After a tap the
  // droplet flies there on its own; after a drag it is already there and just settles.
  useEffect(() => {
    const state = sim.current
    const slot = geometry.current.slots[active]
    state.show = active >= 0
    if (slot) {
      state.targetX = slot.cx
      if (!state.ready) {
        state.x = slot.cx
        state.ready = true
      } else if (state.finger === null && Math.abs(slot.cx - state.x) > 1 && !reduceMotion) {
        const from = state.x
        const tabsAcross = Math.abs(slot.cx - from) / Math.max(geometry.current.slots[0]?.width ?? 1, 1)
        state.flight = {
          from,
          to: slot.cx,
          start: performance.now(),
          duration: (FLIGHT_BASE_MS + FLIGHT_PER_TAB_MS * Math.max(1, tabsAcross)) * SLOW,
          lift0: Math.max(0, Math.min(state.press, 1)),
        }
      }
    }
    kick()
  }, [active, kick, lang, reduceMotion])

  // The new page renders as a transition: React yields to the droplet's animation frames instead of
  // blocking them, so a long flight stays smooth while the page is built.
  const goTo = (index: number) => {
    setHeading(index)
    startTransition(() => {
      void navigate(tabs[index].to)
    })
  }

  // ── Touch: press, drag, land ──

  const gesture = useRef<{ startX: number; dragging: boolean; index: number; pointerId: number } | null>(null)
  const suppressClick = useRef(false)

  const localX = (clientX: number) => clientX - (bar.current?.getBoundingClientRect().left ?? 0)
  const indexAt = (x: number) => {
    const { slots } = geometry.current
    let best = 0
    slots.forEach((slot, index) => {
      if (Math.abs(x - slot.cx) < Math.abs(x - slots[best].cx)) best = index
    })
    return best
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const x = localX(event.clientX)
    gesture.current = { startX: event.clientX, dragging: false, index: indexAt(x), pointerId: event.pointerId }
    const state = sim.current
    state.targetPress = 1
    state.show = true
    kick()
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = gesture.current
    if (!state || event.pointerId !== state.pointerId) return
    if (!state.dragging && Math.abs(event.clientX - state.startX) < DRAG_START) return
    if (!state.dragging) {
      state.dragging = true
      try {
        bar.current?.setPointerCapture(event.pointerId)
      } catch {
        // synthetic or already-ended pointers cannot be captured; the drag still works
      }
    }
    const { slots } = geometry.current
    const x = localX(event.clientX)
    const lo = Math.min(...slots.map((slot) => slot.cx))
    const hi = Math.max(...slots.map((slot) => slot.cx))
    // Past the end tabs it resists, like rubber, and gives only a few pixels however far the finger
    // (or a mouse on a wide screen) goes.
    const rubber = (distance: number) => Math.min(Math.sqrt(distance) * 3, RUBBER_MAX)
    sim.current.finger = x < lo ? lo - rubber(lo - x) : x > hi ? hi + rubber(x - hi) : x
    kick()
    const index = indexAt(x)
    if (index !== state.index) {
      state.index = index
      fx.tick()
    }
  }

  const release = (go: boolean) => {
    const state = gesture.current
    gesture.current = null
    const physics = sim.current
    physics.finger = null
    physics.targetPress = 0
    physics.show = active >= 0 || Boolean(state?.dragging && go)
    if (state?.dragging) {
      suppressClick.current = true
      const slot = geometry.current.slots[state.index]
      if (slot) physics.targetX = slot.cx
      if (go && state.index !== active) {
        fx.press()
        goTo(state.index)
      }
    }
    kick()
  }

  return (
    <nav
      aria-label={t('nav.label')}
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center overflow-x-clip px-3 pb-[calc(env(safe-area-inset-bottom)+8px)]"
    >
      <div
        ref={bar}
        className="glass pointer-events-auto relative grid h-16 w-full max-w-[26rem] touch-none grid-cols-4 px-1 select-none [-webkit-touch-callout:none]"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => release(true)}
        onPointerCancel={() => release(false)}
        onContextMenu={(event) => event.preventDefault()}
      >
        <span aria-hidden="true" className="glass-body" />
        <span aria-hidden="true" className="glass-lens" />
        <span aria-hidden="true" className="glass-sheen" />
        {!webgl && <span ref={fallbackDrop} aria-hidden="true" className="glass-drop" style={{ top: 0, bottom: 'auto' }} />}

        {tabs.map(({ label, to, Icon }, index) => {
          const isActive = index === active
          return (
            <button
              key={to}
              ref={(element) => {
                buttons.current[index] = element
              }}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                if (suppressClick.current) {
                  suppressClick.current = false
                  return
                }
                if (!isActive) goTo(index)
              }}
              // With WebGL the row is drawn by the lens canvas; the buttons stay for touch, focus and screen readers.
              className={`relative z-10 flex min-w-0 flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold transition-opacity ${
                isActive ? 'text-signal-ink dark:text-signal' : 'text-basalt/80'
              } ${webgl ? '[&>*]:opacity-0' : ''}`}
            >
              <Icon aria-hidden="true" className="size-[22px]" strokeWidth={isActive ? 2.1 : 1.75} />
              <span data-label className="max-w-full truncate px-1">{t(label)}</span>
            </button>
          )
        })}

        <canvas
          ref={canvas}
          aria-hidden="true"
          className={`pointer-events-none absolute z-20 ${webgl ? '' : 'hidden'}`}
          style={{ left: -MX, top: -MY, width: `calc(100% + ${MX * 2}px)`, height: `calc(100% + ${MY * 2}px)` }}
        />
        <span aria-hidden="true" className="glass-rim" />
      </div>
    </nav>
  )
}

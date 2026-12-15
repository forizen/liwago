import { useEffect } from 'react'
import type { RefObject } from 'react'
import { fx, isNativeShell } from './haptics'

// iOS-style "swipe from the edge to go back".
//
// Safari in a browser tab already does this itself. The home-screen app (standalone PWA) and the
// native debug shell do not: there iOS gives no back gesture at all, so we draw it ourselves.
// Like iOS, it works on pushed screens (a place, a route, settings…), not on the tab roots, and it
// starts from the leading edge: the left one, the right one in Arabic.

const EDGE = 24          // px from the edge where the gesture may start
const LOCK = 10          // px of movement before we decide: back swipe or scroll
const COMPLETE = 0.33    // share of the width past which a release goes back
const FLICK = 0.45       // px/ms: a quick flick goes back even if short
const SETTLE_MS = 220

const isIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 && !/Android/.test(navigator.userAgent))

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

/** On where iOS has no back gesture of its own. `localStorage['swipe-back'] = 'on'` forces it for testing. */
export function swipeBackSupported(): boolean {
  if (localStorage.getItem('swipe-back') === 'on') return true
  return isIOS() && (isStandalone() || isNativeShell)
}

interface Options {
  /** The page element that follows the finger. */
  page: RefObject<HTMLElement | null>
  /** Whether this screen can go back (not a tab root, and there is history). */
  enabled: boolean
  rtl: boolean
  onBack: () => void
}

export function useSwipeBack({ page, enabled, rtl, onBack }: Options) {
  useEffect(() => {
    if (!enabled || !swipeBackSupported()) return

    let start: { x: number; y: number; time: number } | null = null
    let locked = false
    let passed = false
    let dx = 0
    const sign = rtl ? -1 : 1

    const reset = () => {
      start = null
      locked = false
      passed = false
      dx = 0
    }

    const style = (offset: number, animate: boolean) => {
      const element = page.current
      if (!element) return
      element.style.transition = animate ? `transform ${SETTLE_MS}ms cubic-bezier(0.32, 0.72, 0, 1)` : 'none'
      element.style.transform = offset ? `translateX(${offset * sign}px)` : ''
      element.style.boxShadow = offset ? `${-12 * sign}px 0 32px rgb(0 0 0 / 0.18)` : ''
    }

    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return
      const touch = event.touches[0]
      const fromEdge = rtl ? window.innerWidth - touch.clientX : touch.clientX
      if (fromEdge > EDGE) return
      // Not from inside sheets, dialogs or the intro film: they have their own gestures.
      if (event.target instanceof Element && event.target.closest('[role="dialog"], [data-vaul-drawer]')) return
      start = { x: touch.clientX, y: touch.clientY, time: event.timeStamp }
    }

    const onMove = (event: TouchEvent) => {
      if (!start) return
      const touch = event.touches[0]
      const moved = (touch.clientX - start.x) * sign
      const vertical = Math.abs(touch.clientY - start.y)
      if (!locked) {
        if (vertical > LOCK && vertical > moved) return reset() // a scroll, not ours
        if (moved < LOCK) return
        locked = true
      }
      event.preventDefault() // the page must not scroll while it is being pulled
      dx = Math.max(0, moved)
      style(dx, false)
      const past = dx > window.innerWidth * COMPLETE
      if (past !== passed) {
        passed = past
        fx.tick() // you feel the point of no return, like the system gesture
      }
    }

    const onEnd = (event: TouchEvent) => {
      if (!start) return
      const elapsed = Math.max(1, event.timeStamp - start.time)
      const back = locked && (dx > window.innerWidth * COMPLETE || (dx > 40 && dx / elapsed > FLICK))
      if (back) {
        style(window.innerWidth, true)
        window.setTimeout(onBack, SETTLE_MS - 40)
      } else if (locked) {
        style(0, true)
      }
      reset()
    }

    const onCancel = () => {
      if (locked) style(0, true)
      reset()
    }

    document.addEventListener('touchstart', onStart, { passive: true })
    document.addEventListener('touchmove', onMove, { passive: false })
    document.addEventListener('touchend', onEnd, { passive: true })
    document.addEventListener('touchcancel', onCancel, { passive: true })
    return () => {
      document.removeEventListener('touchstart', onStart)
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend', onEnd)
      document.removeEventListener('touchcancel', onCancel)
    }
  }, [page, enabled, rtl, onBack])
}

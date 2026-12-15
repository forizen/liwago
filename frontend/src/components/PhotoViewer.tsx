import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, UIEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { formatNumber } from '../i18n/format'

export interface ViewerPhoto {
  url: string
  alt: string
  /** Who took it, shown under the photo ("Photo: …"). */
  credit?: string
}

/** How far down a photo has to be pulled to close the viewer. */
const CLOSE_DISTANCE = 110

/**
 * Photos on the whole screen, one at a time: swipe or the arrows (also ← → on a keyboard) to move,
 * the cross, Esc or a pull down to close. Sideways it is a native scroll-snap strip, so a swipe feels
 * like any photo app and nothing can get stuck between two photos.
 */
export function PhotoViewer({ photos, start = 0, onClose }: { photos: ViewerPhoto[]; start?: number; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const rtl = i18n.dir() === 'rtl'
  const root = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLUListElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const [index, setIndex] = useState(start)
  const [pull, setPull] = useState(0)
  const drag = useRef<{ x: number; y: number; id: number; vertical: boolean | null } | null>(null)
  const count = photos.length

  // Open on the photo that was tapped, without an animated scroll across the ones before it.
  useLayoutEffect(() => {
    const element = strip.current
    if (element) element.scrollLeft = (rtl ? -1 : 1) * start * element.clientWidth
  }, [start, rtl])

  // The page under it stays put; focus goes in, and back to where it was when the viewer closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    closeButton.current?.focus()
    return () => {
      document.body.style.overflow = overflow
      before?.focus?.()
    }
  }, [])

  function go(to: number) {
    const element = strip.current
    if (!element) return
    const target = Math.min(count - 1, Math.max(0, to))
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    setIndex(target)
    element.scrollTo({ left: (rtl ? -1 : 1) * target * element.clientWidth, behavior: reduce ? 'instant' : 'smooth' })
  }

  function onScroll(event: UIEvent<HTMLUListElement>) {
    const { scrollLeft, clientWidth } = event.currentTarget
    setIndex(Math.round(Math.abs(scrollLeft) / Math.max(1, clientWidth)))
  }

  // Keys and focus are caught on the window, before anything else sees them: the viewer may open over a
  // bottom sheet (the map's place card), whose own focus trap and Esc would otherwise take them.
  const keys = useRef<(event: KeyboardEvent) => void>(() => {})
  keys.current = (event: KeyboardEvent) => {
    const element = root.current
    if (!element) return
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    } else if (event.key === 'ArrowRight') go(index + (rtl ? -1 : 1))
    else if (event.key === 'ArrowLeft') go(index + (rtl ? 1 : -1))
    else if (event.key === 'Tab') {
      // Keep Tab inside the viewer.
      const focusable = [...element.querySelectorAll<HTMLElement>('button:not([disabled])')]
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const inside = element.contains(document.activeElement)
      if (event.shiftKey && (!inside || document.activeElement === first)) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
        event.preventDefault()
        first?.focus()
      }
    }
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keys.current(event)
    // A sheet underneath pulls focus back into itself on focusin/focusout; focus moving within the viewer is ours.
    const onFocus = (event: FocusEvent) => {
      const element = root.current
      const within = (node: EventTarget | null) => node instanceof Node && Boolean(element?.contains(node))
      if (within(event.target) || within(event.relatedTarget)) event.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('focusin', onFocus, true)
    window.addEventListener('focusout', onFocus, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('focusin', onFocus, true)
      window.removeEventListener('focusout', onFocus, true)
    }
  }, [])

  // A pull down closes; sideways is left to the strip's own scrolling.
  function onPointerDown(event: ReactPointerEvent) {
    if (event.pointerType === 'mouse') return
    drag.current = { x: event.clientX, y: event.clientY, id: event.pointerId, vertical: null }
  }
  function onPointerMove(event: ReactPointerEvent) {
    const state = drag.current
    if (!state || state.id !== event.pointerId) return
    const dx = event.clientX - state.x
    const dy = event.clientY - state.y
    if (state.vertical === null && Math.hypot(dx, dy) > 8) state.vertical = Math.abs(dy) > Math.abs(dx) && dy > 0
    if (state.vertical) setPull(Math.max(0, dy))
  }
  function onPointerEnd() {
    const state = drag.current
    drag.current = null
    if (state?.vertical && pull > CLOSE_DISTANCE) onClose()
    else setPull(0)
  }

  const current = photos[Math.min(index, count - 1)]
  const arrow = 'absolute top-1/2 z-10 hidden size-12 -translate-y-1/2 place-items-center rounded-full bg-night/55 text-snow backdrop-blur-sm transition-[background-color,opacity] hover:bg-night/80 disabled:pointer-events-none disabled:opacity-0 sm:grid'

  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={t('photos.viewer')}
      // A sheet underneath must not start its own drag from here, and its modal turns pointer events off on <body>.
      data-vaul-no-drag=""
      className="theme-light pointer-events-auto fixed inset-0 z-[60] flex flex-col text-snow"
    >
      {/* The dark fades as a photo is pulled down, showing the page it will close back to. */}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-night" style={{ opacity: 1 - Math.min(pull / 400, 0.6) }} />
      <div className="flex items-center justify-between gap-3 px-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <span aria-live="polite" className="ps-2 text-sm font-semibold text-snow/80 tabular-nums">
          {count > 1 && t('common.pageOf', { page: formatNumber(index + 1), total: formatNumber(count) })}
        </span>
        <button
          ref={closeButton}
          type="button"
          aria-label={t('common.close')}
          onClick={onClose}
          className="grid size-11 place-items-center rounded-full bg-snow/10 transition-colors hover:bg-snow/20"
        >
          <X aria-hidden="true" className="size-5" strokeWidth={2} />
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
        <ul
          ref={strip}
          onScroll={onScroll}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          className="no-scrollbar flex size-full touch-pan-x snap-x snap-mandatory overflow-x-auto overscroll-contain"
          style={{ transform: pull ? `translateY(${pull}px) scale(${1 - Math.min(pull / 2000, 0.15)})` : undefined, transition: pull ? 'none' : 'transform 0.25s ease-out' }}
        >
          {photos.map((photo, slide) => (
            <li key={`${photo.url}-${slide}`} className="grid size-full shrink-0 snap-center snap-always place-items-center p-2 sm:p-6">
              <img
                src={photo.url}
                alt={photo.alt}
                draggable={false}
                loading={Math.abs(slide - start) <= 1 ? 'eager' : 'lazy'}
                className="max-h-full max-w-full rounded-md object-contain select-none"
              />
            </li>
          ))}
        </ul>
        {count > 1 && (
          <>
            <button type="button" aria-label={t('photos.previous')} disabled={index === 0} onClick={() => go(index - 1)} className={`${arrow} start-4`}>
              <ChevronLeft aria-hidden="true" className="size-6 rtl:-scale-x-100" strokeWidth={2} />
            </button>
            <button type="button" aria-label={t('photos.next')} disabled={index >= count - 1} onClick={() => go(index + 1)} className={`${arrow} end-4`}>
              <ChevronRight aria-hidden="true" className="size-6 rtl:-scale-x-100" strokeWidth={2} />
            </button>
          </>
        )}
      </div>

      <div className="min-h-14 px-5 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))] text-center">
        {current?.credit && (
          <p dir="auto" className="text-sm text-snow/75">{t('place.photoCredit', { credit: current.credit })}</p>
        )}
        {count > 1 && (
          <div aria-hidden="true" className="mt-2 flex justify-center gap-1.5">
            {photos.map((photo, dot) => (
              <span key={`${photo.url}-${dot}`} className={`h-1.5 rounded-full transition-all ${dot === index ? 'w-4 bg-snow' : 'w-1.5 bg-snow/35'}`} />
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

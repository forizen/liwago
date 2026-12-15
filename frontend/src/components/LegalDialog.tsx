import { LoaderCircle, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { LegalDoc } from '../pages/legal/LegalDocument'

// The long texts load only when someone opens them.
const LegalDocument = lazy(() => import('../pages/legal/LegalDocument').then(({ LegalDocument }) => ({ default: LegalDocument })))

/**
 * The Privacy Policy (or the Terms) over the screen, without leaving it: the check-in underneath keeps its
 * step and its ticked boxes. Like the photo viewer it may open over a bottom sheet (the map's place card),
 * so keys and focus are caught on the window, before the sheet's own focus trap and Esc see them.
 */
export function LegalDialog({ doc, onClose }: { doc: LegalDoc; onClose: () => void }) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  }, [onClose])

  // Set up before focus moves in below: a sheet underneath would otherwise take that very first focus back.
  useEffect(() => {
    const within = (node: EventTarget | null) => node instanceof Node && Boolean(root.current?.contains(node))
    const onKey = (event: KeyboardEvent) => {
      const element = root.current
      if (!element) return
      event.stopPropagation()
      if (event.key === 'Escape') {
        event.preventDefault()
        close.current()
      } else if (event.key === 'Tab') {
        // Keep Tab inside the dialog.
        const focusable = [...element.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex="0"]')]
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
    // A sheet underneath pulls focus back into itself on focusin/focusout; focus moving within the dialog is ours.
    const onFocus = (event: FocusEvent) => {
      if (within(event.target) || within(event.relatedTarget)) event.stopPropagation()
    }
    // The sheet's scroll lock cancels wheel and touch scrolling outside it; the text here must still scroll.
    const onScrollInput = (event: Event) => {
      if (within(event.target)) event.stopPropagation()
    }
    const scrollInput = { capture: true, passive: true }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('focusin', onFocus, true)
    window.addEventListener('focusout', onFocus, true)
    window.addEventListener('wheel', onScrollInput, scrollInput)
    window.addEventListener('touchmove', onScrollInput, scrollInput)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('focusin', onFocus, true)
      window.removeEventListener('focusout', onFocus, true)
      window.removeEventListener('wheel', onScrollInput, scrollInput)
      window.removeEventListener('touchmove', onScrollInput, scrollInput)
    }
  }, [])

  // The page under it stays put; focus goes in, and back to where it was when the dialog closes.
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

  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      // A sheet underneath must not start its own drag from here, and its modal turns pointer events off on <body>.
      data-vaul-no-drag=""
      onClick={(event) => event.target === event.currentTarget && onClose()}
      className="pointer-events-auto fixed inset-0 z-[60] flex justify-center bg-night/40 sm:items-center sm:p-6"
    >
      <div className="flex size-full flex-col bg-paper sm:h-auto sm:max-h-full sm:max-w-2xl sm:rounded-xl sm:shadow-sheet">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line ps-4 pe-2 pt-[env(safe-area-inset-top)] sm:pt-0">
          <h2 id={titleId} className="py-3 font-display text-lg font-semibold text-basalt">{t(`legal.${doc}`)}</h2>
          <button
            ref={closeButton}
            type="button"
            aria-label={t('common.close')}
            onClick={onClose}
            className="grid size-11 shrink-0 place-items-center rounded-full text-haze transition-colors hover:bg-chalk hover:text-basalt"
          >
            <X aria-hidden="true" className="size-5" strokeWidth={1.75} />
          </button>
        </div>
        {/* Focusable, so the text scrolls with the arrow keys too. */}
        <div
          tabIndex={0}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] focus-visible:-outline-offset-2"
        >
          <Suspense
            fallback={(
              <p role="status" className="flex justify-center py-10 text-haze">
                <LoaderCircle aria-hidden="true" className="size-6 animate-spin" strokeWidth={1.75} />
                <span className="sr-only">{t('legal.loading')}</span>
              </p>
            )}
          >
            <LegalDocument doc={doc} inDialog />
          </Suspense>
        </div>
      </div>
    </div>,
    document.body,
  )
}

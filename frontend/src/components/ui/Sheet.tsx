import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Drawer } from 'vaul'
import { useKeyboardInset } from '../../lib/useKeyboardInset'

interface SheetProps {
  title: string
  children: ReactNode
  onClose: () => void
  closeLabel?: string
}

/** Bottom sheet with drag-to-dismiss. Mounted = open. */
export function Sheet({ title, children, onClose, closeLabel }: SheetProps) {
  const { t } = useTranslation()
  const bodyRef = useRef<HTMLDivElement>(null)
  // vaul's own keyboard handling (repositionInputs) lifts the sheet by the keyboard's height while iOS also
  // pans the page to the field: the sheet went up twice, its top and the field off the screen. Instead the
  // sheet stands on the keyboard and fits the room above it.
  const keyboard = useKeyboardInset()
  useEffect(() => {
    const field = document.activeElement
    if (!keyboard || !(field instanceof HTMLElement) || !bodyRef.current?.contains(field)) return
    const frame = requestAnimationFrame(() => field.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [keyboard])

  return (
    <Drawer.Root open repositionInputs={false} onOpenChange={(open) => !open && onClose()}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-night/30" />
        <Drawer.Content
          aria-describedby={undefined}
          style={keyboard ? { bottom: keyboard.bottom, maxHeight: Math.min(keyboard.height - 12, window.innerHeight * 0.88) } : undefined}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-xl bg-paper shadow-sheet outline-none"
        >
          <div aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line" />
          <div className="flex items-start justify-between gap-3 px-4 pt-3 pb-2">
            <Drawer.Title className="font-display text-xl font-semibold text-basalt">{title}</Drawer.Title>
            <Drawer.Close
              aria-label={closeLabel ?? t('common.close')}
              className="-me-1 grid size-9 shrink-0 place-items-center rounded-full text-haze transition-colors hover:bg-chalk hover:text-basalt"
            >
              <X aria-hidden="true" className="size-5" strokeWidth={1.75} />
            </Drawer.Close>
          </div>
          <div ref={bodyRef} className="overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">{children}</div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  )
}

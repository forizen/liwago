import { useEffect, useState } from 'react'

export interface KeyboardInset {
  /** From the bottom of the layout viewport up to the keyboard's top edge: `bottom` for a fixed panel. */
  bottom: number
  /** The room left above the keyboard. */
  height: number
}

/**
 * The on-screen keyboard. iOS Safari (and Android Chrome by default) don't shrink the page for it: the
 * keyboard covers the bottom of the layout viewport, and to show a focused field the browser may also pan
 * the visual viewport up (`offsetTop`). A panel fixed to the bottom has to account for both, or it ends up
 * behind the keyboard, or pushed up twice with its top off the screen. Null while no keyboard is open.
 */
export function useKeyboardInset(): KeyboardInset | null {
  const [inset, setInset] = useState<KeyboardInset | null>(null)

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const update = () => {
      // A pinch zoom shrinks the visual viewport too, and a few pixels are browser bars settling.
      const open = viewport.scale < 1.01 && window.innerHeight - viewport.height > 80
      const next = open
        ? { bottom: Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)), height: Math.round(viewport.height) }
        : null
      setInset((previous) => (previous?.bottom === next?.bottom && previous?.height === next?.height ? previous : next))
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [])

  return inset
}

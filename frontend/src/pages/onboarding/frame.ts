import { useEffect, useState } from 'react'

/**
 * The wide cut of the film: landscape and at least a small tablet wide. Decided by the shape of the window, never by
 * the device: a laptop, a desktop window, a tablet or a phone on its side all get it; a phone upright, a tablet upright
 * or a tall narrow window keep the tall cut.
 */
const wideQuery = '(min-aspect-ratio: 5/4) and (min-width: 640px)'

export function useWideFrame() {
  const [wide, setWide] = useState(() => window.matchMedia(wideQuery).matches)
  useEffect(() => {
    const media = window.matchMedia(wideQuery)
    const update = () => setWide(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return wide
}

/** Reduced motion: no camera flights, no screen shakes, no tilting world; the story is told in cuts and fades. */
export function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

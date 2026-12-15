import { fx, isNativeShell } from './haptics'

/**
 * Native shell only: give the app's own motion a physical side without touching every component.
 * Presses click, pins thud as they land, entrances leave a light texture, page changes tick.
 * The onboarding film (role="dialog") does its own haptics and is skipped here.
 */
export function installMotionHaptics() {
  if (!isNativeShell) return

  const inFilm = (target: EventTarget | null) => target instanceof Element && target.closest('[role="dialog"]') !== null

  document.addEventListener('pointerdown', (event) => {
    if (inFilm(event.target)) return
    if (event.target instanceof Element && event.target.closest('button, a, [role="button"], label, input, select')) fx.press()
  }, { passive: true })

  let lastRise = 0
  document.addEventListener('animationstart', (event) => {
    if (inFilm(event.target)) return
    switch (event.animationName) {
      case 'page-in':
        fx.tick()
        break
      case 'drop-in':
        // Felt when the pin hits the ground (~60% into the drop keyframes).
        setTimeout(() => fx.land(0.7), 220)
        break
      case 'rise-in': {
        // Staggered entrances: a light texture, but never a buzz.
        const now = performance.now()
        if (now - lastRise > 35) {
          lastRise = now
          fx.land(0.2)
        }
        break
      }
    }
  })
}

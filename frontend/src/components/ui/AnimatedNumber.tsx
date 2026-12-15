import { animate, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { formatNumber } from '../../i18n/format'
import { fx } from '../../lib/haptics'

interface AnimatedNumberProps {
  value: number
  /** Count up from this value on first render (e.g. 0 on the passport cover). Default: no intro. */
  from?: number
  duration?: number
  /** Lets the caller wrap the formatted number, e.g. into "{{value}} XP". */
  render?: (formatted: string) => string
  /** Fires when the value goes up, so the caller can pulse something. */
  onIncrease?: () => void
}

/** Rolls the number to its new value instead of swapping it. */
export function AnimatedNumber({ value, from, duration = 0.9, render = (text) => text, onIncrease }: AnimatedNumberProps) {
  const reduceMotion = useReducedMotion()
  const [shown, setShown] = useState(from ?? value)
  const current = useRef(from ?? value)

  useEffect(() => {
    const start = current.current
    if (start === value) return
    if (value > start) onIncrease?.()
    if (reduceMotion) {
      current.current = value
      setShown(value)
      return
    }
    // A roll of about a dozen clicks, whatever the size of the jump (native shell only does anything).
    const notch = Math.max(1, Math.abs(value - start) / 12)
    let lastNotch = Math.floor(start / notch)
    const controls = animate(start, value, {
      duration,
      ease: [0.23, 1, 0.32, 1],
      onUpdate: (latest) => {
        const currentNotch = Math.floor(latest / notch)
        if (currentNotch !== lastNotch) {
          lastNotch = currentNotch
          fx.tick()
        }
        current.current = latest
        setShown(Math.round(latest))
      },
    })
    return () => controls.stop()
  }, [value, duration, reduceMotion, onIncrease])

  return <span className="tabular-nums">{render(formatNumber(shown))}</span>
}

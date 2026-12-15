import gsap from 'gsap'
import { Pointer } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { fx } from '../../lib/haptics'

interface HintProps {
  children: ReactNode
  /** dark: on light scenes. light: on dark scenes. */
  tone?: 'dark' | 'light'
  className?: string
  style?: CSSProperties
}

/**
 * What to do next, said where it happens: a solid pill with a pointer that floats next to the target.
 * If the viewer does nothing for a few seconds it nudges (shake + haptic tick), so nobody sits
 * looking at a film that seems frozen.
 */
export function Hint({ children, tone = 'dark', className = '', style }: HintProps) {
  const ref = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    const nudge = setInterval(() => {
      if (!ref.current) return
      gsap.fromTo(ref.current, { scale: 1 }, { scale: 1.08, duration: 0.14, yoyo: true, repeat: 3, ease: 'power1.inOut' })
      fx.tick()
    }, 4500)
    return () => clearInterval(nudge)
  }, [])

  return (
    <p
      ref={ref}
      role="status"
      style={style}
      className={`hint pointer-events-none flex w-fit items-center gap-2 rounded-full px-4 py-2.5 text-[15px] font-semibold whitespace-nowrap shadow-float motion-safe:animate-[hint-bob_2.4s_ease-in-out_infinite] ${tone === 'dark' ? 'bg-night text-snow' : 'bg-snow text-night'} ${className}`}
    >
      <Pointer aria-hidden="true" className="size-4 shrink-0 text-signal" strokeWidth={2.25} />
      {children}
    </p>
  )
}

/** Rings spreading out of a target: "tap here". */
export function TapRings({ className = '' }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`pointer-events-none absolute inset-0 ${className}`}>
      <span className="absolute inset-0 rounded-full border-2 border-signal motion-safe:animate-[ring-out_1.6s_var(--ease-out)_infinite]" />
      <span className="absolute inset-0 rounded-full border-2 border-signal motion-safe:animate-[ring-out_1.6s_var(--ease-out)_0.8s_infinite]" />
    </span>
  )
}

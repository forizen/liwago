import { useEffect, useState } from 'react'

interface ProgressBarProps {
  value: number
  max: number
  label: string
  tone?: 'onDark' | 'onLight'
}

export function ProgressBar({ value, max, label, tone = 'onLight' }: ProgressBarProps) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 1
  // Start empty and fill on mount, so progress reads as something that happened.
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(ratio))
    return () => cancelAnimationFrame(frame)
  }, [ratio])

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={`h-1.5 w-full overflow-hidden rounded-full ${tone === 'onDark' ? 'bg-snow/15' : 'bg-line'}`}
    >
      <div
        className={`h-full w-full origin-left rounded-full transition-transform duration-1000 ease-out motion-reduce:duration-0 rtl:origin-right ${tone === 'onDark' ? 'bg-signal' : 'bg-olive'}`}
        style={{ transform: `scaleX(${shown})` }}
      />
    </div>
  )
}

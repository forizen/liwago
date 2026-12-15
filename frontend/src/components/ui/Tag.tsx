import type { ReactNode } from 'react'

type Tone = 'neutral' | 'sand' | 'signal' | 'olive'

const tones: Record<Tone, string> = {
  neutral: 'bg-chalk text-haze border border-line',
  sand: 'bg-dune text-basalt',
  signal: 'bg-signal/15 text-signal-ink',
  olive: 'bg-olive text-snow',
}

export function Tag({ children, tone = 'neutral', icon }: { children: ReactNode; tone?: Tone; icon?: ReactNode }) {
  return (
    <span className={`inline-flex h-6 items-center gap-1 rounded-sm px-2 text-xs font-medium ${tones[tone]}`}>
      {icon}
      {children}
    </span>
  )
}

import { Lock, TicketPercent } from 'lucide-react'
import type { Reward } from '../../types'

const rarityFace: Record<Reward['rarity'], { bg: string; fg: string; sun: string }> = {
  common: { bg: 'var(--color-sand)', fg: 'var(--color-olive)', sun: 'var(--color-signal)' },
  rare: { bg: 'var(--color-olive)', fg: 'var(--color-sand)', sun: 'var(--color-signal)' },
  legendary: { bg: 'var(--color-night)', fg: 'var(--color-signal)', sun: 'var(--color-snow)' },
}

/** Die-cut car sticker (sticker rewards) or a punched ticket (offer rewards). */
export function Sticker({ reward, seed }: { reward: Reward; seed: number }) {
  const tilt = ((seed * 23) % 7) - 3

  if (reward.state === 'locked') {
    return (
      <div className="grid aspect-[5/4] place-items-center rounded-lg border-2 border-dashed border-dune-deep text-dune-deep">
        <Lock aria-hidden="true" className="size-6" strokeWidth={1.75} />
      </div>
    )
  }

  const face = rarityFace[reward.rarity]
  const faded = reward.state === 'redeemed' ? 'opacity-70' : ''

  if (reward.kind === 'offer') {
    return (
      <div className={`relative aspect-[5/4] ${faded}`} style={{ transform: `rotate(${tilt}deg)` }}>
        <div
          className="grid size-full place-items-center rounded-md shadow-float"
          style={{
            background: face.bg,
            color: face.fg,
            // Ticket notches on both sides.
            mask: 'radial-gradient(circle 9px at 0 50%, transparent 98%, #000) left / 51% 100% no-repeat, radial-gradient(circle 9px at 100% 50%, transparent 98%, #000) right / 51% 100% no-repeat',
          }}
        >
          <TicketPercent aria-hidden="true" className="size-9" strokeWidth={1.5} />
        </div>
      </div>
    )
  }

  return (
    <div className={`rounded-xl bg-paper p-1.5 shadow-float ${faded}`} style={{ transform: `rotate(${tilt}deg)` }}>
      <svg viewBox="0 0 120 96" aria-hidden="true" className="block w-full rounded-lg" style={{ background: face.bg }}>
        <circle cx="84" cy="34" r="13" fill={face.sun} />
        <path d="M0 70 C 22 52, 38 50, 58 64 S 96 52, 120 60 V 96 H 0 Z" fill={face.fg} opacity="0.55" />
        <path d="M0 80 C 26 64, 50 66, 70 76 S 104 70, 120 74 V 96 H 0 Z" fill={face.fg} />
      </svg>
    </div>
  )
}

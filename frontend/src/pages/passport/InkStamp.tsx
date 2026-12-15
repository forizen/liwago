import { useId } from 'react'
import type { ReactNode } from 'react'
import type { StampFrame, StampMotif } from '../../lib/stampArt'

interface InkStampProps {
  name: string
  date?: string
  motif: StampMotif
  frame: StampFrame
  collected: boolean
  /** Index used to vary rotation and ink so a page of stamps does not look machine-made. */
  seed: number
}

const inks = ['var(--color-ink-1)', 'var(--color-ink-2)', 'var(--color-ink-3)']

/**
 * A place's stamp. Every place has its own picture and outline, so the passport reads as a page of
 * different stamps. Not collected yet, it is a faint dashed outline of the same stamp: you see what
 * you are going for.
 */
export function InkStamp({ name, date, motif, frame, collected, seed }: InkStampProps) {
  const id = useId().replace(/:/g, '')
  const rotation = ((seed * 37) % 15) - 7
  const ink = inks[seed % inks.length]
  const label = stampLabel(name)

  if (!collected) {
    return (
      <div className="relative aspect-square w-full text-dune-deep">
        <svg viewBox="0 0 100 100" className="absolute inset-0 size-full" aria-hidden="true">
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
            <Outline frame={frame} strokeWidth={2} strokeDasharray="5 4" />
            <g strokeWidth={2.2}>{motifs[motif]}</g>
          </g>
        </svg>
      </div>
    )
  }

  return (
    <div className="relative aspect-square w-full" style={{ transform: `rotate(${rotation}deg)`, color: ink }}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full" aria-hidden="true">
        <defs>
          {/* Uneven ink: noise erodes the strokes like a real rubber stamp. */}
          <filter id={`ink-${id}`}>
            <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed={seed + 3} result="noise" />
            <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.3 1.55" result="mask" />
            <feComposite in="SourceGraphic" in2="mask" operator="in" />
          </filter>
          <path id={`top-${id}`} d="M 21 50 A 29 29 0 0 1 79 50" />
          <path id={`bottom-${id}`} d="M 19 50 A 31 31 0 0 0 81 50" />
        </defs>
        <g filter={`url(#ink-${id})`} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
          <Outline frame={frame} strokeWidth={3.5} />
          <InnerOutline frame={frame} />
          <g strokeWidth={2.4}>{motifs[motif]}</g>
          <text fill="currentColor" stroke="none" fontSize={label.length > 13 ? 7.6 : 9} fontWeight="600" letterSpacing="0.4" className="font-display">
            <textPath href={`#top-${id}`} startOffset="50%" textAnchor="middle">
              {label}
            </textPath>
          </text>
          {date && (
            <text fill="currentColor" stroke="none" fontSize="7.5" fontWeight="500" letterSpacing="0.3">
              <textPath href={`#bottom-${id}`} startOffset="50%" textAnchor="middle" dominantBaseline="hanging">
                {date}
              </textPath>
            </text>
          )}
        </g>
      </svg>
    </div>
  )
}

/**
 * The name runs along the top arc, which holds about 16 letters at the small size. Longer names keep
 * whole words, like a real stamp would ("Liwa Heritage"); the full name is printed under the stamp.
 */
function stampLabel(name: string) {
  if (name.length <= 16) return name
  const words = name.split(/\s+/)
  let label = words[0]
  for (const word of words.slice(1)) {
    if (`${label} ${word}`.length > 16) break
    label = `${label} ${word}`
  }
  return label.length > 16 ? `${label.slice(0, 15)}…` : label
}

function Outline({ frame, strokeWidth, strokeDasharray }: { frame: StampFrame; strokeWidth: number; strokeDasharray?: string }) {
  const props = { strokeWidth, strokeDasharray }
  switch (frame) {
    case 'circle':
      return <circle cx="50" cy="50" r="46" {...props} />
    case 'scalloped':
      return <path d={scallopPath} {...props} />
    case 'octagon':
      return <polygon points={polygon(8, 47, 22.5)} {...props} />
    case 'square':
      return <rect x="5" y="5" width="90" height="90" rx="16" {...props} />
  }
}

function InnerOutline({ frame }: { frame: StampFrame }) {
  switch (frame) {
    case 'octagon':
      return <polygon points={polygon(8, 42, 22.5)} strokeWidth={1.2} />
    case 'square':
      return <rect x="10.5" y="10.5" width="79" height="79" rx="11" strokeWidth={1.2} />
    default:
      return <circle cx="50" cy="50" r="40" strokeWidth={1.2} />
  }
}

function polygon(sides: number, radius: number, offsetDeg: number) {
  return Array.from({ length: sides }, (_, i) => {
    const angle = ((360 / sides) * i + offsetDeg) * (Math.PI / 180)
    return `${(50 + radius * Math.cos(angle)).toFixed(2)},${(50 + radius * Math.sin(angle)).toFixed(2)}`
  }).join(' ')
}

// A postmark edge: 20 small arcs around the circle.
const scallopPath = (() => {
  const bumps = 20
  const radius = 44
  const points = Array.from({ length: bumps + 1 }, (_, i) => {
    const angle = ((2 * Math.PI) / bumps) * i
    return [50 + radius * Math.cos(angle), 50 + radius * Math.sin(angle)]
  })
  const bump = (2 * Math.PI * radius) / bumps / 2 + 0.4
  return points
    .map(([x, y], i) => (i === 0 ? `M ${x.toFixed(2)} ${y.toFixed(2)}` : `A ${bump.toFixed(2)} ${bump.toFixed(2)} 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`))
    .join(' ')
})()

// Line drawings for the middle of the stamp, inside the box x 30–70, y 34–66 (clear of the lettering).
const motifs: Record<StampMotif, ReactNode> = {
  // Mudbrick walls, two towers, crenellations, an arched gate.
  fort: (
    <>
      <path d="M 30 64 H 70" />
      <path d="M 32 64 V 42 H 40 V 64 M 60 64 V 40 H 68 V 64" />
      <path d="M 40 48 H 42 V 45 H 46 V 48 H 48 V 45 H 52 V 48 H 54 V 45 H 58 V 48 H 60" />
      <path d="M 46 64 V 58 A 4 4 0 0 1 54 58 V 64" />
    </>
  ),
  // A towering dune: the crest line, its shadow side and a low sun.
  dune: (
    <>
      <path d="M 28 64 H 72" />
      <path d="M 30 64 C 38 60 44 44 55 37 C 61 46 65 56 70 64" />
      <path d="M 55 37 C 53 47 51 56 49 64" />
      <circle cx="39" cy="42" r="3.5" />
    </>
  ),
  // Date palm on a sand mound, with a cluster of dates.
  palms: (
    <>
      <path d="M 31 64 C 42 59 58 59 69 64" />
      <path d="M 49 61 C 49 54 50 47 52 41" />
      <path d="M 52 41 C 46 37 39 39 36 45 M 52 41 C 58 36 65 38 67 44 M 52 41 C 48 34 43 32 38 34 M 52 41 C 56 34 62 32 66 34" />
      <path d="M 49 45 l 0.1 0 M 52 46 l 0.1 0" strokeWidth={3.2} />
    </>
  ),
  // A dallah, the Arabic coffee pot.
  cafe: (
    <>
      <path d="M 43 64 H 59 L 57 53 C 57 49 55 47 53 46 V 42 H 49 V 46 C 47 47 45 49 45 53 Z" />
      <path d="M 48 42 C 48 37 54 37 54 42 M 51 37 V 34" />
      <path d="M 45 51 C 39 49 37 45 35 40 L 39 41" />
      <path d="M 57 48 C 63 49 63 57 58 59" />
    </>
  ),
  // Sadu weaving: a woven band of zigzags.
  workshop: (
    <>
      <path d="M 30 41 H 70 M 30 61 H 70" />
      <path d="M 30 57 L 36 45 L 42 57 L 48 45 L 54 57 L 60 45 L 66 57 L 70 49" />
      <path d="M 36 51 l 0.1 0 M 48 51 l 0.1 0 M 60 51 l 0.1 0" strokeWidth={3} />
    </>
  ),
  // A shop front with a scalloped awning.
  shop: (
    <>
      <path d="M 34 46 L 37 39 H 63 L 66 46 Z" />
      <path d="M 34 46 Q 38 50 42 46 Q 46 50 50 46 Q 54 50 58 46 Q 62 50 66 46" />
      <path d="M 37 49 V 64 H 63 V 49 M 46 64 V 55 H 54 V 64" />
    </>
  ),
  // A hidden place: a gem over the shimmer of a mirage.
  mirage: (
    <>
      <path d="M 43 38 H 57 L 62 44 L 50 56 L 38 44 Z M 38 44 H 62 M 46 38 L 50 44 L 54 38" />
      <path d="M 31 60 Q 35.5 57 40 60 T 49 60 T 58 60 T 67 60" />
      <path d="M 36 65 Q 40.5 62 45 65 T 54 65 T 63 65" />
    </>
  ),
  // A desert camp tent.
  tent: (
    <>
      <path d="M 28 64 H 72" />
      <path d="M 32 64 L 50 38 L 68 64" />
      <path d="M 45 64 L 50 53 L 55 64 M 50 38 L 47 34 M 50 38 L 53 34" />
    </>
  ),
  // A viewpoint: the sun over the dune line.
  horizon: (
    <>
      <path d="M 38 56 A 12 12 0 0 1 62 56" />
      <path d="M 50 40 V 36 M 39 45 L 36 42 M 61 45 L 64 42" />
      <path d="M 29 56 H 71" />
      <path d="M 30 63 C 39 59 45 60 50 63 C 56 59 64 59 70 63" />
    </>
  ),
}

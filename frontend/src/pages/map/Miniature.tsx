import { partnerColors } from '../../lib/partnerColors'
import type { LucideIcon } from 'lucide-react'
import type { Miniature as MiniatureKind, PartnerColor } from '../../types'

/**
 * Illustrated map icons in the app's palette. White outline + soft shadow so they read on any
 * basemap, day or night. Landmarks get one from us; a business can pay for one (the paid tier).
 */
export function Miniature({ kind, size = 56, flat = false }: { kind: MiniatureKind; size?: number; flat?: boolean }) {
  // flat: inside a badge or disc, which already has its own shadow.
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" width={size} height={size} className={flat ? '' : 'drop-shadow-[0_4px_6px_rgb(28_33_30/0.35)]'}>
      <g stroke="#fffdf8" strokeWidth="5" strokeLinejoin="round" paintOrder="stroke">
        {art[kind]}
      </g>
    </svg>
  )
}

const art: Record<MiniatureKind, React.ReactNode> = {
  // Moreeb: a towering dune, lit side and shadow side, a flag on the crest.
  dune: (
    <>
      <path d="M 4 54 C 14 50, 20 22, 34 14 C 44 24, 52 44, 60 54 Z" fill="#e3b46c" />
      <path d="M 34 14 C 44 24, 52 44, 60 54 L 40 54 C 40 40, 38 26, 34 14 Z" fill="#c98f45" stroke="none" />
      <path d="M 34 14 V 4" stroke="var(--color-night)" strokeWidth="2" />
      <path d="M 34 4 L 44 7 L 34 10 Z" fill="var(--color-signal)" stroke="none" />
    </>
  ),
  // Liwa Fort: mudbrick walls, two round towers, crenellations, a dark gate.
  fort: (
    <>
      <path d="M 6 56 V 26 H 58 V 56 Z" fill="#d1a76d" />
      <rect x="4" y="16" width="14" height="40" rx="6" fill="#bf9358" />
      <rect x="46" y="12" width="14" height="44" rx="6" fill="#bf9358" />
      <path d="M 26 56 V 42 a 6 6 0 0 1 12 0 V 56 Z" fill="var(--color-olive-deep)" stroke="none" />
      <path d="M 9 26 h 4 M 50 22 h 4 M 24 34 h 4 M 36 34 h 4" stroke="#8f6a3c" strokeWidth="2" />
    </>
  ),
  // The oasis: three date palms on a sand mound.
  palms: (
    <>
      <path d="M 4 56 C 18 46, 46 46, 60 56 Z" fill="#e3c38a" />
      {[[18, 22], [32, 12], [46, 24]].map(([x, top], i) => (
        <g key={i}>
          <path d={`M ${x} 52 C ${x - 1} 42, ${x + 2} ${top + 12}, ${x} ${top + 4}`} fill="none" stroke="#7a5631" strokeWidth="3.5" />
          <path d={`M ${x} ${top + 4} C ${x - 10} ${top - 2}, ${x - 14} ${top + 6}, ${x - 15} ${top + 12} C ${x - 8} ${top + 6}, ${x - 4} ${top + 5}, ${x} ${top + 4} C ${x + 10} ${top - 2}, ${x + 14} ${top + 6}, ${x + 15} ${top + 12} C ${x + 8} ${top + 6}, ${x + 4} ${top + 5}, ${x} ${top + 4} C ${x - 4} ${top - 8}, ${x + 6} ${top - 9}, ${x + 9} ${top - 4} C ${x + 4} ${top - 4}, ${x + 2} ${top - 2}, ${x} ${top + 4} Z`} fill="#6f8f3a" />
        </g>
      ))}
    </>
  ),
  // A café: a small house with a striped awning and steam from a coffee cup.
  cafe: (
    <>
      <rect x="10" y="26" width="44" height="30" rx="3" fill="#f3e6cc" />
      <path d="M 6 28 L 12 16 H 52 L 58 28 Z" fill="var(--color-signal)" />
      <path d="M 18 16 L 16 28 M 30 16 V 28 M 42 16 L 44 28" stroke="#fffdf8" strokeWidth="3" />
      <rect x="18" y="36" width="12" height="20" rx="2" fill="var(--color-olive-deep)" stroke="none" />
      <path d="M 36 40 h 12 v 6 a 6 6 0 0 1 -12 0 Z" fill="#fffdf8" stroke="var(--color-night)" strokeWidth="1.5" />
      <path d="M 40 36 c -2 -3 2 -4 0 -7 M 44 36 c -2 -3 2 -4 0 -7" stroke="#b9a98d" strokeWidth="1.5" fill="none" />
    </>
  ),
  // A watchtower: a tall round mudbrick tower, slit windows, crenellated top.
  tower: (
    <>
      <path d="M 10 58 C 22 52, 42 52, 54 58 Z" fill="#e3c38a" />
      <path d="M 22 56 L 24 18 H 40 L 42 56 Z" fill="#d1a76d" />
      <path d="M 32 18 H 40 L 42 56 H 33 Z" fill="#bf9358" stroke="none" />
      <path d="M 21 18 V 10 h 5 v 4 h 4 v -4 h 4 v 4 h 4 v -4 h 5 V 18 Z" fill="#c99c60" />
      <path d="M 31 26 v 6 M 31 40 v 6" stroke="var(--color-olive-deep)" strokeWidth="2.5" />
    </>
  ),
  // The Gulf shore: a sand strip, two waves, a sunshade.
  beach: (
    <>
      <path d="M 4 42 C 20 36, 44 36, 60 42 V 58 H 4 Z" fill="#5aa8b8" />
      <path d="M 4 50 C 20 44, 44 46, 60 52 V 58 H 4 Z" fill="#e8cf98" stroke="none" />
      <path d="M 10 42 c 4 -3 8 -3 12 0 M 34 40 c 4 -3 8 -3 12 0" stroke="#fffdf8" strokeWidth="2" fill="none" />
      <path d="M 40 50 L 30 22" stroke="var(--color-night)" strokeWidth="2" />
      <path d="M 14 28 C 20 14, 40 12, 46 18 Z" fill="var(--color-signal)" />
    </>
  ),
  // A museum: columns under a pediment, on steps.
  museum: (
    <>
      <path d="M 6 24 L 32 8 L 58 24 Z" fill="#c98f45" />
      <rect x="8" y="50" width="48" height="6" rx="1" fill="#bf9358" />
      {[14, 26, 38, 50].map((x) => <rect key={x} x={x - 3} y="26" width="6" height="24" fill="#f3e6cc" />)}
      <rect x="6" y="24" width="52" height="4" fill="#d1a76d" stroke="none" />
    </>
  ),
  // A mosque: a dome with a crescent and a minaret beside it.
  mosque: (
    <>
      <rect x="10" y="34" width="34" height="22" rx="2" fill="#f3e6cc" />
      <path d="M 12 34 C 12 18, 42 18, 42 34 Z" fill="#6f8f8a" />
      <path d="M 27 18 v -6" stroke="var(--color-night)" strokeWidth="1.5" />
      <rect x="46" y="14" width="8" height="42" rx="2" fill="#f3e6cc" />
      <path d="M 46 14 L 50 6 L 54 14 Z" fill="#6f8f8a" />
      <path d="M 22 56 V 46 a 5 5 0 0 1 10 0 V 56 Z" fill="var(--color-olive-deep)" stroke="none" />
    </>
  ),
  // A camel, side on, on a low dune.
  camels: (
    <>
      <path d="M 4 58 C 18 50, 46 50, 60 58 Z" fill="#e3c38a" />
      <path d="M 12 40 C 12 30, 18 24, 24 28 C 28 20, 36 20, 38 28 C 42 26, 46 18, 50 16 C 54 14, 58 16, 58 20 L 54 22 C 50 26, 50 34, 46 40 Z" fill="#b98a52" />
      <path d="M 16 40 V 54 M 22 40 V 54 M 38 40 V 54 M 44 40 V 54" stroke="#8f6a3c" strokeWidth="3.5" strokeLinecap="round" />
    </>
  ),
  // A souq stall: striped awning over baskets of spice.
  market: (
    <>
      <rect x="10" y="28" width="44" height="28" rx="2" fill="#f3e6cc" />
      <path d="M 6 30 L 10 14 H 54 L 58 30 Z" fill="#c0563a" />
      <path d="M 21 14 L 19 30 M 32 14 V 30 M 43 14 L 45 30" stroke="#fffdf8" strokeWidth="3" />
      <path d="M 14 56 C 14 44, 26 44, 26 56 Z M 28 56 C 28 46, 38 46, 38 56 Z M 40 56 C 40 44, 52 44, 52 56 Z" fill="var(--color-signal)" />
      <path d="M 28 56 C 28 46, 38 46, 38 56 Z" fill="#c98f45" />
    </>
  ),
  // A park: two round trees on grass, a bench.
  park: (
    <>
      <path d="M 4 56 C 18 48, 46 48, 60 56 Z" fill="#9db86a" />
      <path d="M 20 54 V 36 M 42 54 V 30" stroke="#7a5631" strokeWidth="3.5" />
      <circle cx="20" cy="30" r="11" fill="#6f8f3a" />
      <circle cx="42" cy="22" r="13" fill="#5f8034" />
      <path d="M 26 50 h 12" stroke="#7a5631" strokeWidth="3" />
    </>
  ),
}

/**
 * A place on the map as a photo, the way big maps show landmarks: a round photo with a white ring
 * and a coloured outer ring (so a sand photo still stands out on a sand map), a shadow, a tail to
 * the exact point, and the illustrated icon as a badge. Paid partners get a bigger bubble and the
 * accent ring. Without a photo it falls back to the illustration alone.
 */
export function PhotoPin({ photo, kind, Icon, paid, color, ring }: {
  photo?: string
  kind?: MiniatureKind // the illustration badge (landmarks, partners); without it, the category icon
  Icon?: LucideIcon
  paid: boolean
  color?: PartnerColor
  ring: string
}) {
  const partner = color ? partnerColors[color] : undefined
  if (!photo) {
    // No photo: the illustration as a small symbol in a ringed disc, the same shape as a photo pin but
    // smaller, so a drawing never outweighs the map around it.
    if (!kind) return null
    return (
      <span className="relative flex flex-col items-center drop-shadow-[0_3px_6px_rgb(28_33_30/0.35)]">
        <span className={`block rounded-full p-[1.5px] size-7 ${partner ? partner.ring : ring}`}>
          <span className="grid size-full place-items-center rounded-full bg-snow">
            <Miniature kind={kind} size={17} flat />
          </span>
        </span>
        <span aria-hidden="true" className={`-mt-px h-0 w-0 border-x-[4px] border-t-[5px] border-x-transparent ${partner ? partner.tail : ringTail[ring] ?? 'border-t-olive'}`} />
      </span>
    )
  }
  const size = paid ? 'size-14' : 'size-[52px]'
  return (
    <span className="relative flex flex-col items-center drop-shadow-[0_4px_8px_rgb(28_33_30/0.35)]">
      <span className={`relative block ${size} rounded-full p-[2.5px] ${partner ? partner.ring : ring}`}>
        <span className="block size-full rounded-full bg-snow p-[2.5px]">
          <img src={photo} alt="" loading="lazy" className="size-full rounded-full bg-sand object-cover" />
        </span>
        <span className="absolute -end-1.5 -bottom-1 grid size-[26px] place-items-center rounded-full bg-snow shadow-float">
          {kind ? <Miniature kind={kind} size={22} /> : Icon && <Icon aria-hidden="true" className="size-3.5 text-night" strokeWidth={2.2} />}
        </span>
      </span>
      <span aria-hidden="true" className={`-mt-px h-0 w-0 border-x-[6px] border-t-[8px] border-x-transparent ${partner ? partner.tail : ringTail[ring] ?? 'border-t-olive'}`} />
    </span>
  )
}

const ringTail: Record<string, string> = {
  'bg-olive': 'border-t-olive',
  'bg-night': 'border-t-night',
}

import type { CSSProperties } from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { formatDate, formatNumber } from '../../i18n/format'
import { stampFrame, stampMotif } from '../../lib/stampArt'
import type { Place, Rarity, Stamp } from '../../types'
import { InkStamp } from './InkStamp'

// Inventory tiles carry their rarity as a coloured strip, like loot: grey, purple, gold.
const rarityStrip: Record<Rarity, string> = {
  common: 'bg-haze/70',
  rare: 'bg-pin-secret',
  legendary: 'bg-signal',
}
const rarityGlow: Record<Rarity, string> = {
  common: '',
  rare: 'bg-linear-to-t from-pin-secret/15 to-transparent',
  legendary: 'bg-linear-to-t from-signal/20 to-transparent',
}

function StampTileBody({ stamp, place, seed }: { stamp: Stamp; place: Place | undefined; seed: number }) {
  const rarity = place?.rarity ?? 'common'
  const collected = Boolean(stamp.collectedAt)
  return (
    <>
      {collected && rarityGlow[rarity] && <span aria-hidden="true" className={`absolute inset-x-0 bottom-0 h-2/3 ${rarityGlow[rarity]}`} />}
      <div className="relative w-full px-1.5">
        <InkStamp
          name={stamp.name}
          date={stamp.collectedAt ? formatDate(stamp.collectedAt) : undefined}
          motif={stampMotif(place)}
          frame={stampFrame(stamp.placeId)}
          collected={collected}
          seed={seed}
        />
      </div>
      <span dir="auto" className={`relative line-clamp-2 text-center text-xs leading-tight ${collected ? 'font-medium text-basalt' : 'text-basalt/55'}`}>
        {stamp.name}
      </span>
      <span aria-hidden="true" className={`absolute inset-x-0 bottom-0 h-1 ${collected ? rarityStrip[rarity] : 'bg-line'}`} />
    </>
  )
}

const tileClass = 'relative flex flex-col items-center gap-1.5 overflow-hidden rounded-md border border-line px-2 pt-3 pb-3.5'

export function StampGrid({ stamps, placeById }: { stamps: Stamp[]; placeById: Map<string, Place> }) {
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
      {stamps.map((stamp, index) => (
        <li
          key={stamp.id}
          className={`stagger animate-rise ${tileClass} ${stamp.collectedAt ? 'bg-paper' : 'bg-chalk/60'}`}
          style={{ '--i': Math.min(index, 12), '--stagger-base': '60ms' } as CSSProperties}
        >
          <StampTileBody stamp={stamp} place={placeById.get(stamp.placeId)} seed={index} />
        </li>
      ))}
    </ul>
  )
}

// How many stamps the row in the profile carries before the "all stamps" tile.
const rowLimit = 10

/**
 * One row of stamps that runs off the edge of the screen and fades out at its end: three and a half fit,
 * the half one says the row scrolls. With `to` (your own profile) any tile opens the whole collection and
 * the row stops at a "all stamps" tile; without it (a friend's page) the row simply holds them all.
 */
export function StampRow({ stamps, placeById, to, label }: { stamps: Stamp[]; placeById: Map<string, Place>; to?: string; label: string }) {
  const { t } = useTranslation()
  const shown = to ? stamps.slice(0, rowLimit) : stamps
  // gap-2 between tiles: three full tiles and a half one take the width less three gaps.
  const width = 'w-[calc((100%-1.5rem)/3.5)]'
  return (
    <ul
      aria-label={label}
      // A row of plain tiles has nothing to focus: the row itself takes the focus, so arrow keys scroll it.
      tabIndex={to ? undefined : 0}
      className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2 overflow-x-auto overscroll-x-contain px-4 pb-1 [mask-image:linear-gradient(to_right,#000_calc(100%-2.5rem),transparent)] rtl:[mask-image:linear-gradient(to_left,#000_calc(100%-2.5rem),transparent)]"
    >
      {shown.map((stamp, index) => {
        const tile = `h-full ${tileClass} ${stamp.collectedAt ? 'bg-paper' : 'bg-chalk/60'}`
        const body = <StampTileBody stamp={stamp} place={placeById.get(stamp.placeId)} seed={index} />
        return (
          <li key={stamp.id} className={`${width} shrink-0 snap-start`}>
            {to ? (
              <Link to={to} className={`transition-transform duration-150 ease-out active:scale-[0.97] ${tile}`}>{body}</Link>
            ) : (
              <div className={tile}>{body}</div>
            )}
          </li>
        )
      })}
      {to && stamps.length > shown.length && (
        <li className={`${width} shrink-0 snap-start`}>
          <Link
            to={to}
            className="flex h-full min-h-28 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-line px-2 text-center text-xs font-semibold text-basalt transition-transform duration-150 ease-out active:scale-[0.97]"
          >
            <span className="font-display text-lg font-bold tabular-nums">{formatNumber(stamps.length)}</span>
            <span className="inline-flex items-center gap-0.5">
              {t('passport.openAll')}
              <ChevronRight aria-hidden="true" className="size-3.5 rtl:-scale-x-100" strokeWidth={2} />
            </span>
          </Link>
        </li>
      )}
    </ul>
  )
}

import { Star } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { formatNumber } from '../i18n/format'

/** Star in the corner of a map pin: this business is in the season top. */
export function SeasonTopPinBadge({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute -end-1.5 -top-1.5 z-10 grid size-[18px] place-items-center rounded-full bg-signal ring-2 ring-paper shadow-float ${className}`}
    >
      <Star className="size-2.5 fill-night text-night" strokeWidth={2} />
    </span>
  )
}

/** "No. 2 in the season top" next to the category, linking to the ranking. */
export function SeasonTopTag({ rank }: { rank: number }) {
  const { t } = useTranslation()
  return (
    <Link
      to="/top"
      className="inline-flex h-6 items-center gap-1 rounded-sm bg-signal px-2 text-xs font-semibold text-night transition-transform duration-150 ease-out active:scale-[0.97]"
    >
      <Star aria-hidden="true" className="size-3.5 fill-night" strokeWidth={1.75} />
      {t('top.badge', { rank: formatNumber(rank) })}
    </Link>
  )
}

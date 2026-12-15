import { Star } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatNumber } from '../i18n/format'
import { fx } from '../lib/haptics'

interface StarButtonProps {
  count: number
  starred: boolean
  onToggle: () => void
  pending?: boolean
  /** Own routes can't be starred: the count is shown, the button is not. */
  disabled?: boolean
  size?: 'sm' | 'md'
}

/** One star per player per season. Shows the season's count next to it. */
export function StarButton({ count, starred, onToggle, pending = false, disabled = false, size = 'md' }: StarButtonProps) {
  const { t } = useTranslation()
  const height = size === 'sm' ? 'h-9 px-3' : 'min-h-11 px-4'

  if (disabled) {
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-md text-sm font-semibold text-haze tabular-nums ${height}`}>
        <Star aria-hidden="true" className="size-4" strokeWidth={1.75} />
        <span className="sr-only">{t('routes.starCount')}</span>
        {formatNumber(count)}
      </span>
    )
  }

  return (
    <button
      type="button"
      aria-pressed={starred}
      aria-label={t(starred ? 'routes.unstar' : 'routes.star', { count: formatNumber(count) })}
      disabled={pending}
      onClick={(event) => {
        event.stopPropagation()
        if (starred) fx.tick()
        else fx.sparkle()
        onToggle()
      }}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border text-sm font-semibold tabular-nums transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.95] disabled:opacity-60 ${height} ${
        starred ? 'border-signal bg-signal text-night' : 'border-line bg-paper text-basalt hover:bg-chalk'
      }`}
    >
      <Star
        aria-hidden="true"
        className={`size-4 transition-transform duration-200 ease-out ${starred ? 'scale-110 fill-night' : ''}`}
        strokeWidth={1.75}
      />
      {formatNumber(count)}
    </button>
  )
}

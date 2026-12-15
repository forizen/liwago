import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { usePlaces, useStamps } from '../../api/hooks'
import { StampGrid } from './StampTiles'
import { sortStamps } from './sortStamps'

/** The whole stamp collection: what you have, then what is still to find. Opened from the row in the profile. */
export function StampsPage() {
  const { t } = useTranslation()
  const { data: stamps = [] } = useStamps()
  const { data: places = [] } = usePlaces()
  const placeById = new Map(places.map((place) => [place.id, place]))
  const { owned, missing } = sortStamps(stamps)

  return (
    <div className="space-y-7">
      <header className="space-y-3">
        <Link to="/profile" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-olive dark:text-ink-1">
          <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
          {t('settings.backToProfile')}
        </Link>
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="font-display text-2xl font-bold">{t('passport.stamps')}</h1>
          <p className="text-sm text-haze tabular-nums">{t('passport.collected', { count: owned.length, total: stamps.length })}</p>
        </div>
      </header>

      <section aria-label={t('passport.stamps')}>
        {owned.length > 0 ? (
          <StampGrid stamps={owned} placeById={placeById} />
        ) : (
          <p className="rounded-lg bg-dune p-4 text-sm text-basalt/80">{t('passport.noStamps')}</p>
        )}
      </section>

      {missing.length > 0 && (
        <section aria-labelledby="stamps-to-find">
          <h2 id="stamps-to-find" className="mb-3 font-display text-lg font-semibold">{t('passport.toFind')}</h2>
          <StampGrid stamps={missing} placeById={placeById} />
        </section>
      )}
    </div>
  )
}

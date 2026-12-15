import { CalendarClock } from 'lucide-react'
import { categoryIcon } from '../lib/categoryIcon'
import { useTranslation } from 'react-i18next'
import type { Offer, PlaceCategory } from '../types'
import { Tag } from './ui/Tag'

export function PlaceCategoryBadge({ category }: { category: PlaceCategory }) {
  const { t } = useTranslation()
  const Icon = categoryIcon[category]
  return (
    <Tag tone="sand" icon={<Icon aria-hidden="true" className="size-3.5" strokeWidth={1.75} />}>
      {t(`place.category.${category}`)}
    </Tag>
  )
}

export function PlaceOffer({ offer }: { offer: Offer }) {
  const { t } = useTranslation()
  return (
    <div className="flex items-start gap-3 rounded-md border border-dashed border-dune-deep bg-chalk p-3">
      <div className="min-w-0 flex-1">
        <p dir="auto" className="text-sm font-semibold text-basalt">{offer.title}</p>
        {offer.offSeasonOnly && (
          <p className="mt-1 flex items-center gap-1 text-xs text-signal-ink">
            <CalendarClock aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
            {t('place.offSeason')}
          </p>
        )}
      </div>
    </div>
  )
}

import { Search, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { categoryIcon } from '../../lib/categoryIcon'
import { openMapSearch, useMapCategory } from './searchState'

/** The search box in the header over the map. A tap opens the full-screen search; a chosen category shows here. */
export function SearchBox() {
  const { t } = useTranslation()
  const [category, setCategory] = useMapCategory()
  const Icon = category ? categoryIcon[category] : Search

  return (
    <div className="flex h-9 min-w-0 flex-1 items-center rounded-full border border-line bg-paper shadow-float">
      <button
        type="button"
        onClick={openMapSearch}
        className={`flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 ps-3 text-start text-sm ${category ? 'pe-1 font-medium text-basalt' : 'pe-3 text-haze'}`}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
        <span className="truncate">{category ? t(`map.filters.${category}`) : t('map.search.placeholder')}</span>
      </button>
      {category && (
        <button
          type="button"
          aria-label={t('map.search.clearFilter')}
          onClick={() => setCategory(null)}
          className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-haze transition-colors hover:text-basalt"
        >
          <X aria-hidden="true" className="size-4" strokeWidth={2} />
        </button>
      )}
    </div>
  )
}

import { ChevronLeft, Lock, Search } from 'lucide-react'
import type { CSSProperties } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { categoryColor, categoryIcon } from '../../lib/categoryIcon'
import type { Place, PlaceCategory } from '../../types'
import { mapFilters } from './searchState'

interface MapSearchProps {
  places: Place[]
  category: PlaceCategory | null
  onCategory: (category: PlaceCategory | null) => void
  onPick: (place: Place) => void
  onClose: () => void
}

/** Full-screen search over the map: a query, the category filters, and the matching places. */
export function MapSearch({ places, category, onCategory, onPick, onClose }: MapSearchProps) {
  const { t, i18n } = useTranslation()
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    input.current?.focus()
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const results = useMemo(() => {
    const words = query.trim().toLocaleLowerCase(i18n.language).split(/\s+/).filter(Boolean)
    return places
      .filter((place) => !category || place.category === category)
      .filter((place) => {
        const text = `${place.name} ${place.description}`.toLocaleLowerCase(i18n.language)
        return words.every((word) => text.includes(word))
      })
      .sort((left, right) => left.name.localeCompare(right.name, i18n.language))
  }, [places, category, query, i18n.language])

  // Over everything, header and tab bar included (the map sits in its own stacking layer).
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t('map.search.title')} className="fixed inset-0 z-40 flex animate-page flex-col bg-chalk">
      <div className="pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-3 pt-2">
          <button
            type="button"
            aria-label={t('map.search.close')}
            onClick={onClose}
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-basalt transition-colors hover:bg-dune/60 active:scale-[0.96]"
          >
            <ChevronLeft aria-hidden="true" className="size-6 rtl:-scale-x-100" strokeWidth={1.75} />
          </button>
          <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-line bg-paper ps-3.5 pe-3 focus-within:border-olive">
            <Search aria-hidden="true" className="size-[18px] shrink-0 text-haze" strokeWidth={1.75} />
            <input
              ref={input}
              type="search"
              enterKeyHint="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('map.search.placeholder')}
              aria-label={t('map.search.placeholder')}
              className="min-w-0 flex-1 bg-transparent text-base text-basalt outline-none placeholder:text-haze"
            />
          </label>
        </div>

        <div role="group" aria-label={t('map.categoriesLabel')} className="no-scrollbar mx-auto flex max-w-3xl gap-1.5 overflow-x-auto px-3 py-3">
          {mapFilters.map((filter, index) => {
            const Icon = filter ? categoryIcon[filter] : null
            return (
              <button
                key={filter ?? 'all'}
                type="button"
                aria-pressed={category === filter}
                onClick={() => onCategory(filter)}
                style={{ '--i': index } as CSSProperties}
                className="stagger flex h-9 shrink-0 animate-rise cursor-pointer items-center gap-1.5 rounded-full border border-line bg-paper px-3 text-sm font-medium text-basalt transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.96] aria-pressed:border-olive aria-pressed:bg-olive aria-pressed:text-snow"
              >
                {Icon && <Icon aria-hidden="true" className="size-4" strokeWidth={1.75} />}
                {t(`map.filters.${filter ?? 'all'}`)}
              </button>
            )
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto border-t border-line">
        {results.length === 0 ? (
          <p role="status" className="mx-auto max-w-3xl px-5 py-8 text-center text-sm text-haze">{t('map.search.empty')}</p>
        ) : (
          <ul className="mx-auto max-w-3xl px-2 py-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            {results.map((place) => {
              const Icon = place.isLocked ? Lock : categoryIcon[place.category]
              return (
                <li key={place.id}>
                  <button
                    type="button"
                    onClick={() => onPick(place)}
                    className="flex w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 text-start transition-colors hover:bg-dune/60 active:bg-dune"
                  >
                    <span className={`grid size-9 shrink-0 place-items-center rounded-full text-snow ${place.isLocked ? 'bg-haze' : categoryColor[place.category]}`}>
                      <Icon aria-hidden="true" className="size-4" strokeWidth={2} />
                    </span>
                    <span className="min-w-0">
                      <span dir="auto" className="block truncate font-semibold text-basalt">{place.name}</span>
                      <span className="block truncate text-sm text-haze">{t(`place.category.${place.category}`)}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>,
    document.body,
  )
}

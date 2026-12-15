import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import type { PlaceCategory } from '../../types'

// The search box sits in the app header, the search screen and the places live in the map page:
// the box asks for the screen with an event; the chosen category is in the address (?category=).

const OPEN_EVENT = 'liwago:map-search'

export const mapFilters = [null, 'attraction', 'business', 'secret', 'camp'] as const

export function openMapSearch() {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

export function useMapSearchOpener(open: () => void) {
  useEffect(() => {
    window.addEventListener(OPEN_EVENT, open)
    return () => window.removeEventListener(OPEN_EVENT, open)
  }, [open])
}

/** The map's category filter, kept in the address so the header can show it too. */
export function useMapCategory() {
  const [params, setParams] = useSearchParams()
  const value = params.get('category')
  const category = mapFilters.find((filter) => filter !== null && filter === value) ?? null
  function setCategory(next: PlaceCategory | null) {
    setParams((current) => {
      const updated = new URLSearchParams(current)
      if (next) updated.set('category', next)
      else updated.delete('category')
      return updated
    }, { replace: true })
  }
  return [category, setCategory] as const
}

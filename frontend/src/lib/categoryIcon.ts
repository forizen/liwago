import { Gem, Landmark, Store, Tent, type LucideIcon } from 'lucide-react'
import type { PlaceCategory } from '../types'

export const categoryIcon: Record<PlaceCategory, LucideIcon> = {
  attraction: Landmark,
  business: Store,
  secret: Gem,
  camp: Tent,
}

/** Pin colour of each category, shared by the map and its search. */
export const categoryColor: Record<PlaceCategory, string> = {
  attraction: 'bg-olive',
  business: 'bg-night',
  secret: 'bg-pin-secret',
  camp: 'bg-pin-camp',
}

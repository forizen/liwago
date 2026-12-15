import i18n from '../../i18n'
import { formatNumber } from '../../i18n/format'
import type { Route } from '../../types'

/** "62 km" by road as the team measured it, or "≈ 34 km" when it is straight lines between the stops. */
export function routeDistance(route: Route): string {
  const km = i18n.t('routes.km', { value: formatNumber(Math.round(route.distanceKm ?? 0)) })
  return route.distanceIsEstimate ? i18n.t('routes.approximately', { value: km }) : km
}

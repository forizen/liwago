import { Clock, MapPin, Route as RouteIcon, Ruler, Truck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Tag } from '../../components/ui/Tag'
import { getLanguage } from '../../i18n'
import { languageDefinitions } from '../../i18n/languages'
import { formatDuration, formatNumber } from '../../i18n/format'
import { routeDistance } from './routeDistance'
import type { Route } from '../../types'

const level = { easy: 1, medium: 2, hard: 3 } as const
const iconProps = { 'aria-hidden': true, className: 'size-3.5', strokeWidth: 1.75 } as const

/** Duration, difficulty, stops and 4×4: what decides whether a route fits the day and the car. */
export function RouteFacts({ route, stops }: { route: Route; stops: number }) {
  const { t } = useTranslation()
  const stopsLabel = useStopsLabel(stops)

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Tag icon={<Clock {...iconProps} />}>{t(`routes.duration.${route.duration}`)}</Tag>
      <Tag icon={<DifficultyGauge value={level[route.difficulty]} />}>{t(`routes.difficulty.${route.difficulty}`)}</Tag>
      <Tag icon={<MapPin {...iconProps} />}>{stopsLabel}</Tag>
      {route.distanceKm !== undefined && <Tag icon={<Ruler {...iconProps} />}>{routeDistance(route)}</Tag>}
      {route.requires4x4 && <Tag tone="sand" icon={<Truck {...iconProps} />}>{t('place.requires4x4')}</Tag>}
    </div>
  )
}

/** Three bars, filled up to the difficulty. */
export function DifficultyGauge({ value }: { value: 1 | 2 | 3 }) {
  return (
    <span aria-hidden="true" className="flex h-3 items-end gap-[2px]">
      {[1, 2, 3].map((bar) => (
        <span key={bar} className={`w-[3px] rounded-[1px] ${bar <= value ? 'bg-basalt' : 'bg-line'}`} style={{ height: `${4 + bar * 2.5}px` }} />
      ))}
    </span>
  )
}

/**
 * The four numbers that decide a day, on a route card: how far, how long, how many stops, how hard.
 * Each sits in its own cell with an icon, so they read at a glance without labels.
 */
export function RouteStats({ route, stops }: { route: Route; stops: number }) {
  const { t } = useTranslation()
  const stopsLabel = useStopsLabel(stops)
  const cell = 'flex min-w-0 items-center gap-2 bg-paper px-3 py-2.5 text-sm font-semibold tabular-nums'
  const icon = 'size-4 shrink-0 text-haze'
  return (
    <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-4">
      <li className={cell}>
        <RouteIcon aria-hidden="true" className={icon} strokeWidth={1.75} />
        <span className="truncate">{route.distanceKm !== undefined ? routeDistance(route) : t('common.pendingValue')}</span>
      </li>
      <li className={cell}>
        <Clock aria-hidden="true" className={icon} strokeWidth={1.75} />
        <span className="truncate">{route.durationMin ? formatDuration(route.durationMin) : t(`routes.duration.${route.duration}`)}</span>
      </li>
      <li className={cell}>
        <MapPin aria-hidden="true" className={icon} strokeWidth={1.75} />
        <span className="truncate">{stopsLabel}</span>
      </li>
      <li className={cell}>
        <DifficultyGauge value={level[route.difficulty]} />
        <span className="truncate">{t(`routes.difficulty.${route.difficulty}`)}</span>
      </li>
    </ul>
  )
}

/** "4 stops" with the right plural, also in languages the browser has no plural rules for. */
function useStopsLabel(stops: number) {
  const { t } = useTranslation()
  const lang = getLanguage()
  const { pluralFallback } = languageDefinitions[lang]
  const value = formatNumber(stops)
  const plural = pluralFallback && !Intl.PluralRules.supportedLocalesOf(lang).length
    ? new Intl.PluralRules(pluralFallback).select(stops)
    : undefined
  return plural ? t(`routes.stops_${plural}`, { value }) : t('routes.stops', { count: stops, value })
}

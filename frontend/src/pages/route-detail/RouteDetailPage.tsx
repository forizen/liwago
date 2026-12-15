import { ArrowLeft, BadgeCheck, CircleAlert, Info, MapPinCheck, Navigation, Truck } from 'lucide-react'
import { lazy, Suspense } from 'react'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import { usePlaces, useRoute, useToggleRouteStar } from '../../api/hooks'
import { ReportButton } from '../../components/ReportButton'
import { StarButton } from '../../components/StarButton'
import { buttonClass } from '../../components/ui/button'
import { Tag } from '../../components/ui/Tag'
import { formatDistance, formatDriveTime } from '../../i18n/format'
import { categoryIcon } from '../../lib/categoryIcon'
import { routeDirectionsUrl, routeStops } from '../../lib/routeGeometry'
import type { RouteStop } from '../../lib/routeGeometry'
import { PhotoCollage } from '../../components/PhotoCollage'
import type { CollagePhoto } from '../../components/PhotoCollage'
import { RouteFacts } from '../routes/RouteFacts'
import { routeDistance } from '../routes/routeDistance'

// MapLibre is heavy: it loads with the map, not with the app.
const RouteMap = lazy(() => import('./RouteMap').then(({ RouteMap }) => ({ default: RouteMap })))

export function RouteDetailPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const { data: route, isPending, isError } = useRoute(id)
  const { data: places = [], isPending: placesPending } = usePlaces()
  const toggleStar = useToggleRouteStar()

  const back = (
    <Link to="/routes" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-olive dark:text-ink-1">
      <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
      {t('routes.back')}
    </Link>
  )

  if (isPending || placesPending) {
    return (
      <div aria-busy="true" className="space-y-4">
        {back}
        <div className="mx-6 aspect-[4/3] animate-pulse rounded-lg bg-dune/60 sm:mx-0" />
        <div className="h-8 w-2/3 animate-pulse rounded-md bg-dune/60" />
      </div>
    )
  }

  if (isError) {
    return (
      <div className="space-y-4">
        {back}
        <p className="flex gap-2 rounded-md border border-danger/30 bg-danger/5 p-4 text-sm">
          <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-danger" strokeWidth={1.75} />
          {t('routes.loadOneError')}
        </p>
      </div>
    )
  }

  const stops = routeStops(route, places)
  const points = stops.map((stop) => stop.place.location)
  const totalKm = stops.at(-1)?.totalKm ?? 0
  // Once the server has measured the legs (roads, sand, the author's track), no straight-line footnote.
  const straightLegs = stops.some((stop) => stop.order > 1 && !stop.leg)

  return (
    <article className="space-y-6">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          {back}
          <ReportButton target={{ type: 'route', id: route.id }} />
        </div>
        {/* One finger moves the map: on a phone it leaves a margin each side where the thumb scrolls the page. */}
        <div className="relative mx-6 aspect-[4/3] overflow-hidden rounded-lg bg-dune outline outline-1 -outline-offset-1 outline-basalt/10 sm:mx-0">
          <Suspense fallback={<div className="size-full animate-pulse bg-dune" />}>
            <RouteMap points={points} path={route.path} />
          </Suspense>
        </div>
      </div>

      <header className="space-y-3">
        <div>
          <h1 dir="auto" className="font-display text-2xl leading-tight font-bold text-balance">{route.title}</h1>
          <p className="mt-1 flex items-center gap-1 text-sm text-haze">
            {route.author.type === 'official' && <BadgeCheck aria-hidden="true" className="size-4 text-olive dark:text-ink-1" strokeWidth={1.75} />}
            {route.isMine ? t('routes.mine') : route.author.type === 'official' ? t('routes.official') : t('routes.byAuthor', { name: route.author.name })}
          </p>
        </div>
        <RouteFacts route={route} stops={stops.length} />
        {route.description && <p dir="auto" className="leading-relaxed text-basalt/80">{route.description}</p>}
      </header>

      <div className="flex gap-2">
        <a
          href={routeDirectionsUrl(points)}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={points.length === 0}
          className={`${buttonClass.primary} flex-1`}
        >
          <Navigation aria-hidden="true" className="size-4" strokeWidth={1.75} />
          {t('routes.start')}
        </a>
        <StarButton
          count={route.votes}
          starred={route.votedByMe ?? false}
          disabled={route.isMine}
          pending={toggleStar.isPending}
          onToggle={() => toggleStar.mutate({ id: route.id, starred: route.votedByMe ?? false })}
        />
      </div>

      {/* The route in pictures: its cover, then the photo of each stop on the way, in order. */}
      <PhotoCollage
        label={t('routes.photos')}
        photos={uniqueByUrl([
          ...(route.coverImageUrl ? [{ url: route.coverImageUrl, alt: route.title }] : []),
          ...stops.flatMap((stop) => (stop.place.photos[0] ? [{ url: stop.place.photos[0], alt: stop.place.name }] : [])),
        ])}
      />

      <section aria-labelledby="roadbook-title">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 id="roadbook-title" className="font-display text-lg font-semibold">{t('routes.roadbook')}</h2>
          {(route.distanceKm !== undefined || stops.length > 1) && (
            <p className="text-sm text-haze tabular-nums">
              {t('routes.totalDistance', { distance: route.distanceKm !== undefined ? routeDistance(route) : formatDistance(totalKm) })}
            </p>
          )}
        </div>
        <ol className="overflow-hidden rounded-lg border border-line bg-paper">
          {stops.map((stop, index) => (
            <RoadbookRow
              key={stop.place.id}
              stop={stop}
              note={route.stops.find((entry) => entry.placeId === stop.place.id)?.note}
              last={index === stops.length - 1}
              index={index}
            />
          ))}
        </ol>
        {straightLegs && <p className="mt-2 text-xs text-haze">{t('routes.straightLine')}</p>}
      </section>
    </article>
  )
}

/**
 * One line of a rally roadbook: the odometer on the start side (distance from the start, then the leg
 * and its driving time), the stop number on the rail, then where you are going, how long you stay and
 * whether the way there is sand.
 */
function RoadbookRow({ stop, note, last, index }: { stop: RouteStop; note?: string; last: boolean; index: number }) {
  const { t } = useTranslation()
  const Icon = categoryIcon[stop.place.category]
  const first = stop.order === 1

  return (
    <li className="stagger animate-rise border-b border-line last:border-b-0" style={{ '--i': index, '--stagger-base': '80ms' } as CSSProperties}>
      <Link to={`/place/${stop.place.id}`} className="flex items-stretch gap-3 px-3 transition-colors hover:bg-chalk">
        <div className="flex w-[4.75rem] shrink-0 flex-col justify-center py-3 text-end whitespace-nowrap tabular-nums">
          <span className="font-display text-sm font-bold">{formatDistance(stop.totalKm)}</span>
          {!first && <span className="text-xs text-haze">+{formatDistance(stop.legKm)}</span>}
          {!first && stop.leg?.min !== undefined && <span className="text-xs text-haze">{formatDriveTime(stop.leg.min)}</span>}
        </div>
        <div className="relative flex w-8 shrink-0 justify-center">
          {/* The rail joins the stops; it stops at the first and the last. */}
          <span aria-hidden="true" className={`absolute inset-x-0 mx-auto w-0.5 bg-dune-deep ${first ? 'top-1/2' : 'top-0'} ${last ? 'bottom-1/2' : 'bottom-0'}`} />
          <span
            className={`relative z-10 my-auto grid size-8 place-items-center rounded-full font-display text-sm font-bold ${first ? 'bg-signal text-night' : 'bg-basalt text-chalk'}`}
          >
            {stop.order}
          </span>
        </div>
        <div className="min-w-0 flex-1 py-3">
          <p dir="auto" className="font-semibold text-basalt">{stop.place.name}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-haze">
            <Icon aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />
            {t(`place.category.${stop.place.category}`)}
            {stop.dwellMin !== undefined && stop.dwellMin > 0 && <span>· {t('routes.dwell', { time: formatDriveTime(stop.dwellMin) })}</span>}
          </p>
          {stop.leg?.surface === 'sand' && (
            // Off the tarmac to get here: the leg a co-driver warns about.
            <p className="mt-1.5">
              <Tag tone="sand" icon={<Truck aria-hidden="true" className="size-3.5" strokeWidth={1.75} />}>
                {t(stop.leg.requires4x4 ? 'routes.legSand4x4' : 'routes.legSand')}
              </Tag>
            </p>
          )}
          {note && (
            // The team's word for this stop ("Fill up here"): the line a co-driver reads out.
            <p dir="auto" className="mt-1.5 flex gap-1.5 rounded-sm bg-signal/10 px-2 py-1 text-sm text-basalt">
              <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-signal-ink" strokeWidth={2} />
              {note}
            </p>
          )}
          {stop.place.visitedByMe && (
            <p className="mt-1 flex items-center gap-1 text-sm font-semibold text-olive dark:text-ink-1">
              <MapPinCheck aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2} />
              {t('checkin.visited')}
            </p>
          )}
        </div>
      </Link>
    </li>
  )
}

function uniqueByUrl(photos: CollagePhoto[]): CollagePhoto[] {
  const seen = new Set<string>()
  return photos.filter((photo) => !seen.has(photo.url) && seen.add(photo.url))
}

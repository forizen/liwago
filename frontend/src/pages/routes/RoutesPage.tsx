import { BadgeCheck, CircleAlert, Truck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { usePlaces, useRoutes, useToggleRouteStar } from '../../api/hooks'
import { StaticCollage } from '../../components/PhotoCollage'
import { StarButton } from '../../components/StarButton'
import { Reveal } from '../../components/ui/Reveal'
import { routeStops } from '../../lib/routeGeometry'
import type { Place, Route } from '../../types'
import { Tag } from '../../components/ui/Tag'
import { RouteStats } from './RouteFacts'
import { RouteMiniMap } from './RouteMiniMap'
import { RouteSketch } from './RouteSketch'

export function RoutesPage() {
  const { t } = useTranslation()
  const { data: routes, isPending, isError } = useRoutes()
  const { data: places = [] } = usePlaces()

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold">{t('routes.title')}</h1>
        <p className="mt-1 text-[15px] text-basalt/80">{t('routes.intro')}</p>
      </header>

      {isPending ? (
        <ul aria-busy="true" className="space-y-5">
          {[0, 1].map((index) => <li key={index} className="h-80 animate-pulse rounded-lg bg-dune/60" />)}
        </ul>
      ) : isError ? (
        <p className="flex gap-2 rounded-md border border-danger/30 bg-danger/5 p-4 text-sm">
          <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-danger" strokeWidth={1.75} />
          {t('routes.loadError')}
        </p>
      ) : routes.length === 0 ? (
        <p className="rounded-lg bg-dune p-5 text-sm text-basalt/80">{t('routes.empty')}</p>
      ) : (
        <ul className="space-y-5">
          {routes.map((route, index) => (
            <Reveal as="li" key={route.id} index={index}>
              <RouteCard route={route} places={places} />
            </Reveal>
          ))}
        </ul>
      )}
    </div>
  )
}

function RouteCard({ route, places }: { route: Route; places: Place[] }) {
  const { t } = useTranslation()
  const toggleStar = useToggleRouteStar()
  const stops = routeStops(route, places)
  const points = stops.map((stop) => stop.place.location)
  // The route's own photo first, then the stops' photos in order: what the day looks like. The collage shows
  // up to six of them, like every collage in the app.
  const photos = [...new Set([route.coverImageUrl, ...stops.map((stop) => stop.place.photos[0])].filter((url): url is string => Boolean(url)))]

  return (
    // The whole card opens the route (stretched link); the star button sits above that link.
    <article className="relative flex h-full flex-col overflow-hidden rounded-lg border border-line bg-paper transition-[border-color,transform] duration-150 ease-out hover:border-dune-deep has-[a:active]:scale-[0.995]">
      {photos.length > 0 ? (
        // A collage of the day, with the route's map as a tile in the corner.
        <div className="relative">
          <StaticCollage urls={photos} className="aspect-[4/3] gap-0.5 bg-dune sm:aspect-[21/9]" />
          {points.length > 1 && (
            // Top-start, over the large first photo: the smaller ones beside it stay whole.
            <span className="absolute start-3 top-3 block w-28 overflow-hidden rounded-md shadow-float ring-2 ring-snow sm:start-4 sm:top-4 sm:w-36">
              <RouteMiniMap points={points} path={route.path} estimate={route.distanceIsEstimate} />
            </span>
          )}
        </div>
      ) : (
        <RouteSketch points={points} path={route.path} estimate={route.distanceIsEstimate} seed={route.id} />
      )}
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 dir="auto" className="font-display text-lg leading-tight font-semibold text-balance">
              <Link to={`/routes/${route.id}`} className="after:absolute after:inset-0 focus-visible:outline-none after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-signal">
                {route.title}
              </Link>
            </h2>
            <p className="mt-1 flex items-center gap-1 text-sm text-haze">
              {route.author.type === 'official' && <BadgeCheck aria-hidden="true" className="size-4 text-olive dark:text-ink-1" strokeWidth={1.75} />}
              {route.isMine ? t('routes.mine') : route.author.type === 'official' ? t('routes.official') : t('routes.byAuthor', { name: route.author.name })}
            </p>
          </div>
          <div className="relative z-10">
            <StarButton
              size="sm"
              count={route.votes}
              starred={route.votedByMe ?? false}
              disabled={route.isMine}
              pending={toggleStar.isPending}
              onToggle={() => toggleStar.mutate({ id: route.id, starred: route.votedByMe ?? false })}
            />
          </div>
        </div>
        <RouteStats route={route} stops={stops.length || route.stops.length} />
        {(stops.length > 0 || route.requires4x4) && (
          <div className="mt-auto flex items-center gap-2">
            {stops.length > 0 && (
              <p dir="auto" className="line-clamp-1 min-w-0 flex-1 text-sm text-basalt/80">
                {stops.map((stop) => stop.place.name).join(' · ')}
              </p>
            )}
            {route.requires4x4 && (
              <Tag tone="sand" icon={<Truck aria-hidden="true" className="size-3.5" strokeWidth={1.75} />}>{t('place.requires4x4')}</Tag>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

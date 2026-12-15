import { CalendarDays, ChevronDown, CircleAlert, Lock, MapPinCheck, Route as RouteIcon, Star } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { usePlaces, useRoutes, useSeason, useToggleRouteStar, useTop, useUnvotePlace, useVotePlace } from '../../api/hooks'
import { StaticCollage } from '../../components/PhotoCollage'
import { StarButton } from '../../components/StarButton'
import { formatDateRange, formatDaysFromNow, formatDistance, formatNumber } from '../../i18n/format'
import { categoryIcon } from '../../lib/categoryIcon'
import { denseRanks } from '../../lib/ranking'
import { routeStops } from '../../lib/routeGeometry'
import type { LatLng, PlaceCategory, Route, SeasonInfo } from '../../types'
import { RouteSketch } from '../routes/RouteSketch'

type Board = 'places' | 'routes'
const filters = [null, 'attraction', 'business', 'secret', 'camp'] as const
/** Places still without a star, shown before "Show all". */
const WAITING_SHOWN = 5
const DAY = 24 * 60 * 60 * 1000

/**
 * The season's ranking. The podium is shown as pictures (that is what people come to look at), the rest
 * as a list, and the places nobody has starred yet fold away at the end, the ones you have been to first:
 * a round starts with everything at zero, and forty identical "0" rows are not a ranking.
 */
export function TopPage() {
  const { t } = useTranslation()
  const [board, setBoard] = useState<Board>('places')

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold">{t('top.title')}</h1>
        <p className="mt-1 text-[15px] text-basalt/80">{t('top.intro')}</p>
      </header>

      <SeasonStrip />

      <div role="tablist" aria-label={t('top.boards')} className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-paper p-1">
        {(['places', 'routes'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={board === value}
            onClick={() => setBoard(value)}
            className="min-h-10 rounded-md text-sm font-semibold text-haze transition-colors hover:text-basalt aria-selected:bg-olive aria-selected:text-snow"
          >
            {t(`top.board.${value}`)}
          </button>
        ))}
      </div>

      <div role="tabpanel">{board === 'places' ? <PlacesBoard /> : <RoutesBoard />}</div>
    </div>
  )
}

/** The season and the clock: the festival dates, and how many days this round of stars has left. */
function SeasonStrip() {
  const { t } = useTranslation()
  const { data: season } = useSeason()
  if (!season) return <div aria-hidden="true" className="h-24 animate-pulse rounded-lg bg-dune/60" />
  const days = Math.max(0, Math.ceil((new Date(season.rankingEndsAt).getTime() - Date.now()) / DAY))

  return (
    <section className="flex items-center gap-4 rounded-lg bg-dune p-4">
      <CalendarDays aria-hidden="true" className="size-6 shrink-0 self-start text-olive dark:text-ink-1" strokeWidth={1.75} />
      <div className="min-w-0 flex-1 space-y-1">
        <h2 dir="auto" className="font-display font-semibold">{season.name ?? t('top.season')}</h2>
        <FestivalLine season={season} />
        <p className="text-sm text-basalt/80">{t('top.newRound')}</p>
      </div>
      {/* The countdown, said once in big type so it reads at a glance. */}
      <p className="w-20 shrink-0 border-s border-dune-deep ps-4 text-center">
        <span className="block font-display text-3xl leading-none font-bold tabular-nums">{formatNumber(days)}</span>
        <span className="mt-1 block text-xs font-semibold text-basalt/70">{t('top.daysLeft', { count: days })}</span>
      </p>
    </section>
  )
}

function FestivalLine({ season }: { season: SeasonInfo }) {
  const { t } = useTranslation()
  const { phase, festivalStartsAt: start, festivalEndsAt: end } = season
  if (phase === 'off_season' || !start || !end) return null
  return (
    <p className="text-sm font-semibold text-basalt">
      {t(`top.phase.${phase}`, { range: formatDateRange(start, end), when: formatDaysFromNow(phase === 'festival' ? end : start) })}
    </p>
  )
}

function PlacesBoard() {
  const { t } = useTranslation()
  const [category, setCategory] = useState<PlaceCategory | null>(null)
  const { data: entries, isPending, isError } = useTop(category ? { category } : undefined)
  const vote = useVotePlace()
  const unvote = useUnvotePlace()
  const pending = vote.isPending || unvote.isPending

  return (
    <div className="space-y-4">
      <div role="group" aria-label={t('map.categoriesLabel')} className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
        {filters.map((value) => {
          const Icon = value ? categoryIcon[value] : null
          return (
            <button
              key={value ?? 'all'}
              type="button"
              aria-pressed={category === value}
              onClick={() => setCategory(value)}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line bg-paper px-3 text-sm font-medium text-basalt transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.96] aria-pressed:border-olive aria-pressed:bg-olive aria-pressed:text-snow"
            >
              {Icon && <Icon aria-hidden="true" className="size-4" strokeWidth={1.75} />}
              {t(`map.filters.${value ?? 'all'}`)}
            </button>
          )
        })}
      </div>

      {isPending ? (
        <Skeleton />
      ) : isError ? (
        <LoadError />
      ) : (
        <Leaderboard
          key={category ?? 'all'}
          rows={entries.map((entry) => {
            const { place } = entry
            const Icon = categoryIcon[place.category]
            const locked = place.isLocked
            const photo = locked ? undefined : place.photos[0]
            return {
              id: place.id,
              votes: entry.votes,
              title: locked ? t('top.secretPlace') : place.name,
              subtitle: (
                <>
                  <Icon aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />
                  {t(`place.category.${place.category}`)}
                  {place.business && <span aria-label={t('place.priceRange')}>· {t(`place.priceTier.${place.business.priceRange}`)}</span>}
                </>
              ),
              picture: (size) =>
                photo ? (
                  <img src={photo} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                ) : (
                  <Placeholder Icon={locked ? Lock : Icon} big={size !== 'thumb'} />
                ),
              href: locked ? undefined : `/place/${place.id}`,
              visited: place.visitedByMe ?? false,
              hasPicture: Boolean(photo),
              star: locked
                ? { disabled: true }
                : {
                    starred: entry.votedByMe,
                    pending,
                    onToggle: () => (entry.votedByMe ? unvote.mutate(place.id) : vote.mutate(place.id)),
                  },
            }
          })}
        />
      )}
    </div>
  )
}

function RoutesBoard() {
  const { data: routes, isPending, isError } = useRoutes()
  const { data: places = [] } = usePlaces()
  const toggle = useToggleRouteStar()
  const { t } = useTranslation()

  if (isPending) return <Skeleton />
  if (isError) return <LoadError />

  return (
    <Leaderboard
      rows={[...routes].sort((a, b) => b.votes - a.votes).map((route) => {
        const stops = routeStops(route, places)
        const points = stops.map((stop) => stop.place.location)
        // As on the route cards: the route's own photo first, then the stops' photos in order.
        const photos = [...new Set([route.coverImageUrl, ...stops.map((stop) => stop.place.photos[0])].filter((url): url is string => Boolean(url)))]
        return {
          id: route.id,
          votes: route.votes,
          title: route.title,
          subtitle: (
            <>
              <RouteIcon aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />
              {/* The dot stays with the stops, so a narrow card breaks the line after it. */}
              <span className="whitespace-nowrap">
                {t('routes.stops', { count: stops.length, value: formatNumber(stops.length) })}
                {route.distanceKm !== undefined && ' ·'}
              </span>
              {route.distanceKm !== undefined && (
                <span className="whitespace-nowrap">{route.distanceIsEstimate ? '≈ ' : ''}{formatDistance(route.distanceKm)}</span>
              )}
            </>
          ),
          picture: (size) => <RoutePicture route={route} photos={photos} points={points} size={size} />,
          href: `/routes/${route.id}`,
          visited: false,
          hasPicture: photos.length > 0,
          star: route.isMine
            ? { disabled: true }
            : { starred: route.votedByMe ?? false, pending: toggle.isPending, onToggle: () => toggle.mutate({ id: route.id, starred: route.votedByMe ?? false }) },
        }
      })}
    />
  )
}

type PictureSize = 'lead' | 'card' | 'thumb'

/**
 * What the day looks like: the stops' photos (a collage of up to six on the leader, one elsewhere), with the
 * route's line as a tile in the top-start corner. A route without photos is its line alone.
 */
function RoutePicture({ route, photos, points, size }: { route: Route; photos: string[]; points: LatLng[]; size: PictureSize }) {
  const sketch = (square: boolean, className = '') => (
    <RouteSketch points={points} path={route.path} estimate={route.distanceIsEstimate} seed={route.id} square={square} className={className} />
  )
  if (photos.length === 0) return size === 'thumb' ? sketch(true) : sketch(size === 'card', 'h-full')
  if (size === 'thumb') return <img src={photos[0]} alt="" loading="lazy" decoding="async" className="size-full object-cover" />

  return (
    <div className="relative size-full">
      <StaticCollage urls={size === 'lead' ? photos : photos.slice(0, 1)} className="size-full gap-0.5" />
      {points.length > 1 && (
        <span
          className={`absolute start-2.5 top-2.5 block overflow-hidden rounded-md shadow-float ring-2 ring-snow ${
            size === 'lead' ? 'w-24 sm:w-40' : 'w-16 sm:w-20'
          }`}
        >
          {sketch(size === 'card' || size === 'lead')}
        </span>
      )}
    </div>
  )
}

function Placeholder({ Icon, big }: { Icon: LucideIcon; big: boolean }) {
  return (
    <span aria-hidden="true" className="grid size-full place-items-center bg-dune text-olive dark:text-ink-1">
      <Icon className={big ? 'size-10' : 'size-5'} strokeWidth={1.5} />
    </span>
  )
}

interface Row {
  id: string
  votes: number
  title: string
  subtitle: ReactNode
  /** The photo or drawing: wide for the leader, a card on the podium, a thumbnail in the list. */
  picture: (size: PictureSize) => ReactNode
  href?: string
  /** You have been there: your star means the most here. */
  visited: boolean
  hasPicture: boolean
  star: { disabled: true } | { starred: boolean; pending: boolean; onToggle: () => void }
}

/**
 * The podium (ranks 1–3) as pictures, the leader the biggest; everyone else with stars in a list below.
 * Entries without stars come last, without a rank and folded: they are an invitation, not a loss.
 */
function Leaderboard({ rows }: { rows: Row[] }) {
  const { t } = useTranslation()
  const [showAll, setShowAll] = useState(false)
  const rankOf = new Map(denseRanks(rows.map((row) => row.votes)).map((rank, index) => [rows[index].id, rank]))
  const ranked = rows.filter((row) => rankOf.get(row.id) !== null)
  // Always three cards on the podium, whatever the ties: an entry tied with the third goes on in the list with its rank.
  const podium = ranked.slice(0, 3)
  const rest = ranked.slice(3)
  const waiting = rows
    .filter((row) => rankOf.get(row.id) === null)
    .sort((a, b) => Number(b.visited) - Number(a.visited) || Number(b.hasPicture) - Number(a.hasPicture) || a.title.localeCompare(b.title))
  const shownWaiting = showAll ? waiting : waiting.slice(0, WAITING_SHOWN)
  const mine = rows.filter((row) => 'starred' in row.star && row.star.starred).length
  const [leader, ...others] = podium

  return (
    <div className="space-y-6">
      {ranked.length === 0 ? (
        <div className="flex items-start gap-3 rounded-lg bg-dune p-4">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-signal text-night">
            <Star className="size-4 fill-night" strokeWidth={1.75} />
          </span>
          <p className="text-sm">
            <span className="block font-semibold">{t('top.noStars')}</span>
            <span className="text-basalt/75">{t('top.mapBadge')}</span>
          </p>
        </div>
      ) : (
        mine > 0 && (
          <p className="flex items-center gap-2 text-sm text-haze">
            <Star aria-hidden="true" className="size-4 fill-signal text-signal" strokeWidth={1.75} />
            {t('top.yourStars', { count: mine })}
          </p>
        )
      )}

      {leader && (
        <ol aria-label={t('top.podium')} className="grid grid-cols-2 gap-2">
          <PodiumCard row={leader} rank={rankOf.get(leader.id) ?? 1} lead />
          {others.map((row) => <PodiumCard key={row.id} row={row} rank={rankOf.get(row.id) ?? 2} />)}
        </ol>
      )}

      {rest.length > 0 && (
        <ol className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
          {rest.map((row) => <ListRow key={row.id} row={row} rank={rankOf.get(row.id) ?? null} />)}
        </ol>
      )}

      {waiting.length > 0 && (
        <section aria-labelledby="no-stars-title">
          <h2 id="no-stars-title" className="mb-2 text-sm font-semibold text-haze">
            {t('top.waiting')} <span className="font-normal tabular-nums">· {formatNumber(waiting.length)}</span>
          </h2>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
            {shownWaiting.map((row) => <ListRow key={row.id} row={row} rank={null} />)}
          </ul>
          {waiting.length > WAITING_SHOWN && (
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => setShowAll(!showAll)}
              className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-olive hover:bg-dune/60 dark:text-ink-1"
            >
              {showAll ? t('passport.showFewer') : t('top.showAll', { count: formatNumber(waiting.length) })}
              <ChevronDown aria-hidden="true" className={`size-4 transition-transform duration-200 ${showAll ? 'rotate-180' : ''}`} strokeWidth={2} />
            </button>
          )}
        </section>
      )}
    </div>
  )
}

/** The whole card opens the place or route; the star button sits above the stretched link. */
function RowLink({ row }: { row: Row }) {
  return row.href ? (
    <Link to={row.href} className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-signal">
      {row.title}
    </Link>
  ) : (
    <>{row.title}</>
  )
}

function StarCell({ row, size }: { row: Row; size: 'sm' | 'md' }) {
  return (
    <div className="relative z-10 shrink-0">
      {'disabled' in row.star ? (
        <StarButton size={size} count={row.votes} starred={false} disabled onToggle={() => undefined} />
      ) : (
        <StarButton size={size} count={row.votes} starred={row.star.starred} pending={row.star.pending} onToggle={row.star.onToggle} />
      )}
    </div>
  )
}

/**
 * A podium place: its picture, then the rank beside the name (on the picture it would cover a route's
 * stops). The leader gets the wide picture, the accent rank and border.
 */
function PodiumCard({ row, rank, lead = false }: { row: Row; rank: number; lead?: boolean }) {
  const { t } = useTranslation()
  const badge = (
    <span
      className={`grid shrink-0 place-items-center rounded-full font-display font-bold tabular-nums ${
        lead ? 'size-11 text-xl' : 'size-8 text-sm'
      } ${rank === 1 ? 'bg-signal text-night' : 'bg-dune text-basalt'
      }`}
    >
      <span className="sr-only">{t('top.rank')}</span>
      {formatNumber(rank)}
    </span>
  )
  return (
    <li className={`relative flex flex-col overflow-hidden rounded-lg border bg-paper ${lead ? 'col-span-2 border-signal' : 'border-line'}`}>
      <div className={`bg-dune ${lead ? 'aspect-[16/9] sm:aspect-[21/9]' : 'aspect-[4/3] sm:aspect-[16/10]'}`}>{row.picture(lead ? 'lead' : 'card')}</div>
      {lead ? (
        <div className="flex items-center gap-3 p-4">
          {badge}
          <div className="min-w-0 flex-1">
            <p dir="auto" className="font-display text-lg leading-snug font-semibold text-basalt"><RowLink row={row} /></p>
            <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-haze">{row.subtitle}</p>
          </div>
          <StarCell row={row} size="md" />
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3 p-3">
          <div className="flex items-start gap-2.5">
            {badge}
            <div className="min-w-0 flex-1">
              <p dir="auto" className="line-clamp-2 text-sm leading-snug font-semibold text-basalt"><RowLink row={row} /></p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-haze">{row.subtitle}</p>
            </div>
          </div>
          <div className="mt-auto flex">
            <StarCell row={row} size="sm" />
          </div>
        </div>
      )}
    </li>
  )
}

function ListRow({ row, rank }: { row: Row; rank: number | null }) {
  const { t } = useTranslation()
  return (
    <li className="relative flex min-h-16 items-center gap-3 px-3 py-2.5">
      {rank !== null && (
        <span className="w-6 shrink-0 text-center font-display text-base font-bold text-haze tabular-nums">
          <span className="sr-only">{t('top.rank')}</span>
          {formatNumber(rank)}
        </span>
      )}
      <span className="size-11 shrink-0 overflow-hidden rounded-md bg-dune">{row.picture('thumb')}</span>
      <div className="min-w-0 flex-1">
        <p dir="auto" className="truncate text-sm font-semibold text-basalt"><RowLink row={row} /></p>
        <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-haze">
          {row.visited ? (
            <span className="inline-flex items-center gap-1 font-semibold text-olive dark:text-ink-1">
              <MapPinCheck aria-hidden="true" className="size-3.5" strokeWidth={2} />
              {t('top.visited')}
            </span>
          ) : (
            row.subtitle
          )}
        </p>
      </div>
      <StarCell row={row} size="sm" />
    </li>
  )
}

function Skeleton() {
  return (
    <div aria-busy="true" className="space-y-2">
      <div className="aspect-[16/9] animate-pulse rounded-lg bg-dune/60 sm:aspect-[21/9]" />
      <div className="grid grid-cols-2 gap-2">
        <div className="aspect-[4/3] animate-pulse rounded-lg bg-dune/60" />
        <div className="aspect-[4/3] animate-pulse rounded-lg bg-dune/60" />
      </div>
    </div>
  )
}

function LoadError() {
  const { t } = useTranslation()
  return (
    <p className="flex gap-2 rounded-md border border-danger/30 bg-danger/5 p-4 text-sm">
      <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-danger" strokeWidth={1.75} />
      {t('top.loadError')}
    </p>
  )
}

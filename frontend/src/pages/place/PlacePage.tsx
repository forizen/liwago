import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { usePlace, useRoutes, useSeasonTopBusinesses } from '../../api/hooks'
import { ArrowLeft, ChevronRight, Route as RouteIcon, Sparkles, Truck } from 'lucide-react'
import { Tag } from '../../components/ui/Tag'
import { CheckinPanel } from '../../components/CheckinPanel'
import { DirectionsLink } from '../../components/DirectionsLink'
import { ReportButton } from '../../components/ReportButton'
import { SeasonTopTag } from '../../components/SeasonTop'
import { PlaceCategoryBadge, PlaceOffer } from '../../components/PlaceMeta'
import { AccessNotice, AccessTag, PlaceFacts } from '../../components/PlaceFacts'
import { SecretLock } from '../../components/SecretLock'
import { PhotoCollage } from '../../components/PhotoCollage'
import type { Place } from '../../types'
import { PlaceComments } from './PlaceComments'
import { formatNumber } from '../../i18n/format'

const backClass = 'inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-olive hover:text-olive-deep'

export function PlacePage() {
  const { t } = useTranslation()
  const { id = '' } = useParams<'id'>()
  const { data: place, isPending, isError } = usePlace(id)
  const topRank = useSeasonTopBusinesses().get(id)
  const location = useLocation()
  const navigate = useNavigate()

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        {location.state?.fromMap ? (
          <button type="button" onClick={() => navigate(-1)} className={backClass}>
            <BackArrow /> {t('common.back')}
          </button>
        ) : (
          <Link to="/map" className={backClass}><BackArrow /> {t('place.backToMap')}</Link>
        )}
        {place && !place.isLocked && <ReportButton target={{ type: 'place', id: place.id }} />}
      </div>

      {isPending && <p role="status" className="text-haze">{t('place.loading')}</p>}
      {isError && <p role="alert" className="text-danger">{t('place.loadError')}</p>}

      {place && (
        <article className="space-y-5 pb-4">
          {!place.isLocked && <Gallery place={place} />}

          <div className="space-y-2">
            <h1 dir="auto" className="font-display text-2xl font-bold text-balance">{place.name}</h1>
            {!place.isLocked && (
              <div className="flex flex-wrap gap-2">
                <PlaceCategoryBadge category={place.category} />
                {place.access && <AccessTag access={place.access} />}
                {topRank && <SeasonTopTag rank={topRank} />}
                {place.requires4x4 && <Tag icon={<Truck aria-hidden="true" className="size-3.5" strokeWidth={1.75} />}>{t('place.requires4x4')}</Tag>}
                {/* What the first check-in gives: businesses give theirs for a receipt, so not here. */}
                {place.xpReward && place.stampId && !place.business && !place.visitedByMe ? (
                  <Tag tone="signal" icon={<Sparkles aria-hidden="true" className="size-3.5" strokeWidth={2} />}>
                    <span className="font-semibold tabular-nums">{t('passport.xpReward', { xp: formatNumber(place.xpReward) })}</span>
                  </Tag>
                ) : null}
              </div>
            )}
          </div>

          {place.isLocked ? (
            <SecretLock place={place} />
          ) : (
            <>
              {place.access && (place.access.status === 'closed' || place.access.note) && <AccessNotice access={place.access} />}
              {place.description && <p dir="auto" className="whitespace-pre-line leading-relaxed text-basalt/80">{place.description}</p>}
              {place.business && (
                <section aria-label={t('place.businessInfo')} className="space-y-3 rounded-md border border-line bg-paper p-4">
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                    <dt className="text-haze">{t('place.businessType')}</dt>
                    <dd className="font-semibold">{t(`place.businessKind.${place.business.kind}`)}</dd>
                    <dt className="text-haze">{t('place.priceRange')}</dt>
                    <dd className="font-semibold">{t(`place.priceTier.${place.business.priceRange}`)}</dd>
                    {place.business.phone && (
                      <>
                        <dt className="text-haze">{t('place.phone')}</dt>
                        <dd><a dir="ltr" href={`tel:${place.business.phone}`} className="font-semibold text-olive underline underline-offset-2">{place.business.phone}</a></dd>
                      </>
                    )}
                  </dl>
                  {place.business.offer && <PlaceOffer offer={place.business.offer} />}
                </section>
              )}
              {place.details && <PlaceFacts place={place} details={place.details} />}
              {place.stampId && place.business && <p className="text-sm text-basalt/80">{t('place.receiptStamp')}</p>}
              <CheckinPanel place={place} />
              <DirectionsLink location={place.location} />
              <RoutesHere placeId={place.id} />
              <PlaceComments placeId={place.id} count={place.commentsCount} />
            </>
          )}
        </article>
      )}
    </div>
  )
}

/**
 * The place's photos as the same collage a route has: three to six a slide, swiped sideways, each opening
 * full screen, with who took them underneath (the licence asks for it). Without a gallery, the cover alone.
 */
function Gallery({ place }: { place: Place }) {
  const { t } = useTranslation()
  const photos = place.gallery?.length ? place.gallery : place.photos.map((url) => ({ url, credit: undefined }))
  const unique = photos.filter((photo, index) => photos.findIndex((other) => other.url === photo.url) === index)
  return (
    <PhotoCollage
      label={t('place.photos')}
      photos={unique.map((photo, index) => ({
        url: photo.url,
        credit: photo.credit,
        alt: t('place.photoAlt', { name: place.name, number: formatNumber(index + 1) }),
      }))}
    />
  )
}

function BackArrow() {
  return <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
}

/** Routes that stop here: a place is often the start of a longer day. */
function RoutesHere({ placeId }: { placeId: string }) {
  const { t } = useTranslation()
  const { data: routes = [] } = useRoutes()
  const here = routes.filter((route) => route.stops.some((stop) => stop.placeId === placeId))
  if (here.length === 0) return null
  return (
    <section aria-labelledby="routes-here" className="space-y-2">
      <h2 id="routes-here" className="text-sm font-semibold text-haze">{t('place.routesHere')}</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
        {here.map((route) => {
          const position = route.stops.find((stop) => stop.placeId === placeId)?.order ?? 0
          return (
            <li key={route.id}>
              <Link to={`/routes/${route.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-chalk">
                <RouteIcon aria-hidden="true" className="size-5 shrink-0 text-olive dark:text-ink-1" strokeWidth={1.75} />
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block truncate font-semibold">{route.title}</span>
                  <span className="block text-xs text-haze">
                    {t('place.stopOfRoute', { position: formatNumber(position), total: formatNumber(route.stops.length) })}
                  </span>
                </span>
                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-haze rtl:-scale-x-100" strokeWidth={1.75} />
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

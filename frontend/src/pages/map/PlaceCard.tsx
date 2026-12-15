import { MapPin, ReceiptText, Truck } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Link } from 'react-router'
import { CheckinPanel } from '../../components/CheckinPanel'
import { DirectionsLink } from '../../components/DirectionsLink'
import { PhotoViewer } from '../../components/PhotoViewer'
import type { ViewerPhoto } from '../../components/PhotoViewer'
import { useSeasonTopBusinesses } from '../../api/hooks'
import { SeasonTopTag } from '../../components/SeasonTop'
import { PlaceCategoryBadge, PlaceOffer } from '../../components/PlaceMeta'
import { AccessTag } from '../../components/PlaceFacts'
import { SecretLock } from '../../components/SecretLock'
import { Sheet } from '../../components/ui/Sheet'
import { Tag } from '../../components/ui/Tag'
import { buttonClass } from '../../components/ui/button'
import { formatDistance, formatNumber } from '../../i18n/format'
import { distanceKm } from '../../lib/geo'
import type { LatLng, Place } from '../../types'

interface PlaceCardProps {
  place: Place
  position: LatLng | null
  onClose: () => void
}

const iconProps = { 'aria-hidden': true, className: 'size-3.5', strokeWidth: 1.75 } as const

export function PlaceCard({ place, position, onClose }: PlaceCardProps) {
  const { t } = useTranslation()
  const photo = place.photos[0]
  const topRank = useSeasonTopBusinesses().get(place.id)
  const [viewing, setViewing] = useState(false)

  if (place.isLocked) {
    return (
      <Sheet title={place.name} closeLabel={t('place.closeCard')} onClose={onClose}>
        {place.requiredXp > 0 ? (
          <SecretLock place={place} />
        ) : (
          <div className="space-y-2">
            <p className="rounded-md bg-dune p-4 text-sm text-basalt">{t('place.unlockByVisit')}</p>
            <CheckinPanel place={place} />
            <DirectionsLink location={place.location} variant="secondary" />
          </div>
        )}
      </Sheet>
    )
  }

  return (
    <Sheet title={place.name} closeLabel={t('place.closeCard')} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-1.5">
        <PlaceCategoryBadge category={place.category} />
        {place.access && <AccessTag access={place.access} />}
        {topRank && <SeasonTopTag rank={topRank} />}
        {place.requires4x4 && <Tag icon={<Truck {...iconProps} />}>{t('place.requires4x4')}</Tag>}
        {position && (
          <Tag icon={<MapPin {...iconProps} />}>
            {t('map.distanceAway', { distance: formatDistance(distanceKm(position, place.location)) })}
          </Tag>
        )}
      </div>

      {photo && (
        <button
          type="button"
          aria-label={t('photos.open', { name: place.name })}
          onClick={() => setViewing(true)}
          className="mt-3 block w-full cursor-zoom-in rounded-md transition-transform duration-150 ease-out active:scale-[0.985]"
        >
          <img
            src={photo}
            alt=""
            className="aspect-[16/9] w-full rounded-md bg-dune object-cover outline outline-1 -outline-offset-1 outline-basalt/10"
          />
        </button>
      )}
      {photo && place.highlight?.photoCredit && (
        <p dir="auto" className="mt-1 text-[11px] text-haze">{t('place.photoCredit', { credit: place.highlight.photoCredit })}</p>
      )}
      {viewing && <PhotoViewer photos={coverPhotos(place, t)} onClose={() => setViewing(false)} />}

      <p dir="auto" className="mt-3 line-clamp-3 text-[15px] leading-relaxed text-basalt/80">{place.description}</p>

      {place.business?.offer && (
        <div className="mt-3">
          <PlaceOffer offer={place.business.offer} />
        </div>
      )}

      {place.business && (
        <Link
          to="/receipt/new"
          className="mt-3 flex items-center gap-3 rounded-md bg-dune px-3 py-2.5 text-sm text-basalt transition-colors hover:bg-dune-deep/60"
        >
          <ReceiptText aria-hidden="true" className="size-5 shrink-0 text-olive" strokeWidth={1.75} />
          {t('place.receiptStamp')}
        </Link>
      )}

      <div className="mt-3">
        <CheckinPanel place={place} />
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <DirectionsLink location={place.location} variant="primary" />
        <Link to={`/place/${place.id}`} state={{ fromMap: true }} className={buttonClass.secondary}>
          {t('place.details')}
        </Link>
      </div>
    </Sheet>
  )
}

/** The card shows the cover; the viewer opened from it pages through every photo of the place, the cover first. */
function coverPhotos(place: Place, t: TFunction): ViewerPhoto[] {
  const photos = place.gallery?.length
    ? place.gallery
    : place.photos.map((url, index) => ({ url, credit: index === 0 ? place.highlight?.photoCredit : undefined }))
  return photos.map((photo, index) => ({
    url: photo.url,
    credit: photo.credit,
    alt: t('place.photoAlt', { name: place.name, number: formatNumber(index + 1) }),
  }))
}

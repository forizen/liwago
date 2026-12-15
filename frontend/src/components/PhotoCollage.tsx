import { useState } from 'react'
import type { UIEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { formatNumber } from '../i18n/format'
import { PhotoViewer } from './PhotoViewer'

export interface CollagePhoto {
  url: string
  alt: string
  credit?: string
}

const MAX_PHOTOS = 10

/** The most photos one collage holds: more go on a second slide, or on a card wait for the page it opens. */
const COLLAGE_MAX = 6

/**
 * Up to 10 photos as collage slides of 3–6 each, swiped sideways. Pure CSS grid: every slide has a fixed
 * shape (nothing jumps while pictures load), and a photo that fails to load leaves sand, not a broken icon.
 * Underneath, who took the photos in view: their licences ask for it.
 */
export function PhotoCollage({ photos, label }: { photos: CollagePhoto[]; label: string }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<number | null>(null)
  const shown = photos.slice(0, MAX_PHOTOS)
  const slides = splitIntoSlides(shown)
  if (slides.length === 0) return null
  const credited = (slides[Math.min(page, slides.length - 1)] ?? []).filter((photo) => photo.credit)
  const credits = [...new Set(credited.map((photo) => photo.credit))].join(' · ')

  function onScroll(event: UIEvent<HTMLUListElement>) {
    const { scrollLeft, clientWidth } = event.currentTarget
    setPage(Math.round(Math.abs(scrollLeft) / Math.max(1, clientWidth)))
  }

  return (
    <div className="relative">
      <ul
        aria-label={label}
        tabIndex={slides.length > 1 ? 0 : undefined}
        onScroll={slides.length > 1 ? onScroll : undefined}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-lg"
      >
        {slides.map((slide, index) => (
          <li key={index} className="w-full shrink-0 snap-start snap-always">
            <div className={`grid aspect-[4/3] gap-1 ${layouts[slide.length]}`}>
              {slide.map((photo, cell) => (
                <CollageImage
                  key={photo.url}
                  photo={photo}
                  className={cellClass[slide.length]?.[cell] ?? ''}
                  eager={index === 0}
                  onOpen={() => setOpen(shown.indexOf(photo))}
                />
              ))}
            </div>
          </li>
        ))}
      </ul>
      {slides.length > 1 && (
        <span className="pointer-events-none absolute end-2 top-2 rounded-full bg-night/60 px-2 py-0.5 text-xs font-semibold text-snow tabular-nums">
          {t('common.pageOf', { page: formatNumber(Math.min(page, slides.length - 1) + 1), total: formatNumber(slides.length) })}
        </span>
      )}
      {credits && (
        <p dir="auto" className="mt-1 text-[11px] text-haze">
          {credited.length === 1 ? t('place.photoCredit', { credit: credits }) : t('photos.credits', { credits })}
        </p>
      )}
      {open !== null && <PhotoViewer photos={shown} start={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

/**
 * The same collage on a card, where the whole card is the link: up to six photos, only shown (the page the
 * card opens has them all).
 */
export function StaticCollage({ urls, className = '' }: { urls: string[]; className?: string }) {
  const shown = urls.slice(0, COLLAGE_MAX)
  if (shown.length === 0) return null
  return (
    <div className={`grid ${layouts[shown.length]} ${className}`}>
      {shown.map((url, index) => (
        <StaticPhoto key={url} url={url} className={cellClass[shown.length]?.[index] ?? ''} />
      ))}
    </div>
  )
}

function StaticPhoto({ url, className }: { url: string; className: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className={`min-h-0 min-w-0 overflow-hidden bg-dune ${className}`}>
      {!failed && <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="size-full object-cover" />}
    </div>
  )
}

function CollageImage({ photo, className, eager, onOpen }: { photo: CollagePhoto; className: string; eager: boolean; onOpen: () => void }) {
  const { t } = useTranslation()
  const [failed, setFailed] = useState(false)
  if (failed) return <div className={`min-h-0 min-w-0 bg-dune ${className}`} />
  return (
    <button
      type="button"
      aria-label={t('photos.open', { name: photo.alt })}
      onClick={onOpen}
      className={`min-h-0 min-w-0 cursor-zoom-in overflow-hidden bg-dune ${className}`}
    >
      <img
        src={photo.url}
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onError={() => setFailed(true)}
        className="size-full object-cover transition-transform duration-300 ease-out hover:scale-[1.03]"
      />
    </button>
  )
}

/** 1–6 photos: one slide. 7–10: two slides as even as possible (7 → 4 + 3, 10 → 5 + 5). */
function splitIntoSlides<T>(items: T[]): T[][] {
  if (items.length <= COLLAGE_MAX) return items.length ? [items] : []
  const first = Math.ceil(items.length / 2)
  return [items.slice(0, first), items.slice(first)]
}

// The grid of a collage by how many photos it holds, the same on every screen. The first photo is always the
// largest, so a tile laid over its top corner (a route's line, on the cards) leaves the others whole.
// cellClass gives the photos that span more than one cell.
const layouts: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-[2fr_1fr] grid-rows-2',
  4: 'grid-cols-[2fr_1fr] grid-rows-3',
  5: 'grid-cols-3 grid-rows-3',
  6: 'grid-cols-3 grid-rows-3',
}

const cellClass: Record<number, string[]> = {
  3: ['row-span-2'],
  4: ['row-span-3'],
  5: ['col-span-2 row-span-2', 'row-span-2'],
  6: ['col-span-2 row-span-2'],
}

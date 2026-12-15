import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LngLatBounds, setWorkerUrl } from 'maplibre-gl'
import type { MapLibreEvent, Map as MapLibreMap } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import Map, { Layer, Marker, Source } from 'react-map-gl/maplibre'
import type { MapRef } from 'react-map-gl/maplibre'
import { Crosshair, Lock, Mountain, ReceiptText } from 'lucide-react'
import { Link } from 'react-router'
import { categoryColor, categoryIcon } from '../../lib/categoryIcon'
import { buttonClass } from '../../components/ui/button'
import { buildDesertStyle } from './desertStyle'
import 'maplibre-gl/dist/maplibre-gl.css'
import { formatNumber } from '../../i18n/format'
import { useLanguage } from '../../i18n/useLanguage'
import { useTheme } from '../../lib/theme'
import { usePlaces, useSeasonTopBusinesses } from '../../api/hooks'
import { SeasonTopPinBadge } from '../../components/SeasonTop'
import type { LatLng, Place } from '../../types'
import { localizeMapLabels } from './localizeMapLabels'
import { MapLoading } from './MapLoading'
import { PhotoPin } from './Miniature'
import { PlaceCard } from './PlaceCard'
import { partnerColors } from '../../lib/partnerColors'
import { MapSearch } from './MapSearch'
import { useMapCategory, useMapSearchOpener } from './searchState'

setWorkerUrl(workerUrl)

const initialView = { latitude: 23.13, longitude: 53.77, zoom: 10 }
// Zoomed out further than this, only the main places (partners, season top, legendary) keep a full pin;
// the rest become dots, so the overview of the region is clean but nothing vanishes.
const placesMinZoom = 8
/** Drawn symbols (no photo) turn into dots sooner than photos when zooming out. */
const drawingsMinZoom = placesMinZoom + 1.5
// The room a pin takes on screen (anchored at the bottom centre): two pins closer than this would overlap.
// A picture pin carries its name below, so it is wide; a plain icon pin is small.
const pictureBox = { width: 104, height: 72 }
const iconBox = { width: 38, height: 46 }
const dotBox = { width: 16, height: 16 }

// A locked secret is drawn as an area (the place is somewhere inside), never as a point.
const secretColor = '#7a5c99' // --color-pin-secret

/** A circle of radiusM metres around a point, as a GeoJSON ring (flat-earth: fine for a couple of km). */
function circleRing({ lat, lng }: LatLng, radiusM: number, steps = 48): [number, number][] {
  const dLat = radiusM / 111_320
  const dLng = radiusM / (111_320 * Math.cos((lat * Math.PI) / 180))
  return Array.from({ length: steps + 1 }, (_, index) => {
    const angle = (index / steps) * 2 * Math.PI
    return [lng + dLng * Math.cos(angle), lat + dLat * Math.sin(angle)] as [number, number]
  })
}

type PinTier = 'picture' | 'icon' | 'dot'
interface PinLayout {
  place: Place
  tier: PinTier
}


// What the pins need from the map: the zoom and where a place lands on screen. A fresh object on every
// move, so the pins are laid out again. Only the distances between places count, never the screen edges
// or what floats over the map: panning moves every pin by the same amount, so which place shows its
// picture changes only with the zoom, and pins never flicker while the map is dragged.
function readViewport(map: MapLibreMap) {
  return {
    // Rounded: a pan nudges the zoom by a hair (8 → 7.9997), and on a threshold (placesMinZoom, where the
    // map opens on a phone) that turned every picture into a dot and back.
    zoom: Math.round(map.getZoom() * 100) / 100,
    project: (lngLat: [number, number]) => map.project(lngLat),
  }
}

type LocationMessage = 'map.locationUnavailable' | 'map.locationDenied' | 'map.locationFailed'

export function MapPage() {
  const { t } = useTranslation()
  const { lang } = useLanguage()
  const theme = useTheme()
  const mapStyle = useMemo(() => buildDesertStyle(theme), [theme])
  const [tilted, setTilted] = useState(false)
  const { data: places, isPending, isError } = usePlaces()
  const seasonTop = useSeasonTopBusinesses()
  const mapRef = useRef<MapRef>(null)
  const didFitPlaces = useRef(false)
  const [viewport, setViewport] = useState<ReturnType<typeof readViewport> | null>(null)
  const [mapLoaded, setMapLoaded] = useState(false)
  // The loading cover fades out once the map has drawn, then leaves the page.
  const [coverGone, setCoverGone] = useState(false)
  useEffect(() => {
    if (!mapLoaded) return
    const timeout = window.setTimeout(() => setCoverGone(true), 520)
    return () => window.clearTimeout(timeout)
  }, [mapLoaded])
  // Pins fall in once, when the map first shows them. After that a pin that comes and goes with the zoom
  // just appears: a replayed drop (with its stagger delay) looked like pins vanishing on their own.
  const [pinsSettled, setPinsSettled] = useState(false)
  useEffect(() => {
    if (!mapLoaded || !places?.length) return
    const timeout = window.setTimeout(() => setPinsSettled(true), 1500)
    return () => window.clearTimeout(timeout)
  }, [mapLoaded, places])
  const dropIn = pinsSettled ? '' : 'stagger animate-drop'
  const [category, setCategory] = useMapCategory()
  const [searchOpen, setSearchOpen] = useState(false)
  useMapSearchOpener(useCallback(() => setSearchOpen(true), []))
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [position, setPosition] = useState<LatLng | null>(null)
  const [locating, setLocating] = useState(false)
  const [locationMessage, setLocationMessage] = useState<LocationMessage | null>(null)

  // Pins never pile up and there are no numbered bubbles, and no place vanishes: a pin that would cover
  // one already drawn shrinks to a dot (tap it, or zoom in, for the full pin). Who keeps the full pin
  // first: the picked one, a partner or a place the team features, a season top, a legendary place, one
  // with a picture. A locked secret is a lock in the middle of its area: where it is stays a secret.
  const visiblePlaces = places ?? []
  const secretAreas = useMemo(() => ({
    type: 'FeatureCollection' as const,
    features: (places ?? [])
      .filter((place) => place.isLocked && place.areaRadiusM)
      .map((place) => ({
        type: 'Feature' as const,
        properties: { id: place.id },
        geometry: { type: 'Polygon' as const, coordinates: [circleRing(place.location, place.areaRadiusM!)] },
      })),
  }), [places])
  // A drawn symbol without a photo (a landmark drawing, a park) gives way first: below every photo. A partner
  // never does: it is who the map is for, so it keeps its place even before it has a photo.
  const drawingOnly = (place: Place) =>
    !place.isLocked && Boolean(place.highlight) && !place.highlight?.paid && place.photos.length === 0
  const shownRank = (place: Place) =>
    place.id === selectedId ? 0
      : drawingOnly(place) ? 4.5
      : place.highlight?.paid || place.featured ? 1
        : seasonTop.has(place.id) ? 2
          : place.rarity === 'legendary' ? 3
            : place.highlight || place.photos.length > 0 ? 4
              : 5
  const pins: PinLayout[] = []
  if (viewport) {
    type Box = { x: number; y: number; width: number; height: number }
    // Full pins keep clear of each other, names included. A dot only has to keep clear of other dots and
    // of the pin glyphs themselves: under a name label it still peeks out and stays tappable.
    const drawn: Box[] = []
    const cores: Box[] = []
    // Boxes are anchored at the bottom centre, like the markers.
    const hits = (boxes: Box[], box: Box) => boxes.some((other) =>
      Math.abs(other.x - box.x) < (other.width + box.width) / 2
      && Math.abs(other.y - other.height / 2 - (box.y - box.height / 2)) < (other.height + box.height) / 2)
    const overlaps = (box: Box) => hits(drawn, box)
    const overview = viewport.zoom < placesMinZoom
    const candidates = visiblePlaces
      .filter((place) => !category || place.category === category)
      .map((place, index) => ({ place, index, rank: shownRank(place) }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
    for (const { place, rank } of candidates) {
      const { x, y } = viewport.project([place.location.lng, place.location.lat])
      const picture = !place.isLocked && Boolean(place.highlight || place.photos.length > 0)
      const full = picture ? pictureBox : iconBox
      const fullBox = { x, y, ...full }
      // Zoomed out to the whole region every place is a dot (only the picked one keeps its pin), so the
      // overview stays a map and not a sticker sheet.
      const fullAllowed = (!overview || rank === 0)
        && (rank === 0 || !drawingOnly(place) || viewport.zoom >= drawingsMinZoom)
      if (fullAllowed && !overlaps(fullBox)) {
        drawn.push(fullBox)
        // The glyph: the round photo sits above the name (about 52px tall), an icon pin is all glyph.
        cores.push(picture ? { x, y: y - 20, width: 50, height: 52 } : fullBox)
        pins.push({ place, tier: picture ? 'picture' : 'icon' })
        continue
      }
      const dot = { x, y: y + dotBox.height / 2, ...dotBox }
      if (hits(cores, dot)) continue // on top of another pin or dot: that one already marks the spot
      cores.push(dot)
      pins.push({ place, tier: 'dot' })
    }
  }
  const selectedPlace = places?.find((place) => place.id === selectedId)

  useEffect(() => {
    if (!locationMessage) return
    const timeout = window.setTimeout(() => setLocationMessage(null), 4500)
    return () => window.clearTimeout(timeout)
  }, [locationMessage])

  useEffect(() => {
    if (!mapLoaded) return
    const map = mapRef.current?.getMap()
    if (!map) return

    localizeMapLabels(map, lang)
    map.getCanvas().setAttribute('aria-label', t('map.label'))
  }, [mapLoaded, lang, t])

  useEffect(() => {
    const map = mapRef.current?.getMap()
    if (!map || !mapLoaded || didFitPlaces.current || !places?.length) return

    // The map opens on Liwa, where the festival is: places far off (Mirfa, Sir Bani Yas) would zoom the
    // first view out so far that no place is drawn. They are a zoom-out or a search away.
    const bounds = new LngLatBounds()
    for (const { location } of places) {
      if (Math.abs(location.lat - initialView.latitude) < 0.6 && Math.abs(location.lng - initialView.longitude) < 0.9) bounds.extend([location.lng, location.lat])
    }
    didFitPlaces.current = true
    if (bounds.isEmpty()) return
    // Clear of what floats over the map: the header with the search box on top, the tab bar and the
    // receipt button at the bottom, and room at the sides for miniature labels.
    map.fitBounds(bounds, { padding: { top: 120, bottom: 190, left: 84, right: 84 }, maxZoom: 12, duration: 0 })
    if (map.getZoom() < placesMinZoom) map.setZoom(placesMinZoom)
    setViewport(readViewport(map))
  }, [mapLoaded, places])

  // A place with a picture (its photo, or a landmark/partner illustration), once it is out of a cluster: a
  // round photo with the category or the illustration as a badge. A partner stands out by the colour of its
  // name, which it picks itself (no badge, no pulsing ring).
  function highlightMarker(place: Place, order: number) {
    const selected = place.id === selectedId
    const highlight = place.highlight ?? { miniature: undefined, paid: false, labelColor: undefined }
    const topRank = seasonTop.get(place.id)
    const color = highlight.labelColor ? partnerColors[highlight.labelColor] : undefined
    return (
      <Marker key={place.id} latitude={place.location.lat} longitude={place.location.lng} anchor="bottom" style={{ zIndex: selected ? 3 : 2 }}>
        <button
          type="button"
          aria-label={[
            highlight.paid ? t('map.partnerMarker', { name: place.name }) : place.name,
            topRank && t('map.topRank', { rank: formatNumber(topRank) }),
          ].filter(Boolean).join(', ')}
          aria-pressed={selected}
          onClick={() => setSelectedId(place.id)}
          className={`${dropIn} group flex cursor-pointer flex-col items-center`}
          style={{ '--i': order } as CSSProperties}
        >
          <span className="relative transition-transform duration-200 ease-out group-hover:scale-105 group-aria-pressed:scale-115">
            <PhotoPin photo={place.photos[0]} kind={highlight.miniature} Icon={categoryIcon[place.category]} paid={highlight.paid} color={highlight.labelColor} ring={place.category === 'business' ? 'bg-night' : 'bg-olive'} />
            {topRank && <SeasonTopPinBadge className="-end-0.5 -top-0.5 size-[22px] [&_svg]:size-3" />}
          </span>
          <span
            dir="auto"
            className={`-mt-1 max-w-32 truncate rounded-full px-2 py-0.5 text-[11px] font-semibold shadow-float ${color ? color.label : 'bg-paper text-basalt'}`}
          >
            {place.name}
          </span>
        </button>
      </Marker>
    )
  }

  function updateViewport({ target }: MapLibreEvent) {
    setViewport(readViewport(target))
  }

  function pickFromSearch(place: Place) {
    setSearchOpen(false)
    setSelectedId(place.id)
    mapRef.current?.flyTo({
      center: [place.location.lng, place.location.lat],
      zoom: Math.max(mapRef.current.getZoom(), 12),
      ...(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? { duration: 0 } : {}),
    })
  }

  function locateMe() {
    if (!navigator.geolocation) {
      setLocationMessage('map.locationUnavailable')
      return
    }

    setLocationMessage(null)
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setPosition({ lat: coords.latitude, lng: coords.longitude })
        setLocating(false)
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        mapRef.current?.flyTo({
          center: [coords.longitude, coords.latitude],
          zoom: Math.max(mapRef.current.getZoom(), 13),
          ...(reducedMotion ? { duration: 0 } : {}),
        })
      },
      (error) => {
        setLocating(false)
        setLocationMessage(error.code === 1 ? 'map.locationDenied' : 'map.locationFailed')
      },
      { timeout: 10000, maximumAge: 30000 },
    )
  }

  return (
    <section aria-label={t('map.label')} className="absolute inset-0 isolate bg-chalk">
      <Map
        ref={mapRef}
        initialViewState={initialView}
        mapStyle={mapStyle}
        maxPitch={70}
        // Its own layer: the pins' z-index stays inside the map, under the buttons floating over it.
        style={{ isolation: 'isolate' }}
        // Map credits are in Settings → About: nothing in the corner of the map.
        attributionControl={false}
        locale={{ 'Map.Title': t('map.label') }}
        onLoad={(event) => {
          updateViewport(event)
          setMapLoaded(true)
        }}
        onMove={updateViewport}
        onResize={updateViewport}
        onStyleData={({ target }) => {
          localizeMapLabels(target, lang)
        }}
      >
        {secretAreas.features.length > 0 && (
          <Source id="secret-areas" type="geojson" data={secretAreas}>
            <Layer id="secret-areas-fill" type="fill" paint={{ 'fill-color': secretColor, 'fill-opacity': 0.12 }} />
            <Layer id="secret-areas-line" type="line" paint={{ 'line-color': secretColor, 'line-width': 1.5, 'line-dasharray': [2, 2], 'line-opacity': 0.7 }} />
          </Source>
        )}
        {pins.map(({ place, tier }, order) => {
          if (tier === 'picture') return highlightMarker(place, order)
          const selected = place.id === selectedId
          const topRank = seasonTop.get(place.id)
          if (tier === 'dot') {
            // A place that had no room for its pin: a small dot in its category colour, with a full-size
            // touch target around it. Tapping it picks the place, and the picked one always gets the full pin.
            // A partner's dot is larger, in its own colour and on top, so partners stand out on the overview too.
            const partnerDot = place.highlight?.paid
              ? `size-4 ${place.highlight.labelColor ? partnerColors[place.highlight.labelColor].ring : categoryColor[place.category]}`
              : `size-3.5 ${categoryColor[place.category]}`
            return (
              <Marker key={place.id} latitude={place.location.lat} longitude={place.location.lng} anchor="center" style={{ zIndex: place.highlight?.paid ? 1 : 0 }}>
                <button
                  type="button"
                  aria-label={topRank ? t('map.topMarker', { name: place.name, rank: formatNumber(topRank) }) : place.name}
                  onClick={() => setSelectedId(place.id)}
                  className="group grid size-8 cursor-pointer place-items-center"
                >
                  {/* Snow, not paper, for the rim: at night paper is dark and the dot sank into the terrain. */}
                  <span className={`block rounded-full border-2 border-snow shadow-float transition-transform duration-150 ease-out group-hover:scale-125 ${partnerDot}`} />
                </button>
              </Marker>
            )
          }
          if (place.isLocked) {
            // A secret not earned yet: a lock and the XP that opens it, in the middle of its area.
            return (
              <Marker key={place.id} latitude={place.location.lat} longitude={place.location.lng} anchor="center" style={{ zIndex: selected ? 2 : 1 }}>
                <button
                  type="button"
                  aria-label={t('map.lockedMarker', { name: place.name, xp: formatNumber(place.requiredXp) })}
                  aria-pressed={selected}
                  onClick={() => setSelectedId(place.id)}
                  className={`${dropIn} group flex cursor-pointer items-center gap-1 rounded-full border-2 border-snow bg-pin-secret py-1 ps-1.5 pe-2.5 text-snow shadow-float transition-transform duration-150 hover:scale-105 aria-pressed:scale-110 aria-pressed:ring-4 aria-pressed:ring-signal/60`}
                  style={{ '--i': order } as CSSProperties}
                >
                  <Lock aria-hidden="true" className="size-3.5" strokeWidth={2.2} />
                  <span className="text-[11px] leading-none font-bold tabular-nums">{t('common.xp', { value: formatNumber(place.requiredXp) })}</span>
                </button>
              </Marker>
            )
          }
          const Icon = categoryIcon[place.category]
          return (
            <Marker key={place.id} latitude={place.location.lat} longitude={place.location.lng} anchor="bottom" style={{ zIndex: selected ? 2 : 1 }}>
              <button
                type="button"
                aria-label={topRank ? t('map.topMarker', { name: place.name, rank: formatNumber(topRank) }) : place.name}
                aria-pressed={selected}
                onClick={() => setSelectedId(place.id)}
                className={`${dropIn} group flex cursor-pointer flex-col items-center`}
                style={{ '--i': order } as CSSProperties}
              >
                <span
                  className={`relative grid size-8 place-items-center rounded-full border-2 border-paper text-snow shadow-float transition-transform duration-150 group-hover:scale-110 group-aria-pressed:scale-125 group-aria-pressed:ring-4 group-aria-pressed:ring-signal/60 ${categoryColor[place.category]}`}
                >
                  <Icon aria-hidden="true" className="size-4" strokeWidth={2} />
                  {topRank && <SeasonTopPinBadge />}
                </span>
                <span aria-hidden="true" className="-mt-px h-2 w-0.5 rounded-b-full bg-night/60" />
              </button>
            </Marker>
          )
        })}
        {position && (
          <Marker latitude={position.lat} longitude={position.lng}>
            <span role="img" aria-label={t('map.yourLocation')} className="block size-4 rounded-full border-2 border-paper bg-[#2563eb] ring-8 ring-[#2563eb]/20" />
          </Marker>
        )}
      </Map>

      {!coverGone && <MapLoading leaving={mapLoaded} />}

      <div className="pointer-events-none absolute inset-x-0 top-[var(--top-overlay,0px)]">
        {(isError || (isPending && mapLoaded)) && (
          <p role="status" className="mx-3 mt-2 w-fit rounded-md bg-paper px-3 py-2 text-sm text-haze shadow-float">
            {t(isError ? 'map.loadError' : 'map.loading')}
          </p>
        )}
      </div>

      <div className="pointer-events-none absolute inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+5.75rem)] flex items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          {locationMessage && (
            <p role="status" className="w-fit max-w-64 rounded-md bg-night px-3 py-2 text-sm text-snow shadow-float">
              {t(locationMessage)}
            </p>
          )}
        </div>
        {/* Only the buttons take touches: the empty corner of this column must still move the map. */}
        <div className="flex shrink-0 animate-rise flex-col items-end gap-2 [--stagger-base:250ms] stagger *:pointer-events-auto">
          <button
            type="button"
           
            aria-pressed={tilted}
            aria-label={t('map.relief')}
            title={t('map.relief')}
            onClick={() => {
              const next = !tilted
              setTilted(next)
              mapRef.current?.easeTo({ pitch: next ? 60 : 0, bearing: next ? -12 : 0, duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900 })
            }}
            className="grid size-11 place-items-center rounded-md border border-line bg-paper text-basalt shadow-float transition-colors hover:bg-chalk aria-pressed:border-olive aria-pressed:bg-olive aria-pressed:text-snow"
          >
            <Mountain aria-hidden="true" className="size-5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
           
            aria-label={t('map.locate')}
            title={t('map.locate')}
            disabled={locating}
            onClick={locateMe}
            className="grid size-11 place-items-center rounded-md border border-line bg-paper text-basalt shadow-float transition-colors hover:bg-chalk disabled:opacity-60"
          >
            <Crosshair aria-hidden="true" className={`size-5 ${locating ? 'animate-pulse' : ''}`} strokeWidth={1.75} />
          </button>
          <Link to="/receipt/new" className={`${buttonClass.primary} h-12 rounded-full ps-4 pe-5 shadow-float`}>
            <ReceiptText aria-hidden="true" className="size-5" strokeWidth={1.75} />
            {t('receipt.add')}
          </Link>
        </div>
      </div>

      {searchOpen && (
        <MapSearch places={places ?? []} category={category} onCategory={setCategory} onPick={pickFromSearch} onClose={() => setSearchOpen(false)} />
      )}

      {selectedPlace && <PlaceCard place={selectedPlace} position={position} onClose={() => setSelectedId(null)} />}
    </section>
  )
}

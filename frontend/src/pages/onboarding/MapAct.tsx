import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { Lock } from 'lucide-react'
import { setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Map, { Marker } from 'react-map-gl/maplibre'
import type { MapRef } from 'react-map-gl/maplibre'
import { usePlaces } from '../../api/hooks'
import { formatNumber } from '../../i18n/format'
import { useLanguage } from '../../i18n/useLanguage'
import { categoryIcon } from '../../lib/categoryIcon'
import { HapticPressable } from '../../components/HapticPressable'
import { drive, fx } from '../../lib/haptics'
import type { PlaceCategory } from '../../types'
import { localizeMapLabels } from '../map/localizeMapLabels'
import { buildDesertStyle } from '../map/desertStyle'
import { prefersReducedMotion } from './frame'
import { Hint } from './Hint'
import type { ChapterProps } from './types'

setWorkerUrl(workerUrl)

const LIWA = { longitude: 53.77, latitude: 23.1 }
const ORBIT = { longitude: 50, latitude: 22, zoom: 1.6 }
const FLIGHT_MS = 7200
const PIN_RAIN_SECONDS = 1.5
const FELT_PINS = 6
// The film keeps the day palette, so its map does too.
const filmMapStyle = buildDesertStyle('light')

const pinColor: Record<PlaceCategory, string> = {
  attraction: 'bg-olive',
  business: 'bg-basalt',
  secret: 'bg-pin-secret',
  camp: 'bg-pin-camp',
}

type Beat = 'orbit' | 'secret' | 'unlocked'

/** Chapters 1–2: fall from orbit to Liwa, pins rain down, then the viewer cracks open a secret place. */
export function MapAct({ next, sound, wide }: ChapterProps) {
  const { t } = useTranslation()
  const { lang, dir } = useLanguage()
  const { data: places = [] } = usePlaces()
  const root = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapRef>(null)
  const [loaded, setLoaded] = useState(false)
  const [beat, setBeat] = useState<Beat>('orbit')
  const [landed, setLanded] = useState(false)
  const [secretPoint, setSecretPoint] = useState<{ x: number; y: number } | null>(null)
  const orbit = useRef<gsap.core.Timeline | null>(null)
  const hold = useRef<gsap.core.Tween | null>(null)
  const opened = useRef(false)

  const secret = places.find((place) => place.isLocked) ?? places.find((place) => place.category === 'secret')
  // A real photo on the card: the road through the Liwa dunes.
  const secretPhoto = TEASER_PHOTO
  useEffect(() => {
    new Image().src = secretPhoto // ready before the card flies out of the pin
  }, [secretPhoto])

  useEffect(() => () => drive.stop(), [])

  // The camera frames Liwa in the part of the screen the words leave free: the whole screen in the tall cut, the end
  // side in the wide cut (the facts and the title stand on the start side).
  const wideRef = useRef(wide)
  wideRef.current = wide
  const padding = () => {
    const width = root.current?.clientWidth ?? 0
    const side = wideRef.current ? Math.round(width * 0.4) : 0
    return { top: 0, bottom: 0, left: dir === 'rtl' ? 0 : side, right: dir === 'rtl' ? side : 0 }
  }
  const landing = () => ({ center: [LIWA.longitude, LIWA.latitude] as [number, number], zoom: wideRef.current ? 9.9 : 9.6, pitch: 52, bearing: -14, padding: padding() })

  // ── Orbit: one long fall, facts flying past, pins raining down ──
  useGSAP(() => {
    if (!loaded || !places.length) return
    // The fall ends tilted over the dunes, so the relief reads as landscape.
    // Reduced motion: no flight, the map cuts straight to Liwa.
    if (prefersReducedMotion()) mapRef.current?.jumpTo(landing())
    else mapRef.current?.flyTo({ ...landing(), duration: FLIGHT_MS, curve: 1.7, essential: true })
    sound.whoosh(3.2, 120, 1600)

    const fact = (selector: string) =>
      gsap.timeline()
        .fromTo(selector, { autoAlpha: 0, scale: 1.9, filter: 'blur(14px)' }, { autoAlpha: 1, scale: 1, filter: 'blur(0px)', duration: 0.8, ease: 'expo.out' })
        .call(fx.slam, [], 0.1) // the number slams into place
        .to(selector, { autoAlpha: 0, scale: 0.72, y: -60, filter: 'blur(8px)', duration: 0.55, ease: 'power2.in', onStart: () => fx.whoosh(0.45) }, '+=1.1')

    const counter = { value: 0 }
    let shown = 0
    // The pins land in about a second and a half however many places there are (37 and growing: one by
    // one at a fixed pace it dragged on for six seconds). Only a handful of landings are felt and heard.
    const pinStep = Math.min(0.14, PIN_RAIN_SECONDS / Math.max(1, places.length))
    const feltEvery = Math.max(1, Math.ceil(places.length / FELT_PINS))
    let landedPins = 0
    // The fall is felt as a hum that swells with speed and fades as the map slows into Liwa.
    const fall = { progress: 0 }
    orbit.current = gsap.timeline()
      .to(fall, {
        progress: 1, duration: FLIGHT_MS / 1000 - 0.3, ease: 'none',
        onStart: () => drive.start(0.1, 0.15),
        onUpdate: () => {
          const swell = Math.sin(fall.progress * Math.PI)
          drive.update(0.12 + 0.6 * swell ** 1.4, 0.12 + 0.25 * fall.progress)
        },
        onComplete: () => drive.stop(),
      }, 0)
      .add(fact('.fact-desert'), 0.5)
      .add(fact('.fact-dune'), 3.1)
      .addLabel('pins', FLIGHT_MS / 1000 - 0.3)
      .call(() => setLanded(true), [], 'pins')
      .fromTo('.pin', { y: -90, autoAlpha: 0 }, {
        y: 0, autoAlpha: 1, duration: 0.8, ease: 'bounce.out',
        stagger: {
          each: pinStep,
          onStart: () => {
            if (landedPins++ % feltEvery !== 0) return
            sound.tick(1400 + Math.random() * 600)
            setTimeout(() => fx.land(0.5), 260) // felt when the pin hits the ground, not when it starts falling
          },
        },
      }, 'pins')
      .fromTo('.fact-places', { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0, duration: 0.6, ease: 'expo.out' }, 'pins')
      .to(counter, {
        value: places.length, duration: pinStep * places.length + 0.4, ease: 'none',
        onUpdate: () => {
          const value = Math.round(counter.value)
          if (value === shown) return
          shown = value
          const element = root.current?.querySelector('.fact-places-count')
          if (element) element.textContent = formatNumber(value)
        },
      }, 'pins')
      .to('.fact-places', { autoAlpha: 0, y: -20, duration: 0.4, ease: 'power2.in' }, '+=1.2')
      .call(() => {
        if (!secret) return next()
        const point = mapRef.current?.project([secret.location.lng, secret.location.lat])
        if (point) setSecretPoint({ x: point.x, y: point.y })
        setBeat('secret')
      })
  }, { scope: root, dependencies: [loaded, places.length] })

  // Tap during the fall: land now.
  function land() {
    if (beat !== 'orbit' || !orbit.current) return
    const pinsAt = orbit.current.labels.pins
    if (orbit.current.time() >= pinsAt) return
    mapRef.current?.flyTo({ ...landing(), duration: 700, essential: true })
    gsap.to('.fact-desert, .fact-dune', { autoAlpha: 0, duration: 0.2 })
    orbit.current.seek(pinsAt)
    drive.stop()
    sound.whoosh(0.6, 2000, 300)
    fx.launch(0.5)
  }

  // The cut flips (a phone turned, a window resized) after the landing: reframe Liwa for the new cut and move the
  // spotlight, the ring and the card's starting point onto the secret pin's new spot.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !landed) return
    map.easeTo({ ...landing(), duration: prefersReducedMotion() ? 0 : 600 })
    if (!secret || beat === 'orbit') return
    const follow = () => {
      const point = map.project([secret.location.lng, secret.location.lat])
      setSecretPoint({ x: point.x, y: point.y })
    }
    map.once('moveend', follow)
    return () => {
      map.off('moveend', follow)
    }
    // Only the cut changing moves the camera here; the beats have their own timelines.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wide])
  // In the wide cut the title stays beside the photo; in the tall cut the photo takes its place.
  useEffect(() => {
    if (beat === 'unlocked') gsap.set(root.current?.querySelectorAll('.secret-word') ?? [], { autoAlpha: wide ? 1 : 0 })
  }, [wide, beat])

  // ── Secret: dim the world around the locked pin, hold to crack it open ──
  useGSAP(() => {
    if (beat !== 'secret') return
    gsap.timeline()
      .fromTo('.dim', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.6, ease: 'power2.out', onStart: () => fx.whoosh(0.6) })
      .from('.secret-word', { yPercent: 110, autoAlpha: 0, duration: 0.8, ease: 'expo.out', stagger: { each: 0.07, onStart: () => setTimeout(() => fx.land(0.55), 80) } }, 0.2)
      .from('.hold', { scale: 0.6, autoAlpha: 0, duration: 0.6, ease: 'back.out(2.2)', onStart: () => setTimeout(fx.press, 150) }, 0.4)
      .to('.hold-glow', { scale: 1.6, autoAlpha: 0, duration: 1.4, ease: 'power2.out', repeat: -1 }, 1)
      // Nothing to press: the ring fills by itself and the lock bursts.
      .call(() => openLock(), [], 1.5)
  }, { scope: root, dependencies: [beat] })

  const { contextSafe } = useGSAP({ scope: root })

  const openLock = contextSafe(() => {
    if (opened.current || hold.current) return
    drive.start(0.1, 0.2)
    let step = -1
    gsap.to('.hold-lock', { rotation: 8, duration: 0.06, repeat: -1, yoyo: true, ease: 'none', id: 'shake' })
    hold.current = gsap.to('.hold-ring', {
      strokeDashoffset: 0, duration: 1.2, ease: 'none',
      onUpdate() {
        // Pressure builds: the hum gets stronger and sharper as the ring fills, with a click per notch.
        const progress = this.progress()
        drive.update(0.1 + 0.9 * progress ** 1.3, 0.15 + 0.75 * progress)
        const now = Math.floor(progress * 8)
        if (now !== step) {
          step = now
          sound.tick(500 + now * 140, 0.09)
          fx.tick()
        }
      },
      onComplete: () => unlock(),
    })
  })

  const unlock = contextSafe(() => {
    if (opened.current) return
    opened.current = true
    gsap.getById('shake')?.kill()
    gsap.getById('strain')?.kill()
    drive.stop()
    setBeat('unlocked')
    sound.thud(70)
    sound.shimmer()
    fx.burst()
    setTimeout(() => fx.whoosh(0.7), 180) // the card flying out of the pin
    const card = root.current?.querySelector<HTMLElement>('.photo-card')
    const box = card?.getBoundingClientRect()
    const from = secretPoint && box ? { x: secretPoint.x - (box.left + box.width / 2), y: secretPoint.y - (box.top + box.height / 2) } : { x: 0, y: 0 }
    gsap.timeline()
      .to('.lock-left', { x: -40, y: 30, rotation: -35, autoAlpha: 0, duration: 0.6, ease: 'power3.out' }, 0)
      .to('.lock-right', { x: 40, y: 30, rotation: 35, autoAlpha: 0, duration: 0.6, ease: 'power3.out' }, 0)
      .to(wideRef.current ? '.hold' : '.hold, .secret-word', { autoAlpha: 0, duration: 0.3 }, 0.05)
      .fromTo('.photo-card', { ...from, scale: 0.12, rotation: -14, autoAlpha: 1, filter: 'blur(18px)' },
        { x: 0, y: 0, scale: 1, rotation: -2.5, filter: 'blur(0px)', duration: 1, ease: 'expo.out' }, 0.1)
      .from('.photo-caption, .photo-next', { autoAlpha: 0, y: 16, duration: 0.5, stagger: { each: 0.1, onStart: () => fx.tick() } }, 0.8)
  })

  const words = t('onboarding.secretTitle').trim().split(/\s+/)

  return (
    <div ref={root} className="absolute inset-0 overflow-hidden bg-[#f4efe4]" onClick={land}>
      <Map
        ref={mapRef}
        initialViewState={ORBIT}
        mapStyle={filmMapStyle}
        maxPitch={70}
        interactive={false}
        attributionControl={false}
        onLoad={() => setLoaded(true)}
        onStyleData={({ target }) => {
          localizeMapLabels(target, lang)
        }}
      >
        {places.map((place) => {
          const Icon = place.isLocked ? Lock : categoryIcon[place.category]
          return (
            <Marker key={place.id} latitude={place.location.lat} longitude={place.location.lng} anchor="bottom">
              <span className="pin invisible flex flex-col items-center">
                <span className={`grid size-8 place-items-center rounded-full border-2 border-paper text-chalk shadow-float ${place.isLocked ? 'bg-haze' : pinColor[place.category]}`}>
                  <Icon aria-hidden="true" className="size-4" strokeWidth={2} />
                </span>
                <span aria-hidden="true" className="-mt-px h-2 w-0.5 rounded-b-full bg-basalt/60" />
              </span>
            </Marker>
          )
        })}
      </Map>

      {/* Facts flying past during the fall */}
      {/* Tall: the facts fly past in the middle of the screen. Wide: they stand on the start side, beside the fall. */}
      <div className="pointer-events-none absolute inset-0 grid place-items-center px-5 text-center text-basalt [text-shadow:0_0_18px_#f4efe4,0_0_36px_#f4efe4] wide:end-auto wide:w-[46%] wide:justify-items-start wide:ps-(--film-gutter) wide:pe-0 wide:text-start">
        <Fact className="fact-desert" value={t('onboarding.factDesertValue', { value: formatNumber(650000) })} label={t('onboarding.factDesert')} />
        <Fact className="fact-dune" value={t('onboarding.factDuneValue', { value: formatNumber(300) })} label={t('onboarding.factDune')} />
        <div className="fact-places invisible col-start-1 row-start-1 w-full self-start pt-24 wide:self-center wide:pt-0">
          <p className="font-display text-[22vw] leading-none font-bold sm:text-8xl wide:text-[clamp(4.5rem,11vw,11rem)] short:text-[clamp(3.5rem,18vh,5.5rem)]"><span className="fact-places-count tabular-nums">0</span></p>
          <p className="mx-auto mt-2 max-w-64 text-lg font-medium wide:mx-0 wide:max-w-sm wide:text-xl short:text-base">{t('onboarding.factPlaces')}</p>
        </div>
      </div>

      {beat === 'orbit' && loaded && !landed && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[calc(1.75rem+env(safe-area-inset-bottom))] flex justify-center wide:justify-start wide:ps-(--film-gutter) short:bottom-4">
          <Hint>{t('onboarding.tapToLand')}</Hint>
        </div>
      )}

      {/* Secret beat */}
      {beat !== 'orbit' && secretPoint && (
        <>
          <div
            className="dim absolute inset-0"
            style={{ background: `radial-gradient(circle at ${secretPoint.x}px ${secretPoint.y - 20}px, rgb(28 33 30 / 0.35) 0 52px, rgb(28 33 30 / 0.9) 120px)` }}
          />
          <h2 className="absolute inset-x-0 top-[calc(4.5rem+env(safe-area-inset-top))] flex flex-wrap gap-x-[0.25em] px-5 font-display text-[10.5vw] leading-[1.02] font-bold text-chalk sm:text-6xl wide:end-auto wide:top-1/2 wide:w-[44%] wide:-translate-y-1/2 wide:ps-(--film-gutter) wide:pe-0 wide:text-[clamp(2.5rem,4.8vw,5.25rem)] short:text-[clamp(1.75rem,9vh,2.5rem)]">
            {words.map((word, index) => (
              <span key={index} className="min-w-0 max-w-full overflow-hidden pb-[0.08em]"><span className="secret-word inline-block max-w-full [overflow-wrap:anywhere]">{word}</span></span>
            ))}
          </h2>
          <div aria-hidden="true" className="hold absolute grid size-24 -translate-x-1/2 -translate-y-full place-items-center" style={{ left: secretPoint.x, top: secretPoint.y + 26 }}>
            <span aria-hidden="true" className="hold-glow absolute inset-2 rounded-full border-2 border-signal" />
            <svg aria-hidden="true" viewBox="0 0 100 100" className="absolute inset-0 size-full -rotate-90">
              <circle cx="50" cy="50" r="44" fill="none" stroke="rgb(250 250 247 / 0.2)" strokeWidth="5" />
              <circle className="hold-ring" cx="50" cy="50" r="44" fill="none" stroke="var(--color-signal)" strokeWidth="5" strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1} />
            </svg>
            <span className="hold-lock relative grid size-14 place-items-center rounded-full bg-haze text-chalk shadow-float">
              <Lock aria-hidden="true" className="lock-left absolute size-6 [clip-path:inset(0_50%_0_0)]" strokeWidth={2} />
              <Lock aria-hidden="true" className="lock-right absolute size-6 [clip-path:inset(0_0_0_50%)]" strokeWidth={2} />
            </span>
          </div>

          {/* Tall: the photo lands in the middle. Wide: in the middle of the map side, the title stays beside it. */}
          <div className="pointer-events-none absolute inset-0 grid place-items-center px-8 wide:start-[44%] wide:pt-10 short:pt-8">
            <figure className="photo-card invisible w-full max-w-80 rounded-md bg-paper p-2.5 pb-4 shadow-sheet wide:w-[min(23rem,calc((100dvh-13rem)*0.78))] wide:max-w-none short:w-[min(21rem,calc((100dvh-8rem)*1.5))] short:pb-3">
              <img src={secretPhoto} alt="" className="aspect-[4/5] w-full rounded-sm bg-dune object-cover short:aspect-[16/10]" />
              <figcaption className="photo-caption mt-3 px-1">
                <p className="font-display text-lg font-semibold">{secret?.name}</p>
                <p className="mt-0.5 text-sm text-haze">{t('onboarding.secretCaption')}</p>
              </figcaption>
            </figure>
          </div>
          {beat === 'unlocked' && (
            <HapticPressable
              label={t('onboarding.next')}
              onPress={(event) => {
                event.stopPropagation()
                fx.press()
                fx.whoosh(0.5)
                sound.whoosh(0.6)
                next()
              }}
              className="photo-next absolute inset-x-5 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] grid h-12 place-items-center rounded-md bg-signal font-semibold text-basalt transition-transform active:scale-[0.97] wide:end-auto wide:start-(--film-gutter) wide:bottom-[clamp(1.5rem,10vh,6rem)] wide:h-14 wide:w-64 wide:text-lg short:bottom-5 short:h-12 short:w-52 short:text-base"
            >
              <span aria-hidden="true">{t('onboarding.next')}</span>
            </HapticPressable>
          )}
        </>
      )}
    </div>
  )
}

// The road through the Liwa dunes (photo from the team), served with the app.
const TEASER_PHOTO = '/onboarding/liwa-road.jpg'

function Fact({ className, value, label }: { className: string; value: string; label: string }) {
  return (
    <div className={`${className} invisible col-start-1 row-start-1 w-full`}>
      <p className="font-display text-[11vw] leading-none font-bold whitespace-nowrap sm:text-7xl wide:text-[clamp(3.25rem,7vw,7.5rem)] short:text-[clamp(2.5rem,14vh,4rem)]">{value}</p>
      <p className="mx-auto mt-3 max-w-64 text-base font-medium text-basalt/75 wide:mx-0 wide:max-w-sm wide:text-lg short:text-sm">{label}</p>
    </div>
  )
}

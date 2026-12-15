import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePlaces } from '../../api/hooks'
import { HapticPressable } from '../../components/HapticPressable'
import { formatNumber } from '../../i18n/format'
import { useLanguage } from '../../i18n/useLanguage'
import { stampFrame, stampMotif } from '../../lib/stampArt'
import { drive, fx } from '../../lib/haptics'
import { InkStamp } from '../passport/InkStamp'
import type { ChapterProps } from './types'

type Beat = 'cover' | 'filling' | 'filled'
const LEVEL_XP = 400

/** Chapter 6: the passport lands on the table, opens on a tap and fills with stamps. */
export function PassportAct({ next, sound, wide }: ChapterProps) {
  const { t } = useTranslation()
  const { dir } = useLanguage()
  const root = useRef<HTMLDivElement>(null)
  const [beat, setBeat] = useState<Beat>('cover')
  const { data: places = [] } = usePlaces()
  const stamps = places.slice(0, 6)

  useEffect(() => () => drive.stop(), [])

  useGSAP(() => {
    gsap.timeline()
      .from('.pp-word', { yPercent: 110, duration: 0.8, ease: 'expo.out', stagger: { each: 0.06, onStart: () => setTimeout(() => fx.land(0.5), 80) } })
      // The booklet is tossed onto the table.
      .fromTo('.booklet', { y: 140, rotation: -14, scale: 0.9, autoAlpha: 0 }, { y: 0, rotation: -4, scale: 1, autoAlpha: 1, duration: 0.9, ease: 'expo.out', onStart: () => setTimeout(() => fx.land(0.9), 260) }, 0.2)
  }, { scope: root })

  const { contextSafe } = useGSAP({ scope: root })

  const opened = useRef(false)
  // The cover opens on a tap; no hint, the booklet itself invites it.
  const wideRef = useRef(wide)
  wideRef.current = wide

  // Tall cut: the open booklet grows to the screen width so the stamps read. Wide cut: it is already sized by the
  // screen height, so it stays. When the cut flips after the booklet opened, give it the size of the new cut.
  useEffect(() => {
    if (!opened.current) return
    const booklet = root.current?.querySelector('.booklet')
    if (!booklet) return
    if (wide) gsap.set(booklet, { clearProps: 'width,maxWidth' })
    else gsap.set(booklet, { width: '90%', maxWidth: 360 })
  }, [wide])

  // ── The cover swings open on its spine, the page comes up to the viewer and fills ──
  const open = contextSafe(() => {
    if (opened.current) return
    opened.current = true
    setBeat('filling')
    fx.whoosh(0.6)
    sound.whoosh(0.7, 400, 1800)
    const counter = { value: 0 }
    let shownXp = -1
    gsap.timeline()
      .to('.booklet', { rotation: 0, duration: 0.5, ease: 'power2.out' }, 0)
      .to('.cover', { rotationY: dir === 'rtl' ? 160 : -160, duration: 0.85, ease: 'power3.inOut' }, 0)
      .to('.cover', { autoAlpha: 0, duration: 0.15 }, 0.75)
      .to('.booklet', wideRef.current
        ? { scale: 1.04, duration: 0.6, ease: 'power3.inOut', onComplete: () => fx.land(0.6) }
        : { width: '90%', maxWidth: 360, duration: 0.6, ease: 'power3.inOut', onComplete: () => fx.land(0.6) }, 0.75)
      .from('.pp-head', { autoAlpha: 0, y: -8, duration: 0.4 }, 1.2)
      // Stamps land one after another, each with a hit, each into its own slot.
      .fromTo('.pp-stamp', { scale: 2, rotation: -16, autoAlpha: 0 }, {
        scale: 1, rotation: 0, autoAlpha: 1, duration: 0.28, ease: 'power4.in',
        stagger: {
          each: 0.2,
          onComplete: () => {
            fx.land(1)
            sound.thud(120 + Math.random() * 40)
          },
        },
      }, 1.4)
      .to(counter, {
        value: LEVEL_XP, duration: 1.4, ease: 'power2.out',
        onUpdate: () => {
          const value = Math.round(counter.value / 10) * 10
          if (value === shownXp) return
          if (Math.floor(value / 40) !== Math.floor(shownXp / 40)) fx.tick()
          shownXp = value
          const element = root.current?.querySelector('.pp-xp')
          if (element) element.textContent = formatNumber(value)
        },
      }, 1.5)
      .fromTo('.pp-bar', { scaleX: 0 }, { scaleX: 1, duration: 1.4, ease: 'power2.out' }, 1.5)
      .fromTo('.pp-level', { scale: 1.8, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: 0.5, ease: 'back.out(2)', onStart: () => { fx.slam(); sound.shimmer() } }, '+=0.05')
      .call(() => setBeat('filled'), [], '+=0.3')
  })

  useGSAP(() => {
    if (beat === 'filled') gsap.from('.pp-next', { autoAlpha: 0, y: 14, duration: 0.4 })
  }, { scope: root, dependencies: [beat] })

  const title = t('onboarding.passportTitle').trim().split(/\s+/)

  return (
    <div ref={root} className="absolute inset-0 overflow-hidden bg-chalk text-basalt select-none">
      {/* Tall: title, booklet, button, top to bottom. Wide: title and button on the start side, the booklet on the end
          side as tall as the screen allows. */}
      <div className="pp-scene absolute inset-0 flex flex-col pt-[calc(4.25rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))] wide:grid wide:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] wide:grid-rows-[1fr_auto_1fr] wide:gap-x-[clamp(2rem,5vw,6rem)] wide:px-(--film-gutter) wide:pt-[calc(5rem+env(safe-area-inset-top))] wide:pb-[clamp(1.5rem,5vh,3.5rem)] short:pt-11 short:pb-4">
          <h2 className="flex flex-wrap gap-x-[0.25em] px-5 font-display text-[8vw] leading-[1.02] font-bold sm:text-5xl wide:col-start-1 wide:row-start-1 wide:self-end wide:px-0 wide:text-[clamp(2.25rem,4.4vw,4.75rem)] short:text-[clamp(1.5rem,8vh,2.25rem)]">
            {title.map((word, index) => (
              <span key={index} className="min-w-0 max-w-full overflow-hidden pb-[0.08em]"><span className="pp-word inline-block max-w-full [overflow-wrap:anywhere]">{word}</span></span>
            ))}
          </h2>

          <div className="grid min-h-0 flex-1 place-items-center px-4 wide:col-start-2 wide:row-span-3 wide:row-start-1 wide:px-0">
            <div className="booklet relative aspect-[88/125] w-[62%] max-w-64 [perspective:1400px] wide:h-[min(calc(100dvh-11rem),38rem)] wide:w-auto wide:max-w-none short:h-[calc(100dvh-5.5rem)]">
              {/* Inside page */}
              <div className="absolute inset-0 flex flex-col overflow-hidden rounded-[10px] bg-dune p-[7%] shadow-sheet">
                <div className="pp-head">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="pp-level invisible font-display text-lg font-bold">{t('passport.levelName', { level: formatNumber(3) })}</p>
                    <p className="font-display text-base font-bold tabular-nums"><span className="pp-xp">0</span> <span className="text-xs text-haze">{t('common.xpUnit')}</span></p>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line"><div className="pp-bar h-full origin-left scale-x-0 rounded-full bg-olive rtl:origin-right" /></div>
                </div>
                <ul className="mt-[6%] grid min-h-0 flex-1 grid-cols-2 content-evenly justify-items-center gap-y-[3%]">
                  {stamps.map((place, index) => (
                    <li key={place.id} className="relative aspect-square w-[74%]">
                      <span aria-hidden="true" className="absolute inset-[6%] rounded-full border-2 border-dashed border-dune-deep" />
                      <div className="pp-stamp invisible absolute inset-0 will-change-transform">
                        <InkStamp name={place.name} motif={stampMotif(place)} frame={stampFrame(place.id)} collected seed={index} />
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Cover */}
              <HapticPressable
                label={t('onboarding.passportOpen')}
                onPress={open}
                className="cover absolute inset-0 origin-left rounded-[10px] bg-olive text-foil shadow-sheet [backface-visibility:hidden] [transform-style:preserve-3d] rtl:origin-right"
              >
                <PassportCover title={t('onboarding.passportCover')} brand={t('common.appName')} />
              </HapticPressable>
            </div>
          </div>

          <div className="grid h-12 place-items-center px-5 wide:col-start-1 wide:row-start-2 wide:mt-8 wide:h-14 wide:place-items-start wide:px-0 short:mt-4 short:h-12">
            {beat === 'filled' && (
              <HapticPressable
                label={t('onboarding.next')}
                onPress={() => {
                  fx.press()
                  fx.whoosh(0.5)
                  sound.whoosh(0.6)
                  next()
                }}
                className="pp-next relative grid h-12 w-full place-items-center rounded-md bg-signal font-semibold text-night transition-transform active:scale-[0.97] wide:h-14 wide:w-64 wide:text-lg short:h-12 short:w-52 short:text-base"
              >
                <span aria-hidden="true">{t('onboarding.next')}</span>
              </HapticPressable>
            )}
          </div>
        </div>

    </div>
  )
}

/** Passport cover: spine with stitching, foil emblem (sun over dunes inside a seal), title, brand. */
function PassportCover({ title, brand }: { title: string; brand: string }) {
  return (
    <span className="absolute inset-0 overflow-hidden rounded-[10px]">
      <span aria-hidden="true" className="absolute inset-y-0 start-0 w-[9%] border-e border-dashed border-foil/35 bg-olive-deep" />
      <svg aria-hidden="true" viewBox="0 0 100 140" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full text-snow opacity-[0.07]">
        <g fill="none" stroke="currentColor" strokeWidth="0.6">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => <ellipse key={i} cx="80" cy="120" rx={10 + i * 9} ry={6 + i * 6} />)}
        </g>
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-between ps-[9%] pt-[16%] pb-[10%] text-center">
        <svg aria-hidden="true" viewBox="0 0 100 100" className="w-[48%] text-foil">
          <g fill="none" stroke="currentColor" strokeWidth="2.2">
            <circle cx="50" cy="50" r="46" />
            <circle cx="50" cy="50" r="40" strokeWidth="1" />
            <circle cx="50" cy="40" r="11" />
            {[0, 45, 90, 135, 180].map((angle) => (
              <line key={angle} x1="50" y1="40" x2={50 + Math.cos(((angle + 180) * Math.PI) / 180) * 19} y2={40 + Math.sin(((angle + 180) * Math.PI) / 180) * 19} strokeWidth="1.6" strokeDasharray="0 13 6" />
            ))}
            <path d="M 18 64 C 30 54, 40 54, 52 62 S 72 58, 82 62" />
            <path d="M 22 74 C 34 66, 46 68, 58 72 S 74 70, 80 72" />
          </g>
        </svg>
        <span className="block font-display text-[clamp(18px,6vw,26px)] leading-tight font-bold wide:text-[clamp(16px,3.6vh,30px)]">{title}</span>
        <span className="block text-[10px] font-semibold tracking-[0.2em] opacity-70">{brand}</span>
      </span>
    </span>
  )
}

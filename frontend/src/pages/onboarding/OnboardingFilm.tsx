import gsap from 'gsap'
import { FastForward, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { ColdOpen } from './ColdOpen'
import { MapAct } from './MapAct'
import { PassportAct } from './PassportAct'
import { ReceiptAct } from './ReceiptAct'
import { RoadbookAct } from './RoadbookAct'
import { SeasonAct } from './SeasonAct'
import { dampHaptics, drive, fx } from '../../lib/haptics'
import { isEnabled } from '../../lib/preferences'
import { useWideFrame } from './frame'
import { markFilmSeen } from './seen'
import { createFilmSound } from './sound'
import type { ChapterProps } from './types'

// Our SVG strokes use pathLength="1", so dash offsets are fractions. GSAP rounds px values by
// default, which turned every line draw into a jump from 0 to 1.
gsap.defaults({ autoRound: false })

// Chapters in order; see docs/onboarding.md for the full storyboard.
const chapters: ComponentType<ChapterProps>[] = [ColdOpen, MapAct, RoadbookAct, ReceiptAct, PassportAct, SeasonAct]

/** Names of the chapters, in order, for the chapter rail of the wide cut. */
const chapterKeys = ['liwa', 'secrets', 'routes', 'receipts', 'passport', 'season'] as const

/** How much faster the film runs while it is pressed. */
const FAST = 3

// The side margin of the wide cut: grows with the screen, never closer to a notch than 1rem.
const frameStyle = {
  '--film-gutter': 'max(clamp(1.25rem, 5vw, 6rem), calc(env(safe-area-inset-left) + 1rem), calc(env(safe-area-inset-right) + 1rem))',
} as CSSProperties

/** First-launch film. Sits above the live app; when it ends, it gets out of the way and the app is there. */
export function OnboardingFilm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const sound = useMemo(() => {
    const filmSound = createFilmSound()
    filmSound.setMuted(!isEnabled('sound')) // Settings → Sound off: the film starts muted
    return filmSound
  }, [])
  // `?film=3` starts at chapter 3 (for testing a single chapter).
  const [index, setIndex] = useState(() => {
    const start = Number(new URLSearchParams(window.location.search).get('film'))
    return Number.isInteger(start) && start > 0 && start < chapters.length ? start : 0
  })
  const [muted, setMuted] = useState(() => !isEnabled('sound'))
  const finishing = useRef(false)
  // Tall cut on a phone upright, wide cut on anything landscape. Turning the phone switches the cut in place: the
  // chapter keeps playing and only re-lays itself out.
  const wide = useWideFrame()
  // The film is as tall as the window really is. An installed web app on iOS can size `inset: 0` / `100vh` by the
  // whole screen while the page starts below the status bar, which pushed the bottom row (and its Next button) off
  // the screen; innerHeight is the visible height in every mode.
  const [height, setHeight] = useState(() => window.innerHeight)
  useEffect(() => {
    const update = () => setHeight(window.innerHeight)
    window.addEventListener('resize', update)
    window.visualViewport?.addEventListener('resize', update)
    return () => {
      window.removeEventListener('resize', update)
      window.visualViewport?.removeEventListener('resize', update)
    }
  }, [])

  useEffect(() => {
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    // The film is dense with motion, so it is felt sparingly: about a third of the strength, no two hits closer than
    // 350 ms, and no sustained buzz at all (no hum under the fall, the car or the race): only the hits remain.
    const undamp = dampHaptics(0.35, 350, { continuous: false })
    return () => {
      document.body.style.overflow = overflow
      undamp()
      sound.dispose()
    }
  }, [sound])

  function finish() {
    if (finishing.current) return
    finishing.current = true
    markFilmSeen()
    sound.stopWind()
    sound.whoosh(0.9, 2400, 200)
    drive.stop()
    fx.whoosh(0.7)
    gsap.to(root.current, { autoAlpha: 0, scale: 1.06, duration: 0.7, ease: 'power3.inOut', onComplete: onDone })
  }

  // A keyboard leaves the film with Escape, like any dialog.
  const finishRef = useRef(finish)
  finishRef.current = finish
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') finishRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Press anywhere that is not a control and the film runs faster (every GSAP timeline: lines, facts, the car, the
  // race...) for as long as the finger or the button is down, and a moment after, so a short tap is felt too.
  // Controls and the chapters' own tap targets keep doing just what they say.
  const [fast, setFast] = useState(false)
  useEffect(() => {
    const element = root.current
    if (!element) return
    let slowDown: ReturnType<typeof setTimeout> | undefined
    let held = false
    const press = (event: PointerEvent) => {
      if ((event.target as Element).closest('button, a, input, label')) return
      clearTimeout(slowDown)
      held = true
      gsap.globalTimeline.timeScale(FAST)
      setFast(true)
    }
    const release = () => {
      if (!held) return
      held = false
      slowDown = setTimeout(() => {
        gsap.globalTimeline.timeScale(1)
        setFast(false)
      }, 450)
    }
    element.addEventListener('pointerdown', press)
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    return () => {
      clearTimeout(slowDown)
      element.removeEventListener('pointerdown', press)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      gsap.globalTimeline.timeScale(1)
    }
  }, [])

  function next() {
    if (index >= chapters.length - 1) finish()
    else setIndex(index + 1)
  }

  const Chapter = chapters[index]
  const progress = (chapter: number) => `scaleX(${chapter < index ? 1 : chapter === index ? 0.5 : 0})`

  const controls = (
    <>
      {/* Shown while the film runs fast, next to the controls. */}
      <span aria-hidden="true" className={`grid size-9 place-items-center rounded-full bg-basalt/40 text-chalk backdrop-blur-sm transition-opacity duration-200 wide:size-10 ${fast ? 'opacity-100' : 'opacity-0'}`}>
        <FastForward className="size-4 fill-current" />
      </span>
      <button
        type="button"
        aria-label={t(muted ? 'onboarding.unmute' : 'onboarding.mute')}
        onClick={() => {
          sound.setMuted(!muted)
          setMuted(!muted)
        }}
        className="pointer-events-auto grid size-9 cursor-pointer place-items-center rounded-full bg-basalt/40 text-chalk backdrop-blur-sm transition-colors hover:bg-basalt/60 wide:size-10"
      >
        {muted ? <VolumeX aria-hidden="true" className="size-4" /> : <Volume2 aria-hidden="true" className="size-4" />}
      </button>
      <button
        type="button"
        onClick={finish}
        className="pointer-events-auto h-9 cursor-pointer rounded-full bg-basalt/40 px-4 text-sm font-medium text-chalk backdrop-blur-sm transition-colors hover:bg-basalt/60 wide:h-10 wide:px-5"
      >
        {t('onboarding.skip')}
      </button>
    </>
  )

  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={t('onboarding.label')}
      data-frame={wide ? 'wide' : 'tall'}
      style={{ ...frameStyle, height }}
      // The film always plays in the day palette; the text colour is set here too, or it would be inherited already
      // resolved from the page in the dark theme (light text on the film's paper cards).
      className="theme-light fixed inset-x-0 top-0 z-50 bg-basalt text-basalt"
    >
      {/* Tall: on a phone the film fills the screen, a tablet upright gets it in a phone-wide column.
          Wide: every chapter is composed for the landscape frame and fills it edge to edge. */}
      <div className={wide ? 'absolute inset-0 overflow-hidden' : 'relative mx-auto h-full w-full max-w-[30rem] overflow-hidden sm:shadow-[0_0_0_1px_rgb(250_250_247/0.06)]'}>
        <Chapter key={index} next={next} sound={sound} wide={wide} />

        {wide ? (
          // The wide cut's top rail: the chapters by name (a click jumps to one), sound and Skip in the end corner. The
          // rail blends with the picture under it (difference), so it reads on the night dunes and on the chalk pages;
          // the blend has to sit on the layer itself, a stacking context in between would cut it off from the picture.
          <>
            <nav className="pointer-events-none absolute start-0 top-0 z-20 w-[min(48rem,calc(100%-var(--film-gutter)*2-12rem))] ps-(--film-gutter) pt-[calc(1.25rem+env(safe-area-inset-top))] text-chalk mix-blend-difference short:pt-2.5">
            <ol aria-label={t('onboarding.chapters')} className="pointer-events-auto grid grid-cols-6 gap-2">
              {chapters.map((_, chapter) => (
                <li key={chapter} className="min-w-0">
                  <button
                    type="button"
                    aria-current={chapter === index ? 'step' : undefined}
                    onClick={() => setIndex(chapter)}
                    className="group block w-full cursor-pointer pt-2.5 pb-1.5 text-start"
                  >
                    <span className="block h-0.5 overflow-hidden rounded-full bg-chalk/30">
                      <span className="block h-full origin-left bg-chalk transition-transform duration-500 ease-out rtl:origin-right" style={{ transform: progress(chapter) }} />
                    </span>
                    <span className={`mt-2 block truncate text-xs font-medium transition-opacity short:hidden ${chapter === index ? 'opacity-100' : 'opacity-55 group-hover:opacity-90'}`}>
                      {t(`onboarding.chapter.${chapterKeys[chapter]}.title`)}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            </nav>
            <div className="pointer-events-none absolute end-0 top-0 z-20 flex gap-2 pe-(--film-gutter) pt-[calc(1.25rem+env(safe-area-inset-top))] short:pt-2.5">{controls}</div>
          </>
        ) : (
          <>
            {/* Same as the wide rail: the blend sits on its own layer so it reaches the chalk pages under it. */}
            <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex gap-1 px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] mix-blend-difference" aria-hidden="true">
              {chapters.map((_, chapter) => (
                <span key={chapter} className="h-0.5 flex-1 overflow-hidden rounded-full bg-chalk/25">
                  <span className="block h-full origin-left bg-chalk transition-transform duration-500 ease-out rtl:origin-right" style={{ transform: progress(chapter) }} />
                </span>
              ))}
            </div>
            <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-end gap-2 px-4 pt-[calc(1.25rem+env(safe-area-inset-top))]">{controls}</div>
          </>
        )}
      </div>
    </div>
  )
}

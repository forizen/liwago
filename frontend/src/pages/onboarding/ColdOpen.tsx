import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HapticPressable } from '../../components/HapticPressable'
import { drive, fx } from '../../lib/haptics'
import { useLanguage } from '../../i18n/useLanguage'
import type { ChapterProps } from './types'

const LINES = 26
const HERO = 15

const HEIGHT = 844 // the drawing is always this tall; its width follows the screen

/** One dune ridge: a wavy line across a drawing `width` wide, a bit different for every index. */
function ridge(index: number, width: number): string {
  const baseY = 150 + index * 26
  const amp = 14 + ((index * 37) % 23)
  const phase = index * 0.9
  // A bend every ~60 units whatever the width: on a wide screen the dunes go on, they are not stretched.
  const count = Math.ceil((width + 80) / 60) + 1
  const points = Array.from({ length: count }, (_, step) => {
    const x = -40 + step * 60
    const y = baseY + Math.sin(step * 0.95 + phase) * amp + Math.cos(step * 0.4 + index) * amp * 0.5
    return [x, y] as const
  })
  return points.reduce((path, [x, y], step) => {
    if (step === 0) return `M ${x} ${y}`
    const [px, py] = points[step - 1]
    const cx = (px + x) / 2
    return `${path} C ${cx} ${py}, ${cx} ${y}, ${x} ${y}`
  }, '')
}

export function ColdOpen({ next, sound, wide }: ChapterProps) {
  const { t } = useTranslation()
  const { dir } = useLanguage()
  const root = useRef<HTMLDivElement>(null)
  const started = useRef(false)
  // The drawing takes the frame's proportions, so the lines keep their shape in any frame, also in landscape.
  const [width, setWidth] = useState(390)
  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const resize = () => setWidth(Math.round((HEIGHT * element.clientWidth) / Math.max(1, element.clientHeight)))
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const paths = useMemo(() => Array.from({ length: LINES }, (_, index) => ridge(index, width)), [width])
  const name = t('common.appName')
  // Arabic letters join, so they cannot be split and animated one by one.
  const letters = dir === 'rtl' ? [name] : [...name]

  useEffect(() => () => drive.stop(), [])

  // The wordmark runs edge to edge: size it to the space it has, whatever the name and language. Tall cut: the whole
  // screen width. Wide cut: the start side of the frame (the copy sits beside it), and never taller than about a
  // third of the screen, so on a phone on its side it still leaves room for the dunes.
  const wordmark = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const element = wordmark.current
    if (!element) return
    const fit = () => {
      element.style.fontSize = '100px'
      const available = element.parentElement!.clientWidth
      const cap = wide ? Math.min(280, (root.current?.clientHeight ?? 800) * 0.3) : 160
      element.style.fontSize = `${Math.min(cap, (100 * available) / element.scrollWidth)}px`
    }
    fit()
    void document.fonts.ready.then(fit)
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [name, wide])

  const { contextSafe } = useGSAP(() => {
    const tl = gsap.timeline({ defaults: { ease: 'power3.out' } })
    // Haptics follow the picture: the hero line is a hum that swells as it draws, every other ridge
    // is a soft tap, every letter lands with weight, the button pops.
    tl.set('.ridge', { strokeDashoffset: 1 })
      .to('.ridge-hero', {
        strokeDashoffset: 0, duration: 1.6, ease: 'power2.inOut',
        onStart: () => drive.start(0.1, 0.1),
        onUpdate() {
          drive.update(0.12 + 0.5 * Math.sin(this.progress() * Math.PI), 0.1 + 0.3 * this.progress())
        },
        onComplete: () => drive.stop(),
      }, 0.3)
      .to('.ridge:not(.ridge-hero)', {
        strokeDashoffset: 0, duration: 1.8, ease: 'power2.inOut',
        stagger: { amount: 1.4, from: HERO, onStart: () => fx.land(0.15 + Math.random() * 0.2) },
      }, 1.2)
      .from('.ridges', { y: 40, duration: 3.4, ease: 'power2.out' }, 0.3)
      .from('.letter', {
        yPercent: 115, duration: 1.1, ease: 'expo.out',
        stagger: { each: 0.06, onStart: () => setTimeout(() => fx.land(0.75), 90) },
      }, 2.1)
      .from('.tagline', { autoAlpha: 0, y: 16, duration: 0.8, onStart: fx.tick }, 2.8)
      .from('.begin', { autoAlpha: 0, scale: 0.9, duration: 0.6, ease: 'back.out(2)', onStart: () => setTimeout(fx.press, 120) }, 3.3)
      // The ring grows by the same few pixels on every side (a scale would push a wide pill far sideways
      // and off the screen while barely moving up and down).
      .fromTo('.begin-ring', { top: 0, right: 0, bottom: 0, left: 0, autoAlpha: 1 }, { top: -12, right: -12, bottom: -12, left: -12, autoAlpha: 0, duration: 1.6, ease: 'power2.out', repeat: -1 }, 3.6)
  }, { scope: root })

  const begin = contextSafe(() => {
    if (started.current) return
    started.current = true
    sound.unlock()
    sound.whoosh(1, 200, 2400)
    drive.stop()
    fx.launch(0.95)
    gsap.timeline({ onComplete: next })
      .to('.begin, .tagline', { autoAlpha: 0, y: -10, duration: 0.25 })
      .to('.letter', { yPercent: -115, duration: 0.5, ease: 'power3.in', stagger: 0.03 }, 0)
      .to('.ridge', { y: -900, duration: 0.9, ease: 'power3.in', stagger: { amount: 0.35, from: 'end' } }, 0.1)
  })

  return (
    <div ref={root} className="absolute inset-0 flex flex-col justify-end overflow-hidden bg-basalt text-start text-chalk">
      {/* The whole screen is the start button; the switch under the finger gives the iOS haptic. */}
      <HapticPressable label={t('onboarding.begin')} onPress={begin} className="absolute inset-0 z-10" />
      <svg aria-hidden="true" viewBox={`0 0 ${width} ${HEIGHT}`} preserveAspectRatio="xMidYMid slice" className="ridges absolute inset-0 size-full">
        {paths.map((d, index) => (
          <path
            key={index}
            d={d}
            pathLength={1}
            strokeDasharray={1}
            fill="none"
            className={`ridge ${index === HERO ? 'ridge-hero' : ''}`}
            stroke={index === HERO ? 'var(--color-signal)' : 'var(--color-chalk)'}
            strokeOpacity={index === HERO ? 1 : 0.06 + (index / LINES) * 0.16}
            strokeWidth={index === HERO ? 2 : 1}
          />
        ))}
      </svg>

      {/* Tall: wordmark, line and button stacked at the bottom. Wide: the wordmark runs along the bottom of the frame on
          the start side, the line and the button stand beside it on its baseline. */}
      <div className="relative px-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))] wide:flex wide:items-end wide:gap-[clamp(2rem,5vw,6rem)] wide:px-(--film-gutter) wide:pb-[clamp(2rem,9vh,6rem)] short:pb-6">
        <div className="min-w-0 wide:flex-1">
          <p ref={wordmark} aria-hidden="true" className="flex w-fit overflow-hidden font-display leading-[0.95] font-bold whitespace-nowrap">
            {letters.map((letter, index) => (
              <span key={index} className="letter inline-block">{letter}</span>
            ))}
          </p>
        </div>
        <div className="wide:w-[min(22rem,30vw)] wide:shrink-0 wide:pb-[1vh]">
          <p className="tagline mt-4 max-w-72 text-lg leading-snug text-chalk/80 wide:mt-0 wide:max-w-none wide:text-[clamp(1.0625rem,1.35vw,1.375rem)] short:text-base">{t('onboarding.tagline')}</p>
          <span className="begin relative ms-2 mt-8 inline-flex h-12 items-center rounded-full bg-signal px-6 font-semibold text-basalt wide:ms-0 wide:mt-6 wide:h-14 wide:px-8 wide:text-lg short:mt-4 short:h-12 short:px-6 short:text-base">
            <span aria-hidden="true" className="begin-ring absolute inset-0 rounded-full border-2 border-signal" />
            {t('onboarding.begin')}
          </span>
        </div>
      </div>
    </div>
  )
}

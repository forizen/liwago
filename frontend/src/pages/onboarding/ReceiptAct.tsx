import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { BadgeCheck, Store } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePlaces } from '../../api/hooks'
import { HapticPressable } from '../../components/HapticPressable'
import { formatDate, formatMoney, formatNumber } from '../../i18n/format'
import { drive, fx } from '../../lib/haptics'
import { stampFrame } from '../../lib/stampArt'
import { InkStamp } from '../passport/InkStamp'
import { prefersReducedMotion } from './frame'
import { Hint, TapRings } from './Hint'
import type { ChapterProps } from './types'

type Beat = 'print' | 'scan' | 'stamp' | 'stamped'
const XP = 1000  // same scale as the backend (v0.4: XP ×10)

/** Chapters 4–5: a receipt prints out of the top of the screen, gets scanned, and the viewer slams the stamp. */
export function ReceiptAct({ next, sound }: ChapterProps) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const [beat, setBeat] = useState<Beat>('print')
  const { data: places = [] } = usePlaces()
  const merchant = places.find((place) => place.category === 'business')?.name ?? 'Oasis Date Cafe'
  const items = [
    { name: t('onboarding.receiptTea'), quantity: 2, total: 10 },
    { name: t('onboarding.receiptSweets'), quantity: 1, total: 32.5 },
  ]
  const total = items.reduce((sum, item) => sum + item.total, 0)
  const otherStamps = places.filter((place) => place.name !== merchant).slice(0, 4).map((place) => place.name)

  useEffect(() => () => drive.stop(), [])

  // ── Print: the paper feeds out of a slot in jerky printer steps ──
  useGSAP(() => {
    let step = -1
    gsap.set('.spread', { autoAlpha: 0, y: 80 })
    gsap.timeline()
      .from('.rc-word', { yPercent: 110, duration: 0.8, ease: 'expo.out', stagger: { each: 0.06, onStart: () => setTimeout(() => fx.land(0.5), 80) } })
      .from('.slot', { scaleX: 0, duration: 0.5, ease: 'expo.out', onStart: fx.press }, 0.3)
      .fromTo('.receipt-paper', { yPercent: -100 }, {
        yPercent: 0, duration: 2, ease: 'steps(14)',
        onStart: () => fx.feed(2),
        onUpdate() {
          const now = Math.floor(this.progress() * 14)
          if (now !== step) {
            step = now
            sound.tick(2400 + Math.random() * 400, 0.05)
          }
        },
      }, 0.7)
      .call(() => setBeat('scan'), [], '+=0.1')
      .from('.scan-button', { autoAlpha: 0, y: 12, duration: 0.4, ease: 'back.out(2)', onStart: fx.press })
  }, { scope: root })

  const { contextSafe } = useGSAP({ scope: root })

  const scan = contextSafe(() => {
    if (beat !== 'scan') return
    setBeat('stamp')
    fx.press()
    sound.whoosh(1, 600, 2400)
    const paper = root.current?.querySelector<HTMLElement>('.receipt-paper')
    const height = paper?.offsetHeight ?? 300
    gsap.timeline()
      .to('.scan-button', { autoAlpha: 0, duration: 0.2 })
      .fromTo('.scan-band', { y: 0, autoAlpha: 1 }, {
        y: height, duration: 1.1, ease: 'power1.inOut',
        onStart: () => drive.start(0.3, 0.8),
        onUpdate() {
          drive.update(0.25 + 0.35 * Math.sin(this.progress() * Math.PI), 0.85)
        },
        onComplete: () => drive.stop(),
      }, 0)
      .to('.scan-band', { autoAlpha: 0, duration: 0.2 })
      .fromTo('.partner-chip', { autoAlpha: 0, scale: 0.8 }, { autoAlpha: 1, scale: 1, duration: 0.5, ease: 'back.out(2.4)', onStart: () => { fx.sparkle(); sound.shimmer() } })
      // The receipt leaves the stage; the passport opens on an empty slot; the stamp hovers over it.
      .to('.receipt-wrap', { yPercent: -40, autoAlpha: 0, duration: 0.6, ease: 'power3.in' }, '+=0.7')
      .to('.spread', { autoAlpha: 1, y: 0, duration: 0.8, ease: 'expo.out', onStart: () => fx.whoosh(0.6) }, '-=0.15')
      .fromTo('.hover-stamp', { autoAlpha: 0, scale: 1.6, y: -90 }, { autoAlpha: 1, scale: 1.18, y: -46, duration: 0.6, ease: 'power2.out', onStart: fx.press }, '-=0.35')
      .to('.hover-stamp', { y: -58, duration: 0.9, ease: 'sine.inOut', repeat: -1, yoyo: true, id: 'bob' })
      .from('.stamp-hint', { autoAlpha: 0, y: 10, duration: 0.45, ease: 'back.out(2)' }, '<')
  })

  const slam = contextSafe(() => {
    if (beat !== 'stamp' || !root.current?.querySelector('.hover-stamp')) return
    setBeat('stamped')
    gsap.getById('bob')?.kill()
    const counter = { value: 0 }
    let shown = 0
    gsap.timeline()
      .to('.stamp-hint, .stamp-rings', { autoAlpha: 0, duration: 0.15 }, 0)
      .to('.slot-outline', { autoAlpha: 0, duration: 0.2 }, 0.2)
      // Wind-up, then the hit.
      .to('.hover-stamp', { y: -90, scale: 1.32, rotation: -10, duration: 0.14, ease: 'power2.out' }, 0)
      .to('.hover-stamp', {
        y: 0, scale: 1, rotation: -4, duration: 0.12, ease: 'power4.in',
        onComplete: () => {
          fx.stamp()
          sound.thud(85)
          // Pressed into the paper: no more hover shadow.
          gsap.set('.hover-stamp', { filter: 'none' })
        },
      })
      .fromTo('.ink-splash', { scale: 0.4, autoAlpha: 0.45 }, { scale: 1.6, autoAlpha: 0, duration: 0.7, ease: 'expo.out' })
      // The hit shakes the table (not with reduced motion).
      .to('.spread', { keyframes: prefersReducedMotion() ? { x: [0], y: [0] } : { x: [0, -9, 7, -4, 2, 0], y: [0, 6, -4, 2, 0] }, duration: 0.38, ease: 'none' }, '<')
      .fromTo('.xp-burst', { autoAlpha: 0, y: 20, scale: 0.7 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.5, ease: 'back.out(2.5)', onStart: fx.sparkle }, '-=0.25')
      .to(counter, {
        value: XP, duration: 0.9, ease: 'power3.out',
        onUpdate: () => {
          const value = Math.round(counter.value / 50) * 50  // ~20 haptic ticks
          if (value === shown) return
          shown = value
          fx.tick()
          const element = root.current?.querySelector('.xp-value')
          if (element) element.textContent = formatNumber(value)
        },
      }, '<')
      .from('.rc-next', { autoAlpha: 0, y: 14, duration: 0.4 }, '+=0.2')
  })

  const title = t('onboarding.receiptTitle').trim().split(/\s+/)

  return (
    <div ref={root} className="absolute inset-0 overflow-hidden bg-basalt text-chalk">
      {/* Tall: title on top, the receipt and then the passport below it, the button at the bottom. Wide: title and button
          on the start side; the printer, and then the open passport, on the end side. */}
      <div className="rc-stage absolute inset-0">
        <h2 className="absolute inset-x-0 top-[calc(4.5rem+env(safe-area-inset-top))] flex flex-wrap gap-x-[0.25em] px-5 font-display text-[9vw] leading-[1.02] font-bold sm:text-5xl wide:end-auto wide:top-1/2 wide:w-[42%] wide:-translate-y-1/2 wide:ps-(--film-gutter) wide:pe-0 wide:text-[clamp(2.25rem,4.4vw,4.75rem)] short:text-[clamp(1.5rem,8vh,2.25rem)]">
          {title.map((word, index) => (
            <span key={index} className="min-w-0 max-w-full overflow-hidden pb-[0.08em]"><span className="rc-word inline-block max-w-full [overflow-wrap:anywhere]">{word}</span></span>
          ))}
        </h2>

        <div className="receipt-wrap absolute inset-x-0 top-[34%] mx-auto w-[74%] max-w-72 origin-top wide:start-[46%] wide:end-(--film-gutter) wide:top-[max(6rem,18%)] wide:w-[min(23rem,30vw)] wide:max-w-none short:top-11 short:w-60">
          <div aria-hidden="true" className="slot relative z-10 h-2.5 rounded-full bg-[#0e1210] shadow-[0_2px_0_rgb(255_255_255/0.06)]" />
          <div className="-mt-1 overflow-hidden px-2">
            <div className="receipt-paper relative bg-paper px-4 pt-4 pb-6 font-sans text-sm text-basalt wide:text-base short:pt-3 short:pb-4 short:text-sm [mask-image:conic-gradient(from_-45deg_at_bottom,#0000,#000_1deg_89deg,#0000_90deg)_50%/12px_100%]">
              <p className="flex items-center gap-1.5 font-display text-base font-semibold"><Store aria-hidden="true" className="size-4" strokeWidth={1.75} />{merchant}</p>
              <p className="mt-0.5 text-xs text-haze">{formatDate(new Date().toISOString())}</p>
              <div className="my-3 border-t border-dashed border-dune-deep" />
              {items.map((item) => (
                <p key={item.name} className="flex justify-between gap-3 py-0.5">
                  <span>{item.name} ×{formatNumber(item.quantity)}</span>
                  <span className="tabular-nums">{formatMoney(item.total)}</span>
                </p>
              ))}
              <div className="my-3 border-t border-dashed border-dune-deep" />
              <p className="flex justify-between font-display text-lg font-bold"><span>{t('receipt.total')}</span><span className="tabular-nums">{formatMoney(total)}</span></p>
              <div aria-hidden="true" className="scan-band pointer-events-none invisible absolute inset-x-0 top-0 h-10 -translate-y-1/2 bg-signal/35 shadow-[0_0_24px_rgb(255_106_19/0.6)]" />
            </div>
          </div>
          <p className="partner-chip invisible mx-auto mt-3 flex w-fit items-center gap-1.5 rounded-full bg-olive px-3 py-1.5 text-sm font-medium text-chalk">
            <BadgeCheck aria-hidden="true" className="size-4 text-signal" strokeWidth={2} />
            {t('onboarding.receiptPartner', { merchant })}
          </p>
        </div>

        {/* The passport opens on a spread: last stamps on the left, an empty slot on the right. */}
        <div className="spread absolute inset-x-4 top-[36%] grid aspect-[16/11] grid-cols-2 rounded-lg bg-dune shadow-sheet wide:start-[46%] wide:end-(--film-gutter) wide:inset-y-0 wide:m-auto wide:w-[min(calc(54%-var(--film-gutter)),calc((100dvh-12rem)*16/11))] short:w-[min(calc(54%-var(--film-gutter)),calc((100dvh-6.5rem)*16/11))]">
          <div aria-hidden="true" className="absolute inset-y-3 start-1/2 w-px -translate-x-1/2 bg-dune-deep rtl:translate-x-1/2" />
          <div className="grid grid-cols-2 content-center gap-2 p-4 opacity-55">
            {otherStamps.map((name, index) => (
              <div key={index} className="will-change-transform"><InkStamp name={name} motif="shop" frame={stampFrame(name)} collected seed={index + 5} /></div>
            ))}
          </div>
          <div className="relative grid place-items-center p-4">
            <div className="relative aspect-square w-[78%]">
              <div aria-hidden="true" className="slot-outline absolute inset-0 rounded-full border-2 border-dashed border-dune-deep" />
              <div aria-hidden="true" className="ink-splash invisible absolute -inset-6 rounded-full bg-[radial-gradient(circle,rgb(74_83_51/0.45),transparent_65%)]" />
              <div className="hover-stamp invisible absolute inset-0 will-change-transform drop-shadow-[0_18px_14px_rgb(28_33_30/0.35)]">
                <InkStamp name={merchant} date={formatDate(new Date().toISOString())} motif="cafe" frame="scalloped" collected seed={3} />
                {beat === 'stamp' && <TapRings className="stamp-rings inset-[18%]" />}
              </div>
            </div>
          </div>
          <div className="xp-burst invisible absolute -top-5 start-1/2 flex -translate-x-1/2 items-baseline gap-1 rounded-full bg-signal px-4 py-1.5 font-display font-bold text-night rtl:translate-x-1/2">
            +<span className="xp-value tabular-nums">0</span> {t('common.xpUnit')}
          </div>
        </div>
      </div>

      {beat === 'scan' && (
        <HapticPressable
          label={t('onboarding.receiptScan')}
          onPress={scan}
          className="scan-button absolute inset-x-5 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] grid h-12 place-items-center rounded-md bg-signal font-semibold text-night transition-transform active:scale-[0.97] wide:end-auto wide:start-(--film-gutter) wide:bottom-[clamp(1.5rem,10vh,6rem)] wide:h-14 wide:w-64 wide:text-lg short:bottom-5 short:h-12 short:w-52 short:text-base"
        >
          <span aria-hidden="true">{t('onboarding.receiptScan')}</span>
        </HapticPressable>
      )}
      {beat === 'stamp' && (
        <HapticPressable label={t('onboarding.stampHint')} onPress={slam} className="absolute inset-0 z-10">
          <span className="stamp-hint absolute inset-x-0 bottom-[calc(1.75rem+env(safe-area-inset-bottom))] flex justify-center wide:start-[46%] wide:end-(--film-gutter) wide:bottom-[clamp(1.25rem,5vh,3rem)] short:bottom-2">
            <Hint tone="light">{t('onboarding.stampHint')}</Hint>
          </span>
        </HapticPressable>
      )}
      {beat === 'stamped' && (
        <HapticPressable
          label={t('onboarding.next')}
          onPress={() => {
            fx.press()
            fx.whoosh(0.5)
            sound.whoosh(0.6)
            next()
          }}
          className="rc-next absolute inset-x-5 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] grid h-12 place-items-center rounded-md bg-signal font-semibold text-night transition-transform active:scale-[0.97] wide:end-auto wide:start-(--film-gutter) wide:bottom-[clamp(1.5rem,10vh,6rem)] wide:h-14 wide:w-64 wide:text-lg short:bottom-5 short:h-12 short:w-52 short:text-base"
        >
          <span aria-hidden="true">{t('onboarding.next')}</span>
        </HapticPressable>
      )}
    </div>
  )
}

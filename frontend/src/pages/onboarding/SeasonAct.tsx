import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { Lock, Star, TicketPercent, UserRound } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePlaces } from '../../api/hooks'
import { HapticPressable } from '../../components/HapticPressable'
import { formatDate, formatNumber } from '../../i18n/format'
import { drive, fx } from '../../lib/haptics'
import type { ChapterProps } from './types'

type Beat = 'race' | 'vote' | 'climbed' | 'comeback' | 'unlocked'
// Row height of the board: roomier in the wide cut, where the board stands on its own beside the title.
const ROW = 52
const ROW_WIDE = 64
// Final stars per row before the viewer votes; row 3 (index 3) is one star behind row 2.
const finalStars = [48, 41, 33, 32, 21]
const FESTIVAL_END = '2027-01-04T00:00:00+04:00'
const FESTIVAL_START = '2026-12-15T00:00:00+04:00'
const SEASON_END = '2027-05-01T00:00:00+04:00'

/** Chapters 8–9: the season's top races, the viewer's own star flies in and moves a place up; then the festival ends and Liwa keeps going. */
export function SeasonAct({ next, sound, wide }: ChapterProps) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const [beat, setBeat] = useState<Beat>('race')
  const { data: places = [] } = usePlaces()
  const rows = useMemo(() => places.slice(0, 5).map((place, index) => ({ id: place.id, name: place.name, stars: finalStars[index] })), [places])
  const scores = useRef<number[]>([])
  // A phone on its side has no height to spare: it keeps the tall cut's rows.
  const rowHeight = wide && window.innerHeight > 544 ? ROW_WIDE : ROW
  const rowRef = useRef(rowHeight)
  rowRef.current = rowHeight
  const order = useRef<number[]>([])

  useEffect(() => () => drive.stop(), [])

  // Lay rows out by score; returns true if anyone overtook.
  const layout = (animate: boolean) => {
    const ranked = rows.map((_, index) => index).sort((a, b) => scores.current[b] - scores.current[a])
    const changed = ranked.some((row, position) => order.current[position] !== row)
    order.current = ranked
    ranked.forEach((row, position) => {
      const element = root.current?.querySelector<HTMLElement>(`[data-row="${row}"]`)
      if (!element) return
      const props = { y: position * rowRef.current }
      if (animate) gsap.to(element, { ...props, duration: 0.35, ease: 'power3.out' })
      else gsap.set(element, props)
      const count = element.querySelector('.stars')
      if (count) count.textContent = formatNumber(Math.round(scores.current[row]))
      const bar = element.querySelector<HTMLElement>('.bar')
      if (bar) gsap.set(bar, { scaleX: scores.current[row] / 50 })
      const rank = element.querySelector('.rank')
      if (rank) rank.textContent = formatNumber(position + 1)
    })
    return changed
  }

  // The cut flipped: put the rows at the new row height.
  useEffect(() => {
    if (order.current.length) layout(false)
    // `layout` only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowHeight])

  // ── The race: scores climb in uneven bursts, rows overtake each other ──
  useGSAP(() => {
    if (!rows.length) return
    // Start in reverse order so the race has overtakes.
    scores.current = rows.map((_, index) => index * 0.5)
    order.current = []
    layout(false)
    const state = { progress: 0 }
    drive.start(0.15, 0.5)
    gsap.timeline()
      .from('.tp-word', { yPercent: 110, duration: 0.8, ease: 'expo.out', stagger: { each: 0.06, onStart: () => setTimeout(() => fx.land(0.5), 80) } })
      .from('.board', { y: 40, autoAlpha: 0, duration: 0.6, ease: 'expo.out' }, 0.2)
      .to(state, {
        progress: 1, duration: 2.6, ease: 'power2.out',
        onUpdate: () => {
          const p = state.progress
          // Each row runs its own curve, so the order shuffles before it settles.
          scores.current = rows.map((row, index) => row.stars * Math.min(1, p ** (0.6 + ((index * 37) % 5) * 0.25)))
          drive.update(0.15 + 0.4 * (1 - p), 0.5)
          if (layout(true)) {
            fx.tick()
            sound.tick(1600, 0.05)
          }
        },
        onComplete: () => {
          drive.stop()
          fx.land(0.7)
          setBeat('vote')
        },
      }, 0.5)
  }, { scope: root, dependencies: [rows.length] })

  const { contextSafe } = useGSAP({ scope: root })

  // ── Your star: you appear at the bottom, your star lifts off and flies along an arc into a row ──
  useGSAP(() => {
    if (beat !== 'vote') return
    const box = root.current?.getBoundingClientRect()
    const me = root.current?.querySelector('.me-avatar')?.getBoundingClientRect()
    const target = root.current?.querySelector('[data-row="3"] .stars')?.getBoundingClientRect()
    if (!box || !me || !target) return vote()
    const half = 20 // the flying star is 40 px
    const from = { x: me.left + me.width / 2 - box.left - half, y: me.top - box.top - half }
    const to = { x: target.left + target.width / 2 - box.left - half, y: target.top + target.height / 2 - box.top - half }
    const mid = { x: (from.x + to.x) / 2 + (to.x > box.width / 2 ? -70 : 70), y: (from.y + to.y) / 2 }
    gsap.timeline()
      .from('.me', { y: 30, autoAlpha: 0, duration: 0.5, ease: 'back.out(2)', onStart: fx.press })
      .set('.fly-star', { x: from.x, y: from.y + 10, scale: 0.3, autoAlpha: 0 })
      .to('.fly-star', { y: from.y - 26, scale: 1.25, autoAlpha: 1, duration: 0.4, ease: 'back.out(3)', onStart: () => { fx.tick(); sound.tick(1800, 0.05) } }, '+=0.35')
      .to('.fly-star', {
        keyframes: { x: [from.x, mid.x, to.x], y: [from.y - 26, mid.y, to.y], easeEach: 'sine.inOut' },
        rotation: 360, scale: 0.9, duration: 1, ease: 'power1.inOut',
        onStart: () => drive.start(0.2, 0.6),
        onUpdate() { drive.update(0.2 + 0.5 * this.progress(), 0.6) },
        onComplete: () => drive.stop(),
      }, '+=0.15')
      .call(() => vote())
  }, { scope: root, dependencies: [beat] })

  const vote = contextSafe(() => {
    if (beat !== 'vote') return
    setBeat('climbed')
    const row = 3
    const climb = { value: scores.current[row] }
    gsap.timeline()
      .to('.fly-star', { scale: 2.2, autoAlpha: 0, duration: 0.35, ease: 'power2.out', onStart: () => { fx.sparkle(); sound.shimmer() } })
      .to(climb, {
        value: finalStars[row] + 2, duration: 0.6, ease: 'power2.out',
        onUpdate: () => {
          scores.current[row] = climb.value
          if (layout(true)) {
            fx.slam()
            sound.thud(160)
          }
        },
      }, 0.1)
      .fromTo(`[data-row="${row}"]`, { backgroundColor: 'rgb(255 106 19 / 0.25)' }, { backgroundColor: 'rgb(255 106 19 / 0)', duration: 1.2 }, 0.3)
      .call(() => setBeat('comeback'), [], '+=1.3')
  })

  // ── Come back: the festival ends, the season goes on, the coupon unlocks ──
  useGSAP(() => {
    if (beat !== 'comeback') return
    const marker = { at: 0 }
    gsap.timeline()
      .to('.top-stage', { autoAlpha: 0, y: -30, duration: 0.5, ease: 'power3.in', onStart: () => fx.whoosh(0.6) })
      .fromTo('.cb-stage', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3 })
      .from('.cb-word', { yPercent: 110, duration: 0.8, ease: 'expo.out', stagger: { each: 0.06, onStart: () => setTimeout(() => fx.land(0.5), 80) } }, '<')
      .from('.timeline', { autoAlpha: 0, y: 20, duration: 0.5 }, '-=0.4')
      .from('.coupon', { autoAlpha: 0, y: 30, rotation: -3, duration: 0.6, ease: 'expo.out', onStart: () => setTimeout(() => fx.land(0.7), 200) }, '<')
      .to(marker, {
        at: 1, duration: 2.4, ease: 'power1.inOut',
        onStart: () => drive.start(0.15, 0.3),
        onUpdate: () => {
          gsap.set('.marker', { insetInlineStart: `${marker.at * 100}%` })
          drive.update(0.15 + 0.2 * Math.sin(marker.at * Math.PI), 0.3)
          // The festival ends a third of the way along: that is the unlock.
          if (marker.at >= 0.34 && !root.current?.querySelector('.coupon[data-open]')) {
            root.current?.querySelector('.coupon')?.setAttribute('data-open', '')
            unlockCoupon()
          }
        },
        onComplete: () => drive.stop(),
      }, '+=0.3')
      .from('.cb-next', { autoAlpha: 0, y: 14, duration: 0.4 })
  }, { scope: root, dependencies: [beat] })

  const unlockCoupon = contextSafe(() => {
    fx.burst()
    sound.thud(110)
    sound.shimmer()
    gsap.timeline()
      .to('.festival-span', { opacity: 0.35, duration: 0.4 }, 0)
      .to('.coupon-lock', { scale: 1.5, autoAlpha: 0, rotation: 20, duration: 0.4, ease: 'power2.out' }, 0)
      .fromTo('.coupon-open', { scale: 2, autoAlpha: 0, rotation: -12 }, { scale: 1, autoAlpha: 1, rotation: -8, duration: 0.35, ease: 'power4.in' }, 0.1)
      .fromTo('.coupon', { scale: 1.04 }, { scale: 1, duration: 0.6, ease: 'expo.out' }, 0.4)
    setTimeout(() => setBeat('unlocked'), 400)
  })

  const title = t('onboarding.topTitle').trim().split(/\s+/)
  const comeTitle = t('onboarding.comebackTitle').trim().split(/\s+/)
  const showComeback = beat === 'comeback' || beat === 'unlocked'

  return (
    <div ref={root} className="absolute inset-0 overflow-hidden bg-chalk text-basalt">
      {/* Tall: title on top, the board below, you at the bottom. Wide: title and you on the start side, the board on the
          end side, so your star crosses the whole frame on its way into a row. */}
      <div className="top-stage absolute inset-0">
        <h2 className="absolute inset-x-0 top-[calc(4.5rem+env(safe-area-inset-top))] flex flex-wrap gap-x-[0.25em] px-5 font-display text-[9vw] leading-[1.02] font-bold sm:text-5xl wide:end-auto wide:top-1/2 wide:w-[42%] wide:-translate-y-1/2 wide:ps-(--film-gutter) wide:pe-0 wide:text-[clamp(2.25rem,4.4vw,4.75rem)] short:text-[clamp(1.5rem,8vh,2.25rem)]">
          {title.map((word, index) => (
            <span key={index} className="min-w-0 max-w-full overflow-hidden pb-[0.08em]"><span className="tp-word inline-block max-w-full [overflow-wrap:anywhere]">{word}</span></span>
          ))}
        </h2>
        <ol className="board absolute inset-x-4 top-[34%] rounded-lg border border-line bg-paper wide:start-[46%] wide:end-(--film-gutter) wide:inset-y-0 wide:m-auto wide:max-w-[clamp(36rem,36vw,44rem)]" style={{ height: rows.length * rowHeight }}>
          {rows.map((row, index) => (
            <li key={row.id} data-row={index} className="absolute inset-x-0 top-0 flex items-center gap-3 rounded-lg px-3 wide:gap-4 wide:px-5" style={{ height: rowHeight }}>
              <span className="rank w-5 shrink-0 font-display text-base font-bold tabular-nums text-haze wide:w-6 wide:text-lg" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium wide:text-base">{row.name}</p>
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-line"><div className="bar h-full origin-left rounded-full bg-olive rtl:origin-right" /></div>
              </div>
              <span className="flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums wide:text-base">
                <Star aria-hidden="true" className="size-4 fill-signal text-signal" strokeWidth={1.5} />
                <span className="stars" />
              </span>
            </li>
          ))}
        </ol>
        {(beat === 'vote' || beat === 'climbed') && (
          <>
            {/* You, at the bottom: the star comes from you. */}
            <div aria-hidden="true" className="me absolute inset-x-0 bottom-[calc(1.75rem+env(safe-area-inset-bottom))] flex justify-center wide:end-auto wide:start-(--film-gutter) wide:bottom-[clamp(1.5rem,10vh,6rem)] short:bottom-4">
              <span className="me-avatar grid size-14 place-items-center rounded-full bg-olive text-snow shadow-float ring-4 ring-paper">
                <UserRound className="size-7" strokeWidth={1.75} />
              </span>
            </div>
            {/* Placed by coordinates measured on screen (physical, not mirrored), so the origin is the top-left corner. */}
            <span aria-hidden="true" className="fly-star invisible absolute z-10 grid size-10 place-items-center" style={{ left: 0, top: 0 }}>
              <Star className="size-8 fill-signal text-signal drop-shadow-[0_2px_6px_rgb(255_106_19/0.5)]" strokeWidth={1.5} />
            </span>
          </>
        )}
      </div>

      {showComeback && (
        <div className="cb-stage absolute inset-0">
          <h2 className="absolute inset-x-0 top-[calc(4.5rem+env(safe-area-inset-top))] flex flex-wrap gap-x-[0.25em] px-5 font-display text-[9vw] leading-[1.02] font-bold sm:text-5xl wide:end-auto wide:top-1/2 wide:w-[42%] wide:-translate-y-1/2 wide:ps-(--film-gutter) wide:pe-0 wide:text-[clamp(2.25rem,4.4vw,4.75rem)] short:text-[clamp(1.5rem,8vh,2.25rem)]">
            {comeTitle.map((word, index) => (
              <span key={index} className="min-w-0 max-w-full overflow-hidden pb-[0.08em]"><span className="cb-word inline-block max-w-full [overflow-wrap:anywhere]">{word}</span></span>
            ))}
          </h2>

          <div className="timeline absolute inset-x-5 top-[38%] wide:start-[46%] wide:end-(--film-gutter) wide:top-[36%] wide:mx-auto wide:max-w-[clamp(36rem,36vw,44rem)] short:top-[26%]">
            <div className="relative flex h-2 overflow-visible rounded-full bg-line">
              <div className="festival-span h-full w-[34%] rounded-s-full bg-signal" />
              <div className="h-full flex-1 rounded-e-full bg-olive" />
              <span aria-hidden="true" className="marker absolute start-0 top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-paper bg-night shadow-float rtl:translate-x-1/2" />
            </div>
            <div className="mt-3 flex justify-between gap-3 text-xs text-haze wide:text-sm">
              <span><span className="block font-semibold text-basalt">{t('onboarding.comebackFestival')}</span>{formatDate(FESTIVAL_START)} – {formatDate(FESTIVAL_END)}</span>
              <span className="text-end"><span className="block font-semibold text-basalt">{t('onboarding.comebackSeason')}</span>{t('onboarding.comebackUntil', { date: formatDate(SEASON_END) })}</span>
            </div>
          </div>

          <div className="coupon absolute inset-x-6 top-[56%] flex items-center gap-4 rounded-md border-2 border-dashed border-dune-deep bg-paper p-4 wide:start-[46%] wide:end-(--film-gutter) wide:top-[54%] wide:mx-auto wide:max-w-[clamp(36rem,36vw,44rem)] wide:p-5 short:top-[56%] short:p-3">
            <div className="relative grid size-12 shrink-0 place-items-center rounded-full bg-dune">
              <Lock aria-hidden="true" className="coupon-lock absolute size-5 text-haze" strokeWidth={2} />
              <TicketPercent aria-hidden="true" className="coupon-open invisible absolute size-6 text-signal-ink" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <p className="font-display text-base font-semibold">{t('onboarding.comebackCoupon')}</p>
              <p className="mt-0.5 text-sm text-haze">{t(beat === 'unlocked' ? 'onboarding.comebackOpen' : 'onboarding.comebackLocked')}</p>
            </div>
          </div>

          <HapticPressable
            label={t('onboarding.finish')}
            onPress={() => {
              fx.launch(0.6)
              sound.whoosh(0.8)
              next()
            }}
            className="cb-next absolute inset-x-5 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] grid h-12 place-items-center rounded-md bg-signal font-semibold text-night transition-transform active:scale-[0.97] wide:end-auto wide:start-(--film-gutter) wide:bottom-[clamp(1.5rem,10vh,6rem)] wide:h-14 wide:w-64 wide:text-lg short:bottom-5 short:h-12 short:w-52 short:text-base"
          >
            <span aria-hidden="true">{t('onboarding.finish')}</span>
          </HapticPressable>
        </div>
      )}
    </div>
  )
}

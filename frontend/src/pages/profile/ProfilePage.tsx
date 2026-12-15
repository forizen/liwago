import { Camera, ChevronRight, Plus, QrCode as QrIcon, ReceiptText } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useMyBusinesses } from '../../api/businessHooks'
import { useMe, useMyDiscounts, useReceipts } from '../../api/hooks'
import { buttonClass } from '../../components/ui/button'
import { Sheet } from '../../components/ui/Sheet'
import { Avatar } from '../../components/Avatar'
import { useDeleteAvatar, usePendingAvatar, useUploadAvatar } from '../../api/socialHooks'
import { fx } from '../../lib/haptics'
import { FriendsSection } from '../friends/FriendsSection'
import { formatDate, formatMoney, formatNumber, formatPercent } from '../../i18n/format'
import { BusinessEntry } from '../business/BusinessEntry'
import { levelAt } from '../levels/perks'
import { PassportPage } from '../passport/PassportPage'
import type { ReceiptSubmission } from '../../types'

export function ProfilePage() {
  const { t } = useTranslation()

  // In the order people come here for: who I am and how far I've got, the QR for the counter,
  // my people, my receipts, then the passport itself. The season's tallies close the page.
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <PassportHeader />
        <Link to="/card" className={`${buttonClass.primary} min-h-14 w-full text-base`}>
          <QrIcon aria-hidden="true" className="size-5" strokeWidth={1.75} />
          {t('card.open')}
        </Link>
      </div>

      {/* Staff of a partner business: the way into the business cabinet. */}
      <BusinessEntry />

      <FriendsSection />

      <ReceiptHistory />

      {/* The passport is part of the profile, open right here. */}
      <PassportPage embedded />

      <SeasonStats />
    </div>
  )
}

const statusTone: Record<ReceiptSubmission['status'], string> = {
  accepted: 'bg-olive text-snow',
  pending: 'bg-dune text-basalt',
  rejected: 'bg-danger/10 text-danger',
}

function ReceiptHistory() {
  const { t } = useTranslation()
  const { data: receipts, isPending } = useReceipts()

  return (
    <section aria-labelledby="receipts-title">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 id="receipts-title" className="font-display text-lg font-semibold">{t('receipt.history')}</h2>
        <Link to="/receipt/new" className={`${buttonClass.secondary} min-h-10 px-3`}>
          <Plus aria-hidden="true" className="size-4" strokeWidth={1.75} />
          {t('receipt.add')}
        </Link>
      </div>
      {isPending ? (
        <div aria-busy="true" className="h-16 animate-pulse rounded-lg bg-dune/60" />
      ) : !receipts?.length ? (
        <p className="flex items-center gap-3 rounded-lg bg-dune p-4 text-sm text-basalt/80">
          <ReceiptText aria-hidden="true" className="size-5 shrink-0 text-olive dark:text-ink-1" strokeWidth={1.75} />
          {t('profile.noReceipts')}
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
          {receipts.map((receipt, index) => (
            <li key={receipt.id} className="stagger flex animate-rise items-center gap-3 px-4 py-3" style={{ '--i': index } as CSSProperties}>
              <ReceiptText aria-hidden="true" className="size-5 shrink-0 text-haze" strokeWidth={1.75} />
              <div className="min-w-0 flex-1">
                <p dir="auto" className="truncate font-semibold">{receipt.parsed?.merchantName || t('profile.unknownMerchant')}</p>
                <p className="text-xs text-haze tabular-nums">
                  {formatDate(receipt.parsed?.date ?? receipt.submittedAt)}
                  {receipt.parsed && <> · {formatMoney(receipt.parsed.total)}</>}
                  {receipt.earned && receipt.earned.xp > 0 && <> · {t('passport.xpReward', { xp: formatNumber(receipt.earned.xp) })}</>}
                </p>
              </div>
              <span className={`shrink-0 rounded-sm px-2 py-0.5 text-xs font-semibold ${statusTone[receipt.status]}`}>
                {t(`profile.receiptStatus.${receipt.status}`)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * The head of the profile: who you are and how far you've got. The photo sits in a ring that fills up to the
 * next level, the level's number pinned to the ring's foot. Beside it, centred on it: the name as large as the
 * column allows, the level, and the next partner discount the levels lead to. No XP on the card: the chip in
 * the top bar shows it. The whole card leads to the levels screen; only the photo is a control of its own.
 */
function PassportHeader() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const { data: discounts = [] } = useMyDiscounts()
  // The level table comes with /business/mine; the business entry on this page asks for it anyway.
  const { data: mine } = useMyBusinesses()
  if (!me) return <div aria-busy="true" className="h-41 animate-pulse rounded-lg bg-dune/60 sm:h-47" />

  const levelNumber = Number(me.level.name.match(/\d+/)?.[0]) || undefined
  const levelName = levelNumber ? t('passport.levelName', { level: formatNumber(levelNumber) }) : me.level.name
  const toNext = me.level.nextLevelXp ? t('passport.toNextLevel', { xp: formatNumber(me.level.nextLevelXp - me.xp) }) : t('levels.top')
  const span = (me.level.nextLevelXp ?? me.xp) - me.level.minXp

  // The reason to keep going, said in money and levels rather than points. Without the level table (not
  // loaded, or not signed in) the discount is named without its level; at the top there is nothing left to open.
  const thresholds = mine?.levelThresholds ?? []
  const next = discounts.filter((discount) => discount.minXp > me.xp).sort((a, b) => a.minXp - b.minXp)[0]
  // Isolated, so a Latin business name keeps its place inside an Arabic sentence.
  const business = next && `⁨${next.businessName}⁩`
  const perk = !next
    ? me.level.nextLevelXp ? undefined : t('levels.top')
    : thresholds.length > 0
      ? t('profile.nextPerk', { level: formatNumber(levelAt(thresholds, next.minXp)), percent: formatPercent(next.percent), business })
      : t('levels.nextPerk', { percent: formatPercent(next.percent), business })

  return (
    <section
      aria-label={me.name}
      className="relative overflow-hidden rounded-lg bg-olive text-snow transition-transform duration-150 ease-out [--name-max:1.75rem] [--ring:7rem] has-[>a:active]:scale-[0.99] sm:[--name-max:2.5rem] sm:[--ring:8.5rem]"
    >
      <DuneLines />
      <Link
        to="/levels"
        aria-label={`${levelName}: ${toNext}. ${t('levels.all')}`}
        className="absolute inset-0 rounded-lg transition-colors duration-150 hover:bg-snow/[0.04] focus-visible:-outline-offset-4"
      />

      {/* The text is centred on the ring itself; the number hanging below the ring takes its room from the
          bottom padding (12 px more than the top), so the ring and its number sit evenly in the card. */}
      <div className="pointer-events-none relative grid grid-cols-[var(--ring)_minmax(0,1fr)] items-center gap-5 px-5 pt-5 pb-8">
        <LevelRing level={levelNumber} value={me.xp - me.level.minXp} max={span}>
          <AvatarButton id={me.id} name={me.name} />
        </LevelRing>
        <div className="min-w-0">
          <FittedName name={me.name} />
          {me.avatarPending && <p className="mt-1 text-xs font-semibold text-sand">{t('avatar.pending')}</p>}
          <p className="mt-2 flex items-center gap-2 font-display text-base leading-tight font-semibold tracking-[-0.02em] text-snow/85 sm:text-lg sm:leading-tight">
            <span className="min-w-0 flex-1 truncate">{levelName}</span>
            <ChevronRight aria-hidden="true" className="-me-1 size-5 shrink-0 text-snow/70 rtl:-scale-x-100" strokeWidth={1.75} />
          </p>
          {perk && <p className="mt-3 line-clamp-2 text-sm text-balance text-snow/75 sm:text-base">{perk}</p>}
        </div>
      </div>
    </section>
  )
}

/** The ring's path on its 112-unit square: a full circle that starts at the top and runs clockwise. */
const RING = 'M 56 2 A 54 54 0 1 1 56 110 A 54 54 0 1 1 56 2'

/**
 * The photo in a ring that fills up to the next level, the level's number pinned to the ring's foot. The ring
 * starts at the top and runs the way the text does (clockwise, the other way in RTL); it scales with --ring.
 */
function LevelRing({ level, value, max, children }: { level?: number; value: number; max: number; children: ReactNode }) {
  const { t } = useTranslation()
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 1
  // Start empty and fill on mount, like the progress bars elsewhere: progress reads as something that happened.
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(ratio))
    return () => cancelAnimationFrame(frame)
  }, [ratio])

  return (
    <div className="relative">
      <div className="relative size-(--ring)">
        <svg
          role="progressbar"
          aria-label={t('passport.levelProgress')}
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={value}
          viewBox="0 0 112 112"
          className="absolute inset-0 size-full rtl:-scale-x-100"
        >
          <circle cx="56" cy="56" r="54" fill="none" stroke="currentColor" strokeWidth={4} className="text-snow/15" />
          <path
            d={RING}
            pathLength={1}
            fill="none"
            strokeWidth={4}
            strokeLinecap="round"
            strokeDasharray="1 1"
            strokeDashoffset={1 - shown}
            className={`stroke-signal transition-[stroke-dashoffset] duration-1000 ease-out motion-reduce:transition-none ${shown > 0 ? '' : 'opacity-0'}`}
          />
        </svg>
        <div className="pointer-events-auto absolute inset-[8%]">{children}</div>
      </div>
      {/* Centred on the ring's line at its foot (the line runs 2 px inside the square). */}
      {level !== undefined && (
        <span
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0.5 mx-auto grid h-7 w-fit min-w-8 translate-y-1/2 place-items-center rounded-full border-3 border-olive bg-signal px-2 font-display text-xs leading-none font-bold text-night tabular-nums sm:h-8 sm:min-w-9 sm:text-sm sm:leading-none"
        >
          {formatNumber(level)}
        </span>
      )}
    </div>
  )
}

/**
 * The name, as large as its column allows (up to --name-max). Its longest word must fit a line whole, so a
 * generated "Explorer-E233" stays on one line and a long real name breaks only between words, at most two
 * lines. Unbounded is wide and its letters differ a lot ("M" against "l"), so the word is measured, not counted.
 */
function FittedName({ name }: { name: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const text = displayName(name)
  useLayoutEffect(() => {
    const element = heading.current
    if (!element) return
    let live = true
    let width = 0
    let frame = 0
    const fit = () => {
      if (!live) return
      width = element.clientWidth
      const style = getComputedStyle(element)
      const probe = document.createElement('span')
      Object.assign(probe.style, {
        position: 'absolute',
        visibility: 'hidden',
        whiteSpace: 'nowrap',
        fontFamily: style.fontFamily,
        fontWeight: style.fontWeight,
        fontSize: '100px',
        letterSpacing: '-0.02em',
      })
      document.body.append(probe)
      let widest = 1
      for (const word of text.split(/\s+/)) {
        probe.textContent = word
        widest = Math.max(widest, probe.getBoundingClientRect().width)
      }
      probe.remove()
      // A hair under the exact fit, so rounding never pushes a last letter onto a line of its own.
      element.style.setProperty('--name-fit', `${Math.max(1, Math.floor((1000 * width) / widest) / 10 - 0.1)}px`)
    }
    fit()
    void document.fonts.ready.then(fit)
    // Refit when the column changes width; on the next frame, so the new size is not set inside the observer.
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    })
    observer.observe(element)
    return () => {
      live = false
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [text])

  return (
    <h1
      ref={heading}
      title={name}
      className="line-clamp-2 font-display leading-[1.1] font-bold tracking-[-0.02em] text-balance [overflow-wrap:break-word]"
      style={{ fontSize: 'min(var(--name-max), var(--name-fit, var(--name-max)))' }}
    >
      {/* <bdi>, not dir=auto: a Latin name in Arabic still starts on the column's start edge. */}
      <bdi>{text}</bdi>
    </h1>
  )
}

/**
 * Dune ridges over the whole card, drawn the way the intro's cold open draws them (pages/onboarding/
 * ColdOpen.tsx): a bend every 60 px and a ridge every 20 px at the card's real size, so on a wide screen the
 * dunes go on rather than stretch. Faint at the top, a little stronger lower down, like sand catching light.
 */
function DuneLines() {
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = svg.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width)
      const height = Math.round(entry.contentRect.height)
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const ridges = useMemo(() => duneRidges(size.width, size.height), [size])
  return (
    <svg
      ref={svg}
      aria-hidden="true"
      viewBox={`0 0 ${Math.max(1, size.width)} ${Math.max(1, size.height)}`}
      className="pointer-events-none absolute inset-0 size-full text-snow rtl:-scale-x-100"
    >
      {ridges.map((d, index) => (
        <path key={index} d={d} fill="none" stroke="currentColor" strokeWidth={1} strokeOpacity={0.035 + (index / Math.max(1, ridges.length)) * 0.1} />
      ))}
    </svg>
  )
}

function duneRidges(width: number, height: number): string[] {
  if (!width || !height) return []
  const lines = Math.ceil(height / 20) + 1
  return Array.from({ length: lines }, (_, index) => {
    const baseY = -4 + index * 20
    const amp = 7 + ((index * 37) % 13)
    const phase = index * 0.9
    const points = Array.from({ length: Math.ceil((width + 80) / 60) + 1 }, (_, step) => {
      const x = -40 + step * 60
      return [x, baseY + Math.sin(step * 0.95 + phase) * amp + Math.cos(step * 0.4 + index) * amp * 0.5] as const
    })
    return points.reduce((path, [x, y], step) => {
      if (step === 0) return `M ${x} ${y}`
      const [px, py] = points[step - 1]
      const cx = (px + x) / 2
      return `${path} C ${cx} ${py}, ${cx} ${y}, ${x} ${y}`
    }, '')
  })
}

/** The season in three tallies: quiet, at the end of the page. */
function SeasonStats() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  if (!me) return null
  const stats = [
    { label: t('profile.placesVisited'), value: me.stats.placesVisited },
    { label: t('profile.businesses'), value: me.stats.receiptsAccepted },
    { label: t('profile.routesCompleted'), value: me.stats.routesCompleted },
  ]
  return (
    <section aria-labelledby="season-stats">
      <h2 id="season-stats" className="mb-2 text-sm font-semibold text-haze">{t('profile.stats')}</h2>
      <dl className="grid grid-cols-3 divide-x divide-line rounded-lg border border-line rtl:divide-x-reverse">
        {stats.map(({ label, value }) => (
          <div key={label} className="flex flex-col-reverse justify-end px-3 py-3">
            <dt className="mt-1 text-xs leading-tight text-haze">{label}</dt>
            <dd className="font-display text-lg leading-none font-bold tabular-nums">{formatNumber(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Hyphens inside a name become non-breaking, so the line never splits a word at one. */
function displayName(name: string) {
  return name.replace(/-/g, '‑')
}

/**
 * The avatar, large and round, filling the level ring: the approved photo (the owner already sees a new one
 * while a moderator looks at it), or the first letter. A tap changes the photo.
 */
function AvatarButton({ id, name }: { id?: string; name?: string }) {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const pending = usePendingAvatar(Boolean(me?.avatarPending))
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-label={t('avatar.change')}
        disabled={!me}
        onClick={() => setOpen(true)}
        // A light focus ring: an orange one would read as more of the level ring around it.
        className="block size-full cursor-pointer rounded-full transition-transform duration-150 ease-out focus-visible:outline-snow active:scale-[0.96]"
      >
        <Avatar id={id} name={name} url={pending ?? me?.avatarUrl} className={`size-full text-4xl sm:text-5xl ${pending ? 'opacity-80' : ''}`} />
      </button>
      {open && me && <AvatarSheet photo={pending ?? me.avatarUrl} verified={me.verified} onClose={() => setOpen(false)} />}
    </>
  )
}

function AvatarSheet({ photo, verified, onClose }: { photo?: string; verified: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const upload = useUploadAvatar()
  const remove = useDeleteAvatar()
  const input = useRef<HTMLInputElement>(null)
  return (
    <Sheet title={t('avatar.title')} onClose={onClose}>
      <div className="space-y-4 pb-4">
        <div className="flex justify-center">
          <Avatar id={me?.id} name={me?.name} url={photo} className="size-32 text-5xl" />
        </div>
        {!verified ? (
          <p className="rounded-lg bg-dune p-4 text-sm text-basalt/80">{t('avatar.signIn')}</p>
        ) : (
          <>
            <p className="text-center text-sm text-basalt/80">{t('avatar.review')}</p>
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              tabIndex={-1}
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) upload.mutate(file, { onSuccess: () => { fx.sparkle(); onClose() } })
              }}
            />
            <button type="button" disabled={upload.isPending} onClick={() => input.current?.click()} className={`${buttonClass.primary} w-full`}>
              <Camera aria-hidden="true" className="size-4" strokeWidth={1.75} />
              {upload.isPending ? t('avatar.uploading') : t('avatar.choose')}
            </button>
            {(me?.avatarUrl || me?.avatarPending) && (
              <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(undefined, { onSuccess: onClose })} className={`${buttonClass.ghost} w-full text-danger`}>
                {t('avatar.remove')}
              </button>
            )}
          </>
        )}
      </div>
    </Sheet>
  )
}

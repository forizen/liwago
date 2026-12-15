import { ArrowLeft, Check, ChevronDown, ChevronRight, Gift, Lock, MapPin, Percent, QrCode, ReceiptText, RotateCcw, Sparkles, Store, Trophy } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useMyBusinesses } from '../../api/businessHooks'
import { useMe, useMyDiscounts, usePlaces, useRewards, useXpEvents } from '../../api/hooks'
import { AnimatedNumber } from '../../components/ui/AnimatedNumber'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { buttonClass } from '../../components/ui/button'
import { formatNumber, formatNumberRange, formatPercent, formatRelativeTime } from '../../i18n/format'
import { categoryIcon } from '../../lib/categoryIcon'
import type { Place, Reward, XpReason } from '../../types'
import { levelAt, toDeals, toPerks, toStops } from './perks'
import type { Deal, LevelStop, Perk } from './perks'

/** Rows shown before "Show all", in the discounts and in the XP history. */
const FOLDED = 5

/**
 * The XP screen answers, in this order: where am I, what does it give me today, what is next, how do I
 * get there. Discounts are the point of XP, so they are named in money and places, not in points; a level
 * can open several partners at once, so each level folds its partners into a row of faces you can open.
 */
export function LevelsPage() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const { data: discounts = [] } = useMyDiscounts()
  const { data: places = [] } = usePlaces()
  const { data: rewards = [] } = useRewards()
  // TODO(backend): the level table comes with /business/mine for now (rules.toml [levels]); every signed-in
  // user gets it there, partner or not. A public endpoint for it would be cleaner.
  const { data: mine } = useMyBusinesses()
  const thresholds = useMemo(() => mine?.levelThresholds ?? [], [mine])
  const known = thresholds.length > 0
  const xp = me?.xp ?? 0
  const level = known ? levelAt(thresholds, xp) : Number(me?.level.name.match(/\d+/)?.[0] ?? 1)

  const perks = useMemo(() => toPerks(discounts, thresholds, places), [discounts, thresholds, places])
  const stops = useMemo(() => toStops(thresholds, perks), [thresholds, perks])
  // Gifts that a level opens by XP alone (a sticker, a free coupon), next to the discounts of that level.
  const gifts = useMemo(() => {
    const byLevel = new Map<number, Reward[]>()
    for (const reward of rewards) {
      if (!reward.minXp || thresholds.length === 0) continue
      const at = levelAt(thresholds, reward.minXp)
      byLevel.set(at, [...(byLevel.get(at) ?? []), reward])
    }
    return byLevel
  }, [rewards, thresholds])
  const deals = useMemo(() => toDeals(perks, xp), [perks, xp])
  // The next level that opens something: the reason to keep going, even when it is two levels away.
  const ahead = stops.find((stop) => stop.level > level && stop.perks.length > 0)
  // What one check-in is worth, from the cheapest place to the best; businesses pay by receipt instead.
  const visitXp = useMemo(() => {
    const values = places.flatMap((place) => (place.xpReward && place.stampId && !place.business ? [place.xpReward] : []))
    return values.length > 0 ? formatNumberRange(Math.min(...values), Math.max(...values)) : null
  }, [places])

  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <Link to="/profile" className="-ms-1 inline-flex min-h-11 items-center gap-2 px-1 text-sm font-semibold text-olive dark:text-ink-1">
          <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
          {t('settings.backToProfile')}
        </Link>
        <h1 className="font-display text-2xl font-bold">{t('levels.title')}</h1>
      </header>

      {me ? (
        <section aria-labelledby="level-title" className="overflow-hidden rounded-lg bg-olive text-snow">
          <div className="p-5">
            <h2 id="level-title" className="font-display text-sm font-semibold text-snow/75">{t('passport.levelName', { level: formatNumber(level) })}</h2>
            <p className="mt-1.5 font-display text-5xl leading-none font-bold tracking-[-0.02em] tabular-nums">
              <AnimatedNumber value={xp} from={0} duration={1} />
              <span className="ms-2 text-lg font-semibold tracking-normal text-snow/70">{t('common.xpUnit')}</span>
            </p>
            {me.level.nextLevelXp ? (
              <div className="mt-6">
                <div className="flex items-center gap-2.5">
                  <LevelDot level={level} />
                  <div className="min-w-0 flex-1">
                    <ProgressBar
                      tone="onDark"
                      label={t('passport.levelProgress')}
                      value={xp - me.level.minXp}
                      max={me.level.nextLevelXp - me.level.minXp}
                    />
                  </div>
                  <LevelDot level={level + 1} ahead />
                </div>
                <p className="mt-2.5 text-sm text-snow/80 tabular-nums">
                  {t('levels.toLevel', { xp: formatNumber(me.level.nextLevelXp - xp), level: formatNumber(level + 1) })}
                </p>
              </div>
            ) : (
              <p className="mt-4 text-sm text-snow/80">{t('levels.top')}</p>
            )}
          </div>

          {ahead ? (
            <a href={`#level-${ahead.level}`} className="flex items-center gap-3 border-t border-snow/12 bg-olive-deep/60 px-5 py-3.5 transition-colors hover:bg-olive-deep">
              <Faces perks={ahead.perks} ring="ring-olive-deep" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">
                  {t('levels.levelOpens', { level: formatNumber(ahead.level), count: ahead.perks.length })}
                </span>
                <span dir="auto" className="block truncate text-xs text-snow/70">
                  {t('levels.upTo', { percent: formatPercent(ahead.perks[0].percent) })} · {ahead.perks.map((perk) => perk.businessName).join(', ')}
                </span>
              </span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-snow/60 rtl:-scale-x-100" strokeWidth={2} />
            </a>
          ) : perks.length > 0 ? (
            <p className="flex items-center gap-3 border-t border-snow/12 bg-olive-deep/60 px-5 py-3.5 text-sm font-semibold">
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-signal text-night">
                <Check className="size-4" strokeWidth={2.5} />
              </span>
              {t('levels.allOpen')}
            </p>
          ) : null}
        </section>
      ) : (
        <div aria-busy="true" className="h-56 animate-pulse rounded-lg bg-dune/60" />
      )}

      {perks.length > 0 && <Deals deals={deals} first={stops.find((stop) => stop.perks.length > 0)} known={known} />}

      {known ? (
        <section aria-labelledby="ladder-title">
          <h2 id="ladder-title" className="mb-4 font-display text-lg font-semibold">{t('levels.ladderTitle')}</h2>
          <ol>
            {stops.map((stop, index) => (
              <StopRow
                key={stop.level}
                stop={stop}
                gifts={gifts.get(stop.level) ?? []}
                next={stops[index + 1]}
                xp={xp}
                current={stop.level === level}
                defaultOpen={stop.perks.length > 0 && (stop.level === level || stop.level === ahead?.level)}
              />
            ))}
          </ol>
        </section>
      ) : (
        <div aria-busy="true" className="h-64 animate-pulse rounded-lg bg-dune/60" />
      )}

      <XpHistory />

      <section aria-labelledby="earn-title">
        <h2 id="earn-title" className="mb-3 font-display text-lg font-semibold">{t('levels.earnTitle')}</h2>
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
          <EarnRow to="/map" Icon={MapPin} text={visitXp ? t('levels.earnVisitXp', { xp: visitXp }) : t('levels.earnVisit')} />
          <EarnRow to="/map" Icon={QrCode} text={t('levels.earnQr')} />
          <EarnRow to="/receipt/new" Icon={ReceiptText} text={t('levels.earnReceipt')} />
          <EarnRow to="/profile" Icon={Trophy} text={t('levels.earnChallenge')} />
        </ul>
      </section>

      <ul className="space-y-3 text-sm text-haze">
        <li className="flex gap-3">
          <Percent aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
          {t('levels.perks')}
        </li>
        <li className="flex gap-3">
          <RotateCcw aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
          {t('levels.reset')}
        </li>
      </ul>
    </div>
  )
}

/** A level number in a ring, at each end of the progress bar. */
function LevelDot({ level, ahead = false }: { level: number; ahead?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`grid size-8 shrink-0 place-items-center rounded-full font-display text-xs font-bold tabular-nums ${
        ahead ? 'border border-snow/30 text-snow/80' : 'bg-signal text-night'
      }`}
    >
      {formatNumber(level)}
    </span>
  )
}

/** The partner's photo, or its category icon on sand when there is none. */
function Thumb({ place, className }: { place?: Place; className: string }) {
  const photo = place?.photos[0]
  if (photo) return <img src={photo} alt="" loading="lazy" className={`${className} bg-dune object-cover`} />
  const Icon: LucideIcon = place ? categoryIcon[place.category] : Store
  return (
    <span aria-hidden="true" className={`${className} grid place-items-center bg-dune text-olive dark:text-ink-1`}>
      <Icon className="size-1/2" strokeWidth={1.75} />
    </span>
  )
}

/** Up to three partner faces, overlapping, and how many more. */
function Faces({ perks, ring }: { perks: Perk[]; ring: string }) {
  const shown = perks.slice(0, 3)
  const more = perks.length - shown.length
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center">
      {shown.map((perk, index) => (
        <Thumb key={perk.id} place={perk.place} className={`size-8 rounded-full ring-2 ${ring} ${index ? '-ms-2.5' : ''}`} />
      ))}
      {more > 0 && (
        <span className={`-ms-2.5 grid size-8 place-items-center rounded-full bg-dune text-[11px] font-bold text-basalt tabular-nums ring-2 ${ring}`}>
          +{formatNumber(more)}
        </span>
      )}
    </span>
  )
}

/** What XP gives you today: each partner once, at its best open discount, and its next step up. */
function Deals({ deals, first, known }: { deals: Deal[]; first?: LevelStop; known: boolean }) {
  const { t } = useTranslation()
  const [all, setAll] = useState(false)
  const shown = all ? deals : deals.slice(0, FOLDED)

  return (
    <section aria-labelledby="deals-title">
      <h2 id="deals-title" className="mb-3 font-display text-lg font-semibold">
        {t('levels.dealsTitle')}
        {deals.length > 0 && <span className="ms-2 text-base font-normal text-haze tabular-nums">{formatNumber(deals.length)}</span>}
      </h2>

      {deals.length === 0 ? (
        <div className="flex items-center gap-3 rounded-lg bg-dune p-4">
          {first && <Faces perks={first.perks} ring="ring-dune" />}
          <p className="min-w-0 text-sm">
            <span className="block font-semibold">{t('levels.dealsEmpty')}</span>
            {first && <span className="text-basalt/75">{t('levels.dealsFirstAt', { level: formatNumber(first.level) })}</span>}
          </p>
        </div>
      ) : (
        <>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
            {shown.map((deal) => (
              <li key={deal.businessId}>
                <PlaceRow place={deal.place}>
                  <Thumb place={deal.place} className="size-11 shrink-0 rounded-md" />
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate font-semibold">{deal.businessName}</span>
                    {/* Only a step up is worth a line: "the best here" on every row would be noise. */}
                    {deal.next && (
                      <span className="block text-xs text-haze tabular-nums">
                        {known
                          ? t('levels.dealNext', { percent: formatPercent(deal.next.percent), level: formatNumber(deal.next.level) })
                          : t('levels.dealNextXp', { percent: formatPercent(deal.next.percent), xp: formatNumber(deal.next.minXp) })}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-display text-xl font-bold text-signal-ink tabular-nums">{formatPercent(deal.percent)}</span>
                </PlaceRow>
              </li>
            ))}
          </ul>
          {deals.length > FOLDED && (
            <ShowAll open={all} count={deals.length} onToggle={() => setAll(!all)} />
          )}
          {/* How a discount is used: the cashier scans this QR and sees the percent. */}
          <Link to="/card" className={`${buttonClass.primary} mt-3 w-full`}>
            <QrCode aria-hidden="true" className="size-5" strokeWidth={1.75} />
            {t('levels.showQr')}
          </Link>
        </>
      )}
    </section>
  )
}

/** A row that opens the partner's place when we know it. */
function PlaceRow({ place, children }: { place?: Place; children: ReactNode }) {
  const row = 'flex min-h-16 items-center gap-3 px-4 py-2.5'
  return place ? (
    <Link to={`/place/${place.id}`} className={`${row} transition-colors hover:bg-chalk`}>{children}</Link>
  ) : (
    <div className={row}>{children}</div>
  )
}

/**
 * A level on the road: its badge on the rail, what it takes, and the partners it opens. The rail below a
 * level fills as far as your XP has got towards the next one.
 */
function StopRow({ stop, gifts, next, xp, current, defaultOpen }: {
  stop: LevelStop
  gifts: Reward[]
  next?: LevelStop
  xp: number
  current: boolean
  defaultOpen: boolean
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(defaultOpen)
  const reached = xp >= stop.minXp
  const fill = next ? Math.min(1, Math.max(0, (xp - stop.minXp) / (next.minXp - stop.minXp))) : 0
  const count = stop.perks.length
  const detailsId = `level-${stop.level}-perks`

  const summary = (
    <>
      <span className="min-w-0 flex-1">
        <span className={`flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold ${reached ? '' : 'text-basalt/75'}`}>
          {t('passport.levelName', { level: formatNumber(stop.level) })}
          {current && <span className="rounded-full bg-signal/12 px-2 py-0.5 text-xs font-semibold text-signal-ink">{t('levels.youAreHere')}</span>}
        </span>
        <span className="block text-xs text-haze tabular-nums">
          {reached ? t('levels.fromXp', { xp: formatNumber(stop.minXp) }) : t('levels.xpToGo', { xp: formatNumber(stop.minXp - xp) })}
          {count > 0 && <> · {t('levels.perksCount', { count })}</>}
        </span>
      </span>
      {count > 0 && (
        <>
          <Faces perks={stop.perks} ring="ring-chalk" />
          <ChevronDown aria-hidden="true" className={`size-4 shrink-0 text-haze transition-transform duration-200 ${open ? 'rotate-180' : ''}`} strokeWidth={2} />
        </>
      )}
    </>
  )

  return (
    <li id={`level-${stop.level}`} aria-current={current ? 'step' : undefined} className="relative flex scroll-mt-20 gap-3.5 pb-4 last:pb-0">
      {next && (
        <span aria-hidden="true" className="absolute start-[1.0625rem] top-10 bottom-0 w-0.5 overflow-hidden rounded-full bg-line">
          <span className="block w-full bg-olive dark:bg-ink-1" style={{ height: `${fill * 100}%` }} />
        </span>
      )}
      <span
        aria-hidden="true"
        className={`relative grid size-9 shrink-0 place-items-center rounded-full font-display text-xs font-bold tabular-nums ${
          current ? 'bg-signal text-night ring-4 ring-signal/20' : reached ? 'bg-olive text-snow' : 'border border-line bg-paper text-haze'
        }`}
      >
        {reached && !current ? <Check className="size-4" strokeWidth={2.5} /> : formatNumber(stop.level)}
      </span>

      <div className="min-w-0 flex-1">
        {count > 0 ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen(!open)}
            className="-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 text-start transition-colors hover:bg-dune/50"
          >
            {summary}
          </button>
        ) : (
          <div className="flex min-h-11 items-center gap-3">{summary}</div>
        )}

        {gifts.length > 0 && (
          <ul className="mt-2 space-y-1.5">
            {gifts.map((gift) => (
              <li key={gift.id} className={`flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-sm ${reached ? 'bg-signal/12 text-signal-ink' : 'bg-dune/60 text-basalt/80'}`}>
                <Gift aria-hidden="true" className="size-4 shrink-0" strokeWidth={2} />
                <span dir="auto" className="min-w-0 flex-1 truncate font-semibold">{gift.title}</span>
                {!reached && <Lock aria-hidden="true" className="size-3.5 shrink-0 text-haze" strokeWidth={2.25} />}
                <span className="sr-only">{t(reached ? 'levels.perkOpen' : 'levels.perkLocked')}</span>
              </li>
            ))}
          </ul>
        )}

        {count > 0 && open && (
          <ul id={detailsId} className="mt-2 divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
            {stop.perks.map((perk) => (
              <li key={perk.id}>
                <PlaceRow place={perk.place}>
                  <Thumb place={perk.place} className="size-10 shrink-0 rounded-md" />
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate text-sm font-semibold">{perk.businessName}</span>
                    <span className="block text-xs text-haze tabular-nums">
                      {perk.was !== undefined ? t('levels.perkWas', { percent: formatPercent(perk.was) }) : t('levels.perkNew')}
                    </span>
                  </span>
                  <span className={`flex shrink-0 items-center gap-1.5 font-display text-base font-bold tabular-nums ${reached ? 'text-signal-ink' : 'text-basalt/70'}`}>
                    {!reached && <Lock aria-hidden="true" className="size-3.5 text-haze" strokeWidth={2.25} />}
                    {formatPercent(perk.percent)}
                    <span className="sr-only">. {t(reached ? 'levels.perkOpen' : 'levels.perkLocked')}</span>
                  </span>
                </PlaceRow>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  )
}

function ShowAll({ open, count, onToggle }: { open: boolean; count: number; onToggle: () => void }) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-olive hover:bg-dune/60 dark:text-ink-1"
    >
      {open ? t('passport.showFewer') : t('levels.showAll', { count: formatNumber(count) })}
      <ChevronDown aria-hidden="true" className={`size-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} strokeWidth={2} />
    </button>
  )
}

const reasonIcon: Record<XpReason, LucideIcon> = {
  place_first_visit: MapPin,
  place_qr_bonus: QrCode,
  business_first_purchase: ReceiptText,
  return_purchase: ReceiptText,
  purchase: ReceiptText,
  challenge_completed: Trophy,
  admin_adjustment: Sparkles,
  other: Sparkles,
}

/** The XP you got lately: proof that what you did counted. */
function XpHistory() {
  const { t } = useTranslation()
  const { data: events, isPending } = useXpEvents()
  const [all, setAll] = useState(false)
  const list = events ?? []
  const shown = all ? list : list.slice(0, FOLDED)

  return (
    <section aria-labelledby="history-title">
      <h2 id="history-title" className="mb-3 font-display text-lg font-semibold">{t('levels.historyTitle')}</h2>
      {isPending ? (
        <div aria-busy="true" className="h-32 animate-pulse rounded-lg bg-dune/60" />
      ) : list.length === 0 ? (
        <p className="flex items-center gap-3 rounded-lg bg-dune p-4 text-sm text-basalt/80">
          <Sparkles aria-hidden="true" className="size-5 shrink-0 text-olive dark:text-ink-1" strokeWidth={1.75} />
          {t('levels.historyEmpty')}
        </p>
      ) : (
        <>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
            {shown.map((event, index) => {
              const Icon = reasonIcon[event.reason]
              return (
                <li key={`${event.createdAt}-${index}`} className="flex items-center gap-3 px-4 py-3">
                  <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-dune text-olive dark:text-ink-1">
                    <Icon className="size-4" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{t(`levels.reason.${event.reason}`)}</p>
                    <p className="text-xs text-haze">{formatRelativeTime(event.createdAt)}</p>
                  </div>
                  <span className={`shrink-0 font-display text-sm font-bold tabular-nums ${event.amount < 0 ? 'text-danger' : 'text-olive dark:text-ink-1'}`}>
                    {event.amount < 0 ? `${formatNumber(event.amount)} ${t('common.xpUnit')}` : t('passport.xpReward', { xp: formatNumber(event.amount) })}
                  </span>
                </li>
              )
            })}
          </ul>
          {list.length > FOLDED && <ShowAll open={all} count={list.length} onToggle={() => setAll(!all)} />}
        </>
      )}
    </section>
  )
}

function EarnRow({ to, Icon, text }: { to: string; Icon: LucideIcon; text: string }) {
  return (
    <li>
      <Link to={to} className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-chalk">
        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-dune text-olive dark:text-ink-1">
          <Icon className="size-4" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1 text-sm">{text}</span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-haze rtl:-scale-x-100" strokeWidth={2} />
      </Link>
    </li>
  )
}

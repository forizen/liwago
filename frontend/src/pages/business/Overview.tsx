import { useState } from 'react'
import { useBusinessStats } from '../../api/businessHooks'
import { formatDayMonth, formatMoney, formatMoneyWhole, formatNumber, formatPercent, formatPercentChange } from '../../i18n/format'
import type { BusinessStats, DiscoverySource } from '../../types'
import { ErrorText, Panel, Skeleton } from './ui'
import { useBusinessT, useCabinet } from './cabinet'

const periods = [7, 30, 90] as const
const fromApp: DiscoverySource[] = ['app_map', 'app_route', 'app_ranking', 'app_reward']

/** The owner's numbers. First on screen: how many guests found the business through LiwaGo. */
export function Overview() {
  const t = useBusinessT()
  const { business } = useCabinet()
  const [days, setDays] = useState<(typeof periods)[number]>(30)
  const stats = useBusinessStats(business.id, days)

  return (
    <div className="space-y-4">
      <div role="group" aria-label={t('overview.period')} className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-paper p-1">
        {periods.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={days === value}
            onClick={() => setDays(value)}
            className={`min-h-10 rounded-md text-sm font-semibold transition-colors ${days === value ? 'bg-dune text-basalt' : 'text-haze hover:bg-chalk'}`}
          >
            {t('overview.days', { count: value })}
          </button>
        ))}
      </div>

      {stats.isError ? (
        <ErrorText error={stats.error} />
      ) : !stats.data ? (
        <>
          <Skeleton className="h-44" />
          <Skeleton className="h-56" />
        </>
      ) : stats.data.summary.receipts === 0 ? (
        <div className="space-y-2 rounded-lg bg-dune p-5">
          <p className="font-semibold">{t('overview.emptyTitle')}</p>
          <p className="text-sm text-basalt/80">{t('overview.emptyBody')}</p>
        </div>
      ) : (
        <div className={`space-y-4 transition-opacity ${stats.isPlaceholderData ? 'opacity-60' : ''}`}>
          <Sources stats={stats.data} />
          <Numbers stats={stats.data} />
          <Daily stats={stats.data} />
          <TopItems stats={stats.data} />
        </div>
      )}
    </div>
  )
}

function Sources({ stats }: { stats: BusinessStats }) {
  const t = useBusinessT()
  const answered = stats.sources.filter((s) => s.source !== 'not_answered')
  const answeredTotal = answered.reduce((sum, s) => sum + s.receipts, 0)
  const appTotal = answered.filter((s) => fromApp.includes(s.source)).reduce((sum, s) => sum + s.receipts, 0)
  const total = stats.sources.reduce((sum, s) => sum + s.receipts, 0) || 1
  const share = answeredTotal ? Math.round((appTotal / answeredTotal) * 100) : null

  return (
    <section aria-labelledby="sources-title" className="overflow-hidden rounded-lg bg-olive text-snow">
      <div className="p-5">
        <h2 id="sources-title" className="text-sm text-snow/75">{t('overview.sourcesTitle')}</h2>
        {share !== null ? (
          <>
            <p className="mt-1 font-display text-5xl leading-none font-bold tabular-nums">{formatPercent(share)}</p>
            <p className="mt-2 max-w-80 text-sm text-snow/85">{t('overview.sourcesLead', { count: appTotal })}</p>
          </>
        ) : (
          <p className="mt-2 text-sm text-snow/85">{t('overview.sourcesNone')}</p>
        )}
      </div>
      <ul className="space-y-2.5 bg-olive-deep/60 px-5 py-4">
        {stats.sources.map(({ source, receipts }) => {
          const app = fromApp.includes(source)
          return (
            <li key={source} className="space-y-1">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className={app ? 'font-semibold' : 'text-snow/80'}>{t(`source.${source}`)}</span>
                <span className="tabular-nums text-snow/80">{formatNumber(receipts)}</span>
              </div>
              <div className="h-1.5 rounded-full bg-snow/10">
                <div
                  className={`h-full rounded-full ${app ? 'bg-signal' : source === 'not_answered' ? 'bg-snow/25' : 'bg-snow/55'}`}
                  style={{ width: `${Math.max(2, (receipts / total) * 100)}%` }}
                />
              </div>
            </li>
          )
        })}
      </ul>
      <p className="px-5 pt-1 pb-4 text-xs text-snow/65">{t('overview.sourcesNote')}</p>
    </section>
  )
}

function Numbers({ stats }: { stats: BusinessStats }) {
  const t = useBusinessT()
  const { summary, discounts, delta } = stats
  const few = t('overview.fewGuests')
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      <Tile label={t('overview.guests')} value={formatNumber(summary.customers)} delta={delta?.customers} />
      <Tile label={t('overview.returning')} value={formatNumber(summary.returningCustomers)} hint={t('overview.returningHint')} />
      <Tile label={t('overview.receipts')} value={formatNumber(summary.receipts)} delta={delta?.receipts} />
      <Tile label={t('overview.revenue')} value={summary.revenueAed === null ? few : formatMoneyWhole(summary.revenueAed)} delta={delta?.revenueAed} muted={summary.revenueAed === null} />
      <Tile label={t('overview.avgCheck')} value={summary.avgCheckAed === null ? few : formatMoney(summary.avgCheckAed)} muted={summary.avgCheckAed === null} />
      <Tile
        label={t('overview.discounts')}
        value={formatNumber(discounts.count)}
        delta={delta?.discounts}
        hint={discounts.totalAed !== null ? t('overview.discountsGiven', { amount: formatMoneyWhole(discounts.totalAed) }) : undefined}
      />
    </div>
  )
}

function Tile({ label, value, delta, hint, muted }: { label: string; value: string; delta?: number | null; hint?: string; muted?: boolean }) {
  const t = useBusinessT()
  return (
    <div className="rounded-lg border border-line bg-paper p-3">
      <p className="text-xs text-haze">{label}</p>
      <p className={`mt-1 font-display leading-tight font-bold tabular-nums ${muted ? 'text-sm text-haze' : 'text-lg'}`}>{value}</p>
      {delta !== undefined && delta !== null && (
        <p className={`mt-0.5 text-xs font-semibold tabular-nums ${delta >= 0 ? 'text-olive dark:text-ink-1' : 'text-danger'}`}>
          {t('overview.vsBefore', { change: formatPercentChange(delta) })}
        </p>
      )}
      {hint && <p className="mt-0.5 text-xs text-haze">{hint}</p>}
    </div>
  )
}

/** Receipts per day. Days with fewer than 3 guests are hidden by the backend and drawn as a dashed stub. */
function Daily({ stats }: { stats: BusinessStats }) {
  const t = useBusinessT()
  const byDay = new Map(stats.daily.map((d) => [d.day, d]))
  const days: { day: string; receipts: number | null }[] = []
  for (let time = Date.parse(`${stats.from}T00:00:00Z`); time <= Date.parse(`${stats.to}T00:00:00Z`); time += 86_400_000) {
    const day = new Date(time).toISOString().slice(0, 10)
    days.push({ day, receipts: byDay.has(day) ? byDay.get(day)!.receipts : 0 })
  }
  const max = Math.max(1, ...days.map((d) => d.receipts ?? 0))
  const label = (day: string) => formatDayMonth(`${day}T12:00:00Z`)

  return (
    <Panel title={t('overview.dailyTitle')}>
      <div className="flex h-28 items-end gap-px" role="img" aria-label={t('overview.dailyLabel', { from: label(stats.from), to: label(stats.to) })}>
        {days.map(({ day, receipts }) => (
          <div
            key={day}
            title={`${label(day)}: ${receipts === null ? t('overview.fewGuests') : formatNumber(receipts)}`}
            className={`flex-1 rounded-t-[2px] ${receipts === null ? 'h-[18%] border border-b-0 border-dashed border-haze/60' : 'bg-olive/80 dark:bg-ink-1/70'}`}
            style={receipts === null ? undefined : { height: `${Math.max(receipts ? 4 : 0, (receipts / max) * 100)}%` }}
          />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-haze tabular-nums">
        <span>{label(stats.from)}</span>
        <span>{label(stats.to)}</span>
      </div>
      {days.some((d) => d.receipts === null) && <p className="mt-2 text-xs text-haze">{t('overview.hiddenDays')}</p>}
    </Panel>
  )
}

function TopItems({ stats }: { stats: BusinessStats }) {
  const t = useBusinessT()
  if (stats.topItems.length === 0) return null
  return (
    <Panel title={t('overview.topItems')}>
      <ol className="divide-y divide-line text-sm">
        {stats.topItems.map(({ item, quantity }) => (
          <li key={item} className="flex items-center justify-between gap-3 py-2">
            <span dir="auto" className={item === 'other' ? 'text-haze' : 'capitalize'}>{item === 'other' ? t('overview.otherItems') : item}</span>
            <span className="font-semibold tabular-nums">{formatNumber(quantity)}</span>
          </li>
        ))}
      </ol>
    </Panel>
  )
}

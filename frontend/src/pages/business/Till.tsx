import { BadgePercent, Camera, History, QrCode, Settings2, Ticket, UserCog } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useBusinessCoupons, useBusinessEvents } from '../../api/businessHooks'
import { buttonClass } from '../../components/ui/button'
import { formatDate, formatMoney, formatNumber, formatPercent, formatRelativeTime } from '../../i18n/format'
import type { BusinessEvent, BusinessEventKind } from '../../types'
import { ErrorText, Panel, Skeleton } from './ui'
import { useBusinessT, useCabinet } from './cabinet'

/** At the till: how to serve a LiwaGo guest, the coupons on offer, and what happened at the till lately. */
export function Till() {
  const t = useBusinessT()
  return (
    <div className="space-y-4">
      <Panel title={t('till.howTitle')}>
        <ol className="space-y-3">
          {([QrCode, Camera, BadgePercent] as const).map((Icon, index) => (
            <li key={index} className="flex gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-dune text-olive dark:text-ink-1">
                <Icon aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
              </span>
              <span className="pt-1.5 text-sm">{t(`till.step${index + 1}`)}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 rounded-md bg-chalk p-3 text-xs text-haze">{t('till.cameraNote')}</p>
      </Panel>
      <Coupons />
      <EventLog />
    </div>
  )
}

function Coupons() {
  const t = useBusinessT()
  const { business } = useCabinet()
  const coupons = useBusinessCoupons(business.id)
  if (coupons.isPending) return <Skeleton className="h-24" />
  if (coupons.isError || coupons.data.length === 0) return null

  return (
    <Panel title={t('till.couponsTitle')}>
      <ul className="space-y-3">
        {coupons.data.map((coupon) => (
          <li key={coupon.id} className="flex gap-3">
            <Ticket aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-signal-ink" strokeWidth={1.75} />
            <div className="min-w-0 flex-1 space-y-1">
              <p dir="auto" className="font-semibold">{coupon.title}</p>
              <p className="text-sm text-haze tabular-nums">
                {t('till.couponCounts', { issued: formatNumber(coupon.issued), redeemed: formatNumber(coupon.redeemed) })}
                {coupon.totalSupply !== null && ` · ${t('till.couponLeft', { count: Math.max(0, coupon.totalSupply - coupon.issued) })}`}
              </p>
              {coupon.redeemableFrom && (
                <p className="text-xs text-haze">
                  {t('till.couponDates', { from: formatDate(coupon.redeemableFrom), to: coupon.redeemableUntil ? formatDate(coupon.redeemableUntil) : '…' })}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

const eventIcon: Record<BusinessEventKind, LucideIcon> = {
  discount_applied: BadgePercent,
  coupon_redeemed: Ticket,
  profile_updated: Settings2,
  tiers_updated: BadgePercent,
  member_joined: UserCog,
  member_removed: UserCog,
  member_role_changed: UserCog,
  content_submitted: History,
  content_approved: History,
  content_rejected: History,
}

function EventLog() {
  const t = useBusinessT()
  const { business } = useCabinet()
  const events = useBusinessEvents(business.id)
  const items = events.data?.pages.flatMap((page) => page.items) ?? []

  return (
    <Panel title={t('till.historyTitle')}>
      {events.isPending ? (
        <Skeleton className="h-24" />
      ) : events.isError ? (
        <ErrorText error={events.error} />
      ) : items.length === 0 ? (
        <p className="text-sm text-haze">{t('till.historyEmpty')}</p>
      ) : (
        <>
          <ul className="divide-y divide-line">
            {items.map((event) => {
              const Icon = eventIcon[event.kind] ?? History
              return (
                <li key={event.id} className="flex gap-3 py-2.5">
                  <Icon aria-hidden="true" className="mt-0.5 size-[18px] shrink-0 text-haze" strokeWidth={1.75} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{eventText(event, t)}</p>
                    <p className="text-xs text-haze">
                      {formatRelativeTime(event.at)}
                      {event.actor && <> · <span dir="auto">{event.actor}</span></>}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
          {events.hasNextPage && (
            <button type="button" onClick={() => events.fetchNextPage()} disabled={events.isFetchingNextPage} className={`${buttonClass.ghost} mt-2 w-full`}>
              {t('till.historyMore')}
            </button>
          )}
        </>
      )}
    </Panel>
  )
}

function eventText(event: BusinessEvent, t: ReturnType<typeof useBusinessT>): string {
  const data = event.data
  const num = (key: string) => (typeof data[key] === 'number' ? (data[key] as number) : undefined)
  const str = (key: string) => (typeof data[key] === 'string' ? (data[key] as string) : '')
  switch (event.kind) {
    case 'discount_applied': {
      const percent = formatPercent(num('percent') ?? 0)
      const bill = num('bill_aed')
      const off = num('discount_aed')
      return bill !== undefined && off !== undefined
        ? t('event.discount_applied_bill', { percent, bill: formatMoney(bill), off: formatMoney(off) })
        : t('event.discount_applied', { percent })
    }
    case 'coupon_redeemed':
      return t('event.coupon_redeemed', { title: str('reward_title') })
    case 'member_joined':
    case 'member_role_changed':
      return t(`event.${event.kind}`, { role: t(`role.${str('role') || 'cashier'}`) })
    case 'member_removed':
      return t(data.left ? 'event.member_left' : 'event.member_removed')
    case 'content_submitted':
    case 'content_approved':
    case 'content_rejected':
      return t(`event.${event.kind}_${str('kind') === 'photo' ? 'photo' : 'description'}`)
    default:
      return t(`event.${event.kind}`)
  }
}

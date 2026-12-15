import { ArrowLeft, CircleAlert, SunMedium, Ticket } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useMyCard } from '../../api/hooks'
import { QrCode } from '../../components/QrCode'
import { formatDate, formatDistance, formatNumber, formatPercent } from '../../i18n/format'
import { formatCountdown, useNow } from '../../lib/useNow'
import type { CardCoupon, CardDiscount } from '../../types'

/**
 * "My QR": what a customer shows at the counter. The cashier scans it with a phone camera, sees the
 * level discounts and confirms coupons. The code changes every few minutes, so a screenshot is useless.
 */
export function CardPage() {
  const { t } = useTranslation()
  const { data: card, isPending, isError, refetch, dataUpdatedAt } = useMyCard()
  const now = useNow()

  // The phone's clock may be off: measure time on the server's clock, as of when the card arrived.
  const skew = card ? new Date(card.serverTime).getTime() - dataUpdatedAt : 0
  const left = card ? new Date(card.expiresAt).getTime() - (now + skew) : 0

  return (
    <div className="space-y-6">
      <Link to="/profile" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-olive dark:text-ink-1">
        <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
        {t('settings.backToProfile')}
      </Link>

      <section className="mx-auto max-w-sm rounded-xl border border-line bg-paper p-5 text-center shadow-float">
        {isPending ? (
          <div aria-busy="true" className="mx-auto aspect-square w-full animate-pulse rounded-lg bg-dune/60" />
        ) : isError ? (
          <div className="space-y-3 py-8">
            <CircleAlert aria-hidden="true" className="mx-auto size-8 text-danger" strokeWidth={1.75} />
            <p className="text-sm">{t('card.loadError')}</p>
            <button type="button" onClick={() => void refetch()} className="text-sm font-semibold text-olive underline underline-offset-4 dark:text-ink-1">
              {t('card.retry')}
            </button>
          </div>
        ) : (
          <>
            <div className="overflow-hidden rounded-lg">
              <QrCode value={card.qrUrl} label={t('card.qrLabel')} className="mx-auto w-full" />
            </div>
            <h1 dir="auto" className="mt-4 font-display text-xl font-bold">{card.name}</h1>
            <p className="mt-1 text-sm text-haze">
              {t('passport.levelName', { level: formatNumber(card.level) })} · {t('common.xp', { value: formatNumber(card.xp) })}
            </p>
            <p className="mt-3 text-xs text-haze tabular-nums" aria-live="off">
              {left > 0 ? t('card.refreshesIn', { time: formatCountdown(left) }) : t('card.refreshing')}
            </p>
          </>
        )}
      </section>

      <p className="flex items-start gap-2 text-sm text-basalt/80">
        <SunMedium aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-olive dark:text-ink-1" strokeWidth={1.75} />
        {t('card.howTo')}
      </p>

      {card && (
        <>
          <CouponList coupons={card.coupons} />
          <DiscountList discounts={card.discounts} />
        </>
      )}
    </div>
  )
}

function CouponList({ coupons }: { coupons: CardCoupon[] }) {
  const { t } = useTranslation()
  return (
    <section aria-labelledby="coupons-title">
      <h2 id="coupons-title" className="mb-2 text-sm font-semibold text-haze">{t('card.coupons')}</h2>
      {coupons.length === 0 ? (
        <p className="rounded-lg bg-dune p-4 text-sm text-basalt/80">{t('card.noCoupons')}</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
          {coupons.map((coupon) => (
            <li key={coupon.id} className="flex items-center gap-3 px-4 py-3">
              <Ticket aria-hidden="true" className="size-5 shrink-0 text-signal-ink" strokeWidth={1.75} />
              <div className="min-w-0 flex-1">
                <p dir="auto" className="font-semibold">{coupon.title}</p>
                {coupon.businessName && <p dir="auto" className="text-xs text-haze">{coupon.businessName}</p>}
              </div>
              <span className={`shrink-0 text-xs font-semibold ${coupon.redeemableNow ? 'text-olive dark:text-ink-1' : 'text-haze'}`}>
                {coupon.redeemableNow
                  ? t('card.readyNow')
                  : coupon.redeemableFrom
                    ? t('card.from', { date: formatDate(coupon.redeemableFrom) })
                    : t('card.notYet')}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function DiscountList({ discounts }: { discounts: CardDiscount[] }) {
  const { t } = useTranslation()
  return (
    <section aria-labelledby="discounts-title">
      <h2 id="discounts-title" className="mb-2 text-sm font-semibold text-haze">{t('card.discounts')}</h2>
      {discounts.length === 0 ? (
        <p className="rounded-lg bg-dune p-4 text-sm text-basalt/80">{t('card.noDiscounts')}</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
          {discounts.map((discount) => (
            <li key={discount.businessId} className="flex items-center gap-3 px-4 py-3">
              <span className="grid h-10 min-w-12 shrink-0 place-items-center rounded-full bg-signal px-2 font-display text-sm font-bold text-night tabular-nums">
                {formatPercent(discount.percent)}
              </span>
              <div className="min-w-0 flex-1">
                <p dir="auto" className="truncate font-semibold">{discount.businessName}</p>
                {discount.distanceM !== undefined && <p className="text-xs text-haze">{formatDistance(discount.distanceM / 1000)}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

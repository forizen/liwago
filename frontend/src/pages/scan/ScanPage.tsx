import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, QrCode as QrIcon, Ticket } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { api } from '../../api'
import { LanguageSwitcher } from '../../components/LanguageSwitcher'
import { buttonClass } from '../../components/ui/button'
import { formatDate, formatNumber, formatPercent } from '../../i18n/format'
import { useLanguage } from '../../i18n/useLanguage'
import { fx } from '../../lib/haptics'
import { StaffDiscount } from '../business/StaffDiscount'
import { formatCountdown, useNow } from '../../lib/useNow'
import type { CardCoupon, ScanProblem } from '../../types'

/**
 * The cashier's page. A staff member scans the customer's QR with any phone camera and lands here
 * (/scan#t=<token>): no app, no account. They see the name, the level discount to apply at the till
 * and the coupons to confirm. Outside the app layout on purpose: no tabs, no intro film.
 */
export function ScanPage() {
  const { t } = useTranslation()
  // The token travels in the fragment, so it never reaches server logs or Referer headers.
  const { hash } = useLocation()
  const token = new URLSearchParams(hash.slice(1)).get('t') ?? ''

  return (
    <div className="mx-auto min-h-dvh max-w-lg px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(2rem+env(safe-area-inset-bottom))]">
      <header className="mb-6 flex items-center justify-between gap-3">
        <p className="font-display text-lg font-bold text-olive dark:text-ink-1">
          {t('common.appName')} <span className="font-sans text-sm font-semibold text-haze">{t('scan.forStaff')}</span>
        </p>
        <LanguageSwitcher compact />
      </header>
      {token ? <ScannedCustomer key={token} token={token} /> : <Message icon="qr" title={t('scan.noTokenTitle')} body={t('scan.noTokenBody')} />}
    </div>
  )
}

function ScannedCustomer({ token }: { token: string }) {
  const { t } = useTranslation()
  const { lang } = useLanguage()
  const scan = useQuery({ queryKey: ['scan', token, lang], queryFn: () => api.scanCard(token), retry: false, placeholderData: keepPreviousData })
  const now = useNow()

  if (scan.isPending) return <div aria-busy="true" className="h-64 animate-pulse rounded-xl bg-dune/60" />
  if (scan.isError) return <Problem problem="other" />
  if (!scan.data.ok) return <Problem problem={scan.data.problem} />

  const card = scan.data.card
  const expired = new Date(card.expiresAt).getTime() <= now
  if (expired) return <Problem problem="expired" />

  const [best, ...otherDiscounts] = card.discounts
  return (
    <div className="space-y-5">
      <section className="rounded-xl bg-olive p-5 text-snow">
        <p className="text-sm text-snow/70">{t('scan.customer')}</p>
        <h1 dir="auto" className="mt-1 font-display text-3xl leading-tight font-bold">{card.customerName}</h1>
        <p className="mt-2 inline-flex rounded-sm bg-snow/15 px-2 py-0.5 text-sm font-semibold">
          {t('passport.levelName', { level: formatNumber(card.level) })}
        </p>
        <p className="mt-3 text-xs text-snow/70 tabular-nums">{t('scan.validFor', { time: formatCountdown(new Date(card.expiresAt).getTime() - now) })}</p>
      </section>

      <section aria-labelledby="scan-discount">
        <h2 id="scan-discount" className="mb-2 text-sm font-semibold text-haze">{t('scan.discount')}</h2>
        {best ? (
          <div className="space-y-2">
            <div className="flex items-center gap-4 rounded-lg border-2 border-signal bg-signal/10 p-4">
              <span className="font-display text-4xl font-bold text-signal-ink tabular-nums">{formatPercent(best.percent)}</span>
              <div className="min-w-0">
                <p dir="auto" className="font-semibold">{best.businessName}</p>
                <p className="text-sm text-basalt/80">{t('scan.applyAtTill')}</p>
              </div>
            </div>
            {otherDiscounts.length > 0 && (
              <details className="rounded-lg border border-line bg-paper px-4 py-3 text-sm">
                <summary className="cursor-pointer font-semibold">{t('scan.otherDiscounts', { count: otherDiscounts.length })}</summary>
                <ul className="mt-2 space-y-1">
                  {otherDiscounts.map((discount) => (
                    <li key={discount.businessId} className="flex justify-between gap-3">
                      <span dir="auto" className="truncate">{discount.businessName}</span>
                      <span className="font-semibold tabular-nums">{formatPercent(discount.percent)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ) : (
          <p className="rounded-lg bg-dune p-4 text-sm text-basalt/80">{t('scan.noDiscount')}</p>
        )}
        <div className="mt-3 empty:hidden">
          <StaffDiscount token={token} discounts={card.discounts} />
        </div>
      </section>

      <section aria-labelledby="scan-coupons">
        <h2 id="scan-coupons" className="mb-2 text-sm font-semibold text-haze">{t('scan.coupons')}</h2>
        {card.coupons.length === 0 ? (
          <p className="rounded-lg bg-dune p-4 text-sm text-basalt/80">{t('scan.noCoupons')}</p>
        ) : (
          <ul className="space-y-2">
            {card.coupons.map((coupon) => <CouponRow key={coupon.id} token={token} coupon={coupon} />)}
          </ul>
        )}
      </section>
    </div>
  )
}

function CouponRow({ token, coupon }: { token: string; coupon: CardCoupon }) {
  const { t } = useTranslation()
  const [problem, setProblem] = useState<ScanProblem | null>(null)
  const redeem = useMutation({
    mutationFn: () => api.redeemCoupon(token, coupon.id),
    onSuccess: (result) => {
      if (result.ok) fx.sparkle()
      else {
        fx.land(0.4)
        setProblem(result.problem)
      }
    },
    onError: () => setProblem('other'),
  })
  const done = redeem.data?.ok === true

  return (
    <li className={`rounded-lg border p-4 ${done ? 'border-olive bg-olive/10' : 'border-line bg-paper'}`}>
      <div className="flex items-start gap-3">
        <Ticket aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-signal-ink" strokeWidth={1.75} />
        <div className="min-w-0 flex-1">
          <p dir="auto" className="font-semibold">{coupon.title}</p>
          {coupon.businessName && <p dir="auto" className="text-sm text-haze">{coupon.businessName}</p>}
        </div>
      </div>
      <div className="mt-3" aria-live="polite">
        {done ? (
          <p className="flex items-center gap-2 font-semibold text-olive dark:text-ink-1">
            <CircleCheck aria-hidden="true" className="size-5" strokeWidth={2} />
            {t('scan.redeemed')}
          </p>
        ) : problem ? (
          <p className="flex items-start gap-2 text-sm text-danger">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={2} />
            {t(`scan.problem.${problem}`, { date: coupon.redeemableFrom ? formatDate(coupon.redeemableFrom) : '' })}
          </p>
        ) : coupon.redeemableNow ? (
          <button type="button" onClick={() => redeem.mutate()} disabled={redeem.isPending} className={`${buttonClass.primary} w-full`}>
            {t('scan.confirm')}
          </button>
        ) : (
          <p className="text-sm text-haze">
            {coupon.redeemableFrom ? t('scan.problem.not_yet', { date: formatDate(coupon.redeemableFrom) }) : t('card.notYet')}
          </p>
        )}
      </div>
    </li>
  )
}

function Problem({ problem }: { problem: ScanProblem }) {
  const { t } = useTranslation()
  return <Message icon="alert" title={t(`scan.problemTitle.${problem === 'expired' ? 'expired' : 'other'}`)} body={t(`scan.problem.${problem}`, { date: '' })} />
}

function Message({ icon, title, body }: { icon: 'qr' | 'alert'; title: string; body: string }) {
  const Icon = icon === 'qr' ? QrIcon : CircleAlert
  return (
    <div className="space-y-3 rounded-xl bg-dune p-6 text-center">
      <Icon aria-hidden="true" className={`mx-auto size-10 ${icon === 'qr' ? 'text-olive dark:text-ink-1' : 'text-danger'}`} strokeWidth={1.5} />
      <h1 className="font-display text-xl font-bold">{title}</h1>
      <p className="text-sm text-basalt/80">{body}</p>
    </div>
  )
}

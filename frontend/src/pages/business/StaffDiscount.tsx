import { CircleCheck } from 'lucide-react'
import { useState } from 'react'
import { useApplyDiscount, useMyBusinesses } from '../../api/businessHooks'
import { buttonClass } from '../../components/ui/button'
import { formatMoney, formatPercent } from '../../i18n/format'
import { fx } from '../../lib/haptics'
import type { CardDiscount, MyBusiness } from '../../types'
import { ErrorText } from './ui'
import { inputClass, useBusinessT } from './cabinet'

/**
 * On the scan page, for staff of a partner business: record that the level discount was given at the till.
 * The backend works out the percent from the guest's XP; the bill is optional and only feeds the owner's numbers.
 */
export function StaffDiscount({ token, discounts }: { token: string; discounts: CardDiscount[] }) {
  const mine = useMyBusinesses()
  const items = mine.data?.items ?? []
  if (items.length === 0) return null
  const business = items.find((item) => discounts.some((d) => d.businessId === item.id)) ?? items[0]
  const discount = discounts.find((d) => d.businessId === business.id)
  return <Apply key={business.id} token={token} business={business} percent={discount?.percent} />
}

function Apply({ token, business, percent }: { token: string; business: MyBusiness; percent?: number }) {
  const t = useBusinessT()
  const [bill, setBill] = useState('')
  const apply = useApplyDiscount(business.id)
  const amount = Number(bill.replace(',', '.'))
  const billAed = Number.isFinite(amount) && amount > 0 ? amount : undefined

  if (percent === undefined) {
    return <p className="rounded-lg bg-dune p-4 text-sm text-basalt/80">{t('scan.noDiscountHere', { name: business.name })}</p>
  }

  if (apply.data) {
    const result = apply.data
    return (
      <div aria-live="polite" className="flex gap-3 rounded-lg border-2 border-olive bg-olive/10 p-4">
        <CircleCheck aria-hidden="true" className="size-6 shrink-0 text-olive dark:text-ink-1" strokeWidth={2} />
        <div>
          <p className="font-semibold">{t('scan.applied', { percent: formatPercent(result.percent) })}</p>
          {result.billAed !== null && result.discountAed !== null && (
            <p className="text-sm text-basalt/80">{t('scan.appliedBill', { bill: formatMoney(result.billAed), off: formatMoney(result.discountAed) })}</p>
          )}
        </div>
      </div>
    )
  }

  return (
    <form
      className="space-y-3 rounded-lg border border-line bg-paper p-4"
      onSubmit={(event) => {
        event.preventDefault()
        apply.mutate({ token, billAed }, { onSuccess: () => fx.sparkle(), onError: () => fx.land(0.4) })
      }}
    >
      <p className="text-sm">
        <span className="font-semibold">{t('scan.staffTitle', { name: business.name })}</span>
      </p>
      <label className="block space-y-1.5">
        <span className="text-sm text-haze">{t('scan.bill')}</span>
        <input
          inputMode="decimal"
          dir="ltr"
          value={bill}
          onChange={(event) => setBill(event.target.value)}
          placeholder="0.00"
          className={inputClass}
        />
      </label>
      <ErrorText error={apply.error} />
      <button type="submit" disabled={apply.isPending} className={`${buttonClass.dark} w-full`}>
        {t('scan.apply', { percent: formatPercent(percent) })}
      </button>
    </form>
  )
}

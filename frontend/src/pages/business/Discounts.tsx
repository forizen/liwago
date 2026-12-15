import { Minus, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSaveTiers } from '../../api/businessHooks'
import { buttonClass } from '../../components/ui/button'
import { formatNumber, formatPercent } from '../../i18n/format'
import { fx } from '../../lib/haptics'
import type { DiscountTier } from '../../types'
import { ErrorText, Panel } from './ui'
import { useBusinessT, useCabinet } from './cabinet'

const MAX_TIERS = 5
const MAX_PERCENT = 50

/**
 * Discounts by level: "5% from level 2". Guests climb levels by visiting places and adding receipts, so a
 * discount here rewards the most active travellers. The owner edits, a cashier only reads.
 */
export function Discounts() {
  const t = useBusinessT()
  const { business, thresholds, levelOf } = useCabinet()
  const owner = business.role === 'owner'
  const [tiers, setTiers] = useState<DiscountTier[]>(business.discountTiers)
  const save = useSaveTiers(business.id, levelOf)
  const changed = JSON.stringify(tiers) !== JSON.stringify(business.discountTiers)
  // Level 1 is everyone (0 XP): the backend wants a threshold above zero.
  const levels = thresholds.map((xp, index) => ({ level: index + 1, xp })).filter(({ xp }) => xp > 0)
  const free = levels.filter(({ xp }) => !tiers.some((tier) => tier.minXp === xp))

  const update = (index: number, patch: Partial<DiscountTier>) => setTiers((current) => current.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)))

  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-basalt/80">{t('discounts.intro')}</p>

      <Panel title={t('discounts.title')}>
        {tiers.length === 0 && <p className="text-sm text-haze">{t('discounts.none')}</p>}
        <ul className="space-y-2">
          {tiers.map((tier, index) => (
            <li key={index} className="flex flex-wrap items-center gap-2 rounded-md bg-chalk p-2">
              {owner ? (
                <select
                  aria-label={t('discounts.level')}
                  value={tier.minXp}
                  onChange={(event) => update(index, { minXp: Number(event.target.value) })}
                  className="min-h-11 flex-1 rounded-md border border-line bg-paper px-2 text-base"
                >
                  {levels
                    .filter(({ xp }) => xp === tier.minXp || !tiers.some((other) => other.minXp === xp))
                    .map(({ level, xp }) => (
                      <option key={xp} value={xp}>
                        {t('discounts.fromLevel', { level: formatNumber(level), xp: formatNumber(xp) })}
                      </option>
                    ))}
                </select>
              ) : (
                <span className="flex-1 px-1 font-semibold">{t('discounts.fromLevelShort', { level: formatNumber(levelOf(tier.minXp)) })}</span>
              )}
              {owner ? (
                <div className="flex items-center gap-1">
                  <button type="button" aria-label={t('discounts.less')} disabled={tier.percent <= 1} onClick={() => update(index, { percent: tier.percent - 1 })} className={`${buttonClass.secondary} size-11 px-0`}>
                    <Minus aria-hidden="true" className="size-4" strokeWidth={2} />
                  </button>
                  <output aria-live="polite" className="w-14 text-center font-display text-lg font-bold text-signal-ink tabular-nums">{formatPercent(tier.percent)}</output>
                  <button type="button" aria-label={t('discounts.more')} disabled={tier.percent >= MAX_PERCENT} onClick={() => update(index, { percent: tier.percent + 1 })} className={`${buttonClass.secondary} size-11 px-0`}>
                    <Plus aria-hidden="true" className="size-4" strokeWidth={2} />
                  </button>
                  <button type="button" aria-label={t('discounts.remove')} onClick={() => setTiers((current) => current.filter((_, i) => i !== index))} className={`${buttonClass.ghost} size-11 px-0 text-haze`}>
                    <Trash2 aria-hidden="true" className="size-4" strokeWidth={1.75} />
                  </button>
                </div>
              ) : (
                <span className="px-2 font-display text-lg font-bold text-signal-ink tabular-nums">{formatPercent(tier.percent)}</span>
              )}
            </li>
          ))}
        </ul>

        {owner && (
          <div className="mt-3 space-y-3">
            {tiers.length < MAX_TIERS && free.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const last = tiers.at(-1)
                  setTiers([...tiers, { minXp: free[0].xp, percent: Math.min(MAX_PERCENT, (last?.percent ?? 0) + 5) }].sort((a, b) => a.minXp - b.minXp))
                }}
                className={`${buttonClass.secondary} w-full`}
              >
                <Plus aria-hidden="true" className="size-4" strokeWidth={2} />
                {t('discounts.add')}
              </button>
            )}
            <ErrorText error={save.error} />
            {save.isSuccess && !changed && <p className="text-sm text-olive dark:text-ink-1">{t('discounts.saved')}</p>}
            <button
              type="button"
              disabled={!changed || save.isPending}
              onClick={() => save.mutate([...tiers].sort((a, b) => a.minXp - b.minXp), { onSuccess: (saved) => { setTiers(saved); fx.sparkle() } })}
              className={`${buttonClass.primary} w-full`}
            >
              {t('discounts.save')}
            </button>
          </div>
        )}
      </Panel>

      <p className="text-xs leading-relaxed text-haze">{t(owner ? 'discounts.howItWorks' : 'discounts.cashierNote')}</p>
    </div>
  )
}

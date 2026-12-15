import { Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useMe } from '../api/hooks'
import { formatNumber } from '../i18n/format'
import type { Place } from '../types'

/**
 * A secret place the player has not earned yet: how much XP opens it and how far they are. Its pin on the
 * map is only the middle of a circle; the place itself is somewhere inside.
 */
export function SecretLock({ place }: { place: Place }) {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const have = Math.min(me?.xp ?? 0, place.requiredXp)
  const progress = place.requiredXp > 0 ? have / place.requiredXp : 0
  const xp = (value: number) => t('common.xp', { value: formatNumber(value) })

  return (
    <div className="space-y-3 rounded-lg bg-pin-secret/10 p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-pin-secret text-snow">
          <Lock aria-hidden="true" className="size-5" strokeWidth={1.75} />
        </span>
        <div className="min-w-0">
          <p className="font-semibold text-basalt">{t('place.unlock', { xp: xp(place.requiredXp) })}</p>
          {place.areaRadiusM && (
            <p className="text-sm text-basalt/80">{t('place.secretArea', { km: formatNumber(Math.round(place.areaRadiusM / 100) / 10) })}</p>
          )}
        </div>
      </div>
      {me && place.requiredXp > 0 && (
        <div>
          <div
            role="progressbar"
            aria-label={t('place.secretProgress', { have: xp(have), need: xp(place.requiredXp) })}
            aria-valuemin={0}
            aria-valuemax={place.requiredXp}
            aria-valuenow={have}
            className="h-2 overflow-hidden rounded-full bg-paper"
          >
            <div className="h-full origin-left rounded-full bg-pin-secret transition-transform duration-700 ease-out rtl:origin-right" style={{ transform: `scaleX(${progress})` }} />
          </div>
          <p className="mt-1.5 text-xs text-haze tabular-nums">{t('place.secretProgress', { have: xp(have), need: xp(place.requiredXp) })}</p>
        </div>
      )}
    </div>
  )
}

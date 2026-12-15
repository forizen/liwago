import { CircleAlert, CloudOff, FileText, Hourglass, LoaderCircle, MapPinCheck, ShieldCheck, Sparkles } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { api } from '../api'
import { useCheckIn } from '../api/hooks'
import { formatDate, formatDistance, formatNumber } from '../i18n/format'
import { stampFrame, stampMotif } from '../lib/stampArt'
import { fx } from '../lib/haptics'
import { locateForCheckin } from '../lib/location'
import type { LocationError } from '../lib/location'
import { InkStamp } from '../pages/passport/InkStamp'
import type { CheckinPosition, CheckinResult, ConsentState, Place } from '../types'
import { LegalDialog } from './LegalDialog'
import { buttonClass } from './ui/button'

type Step =
  | { kind: 'idle' }
  | { kind: 'locating' }
  | { kind: 'sending' }
  | { kind: 'consent'; consent: ConsentState; position: CheckinPosition }
  | { kind: 'location-error'; error: LocationError }
  | { kind: 'done'; result: CheckinResult }

/**
 * "I'm here": a GPS check-in that gives a place its stamp. Businesses give theirs for a receipt,
 * so they never show this. The privacy consent is asked inline, the first time only.
 */
export function CheckinPanel({ place }: { place: Place }) {
  const { t } = useTranslation()
  const checkIn = useCheckIn()
  const [step, setStep] = useState<Step>({ kind: 'idle' })

  // A secret that opens by XP stays shut; one that opens by being there is checked in like any place.
  if (place.business || (place.isLocked && place.requiredXp > 0) || !place.stampId) return null

  if (place.visitedByMe && step.kind !== 'done') {
    return (
      <p className="flex items-center gap-2 rounded-md bg-dune px-3 py-2.5 text-sm font-semibold text-olive dark:text-ink-1">
        <MapPinCheck aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
        {t('checkin.visited')}
      </p>
    )
  }

  async function send(position: CheckinPosition) {
    setStep({ kind: 'sending' })
    const result = await checkIn.mutateAsync({ placeId: place.id, position }).catch(
      (): CheckinResult => ({ status: 'rejected', reason: 'other' }),
    )
    if (result.status === 'rejected' && result.reason === 'consent_required') {
      const consent = await api.getConsent().catch(() => null)
      if (consent) {
        setStep({ kind: 'consent', consent, position })
        return
      }
    }
    if (result.status === 'rejected') fx.land(0.4)
    setStep({ kind: 'done', result })
  }

  async function start() {
    fx.press()
    setStep({ kind: 'locating' })
    try {
      await send(await locateForCheckin())
    } catch (error) {
      fx.land(0.4)
      setStep({ kind: 'location-error', error: error as LocationError })
    }
  }

  const busy = step.kind === 'locating' || step.kind === 'sending'

  return (
    <div className="space-y-2" aria-live="polite">
      {step.kind === 'consent' ? (
        <ConsentForm
          consent={step.consent}
          onAccept={async () => {
            await api.giveConsent(step.consent.policyVersion)
            await send(step.position)
          }}
          onCancel={() => setStep({ kind: 'idle' })}
        />
      ) : step.kind === 'done' && step.result.status !== 'rejected' ? (
        <Outcome place={place} result={step.result} />
      ) : (
        <>
          <button type="button" onClick={start} disabled={busy} className={`${buttonClass.dark} w-full`}>
            {busy ? (
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin" strokeWidth={2} />
            ) : (
              <MapPinCheck aria-hidden="true" className="size-4" strokeWidth={2} />
            )}
            {t(step.kind === 'locating' ? 'checkin.locating' : step.kind === 'sending' ? 'checkin.sending' : 'checkin.button')}
            {!busy && place.xpReward ? (
              <span className="rounded-sm bg-signal px-1.5 py-0.5 text-xs font-bold text-night tabular-nums">
                {t('passport.xpReward', { xp: formatNumber(place.xpReward) })}
              </span>
            ) : null}
          </button>
          {step.kind === 'location-error' && <Problem>{t(`checkin.location.${step.error}`)}</Problem>}
          {step.kind === 'done' && step.result.status === 'rejected' && <Problem>{rejectText(step.result, t)}</Problem>}
          {step.kind === 'idle' && <p className="text-xs text-haze">{t('checkin.hint')}</p>}
        </>
      )}
    </div>
  )
}

function rejectText(result: Extract<CheckinResult, { status: 'rejected' }>, t: TFunction) {
  if (result.reason === 'too_far') {
    return result.distanceM !== undefined && result.radiusM !== undefined
      ? t('checkin.reject.too_far', { distance: formatDistance(result.distanceM / 1000), radius: formatDistance(result.radiusM / 1000) })
      : t('checkin.reject.too_far_plain')
  }
  return t(`checkin.reject.${result.reason}`)
}

function Problem({ children }: { children: string }) {
  return (
    <p className="flex gap-2 rounded-md border border-danger/30 bg-danger/5 p-3 text-sm text-basalt">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-danger" strokeWidth={2} />
      {children}
    </p>
  )
}

function ConsentForm({ consent, onAccept, onCancel }: { consent: ConsentState; onAccept: () => Promise<void>; onCancel: () => void }) {
  const { t } = useTranslation()
  const [ageConfirmed, setAgeConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [reading, setReading] = useState(false)
  const checkboxId = useId()

  return (
    <section className="space-y-3 rounded-md border border-line bg-chalk p-4">
      <h3 className="flex items-center gap-2 font-display font-semibold">
        <ShieldCheck aria-hidden="true" className="size-5 text-olive dark:text-ink-1" strokeWidth={1.75} />
        {t('consent.title')}
      </h3>
      <p className="text-sm leading-relaxed text-basalt/80">{t('consent.body')}</p>
      {/* The policy opens over the check-in: the place, the position and the ticked box stay as they are. */}
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setReading(true)}
        className="flex min-h-11 items-center gap-1.5 text-start text-xs font-semibold text-olive underline underline-offset-2 dark:text-ink-1"
      >
        <FileText aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
        {t('consent.version', { version: consent.policyVersion })}
      </button>
      {reading && <LegalDialog doc="privacy" onClose={() => setReading(false)} />}
      <label htmlFor={checkboxId} className="flex min-h-11 items-center gap-3 text-sm font-semibold">
        <input
          id={checkboxId}
          type="checkbox"
          checked={ageConfirmed}
          onChange={(event) => {
            fx.tick()
            setAgeConfirmed(event.target.checked)
          }}
          className="size-5 shrink-0 accent-olive"
        />
        {t('consent.age', { age: formatNumber(consent.minAge) })}
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCancel} className={buttonClass.secondary}>{t('consent.cancel')}</button>
        <button
          type="button"
          disabled={!ageConfirmed || saving}
          onClick={async () => {
            fx.press()
            setSaving(true)
            await onAccept().finally(() => setSaving(false))
          }}
          className={buttonClass.dark}
        >
          {t('consent.accept')}
        </button>
      </div>
    </section>
  )
}

/** Accepted: the stamp lands. Pending or saved offline: a calm note. */
function Outcome({ place, result }: { place: Place; result: Exclude<CheckinResult, { status: 'rejected' }> }) {
  const { t } = useTranslation()
  const reduceMotion = useReducedMotion()
  const accepted = result.status === 'accepted'

  useEffect(() => {
    if (!accepted) return
    const hit = setTimeout(fx.stamp, reduceMotion ? 0 : 300)
    const glitter = setTimeout(fx.sparkle, 700)
    return () => {
      clearTimeout(hit)
      clearTimeout(glitter)
    }
  }, [accepted, reduceMotion])

  if (result.status !== 'accepted') {
    const queued = result.status === 'queued'
    const Icon = queued ? CloudOff : Hourglass
    return (
      <p className="flex gap-2 rounded-md bg-dune p-3 text-sm text-basalt">
        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-olive dark:text-ink-1" strokeWidth={2} />
        {t(queued ? 'checkin.queued' : 'checkin.pending')}
      </p>
    )
  }

  return (
    <div className="flex items-center gap-4 rounded-md bg-dune p-3">
      <motion.div
        className="w-20 shrink-0"
        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 2.2, rotate: -20 }}
        animate={{ opacity: 1, scale: 1, rotate: 0 }}
        transition={reduceMotion ? { duration: 0.2 } : { delay: 0.15, type: 'spring', stiffness: 520, damping: 24 }}
      >
        <InkStamp name={place.name} date={formatDate(new Date())} motif={stampMotif(place)} frame={stampFrame(place.id)} collected seed={2} />
      </motion.div>
      <div>
        <p className="font-display font-semibold text-balance">{t('receipt.stampCollected', { place: place.name })}</p>
        <p className="mt-1 inline-flex items-center gap-1.5 font-display font-semibold text-signal-ink tabular-nums">
          <Sparkles aria-hidden="true" className="size-4" strokeWidth={2} />
          {t('passport.xpReward', { xp: formatNumber(result.earned.xp) })}
        </p>
        {result.earned.levelUp && <p className="mt-1 text-sm font-semibold">{t('checkin.levelUp')}</p>}
      </div>
    </div>
  )
}

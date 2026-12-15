import { CircleAlert, Hourglass, Sparkles } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useChallenges, usePlaces, useStamps } from '../../api/hooks'
import { buttonClass } from '../../components/ui/button'
import { formatDate, formatMoney, formatNumber } from '../../i18n/format'
import { stampFrame, stampMotif } from '../../lib/stampArt'
import { fx } from '../../lib/haptics'
import type { ReceiptSubmission } from '../../types'
import { InkStamp } from '../passport/InkStamp'

interface ReceiptResultProps {
  submission: ReceiptSubmission
  onAnother: () => void
}

export function ReceiptResult({ submission, onAnother }: ReceiptResultProps) {
  const { t } = useTranslation()

  if (submission.status === 'rejected') {
    return (
      <div className="space-y-6 pt-4">
        <div className="flex gap-3 rounded-lg border border-danger/30 bg-danger/5 p-4">
          <CircleAlert aria-hidden="true" className="size-6 shrink-0 text-danger" strokeWidth={1.75} />
          <div>
            <h1 className="font-semibold text-danger">{t('receipt.rejectedTitle')}</h1>
            <p className="mt-1 text-sm text-basalt/80">{t(`receipt.reject.${submission.rejectReason ?? 'other'}`)}</p>
          </div>
        </div>
        <button type="button" onClick={onAnother} className={`${buttonClass.primary} w-full`}>
          {t('receipt.tryAgain')}
        </button>
      </div>
    )
  }

  if (submission.status === 'pending') {
    return (
      <div className="space-y-6 pt-4">
        <div className="flex gap-3 rounded-lg border border-dune-deep bg-dune p-4">
          <Hourglass aria-hidden="true" className="size-6 shrink-0 text-olive" strokeWidth={1.75} />
          <div>
            <h1 className="font-semibold">{t('receipt.pendingTitle')}</h1>
            <p className="mt-1 text-sm text-basalt/80">{t(submission.pendingReason ? `receipt.pending.${submission.pendingReason}` : 'receipt.pendingBody')}</p>
          </div>
        </div>
        {submission.parsed && <ThermalReceipt submission={submission} />}
        <button type="button" onClick={onAnother} className={`${buttonClass.secondary} w-full`}>
          {t('receipt.another')}
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-6 pt-2">
      <StampMoment submission={submission} />
      {submission.parsed && <ThermalReceipt submission={submission} />}
      <div className="grid gap-2">
        <Link to="/profile" className={buttonClass.primary}>{t('receipt.openPassport')}</Link>
        <button type="button" onClick={onAnother} className={buttonClass.secondary}>{t('receipt.another')}</button>
      </div>
    </div>
  )
}

/** The one loud moment of the app: the stamp lands in the passport. */
function StampMoment({ submission }: { submission: ReceiptSubmission }) {
  const { t } = useTranslation()
  const reduceMotion = useReducedMotion()
  const { data: stamps = [] } = useStamps()
  const { data: places = [] } = usePlaces()
  const { data: challenges = [] } = useChallenges()

  const earned = submission.earned
  const stamp = stamps.find((item) => item.id === earned?.stampId)
  const stampPlace = places.find((place) => place.id === stamp?.placeId)
  const progressed = challenges.filter((challenge) => earned?.challengeIds.includes(challenge.id))
  const impactDelay = reduceMotion ? 0 : 0.35
  const hasStamp = Boolean(stamp)

  // The stamp hits the page: felt at the same moment the panel takes the hit, then XP glitters.
  useEffect(() => {
    if (!hasStamp) return
    const hit = setTimeout(fx.stamp, impactDelay * 1000 + 40)
    const glitter = setTimeout(fx.sparkle, 750)
    return () => {
      clearTimeout(hit)
      clearTimeout(glitter)
    }
  }, [hasStamp, impactDelay])

  return (
    <motion.section
      aria-live="polite"
      className="overflow-hidden rounded-lg bg-dune px-5 pt-6 pb-5 text-center"
      // The page takes the hit when the stamp lands.
      animate={reduceMotion ? undefined : { y: [0, 0, 4, -1, 0] }}
      transition={{ duration: 0.5, times: [0, impactDelay / 0.5 - 0.01, impactDelay / 0.5 + 0.12, 0.85, 1] }}
    >
      {stamp && (
        <motion.div
          className="mx-auto w-36"
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 2.4, rotate: -24 }}
          animate={{ opacity: 1, scale: 1, rotate: 0 }}
          transition={reduceMotion ? { duration: 0.2 } : { delay: impactDelay - 0.15, type: 'spring', stiffness: 520, damping: 24, mass: 0.9 }}
        >
          <InkStamp name={stamp.name} date={formatDate(submission.submittedAt)} motif={stampMotif(stampPlace)} frame={stampFrame(stamp.placeId)} collected seed={1} />
        </motion.div>
      )}

      <motion.div
        initial={{ opacity: 0, y: reduceMotion ? 0 : 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: reduceMotion ? 0 : 0.7, duration: 0.3 }}
      >
        <h1 className="mt-4 font-display text-xl font-bold text-balance">
          {stamp ? t('receipt.stampCollected', { place: stamp.name }) : t('receipt.accepted')}
        </h1>
        {earned && (
          <p className="mt-2 inline-flex items-center gap-1.5 font-display text-lg font-semibold text-signal-ink tabular-nums">
            <Sparkles aria-hidden="true" className="size-4" strokeWidth={2} />
            {t('passport.xpReward', { xp: formatNumber(earned.xp) })}
          </p>
        )}
        {progressed.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm text-basalt/80">
            {progressed.map((challenge) => (
              <li key={challenge.id}>
                {t('receipt.challengeProgress', {
                  title: challenge.title,
                  progress: formatNumber(challenge.progress),
                  target: formatNumber(challenge.target),
                })}
              </li>
            ))}
          </ul>
        )}
      </motion.div>
    </motion.section>
  )
}

/** What the AI read from the photo, shown as the receipt it came from. */
function ThermalReceipt({ submission }: { submission: ReceiptSubmission }) {
  const { t } = useTranslation()
  const parsed = submission.parsed!

  return (
    <section aria-labelledby="receipt-merchant" className="mx-auto max-w-sm">
      <div
        className="bg-paper px-5 pt-5 pb-7 shadow-float"
        style={{
          // Torn bottom edge.
          mask: 'conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / 14px 100%',
        }}
      >
        <p className="text-xs text-haze">{t('receipt.readFromPhoto')}</p>
        <h2 id="receipt-merchant" className="mt-1 font-semibold">{parsed.merchantName}</h2>
        <p className="text-sm text-haze tabular-nums">{formatDate(parsed.date)}</p>

        <ul className="mt-4 space-y-2 border-t border-dashed border-line pt-4 text-sm">
          {parsed.items.map((item, index) => (
            <li key={index} className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1">
                {item.name}
                {item.quantity > 1 && <span className="text-haze tabular-nums"> ×{formatNumber(item.quantity)}</span>}
              </span>
              <span className="tabular-nums">{formatMoney(item.total)}</span>
            </li>
          ))}
        </ul>

        <div className="mt-4 flex items-baseline justify-between border-t border-dashed border-line pt-4">
          <span className="font-semibold">{t('receipt.total')}</span>
          <span className="font-display text-lg font-bold tabular-nums">{formatMoney(parsed.total)}</span>
        </div>
      </div>
    </section>
  )
}

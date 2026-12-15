import { CalendarClock, Check, ChevronDown, ChevronRight, QrCode } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { useChallenges, useClaimReward, useMe, usePlaces, useRewards, useStamps } from '../../api/hooks'
import { buttonClass } from '../../components/ui/button'
import { fx } from '../../lib/haptics'
import { AnimatedNumber } from '../../components/ui/AnimatedNumber'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { Reveal } from '../../components/ui/Reveal'
import { formatNumber } from '../../i18n/format'
import type { Challenge, Reward } from '../../types'
import { StampRow } from './StampTiles'
import { sortStamps } from './sortStamps'
import { Sticker } from './Sticker'

/** The passport: stamps, challenges, rewards. In the profile it is shown inline, without its own cover. */
export function PassportPage({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const { data: stamps = [], isPending: stampsPending } = useStamps()
  const { data: places = [] } = usePlaces()
  const { data: challenges = [] } = useChallenges()
  const { data: rewards = [] } = useRewards()

  const placeById = new Map(places.map((place) => [place.id, place]))
  // One row, collected first: the whole collection is a tap away (/stamps).
  const { owned, missing } = sortStamps(stamps)
  // What you can act on comes first: a reward to claim, then the ones in hand, then the rest.
  const orderedRewards = [...rewards].sort((a, b) => rewardOrder[a.state] - rewardOrder[b.state])
  // Challenges you are closest to finishing first, finished ones last. In the profile only the first few
  // show, so the page doesn't turn into one long list.
  const orderedChallenges = [...challenges].sort((a, b) =>
    Number(a.completed) - Number(b.completed) || b.progress / Math.max(1, b.target) - a.progress / Math.max(1, a.target))
  const [allChallenges, setAllChallenges] = useState(false)
  const foldable = embedded && orderedChallenges.length > FOLDED_CHALLENGES
  const shownChallenges = foldable && !allChallenges ? orderedChallenges.slice(0, FOLDED_CHALLENGES) : orderedChallenges

  return (
    <div className="space-y-8">
      {!embedded && <section aria-labelledby="passport-cover" className="relative overflow-hidden rounded-lg bg-olive p-5 text-snow">
        <ContourLines />
        <div className="relative">
          <p className="text-sm text-snow/70">{me?.name ?? t('common.pendingValue')}</p>
          <h1 id="passport-cover" className="mt-1 font-display text-2xl font-bold">
            {me?.level.name ?? t('common.pendingValue')}
          </h1>
          {me && (
            <div className="mt-6 space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-display text-3xl font-bold tabular-nums">
                  <AnimatedNumber value={me.xp} from={0} duration={1.2} />
                  <span className="ms-1.5 text-base font-semibold text-snow/70">{t('common.xpUnit')}</span>
                </p>
                {me.level.nextLevelXp && (
                  <p className="text-sm text-snow/70">
                    {t('passport.toNextLevel', { xp: formatNumber(me.level.nextLevelXp - me.xp) })}
                  </p>
                )}
              </div>
              <ProgressBar
                tone="onDark"
                label={t('passport.levelProgress')}
                value={me.xp - me.level.minXp}
                max={(me.level.nextLevelXp ?? me.xp) - me.level.minXp}
              />
            </div>
          )}
        </div>
      </section>}

      <section aria-labelledby="stamps-title">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="stamps-title" className="font-display text-lg font-semibold">{t('passport.stamps')}</h2>
          {!stampsPending && stamps.length > 0 && (
            <Link to="/stamps" className="-me-2 inline-flex min-h-11 items-center gap-0.5 px-2 text-sm text-haze tabular-nums">
              {t('passport.collected', { count: owned.length, total: stamps.length })}
              <ChevronRight aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
            </Link>
          )}
        </div>
        <StampRow stamps={[...owned, ...missing]} placeById={placeById} to="/stamps" label={t('passport.stamps')} />
      </section>

      <section aria-labelledby="challenges-title">
        <SectionHeader
          id="challenges-title"
          title={t('passport.challenges')}
          aside={challenges.length ? t('passport.collected', { count: challenges.filter((challenge) => challenge.completed).length, total: challenges.length }) : undefined}
        />
        <ul id="challenge-list" className="divide-y divide-line rounded-lg border border-line bg-paper">
          {shownChallenges.map((challenge) => (
            <ChallengeRow key={challenge.id} challenge={challenge} />
          ))}
        </ul>
        {foldable && (
          <button
            type="button"
            aria-expanded={allChallenges}
            aria-controls="challenge-list"
            onClick={() => setAllChallenges(!allChallenges)}
            className={`${buttonClass.ghost} mt-2 min-h-11 w-full`}
          >
            {allChallenges ? t('passport.showFewer') : t('passport.showAllChallenges', { count: challenges.length })}
            <ChevronDown aria-hidden="true" className={`size-4 transition-transform ${allChallenges ? 'rotate-180' : ''}`} strokeWidth={2} />
          </button>
        )}
      </section>

      <section aria-labelledby="rewards-title">
        <SectionHeader id="rewards-title" title={t('passport.rewards')} />
        <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3">
          {orderedRewards.map((reward, index) => (
            <RewardTile key={reward.id} reward={reward} seed={index} />
          ))}
        </ul>
      </section>
    </div>
  )
}

const FOLDED_CHALLENGES = 3

const rewardOrder: Record<Reward['state'], number> = { available: 0, claimed: 1, locked: 2, redeemed: 3 }

function SectionHeader({ id, title, aside }: { id: string; title: string; aside?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 id={id} className="font-display text-lg font-semibold">{title}</h2>
      {aside && <p className="text-sm text-haze tabular-nums">{aside}</p>}
    </div>
  )
}

function ChallengeRow({ challenge }: { challenge: Challenge }) {
  const { t } = useTranslation()
  return (
    <li className="flex gap-3 p-4">
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <h3 dir="auto" className="font-semibold">{challenge.title}</h3>
          <span className={`shrink-0 text-sm font-semibold tabular-nums ${challenge.completed ? 'text-haze' : 'text-signal-ink'}`}>
            {t('passport.xpReward', { xp: formatNumber(challenge.xpReward) })}
          </span>
        </div>
        <p dir="auto" className="mt-0.5 text-sm text-haze">{challenge.description}</p>
        {challenge.completed ? (
          <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-olive">
            <Check aria-hidden="true" className="size-4" strokeWidth={2} />
            {t('passport.completed')}
          </p>
        ) : (
          <div className="mt-2.5 flex items-center gap-3">
            <ProgressBar label={challenge.title} value={challenge.progress} max={challenge.target} />
            <span className="shrink-0 text-xs text-haze tabular-nums">
              {formatNumber(challenge.progress)}/{formatNumber(challenge.target)}
            </span>
          </div>
        )}
      </div>
    </li>
  )
}

function RewardTile({ reward, seed }: { reward: Reward; seed: number }) {
  const { t } = useTranslation()
  const claim = useClaimReward()
  const status =
    reward.state === 'claimed'
      ? { text: t(reward.kind === 'offer' && !reward.offSeasonOnly ? 'passport.claimedCoupon' : 'passport.claimed'), className: 'text-olive font-semibold dark:text-ink-1' }
      : reward.state === 'redeemed'
        ? { text: t('passport.redeemed'), className: 'text-haze' }
        : reward.state === 'available'
          ? null
          : { text: reward.unlockCondition, className: 'text-haze' }

  return (
    <Reveal as="li" index={seed % 2} className="flex flex-col gap-3">
      <Sticker reward={reward} seed={seed} />
      <div>
        <h3 dir="auto" className="text-sm font-semibold leading-snug">{reward.title}</h3>
        {status && <p dir="auto" className={`mt-0.5 text-xs ${status.className}`}>{status.text}</p>}
        {reward.state === 'available' && (
          <button
            type="button"
            disabled={claim.isPending}
            onClick={() => {
              fx.press()
              claim.mutate(reward.id, {
                onSuccess: (result) => {
                  if (result.ok) {
                    fx.sparkle()
                    toast(t(reward.kind === 'offer' ? 'passport.claimedCouponToast' : 'passport.claimedToast', { title: reward.title }))
                  } else {
                    toast.error(t(`passport.claimError.${result.code}`, { defaultValue: t('passport.claimError.other') }))
                  }
                },
                onError: () => toast.error(t('passport.claimError.other')),
              })
            }}
            className={`${buttonClass.primary} mt-2 min-h-9 w-full px-3`}
          >
            {t('passport.claim')}
          </button>
        )}
        {reward.state === 'claimed' && reward.kind === 'offer' && (
          <Link to="/card" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-signal-ink underline-offset-4 hover:underline">
            <QrCode aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
            {t('passport.showQr')}
          </Link>
        )}
        {reward.offSeasonOnly && (
          <p className="mt-1 flex items-center gap-1 text-xs text-olive">
            <CalendarClock aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
            {t('place.offSeason')}
          </p>
        )}
      </div>
    </Reveal>
  )
}

/** Topographic contour lines — the expedition-map texture of the passport cover. */
function ContourLines() {
  return (
    <svg aria-hidden="true" viewBox="0 0 400 200" preserveAspectRatio="xMaxYMid slice" className="absolute inset-0 size-full text-snow/10">
      <g fill="none" stroke="currentColor" strokeWidth="1.2">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <path key={i} pathLength={1} className="drawable animate-draw" style={{ animationDelay: `${i * 70}ms` }} d={`M ${180 + i * 6} ${-20 + i * 4} C ${260 + i * 14} ${30 + i * 10}, ${200 + i * 18} ${120 + i * 6}, ${300 + i * 16} ${220}`} />
        ))}
        {[0, 1, 2, 3].map((i) => (
          <ellipse key={`e${i}`} pathLength={1} className="drawable animate-draw" style={{ animationDelay: `${300 + i * 90}ms` }} cx="360" cy="40" rx={20 + i * 16} ry={12 + i * 10} />
        ))}
      </g>
    </svg>
  )
}

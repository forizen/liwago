import { ArrowLeft, CircleAlert, UserMinus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import { usePlaces } from '../../api/hooks'
import { useFriendPassport, useRemoveFriend } from '../../api/socialHooks'
import { Avatar } from '../../components/Avatar'
import { buttonClass } from '../../components/ui/button'
import { formatNumber } from '../../i18n/format'
import type { Stamp } from '../../types'
import { StampRow } from '../passport/StampTiles'

/** A friend's passport: who they are, how far they got, the stamps they collected (never when). */
export function FriendPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams<'id'>()
  const { data: friend, isPending, isError } = useFriendPassport(id)
  const { data: places = [] } = usePlaces()
  const remove = useRemoveFriend()
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const placeById = useMemo(() => new Map(places.map((place) => [place.id, place])), [places])
  const stamps: Stamp[] = useMemo(() => (friend?.stampPlaceIds ?? []).flatMap((placeId) => {
    const place = placeById.get(placeId)
    // "collectedAt" only marks the stamp as theirs: the date itself is private.
    return place ? [{ id: placeId, name: place.name, imageUrl: '', placeId, collectedAt: '1970-01-01T00:00:00Z' }] : []
  }), [friend, placeById])

  const back = (
    <Link to="/profile#friends" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-olive dark:text-ink-1">
      <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
      {t('friends.back')}
    </Link>
  )

  if (isPending) {
    return (
      <div aria-busy="true" className="space-y-4">
        {back}
        <div className="h-24 animate-pulse rounded-lg bg-dune/60" />
      </div>
    )
  }
  if (isError) {
    return (
      <div className="space-y-4">
        {back}
        <p className="flex gap-2 rounded-md border border-danger/30 bg-danger/5 p-4 text-sm">
          <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-danger" strokeWidth={1.75} />
          {t('friends.notFriend')}
        </p>
      </div>
    )
  }

  return (
    <article className="space-y-6">
      {back}
      <header className="flex items-center gap-4">
        <Avatar id={friend.id} name={friend.name} url={friend.avatarUrl} className="size-[4.5rem] text-3xl" />
        <div className="min-w-0">
          <h1 dir="auto" className="line-clamp-2 font-display text-xl leading-tight font-bold text-balance [overflow-wrap:break-word]">{friend.name}</h1>
          <p className="mt-1 text-sm font-semibold text-olive dark:text-ink-1">{t('friends.level', { level: formatNumber(friend.level) })}</p>
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-2">
        <div className="flex flex-col-reverse rounded-lg bg-dune/60 px-3 py-2.5">
          <dt className="mt-1 text-xs text-haze">{t('friends.xpThisSeason')}</dt>
          <dd className="font-display text-xl leading-none font-bold tabular-nums">{formatNumber(friend.xp)}</dd>
        </div>
        <div className="flex flex-col-reverse rounded-lg bg-dune/60 px-3 py-2.5">
          <dt className="mt-1 text-xs text-haze">{t('profile.placesVisited')}</dt>
          <dd className="font-display text-xl leading-none font-bold tabular-nums">{formatNumber(friend.placesVisited)}</dd>
        </div>
      </dl>

      <section aria-labelledby="friend-stamps">
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h2 id="friend-stamps" className="font-display text-lg font-semibold">{t('passport.stamps')}</h2>
          <span className="text-sm text-haze tabular-nums">{t('passport.collected', { count: stamps.length, total: formatNumber(places.length), value: formatNumber(stamps.length) })}</span>
        </div>
        {stamps.length === 0 ? (
          <p className="rounded-lg bg-dune p-4 text-sm text-basalt/80">{t('friends.noStamps')}</p>
        ) : (
          <StampRow stamps={stamps} placeById={placeById} label={t('passport.stamps')} />
        )}
      </section>

      <div className="border-t border-line pt-4">
        {confirming ? (
          <div className="space-y-3 rounded-lg bg-dune p-4 text-sm">
            <p>{t('friends.removeConfirm', { name: friend.name })}</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirming(false)} className={buttonClass.ghost}>{t('common.cancel')}</button>
              <button
                type="button"
                disabled={remove.isPending}
                onClick={() => remove.mutate(friend.id, { onSuccess: () => navigate('/profile#friends', { replace: true }) })}
                className={`${buttonClass.secondary} text-danger`}
              >
                {t('friends.remove')}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className={`${buttonClass.ghost} text-haze`}>
            <UserMinus aria-hidden="true" className="size-4" strokeWidth={1.75} />
            {t('friends.remove')}
          </button>
        )}
      </div>
    </article>
  )
}

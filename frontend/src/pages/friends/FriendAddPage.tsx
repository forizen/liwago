import { ArrowLeft, UserPlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useMe } from '../../api/hooks'
import { EnterCode } from './FriendsSection'

/** Opened from a friend's link or QR (/friends/add?code=…): the code is filled in, one tap sends it. */
export function FriendAddPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const { data: me } = useMe()
  const navigate = useNavigate()
  const code = params.get('code') ?? ''

  return (
    <div className="space-y-5">
      <Link to="/profile" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-olive dark:text-ink-1">
        <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
        {t('friends.back')}
      </Link>
      <header className="flex items-center gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-signal text-night">
          <UserPlus aria-hidden="true" className="size-6" strokeWidth={1.75} />
        </span>
        <div>
          <h1 className="font-display text-xl font-bold">{t('friends.addTitle')}</h1>
          <p className="text-sm text-basalt/80">{t('friends.addFromLink')}</p>
        </div>
      </header>
      {me && !me.verified ? (
        <p className="rounded-lg bg-dune p-4 text-sm text-basalt/80">{t('friends.signIn')}</p>
      ) : (
        <EnterCode initial={code} onDone={() => navigate('/profile#friends', { replace: true })} />
      )}
    </div>
  )
}

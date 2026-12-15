import { Check, ChevronRight, Copy, RefreshCw, Share2, UserPlus, Users, X } from 'lucide-react'
import { useId, useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { useMe } from '../../api/hooks'
import {
  problemText, useAnswerFriend, useFriendCode, useFriendRequests, useFriends, useRegenerateFriendCode, useSendFriendRequest,
  useWithdrawFriendRequest,
} from '../../api/socialHooks'
import { Avatar } from '../../components/Avatar'
import { QrCode } from '../../components/QrCode'
import { Sheet } from '../../components/ui/Sheet'
import { buttonClass } from '../../components/ui/button'
import { formatNumber } from '../../i18n/format'
import { fx } from '../../lib/haptics'
import type { Friend } from '../../types'

/**
 * Friends, in the profile: requests waiting for an answer, then everyone (you included) ranked by XP this
 * season, a small race of your own. People are added only by their code: there is no search by name.
 */
export function FriendsSection() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const verified = me?.verified ?? false
  const friends = useFriends(verified)
  const requests = useFriendRequests(verified)
  const [adding, setAdding] = useState(false)
  const incoming = requests.data?.incoming ?? []
  const outgoing = requests.data?.outgoing ?? []
  const list = friends.data ?? []

  return (
    <section id="friends" aria-labelledby="friends-title" className="scroll-mt-20">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 id="friends-title" className="font-display text-lg font-semibold">
          {t('friends.title')}
          {list.length > 0 && <span className="ms-2 text-base font-normal text-haze tabular-nums">{formatNumber(list.length)}</span>}
        </h2>
        {verified && (
          <button type="button" onClick={() => setAdding(true)} className={`${buttonClass.secondary} min-h-10 px-3`}>
            <UserPlus aria-hidden="true" className="size-4" strokeWidth={1.75} />
            {t('friends.add')}
          </button>
        )}
      </div>

      {!me ? (
        <div aria-busy="true" className="h-20 animate-pulse rounded-lg bg-dune/60" />
      ) : !verified ? (
        <p className="flex items-start gap-3 rounded-lg bg-dune p-4 text-sm text-basalt/80">
          <Users aria-hidden="true" className="size-5 shrink-0 text-olive dark:text-ink-1" strokeWidth={1.75} />
          {t('friends.signIn')}
        </p>
      ) : (
        <div className="space-y-3">
          {incoming.length > 0 && <IncomingRequests people={incoming} />}

          {friends.isPending ? (
            <div aria-busy="true" className="h-20 animate-pulse rounded-lg bg-dune/60" />
          ) : list.length === 0 ? (
            <div className="space-y-3 rounded-lg bg-dune p-4">
              <p className="text-sm text-basalt/80">{t('friends.empty')}</p>
              <button type="button" onClick={() => setAdding(true)} className={`${buttonClass.dark} w-full`}>
                <UserPlus aria-hidden="true" className="size-4" strokeWidth={1.75} />
                {t('friends.addFirst')}
              </button>
            </div>
          ) : (
            <Leaderboard me={{ id: me.id, name: me.name, avatarUrl: me.avatarUrl, xp: me.xp, level: Number(me.level.name.match(/\d+/)?.[0] ?? 0) }} friends={list} />
          )}

          {outgoing.length > 0 && <OutgoingRequests people={outgoing} />}
        </div>
      )}

      {adding && <AddFriendSheet onClose={() => setAdding(false)} />}
    </section>
  )
}

function IncomingRequests({ people }: { people: Friend[] }) {
  const { t } = useTranslation()
  const answer = useAnswerFriend()
  return (
    <div className="rounded-lg border border-signal/40 bg-signal/5 p-3">
      <h3 className="mb-1 text-sm font-semibold text-signal-ink">{t('friends.incoming')}</h3>
      <ul className="divide-y divide-line">
        {people.map((person) => (
          <li key={person.id} className="flex items-center gap-3 py-2">
            <Avatar id={person.id} name={person.name} url={person.avatarUrl} />
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block truncate font-semibold">{person.name}</span>
              <span className="block text-xs text-haze tabular-nums">{t('friends.levelXp', { level: formatNumber(person.level), xp: formatNumber(person.xp) })}</span>
            </span>
            <button
              type="button"
              aria-label={t('friends.decline', { name: person.name })}
              disabled={answer.isPending}
              onClick={() => answer.mutate({ id: person.id, accept: false })}
              className="grid size-10 place-items-center rounded-full border border-line bg-paper text-haze transition-colors hover:text-basalt"
            >
              <X aria-hidden="true" className="size-4" strokeWidth={2} />
            </button>
            <button
              type="button"
              disabled={answer.isPending}
              onClick={() => {
                fx.sparkle()
                answer.mutate({ id: person.id, accept: true })
              }}
              className={`${buttonClass.dark} min-h-10 px-3`}
            >
              <Check aria-hidden="true" className="size-4" strokeWidth={2} />
              {t('friends.accept')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Everyone by XP, you highlighted in your place. */
function Leaderboard({ me, friends }: { me: { id: string; name: string; avatarUrl?: string; xp: number; level: number }; friends: Friend[] }) {
  const { t } = useTranslation()
  const rows = [...friends.map((friend) => ({ ...friend, isMe: false })), { ...me, placesVisited: 0, isMe: true }]
    .sort((a, b) => b.xp - a.xp)
  return (
    <ol className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
      {rows.map((row, index) => {
        const body = (
          <>
            <span className={`w-6 shrink-0 text-center font-display text-sm font-bold tabular-nums ${index === 0 ? 'text-signal-ink' : 'text-haze'}`}>
              {formatNumber(index + 1)}
            </span>
            <Avatar id={row.id} name={row.name} url={row.avatarUrl} />
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block truncate font-semibold">{row.isMe ? t('friends.you') : row.name}</span>
              <span className="block text-xs text-haze">{t('friends.level', { level: formatNumber(row.level) })}</span>
            </span>
            <span className="shrink-0 font-display text-sm font-bold tabular-nums">{t('common.xp', { value: formatNumber(row.xp) })}</span>
            {!row.isMe && <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-haze rtl:-scale-x-100" strokeWidth={1.75} />}
          </>
        )
        return (
          <li key={row.id} className="stagger animate-rise" style={{ '--i': Math.min(index, 6) } as CSSProperties}>
            {row.isMe ? (
              <div aria-current="true" className="flex items-center gap-3 bg-dune/50 px-3 py-2.5">{body}</div>
            ) : (
              <Link to={`/friends/${row.id}`} className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-chalk">{body}</Link>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function OutgoingRequests({ people }: { people: Friend[] }) {
  const { t } = useTranslation()
  const withdraw = useWithdrawFriendRequest()
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold text-haze">{t('friends.outgoing')}</h3>
      <ul className="flex flex-wrap gap-2">
        {people.map((person) => (
          <li key={person.id} className="flex items-center gap-2 rounded-full border border-line bg-paper py-1 ps-1 pe-1">
            <Avatar id={person.id} name={person.name} url={person.avatarUrl} className="size-7 text-xs" />
            <span dir="auto" className="max-w-32 truncate text-sm font-semibold">{person.name}</span>
            <button
              type="button"
              aria-label={t('friends.withdraw', { name: person.name })}
              disabled={withdraw.isPending}
              onClick={() => withdraw.mutate(person.id)}
              className="grid size-7 place-items-center rounded-full text-haze transition-colors hover:bg-dune hover:text-basalt"
            >
              <X aria-hidden="true" className="size-3.5" strokeWidth={2} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Both ways in one sheet: show your code (or its QR) to a friend, or type theirs. */
function AddFriendSheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <Sheet title={t('friends.addTitle')} onClose={onClose}>
      <div className="space-y-6 overflow-y-auto pb-4">
        <EnterCode onDone={onClose} />
        <MyCode />
      </div>
    </Sheet>
  )
}

export function EnterCode({ initial = '', onDone }: { initial?: string; onDone?: () => void }) {
  const { t } = useTranslation()
  const [code, setCode] = useState(initial)
  const send = useSendFriendRequest()
  const inputId = useId()
  const errorId = useId()

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!code.trim()) return
    send.mutate(code.trim(), {
      onSuccess: ({ status, friend }) => {
        fx.sparkle()
        toast.success(t(status === 'accepted' ? 'friends.nowFriends' : 'friends.requestSent', { name: friend.name }))
        onDone?.()
      },
    })
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <label htmlFor={inputId} className="block text-sm font-semibold">{t('friends.enterCode')}</label>
      <div className="flex gap-2">
        <input
          id={inputId}
          dir="ltr"
          value={code}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder="LIWA-XXXXXX"
          aria-invalid={send.isError}
          aria-describedby={send.isError ? errorId : undefined}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
          className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-chalk px-3 font-display text-base tracking-wider text-basalt uppercase placeholder:text-haze focus:border-olive focus:outline-none"
        />
        <button type="submit" disabled={!code.trim() || send.isPending} className={buttonClass.dark}>{t('friends.send')}</button>
      </div>
      {send.isError && <p id={errorId} role="alert" className="text-sm text-danger">{problemText(send.error)}</p>}
    </form>
  )
}

function MyCode() {
  const { t } = useTranslation()
  const { data: code, isPending, isError } = useFriendCode(true)
  const regenerate = useRegenerateFriendCode()
  const [confirming, setConfirming] = useState(false)

  if (isPending) return <div aria-busy="true" className="h-48 animate-pulse rounded-lg bg-dune/60" />
  if (isError) return <p className="text-sm text-danger">{t('friends.codeError')}</p>

  async function share() {
    if (!code) return
    const text = t('friends.shareText', { code: code.code })
    if (navigator.share) {
      await navigator.share({ title: t('friends.addTitle'), text, url: code.shareUrl }).catch(() => undefined)
      return
    }
    await copy(code.shareUrl)
  }

  async function copy(value: string) {
    await navigator.clipboard.writeText(value)
    fx.tick()
    toast.success(t('friends.copied'))
  }

  return (
    <div className="space-y-3 rounded-lg bg-dune p-4">
      <p className="text-sm font-semibold">{t('friends.yourCode')}</p>
      <div className="flex items-center gap-4">
        <div className="w-28 shrink-0 overflow-hidden rounded-md bg-snow p-1">
          <QrCode value={code.shareUrl} label={t('friends.qrLabel')} className="w-full" />
        </div>
        <div className="min-w-0 space-y-2">
          <p dir="ltr" className="font-display text-xl font-bold tracking-wider text-basalt select-all">{code.code}</p>
          <p className="text-xs text-haze">{t('friends.codeHint')}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => void share()} className={buttonClass.primary}>
          <Share2 aria-hidden="true" className="size-4" strokeWidth={1.75} />
          {t('friends.share')}
        </button>
        <button type="button" onClick={() => void copy(code.code)} className={buttonClass.secondary}>
          <Copy aria-hidden="true" className="size-4" strokeWidth={1.75} />
          {t('friends.copy')}
        </button>
      </div>
      {confirming ? (
        <div className="space-y-2 rounded-md bg-paper p-3 text-sm">
          <p>{t('friends.regenerateWarning')}</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirming(false)} className={`${buttonClass.ghost} min-h-10`}>{t('common.cancel')}</button>
            <button
              type="button"
              disabled={regenerate.isPending}
              onClick={() => regenerate.mutate(undefined, { onSuccess: () => setConfirming(false) })}
              className={`${buttonClass.dark} min-h-10`}
            >
              {t('friends.regenerate')}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-haze hover:text-basalt">
          <RefreshCw aria-hidden="true" className="size-3.5" strokeWidth={2} />
          {t('friends.regenerate')}
        </button>
      )}
    </div>
  )
}

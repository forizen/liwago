import { Bell, BookMarked, Camera, EyeOff, Gift, MapPinCheck, MapPinX, MessageSquare, ReceiptText, Route, Sparkles, Star, Ticket, UserCheck, UserPlus } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useMarkNotificationsRead, useNotifications, useUnreadCount } from '../api/hooks'
import { formatNumber, formatRelativeTime } from '../i18n/format'
import { isNegativeNotification, notificationHeadline as headline } from './notificationText'
import { fx } from '../lib/haptics'
import type { AppNotification, NotificationKind } from '../types'
import { Sheet } from './ui/Sheet'
import { buttonClass } from './ui/button'

/** Bell in the header: news from moderators and other players, with an unread badge. */
export function NotificationsButton({ floating = false }: { floating?: boolean }) {
  const { t } = useTranslation()
  const { data: unread = 0 } = useUnreadCount()
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        aria-label={unread > 0 ? t('notifications.openUnread', { count: unread }) : t('notifications.open')}
        onClick={() => {
          fx.press()
          setOpen(true)
        }}
        className={`relative grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-basalt transition-[background-color,transform] duration-150 ease-out active:scale-[0.94] ${
          floating ? 'border border-line bg-paper shadow-float hover:bg-dune' : 'hover:bg-dune/60'
        }`}
      >
        <Bell aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute end-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-signal px-1 font-display text-[10px] leading-none font-bold text-night tabular-nums ring-2 ring-chalk"
          >
            {unread > 9 ? '9+' : formatNumber(unread)}
          </span>
        )}
      </button>
      {open && <NotificationsSheet onClose={() => setOpen(false)} />}
    </>
  )
}

function NotificationsSheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const { data, isPending, isError, fetchNextPage, hasNextPage, isFetchingNextPage } = useNotifications()
  const markRead = useMarkNotificationsRead()
  const items = data?.pages.flatMap((page) => page.items) ?? []

  // What was new when the sheet opened stays highlighted while it is open, even after it is marked read.
  const freshIds = useRef<Set<string> | null>(null)
  if (freshIds.current === null && data) freshIds.current = new Set(items.filter((item) => !item.read).map((item) => item.id))

  const hasUnread = items.some((item) => !item.read)
  const { mutate } = markRead
  useEffect(() => {
    // Opening the list counts as reading it.
    if (hasUnread) mutate('all')
  }, [hasUnread, mutate])

  return (
    <Sheet title={t('notifications.title')} onClose={onClose}>
      {isPending ? (
        <ul className="space-y-2 pb-2" aria-hidden="true">
          {[0, 1, 2].map((index) => <li key={index} className="h-16 animate-pulse rounded-md bg-dune" />)}
        </ul>
      ) : isError ? (
        <p className="pb-4 text-sm text-basalt/80">{t('notifications.error')}</p>
      ) : items.length === 0 ? (
        <p className="flex items-center gap-3 pb-4 text-sm text-basalt/80">
          <Bell aria-hidden="true" className="size-5 shrink-0 text-haze" strokeWidth={1.75} />
          {t('notifications.empty')}
        </p>
      ) : (
        <>
          <ul className="divide-y divide-line">
            {items.map((item) => (
              <NotificationRow key={item.id} item={item} fresh={freshIds.current?.has(item.id) ?? false} onOpen={onClose} />
            ))}
          </ul>
          {hasNextPage && (
            <button type="button" onClick={() => void fetchNextPage()} disabled={isFetchingNextPage} className={`${buttonClass.ghost} mt-2 w-full`}>
              {t('notifications.loadMore')}
            </button>
          )}
        </>
      )}
    </Sheet>
  )
}

const kindIcon: Record<NotificationKind, LucideIcon> = {
  receipt_approved: ReceiptText,
  receipt_rejected: ReceiptText,
  checkin_approved: MapPinCheck,
  checkin_rejected: MapPinX,
  route_starred: Star,
  route_hidden: Route,
  coupon_redeemed: Ticket,
  xp_adjusted: Sparkles,
  reward_granted: Gift,
  friend_request: UserPlus,
  friend_accepted: UserCheck,
  avatar_approved: Camera,
  avatar_rejected: Camera,
  comment_reply: MessageSquare,
  comment_hidden: EyeOff,
}

/** Where a tap takes the user, if anywhere. */
function targetOf(item: AppNotification): string | null {
  switch (item.kind) {
    case 'checkin_approved':
    case 'checkin_rejected':
      return item.data.placeId ? `/place/${item.data.placeId}` : null
    case 'receipt_approved':
    case 'coupon_redeemed':
    case 'reward_granted':
      return '/profile'
    case 'xp_adjusted':
      return '/profile'
    case 'route_starred':
    case 'route_hidden':
      return item.refId ? `/routes/${item.refId}` : null
    case 'friend_request':
    case 'avatar_approved':
    case 'avatar_rejected':
      return item.kind === 'friend_request' ? '/profile#friends' : '/profile'
    case 'friend_accepted':
      return item.refId ? `/friends/${item.refId}` : '/profile#friends'
    case 'comment_reply':
    case 'comment_hidden':
      return item.data.targetId ? `/place/${item.data.targetId}#comments` : null
    default:
      return null
  }
}

function NotificationRow({ item, fresh, onOpen }: { item: AppNotification; fresh: boolean; onOpen: () => void }) {
  const { t } = useTranslation()
  const Icon = kindIcon[item.kind]
  const bad = isNegativeNotification(item)
  const target = targetOf(item)
  // xp_adjusted and avatar_rejected carry the team's own words; other kinds carry a reason code we translate.
  const reason = item.kind === 'xp_adjusted' || item.kind === 'avatar_rejected'
    ? item.data.reason ?? null
    : bad && item.data.reason ? t(`notifications.reason.${item.data.reason}`, { defaultValue: t('notifications.reason.other') }) : null

  const body = (
    <>
      <span className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-full ${bad ? 'bg-danger/10 text-danger' : 'bg-dune text-olive dark:text-ink-1'}`}>
        <Icon aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm leading-snug font-semibold text-basalt">{headline(item, t)}</span>
        {reason && <span className="mt-0.5 block text-sm text-basalt/80">{reason}</span>}
        {item.data.levelUp && item.data.level !== undefined && (
          <span className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-signal-ink">
            <BookMarked aria-hidden="true" className="size-3.5" strokeWidth={2} />
            {t('notifications.levelUp', { level: formatNumber(item.data.level) })}
          </span>
        )}
        <time dateTime={item.createdAt} className="mt-1 block text-xs text-haze">{formatRelativeTime(item.createdAt)}</time>
      </span>
      {fresh && <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-signal" />}
    </>
  )

  const rowClass = 'flex items-start gap-3 py-3'
  return (
    <li>
      {target ? (
        <Link to={target} onClick={onOpen} className={`${rowClass} -mx-2 rounded-md px-2 transition-colors hover:bg-chalk`}>{body}</Link>
      ) : (
        <div className={rowClass}>{body}</div>
      )}
    </li>
  )
}

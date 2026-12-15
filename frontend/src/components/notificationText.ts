import type { TFunction } from 'i18next'
import { formatNumber, formatSigned } from '../i18n/format'
import type { AppNotification, NotificationKind } from '../types'

/** One line about what happened, written by the app from the notification's kind and data. */
export function notificationHeadline(item: AppNotification, t: TFunction): string {
  const { data } = item
  return t(`notifications.kind.${item.kind}`, {
    business: data.businessName ?? t('notifications.someBusiness'),
    place: data.placeName ?? '',
    route: data.routeTitle ?? '',
    reward: data.rewardTitle ?? '',
    name: data.name ?? '',
    xp: formatNumber(data.xp ?? 0),
    count: formatNumber(data.count ?? 0),
    // "+500" / "−200": the sign is part of the news.
    amount: formatSigned(data.amount ?? 0),
  })
}

const negative = new Set<NotificationKind>(['receipt_rejected', 'checkin_rejected', 'route_hidden', 'avatar_rejected', 'comment_hidden'])

/** Bad news shows in red: a rejection, a hidden route, or XP taken away by the team. */
export function isNegativeNotification(item: AppNotification): boolean {
  return negative.has(item.kind) || (item.kind === 'xp_adjusted' && (item.data.amount ?? 0) < 0)
}

import {
  Ban, CalendarClock, Clock, Droplet, Fuel, Hourglass, Moon, Navigation, ShieldAlert, SquareParking, Sun, Toilet, Umbrella, Utensils,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatClock, formatDuration, formatWeekday } from '../i18n/format'
import type { Facility, OpeningHours, Place, PlaceAccess, PlaceDetails, Weekday } from '../types'
import { Tag } from './ui/Tag'

const accessIcon: Record<PlaceAccess['status'], LucideIcon> = { seasonal: CalendarClock, restricted: ShieldAlert, closed: Ban }

/** Seasonal, limited or closed: a tag for the card and the place header. */
export function AccessTag({ access }: { access: PlaceAccess }) {
  const { t } = useTranslation()
  const Icon = accessIcon[access.status]
  return (
    <Tag tone={access.status === 'closed' ? 'signal' : 'sand'} icon={<Icon aria-hidden="true" className="size-3.5" strokeWidth={1.75} />}>
      {t(`place.access.${access.status}`)}
    </Tag>
  )
}

/** Why it is closed or limited, in the team's words: before anything else on the page. */
export function AccessNotice({ access }: { access: PlaceAccess }) {
  const { t } = useTranslation()
  const Icon = accessIcon[access.status]
  const closed = access.status === 'closed'
  return (
    <div role="note" className={`flex gap-3 rounded-md p-3 text-sm ${closed ? 'bg-danger/10 text-basalt' : 'bg-dune text-basalt'}`}>
      <Icon aria-hidden="true" className={`mt-0.5 size-5 shrink-0 ${closed ? 'text-danger' : 'text-olive dark:text-ink-1'}`} strokeWidth={1.75} />
      <p>
        <span className="font-semibold">{t(`place.access.${access.status}`)}</span>
        {access.note && <span dir="auto" className="block text-basalt/80">{access.note}</span>}
      </p>
    </div>
  )
}

const weekdays: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

/** Today in Liwa (opening hours are UAE time, whatever the phone's clock says). */
function todayInUae(): Weekday {
  const name = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Dubai' }).format(new Date())
  return name.slice(0, 3).toLowerCase() as Weekday
}

/** "09:00-13:00, 16:00-22:00" → "9:00 AM–1:00 PM, 4:00 PM–10:00 PM"; "closed" and "24h" in words. */
function hoursText(value: string | undefined, t: (key: string) => string): string {
  const raw = value?.trim().toLowerCase()
  if (!raw || raw === 'closed') return t('place.hours.closed')
  if (raw === '24h') return t('place.hours.allDay')
  return value!.split(',').map((range) => {
    const [from, to] = range.trim().split('-')
    return to ? `${formatClock(from)}–${formatClock(to)}` : range.trim()
  }).join(', ')
}

/** Open now or not, today's hours, and the week behind a tap. */
export function OpeningHoursRow({ hours, openNow }: { hours: OpeningHours; openNow: boolean | null }) {
  const { t } = useTranslation()
  const today = todayInUae()
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-start gap-3 py-3 [&::-webkit-details-marker]:hidden">
        <Clock aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-olive dark:text-ink-1" strokeWidth={1.75} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2">
            {openNow !== null && (
              <span className={`font-semibold ${openNow ? 'text-olive dark:text-ink-1' : 'text-danger'}`}>
                {t(openNow ? 'place.hours.openNow' : 'place.hours.closedNow')}
              </span>
            )}
            <span className="text-basalt/80 tabular-nums">{t('place.hours.today', { hours: hoursText(hours[today], t) })}</span>
          </span>
          <span className="text-xs text-haze group-open:hidden">{t('place.hours.showWeek')}</span>
        </span>
      </summary>
      <div className="mb-3 ms-8">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {weekdays.map((day) => (
          <div key={day} className={`contents ${day === today ? 'font-semibold' : ''}`}>
            <dt className={day === today ? 'text-basalt' : 'text-haze'}>{formatWeekday(day)}</dt>
            <dd className="tabular-nums">{hoursText(hours[day], t)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1.5 text-xs text-haze">{t('place.hours.uaeTime')}</p>
      </div>
    </details>
  )
}

const facilityIcon: Record<Facility, LucideIcon> = {
  parking: SquareParking, toilets: Toilet, shade: Umbrella, mosque: Moon, fuel: Fuel, food: Utensils, water: Droplet,
}

/** The practical part of a place page: hours, how long, when to come, how to get there, what is there. */
export function PlaceFacts({ place, details }: { place: Place; details: PlaceDetails }) {
  const { t } = useTranslation()
  const rows: { icon: LucideIcon; label: string; text: string }[] = [
    ...(details.visitDurationMin ? [{ icon: Hourglass, label: t('place.visitDuration'), text: t('place.visitDurationValue', { duration: formatDuration(details.visitDurationMin) }) }] : []),
    ...(details.bestTime ? [{ icon: Sun, label: t('place.bestTime'), text: details.bestTime }] : []),
    ...(details.howToGet ? [{ icon: Navigation, label: t('place.howToGet'), text: details.howToGet }] : []),
  ]
  if (!details.openingHours && rows.length === 0 && details.facilities.length === 0) return null

  return (
    <section aria-label={t('place.factsTitle', { name: place.name })} className="divide-y divide-line rounded-lg border border-line bg-paper px-4">
      {details.openingHours && <OpeningHoursRow hours={details.openingHours} openNow={details.openNow} />}
      {rows.map(({ icon: Icon, label, text }) => (
        <div key={label} className="flex items-start gap-3 py-3">
          <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-olive dark:text-ink-1" strokeWidth={1.75} />
          <p className="min-w-0 flex-1 text-sm">
            <span className="block text-xs font-semibold text-haze">{label}</span>
            <span dir="auto" className="block leading-relaxed text-basalt">{text}</span>
          </p>
        </div>
      ))}
      {details.facilities.length > 0 && (
        <div className="py-3">
          <p className="mb-2 text-xs font-semibold text-haze">{t('place.facilitiesTitle')}</p>
          <ul className="flex flex-wrap gap-1.5">
            {details.facilities.map((facility) => {
              const Icon = facilityIcon[facility]
              return (
                <li key={facility}>
                  <Tag tone="sand" icon={<Icon aria-hidden="true" className="size-3.5" strokeWidth={1.75} />}>{t(`place.facility.${facility}`)}</Tag>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}

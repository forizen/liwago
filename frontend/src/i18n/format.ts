import { getLanguage } from './index'
import { getDirection, languageDefinitions } from './languages'

function currentLocale() {
  const lang = getLanguage()
  return {
    locale: languageDefinitions[lang].locale,
    numberingSystem: getDirection(lang) === 'rtl' ? 'latn' : undefined,
  }
}

function numberFormatter(options: Intl.NumberFormatOptions = {}) {
  const { locale, numberingSystem } = currentLocale()
  return new Intl.NumberFormat(locale, { ...options, numberingSystem })
}

export function formatNumber(value: number): string {
  return numberFormatter().format(value)
}

/** "500–2,500", or one number when both ends are the same. */
export function formatNumberRange(min: number, max: number): string {
  if (min === max) return formatNumber(min)
  // formatRange is ES2023: not in this TS lib, and missing in older Safari.
  const format = numberFormatter() as Intl.NumberFormat & { formatRange?: (start: number, end: number) => string }
  return format.formatRange ? format.formatRange(min, max) : `${format.format(min)}–${format.format(max)}`
}

export function formatMoney(aed: number): string {
  return numberFormatter({ style: 'currency', currency: 'AED' }).format(aed)
}

const weekdayIndex = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 } as const

/** "mon" → "Monday" / "الاثنين" / "понедельник", in the app's language. */
export function formatWeekday(day: keyof typeof weekdayIndex): string {
  const { locale } = currentLocale()
  // 1 January 2024 was a Monday.
  return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' })
    .format(Date.UTC(2024, 0, 1 + weekdayIndex[day]))
}

export function formatDate(date: Date | string | number): string {
  const { locale, numberingSystem } = currentLocale()
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', numberingSystem })
    .format(typeof date === 'string' ? new Date(date) : date)
}

export function formatDistance(km: number): string {
  return numberFormatter({
    style: 'unit',
    unit: 'kilometer',
    unitDisplay: 'short',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(km)
}

/** "5 minutes ago", "yesterday", or the date once it is more than a week old. */
export function formatRelativeTime(date: Date | string): string {
  const { locale, numberingSystem } = currentLocale()
  const then = typeof date === 'string' ? new Date(date) : date
  const seconds = (then.getTime() - Date.now()) / 1000
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', numberingSystem } as Intl.RelativeTimeFormatOptions)
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [['second', 60], ['minute', 60], ['hour', 24], ['day', 7]]
  let value = seconds
  for (const [unit, size] of steps) {
    if (Math.abs(value) < size) return format.format(Math.round(value), unit)
    value /= size
  }
  return formatDate(then)
}

/** "in 23 days", "tomorrow": whole days from now. */
export function formatDaysFromNow(date: Date | string): string {
  const { locale, numberingSystem } = currentLocale()
  const then = typeof date === 'string' ? new Date(date) : date
  const days = Math.max(0, Math.ceil((then.getTime() - Date.now()) / 86_400_000))
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto', numberingSystem } as Intl.RelativeTimeFormatOptions).format(days, 'day')
}

/** "14 – 31 Dec 2026", collapsing what the two dates share. */
export function formatDateRange(start: Date | string, end: Date | string): string {
  const { locale, numberingSystem } = currentLocale()
  const toDate = (value: Date | string) => (typeof value === 'string' ? new Date(value) : value)
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', numberingSystem }).formatRange(toDate(start), toDate(end))
}

/** 5 → "5%", with the sign placed the way each language writes it. */
export function formatPercent(percent: number): string {
  return numberFormatter({ style: 'percent', maximumFractionDigits: 0 }).format(percent / 100)
}

/** 500 → "+500", -200 → "−200". */
export function formatSigned(value: number): string {
  return numberFormatter({ signDisplay: 'exceptZero' }).format(value)
}

/** 12.5 → "+12.5%", -4 → "−4%": a change against the previous period. */
export function formatPercentChange(percent: number): string {
  return numberFormatter({ style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 1 }).format(percent / 100)
}

/** "14 Dec": a short day label for charts. */
export function formatDayMonth(date: Date | string): string {
  const { locale, numberingSystem } = currentLocale()
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', numberingSystem }).format(typeof date === 'string' ? new Date(date) : date)
}

/** 6523.4 → "AED 6,523": whole dirhams, for totals where fils only add noise. */
export function formatMoneyWhole(aed: number): string {
  return numberFormatter({ style: 'currency', currency: 'AED', maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(aed)
}

/** "45 min", "1.5 hr": how long people usually stay. */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return numberFormatter({ style: 'unit', unit: 'minute', unitDisplay: 'short' }).format(minutes)
  return numberFormatter({ style: 'unit', unit: 'hour', unitDisplay: 'short', maximumFractionDigits: 1 }).format(minutes / 60)
}

/**
 * A driving time: "23 min", "1 hr 25 min" where the browser has Intl.DurationFormat, else the shorter
 * "1.4 hr" of formatDuration.
 */
export function formatDriveTime(minutes: number): string {
  const rounded = Math.max(1, Math.round(minutes))
  type DurationFormatter = new (locale: string, options: object) => { format(duration: object): string }
  const DurationFormat = (Intl as unknown as { DurationFormat?: DurationFormatter }).DurationFormat
  if (rounded < 60 || !DurationFormat) return formatDuration(rounded)
  const { locale, numberingSystem } = currentLocale()
  return new DurationFormat(locale, { style: 'short', ...(numberingSystem && { numberingSystem }) })
    .format({ hours: Math.floor(rounded / 60), minutes: rounded % 60 })
}

/** "09:00" (a clock time on the place's own day) in the reader's style: "9:00 AM", "09:00". */
export function formatClock(hhmm: string): string {
  const [hours, minutes] = hhmm.split(':').map(Number)
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return hhmm
  const { locale, numberingSystem } = currentLocale()
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC', numberingSystem })
    .format(Date.UTC(2024, 0, 1, hours % 24, minutes))
}

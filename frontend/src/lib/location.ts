import type { CheckinPosition } from '../types'

export type LocationError = 'denied' | 'unavailable'

/** One precise fix for a check-in. Rejects with 'denied' or 'unavailable'. */
export function locateForCheckin(): Promise<CheckinPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject('unavailable' satisfies LocationError)
      return
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) =>
        resolve({
          lat: coords.latitude,
          lng: coords.longitude,
          accuracyM: coords.accuracy,
          recordedAt: isoWithOffset(new Date(timestamp)),
        }),
      (error) => reject((error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable') satisfies LocationError),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    )
  })
}

/** 2026-12-08T10:00:00+04:00: device time with its zone, as the backend wants for offline check-ins. */
export function isoWithOffset(date: Date): string {
  const pad = (value: number) => String(Math.abs(value)).padStart(2, '0')
  const offset = -date.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.trunc(offset / 60))}:${pad(offset % 60)}`
  )
}

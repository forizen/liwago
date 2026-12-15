// Check-ins made without network wait here (localStorage) until the connection is back.
// The backend accepts them up to 48 hours later; recorded_at keeps the real visit time.

import type { CheckinPosition } from '../../types'

export interface QueuedCheckin {
  placeId: string
  position: CheckinPosition
}

const KEY = 'checkin-queue'
const MAX_AGE_MS = 48 * 60 * 60 * 1000

function read(): QueuedCheckin[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(parsed) ? (parsed as QueuedCheckin[]) : []
  } catch {
    return []
  }
}

function write(entries: QueuedCheckin[]) {
  if (entries.length) localStorage.setItem(KEY, JSON.stringify(entries))
  else localStorage.removeItem(KEY)
}

export function enqueueCheckin(entry: QueuedCheckin) {
  // One per place: a second tap at the same place while offline replaces the first.
  write([...read().filter((queued) => queued.placeId !== entry.placeId), entry])
}

/** Removes and returns everything still young enough to be accepted. */
export function takeQueuedCheckins(): QueuedCheckin[] {
  const fresh = read().filter((entry) => Date.now() - new Date(entry.position.recordedAt).getTime() < MAX_AGE_MS)
  write([])
  return fresh
}


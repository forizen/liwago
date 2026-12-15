import { useSyncExternalStore } from 'react'

// On/off settings kept on the device (localStorage). Both default to on; only "off" is stored.

export type Preference = 'haptics' | 'sound'

const listeners = new Set<() => void>()

export function isEnabled(preference: Preference): boolean {
  try {
    return localStorage.getItem(preference) !== 'off'
  } catch {
    return true
  }
}

export function setEnabled(preference: Preference, enabled: boolean) {
  if (enabled) localStorage.removeItem(preference)
  else localStorage.setItem(preference, 'off')
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useEnabled(preference: Preference): boolean {
  return useSyncExternalStore(subscribe, () => isEnabled(preference))
}

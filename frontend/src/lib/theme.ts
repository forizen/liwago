import { useSyncExternalStore } from 'react'

// Theme: follows the phone by default, can be pinned to light or dark. Stored in localStorage 'theme'.
// index.html applies it before the first paint (no flash); this module keeps it in sync afterwards.

export type ThemePreference = 'system' | 'light' | 'dark'
export type Theme = 'light' | 'dark'

const KEY = 'theme'
const media = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

// Status-bar / browser chrome colour per theme (matches --color-chalk).
const chrome: Record<Theme, string> = { light: '#fafaf7', dark: '#121513' }

export function getPreference(): ThemePreference {
  const saved = localStorage.getItem(KEY)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

export function getTheme(): Theme {
  const preference = getPreference()
  if (preference !== 'system') return preference
  return media.matches ? 'dark' : 'light'
}

function apply() {
  const theme = getTheme()
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', chrome[theme])
  listeners.forEach((listener) => listener())
}

export function setPreference(preference: ThemePreference) {
  if (preference === 'system') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, preference)
  apply()
}

export function installTheme() {
  apply()
  media.addEventListener('change', apply)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The resolved theme, re-rendering when it changes (e.g. to swap the map style). */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, getTheme)
}

export function usePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, getPreference)
}

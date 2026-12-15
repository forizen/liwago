// Haptics, three tiers:
//
// 1. Native debug shell (Capacitor + our TapticPlugin on Core Haptics): full haptic design. Custom
//    patterns with intensity and sharpness, curves, and a live "drive": a continuous vibration the
//    page reshapes every frame to follow an animation.
// 2. Android browsers: navigator.vibrate. Patterns are approximated as on/off durations; no strength.
// 3. iOS Safari / home-screen web app: no vibration API. Only the system tick of a native switch
//    under the user's real finger (<HapticPressable>), one light tick per tap.
//
// Write haptics once with fx.* / play() / drive; each tier does the best it can.

import { Capacitor, registerPlugin } from '@capacitor/core'
import { isEnabled } from './preferences'

export interface HapticEvent {
  type?: 'transient' | 'continuous'
  /** Seconds from the start of the pattern. */
  time?: number
  /** Seconds, continuous events only. */
  duration?: number
  /** 0..1 */
  intensity?: number
  /** 0..1: 0 is a dull thump, 1 is a crisp click. */
  sharpness?: number
}

export interface HapticCurve {
  param: 'intensity' | 'sharpness'
  time?: number
  /** [seconds, value 0..1] control points; intensity curves scale the events' intensity. */
  points: [number, number][]
}

interface TapticPlugin {
  play(options: { events: HapticEvent[]; curves?: HapticCurve[] }): Promise<void>
  start(options: { intensity: number; sharpness: number }): Promise<void>
  update(options: { intensity: number; sharpness: number }): Promise<void>
  stop(): Promise<void>
}

const Taptic = registerPlugin<TapticPlugin>('Taptic')

export const isNativeShell = Capacitor.isNativePlatform()
export const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator

/** Chrome refuses (and logs an error for) vibrate() until the user has touched the page once. */
const mayVibrate = () => canVibrate && (navigator.userActivation?.hasBeenActive ?? true)

/** Android: turn a pattern into vibrate() on/off durations (strength becomes length). */
function toVibratePattern(events: HapticEvent[]): number[] {
  const sorted = [...events].sort((a, b) => (a.time ?? 0) - (b.time ?? 0))
  // vibrate() alternates [on, off, on, off, ...] and starts with "on".
  const pattern: number[] = []
  let cursor = 0
  for (const event of sorted) {
    const start = Math.round((event.time ?? 0) * 1000)
    if (start < cursor) continue // overlaps the previous buzz
    const length = event.type === 'continuous'
      ? Math.round((event.duration ?? 0.2) * 1000 * Math.max(0.3, event.intensity ?? 1))
      : Math.round(8 + 32 * (event.intensity ?? 1))
    const gap = start - cursor
    if (pattern.length) pattern.push(gap)
    else if (gap > 0) pattern.push(0, gap)
    pattern.push(length)
    cursor = start + length
  }
  return pattern
}

/** Off in Settings: every call becomes a no-op. On by default. */
const hapticsOn = () => isEnabled('haptics')

/**
 * Damping for long sequences (the onboarding film): every pattern a bit softer, patterns that come
 * too soon after the previous one dropped, and dense textures thinned. Returns the undo.
 */
let damping = { scale: 1, minGapMs: 0, continuous: true }
let lastPlayAt = -Infinity
/** `continuous: false` also drops every sustained buzz: the live drive and the long parts of patterns. */
export function dampHaptics(scale: number, minGapMs: number, { continuous = true } = {}): () => void {
  const previous = damping
  damping = { scale, minGapMs, continuous }
  return () => {
    damping = previous
  }
}

function damped(events: HapticEvent[]): HapticEvent[] {
  if (damping.scale === 1 && !damping.minGapMs && damping.continuous) return events
  const minStep = damping.minGapMs / 2000 // within one pattern: transients at least half the gap apart
  let lastTransient = -Infinity
  return events
    .filter((event) => {
      if (event.type === 'continuous') return damping.continuous
      const time = event.time ?? 0
      if (time - lastTransient < minStep) return false
      lastTransient = time
      return true
    })
    .map((event) => ({ ...event, intensity: (event.intensity ?? 1) * damping.scale }))
}

/** Play a haptic pattern. */
export function play(events: HapticEvent[], curves?: HapticCurve[]) {
  if (!hapticsOn()) return
  const now = performance.now()
  if (now - lastPlayAt < damping.minGapMs) return
  const pattern = damped(events)
  if (!pattern.length) return // a buzz-only pattern while sustained buzzes are off
  lastPlayAt = now
  if (isNativeShell) void Taptic.play({ events: pattern, curves }).catch(() => undefined)
  else if (mayVibrate()) navigator.vibrate(toVibratePattern(pattern))
}

/** A continuous vibration that follows an animation: start, update every frame, stop. */
export const drive = (() => {
  let running = false
  let last = 0
  let androidTimer: ReturnType<typeof setInterval> | null = null
  let androidLevel = 0
  return {
    start(rawIntensity = 0.3, sharpness = 0.3) {
      if (!hapticsOn() || !damping.continuous) return
      const intensity = rawIntensity * damping.scale
      running = true
      if (isNativeShell) void Taptic.start({ intensity, sharpness }).catch(() => undefined)
      else if (mayVibrate()) {
        androidLevel = intensity
        androidTimer ??= setInterval(() => navigator.vibrate(Math.round(6 + androidLevel * 44)), 70)
      }
    },
    update(rawIntensity: number, sharpness = 0.3) {
      if (!running) return
      const intensity = rawIntensity * damping.scale
      androidLevel = intensity
      // The bridge is async; ~60 updates a second is plenty.
      const now = performance.now()
      if (now - last < 16) return
      last = now
      if (isNativeShell) void Taptic.update({ intensity, sharpness }).catch(() => undefined)
    },
    stop() {
      if (!running) return
      running = false
      if (isNativeShell) void Taptic.stop().catch(() => undefined)
      if (androidTimer) {
        clearInterval(androidTimer)
        androidTimer = null
      }
    },
  }
})()

const t = (time: number, intensity: number, sharpness: number): HapticEvent => ({ type: 'transient', time, intensity, sharpness })
const c = (time: number, duration: number, intensity: number, sharpness: number): HapticEvent => ({ type: 'continuous', time, duration, intensity, sharpness })

/** The haptic vocabulary of the app. One word per kind of motion. */
export const fx = {
  /** Selection, a digit rolling, a hairline settling. */
  tick: () => play([t(0, 0.45, 0.9)]),
  /** Finger presses a control. */
  press: () => play([t(0, 0.6, 0.7)]),
  /** Something small lands: a pin, a chip, a card in a list. `weight` 0..1. */
  land: (weight = 0.6) => play([t(0, 0.4 + weight * 0.6, 0.55 - weight * 0.3), t(0.045, 0.25 * weight, 0.2)]),
  /** Something heavy hits: big type, a number slamming in. */
  slam: () => play([t(0, 1, 0.35), c(0.01, 0.16, 0.8, 0.1), t(0.11, 0.45, 0.2)], [{ param: 'intensity', time: 0.01, points: [[0, 1], [0.16, 0]] }]),
  /** The stamp: impact, ink spreading, the page settling. */
  stamp: () => play(
    [t(0, 1, 0.55), c(0, 0.3, 1, 0.15), t(0.09, 0.7, 0.3), t(0.2, 0.4, 0.2)],
    [{ param: 'intensity', points: [[0, 1], [0.08, 0.7], [0.3, 0]] }],
  ),
  /** Lift-off: rumble that builds and cuts off. */
  launch: (seconds = 0.9) => play(
    [c(0, seconds, 1, 0.3), t(seconds, 1, 0.8)],
    [{ param: 'intensity', points: [[0, 0.2], [seconds * 0.8, 1], [seconds, 0.6]] }, { param: 'sharpness', points: [[0, 0.1], [seconds, 0.9]] }],
  ),
  /** Air rushing past: a swell and fade. */
  whoosh: (seconds = 0.6) => play(
    [c(0, seconds, 0.7, 0.2)],
    [{ param: 'intensity', points: [[0, 0], [seconds * 0.45, 1], [seconds, 0]] }],
  ),
  /** The lock bursts: a double hit, a crack, then glitter. */
  burst: () => play(
    [t(0, 1, 1), t(0.03, 1, 0.3), c(0.03, 0.4, 1, 0.2), t(0.18, 0.6, 1), t(0.3, 0.45, 1), t(0.42, 0.3, 1), t(0.55, 0.2, 1)],
    [{ param: 'intensity', time: 0.03, points: [[0, 1], [0.4, 0]] }],
  ),
  /** Glitter: something appears or is earned. */
  sparkle: () => play([t(0, 0.5, 1), t(0.07, 0.4, 1), t(0.14, 0.3, 1), t(0.24, 0.2, 1)]),
  /** Paper feeding through a printer: a fast even texture. */
  feed: (seconds = 1) => play(Array.from({ length: Math.round(seconds / 0.045) }, (_, i) => t(i * 0.045, 0.35 + (i % 3) * 0.08, 0.95))),
}

type Strength = 'tick' | 'tap' | 'thud' | 'rumble'

/** Older call sites: map to the vocabulary above. */
export function haptic(strength: Strength = 'tap') {
  ;({ tick: fx.tick, tap: fx.press, thud: fx.stamp, rumble: () => fx.launch(0.5) })[strength]()
}

/** A ramp step while a finger is held (older call sites). */
export function buzz(ms: number) {
  play([t(0, Math.min(1, ms / 30), 0.6)])
}

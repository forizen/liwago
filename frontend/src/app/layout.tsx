import { Map as MapIcon, Route, Settings, Trophy, UserRound } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, Outlet, ScrollRestoration, useLocation, useMatches, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { toast, Toaster } from 'sonner'
import { AnnouncementBanner } from '../components/AnnouncementBanner'
import { LiquidTabBar } from '../components/glass/LiquidTabBar'
import { NotificationsButton } from '../components/NotificationsButton'
import { SearchBox } from '../pages/map/SearchBox'
import { AnimatedNumber } from '../components/ui/AnimatedNumber'
import { useLanguage } from '../i18n/useLanguage'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../api'
import i18n from '../i18n'
import { invalidateProgress, queryKeys, useMe, useUnreadCount } from '../api/hooks'
import { isNegativeNotification, notificationHeadline } from '../components/notificationText'
import { fx } from '../lib/haptics'
import { useSwipeBack } from '../lib/useSwipeBack'
import { REPLAY_FILM_EVENT, shouldShowFilm } from '../pages/onboarding/seen'

const OnboardingFilm = lazy(() => import('../pages/onboarding/OnboardingFilm').then((module) => ({ default: module.OnboardingFilm })))

// Profile is the last tab: the passport, the QR card and settings open from it.
const tabs = [
  { label: 'nav.map', to: '/map', Icon: MapIcon },
  { label: 'nav.routes', to: '/routes', Icon: Route },
  { label: 'nav.top', to: '/top', Icon: Trophy },
  { label: 'nav.profile', to: '/profile', Icon: UserRound, includes: ['/passport', '/card', '/settings'] },
] as const

export function AppLayout() {
  const { t } = useTranslation()
  const { dir } = useLanguage()
  const { data: me } = useMe()
  useSendSavedCheckins()
  useToastNewNotifications()
  const fullBleed = useMatches().some(({ handle }) => handle === 'full-bleed')
  const { pathname, search, hash } = useLocation()
  // Bumped every time XP goes up; re-keys the pulse ring so it plays again.
  const [xpPulse, setXpPulse] = useState(0)
  const pulseXp = useCallback(() => {
    setXpPulse((count) => count + 1)
    fx.sparkle()
  }, [])
  const navigate = useNavigate()
  const [filmOpen, setFilmOpen] = useState(shouldShowFilm)
  // Settings → "Watch the intro again".
  useEffect(() => {
    const open = () => setFilmOpen(true)
    window.addEventListener(REPLAY_FILM_EVENT, open)
    return () => window.removeEventListener(REPLAY_FILM_EVENT, open)
  }, [])
  // Re-keys the page after the film so its entrance animations play as the handoff.
  const [entrance, setEntrance] = useState(0)

  // Swipe from the edge to go back, on pushed screens (not tab roots) that have somewhere to go back to.
  const pageRef = useRef<HTMLElement>(null)
  const tabRoot = tabs.some(({ to }) => to === pathname)
  const canGoBack = ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0
  const goBack = useCallback(() => navigate(-1), [navigate])
  useSwipeBack({ page: pageRef, enabled: !tabRoot && canGoBack && !filmOpen, rtl: dir === 'rtl', onBack: goBack })

  // On the map the header floats over it; the map's own overlays start below it (--top-overlay).
  const rootRef = useRef<HTMLDivElement>(null)
  const topRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = rootRef.current
    const top = topRef.current
    if (!fullBleed || !root || !top) return
    const observer = new ResizeObserver(() => root.style.setProperty('--top-overlay', `${top.offsetHeight}px`))
    observer.observe(top)
    return () => observer.disconnect()
  }, [fullBleed])

  return (
    <div ref={rootRef} className={fullBleed ? 'relative flex h-dvh flex-col overflow-hidden' : 'min-h-dvh'}>
      {/* No header shelf: your XP and the bell sit on the page itself (on the map, floating over it).
          Language and theme live in Settings. */}
      <div ref={topRef} className={fullBleed ? 'pointer-events-none absolute inset-x-0 top-0 z-20' : 'relative z-20'}>
      <header className="pt-[env(safe-area-inset-top)]">
        {/* XP on the start side, the bell on the end; over the map a search box sits between them. */}
        <div className="pointer-events-auto mx-auto flex h-14 max-w-3xl items-center gap-2 px-4">
          <Link
            to="/levels"
            className="relative flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-olive ps-2.5 pe-3 text-snow shadow-float transition-[background-color,transform] duration-150 ease-out hover:bg-olive-deep active:scale-[0.97]"
          >
            {xpPulse > 0 && (
              <span key={xpPulse} aria-hidden="true" className="absolute inset-0 animate-[xp-pulse_900ms_var(--ease-out)_both] rounded-full ring-2 ring-signal motion-reduce:hidden" />
            )}
            <span aria-hidden="true" className="size-2 rounded-full bg-signal" />
            <span className="whitespace-nowrap font-display text-sm font-semibold">
              {me ? (
                <AnimatedNumber value={me.xp} onIncrease={pulseXp} render={(value) => t('common.xp', { value })} />
              ) : (
                t('common.xp', { value: t('common.pendingValue') })
              )}
            </span>
          </Link>
          {fullBleed ? <SearchBox /> : <span className="flex-1" />}
          {/* On the profile, settings sit next to the bell, so the passport card below keeps its whole width. */}
          {pathname === '/profile' && (
            <Link
              to="/settings"
              aria-label={t('settings.title')}
              className="grid size-9 shrink-0 place-items-center rounded-full text-basalt transition-[background-color,transform] duration-150 ease-out hover:bg-dune/60 active:scale-[0.94]"
            >
              <Settings aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
            </Link>
          )}
          <NotificationsButton floating={fullBleed} />
        </div>
      </header>

      <AnnouncementBanner floating={fullBleed} />
      </div>

      <main
        ref={pageRef}
        key={`${pathname}-${entrance}`}
        className={
          fullBleed
            ? 'relative min-h-0 flex-1 animate-page'
            : 'mx-auto max-w-3xl animate-page px-4 pt-3 pb-[calc(6.5rem+env(safe-area-inset-bottom))]'
        }
      >
        <Outlet />
      </main>

      {/* A new screen opens at its top; going back returns to where you were. */}
      <ScrollRestoration />
      <LiquidTabBar tabs={tabs} />


      {filmOpen && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-night" />}>
          <OnboardingFilm
            onDone={() => {
              setFilmOpen(false)
              // Stay on the link the visitor came in by (a till's /receipt/new, a friend's /friends/add?code=…);
              // "/" has already gone to /map. Only `?film` is dropped, so a reload doesn't play the film again.
              const params = new URLSearchParams(search)
              if (params.has('film')) {
                params.delete('film')
                const rest = params.toString()
                navigate({ pathname, search: rest && `?${rest}`, hash }, { replace: true })
              }
              setEntrance((count) => count + 1)
            }}
          />
        </Suspense>
      )}

      <Toaster dir={dir} position="top-center" toastOptions={{ className: 'font-sans' }} />
    </div>
  )
}

/** Check-ins made offline go out on start and whenever the connection comes back. */
function useSendSavedCheckins() {
  const queryClient = useQueryClient()
  useEffect(() => {
    const send = () => {
      void api.flushQueuedCheckins().then((sent) => {
        if (sent === 0) return
        toast(i18n.t('checkin.queuedSent', { count: sent }))
        return invalidateProgress(queryClient)
      })
    }
    send()
    window.addEventListener('online', send)
    return () => window.removeEventListener('online', send)
  }, [queryClient])
}

/**
 * A moderator decided while the app was open (receipt accepted, check-in confirmed…): say so right
 * away in a toast, not only on the bell. Fires when the unread count grows, never on first load.
 */
function useToastNewNotifications() {
  const { data: unread } = useUnreadCount()
  const previous = useRef<number | undefined>(undefined)
  const queryClient = useQueryClient()

  useEffect(() => {
    if (unread === undefined) return
    const before = previous.current
    previous.current = unread
    if (before === undefined || unread <= before) return
    void api.getNotifications().then((page) => {
      const fresh = page.items.filter((item) => !item.read).slice(0, unread - before)
      for (const item of fresh.reverse()) {
        const negative = isNegativeNotification(item)
        const text = notificationHeadline(item, i18n.t)
        if (negative) toast.error(text)
        else toast.success(text)
      }
      // XP, stamps and the receipt list may have changed with it.
      void invalidateProgress(queryClient)
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications })
    })
  }, [unread, queryClient])
}

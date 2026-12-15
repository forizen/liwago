import { ArrowLeft } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { LegalDocument } from './LegalDocument'
import type { LegalDoc } from './LegalDocument'

/**
 * /privacy and /terms: outside the app's layout, so a link from a store page or a QR opens the text itself,
 * without the intro film or the tab bar in the way.
 */
function LegalPage({ doc }: { doc: LegalDoc }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const other: LegalDoc = doc === 'privacy' ? 'terms' : 'privacy'
  const title = t(`legal.${doc}`)
  // Opened from inside the app, Back returns there; opened from a link, it goes to the map.
  const canGoBack = ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0

  useEffect(() => {
    window.scrollTo(0, 0)
    const before = document.title
    document.title = `${title} · ${t('common.appName')}`
    return () => {
      document.title = before
    }
  }, [title, t])

  const backClass = 'inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-olive dark:text-ink-1'
  const backIcon = <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-line bg-paper/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex h-14 max-w-3xl items-center px-4">
          {canGoBack ? (
            <button type="button" onClick={() => navigate(-1)} className={backClass}>
              {backIcon}
              {t('common.back')}
            </button>
          ) : (
            <Link to="/map" className={backClass}>
              {backIcon}
              {t('common.appName')}
            </Link>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pt-6 pb-[calc(3rem+env(safe-area-inset-bottom))]">
        <LegalDocument doc={doc} />
        <p className="mt-10 border-t border-line pt-5 text-sm">
          <Link to={`/${other}`} className="inline-flex min-h-11 items-center font-semibold text-olive underline underline-offset-2 dark:text-ink-1">
            {t(`legal.${other}`)}
          </Link>
        </p>
      </main>
    </div>
  )
}

export function PrivacyPage() {
  return <LegalPage doc="privacy" />
}

export function TermsPage() {
  return <LegalPage doc="terms" />
}

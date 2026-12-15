import { ExternalLink, Megaphone, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAnnouncements } from '../api/hooks'

const KEY = 'dismissed-announcements'

function readDismissed(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** News from the team under the header (festival opening, a closed road). Closed ones stay closed.
 * A card in the page; on the map it floats over it. */
export function AnnouncementBanner({ floating = false }: { floating?: boolean }) {
  const { t } = useTranslation()
  const { data: announcements = [] } = useAnnouncements()
  const [dismissed, setDismissed] = useState(readDismissed)
  const current = announcements.find((announcement) => !dismissed.includes(announcement.id))
  if (!current) return null

  const dismiss = () => {
    const next = [...dismissed, current.id].slice(-50)
    localStorage.setItem(KEY, JSON.stringify(next))
    setDismissed(next)
  }

  return (
    <aside aria-label={t('announcement.label')} className={`mx-auto max-w-3xl ${floating ? 'pointer-events-auto px-3' : 'px-4'}`}>
      <div className={`flex animate-drop items-start gap-3 rounded-lg bg-dune ps-3.5 pe-2 py-2.5 ${floating ? 'shadow-float' : ''}`}>
        <Megaphone aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-signal-ink" strokeWidth={1.75} />
        <div className="min-w-0 flex-1 text-sm">
          <p dir="auto" className="font-semibold text-basalt">{current.title}</p>
          {current.body && <p dir="auto" className="mt-0.5 text-basalt/80">{current.body}</p>}
          {current.linkUrl && (
            <a href={current.linkUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 font-semibold text-olive underline-offset-4 hover:underline dark:text-ink-1">
              {t('announcement.more')}
              <ExternalLink aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
            </a>
          )}
        </div>
        <button
          type="button"
          aria-label={t('announcement.close')}
          onClick={dismiss}
          className="-me-1.5 grid size-9 shrink-0 place-items-center rounded-full text-haze transition-colors hover:bg-dune-deep/40 hover:text-basalt"
        >
          <X aria-hidden="true" className="size-4" strokeWidth={1.75} />
        </button>
      </div>
    </aside>
  )
}

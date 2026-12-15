import { ArrowLeft, ChevronRight, Clapperboard, FileText, Monitor, Moon, ShieldCheck, Sun, Trash2, Vibrate, Volume2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { api } from '../../api'
import { useMe, useUpdateMyName } from '../../api/hooks'
import { LanguageSwitcher } from '../../components/LanguageSwitcher'
import { buttonClass } from '../../components/ui/button'
import { SwitchRow } from '../../components/ui/Switch'
import { fx } from '../../lib/haptics'
import { signInWithGoogle, signOut, supabaseAuth } from '../../lib/auth'
import { setEnabled, useEnabled } from '../../lib/preferences'
import { setPreference, usePreference } from '../../lib/theme'
import type { ThemePreference } from '../../lib/theme'
import { replayFilm } from '../onboarding/seen'
import { BusinessJoinLink } from '../business/BusinessEntry'
import { useBusinessT } from '../business/cabinet'

const themes: { value: ThemePreference; Icon: typeof Sun }[] = [
  { value: 'system', Icon: Monitor },
  { value: 'light', Icon: Sun },
  { value: 'dark', Icon: Moon },
]

export function SettingsPage() {
  const { t } = useTranslation()
  const theme = usePreference()
  const haptics = useEnabled('haptics')
  const sound = useEnabled('sound')
  const navigate = useNavigate()
  const tb = useBusinessT()

  return (
    <div className="space-y-7">
      <header className="space-y-3">
        <Link to="/profile" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-olive dark:text-ink-1">
          <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
          {t('settings.backToProfile')}
        </Link>
        <h1 className="font-display text-2xl font-bold">{t('settings.title')}</h1>
      </header>

      <Section id="account" title={t('settings.account.title')}>
        <AccountSection />
      </Section>

      <Section id="language" title={t('common.language')}>
        <LanguageSwitcher />
      </Section>

      <Section id="theme" title={t('theme.title')}>
        <Segmented
          label={t('theme.title')}
          options={themes.map(({ value, Icon }) => ({
            value,
            label: t(`theme.${value}`),
            icon: <Icon aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />,
          }))}
          value={theme}
          onChange={setPreference}
        />
      </Section>

      <Section id="feel" title={t('settings.feel')}>
        <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
          <SwitchRow
            label={t('settings.haptics')}
            description={t('settings.hapticsHint')}
            checked={haptics}
            icon={<Vibrate aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />}
            onChange={(on) => {
              setEnabled('haptics', on)
              if (on) fx.press()
            }}
          />
          <SwitchRow
            label={t('settings.sound')}
            description={t('settings.soundHint')}
            checked={sound}
            icon={<Volume2 aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />}
            onChange={(on) => setEnabled('sound', on)}
          />
        </div>
      </Section>

      <Section id="film" title={t('settings.intro')}>
        <button
          type="button"
          onClick={() => {
            navigate('/map')
            replayFilm()
          }}
          className={`${buttonClass.secondary} w-full justify-start`}
        >
          <Clapperboard aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
          {t('settings.replayFilm')}
        </button>
      </Section>

      <Section id="business" title={tb('entry.section')}>
        <BusinessJoinLink />
      </Section>

      <Section id="about" title={t('settings.about')}>
        <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
          {(['privacy', 'terms'] as const).map((doc) => {
            const Icon = doc === 'privacy' ? ShieldCheck : FileText
            return (
              <Link key={doc} to={`/${doc}`} className="flex min-h-12 items-center gap-3 px-4 text-sm font-semibold text-basalt transition-colors hover:bg-chalk">
                <Icon aria-hidden="true" className="size-[18px] shrink-0 text-olive dark:text-ink-1" strokeWidth={1.75} />
                <span className="flex-1">{t(`legal.${doc}`)}</span>
                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-haze rtl:-scale-x-100" strokeWidth={1.75} />
              </Link>
            )
          })}
        </div>
        <div className="space-y-3 rounded-lg border border-line bg-paper p-4 text-sm">
          <p className="flex gap-2 leading-relaxed text-basalt/80">
            <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-olive dark:text-ink-1" strokeWidth={1.75} />
            {t('settings.privacy')}
          </p>
          <p className="text-xs leading-relaxed text-haze">{t('settings.mapCredits')}</p>
          <p className="text-haze tabular-nums">{t('settings.version', { version: __APP_VERSION__ })}</p>
        </div>
      </Section>
    </div>
  )
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`settings-${id}`} className="space-y-2">
      <h2 id={`settings-${id}`} className="text-sm font-semibold text-haze">{title}</h2>
      {children}
    </section>
  )
}

interface SegmentedProps<T extends string> {
  label: string
  options: { value: T; label: string; icon?: ReactNode }[]
  value: T
  onChange: (value: T) => void
}

function Segmented<T extends string>({ label, options, value, onChange }: SegmentedProps<T>) {
  return (
    <div role="group" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-lg border border-line bg-paper p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => {
            fx.tick()
            onChange(option.value)
          }}
          className="flex min-h-11 flex-col items-center justify-center gap-1 rounded-md px-2 py-2 text-sm [overflow-wrap:anywhere] font-semibold text-haze transition-colors hover:text-basalt aria-pressed:bg-dune aria-pressed:text-basalt"
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** Name, sign-in with Google (Apple later) and account deletion. */
function AccountSection() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [leaving, setLeaving] = useState(false)

  return (
    <div className="space-y-3">
      {/* Keyed by the saved name: the field starts from it and resets when it changes. */}
      <NameForm key={me?.name ?? ''} saved={me?.name ?? null} />

      {me?.verified ? (
        <div className="space-y-2 rounded-lg border border-line bg-paper p-4">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck aria-hidden="true" className="size-4 text-olive dark:text-ink-1" strokeWidth={1.75} />
            {t('settings.account.signedIn')}
          </p>
          <p className="text-sm text-basalt/80">{t('settings.account.signedInHint')}</p>
          <button
            type="button"
            disabled={leaving}
            onClick={async () => {
              setLeaving(true)
              await signOut()
              window.location.assign('/map') // start over as a new guest
            }}
            className={`${buttonClass.secondary} w-full`}
          >
            {t('settings.account.signOut')}
          </button>
        </div>
      ) : (
        <div className="space-y-2 rounded-lg border border-line bg-paper p-4">
          <p className="text-sm text-basalt/80">{t('settings.account.guest')}</p>
          <div className="grid gap-2">
            <button
              type="button"
              disabled={!supabaseAuth || leaving}
              onClick={async () => {
                setLeaving(true)
                try {
                  await signInWithGoogle() // leaves the page for Google and comes back signed in
                } catch {
                  setLeaving(false)
                  toast.error(t('settings.account.signInError'))
                }
              }}
              className={`${buttonClass.secondary} w-full`}
            >
              {t('settings.account.google')}
            </button>
            <button type="button" disabled className={`${buttonClass.secondary} w-full`}>{t('settings.account.apple')}</button>
          </div>
          <p className="text-xs text-haze">{t(supabaseAuth ? 'settings.account.appleSoon' : 'settings.account.soon')}</p>
        </div>
      )}

      {confirmDelete ? (
        <div role="alertdialog" aria-labelledby="delete-title" className="space-y-3 rounded-lg border border-danger/40 bg-danger/5 p-4">
          <p id="delete-title" className="font-semibold text-danger">{t('settings.account.deleteTitle')}</p>
          <p className="text-sm text-basalt/80">{t('settings.account.deleteBody')}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setConfirmDelete(false)} className={buttonClass.secondary}>{t('settings.account.cancel')}</button>
            <button
              type="button"
              disabled={deleting}
              onClick={async () => {
                setDeleting(true)
                try {
                  await api.deleteAccount()
                  // Start over as a new player on this device.
                  await signOut()
                  for (const key of ['film-seen', 'checkin-queue']) localStorage.removeItem(key)
                  window.location.assign('/map')
                } catch {
                  setDeleting(false)
                  toast.error(t('settings.account.deleteError'))
                }
              }}
              className={`${buttonClass.secondary} border-danger text-danger`}
            >
              {t('settings.account.deleteConfirm')}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirmDelete(true)} className={`${buttonClass.ghost} w-full text-danger`}>
          <Trash2 aria-hidden="true" className="size-4" strokeWidth={1.75} />
          {t('settings.account.delete')}
        </button>
      )}
    </div>
  )
}

function NameForm({ saved }: { saved: string | null }) {
  const { t } = useTranslation()
  const rename = useUpdateMyName()
  const [name, setName] = useState(saved ?? '')
  const nameId = useId()
  const trimmed = name.trim()
  const canSave = saved !== null && trimmed.length >= 2 && trimmed.length <= 40 && trimmed !== saved

  return (
    <form
      className="space-y-2 rounded-lg border border-line bg-paper p-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (!canSave) return
        rename.mutate(trimmed, {
          onSuccess: () => toast(t('settings.account.nameSaved')),
          onError: () => toast.error(t('settings.account.nameError')),
        })
      }}
    >
      <label htmlFor={nameId} className="block text-sm font-semibold">{t('settings.account.name')}</label>
      <div className="flex gap-2">
        <input
          id={nameId}
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={40}
          autoComplete="nickname"
          className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-chalk px-3 text-basalt outline-none focus-visible:border-olive focus-visible:ring-2 focus-visible:ring-olive/20"
        />
        <button type="submit" disabled={!canSave || rename.isPending} className={buttonClass.dark}>
          {t('settings.account.save')}
        </button>
      </div>
      <p className="text-xs text-haze">{t('settings.account.nameHint')}</p>
    </form>
  )
}

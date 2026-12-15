import { ArrowLeft, ChevronRight, Store } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { useJoinBusiness, useMyBusinesses } from '../../api/businessHooks'
import { buttonClass } from '../../components/ui/button'
import { fx } from '../../lib/haptics'
import { ErrorText, RoleChip, Skeleton } from './ui'
import { inputClass, useBusinessT } from './cabinet'

/**
 * /business: the businesses this person works at. One business opens straight away; none shows how to get
 * access (an invite code from the owner, or a note to the LiwaGo team).
 */
export function BusinessHome() {
  const t = useBusinessT()
  const mine = useMyBusinesses()
  const [params] = useSearchParams()
  const items = mine.data?.items ?? []

  if (items.length === 1 && !params.has('all')) return <Navigate to={`/business/${items[0].id}`} replace />

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <Link to="/profile" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-olive dark:text-ink-1">
          <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
          {t('backToApp')}
        </Link>
        <h1 className="font-display text-2xl font-bold">{t('home.title')}</h1>
      </header>

      {mine.isPending ? (
        <Skeleton className="h-20" />
      ) : items.length > 0 ? (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
          {items.map((item) => (
            <li key={item.id}>
              <Link to={`/business/${item.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-chalk">
                <span className="grid size-10 shrink-0 place-items-center rounded-md bg-dune text-olive dark:text-ink-1">
                  <Store aria-hidden="true" className="size-5" strokeWidth={1.75} />
                </span>
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block truncate font-semibold">{item.name}</span>
                  <RoleChip role={item.role} />
                </span>
                <ChevronRight aria-hidden="true" className="size-5 text-haze rtl:-scale-x-100" strokeWidth={1.75} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-2 rounded-lg bg-dune p-5">
          <p className="font-semibold">{t('home.emptyTitle')}</p>
          <p className="text-sm text-basalt/80">{t('home.emptyBody')}</p>
        </div>
      )}

      <JoinForm />
    </div>
  )
}

function JoinForm() {
  const t = useBusinessT()
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const join = useJoinBusiness()

  return (
    <form
      className="space-y-3 rounded-lg border border-line bg-paper p-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (code.trim().length < 6) return
        join.mutate(code, {
          onSuccess: (business) => {
            fx.sparkle()
            navigate(`/business/${business.id}`)
          },
        })
      }}
    >
      <div className="space-y-1">
        <h2 className="font-semibold">{t('join.title')}</h2>
        <p className="text-sm text-haze">{t('join.body')}</p>
      </div>
      <input
        value={code}
        onChange={(event) => setCode(event.target.value)}
        aria-label={t('join.code')}
        placeholder={t('join.code')}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={40}
        className={`${inputClass} font-mono tracking-wider`}
      />
      <ErrorText error={join.error} />
      <button type="submit" disabled={code.trim().length < 6 || join.isPending} className={`${buttonClass.dark} w-full`}>
        {t('join.submit')}
      </button>
    </form>
  )
}

import { ArrowLeft, BarChart3, Percent, ScanLine, Store, Users } from 'lucide-react'
import { useMemo } from 'react'
import { Link, Navigate, NavLink, Outlet, useParams } from 'react-router'
import { useBusiness, useMyBusinesses } from '../../api/businessHooks'
import { ErrorText, RoleChip, Skeleton } from './ui'
import { useBusinessT } from './cabinet'
import type { CabinetContext } from './cabinet'

const sections = [
  { path: 'overview', Icon: BarChart3, ownerOnly: true },
  { path: 'till', Icon: ScanLine, ownerOnly: false },
  { path: 'discounts', Icon: Percent, ownerOnly: false },
  { path: 'team', Icon: Users, ownerOnly: true },
  { path: 'details', Icon: Store, ownerOnly: false },
] as const

/** /business/:id: the frame of one business: name, role, the sections; the section itself is the outlet. */
export function BusinessCabinet() {
  const t = useBusinessT()
  const { id = '' } = useParams()
  const business = useBusiness(id)
  const mine = useMyBusinesses()
  const thresholds = useMemo(() => mine.data?.levelThresholds ?? [], [mine.data])
  const context = useMemo<CabinetContext | null>(
    () =>
      business.data
        ? { business: business.data, thresholds, levelOf: (minXp) => thresholds.filter((xp) => xp <= minXp).length || 1 }
        : null,
    [business.data, thresholds],
  )
  const many = (mine.data?.items.length ?? 0) > 1

  if (business.isError) {
    return (
      <div className="space-y-4">
        <BackLink to="/business?all" label={t('backToApp')} />
        <ErrorText error={business.error} />
      </div>
    )
  }

  const role = business.data?.role
  const visible = sections.filter((section) => !section.ownerOnly || role === 'owner')

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <BackLink to={many ? '/business?all' : '/profile'} label={many ? t('allBusinesses') : t('backToApp')} />
        {business.data ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 dir="auto" className="font-display text-2xl leading-tight font-bold">{business.data.name}</h1>
            <RoleChip role={business.data.role} />
          </div>
        ) : (
          <Skeleton className="h-8 w-56" />
        )}
      </header>

      {role && (
        <nav aria-label={t('sectionsLabel')}>
          {/* Each tab as wide as its word: a long label (or a big system font) scrolls the row, never cuts a word. */}
          <ul className="no-scrollbar flex gap-1 overflow-x-auto overscroll-x-contain rounded-lg border border-line bg-paper p-1">
            {visible.map(({ path, Icon }) => (
              <li key={path} className="flex-1 shrink-0">
                <NavLink
                  to={path}
                  className={({ isActive }) =>
                    `flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors sm:min-h-10 sm:flex-row sm:gap-1.5 sm:text-sm ${
                      isActive ? 'bg-olive text-snow' : 'text-basalt hover:bg-chalk'
                    }`
                  }
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
                  <span className="text-center leading-tight whitespace-nowrap">{t(`section.${path}`)}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {context ? <Outlet context={context} /> : <Skeleton className="h-64" />}
    </div>
  )
}

/** The cabinet opens where the role works: the owner on the numbers, a cashier at the till. */
export function CabinetIndex() {
  const { id = '' } = useParams()
  const business = useBusiness(id)
  if (!business.data) return <Skeleton className="h-64" />
  return <Navigate to={business.data.role === 'owner' ? 'overview' : 'till'} replace />
}

function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-olive dark:text-ink-1">
      <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
      {label}
    </Link>
  )
}

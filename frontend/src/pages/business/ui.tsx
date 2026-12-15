import type { ReactNode } from 'react'
import { errorCode } from '../../api/businessHooks'
import type { BusinessProfile } from '../../types'
import { useBusinessT } from './cabinet'

export function Panel({ title, action, children, className = '' }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-line bg-paper p-4 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-semibold">{label}</span>
      {children}
      {hint && <span className="block text-xs text-haze">{hint}</span>}
    </label>
  )
}

/** A backend error as a sentence: by code, with a general fallback. */
export function ErrorText({ error }: { error: unknown }) {
  const t = useBusinessT()
  if (!error) return null
  const code = errorCode(error)
  return (
    <p role="alert" className="text-sm text-danger">
      {t([`errors.${code}`, 'errors.other'])}
    </p>
  )
}

export function Skeleton({ className = 'h-32' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-lg bg-dune/60 ${className}`} />
}

export function RoleChip({ role }: { role: BusinessProfile['role'] }) {
  const t = useBusinessT()
  return (
    <span className={`inline-flex rounded-sm px-2 py-0.5 text-xs font-semibold ${role === 'owner' ? 'bg-olive text-snow' : 'bg-dune text-basalt'}`}>
      {t(`role.${role}`)}
    </span>
  )
}

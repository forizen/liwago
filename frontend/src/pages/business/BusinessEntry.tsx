import { ChevronRight, KeyRound, Store } from 'lucide-react'
import { Link } from 'react-router'
import { useMyBusinesses } from '../../api/businessHooks'
import { buttonClass } from '../../components/ui/button'
import { useBusinessT } from './cabinet'

/** In the profile: the way into the cabinet, shown only to people who work at a partner business. */
export function BusinessEntry() {
  const t = useBusinessT()
  const mine = useMyBusinesses()
  const items = mine.data?.items ?? []
  if (items.length === 0) return null

  return (
    <Link to="/business" className="flex min-h-16 items-center gap-3 rounded-lg border border-line bg-paper px-4 py-3 hover:bg-chalk">
      <span className="grid size-10 shrink-0 place-items-center rounded-md bg-olive text-snow">
        <Store aria-hidden="true" className="size-5" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{t('entry.title')}</span>
        <span dir="auto" className="block truncate text-sm text-haze">{items.map((item) => item.name).join(', ')}</span>
      </span>
      <ChevronRight aria-hidden="true" className="size-5 text-haze rtl:-scale-x-100" strokeWidth={1.75} />
    </Link>
  )
}

/** In settings: staff of a partner business enter the owner's invite code here. */
export function BusinessJoinLink() {
  const t = useBusinessT()
  return (
    <Link to="/business?all" className={`${buttonClass.secondary} w-full justify-start`}>
      <KeyRound aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
      {t('entry.join')}
    </Link>
  )
}

import { useId } from 'react'
import type { ReactNode } from 'react'

interface SwitchRowProps {
  label: string
  description?: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
  icon?: ReactNode
}

/** A settings row with an on/off switch; the whole row is the hit area. */
export function SwitchRow({ label, description, checked, onChange, icon }: SwitchRowProps) {
  const labelId = useId()
  const descriptionId = useId()
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelId}
      aria-describedby={description ? descriptionId : undefined}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-chalk"
    >
      {icon && <span className="grid size-9 shrink-0 place-items-center rounded-full bg-dune text-olive dark:text-ink-1">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span id={labelId} className="block font-semibold text-basalt">{label}</span>
        {description && <span id={descriptionId} className="mt-0.5 block text-sm text-haze">{description}</span>}
      </span>
      <span
        aria-hidden="true"
        className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ease-out ${checked ? 'bg-olive dark:bg-signal' : 'bg-line'}`}
      >
        <span
          className={`absolute start-0.5 top-0.5 size-6 rounded-full bg-snow shadow-float transition-transform duration-200 ease-out ${checked ? 'translate-x-5 rtl:-translate-x-5' : ''}`}
        />
      </span>
    </button>
  )
}

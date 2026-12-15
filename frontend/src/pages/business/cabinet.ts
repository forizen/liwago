import { useTranslation } from 'react-i18next'
import { useOutletContext } from 'react-router'
import { BUSINESS_NS } from '../../i18n/business'
import type { BusinessProfile } from '../../types'

/** What every section of the cabinet gets from the cabinet frame. */
export interface CabinetContext {
  business: BusinessProfile
  thresholds: number[]
  levelOf: (minXp: number) => number
}

export const useCabinet = () => useOutletContext<CabinetContext>()
export const useBusinessT = () => useTranslation(BUSINESS_NS).t

export const inputClass =
  'min-h-11 w-full rounded-md border border-line bg-paper px-3 text-base text-basalt placeholder:text-haze focus:border-olive focus:outline-none focus-visible:ring-2 focus-visible:ring-olive/30 disabled:bg-chalk disabled:text-haze dark:focus:border-ink-1'

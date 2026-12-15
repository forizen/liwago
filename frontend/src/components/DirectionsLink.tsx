import { Navigation } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { LatLng } from '../types'
import { directionsUrl } from '../lib/geo'
import { buttonClass } from './ui/button'

export function DirectionsLink({ location, variant = 'dark' }: { location: LatLng; variant?: keyof typeof buttonClass }) {
  const { t } = useTranslation()
  return (
    <a href={directionsUrl(location)} target="_blank" rel="noopener noreferrer" className={buttonClass[variant]}>
      <Navigation aria-hidden="true" className="size-4" strokeWidth={1.75} />
      {t('common.directions')}
    </a>
  )
}

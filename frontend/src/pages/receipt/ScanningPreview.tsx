import { motion, useReducedMotion } from 'motion/react'
import { useTranslation } from 'react-i18next'

/** The photo the user picked; while the backend reads it, a scan line sweeps over it. */
export function ScanningPreview({ src, scanning }: { src: string; scanning: boolean }) {
  const { t } = useTranslation()
  const reduceMotion = useReducedMotion()

  return (
    <div className="relative overflow-hidden rounded-lg bg-night">
      <img src={src} alt={t('receipt.previewAlt')} className={`mx-auto max-h-[40dvh] w-full object-contain transition-opacity ${scanning ? 'opacity-60' : ''}`} />
      {scanning && (
        <>
          {!reduceMotion && (
            <motion.div
              aria-hidden="true"
              className="absolute inset-x-0 h-24 bg-gradient-to-b from-transparent via-signal/35 to-transparent"
              initial={{ top: '-25%' }}
              animate={{ top: '100%' }}
              transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut', repeatType: 'reverse' }}
            />
          )}
          <p role="status" className="absolute inset-x-0 bottom-0 bg-night/80 px-4 py-3 text-center text-sm font-medium text-snow">
            {t('receipt.reading')}
          </p>
        </>
      )}
    </div>
  )
}

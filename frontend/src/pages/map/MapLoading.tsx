import { useTranslation } from 'react-i18next'

/**
 * What stands in for the map until its first tiles are drawn: the code chunk, the style, the terrain and
 * the first tiles take a few seconds on a phone network, and an empty dark screen read as broken.
 * Contour lines (the expedition-map texture) with a status pill, in the same spot the place-list status uses.
 * `leaving` fades it out once the map is there.
 */
export function MapLoading({ leaving = false }: { leaving?: boolean }) {
  const { t } = useTranslation()
  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none absolute inset-0 z-[1] overflow-hidden bg-chalk transition-opacity duration-500 ease-out ${leaving ? 'opacity-0' : 'opacity-100'}`}
    >
      <svg aria-hidden="true" viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full text-dune-deep">
        <g fill="none" stroke="currentColor" strokeWidth="1.2" className="motion-safe:animate-breathe">
          {contours.map((d, i) => (
            <path key={i} d={d} pathLength={1} className="drawable animate-draw" style={{ animationDelay: `${i * 90}ms` }} />
          ))}
        </g>
      </svg>
      <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center">
        <p className="flex items-center gap-2.5 rounded-full bg-paper py-2 ps-3 pe-4 text-sm font-medium text-basalt shadow-float">
          <span aria-hidden="true" className="relative grid size-4 place-items-center">
            <span className="absolute inset-0 rounded-full border-2 border-line" />
            <span className="absolute inset-0 rounded-full border-2 border-transparent border-t-signal motion-safe:animate-spin" />
          </span>
          {t('map.loadingMap')}
        </p>
      </div>
    </div>
  )
}

// Dune contours around a ridge a little above the middle of the screen.
const contours = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
  const y = 250 + i * 44
  const s = 22 + i * 6
  return `M -20 ${y} C 80 ${y - s}, 140 ${y + s}, 210 ${y - s * 0.4} S 330 ${y + s}, 420 ${y - s * 0.6}`
})

// The business cabinet, loaded on demand: owners and cashiers of partner businesses.
import { Outlet } from 'react-router'

export { BusinessCabinet, CabinetIndex } from './BusinessCabinet'
export { BusinessHome } from './BusinessHome'
export { Details } from './Details'
export { Discounts } from './Discounts'
export { Overview } from './Overview'
export { Team } from './Team'
export { Till } from './Till'

/** A work tool, not the tourist app: no tabs and no intro film, the same width rules as the app. */
export function BusinessLayout() {
  return (
    <div className="mx-auto min-h-dvh max-w-3xl px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
      <Outlet />
    </div>
  )
}

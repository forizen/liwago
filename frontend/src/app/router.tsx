import { createBrowserRouter, Navigate } from 'react-router'
import { lazy, Suspense } from 'react'
import { MapLoading } from '../pages/map/MapLoading'
import { PlacePage } from '../pages/place/PlacePage'
import { CardPage } from '../pages/card/CardPage'
import { ProfilePage } from '../pages/profile/ProfilePage'
import { LevelsPage } from '../pages/levels/LevelsPage'
import { StampsPage } from '../pages/passport/StampsPage'
import { ScanPage } from '../pages/scan/ScanPage'
import { SettingsPage } from '../pages/settings/SettingsPage'
import { ReceiptPage } from '../pages/receipt/ReceiptPage'
import { RouteDetailPage } from '../pages/route-detail/RouteDetailPage'
import { RoutesPage } from '../pages/routes/RoutesPage'
import { TopPage } from '../pages/top/TopPage'
import { FriendAddPage } from '../pages/friends/FriendAddPage'
import { FriendPage } from '../pages/friends/FriendPage'
import { AppLayout } from './layout'
import { RouteError } from './RouteError'

const business = () => import('../pages/business')
const section = (name: 'BusinessHome' | 'BusinessCabinet' | 'CabinetIndex' | 'Overview' | 'Till' | 'Discounts' | 'Team' | 'Details') =>
  async () => ({ Component: (await business())[name] })

const legal = () => import('../pages/legal/LegalPage')

const MapPage = lazy(() => import('../pages/map/MapPage').then(({ MapPage }) => ({ default: MapPage })))

export const router = createBrowserRouter([
  // The cashier's page: opened from a customer's QR, outside the app (no tabs, no intro film).
  { path: 'scan', Component: ScanPage, ErrorBoundary: RouteError },
  // The Privacy Policy and the Terms of Use: outside the app too, so a link opens the text straight away.
  { path: 'privacy', lazy: async () => ({ Component: (await legal()).PrivacyPage }), ErrorBoundary: RouteError },
  { path: 'terms', lazy: async () => ({ Component: (await legal()).TermsPage }), ErrorBoundary: RouteError },
  // The business cabinet: a work tool for owners and cashiers, outside the tourist layout too.
  {
    path: 'business',
    lazy: async () => ({ Component: (await business()).BusinessLayout }),
    ErrorBoundary: RouteError,
    children: [
      { index: true, lazy: section('BusinessHome') },
      {
        path: ':id',
        lazy: section('BusinessCabinet'),
        children: [
          { index: true, lazy: section('CabinetIndex') },
          { path: 'overview', lazy: section('Overview') },
          { path: 'till', lazy: section('Till') },
          { path: 'discounts', lazy: section('Discounts') },
          { path: 'team', lazy: section('Team') },
          { path: 'details', lazy: section('Details') },
        ],
      },
    ],
  },
  {
    Component: AppLayout,
    ErrorBoundary: RouteError,
    children: [
      { index: true, element: <Navigate to="/map" replace /> },
      {
        path: 'map',
        handle: 'full-bleed',
        element: <Suspense fallback={<MapLoading />}><MapPage /></Suspense>,
      },
      // The passport lives inside the profile now; old links land there.
      { path: 'passport', element: <Navigate to="/profile" replace /> },
      { path: 'routes', Component: RoutesPage },
      { path: 'routes/:id', Component: RouteDetailPage },
      { path: 'top', Component: TopPage },
      { path: 'profile', Component: ProfilePage },
      { path: 'levels', Component: LevelsPage },
      { path: 'stamps', Component: StampsPage },
      { path: 'settings', Component: SettingsPage },
      { path: 'card', Component: CardPage },
      { path: 'place/:id', Component: PlacePage },
      { path: 'receipt/new', Component: ReceiptPage },
      { path: 'friends/add', Component: FriendAddPage },
      { path: 'friends/:id', Component: FriendPage },
    ],
  },
])

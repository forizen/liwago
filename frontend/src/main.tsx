import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { AppProviders } from './app/providers'
import { router } from './app/router'
import { installMotionHaptics } from './lib/motionHaptics'
import { installTheme } from './lib/theme'
import { i18nReady } from './i18n'
import '@fontsource-variable/ibm-plex-sans'
import '@fontsource-variable/unbounded'
import '@fontsource-variable/reem-kufi'
import '@fontsource/ibm-plex-sans-arabic/400.css'
import '@fontsource/ibm-plex-sans-arabic/500.css'
import '@fontsource/ibm-plex-sans-arabic/600.css'
import '@fontsource/ibm-plex-sans-arabic/700.css'
import './index.css'

installTheme()
installMotionHaptics()

// After a deploy the new service worker takes over at once (autoUpdate); reload a single time so the page
// itself is the new version too, not only the next launch. Not on the very first install (no controller yet).
if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
  let reloaded = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return
    reloaded = true
    window.location.reload()
  })
}

void i18nReady.then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>
    </StrictMode>,
  )
})

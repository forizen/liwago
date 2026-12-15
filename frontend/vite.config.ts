import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0') },
  build: {
    rollupOptions: {
      output: {
        chunkFileNames: ({ facadeModuleId }) => facadeModuleId?.includes('/src/i18n/locales/')
          ? 'assets/locales/[name]-[hash].js'
          : 'assets/[name]-[hash].js',
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // A new deploy takes over at the next launch by itself: there is no "update available" prompt in the app,
      // and with the default (prompt) iOS kept serving the old version for as long as the app lived.
      registerType: 'autoUpdate',
      workbox: {
        clientsClaim: true,
        skipWaiting: true,
        // Pages the app does not own: the admin panel (its own home-screen app), the API and photos. Without
        // this the app's offline fallback answered a visit to /panel/ with the app itself.
        navigateFallbackDenylist: [/^\/panel/, /^\/api\//, /^\/media\//],
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        globIgnores: ['assets/locales/**', '**/node_modules/**/*'],
        runtimeCaching: [{
          urlPattern: ({ sameOrigin, url }) => sameOrigin && url.pathname.includes('/assets/locales/'),
          handler: 'CacheFirst',
          options: { cacheName: 'liwago-locales', expiration: { maxEntries: 52 } },
        }],
      },
      manifest: {
        name: 'LiwaGo',
        short_name: 'LiwaGo',
        display: 'standalone',
        theme_color: '#fafaf7',
        background_color: '#fafaf7',
        start_url: '/map',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  server: {
    // Backend (backend/, FastAPI on :8000). Same origin in dev, so no CORS setup needed.
    // Place photos are served by the backend at /media (outside /api/v1), the admin panel at /panel.
    proxy: { '/api': 'http://localhost:8000', '/media': 'http://localhost:8000', '/panel': 'http://localhost:8000' },
  },
})

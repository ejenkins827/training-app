import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import { VitePWA } from 'vite-plugin-pwa'

// BASE is the URL path the app is served from. GitHub Pages serves it at /training-app/.
const base = process.env.BASE ?? '/training-app/'

export default defineConfig({
  base,
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png', 'icon.svg'],
      manifest: {
        name: 'Lift',
        short_name: 'Lift',
        description: 'Personal strength-training companion',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0e1113',
        theme_color: '#0e1113',
        start_url: base,
        scope: base,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,json}'] }
    })
  ],
  test: { environment: 'node' }
} as any)

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // A hand-written worker source (src/sw.ts): navigations are network-first with the
      // offline page as the failure fallback, which generateSW's navigateFallback
      // cannot express (it serves the precached fallback for every navigation).
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      // src/pwa.ts registers the worker itself with workbox-window, so no tag here.
      injectRegister: false,
      manifest: {
        name: 'Orange DigiTwin',
        short_name: 'DigiTwin',
        description: 'A simulated digital twin of Nagpur with its metro.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#f4f6fa',
        theme_color: '#2b5cd9',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          // The 512 icon is also maskable: its mark fits the 80% safe circle.
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        // Only the asset list feeds src/sw.ts; cache policies live in that file.
        // API answers are never cached: deliberately no runtime caching for /api.
        globPatterns: ['**/*.{js,css,html,png,svg,ico,webmanifest}'],
      },
    }),
  ],
  build: {
    outDir: 'dist',
    rollupOptions: {
      output: {
        // Split the heavy libraries into their own chunks so the entry stays
        // small and each library can be cached on its own. Most specific test
        // first: the first group that matches wins. Each group matches only
        // the modules its test names: without includeDependenciesRecursively
        // the first group swallows its dependencies too, pulling react into
        // the charts chunk.
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules\/three\//, includeDependenciesRecursively: false },
            { name: 'charts', test: /node_modules\/(recharts|d3-[^/]+|victory[^/]*|redux|immer|reselect|@reduxjs)\//, includeDependenciesRecursively: false },
            { name: 'react', test: /node_modules\/(react|react-dom|scheduler|use-sync-external-store)\//, includeDependenciesRecursively: false },
            { name: 'router', test: /node_modules\/react-router/, includeDependenciesRecursively: false },
            { name: 'query', test: /node_modules\/@tanstack\//, includeDependenciesRecursively: false },
            { name: 'icons', test: /node_modules\/lucide-react\//, includeDependenciesRecursively: false },
            { name: 'vendor', test: /node_modules/, includeDependenciesRecursively: false },
          ],
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8080',
    },
  },
})
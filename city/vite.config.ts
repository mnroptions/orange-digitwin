import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// A static site without a server: relative addresses, so it works in any folder (GitHub Pages).
export default defineConfig({ root: import.meta.dirname, base: './', plugins: [react(), tailwindcss()], build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 900 } })

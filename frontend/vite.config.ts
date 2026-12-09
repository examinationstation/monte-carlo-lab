import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Snapshot builds are hosted as static files from any folder, so every asset path is relative.
  base: process.env.VITE_SNAPSHOT === '1' ? './' : '/',
  build: {
    // plotly.js-dist-min is one ~4.7 MB lazy chunk by design; the limit sits just above it so the
    // warning fires for anything else that grows (budgets are enforced by scripts/check-bundle.mjs).
    chunkSizeWarningLimit: 4700,
  },
  server: {
    port: 5173,
    strictPort: true,
    // Playwright writes traces and screenshots under frontend/; watching them made Vite full-reload
    // pages mid-test and caused random e2e failures.
    watch: { ignored: ['**/test-results*/**', '**/playwright-report/**', '**/e2e/screens/**'] },
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        ws: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
  },
})

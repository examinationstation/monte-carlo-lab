# Wave 13 frontend stack (before redesign)

- Framework: React 19 + TypeScript 5.9, Vite 8 (`@vitejs/plugin-react`), hash routing (`#/<view id>`, `src/views/meta.ts`), no router lib.
- Charts: Plotly (`plotly.js-dist-min` 4.3 via `react-plotly.js`); WebGL/3D views also go through Plotly (`src/charts/*`, theme in `charts/plotTheme.ts`).
- CSS: Tailwind CSS 4 (`@tailwindcss/vite`) plus a hand-written token/theme sheet `src/theme.css` (dark and light via `omega-theme` localStorage key); utility classes like `glass`, `field`, `num`.
- Fonts (fontsource, self-hosted): Inter Variable (UI), JetBrains Mono Variable (numbers), Space Grotesk (display).
- State: zustand 5 (`src/state/simStore.ts`, `uiStore.ts`, `resultStore.ts`); server state and jobs via @tanstack/react-query 5 and a custom `api/useJob.ts` (sync, background, WS progress).
- Motion and icons: framer-motion 14; lucide-react.
- API types are generated (`npm run gen:types`, openapi-typescript); API client `src/api/client.ts`, base `/api` (Vite proxy to :8000).
- Tests: vitest + Testing Library (unit), Playwright with system Edge (`e2e/`, `playwright.config.ts`); lint: oxlint.

import { defineConfig } from '@playwright/test'

// Uses the system Microsoft Edge (no browser download). Both servers are started
// directly; reuseExistingServer lets a running dev stack be reused.
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  timeout: 60_000,
  workers: 1,
  reporter: [['list']],
  use: {
    channel: 'msedge',
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'edge' }],
  webServer: [
    {
      command: '.venv\\Scripts\\python.exe -m uvicorn api.main:app --port 8000',
      cwd: '../backend',
      url: 'http://localhost:8000/health',
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: 'npm run dev',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
})

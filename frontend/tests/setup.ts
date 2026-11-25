import '@testing-library/jest-dom/vitest'
import { beforeEach } from 'vitest'

// Home is the default view since Wave 8. Legacy tests that render <App /> and expect the Path Fan form
// start from #/simulate; a test that wants the real default sets `window.location.hash = ''` in its own
// beforeEach / body (which runs after this hook).
beforeEach(() => {
  if (!window.location.hash) window.location.hash = '#/simulate'
})

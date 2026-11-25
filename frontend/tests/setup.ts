import '@testing-library/jest-dom/vitest'
import { beforeEach } from 'vitest'

// Home is the default view since Wave 8. Legacy tests that render <App /> and expect the Path Fan form
// start from #/simulate; a test that wants the real default sets `window.location.hash = ''` in its own
// beforeEach / body (which runs after this hook).
beforeEach(() => {
  if (!window.location.hash) window.location.hash = '#/simulate'
})

// jsdom has no canvas: getContext() would only log "Not implemented" and return null. Return null quietly
// (the backdrop and detectWebGL both handle it). Tests that need a context spy on this method themselves.
HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext']

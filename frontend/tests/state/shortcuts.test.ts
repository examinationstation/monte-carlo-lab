import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { isTypingTarget, listShortcuts, matchKeys, registerShortcut, STATIC_SHORTCUTS, subscribeShortcuts, useShortcut, type ShortcutDef } from '../../src/state/shortcuts'

const ev = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
const fire = (init: KeyboardEventInit, target: Element = document.body) => {
  const e = ev(init)
  target.dispatchEvent(e)
  return e
}
const def = (o: Partial<ShortcutDef> & { id: string; keys: string }): ShortcutDef => ({ label: o.id, group: 'Simulator', run: vi.fn(), ...o })

const offs: (() => void)[] = []
const reg = (d: ShortcutDef) => {
  const off = registerShortcut(d)
  offs.push(off)
  return off
}
afterEach(() => {
  offs.splice(0).forEach((f) => f())
  document.body.innerHTML = ''
})

describe('matchKeys', () => {
  test('plain, case insensitive, exact modifiers', () => {
    expect(matchKeys(ev({ key: 'r' }), 'R')).toBe(true)
    expect(matchKeys(ev({ key: 'R' }), 'R')).toBe(true)
    expect(matchKeys(ev({ key: 'R', shiftKey: true }), 'Shift+R')).toBe(true)
    expect(matchKeys(ev({ key: 'r', shiftKey: true }), 'R')).toBe(false)
    expect(matchKeys(ev({ key: 'r' }), 'Shift+R')).toBe(false)
    expect(matchKeys(ev({ key: 'r', ctrlKey: true }), 'R')).toBe(false)
    expect(matchKeys(ev({ key: 'r', altKey: true }), 'R')).toBe(false)
    expect(matchKeys(ev({ key: 'v' }), 'V')).toBe(true)
    expect(matchKeys(ev({ key: 'x' }), 'V')).toBe(false)
  })
  test('Ctrl matches Ctrl or Meta', () => {
    expect(matchKeys(ev({ key: 'Enter', ctrlKey: true }), 'Ctrl+Enter')).toBe(true)
    expect(matchKeys(ev({ key: 'Enter', metaKey: true }), 'Ctrl+Enter')).toBe(true)
    expect(matchKeys(ev({ key: 'Enter' }), 'Ctrl+Enter')).toBe(false)
    expect(matchKeys(ev({ key: 'Enter', ctrlKey: true, shiftKey: true }), 'Ctrl+Enter')).toBe(false)
  })
})

describe('isTypingTarget', () => {
  test.each([
    ['<input type="text">', true], ['<input>', true], ['<input type="search">', true], ['<textarea></textarea>', true], ['<select></select>', true],
    ['<input type="checkbox">', false], ['<input type="range">', false], ['<button></button>', false], ['<div></div>', false],
    ['<div role="textbox"></div>', true], ['<div role="combobox"></div>', true],
  ])('%s is %s', (html, want) => {
    document.body.innerHTML = html
    expect(isTypingTarget(document.body.firstElementChild)).toBe(want)
  })
  test('null', () => expect(isTypingTarget(null)).toBe(false))
})

describe('registry', () => {
  test('runs a match once and prevents default', () => {
    const d = def({ id: 'run', keys: 'R' })
    reg(d)
    const e = fire({ key: 'r' })
    expect(d.run).toHaveBeenCalledTimes(1)
    expect(e.defaultPrevented).toBe(true)
  })

  test('single keys are ignored while typing unless allowInInputs', () => {
    document.body.innerHTML = '<input id="i">'
    const input = document.getElementById('i') as HTMLInputElement
    const a = def({ id: 'a', keys: 'R' })
    const b = def({ id: 'b', keys: 'Ctrl+Enter', allowInInputs: true })
    const c = def({ id: 'c', keys: 'V', allowInInputs: true })
    ;[a, b, c].forEach(reg)
    fire({ key: 'r' }, input)
    fire({ key: 'Enter', ctrlKey: true }, input)
    fire({ key: 'v' }, input)
    expect(a.run).not.toHaveBeenCalled()
    expect(b.run).toHaveBeenCalledTimes(1)
    expect(c.run).toHaveBeenCalledTimes(1)
  })

  test('ignores defaultPrevented events', () => {
    const d = def({ id: 'x', keys: 'R' })
    reg(d)
    const stop = (e: Event) => e.preventDefault()
    window.addEventListener('keydown', stop, { capture: true })
    fire({ key: 'r' })
    window.removeEventListener('keydown', stop, { capture: true })
    expect(d.run).not.toHaveBeenCalled()
  })

  test('ignores events while a modal dialog is open', () => {
    const d = def({ id: 'x', keys: 'R' })
    reg(d)
    document.body.innerHTML = '<div role="dialog" aria-modal="true"></div>'
    fire({ key: 'r' })
    expect(d.run).not.toHaveBeenCalled()
    document.body.innerHTML = '<div role="dialog"></div>'
    fire({ key: 'r' })
    expect(d.run).toHaveBeenCalledTimes(1)
  })

  test('enabled() false skips', () => {
    const d = def({ id: 'x', keys: 'R', enabled: () => false })
    reg(d)
    fire({ key: 'r' })
    expect(d.run).not.toHaveBeenCalled()
  })

  test('unregister stops it and one listener serves all (installed lazily)', () => {
    const add = vi.spyOn(window, 'addEventListener')
    const rm = vi.spyOn(window, 'removeEventListener')
    const a = def({ id: 'a', keys: 'R' })
    const b = def({ id: 'b', keys: 'V' })
    const offA = registerShortcut(a)
    const offB = registerShortcut(b)
    expect(add.mock.calls.filter((c) => c[0] === 'keydown')).toHaveLength(1)
    offA()
    fire({ key: 'r' })
    fire({ key: 'v' })
    expect(a.run).not.toHaveBeenCalled()
    expect(b.run).toHaveBeenCalledTimes(1)
    offB()
    offB()
    expect(rm.mock.calls.filter((c) => c[0] === 'keydown')).toHaveLength(1)
    fire({ key: 'v' })
    expect(b.run).toHaveBeenCalledTimes(1)
    add.mockRestore()
    rm.mockRestore()
  })

  test('listShortcuts: static plus registered, deduped by keys and label', () => {
    expect(listShortcuts()).toEqual(STATIC_SHORTCUTS)
    reg(def({ id: 'a', keys: 'R', label: 'Run' }))
    reg(def({ id: 'b', keys: 'R', label: 'Run' }))
    reg(def({ id: 'c', keys: 'Shift+R', label: 'Reset inputs' }))
    const l = listShortcuts()
    expect(l.filter((s) => s.keys === 'R')).toHaveLength(1)
    expect(l.find((s) => s.keys === 'Shift+R')).toMatchObject({ label: 'Reset inputs', group: 'Simulator' })
    expect(l).toHaveLength(STATIC_SHORTCUTS.length + 2)
  })

  test('subscribeShortcuts notifies on register and unregister', () => {
    const cb = vi.fn()
    const un = subscribeShortcuts(cb)
    const off = registerShortcut(def({ id: 'a', keys: 'R' }))
    off()
    expect(cb).toHaveBeenCalledTimes(2)
    un()
    registerShortcut(def({ id: 'b', keys: 'R' }))()
    expect(cb).toHaveBeenCalledTimes(2)
  })

  test('static list has the documented entries', () => {
    expect(STATIC_SHORTCUTS.map((s) => s.keys)).toEqual(['Ctrl+K', 'Alt+1 to Alt+0', '?', 'Esc'])
  })
})

describe('useShortcut', () => {
  test('uses the latest run, unregisters on unmount, null registers nothing', () => {
    const first = vi.fn()
    const second = vi.fn()
    const { rerender, unmount } = renderHook(({ run }) => useShortcut({ id: 'h', keys: 'R', label: 'Run', group: 'Simulator', run }), { initialProps: { run: first } })
    rerender({ run: second })
    fire({ key: 'r' })
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
    expect(listShortcuts().some((s) => s.keys === 'R')).toBe(true)
    unmount()
    expect(listShortcuts().some((s) => s.keys === 'R')).toBe(false)
    renderHook(() => useShortcut(null))
    expect(listShortcuts()).toHaveLength(STATIC_SHORTCUTS.length)
  })
})

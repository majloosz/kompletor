// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { FormularzStatusow } from './formularz'

vi.mock('./akcje', () => ({ zapiszStatusyAkcja: vi.fn() }))

it('wczytuje układ do formularza i pozwala go cofnąć przed zapisem', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const div = document.createElement('div')
  const root = createRoot(div)
  try {
    await act(() => root.render(createElement(FormularzStatusow, { statusy: [], grupy: [] })))
    const form = div.querySelector('form')!
    const przycisk = [...div.querySelectorAll('button')].find((b) => b.textContent?.includes('Wczytaj układ'))!
    await act(() => przycisk.click())
    const dane = new FormData(form)
    expect(dane.getAll('grupa-nazwa')).toContain('Techniczne')
    expect(dane.getAll('status-nazwa')).toContain('Utworzono ZK')
    expect(dane.get('zmiany')).toBe('tak')
    await act(() => form.reset())
    expect(new FormData(form).getAll('status-nazwa')).toEqual([])
  } finally {
    await act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

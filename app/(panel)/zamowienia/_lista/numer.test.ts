// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { NumerZamowienia } from './numer'

it('kliknięcie numeru kopiuje tylko jego pełną wartość, nawet gdy nagłówek skraca UUID', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  const kontener = document.createElement('div')
  const root = createRoot(kontener)
  const uuid = '8a253250-f60c-11f1-b548-fb1bbe8355ec'
  try {
    act(() => root.render(h('div', null,
      h(NumerZamowienia, { etykieta: 'Kompletor', numer: '201001' }),
      h(NumerZamowienia, { etykieta: 'ALG', numer: uuid, tekst: '8a253250-…' }),
    )))
    for (const przycisk of kontener.querySelectorAll('button')) {
      await act(async () => przycisk.click())
      expect(przycisk.textContent).toContain('Skopiowano')
    }
    expect(writeText.mock.calls).toEqual([['201001'], [uuid]])
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

// @vitest-environment jsdom
import { act, createElement as h, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { PozycjaMenu } from '@/lib/panel/nawigacja'
import { Menu } from './menu'

vi.mock('next/navigation', () => ({ usePathname: () => '/zamowienia', useSearchParams: () => new URLSearchParams(location.search) }))
vi.mock('next/link', () => ({
  default: ({ href, children, onNavigate }: { href: string; children: ReactNode; onNavigate?: () => void }) =>
    h('a', { href, onClick: (e) => { e.preventDefault(); onNavigate?.(); history.pushState({}, '', href) } }, children),
}))
vi.mock('./pasek-gorny', () => ({ PasekGorny: () => null }))
vi.mock('./menu-na-biezaco', () => ({ useMenuNaBiezaco: (menu: unknown) => menu }))

const grupa = (klucz: string, zwinietaNaStart: boolean): PozycjaMenu => ({
  href: '/zamowienia?widok=wszystkie&sg=' + klucz,
  etykieta: klucz,
  widok: { widok: 'wszystkie', sg: klucz },
  grupaStatusow: { klucz, zwinietaNaStart },
  dzieci: [{ href: '/zamowienia?sf=' + klucz, etykieta: 'Status ' + klucz, dzieci: [] }],
})

it('wybór kolejnej grupy zachowuje poprzednią do ręcznego zwinięcia', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const div = document.createElement('div')
  const root = createRoot(div)
  const render = () => act(() => root.render(h(Menu, {
    konto: { firma: { id: 'f', nazwa: 'Firma' }, firmy: [], imie: '', rola: '', gestosc: 'gesto', motyw: 'auto' },
    menu: [{ sekcja: 'zamowienia', pozycje: [{ href: '/zamowienia', etykieta: 'Zamówienia', dzieci: [grupa('Techniczne', true), grupa('Pozostale', false)] }] }],
    children: null,
  })))
  try {
    await render()
    for (const nazwa of ['Techniczne', 'Pozostale', 'Pozostale']) {
      await act(() => div.querySelector<HTMLAnchorElement>(`a[href$="sg=${nazwa}"]`)!.click())
      await render()
    }
    expect(div.textContent).toContain('Status Techniczne')
    expect(div.textContent).toContain('Status Pozostale')
    expect(localStorage.getItem('kompletor:menu-grupy:f')).toBe('["Pozostale"]')
    await act(() => div.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')!.click())
    expect(div.textContent).not.toContain('Status Techniczne')
  } finally {
    await act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

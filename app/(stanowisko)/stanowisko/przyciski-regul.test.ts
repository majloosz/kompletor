// @vitest-environment jsdom
// Przyciski reguł na stanowisku (błędy przycisków gabarytów, 2026-12-18):
//  1. po błędzie przewoźnika ekran pokazuje błąd, a ponowne kliknięcie idzie z NOWYM kluczem (naprawdę ponawia);
//     po sukcesie klucz zostaje (powtórka nie zdubluje przesyłki);
//  2. kliknięcie niesie stanowisko druku tego komputera (etykieta na stanowisko operatora);
//  3. przycisk, który nadaje/drukuje, idzie przez `onOperacja` jak zwykłe nadanie (wstrzymanie następnej paczki).
import { createElement as h, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PrzyciskiRegulStanowiska } from './przyciski-regul'
import { wynikKliknieciaReguly } from './przyciski-regul-wynik'

const akcje = vi.hoisted(() => ({
  przyciskiStanowiska: vi.fn(),
  kliknijNaStanowisku: vi.fn(),
}))
vi.mock('./akcje-automaty', () => akcje)
vi.mock('@/app/(panel)/_komponenty/nadanie-przesylki', () => ({
  zapamietaneStanowisko: (lista: { id: string }[] | null) => (lista?.length ? lista[lista.length - 1]!.id : null),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let el: HTMLDivElement
beforeEach(() => {
  el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
  akcje.przyciskiStanowiska.mockReset()
  akcje.kliknijNaStanowisku.mockReset()
})
afterEach(() => {
  act(() => root.unmount())
  el.remove()
})

const GABARYT_A = { regulaId: 'r-a', etykieta: 'Gabaryt A', powod: null, nadaje: true }
const GWIAZDKA = { regulaId: 'r-g', etykieta: 'Gwiazdka', powod: null, nadaje: false }

async function render(props: Partial<Parameters<typeof PrzyciskiRegulStanowiska>[0]> = {}) {
  await act(async () => {
    root.render(h(PrzyciskiRegulStanowiska, { orderId: 'o1', ...props }))
  })
}
const przycisk = (tekst: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === tekst)!
async function kliknij(tekst: string) {
  await act(async () => {
    przycisk(tekst).click()
  })
}
const status = () => el.querySelector('[role="status"]')?.textContent ?? null

describe('wynikKliknieciaReguly', () => {
  it('błąd: tekst błędu i nowy klucz; sukces: „zrobione” i ten sam klucz', () => {
    expect(wynikKliknieciaReguly('Gabaryt A', { blad: 'InPost: odmowa' })).toEqual({ ok: false, tekst: 'Gabaryt A: InPost: odmowa', nowyKlucz: true })
    expect(wynikKliknieciaReguly('Gabaryt A', { blad: null })).toEqual({ ok: true, tekst: 'Gabaryt A: zrobione.', nowyKlucz: false })
  })
})

describe('PrzyciskiRegulStanowiska', () => {
  it('błąd 1: po błędzie przewoźnika błąd na ekranie i ponowienie z nowym kluczem; po sukcesie klucz zostaje', async () => {
    akcje.przyciskiStanowiska.mockResolvedValue([GABARYT_A])
    akcje.kliknijNaStanowisku.mockResolvedValueOnce({ blad: 'InPost: odmowa' }).mockResolvedValueOnce({ blad: null }).mockResolvedValueOnce({ blad: null })
    await render()
    await kliknij('Gabaryt A')
    expect(status()).toBe('Gabaryt A: InPost: odmowa')
    expect(status()).not.toMatch(/zrobione/)
    await kliknij('Gabaryt A')
    expect(status()).toBe('Gabaryt A: zrobione.')
    await kliknij('Gabaryt A')
    const klucze = akcje.kliknijNaStanowisku.mock.calls.map((c) => c[2] as string)
    expect(klucze[0]).toMatch(/^[0-9a-f]{24}$/)
    expect(klucze[1]).not.toBe(klucze[0])
    expect(klucze[2]).toBe(klucze[1])
  })

  it('błąd 2: kliknięcie niesie stanowisko druku tego komputera', async () => {
    akcje.przyciskiStanowiska.mockResolvedValue([GABARYT_A])
    akcje.kliknijNaStanowisku.mockResolvedValue({ blad: null })
    await render({ stanowiska: [{ id: 'st-stare' }, { id: 'st-operatora' }] })
    await kliknij('Gabaryt A')
    expect(akcje.kliknijNaStanowisku).toHaveBeenCalledWith('o1', 'r-a', expect.any(String), 'st-operatora')
  })

  it('błąd 3: przycisk z nadaniem wstrzymuje następną paczkę jak zwykłe nadanie (start → wynik)', async () => {
    akcje.przyciskiStanowiska.mockResolvedValue([GABARYT_A, GWIAZDKA])
    akcje.kliknijNaStanowisku.mockResolvedValue({ blad: null })
    const onOperacja = vi.fn(() => true)
    await render({ onOperacja })
    await kliknij('Gabaryt A')
    expect(onOperacja.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['start', 'wynik'])
    // przycisk bez przesyłki i etykiety (np. gwiazdka) nie wstrzymuje
    onOperacja.mockClear()
    await kliknij('Gwiazdka')
    expect(onOperacja).not.toHaveBeenCalled()
    expect(akcje.kliknijNaStanowisku).toHaveBeenCalledTimes(2)
  })

  it('błąd 3: stanowisko odmawia startu (brak połączenia) = nic nie idzie do serwera; zerwane połączenie = „przerwane”', async () => {
    akcje.przyciskiStanowiska.mockResolvedValue([GABARYT_A])
    const onOperacja = vi.fn((): boolean => false)
    await render({ onOperacja })
    await kliknij('Gabaryt A')
    expect(akcje.kliknijNaStanowisku).not.toHaveBeenCalled()
    onOperacja.mockImplementation(() => true)
    akcje.kliknijNaStanowisku.mockRejectedValueOnce(new Error('sieć'))
    await kliknij('Gabaryt A')
    expect(onOperacja.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['start', 'start', 'przerwane'])
  })
})

// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { Prisma } from '@prisma/client'
import type { PickupScheduleT } from '@/lib/pakowanie/harmonogram'
import { FormularzPrzewoznikow } from './formularz'
import { pickupSettings, saveCarrierPickup } from '@/lib/pakowanie/dane'
import { regulyPrzewoznikow, zapiszRegulyPrzewoznikow } from '@/lib/wysylka/reguly'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/adaptery/domyslne', () => ({ defaultRegistry: () => ({}) }))
vi.mock('@/lib/panel/kontekst', () => ({ requirePermission: async () => ({ db: {}, user: { id: 'u' } }) }))
vi.mock('@/lib/pakowanie/dane', () => ({ pickupSettings: vi.fn(), saveCarrierPickup: vi.fn() }))
vi.mock('@/lib/wysylka/konta', () => ({ kontaPrzewoznikow: vi.fn() }))
vi.mock('@/lib/wysylka/reguly', () => ({
  RegulyError: class extends Error { constructor(message: string, public pole?: string) { super(message) } }, regulyPrzewoznikow: vi.fn(), zapiszRegulyPrzewoznikow: vi.fn(), opisPrzeniesienia: vi.fn(),
}))

it('zapisuje odbiory, zachowuje je przy kolejnym zapisie reguł i anuluje do ostatniego zapisu', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const poczatkowe: PickupScheduleT = { carrier: 'DPD', weekdays: [1, 2], pickupMinute: 780, promiseUntilMinute: 720, active: true, example: true }
  let baza = poczatkowe
  vi.mocked(pickupSettings).mockImplementation(async () => [baza])
  vi.mocked(saveCarrierPickup).mockImplementation(async (_db, s) => { baza = s })
  const regula = { id: 'r1', priority: 10, channel: null, pattern: null, carrier: 'DPD' as const, shippingModule: 'BRAK' as const, adapterKey: null, konfiguracja: null, konto: null, potwierdzenie: null }
  vi.mocked(regulyPrzewoznikow).mockResolvedValue([regula])
  vi.mocked(zapiszRegulyPrzewoznikow).mockImplementation(async (_db, _registry, wiersze, _actor, opcje) => {
    await opcje?.zapiszOdbiory?.({} as Prisma.TransactionClient)
    vi.mocked(regulyPrzewoznikow).mockResolvedValue([{ ...regula, pattern: wiersze[0]?.pattern || null }])
    return { zmienione: true, reguly: 1, przeniesione: [] }
  })
  const div = document.createElement('div')
  document.body.append(div)
  let root = createRoot(div)
  const render = (odbiory: PickupScheduleT[]) => root.render(createElement(FormularzPrzewoznikow, {
    odbiory, reguly: [regula], kanaly: [], przewoznicy: [{ wartosc: 'DPD', etykieta: 'DPD' }], moduly: [],
  }))
  const input = (name: string, value?: string) => div.querySelector<HTMLInputElement>(`input[name="${name}"]${value ? `[value="${value}"]` : ''}`)!
  const button = (label: string) => [...div.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!
  const wpisz = async (name: string, value: string) => act(() => {
    const el = input(name)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const klatki = async () => {
    for (let i = 0; i < 2; i++) await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())) })
  }
  const klik = async (el: HTMLElement) => { await act(() => el.click()); await klatki() }
  const od = 'odbior-DPD-od', wys = 'odbior-DPD-wyslemy', dni = 'odbior-DPD-dni', aktywny = 'odbior-DPD-aktywny'
  try {
    await act(() => render([poczatkowe]))
    await wpisz(od, ' 15:30 ')
    await wpisz(wys, '14:15')
    await klik(input(dni, '2'))
    await klik(input(dni, '5'))
    await klik(input(aktywny))
    await klik(button('Zapisz zmiany'))
    expect(baza).toMatchObject({ pickupMinute: 930, promiseUntilMinute: 855, weekdays: [1, 5], active: false, example: false })
    expect(input(od).value).toBe('15:30')
    expect(input(wys).value).toBe('14:15')
    expect(input(dni, '5').checked).toBe(true)
    expect(input(aktywny).checked).toBe(false)
    expect(button('Zapisz zmiany').disabled).toBe(true)
    await wpisz('regula-slowa', 'kurier')
    await klik(button('Zapisz zmiany'))
    expect(saveCarrierPickup).toHaveBeenCalledTimes(1)
    expect(input('regula-slowa').value).toBe('kurier')
    expect(input(od).value).toBe('15:30')
    await wpisz(od, '16:00')
    await wpisz('regula-slowa', 'inna')
    await klik(input(dni, '2'))
    await klik(input(aktywny))
    await klik(button('Anuluj'))
    expect(input(od).value).toBe('15:30')
    expect(input('regula-slowa').value).toBe('kurier')
    expect(input(dni, '2').checked).toBe(false)
    expect(input(aktywny).checked).toBe(false)
    expect(button('Zapisz zmiany').disabled).toBe(true)
    await wpisz(od, '09:00')
    await klik(button('Zapisz zmiany'))
    expect(div.querySelector(`#${wys}-blad`)?.textContent).toContain('nie może być później')
    expect(input(od).value).toBe('09:00')
    expect(button('Anuluj').disabled).toBe(false)
    await klik(button('Anuluj'))
    expect(input(od).value).toBe('15:30')
    expect(div.querySelector(`#${wys}-blad`)).toBeNull()
    await wpisz(od, '16:00')
    vi.mocked(saveCarrierPickup).mockRejectedValueOnce(new TypeError('awaria bazy'))
    await klik(button('Zapisz zmiany'))
    expect(div.querySelector(`#${od}-blad`)?.textContent).toContain('Nie udało się zapisać odbioru')
    expect(input(od).value).toBe('16:00')
    expect(button('Zapisz zmiany').disabled).toBe(false)
    await klik(button('Anuluj'))
    expect(input(od).value).toBe('15:30')
    await act(() => root.unmount())
    root = createRoot(div)
    await act(() => render([baza]))
    expect(input(od).value).toBe('15:30')
    expect(input(wys).value).toBe('14:15')
  } finally {
    await act(() => root.unmount())
    div.remove()
    vi.unstubAllGlobals()
  }
})

it('pokazuje wiersze Orlen Paczki i DHL i zapisuje ich godziny odbioru', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.mocked(saveCarrierPickup).mockClear()
  const wyl = { weekdays: [1, 2, 3, 4, 5], pickupMinute: 840, promiseUntilMinute: 780, active: false, example: false }
  let baza: PickupScheduleT[] = [{ carrier: 'ORLEN_PACZKA', ...wyl }, { carrier: 'DHL', ...wyl }]
  vi.mocked(pickupSettings).mockImplementation(async () => baza)
  vi.mocked(saveCarrierPickup).mockImplementation(async (_db, s) => { baza = baza.map((x) => (x.carrier === s.carrier ? s : x)) })
  vi.mocked(regulyPrzewoznikow).mockResolvedValue([])
  vi.mocked(zapiszRegulyPrzewoznikow).mockImplementation(async (_db, _registry, _wiersze, _actor, opcje) => {
    await opcje?.zapiszOdbiory?.({} as Prisma.TransactionClient)
    return { zmienione: false, reguly: 0, przeniesione: [] }
  })
  const div = document.createElement('div')
  document.body.append(div)
  const root = createRoot(div)
  const input = (name: string) => div.querySelector<HTMLInputElement>(`input[name="${name}"]`)!
  const wpisz = async (name: string, value: string) => act(() => {
    const el = input(name)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const klik = async (el: HTMLElement) => {
    await act(() => el.click())
    for (let i = 0; i < 2; i++) await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())) })
  }
  try {
    await act(() => root.render(createElement(FormularzPrzewoznikow, {
      odbiory: baza, reguly: [], kanaly: [], przewoznicy: [{ wartosc: 'DHL', etykieta: 'DHL' }], moduly: [],
    })))
    expect([...div.querySelectorAll('tbody b')].map((b) => b.textContent)).toEqual(expect.arrayContaining(['Orlen Paczka', 'DHL']))
    await wpisz('odbior-DHL-od', '16:30')
    await wpisz('odbior-DHL-wyslemy', '15:00')
    await klik(input('odbior-DHL-aktywny'))
    await wpisz('odbior-ORLEN_PACZKA-od', '15:00')
    await klik([...div.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Zapisz zmiany')!)
    expect(baza.find((s) => s.carrier === 'DHL')).toMatchObject({ pickupMinute: 990, promiseUntilMinute: 900, active: true })
    expect(baza.find((s) => s.carrier === 'ORLEN_PACZKA')).toMatchObject({ pickupMinute: 900, promiseUntilMinute: 780, active: false })
    expect(vi.mocked(saveCarrierPickup).mock.calls.map(([, s]) => s.carrier).sort()).toEqual(['DHL', 'ORLEN_PACZKA'])
  } finally {
    await act(() => root.unmount())
    div.remove()
    vi.unstubAllGlobals()
  }
})

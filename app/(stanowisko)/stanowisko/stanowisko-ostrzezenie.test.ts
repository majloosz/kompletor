// @vitest-environment jsdom
// Stanowisko pakowania: zamówienie zmienione po wydruku karty (albo skan starszej karty) otwiera się normalnie, z bursztynowym
// paskiem ostrzeżenia; pozycje inne niż na kartce mają oznaczenie „zmienione po wydruku”, „Wszystko w koszyku” ich nie
// zalicza, ale „Spakowano” działa bez ich odhaczania (samo ostrzeżenie). Prawdziwy render w DOM (jsdom), akcje serwera zastąpione mockami.
import { createElement as h } from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WynikAkcji, ZamowienieEkranu } from './akcje'
import type { StanNadania } from '@/app/(panel)/zamowienia/[id]/akcje-przesylka'
import { ETYKIETA_ODLOZONA, POWOD_WSTRZYMANIA_ODLOZONEJ } from '@/lib/wysylka/druk-paczki'

const zamowienie = (id: string, extra: Partial<ZamowienieEkranu> = {}): ZamowienieEkranu =>
  ({
    id,
    channel: 'WOO',
    channelAccountId: 'konto-test',
    numer: `TEST ${id}`,
    numerKarty: null,
    kodZamowienia: null,
    tryb: 'CIEN',
    kanal: 'Sklep testowy',
    status: 'NEW',
    carrier: null,
    przewoznik: 'Kurier testowy',
    metodaDostawy: null,
    shippingModule: null,
    przewoznikRecznie: false,
    dataZamowienia: new Date('2026-12-01T10:00:00Z'),
    komentarzKlienta: null,
    uwagiBiura: null,
    doWyjasnienia: null,
    kartaNieaktualna: false,
    maBrak: false,
    brakujace: [],
    czekaNaTowar: false,
    tylkoBezStanu: false,
    pozycjeBezStanu: [],
    pozycje: [{ klucz: `l-${id}:p-${id}`, orderLineId: `l-${id}`, productId: `p-${id}`, nazwa: `Produkt testowy ${id}`, dopisek: null, sku: `SKU-${id}`, lokalizacja: null, ilosc: 2, jednostka: 'szt', zdjecie: null }],
    koszyk: null,
    ...extra,
  }) as unknown as ZamowienieEkranu

const KOMUNIKAT = 'Zamówienie zmieniło się po wydruku karty: pakuj według ekranu, nie według kartki.'
let tryb: 'CIEN' | 'PRACA' = 'CIEN'
let daneZamowienia: Partial<ZamowienieEkranu> = {}
const otworzZListy = vi.fn(async (id: string): Promise<WynikAkcji> => ({
  typ: 'ok',
  zamowienie: zamowienie(id, {
    kartaNieaktualna: true,
    tryb,
    carrier: tryb === 'PRACA' ? 'PACZKOMATY' : null,
    pozycje: [
      { klucz: 'l-1:p-1', orderLineId: 'l-1', productId: 'p-1', nazwa: 'Produkt testowy stały', dopisek: null, sku: 'SKU-1', lokalizacja: null, ilosc: 2, jednostka: 'szt', zdjecie: null },
      { klucz: 'l-2:p-2', orderLineId: 'l-2', productId: 'p-2', nazwa: 'Produkt testowy zmieniony', dopisek: null, sku: 'SKU-2', lokalizacja: null, ilosc: 1, jednostka: 'szt', zdjecie: null },
    ],
    ...daneZamowienia,
  } as Partial<ZamowienieEkranu>),
  cwiczenie: { drillId: `d-${id}`, startedAt: new Date(), printNo: 1, braki: [], ostrzezenie: { rodzaj: 'zmienione', komunikat: KOMUNIKAT, pozycje: ['l-2'], usuniete: 0 } },
}))
const stanNadania = vi.fn<() => Promise<StanNadania | null>>()
const utworzPrzesylkeAkcja = vi.fn()
const nadajPoSpakowaniuAkcja = vi.fn()
const zapiszWynik = vi.fn()
const fetchPostep = vi.fn()
const stanDrukuPaczki = vi.fn()
const zapiszDecyzjeDruku = vi.fn()
const zapiszBrak = vi.fn()
const usunBrak = vi.fn()

vi.mock('./akcje', () => ({
  otworzZListy: (id: string) => otworzZListy(id),
  podgladZamowienia: vi.fn(),
  dolozDoPaczki: vi.fn(),
  przejmijZamowienie: vi.fn(),
  skanujKarte: vi.fn(),
  towarUzupelnionyNaStanowisku: vi.fn(),
  usunBrak: (...args: unknown[]) => usunBrak(...args),
  wynikTowaruUzupelnionego: vi.fn(),
  zapiszBrak: (...args: unknown[]) => zapiszBrak(...args),
  zapiszWynik: (...args: unknown[]) => zapiszWynik(...args),
}))
vi.mock('./przyciski-regul', () => ({ PrzyciskiRegulStanowiska: () => null }))
vi.mock('./akcje-druku', () => ({ stanDrukuPaczki: () => stanDrukuPaczki(), ponowDrukPaczki: vi.fn(), zapiszDecyzjeDruku: (...a: unknown[]) => zapiszDecyzjeDruku(...a) }))
vi.mock('@/app/(panel)/_komponenty/stan-drukarek', () => ({ StanDrukarek: () => null }))
vi.mock('@/app/(panel)/_komponenty/podzial-adresu-ai', () => ({ PodzialAdresuAi: () => null }))
vi.mock('@/app/(panel)/_komponenty/druk', () => ({ useStanowiskaDruku: () => [{ id: 'stan1' }, { id: 'stan2' }], DrukujNaStanowisku: () => null }))
vi.mock('@/app/(panel)/zamowienia/[id]/akcje-przesylka', () => ({
  uslugiNadaniaAkcja: async () => ({ obecna: 'PACZKOMATY:INPOST_SHIPX', opcje: [], pobranie: false, metoda: 'Paczkomaty InPost' }),
  etykietaOdbioruPoSpakowaniu: vi.fn(),
  stanNadania: () => stanNadania(),
  utworzPrzesylkeAkcja: (...args: unknown[]) => utworzPrzesylkeAkcja(...args),
  nadajPoSpakowaniuAkcja: (...args: unknown[]) => nadajPoSpakowaniuAkcja(...args),
}))

const { Stanowisko } = await import('./stanowisko')

let root: Root
let kontener: HTMLDivElement

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView = function () {}
  otworzZListy.mockClear()
  stanNadania.mockReset()
  utworzPrzesylkeAkcja.mockReset()
  nadajPoSpakowaniuAkcja.mockReset()
  zapiszWynik.mockReset()
  stanDrukuPaczki.mockReset().mockResolvedValue(null)
  zapiszDecyzjeDruku.mockReset()
  zapiszBrak.mockReset()
  usunBrak.mockReset()
  fetchPostep.mockReset().mockImplementation(async (_url: string, init?: RequestInit) => {
    if (!init?.body) return new Response(null, { status: 204 })
    const p = JSON.parse(String(init.body))
    return Response.json({ typ: 'otwarte', postep: { wersja: p.id, ostatnia: p.id, zebrane: p.zebrane, limity: p.limity } })
  })
  vi.stubGlobal('fetch', fetchPostep)
  tryb = 'CIEN'
  daneZamowienia = {}
  kontener = document.createElement('div')
  document.body.appendChild(kontener)
  root = createRoot(kontener)
})

afterEach(() => {
  act(() => root.unmount())
  kontener.remove()
  window.localStorage.clear()
  window.sessionStorage.clear()
  vi.unstubAllGlobals()
})

async function renderuj(ids = ['Z']) {
  await act(async () => {
    root.render(h(Stanowisko, { sesjaStart: ids.map((id) => ({ id, numer: `TEST ${id}`, tryb, printId: null, stan: 'czeka' as const, komunikat: null, czerwona: false })), ustawienia: { powrotDoSkanu: false, powrotPoSekundach: 3, koszykWymagany: false }, kto: 'Osoba testowa', firma: 'Firma testowa', onZamknijNakladke: () => {} }))
  })
  for (let i = 0; i < 5; i++) await act(async () => {})
}

const przycisk = (tekst: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(tekst)) as HTMLButtonElement | undefined
const pozycja = (nazwa: string) => [...document.querySelectorAll('li.st-poz')].find((li) => li.textContent?.includes(nazwa)) as HTMLLIElement

describe('stanowisko: zmiana po wydruku karty to ostrzeżenie', () => {
  it('okno otwarte z bursztynowym paskiem i oznaczeniem tylko przy zmienionej pozycji', async () => {
    await renderuj()
    const p = document.querySelector('.st-ostrzezenie-karty')
    expect(p?.textContent).toContain(KOMUNIKAT)
    expect(p?.classList.contains('blad')).toBe(true)
    expect(p?.classList.contains('czerwona')).toBe(false)
    expect(pozycja('zmieniony').textContent).toContain('zmienione po wydruku')
    expect(pozycja('stały').textContent).not.toContain('zmienione po wydruku')
  })

  it('„Wszystko w koszyku” pomija zmienioną pozycję, a „Spakowano” działa bez jej odhaczenia', async () => {
    await renderuj()
    await act(async () => przycisk('Wszystko w koszyku')!.click())
    expect(pozycja('stały').classList.contains('gotowe')).toBe(true)
    expect(pozycja('zmieniony').classList.contains('gotowe')).toBe(false)
    expect(przycisk('Spakowano')?.disabled).toBe(false)
    expect(przycisk('Spakowano')?.textContent).toContain('Sprawdź zmienione pozycje')
    const odhacz = pozycja('zmieniony').querySelector('button[aria-label^="Wszystko:"]') as HTMLButtonElement
    await act(async () => odhacz.click())
    expect(pozycja('zmieniony').classList.contains('gotowe')).toBe(true)
    expect(przycisk('Spakowano')?.disabled).toBe(false)
    expect(przycisk('Spakowano')?.textContent).toContain('Wszystko w paczce')
  })

  it('„Spakowano” bez odhaczenia zmienionej pozycji przechodzi do wyboru gabarytu', async () => {
    await renderuj()
    expect(przycisk('Spakowano')?.disabled).toBe(false)
    await act(async () => przycisk('Spakowano')!.click())
    expect(document.querySelector('.st-gabaryt')).not.toBeNull()
  })
})

it('po spakowaniu stanowisko czeka na wybór profilu i nadaje na zapamiętanej drukarce', async () => {
  tryb = 'PRACA'
  window.localStorage.setItem('kompletor-druk-stanowisko', 'stan2')
  zapiszWynik.mockResolvedValue({ ok: true })
  stanNadania.mockResolvedValue({
    powod: null, nieDotyczy: false, modul: 'InPost ShipX', przesylka: null, moznaPoprawic: false,
    mozeRozstrzygnac: false, poprzednia: null, podzialAdresu: null,
    gabarytZHistorii: 'profil_mala',
    gabaryty: [{ kod: 'INPOST_A', nazwa: 'InPost A' }, { kod: 'profil_mala', nazwa: 'Kartonik' }, { kod: 'profil_flakon', nazwa: 'Pudełko na flakon' }],
  })
  utworzPrzesylkeAkcja.mockResolvedValue({ blad: null, info: 'Przesyłka utworzona.', druk: { id: 'd1', stanowisko: 'Zebra 2' } })
  await renderuj()
  await act(async () => przycisk('Wszystko w koszyku')!.click())
  await act(async () => przycisk('Spakowano')!.click())
  await act(async () => (document.querySelector('.st-gabaryty button') as HTMLButtonElement).click())
  expect(zapiszWynik).toHaveBeenCalledOnce()
  expect(utworzPrzesylkeAkcja).not.toHaveBeenCalled()
  expect(nadajPoSpakowaniuAkcja).not.toHaveBeenCalled()
  expect(przycisk('Kartonik')?.textContent).toContain('Z historii')
  await act(async () => przycisk('Pudełko na flakon')!.click())
  expect(utworzPrzesylkeAkcja).toHaveBeenCalledExactlyOnceWith('Z', 'profil_flakon', [], 'stan2', [], undefined, undefined)
  expect(kontener.textContent).toContain('Etykieta wysłana do druku: Zebra 2.')
})

it('pomija automat dla jednej paczki i nadaje ręcznie na zapamiętanej drukarce', async () => {
  tryb = 'PRACA'
  window.localStorage.setItem('kompletor-druk-stanowisko', 'stan2')
  zapiszWynik.mockResolvedValue({ ok: true })
  stanNadania.mockResolvedValue({
    powod: null, nieDotyczy: false, modul: 'InPost ShipX', przesylka: null, moznaPoprawic: false,
    mozeRozstrzygnac: false, poprzednia: null, podzialAdresu: null, recznaDostepna: true,
    gabaryty: [{ kod: 'profil_mala', nazwa: 'Kartonik' }], autoStanowiska: ['stan2'],
  })
  utworzPrzesylkeAkcja.mockResolvedValue({ blad: null, info: 'Przesyłka utworzona.' })
  await renderuj()
  await act(async () => przycisk('Spakowano')!.click())
  await act(async () => document.querySelector<HTMLInputElement>('.st-gabaryt input[type=checkbox]')!.click())
  await act(async () => document.querySelector<HTMLButtonElement>('.st-gabaryty button')!.click())
  expect(nadajPoSpakowaniuAkcja).not.toHaveBeenCalled()
  await act(async () => przycisk('Nadaj ręcznie')!.click())
  for (const [name, value] of Object.entries({ waga: '1,25', dlugosc: '40', szerokosc: '25', wysokosc: '8' })) {
    document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!.value = value
  }
  await act(async () => przycisk('Nadaj paczkę')!.click())
  expect(utworzPrzesylkeAkcja).toHaveBeenCalledExactlyOnceWith('Z', null, [], 'stan2', [], undefined, { weightG: 1250, lengthCm: 40, widthCm: 25, heightCm: 8 })
})

it('po utracie odpowiedzi odczytuje licznik bez wysyłania potwierdzenia drugi raz', async () => {
  const { zamowienie: z } = await otworzZListy('Z') as Extract<WynikAkcji, { typ: 'ok' }>
  let ostatnia: string | null = null
  fetchPostep.mockImplementation(async (_url: string, init?: RequestInit) => {
    if (!init?.body) return new Response(null, { status: 204 })
    const p = JSON.parse(String(init.body))
    if (p.typ === 'zapisz') {
      ostatnia = p.id
      throw new TypeError('brak odpowiedzi')
    }
    return Response.json({ typ: 'otwarte', z, braki: {}, postep: { wersja: ostatnia, ostatnia, ostatniKlucz: 'l-1:p-1', zebrane: { 'l-1:p-1': 2 }, limity: { 'l-1:p-1': 2, 'l-2:p-2': 1 } } })
  })
  await renderuj()
  await act(async () => przycisk('Wszystko w koszyku')!.click())
  expect(kontener.textContent).toContain('Brak połączenia z serwerem.')
  expect(przycisk('Spakowano')?.disabled).toBe(true)
  await act(async () => przycisk('Sprawdź połączenie')!.click())
  expect(pozycja('stały').classList.contains('gotowe')).toBe(true)
  expect(pozycja('zmieniony').classList.contains('gotowe')).toBe(false)
  expect(fetchPostep.mock.calls.filter(([, init]) => init?.body && JSON.parse(String(init.body)).typ === 'zapisz')).toHaveLength(1)
  expect(kontener.textContent).not.toContain('Brak połączenia z serwerem.')
})

it('po nadaniu z jednym profilem zostaje przy paczce z błędem druku', async () => {
  tryb = 'PRACA'
  window.localStorage.setItem('kompletor-druk-stanowisko', 'stan2')
  zapiszWynik.mockResolvedValue({ ok: true })
  stanNadania.mockResolvedValue({
    powod: null, nieDotyczy: false, modul: 'InPost ShipX', przesylka: null, moznaPoprawic: false,
    mozeRozstrzygnac: false, poprzednia: null, podzialAdresu: null,
    gabaryty: [{ kod: 'INPOST_A', nazwa: 'InPost A' }, { kod: 'profil_mala', nazwa: 'Kartonik' }],
    autoStanowiska: ['stan2'],
  })
  nadajPoSpakowaniuAkcja.mockResolvedValue({ blad: null, info: 'Przesyłka utworzona.' })
  stanDrukuPaczki.mockResolvedValue({ id: 'paczka', stan: 'UTWORZONA', numer: '123', etykieta: true, druk: { id: 'wydruk', status: 'BLAD', tekst: 'Błąd lub nieznany wynik', decyzja: null } })
  zapiszDecyzjeDruku.mockResolvedValue(true)
  await renderuj(['Z', 'D'])
  await act(async () => przycisk('Spakowano')!.click())
  await act(async () => (document.querySelector('.st-gabaryty button') as HTMLButtonElement).click())
  expect(nadajPoSpakowaniuAkcja).toHaveBeenCalledExactlyOnceWith('Z', 'd-Z', 'stan2')
  expect(otworzZListy).not.toHaveBeenCalledWith('D')
  expect(przycisk('Następne zamówienie')).toBeUndefined()
  expect(przycisk('Ponów wydruk tej etykiety')?.disabled).toBe(true)
  await act(async () => przycisk('Odłóż paczkę do wyjaśnienia')!.click())
  expect(zapiszDecyzjeDruku).toHaveBeenCalledExactlyOnceWith('Z', 'paczka', 'odloz')
  expect(przycisk('Następne zamówienie')).toBeDefined()
})

it('odłożona paczka pokazuje wstrzymanie sprzedaży i numeru, a „Wznów paczkę” zapisuje wznowienie', async () => {
  tryb = 'PRACA'
  window.localStorage.setItem('kompletor-druk-stanowisko', 'stan2')
  zapiszWynik.mockResolvedValue({ ok: true })
  stanNadania.mockResolvedValue({
    powod: null, nieDotyczy: false, modul: 'InPost ShipX', przesylka: null, moznaPoprawic: false,
    mozeRozstrzygnac: false, poprzednia: null, podzialAdresu: null,
    gabaryty: [{ kod: 'INPOST_A', nazwa: 'InPost A' }, { kod: 'profil_mala', nazwa: 'Kartonik' }],
    autoStanowiska: ['stan2'],
  })
  nadajPoSpakowaniuAkcja.mockResolvedValue({ blad: null, info: 'Przesyłka utworzona.' })
  stanDrukuPaczki.mockResolvedValue({ id: 'paczka', stan: 'UTWORZONA', numer: '123', etykieta: true, druk: { id: 'wydruk', status: 'OK', tekst: 'Przyjęte', decyzja: ETYKIETA_ODLOZONA } })
  zapiszDecyzjeDruku.mockResolvedValue(true)
  await renderuj(['Z', 'D'])
  await act(async () => przycisk('Spakowano')!.click())
  await act(async () => (document.querySelector('.st-gabaryty button') as HTMLButtonElement).click())
  expect(kontener.textContent).toContain(POWOD_WSTRZYMANIA_ODLOZONEJ)
  expect(przycisk('Odłóż paczkę do wyjaśnienia')).toBeUndefined()
  await act(async () => przycisk('Wznów paczkę')!.click())
  expect(zapiszDecyzjeDruku).toHaveBeenCalledExactlyOnceWith('Z', 'paczka', 'wznow')
  expect(przycisk('Następne zamówienie')).toBeDefined()
})

it('przy nieznanym wyniku druku ponowienie dopiero po sprawdzeniu wydruku, a potwierdzenie etykiety zwalnia następną paczkę', async () => {
  tryb = 'PRACA'
  window.localStorage.setItem('kompletor-druk-stanowisko', 'stan2')
  zapiszWynik.mockResolvedValue({ ok: true })
  stanNadania.mockResolvedValue({
    powod: null, nieDotyczy: false, modul: 'InPost ShipX', przesylka: null, moznaPoprawic: false,
    mozeRozstrzygnac: false, poprzednia: null, podzialAdresu: null,
    gabaryty: [{ kod: 'INPOST_A', nazwa: 'InPost A' }, { kod: 'profil_mala', nazwa: 'Kartonik' }],
    autoStanowiska: ['stan2'],
  })
  nadajPoSpakowaniuAkcja.mockResolvedValue({ blad: null, info: 'Przesyłka utworzona.' })
  stanDrukuPaczki.mockResolvedValue({ id: 'paczka', stan: 'UTWORZONA', numer: '123', etykieta: true, druk: { id: 'wydruk', status: 'WYGASLO', tekst: 'Zlecenie wygasło; sprawdź, czy etykieta została wydrukowana', decyzja: null } })
  zapiszDecyzjeDruku.mockResolvedValue(true)
  await renderuj(['Z', 'D'])
  await act(async () => przycisk('Spakowano')!.click())
  await act(async () => (document.querySelector('.st-gabaryty button') as HTMLButtonElement).click())
  expect(przycisk('Następne zamówienie')).toBeUndefined()
  expect(przycisk('Sprawdź kolejkę druku')).toBeDefined()
  expect(przycisk('Ponów wydruk tej etykiety')?.disabled).toBe(true)
  await act(async () => (document.querySelector('.st-pasek input[type="checkbox"]') as HTMLInputElement).click())
  expect(przycisk('Ponów wydruk tej etykiety')?.disabled).toBe(false)
  expect(przycisk('Następne zamówienie')).toBeUndefined()
  await act(async () => przycisk('Etykieta jest na paczce')!.click())
  expect(zapiszDecyzjeDruku).toHaveBeenCalledExactlyOnceWith('Z', 'paczka', 'potwierdz')
  expect(przycisk('Następne zamówienie')).toBeDefined()
})

describe('stanowisko: gabaryt z historii nadania', () => {
  it('wyróżnia historię przed heurystyką i pozwala wybrać inny gabaryt', async () => {
    daneZamowienia = { carrier: 'PACZKOMATY', gabarytZHistorii: 'INPOST_C' }
    zapiszWynik.mockResolvedValue({ ok: true })
    await renderuj()
    await act(async () => przycisk('Spakowano')!.click())
    const hint = document.querySelector('.st-gabaryty button.hint')
    expect(hint?.textContent).toBe('InPost CZ historii')
    expect(document.querySelectorAll('.st-gabaryty button.hint')).toHaveLength(1)
    expect(kontener.textContent).toContain('ostatniej udanej wysyłki takiego samego zestawu i dostawy')
    await act(async () => przycisk('InPost A')!.click())
    expect(zapiszWynik).toHaveBeenCalledWith(expect.objectContaining({ gabaryt: 'INPOST_A' }))
  })

  it('zachowuje ostrzeżenie o wymiarach przy podpowiedzi z historii', async () => {
    daneZamowienia = {
      carrier: 'PACZKOMATY', gabarytZHistorii: 'INPOST_C',
      pozycje: [{ klucz: 'l-1:p-1', orderLineId: 'l-1', productId: 'p-1', nazwa: 'Duży produkt', dopisek: null, sku: 'DUZY', lokalizacja: null, ilosc: 1, jednostka: 'szt', zdjecie: null, wymiaryCm: [100, 100, 100] }],
    }
    await renderuj()
    await act(async () => przycisk('Spakowano')!.click())
    expect(document.querySelector('.st-gabaryty button.hint')?.textContent).toBe('InPost CZ historii')
    expect(document.querySelector('.st-gabaryt [role="alert"]')?.textContent).toContain('nie mieści się w największej skrytce')
  })

  it.each([
    { carrier: 'PACZKOMATY', gabarytZHistorii: 'INPOST_C', maBrak: true },
    { carrier: 'PACZKOMATY', gabarytZHistorii: 'ORLEN_L' },
    { carrier: 'DPD', gabarytZHistorii: 'DPD' },
  ] as Partial<ZamowienieEkranu>[])('pomija historię przy brakach, niedostępnym gabarycie lub jednym rozmiarze: %j', async (dane) => {
    daneZamowienia = dane
    await renderuj()
    await act(async () => przycisk('Spakowano')!.click())
    expect(document.querySelector('.st-gabaryty')?.textContent).not.toContain('Z historii')
    expect(document.querySelector('.st-gabaryty button.hint')?.textContent).toContain('podpowiedź')
  })
})

// 1.3 (plan obiegu zamówień): utrata połączenia podczas skanowania. Reguły postępu: lib/stanowisko/postep.test.ts,
// sprawdzanie serwera: polaczenie.test.ts, serwer z bazą: tests/pakowanie-przejecie-a424.integration.test.ts.
describe('stanowisko: utrata połączenia podczas skanowania', () => {
  const POSTEP_LIMITY = { 'l-1:p-1': 2, 'l-2:p-2': 1 }
  const zapisy = () => fetchPostep.mock.calls.filter(([, init]) => init?.body && JSON.parse(String(init.body)).typ === 'zapisz')
  const odczyty = () => fetchPostep.mock.calls.filter(([, init]) => init?.body && JSON.parse(String(init.body)).typ === 'odczytaj').map(([, init]) => JSON.parse(String(init.body)))
  const flush = async () => {
    for (let i = 0; i < 5; i++) await act(async () => {})
  }

  /**
   * Serwer z potwierdzonym postępem; `serwer.dziala = false` = odpowiedź `serwer.blad` (domyślnie 503: Wi-Fi działa,
   * serwer nie; 401: wygasła sesja). `serwer.spakowane = true` = serwer ma zapisane „Spakowane” i tak odpowiada na odczyt.
   */
  function serwerPostepu(z: ZamowienieEkranu, przejete: { tekst: string | null } = { tekst: null }) {
    const serwer = {
      dziala: true,
      blad: 503,
      spakowane: false,
      /** Następny zapis liczników bez odpowiedzi: 'przed' = nie dotarł do bazy, 'po' = zapisany, odpowiedź zgubiona. */
      zgub: null as 'przed' | 'po' | null,
      braki: {} as Record<string, { fixId: string; ilosc: number }>,
      postep: { wersja: null as string | null, ostatnia: null as string | null, ostatniKlucz: null as string | null, zebrane: {} as Record<string, number>, limity: POSTEP_LIMITY as Record<string, number> },
    }
    fetchPostep.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (!serwer.dziala) return new Response(null, { status: serwer.blad })
      if (!init?.body) return new Response(null, { status: 204 })
      if (przejete.tekst) return Response.json({ typ: 'blokada', tekst: przejete.tekst })
      if (serwer.spakowane) return Response.json({ typ: 'spakowane', z })
      const p = JSON.parse(String(init.body))
      if (p.typ === 'zapisz') {
        const zgub = serwer.zgub
        serwer.zgub = null
        if (zgub === 'przed') throw new TypeError('Failed to fetch')
        // jak postepPoOperacji: zapis tylko z aktualną wersją wyjściową
        if (p.wersja === serwer.postep.wersja) serwer.postep = { wersja: p.id, ostatnia: p.id, ostatniKlucz: Object.keys(p.zebrane).at(-1) ?? null, zebrane: p.zebrane, limity: p.limity }
        if (zgub === 'po') throw new TypeError('Failed to fetch')
      }
      return Response.json({ typ: 'otwarte', z, braki: serwer.braki, postep: serwer.postep })
    })
    let nr = 0
    zapiszBrak.mockImplementation(async (_d: string, klucz: string, ilosc: number) => {
      if (!serwer.dziala) throw new TypeError('Failed to fetch')
      const fixId = serwer.braki[klucz]?.fixId ?? `f${++nr}`
      serwer.braki[klucz] = { fixId, ilosc }
      return { ok: true, wynik: { fixId, ilosc } }
    })
    usunBrak.mockImplementation(async (_d: string, fixId: string) => {
      if (!serwer.dziala) throw new TypeError('Failed to fetch')
      for (const [k, b] of Object.entries(serwer.braki)) if (b.fixId === fixId) delete serwer.braki[k]
      return { ok: true, wynik: {} }
    })
    return serwer
  }

  it('serwer nie odpowiada przy działającym Wi-Fi: liczniki i „Spakowano” wstrzymane, widać ostatnią potwierdzoną pozycję; po powrocie praca wraca', async () => {
    const { zamowienie: z } = (await otworzZListy('Z')) as Extract<WynikAkcji, { typ: 'ok' }>
    const serwer = serwerPostepu(z)
    await renderuj()
    await act(async () => przycisk('Wszystko w koszyku')!.click())
    expect(zapisy()).toHaveLength(1)

    serwer.dziala = false
    await act(async () => window.dispatchEvent(new Event('online')))
    await flush()
    expect(kontener.textContent).toContain('Brak połączenia z serwerem. Pakowanie i nadawanie wstrzymane.')
    expect(kontener.textContent).toContain('Potwierdzono Produkt testowy stały (2 szt.). Łącznie potwierdzonych pozycji: 1.')
    expect(kontener.textContent).toContain('Łącznie potwierdzono: 2 szt.')
    expect(przycisk('Spakowano')?.disabled).toBe(true)
    const odhacz = pozycja('zmieniony').querySelector('button[aria-label^="Wszystko:"]') as HTMLButtonElement
    await act(async () => odhacz.click())
    expect(zapisy()).toHaveLength(1)
    expect(zapiszWynik).not.toHaveBeenCalled()

    serwer.dziala = true
    await act(async () => przycisk('Sprawdź połączenie')!.click())
    await flush()
    expect(kontener.textContent).not.toContain('Brak połączenia z serwerem.')
    expect(pozycja('stały').classList.contains('gotowe')).toBe(true)
    expect(pozycja('zmieniony').classList.contains('gotowe')).toBe(false)
    expect(przycisk('Spakowano')?.disabled).toBe(false)
    expect(zapisy()).toHaveLength(1)
  })

  it.each(['sprawdzenie', 'zapis'])('401 (%s): komunikat o sesji, blokada i przywrócenie po zalogowaniu', async (etap) => {
    const { zamowienie: z } = (await otworzZListy('Z')) as Extract<WynikAkcji, { typ: 'ok' }>
    const serwer = serwerPostepu(z)
    await renderuj()
    await act(async () => przycisk('Wszystko w koszyku')!.click())
    fetchPostep.mockResolvedValueOnce(new Response(null, { status: 401 }))
    if (etap === 'sprawdzenie') {
      await act(async () => window.dispatchEvent(new Event('online')))
    } else {
      const odhacz = pozycja('zmieniony').querySelector('button[aria-label^="Wszystko:"]') as HTMLButtonElement
      await act(async () => odhacz.click())
    }
    await flush()
    expect(kontener.textContent).toContain('Sesja wygasła. Zaloguj się ponownie. Pakowanie i nadawanie wstrzymane.')
    expect(kontener.textContent).toContain('Łącznie potwierdzono: 2 szt.')
    expect(przycisk('Spakowano')?.disabled).toBe(true)
    expect(przycisk('Sprawdź połączenie')?.disabled).toBe(false)
    expect(serwer.postep.zebrane).toEqual({ 'l-1:p-1': 2 })
    await act(async () => przycisk('Sprawdź połączenie')!.click())
    await flush()
    expect(kontener.textContent).not.toContain('Sesja wygasła.')
    expect(przycisk('Spakowano')?.disabled).toBe(false)
  })

  it('odświeżenie ekranu po zapisie bez odpowiedzi: liczniki z serwera, nazwana pozycja do sprawdzenia, skan nie jest wysyłany ponownie', async () => {
    const { zamowienie: z } = (await otworzZListy('Z')) as Extract<WynikAkcji, { typ: 'ok' }>
    otworzZListy.mockClear()
    // zapis „Produkt testowy zmieniony” wysłany przed odświeżeniem, odpowiedź nie dotarła (karta pamięta przerwaną operację)
    window.sessionStorage.setItem('kompletor-pakowanie-proba', JSON.stringify({ drillId: 'd-Z', rodzaj: 'ilosci', zmienione: ['l-2:p-2'], po: { id: 'op-utracona', wersja: 'op1' } }))
    fetchPostep.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (!init?.body) return new Response(null, { status: 204 })
      // serwer unieważnił niedostarczony zapis: ostatni potwierdzony to op1
      return Response.json({ typ: 'otwarte', z, braki: {}, postep: { wersja: 'op-utracona', ostatnia: 'op1', ostatniKlucz: 'l-1:p-1', zebrane: { 'l-1:p-1': 2 }, limity: POSTEP_LIMITY } })
    })
    await renderuj()
    await flush()
    expect(odczyty()).toEqual([{ drillId: 'd-Z', typ: 'odczytaj', po: { id: 'op-utracona', wersja: 'op1' } }])
    expect(zapisy()).toHaveLength(0)
    expect(otworzZListy).not.toHaveBeenCalled()
    expect(kontener.textContent).toContain('Sprawdź zawartość paczki: Produkt testowy zmieniony. Liczniki pokazują potwierdzony zapis.')
    expect(pozycja('stały').classList.contains('gotowe')).toBe(true)
    expect(pozycja('zmieniony').classList.contains('gotowe')).toBe(false)
    expect(window.sessionStorage.getItem('kompletor-pakowanie-proba')).toBeNull()
  })

  it('zamówienie przejęte przez inną osobę w czasie przerwy: po powrocie stare okno jest zablokowane i niczego nie zapisuje', async () => {
    const { zamowienie: z } = (await otworzZListy('Z')) as Extract<WynikAkcji, { typ: 'ok' }>
    const przejete = { tekst: null as string | null }
    const serwer = serwerPostepu(z, przejete)
    await renderuj()
    serwer.dziala = false
    await act(async () => window.dispatchEvent(new Event('online')))
    await flush()
    expect(kontener.textContent).toContain('Brak połączenia z serwerem.')

    serwer.dziala = true
    przejete.tekst = 'TEST Z: przejęte przez Osoba druga o 10:15. Pakuje je teraz ta osoba, z tego okna nic się już nie zapisze. Zamknij okno.'
    await act(async () => przycisk('Sprawdź połączenie')!.click())
    await flush()
    expect(kontener.textContent).not.toContain('Brak połączenia z serwerem.')
    expect(kontener.textContent).toContain('przejęte przez Osoba druga')
    expect(przycisk('Spakowano')?.disabled ?? true).toBe(true)
    const wszystko = przycisk('Wszystko w koszyku')
    if (wszystko) await act(async () => wszystko.click())
    expect(zapisy()).toHaveLength(0)
    expect(zapiszWynik).not.toHaveBeenCalled()
  })

  // 1.3, punkt 2: „Wstrzymać skanowanie, zamknięcie i nadanie”. Przy braku połączenia (503, brak odpowiedzi) i przy wygasłej
  // sesji (401) ekran nie pozwala wybrać gabarytu (zapis „Spakowane”), nie pokazuje przycisków nadania (profile, „Nadaj
  // ręcznie”), „Następne zamówienie” ani pola skanu i nie nadaje automatycznie. Po „Sprawdź połączenie” praca wraca, ale
  // niepotwierdzone nadanie nie jest powtarzane samo.
  describe('wstrzymanie nadania przy braku połączenia i wygasłej sesji', () => {
    const PRZERWY = [
      { powod: 'brak połączenia', status: 503, komunikat: 'Brak połączenia z serwerem. Pakowanie i nadawanie wstrzymane.' },
      { powod: 'wygasła sesja', status: 401, komunikat: 'Sesja wygasła. Zaloguj się ponownie. Pakowanie i nadawanie wstrzymane.' },
    ]
    const stanReczny = (): StanNadania => ({
      powod: null, nieDotyczy: false, modul: 'InPost ShipX', przesylka: null, moznaPoprawic: false,
      mozeRozstrzygnac: false, poprzednia: null, podzialAdresu: null,
      gabaryty: [{ kod: 'INPOST_A', nazwa: 'InPost A' }, { kod: 'profil_mala', nazwa: 'Kartonik' }],
    }) as unknown as StanNadania
    const stanAutomatu = (): StanNadania => ({ ...stanReczny(), autoStanowiska: ['stan2'] }) as unknown as StanNadania

    async function przygotuj() {
      tryb = 'PRACA'
      window.localStorage.setItem('kompletor-druk-stanowisko', 'stan2')
      const { zamowienie: z } = (await otworzZListy('Z')) as Extract<WynikAkcji, { typ: 'ok' }>
      const serwer = serwerPostepu(z)
      zapiszWynik.mockImplementation(async () => {
        serwer.spakowane = true
        return { ok: true }
      })
      utworzPrzesylkeAkcja.mockResolvedValue({ blad: null, info: 'Przesyłka utworzona.' })
      return serwer
    }
    async function przerwij(serwer: ReturnType<typeof serwerPostepu>, status: number) {
      serwer.dziala = false
      serwer.blad = status
      await act(async () => window.dispatchEvent(new Event('online')))
      await flush()
    }
    async function przywroc(serwer: ReturnType<typeof serwerPostepu>) {
      serwer.dziala = true
      await act(async () => przycisk('Sprawdź połączenie')!.click())
      await flush()
    }
    const gabarytyPakowania = () => [...document.querySelectorAll<HTMLButtonElement>('.st-gabaryt button')]
    const nicNieNadano = () => {
      expect(utworzPrzesylkeAkcja).not.toHaveBeenCalled()
      expect(nadajPoSpakowaniuAkcja).not.toHaveBeenCalled()
    }

    it.each(PRZERWY)('$powod przy wyborze gabarytu: gabaryty i „Pomiń automatyczne nadanie” wyłączone, „Spakowane” się nie zapisuje; po powrocie zapis działa raz', async ({ status, komunikat }) => {
      const serwer = await przygotuj()
      stanNadania.mockResolvedValue(stanReczny())
      await renderuj(['Z', 'D'])
      await act(async () => przycisk('Spakowano')!.click())
      expect(gabarytyPakowania().length).toBeGreaterThan(1)
      expect(gabarytyPakowania().every((b) => b.disabled)).toBe(false)

      await przerwij(serwer, status)
      expect(kontener.textContent).toContain(komunikat)
      expect(gabarytyPakowania().length).toBeGreaterThan(1)
      expect(gabarytyPakowania().every((b) => b.disabled)).toBe(true)
      expect(document.querySelector<HTMLInputElement>('.st-gabaryt input[type=checkbox]')?.disabled).toBe(true)
      await act(async () => document.querySelector<HTMLButtonElement>('.st-gabaryty button')!.click())
      expect(zapiszWynik).not.toHaveBeenCalled()
      nicNieNadano()

      // po powrocie okno wraca do potwierdzonych liczników (krok „pozycje”), „Spakowano” znów działa
      await przywroc(serwer)
      expect(kontener.textContent).not.toContain(komunikat)
      expect(przycisk('Spakowano')?.disabled).toBe(false)
      await act(async () => przycisk('Spakowano')!.click())
      await act(async () => document.querySelector<HTMLButtonElement>('.st-gabaryty button')!.click())
      expect(zapiszWynik).toHaveBeenCalledOnce()
    })

    it.each(PRZERWY)('$powod po „Spakowano”: bez przycisków nadania i „Następne zamówienie”; po powrocie nadanie ręczne działa raz', async ({ status, komunikat }) => {
      const serwer = await przygotuj()
      stanNadania.mockResolvedValue(stanReczny())
      await renderuj(['Z', 'D'])
      await act(async () => przycisk('Spakowano')!.click())
      await act(async () => document.querySelector<HTMLButtonElement>('.st-gabaryty button')!.click())
      expect(zapiszWynik).toHaveBeenCalledOnce()
      expect(przycisk('Kartonik')).toBeDefined()
      expect(przycisk('Następne zamówienie')).toBeDefined()

      await przerwij(serwer, status)
      expect(kontener.textContent).toContain(komunikat)
      expect(przycisk('Kartonik')).toBeUndefined()
      expect(przycisk('InPost A')).toBeUndefined()
      expect(przycisk('Nadaj ręcznie')).toBeUndefined()
      expect(przycisk('Następne zamówienie')).toBeUndefined()
      expect(przycisk('Sprawdź połączenie')?.disabled).toBe(false)
      nicNieNadano()

      await przywroc(serwer)
      expect(kontener.textContent).not.toContain(komunikat)
      expect(kontener.textContent).toContain('TEST Z: serwer potwierdził spakowanie.')
      expect(przycisk('Następne zamówienie')).toBeDefined()
      expect(przycisk('Kartonik')?.disabled).toBe(false)
      nicNieNadano()
      await act(async () => przycisk('Kartonik')!.click())
      expect(utworzPrzesylkeAkcja).toHaveBeenCalledExactlyOnceWith('Z', 'profil_mala', [], 'stan2', [], undefined, undefined)
      expect(zapiszWynik).toHaveBeenCalledOnce()
    })

    it('przerwa między zapisem „Spakowane” a automatycznym nadaniem: automat nie nadaje ani teraz, ani po powrocie (tylko ręcznie)', async () => {
      const serwer = await przygotuj()
      stanNadania
        .mockImplementationOnce(async () => {
          serwer.dziala = false
          window.dispatchEvent(new Event('offline'))
          return stanAutomatu()
        })
        .mockResolvedValue(stanAutomatu())
      await renderuj(['Z', 'D'])
      await act(async () => przycisk('Spakowano')!.click())
      await act(async () => document.querySelector<HTMLButtonElement>('.st-gabaryty button')!.click())
      await flush()
      expect(zapiszWynik).toHaveBeenCalledOnce()
      expect(kontener.textContent).toContain('Brak połączenia z serwerem. Pakowanie i nadawanie wstrzymane.')
      expect(przycisk('Kartonik')).toBeUndefined()
      expect(przycisk('Następne zamówienie')).toBeUndefined()
      nicNieNadano()

      await przywroc(serwer)
      expect(kontener.textContent).not.toContain('Brak połączenia z serwerem.')
      expect(przycisk('Kartonik')?.disabled).toBe(false)
      nicNieNadano()
    })

    it('przerwa w trakcie automatycznego nadania: po powrocie ekran zostaje przy paczce, każe sprawdzić przesyłkę i nie nadaje drugi raz', async () => {
      const serwer = await przygotuj()
      stanNadania.mockResolvedValue(stanAutomatu())
      nadajPoSpakowaniuAkcja.mockImplementation(async () => {
        serwer.dziala = false
        throw new TypeError('Failed to fetch')
      })
      await renderuj(['Z', 'D'])
      await act(async () => przycisk('Spakowano')!.click())
      await act(async () => document.querySelector<HTMLButtonElement>('.st-gabaryty button')!.click())
      await flush()
      expect(nadajPoSpakowaniuAkcja).toHaveBeenCalledExactlyOnceWith('Z', 'd-Z', 'stan2')
      expect(kontener.textContent).toContain('Brak połączenia z serwerem. Pakowanie i nadawanie wstrzymane.')
      expect(kontener.textContent).toContain('utracono połączenie. Sprawdź stan przesyłki i wydruku.')
      expect(przycisk('Kartonik')).toBeUndefined()
      expect(przycisk('Następne zamówienie')).toBeUndefined()
      expect(JSON.parse(window.sessionStorage.getItem('kompletor-pakowanie-proba') ?? 'null')).toMatchObject({ drillId: 'd-Z', rodzaj: 'nadanie' })

      await przywroc(serwer)
      expect(kontener.textContent).not.toContain('Brak połączenia z serwerem.')
      expect(kontener.textContent).toContain('Sprawdź stan przesyłki i etykiety przed kolejnym nadaniem.')
      expect(przycisk('Następne zamówienie')).toBeUndefined()
      expect(nadajPoSpakowaniuAkcja).toHaveBeenCalledOnce()
      expect(utworzPrzesylkeAkcja).not.toHaveBeenCalled()
    })

    it.each(PRZERWY)('$powod na samodzielnym stanowisku: pole skanu, „Otwórz” i „Pakuj” z kolejki wyłączone, „Pakuj” nic nie otwiera; po powrocie znów aktywne', async ({ status, komunikat }) => {
      const serwer = serwerPostepu(zamowienie('Z'))
      // samodzielna strona /stanowisko (bez nakładki): pole skanu i „Następne do spakowania”
      await act(async () => {
        root.render(h(Stanowisko, { sesjaStart: [], ustawienia: { powrotDoSkanu: false, powrotPoSekundach: 3, koszykWymagany: false }, kto: 'Osoba testowa', firma: 'Firma testowa', nastepne: [{ id: 'Z', numer: 'TEST Z', tryb: 'CIEN', przewoznik: 'Kurier testowy', pozycji: 2, koszyk: null }] as never }))
      })
      await flush()
      const pole = () => document.querySelector<HTMLInputElement>('#skan')!
      const pakuj = () => document.querySelector<HTMLButtonElement>('.st-nastepne-poz')!
      expect(pole().disabled).toBe(false)
      expect(przycisk('Otwórz')?.disabled).toBe(false)
      expect(pakuj().textContent).toContain('Pakuj')
      expect(pakuj().disabled).toBe(false)
      await przerwij(serwer, status)
      expect(kontener.textContent).toContain(komunikat)
      expect(pole().disabled).toBe(true)
      expect(przycisk('Otwórz')?.disabled).toBe(true)
      expect(pakuj().disabled).toBe(true)
      await act(async () => pakuj().click())
      await flush()
      expect(otworzZListy).not.toHaveBeenCalled()
      expect(document.querySelector('.st-okno')).toBeNull()
      await przywroc(serwer)
      expect(kontener.textContent).not.toContain(komunikat)
      expect(pole().disabled).toBe(false)
      expect(przycisk('Otwórz')?.disabled).toBe(false)
      expect(pakuj().disabled).toBe(false)
    })

    it.each(PRZERWY)('$powod przy pozycjach: „Cofnij” i „Wyczyść” działają, a liczniki, „Nie spakowano” i „Spakowano” są wyłączone', async ({ status }) => {
      const serwer = await przygotuj()
      await renderuj()
      await act(async () => przycisk('Wszystko w koszyku')!.click())
      expect(przycisk('Cofnij')?.disabled).toBe(false)
      await przerwij(serwer, status)
      for (const t of ['Nie spakowano', 'Spakowano', 'Wszystko w koszyku']) expect(przycisk(t)?.disabled, t).toBe(true)
      for (const t of ['Wyczyść', 'Cofnij']) expect(przycisk(t)?.disabled, t).toBe(false)
      expect([...document.querySelectorAll<HTMLButtonElement>('.st-poz-ster button')].every((b) => b.disabled)).toBe(true)
      expect(kontener.textContent).toContain('Działają tylko „Cofnij” i „Wyczyść”: zmiana od razu na ekranie, zapis po powrocie połączenia.')
      nicNieNadano()
    })
  })

  // Decyzja Miłosza 19.12.2026 (4a): „Cofnij” i „Wyczyść” działają przy przerwie połączenia. Zmiana od razu na ekranie z oznaczeniem
  // „NIEZAPISANE”, zapis po powrocie sieci dokładnie raz (najpierw odczyt stanu, potem tylko różnica), bez nadpisywania cudzego
  // stanu po przejęciu. Reguły różnicy: lib/stanowisko/zmiany-offline.test.ts.
  describe('„Cofnij” i „Wyczyść” przy przerwie połączenia (zapis po powrocie sieci)', () => {
    const PRZERWY = [
      { powod: 'brak połączenia', status: 503, kiedy: 'powrocie połączenia' },
      { powod: 'wygasła sesja', status: 401, kiedy: 'ponownym zalogowaniu (tym samym kontem)' },
    ]
    const ZMIANY = 'kompletor-pakowanie-oczekujace'
    async function przygotuj(t: 'CIEN' | 'PRACA' = 'PRACA', przejete?: { tekst: string | null }) {
      tryb = t
      const { zamowienie: z } = (await otworzZListy('Z')) as Extract<WynikAkcji, { typ: 'ok' }>
      return serwerPostepu(z, przejete)
    }
    async function przerwij(serwer: ReturnType<typeof serwerPostepu>, status = 503) {
      serwer.dziala = false
      serwer.blad = status
      await act(async () => window.dispatchEvent(new Event('online')))
      await flush()
    }
    async function przywroc(serwer: ReturnType<typeof serwerPostepu>) {
      serwer.dziala = true
      await act(async () => przycisk('Sprawdź połączenie')!.click())
      await flush()
    }
    /** Jeszcze dwa sprawdzenia połączenia naraz (zdarzenie `online` i przycisk): nic nie może pójść drugi raz. */
    async function sprawdzJeszczeRaz() {
      await act(async () => {
        window.dispatchEvent(new Event('online'))
        window.dispatchEvent(new Event('online'))
      })
      await flush()
    }
    /** Pakowanie próbne: „Nie ma w koszyku” → „Na półce nie było: 1 szt.” przy zmienionej pozycji (zapis braku na serwerze). */
    async function zglosBrak() {
      const nie = pozycja('zmieniony').querySelector<HTMLButtonElement>('.st-btn-nie')!
      await act(async () => nie.click())
      await act(async () => przycisk('Na półce nie było')!.click())
      await act(async () => przycisk('Na półce nie było:')!.click())
      await flush()
    }
    async function wyczyscWOkienku() {
      await act(async () => przycisk('Wyczyść')!.click())
      await act(async () => document.querySelector<HTMLButtonElement>('.st-modal .btn.danger')!.click())
      await flush()
    }
    const nicNieNadano = () => {
      expect(zapiszWynik).not.toHaveBeenCalled()
      expect(utworzPrzesylkeAkcja).not.toHaveBeenCalled()
      expect(nadajPoSpakowaniuAkcja).not.toHaveBeenCalled()
    }

    it.each(PRZERWY)('$powod wykryta przed „Cofnij”: cofnięcie od razu na ekranie jako NIEZAPISANE, po powrocie zapis raz', async ({ status, kiedy }) => {
      const serwer = await przygotuj()
      await renderuj()
      await act(async () => przycisk('Wszystko w koszyku')!.click())
      expect(zapisy()).toHaveLength(1)
      expect(serwer.postep.zebrane).toEqual({ 'l-1:p-1': 2 })

      await przerwij(serwer, status)
      await act(async () => przycisk('Cofnij')!.click())
      expect(pozycja('stały').classList.contains('gotowe')).toBe(false)
      expect(kontener.textContent).toContain(`NIEZAPISANE: „Cofnij”. Zapiszą się same po ${kiedy}`)
      expect(kontener.textContent).toContain('Cofnięte na ekranie, ale jeszcze NIEZAPISANE.')
      expect(JSON.parse(window.sessionStorage.getItem(ZMIANY)!)).toMatchObject({ drillId: 'd-Z', operacje: ['Cofnij'], zebrane: { 'l-1:p-1': 0 } })
      expect(przycisk('Spakowano')?.disabled).toBe(true)
      expect(zapisy()).toHaveLength(1)

      await przywroc(serwer)
      expect(kontener.textContent).not.toContain('NIEZAPISANE')
      expect(kontener.textContent).toContain('Zapisano zmiany z czasu przerwy: „Cofnij”.')
      expect(zapisy()).toHaveLength(2)
      expect(serwer.postep.zebrane).toEqual({})
      expect(pozycja('stały').classList.contains('gotowe')).toBe(false)
      expect(przycisk('Spakowano')?.disabled).toBe(false)
      expect(window.sessionStorage.getItem(ZMIANY)).toBeNull()

      await sprawdzJeszczeRaz()
      expect(zapisy()).toHaveLength(2)
      nicNieNadano()
    })

    it('przerwa wykryta przed „Wyczyść” (pakowanie próbne z brakiem): braki i liczniki zapisane raz po powrocie', async () => {
      const serwer = await przygotuj('CIEN')
      await renderuj()
      await act(async () => przycisk('Wszystko w koszyku')!.click())
      await zglosBrak()
      expect(zapiszBrak).toHaveBeenCalledExactlyOnceWith('d-Z', 'l-2:p-2', 1)
      expect(pozycja('zmieniony').textContent).toContain('Na półce nie było')

      await przerwij(serwer)
      await wyczyscWOkienku()
      expect(pozycja('zmieniony').textContent).not.toContain('Na półce nie było')
      expect(pozycja('stały').classList.contains('gotowe')).toBe(false)
      expect(kontener.textContent).toContain('NIEZAPISANE: „Wyczyść”.')
      expect(usunBrak).not.toHaveBeenCalled()
      expect(serwer.braki).toHaveProperty('l-2:p-2')

      await przywroc(serwer)
      expect(usunBrak).toHaveBeenCalledExactlyOnceWith('d-Z', 'f1')
      expect(serwer.braki).toEqual({})
      expect(serwer.postep.zebrane).toEqual({})
      expect(zapisy()).toHaveLength(2)
      expect(kontener.textContent).toContain('Zapisano zmiany z czasu przerwy: „Wyczyść”.')
      expect(pozycja('zmieniony').textContent).not.toContain('Na półce nie było')

      await sprawdzJeszczeRaz()
      expect(usunBrak).toHaveBeenCalledOnce()
      expect(zapiszBrak).toHaveBeenCalledOnce()
      expect(zapisy()).toHaveLength(2)
    })

    it.each([
      { zgub: 'przed' as const, zapisow: 3, zebrane: { 'l-1:p-1': 2 } },
      { zgub: 'po' as const, zapisow: 2, zebrane: {} },
    ])('ponowna przerwa podczas odzyskiwania „Wyczyść” ($zgub zapisem liczników): brak zdjęty raz, kolejka zachowana do następnego powrotu', async ({ zgub, zapisow, zebrane }) => {
      const serwer = await przygotuj('CIEN')
      await renderuj()
      await act(async () => przycisk('Wszystko w koszyku')!.click())
      await zglosBrak()
      await przerwij(serwer)
      await wyczyscWOkienku()
      const oczekujace = window.sessionStorage.getItem(ZMIANY)
      expect(oczekujace).not.toBeNull()

      // Pierwsze odzyskanie usuwa brak, ale zapis liczników traci odpowiedź.
      serwer.zgub = zgub
      await przywroc(serwer)
      expect(usunBrak).toHaveBeenCalledExactlyOnceWith('d-Z', 'f1')
      expect(serwer.braki).toEqual({})
      expect(serwer.postep.zebrane).toEqual(zebrane)
      expect(zapisy()).toHaveLength(2)
      expect(window.sessionStorage.getItem(ZMIANY)).toBe(oczekujace)
      expect(kontener.textContent).toContain('NIEZAPISANE: „Wyczyść”.')
      expect(przycisk('Spakowano')?.disabled).toBe(true)

      await przywroc(serwer)
      expect(serwer.postep.zebrane).toEqual({})
      expect(kontener.textContent).toContain('Zapisano zmiany z czasu przerwy: „Wyczyść”.')
      expect(window.sessionStorage.getItem(ZMIANY)).toBeNull()
      expect(przycisk('Spakowano')?.disabled).toBe(false)
      await sprawdzJeszczeRaz()
      expect(usunBrak).toHaveBeenCalledOnce()
      expect(zapiszBrak).toHaveBeenCalledOnce()
      expect(zapisy()).toHaveLength(zapisow)
      nicNieNadano()
    })

    it('„Cofnij” braku przy wykrytej przerwie (pakowanie próbne): brak zdjęty na ekranie, po powrocie usunięty raz', async () => {
      const serwer = await przygotuj('CIEN')
      await renderuj()
      await zglosBrak()
      await przerwij(serwer)
      await act(async () => przycisk('Cofnij')!.click())
      expect(pozycja('zmieniony').textContent).not.toContain('Na półce nie było')
      expect(kontener.textContent).toContain('NIEZAPISANE: „Cofnij”.')
      await przywroc(serwer)
      expect(usunBrak).toHaveBeenCalledExactlyOnceWith('d-Z', 'f1')
      expect(serwer.braki).toEqual({})
      expect(zapisy()).toHaveLength(0)
      await sprawdzJeszczeRaz()
      expect(usunBrak).toHaveBeenCalledOnce()
    })

    it.each([
      { zgub: 'po' as const, opis: 'zapis dotarł, odpowiedź nie', zapisow: 2 },
      { zgub: 'przed' as const, opis: 'zapis nie dotarł', zapisow: 3 },
    ])('brak odpowiedzi w trakcie „Cofnij” ($opis): tryb przerwy, cofnięcie czeka i po powrocie jest w bazie raz', async ({ zgub, zapisow }) => {
      const serwer = await przygotuj()
      await renderuj()
      await act(async () => przycisk('Wszystko w koszyku')!.click())
      serwer.zgub = zgub
      await act(async () => przycisk('Cofnij')!.click())
      await flush()
      expect(kontener.textContent).toContain('Brak połączenia z serwerem. Pakowanie i nadawanie wstrzymane.')
      expect(kontener.textContent).toContain('NIEZAPISANE: „Cofnij”.')
      expect(pozycja('stały').classList.contains('gotowe')).toBe(false)
      expect(kontener.textContent).not.toContain('Nie udało się cofnąć')

      await przywroc(serwer)
      expect(kontener.textContent).toContain('Zapisano zmiany z czasu przerwy: „Cofnij”.')
      expect(kontener.textContent).not.toContain('Sprawdź zawartość paczki')
      expect(serwer.postep.zebrane).toEqual({})
      expect(zapisy()).toHaveLength(zapisow)
      await sprawdzJeszczeRaz()
      expect(zapisy()).toHaveLength(zapisow)
    })

    it('brak odpowiedzi w trakcie „Wyczyść” (zdejmowanie braku): tryb przerwy, po powrocie brak zdjęty i liczniki wyzerowane raz', async () => {
      const serwer = await przygotuj('CIEN')
      await renderuj()
      await act(async () => przycisk('Wszystko w koszyku')!.click())
      await zglosBrak()
      usunBrak.mockImplementationOnce(async () => {
        throw new TypeError('Failed to fetch')
      })
      await wyczyscWOkienku()
      expect(kontener.textContent).toContain('Brak połączenia z serwerem.')
      expect(kontener.textContent).toContain('NIEZAPISANE: „Wyczyść”.')
      expect(kontener.textContent).not.toContain('Nie udało się wyczyścić')
      expect(pozycja('stały').classList.contains('gotowe')).toBe(false)
      expect(zapisy()).toHaveLength(1)

      await przywroc(serwer)
      expect(usunBrak).toHaveBeenCalledTimes(2)
      expect(serwer.braki).toEqual({})
      expect(serwer.postep.zebrane).toEqual({})
      expect(zapisy()).toHaveLength(2)
      await sprawdzJeszczeRaz()
      expect(usunBrak).toHaveBeenCalledTimes(2)
      expect(zapisy()).toHaveLength(2)
    })

    it.each([
      { opis: 'przejęte przez inną osobę', tekst: 'TEST Z: przejęte przez Osoba druga o 10:15. Pakuje je teraz ta osoba, z tego okna nic się już nie zapisze. Zamknij okno.' },
      { opis: 'po zalogowaniu innym kontem', tekst: 'Sesja pakowania jest już niedostępna.' },
    ])('zamówienie $opis w czasie przerwy: „Cofnij” z przerwy nie nadpisuje cudzego stanu, ekran wskazuje pozycje do sprawdzenia', async ({ tekst }) => {
      const przejete = { tekst: null as string | null }
      const serwer = await przygotuj('PRACA', przejete)
      await renderuj()
      await act(async () => przycisk('Wszystko w koszyku')!.click())
      await przerwij(serwer, 401)
      await act(async () => przycisk('Cofnij')!.click())
      przejete.tekst = tekst
      await przywroc(serwer)
      expect(zapisy()).toHaveLength(1)
      expect(serwer.postep.zebrane).toEqual({ 'l-1:p-1': 2 })
      expect(kontener.textContent).toContain(tekst)
      expect(kontener.textContent).toContain('Zmiany z czasu przerwy („Cofnij”) nie zostały zapisane. Sprawdź: Produkt testowy stały.')
      expect(kontener.textContent).not.toContain('NIEZAPISANE')
      expect(przycisk('Spakowano')?.disabled ?? true).toBe(true)
      expect(window.sessionStorage.getItem(ZMIANY)).toBeNull()
      nicNieNadano()
    })

    it('przerwane „Spakowano” (wynik nieznany): „Cofnij” i „Wyczyść” zostają wyłączone', async () => {
      const serwer = await przygotuj()
      await renderuj()
      zapiszWynik.mockImplementation(async () => {
        serwer.dziala = false
        throw new TypeError('Failed to fetch')
      })
      await act(async () => przycisk('Wszystko w koszyku')!.click())
      await act(async () => przycisk('Spakowano')!.click())
      await act(async () => document.querySelector<HTMLButtonElement>('.st-gabaryty button')!.click())
      await flush()
      expect(kontener.textContent).toContain('Brak połączenia z serwerem.')
      await act(async () => przycisk('← Wróć do pozycji')?.click())
      for (const t of ['Wyczyść', 'Cofnij']) expect(przycisk(t)?.disabled ?? true, t).toBe(true)
    })

    it('odświeżenie karty z niezapisanym „Cofnij”: zmiana zapisuje się po powrocie sieci, bez ponownego otwierania zamówienia', async () => {
      const serwer = await przygotuj()
      serwer.postep = { wersja: 'op1', ostatnia: 'op1', ostatniKlucz: 'l-1:p-1', zebrane: { 'l-1:p-1': 2 }, limity: POSTEP_LIMITY }
      window.sessionStorage.setItem(ZMIANY, JSON.stringify({ drillId: 'd-Z', operacje: ['Cofnij'], zebrane: { 'l-1:p-1': 0 }, braki: {} }))
      otworzZListy.mockClear()
      await renderuj()
      await flush()
      expect(otworzZListy).not.toHaveBeenCalled()
      expect(zapisy()).toHaveLength(1)
      expect(serwer.postep.zebrane).toEqual({})
      expect(kontener.textContent).toContain('Zapisano zmiany z czasu przerwy: „Cofnij”.')
      expect(window.sessionStorage.getItem(ZMIANY)).toBeNull()
    })
  })
})

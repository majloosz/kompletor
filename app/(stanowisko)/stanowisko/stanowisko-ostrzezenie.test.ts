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

vi.mock('./akcje', () => ({
  otworzZListy: (id: string) => otworzZListy(id),
  podgladZamowienia: vi.fn(),
  dolozDoPaczki: vi.fn(),
  przejmijZamowienie: vi.fn(),
  skanujKarte: vi.fn(),
  towarUzupelnionyNaStanowisku: vi.fn(),
  usunBrak: vi.fn(),
  wynikTowaruUzupelnionego: vi.fn(),
  zapiszBrak: vi.fn(),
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

  /** Serwer z potwierdzonym postępem; `serwer.dziala = false` = odpowiedź 503 (Wi-Fi działa, serwer nie). */
  function serwerPostepu(z: ZamowienieEkranu, przejete: { tekst: string | null } = { tekst: null }) {
    const serwer = { dziala: true, postep: { wersja: null as string | null, ostatnia: null as string | null, ostatniKlucz: null as string | null, zebrane: {} as Record<string, number>, limity: POSTEP_LIMITY } }
    fetchPostep.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (!serwer.dziala) return new Response(null, { status: 503 })
      if (!init?.body) return new Response(null, { status: 204 })
      if (przejete.tekst) return Response.json({ typ: 'blokada', tekst: przejete.tekst })
      const p = JSON.parse(String(init.body))
      if (p.typ === 'zapisz') serwer.postep = { wersja: p.id, ostatnia: p.id, ostatniKlucz: Object.keys(p.zebrane).at(-1) ?? null, zebrane: p.zebrane, limity: p.limity }
      return Response.json({ typ: 'otwarte', z, braki: {}, postep: serwer.postep })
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
})

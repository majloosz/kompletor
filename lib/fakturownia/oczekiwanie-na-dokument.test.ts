import { describe, expect, it } from 'vitest'
import { KlientFakturowni } from './klient'
import { gotowaDoOczekiwania, odczytajGotowosc, type DowodOczekiwania } from './oczekiwanie-na-dokument'

const przesylka = {
  state: 'UTWORZONA', packageNo: 1, extraNo: 0, trackingNumber: '630123456789012345678901', labelFormat: 'PDF',
  labelFetchedAt: new Date('2026-03-16T10:00:00Z'), labelCiphertext: new Uint8Array([34, 125]),
  labelIv: new Uint8Array([63, 16]), labelAuthTag: new Uint8Array([42, 99]), labelKeyVersion: 1,
}
const dowod: DowodOczekiwania = {
  packageNo: 1, przesylka, rezerwacjaId: '512', rezerwacjaStan: 'AKTYWNA', magazynId: 7,
  pozycjeRezerwacji: { '114': 2, '219': 1.5 }, pozycjePaczki: { '114': 2, '219': 1.5 }, calaPaczka: true,
}
const rezerwacja = { id: 512, kind: 'res', warehouse_id: 7 }
const akcje = [
  { id: 1701, warehouse_document_id: 512, product_id: 114, quantity: 2 },
  { id: 1702, warehouse_document_id: 512, product_id: 219, quantity: 1.5 },
]

describe('Oczekiwanie na dokument po nadaniu całej paczki (KOMP-9 i KOMP-18)', () => {
  it('wymaga zapisanej etykiety, numeru i zgodnej rezerwacji całej paczki', () => {
    expect(gotowaDoOczekiwania(dowod, rezerwacja, akcje)).toBe(true)
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, trackingNumber: null } }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, labelCiphertext: null } }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, labelAuthTag: null } }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, packageNo: 2 } }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, extraNo: 1 } }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, calaPaczka: false }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, pozycjePaczki: { '114': 1, '219': 1.5 } }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania(dowod, null, akcje)).toBe(false)
    expect(gotowaDoOczekiwania(dowod, { ...rezerwacja, id: 513 }, akcje)).toBe(false)
    expect(gotowaDoOczekiwania(dowod, { ...rezerwacja, warehouse_id: 8 }, akcje)).toBe(false)
    expect(gotowaDoOczekiwania(dowod, rezerwacja, [akcje[0]])).toBe(false)
    expect(gotowaDoOczekiwania(dowod, rezerwacja, [{ ...akcje[0], warehouse_document_id: 513 }, akcje[1]])).toBe(false)
  })

  // Plan 1.2, moment sprzedaży: wystarczy przesyłka główna utworzona u przewoźnika, z numerem i zapisaną etykietą
  // (PDF albo ZPL). Dowód gotowości nie ma pól druku, więc wynik zlecenia druku nie wchodzi w warunek.
  it('moment sprzedaży: przesyłka utworzona u przewoźnika, numer i kompletna zapisana etykieta (plan 1.2)', () => {
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, labelFormat: 'ZPL' } }, rezerwacja, akcje)).toBe(true)
    // przed nadaniem albo przy nadaniu bez pewnego wyniku nie ma sprzedaży
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: null }, rezerwacja, akcje)).toBe(false)
    for (const state of ['TWORZENIE', 'NIEJEDNOZNACZNA', 'BLAD', 'ANULOWANA']) {
      expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, state } }, rezerwacja, akcje), state).toBe(false)
    }
    // sam numer bez etykiety (etykieta opóźniona u przewoźnika) nie wystarcza i odwrotnie
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, trackingNumber: '   ' } }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, labelFetchedAt: null } }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, labelFetchedAt: new Date(Number.NaN) } }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, labelFormat: null } }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, labelFormat: 'PNG' } }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, labelIv: new Uint8Array() } }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, labelKeyVersion: 0 } }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, przesylka: { ...przesylka, labelKeyVersion: null } }, rezerwacja, akcje)).toBe(false)
    // RES musi być aktywny (nie zwalniany ani zwolniony) i dotyczyć bieżącej paczki
    expect(gotowaDoOczekiwania({ ...dowod, rezerwacjaStan: 'ZWALNIANIE' }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, rezerwacjaId: null }, rezerwacja, akcje)).toBe(false)
    expect(gotowaDoOczekiwania({ ...dowod, packageNo: 0, przesylka: { ...przesylka, packageNo: 0 } }, rezerwacja, akcje)).toBe(false)
  })

  it('czyta rezerwację i jej akcje bez zapisu (KOMP-18)', async () => {
    const zadania: string[] = []
    const api = new KlientFakturowni({
      subdomena: 'przyklad', token: 'test', minIntervalMs: 0, proby: 1,
      fetch: async (url, init) => {
        const adres = new URL(String(url))
        zadania.push(`${init?.method ?? 'GET'} ${adres.pathname}`)
        if (adres.pathname === '/warehouse_documents/512.json') return Response.json(rezerwacja)
        if (adres.pathname === '/warehouse_actions.json' && adres.searchParams.get('warehouse_document_id') === '512') return Response.json(adres.searchParams.get('page') === '1' ? akcje : [])
        return new Response(null, { status: 404 })
      },
    })
    expect(await odczytajGotowosc(api, dowod)).toBe(true)
    expect(zadania).toEqual(['GET /warehouse_documents/512.json', 'GET /warehouse_actions.json', 'GET /warehouse_actions.json'])
  })

  it('przed zapisem etykiety nie odpytuje Fakturowni (KOMP-9)', async () => {
    const zadania: string[] = []
    const api = new KlientFakturowni({
      subdomena: 'przyklad', token: 'test', minIntervalMs: 0, proby: 1,
      fetch: async (url) => {
        zadania.push(new URL(String(url)).pathname)
        return new Response(null, { status: 404 })
      },
    })
    expect(await odczytajGotowosc(api, { ...dowod, przesylka: { ...przesylka, labelFetchedAt: null } })).toBe(false)
    expect(zadania).toEqual([])
  })

  it('po braku rezerwacji nie podejmuje zapisu ani nie zgaduje wyniku (KOMP-18)', async () => {
    const zadania: string[] = []
    const api = new KlientFakturowni({
      subdomena: 'przyklad', token: 'test', minIntervalMs: 0, proby: 1,
      fetch: async (url, init) => {
        zadania.push(`${init?.method ?? 'GET'} ${new URL(String(url)).pathname}`)
        return new Response(null, { status: 404 })
      },
    })
    expect(await odczytajGotowosc(api, dowod)).toBe(false)
    expect(zadania).toEqual(['GET /warehouse_documents/512.json'])
  })
})

// 2.2 „Zmiana gabarytu i wymiana etykiety” (docs/plan-obiegu-zamowien.md): czyste reguły anulowania przesyłki
// i korekty etykiety dla Base Courier, InPost ShipX i Wysyłam z Allegro. Bez bazy i bez sieci; opisują obecne
// działanie (weryfikacja 19.12.2026), także różnice zostawione do decyzji Miłosza.
import { describe, expect, it } from 'vitest'
import { BASE_COURIER_ZAPIS_KEY } from '../adaptery/basecourier-zapis'
import { ALLEGRO_WYSYLAM_ZAPIS_KEY } from '../adaptery/allegro-wysylam-zapis'
import { INPOST_SHIPX_ZAPIS_KEY } from '../adaptery/inpost-zapis'
import { sprawaPrzesylki } from '../panel/sprawy-obiegu'
import { kontraktKorektyEtykiety, moznaAnulowacPaczke } from './korekta-etykiety'
import { odmowaAnulowania, przewoznikAnuluje, RECZNA_KEY } from './nadanie'

const dzis = new Date('2026-12-19T09:00:00Z')
const przesylka = { id: 'p1', state: 'UTWORZONA', externalRef: 'ext-1', pickupCarrierKey: null, handedOverAt: null }
const zamowienie = { status: 'SPAKOWANE', fakturowniaDokument: null }
const doAnulowania = { adapterKey: ALLEGRO_WYSYLAM_ZAPIS_KEY, state: 'UTWORZONA', externalRef: 'ext-1', extraNo: 0, handedOverAt: null, pickupCarrierKey: null } as const

describe('przewoźnik anuluje z Kompletora (manifest shipment.cancel)', () => {
  it.each([
    [BASE_COURIER_ZAPIS_KEY, true],
    [ALLEGRO_WYSYLAM_ZAPIS_KEY, true],
    [INPOST_SHIPX_ZAPIS_KEY, false],
    ['inpost.shipx.v1', false],
    ['allegro.wysylam.v1', false],
    [RECZNA_KEY, false],
    ['nieznany.v1', false],
  ])('%s → %s', (adapterKey, anuluje) => {
    expect(przewoznikAnuluje(adapterKey)).toBe(anuluje)
  })
})

describe('kontrakt korekty etykiety dla trzech modułów nadawania', () => {
  it('ShipX bez anulowania, Wysyłam z Allegro z anulowaniem, Base Courier bez korekty gabarytu', () => {
    expect(kontraktKorektyEtykiety(INPOST_SHIPX_ZAPIS_KEY)).toEqual({ operator: 'InPost ShipX', anuluje: false })
    expect(kontraktKorektyEtykiety(ALLEGRO_WYSYLAM_ZAPIS_KEY)).toEqual({ operator: 'Wysyłam z Allegro', anuluje: true })
    // Base Courier anuluje przesyłkę („Anuluj przesyłkę”), ale nie ma zgłoszenia zmiany gabarytu (decyzja Miłosza)
    expect(kontraktKorektyEtykiety(BASE_COURIER_ZAPIS_KEY)).toBeNull()
  })
})

describe('przycisk „Anuluj przesyłkę” (moznaAnulowacPaczke)', () => {
  it('utworzona przesyłka przed przekazaniem i bez dokumentu sprzedaży', () => {
    expect(moznaAnulowacPaczke(przesylka, zamowienie)).toBe(true)
  })

  it.each(['TWORZENIE', 'NIEJEDNOZNACZNA', 'BLAD', 'ANULOWANA'])('stan %s: bez anulowania', (state) => {
    expect(moznaAnulowacPaczke({ ...przesylka, state }, zamowienie)).toBe(false)
  })

  it('bez identyfikatora u przewoźnika, usługa Allegro (carrierId ALLEGRO) albo paczka przekazana: bez anulowania', () => {
    expect(moznaAnulowacPaczke({ ...przesylka, externalRef: null }, zamowienie)).toBe(false)
    expect(moznaAnulowacPaczke({ ...przesylka, pickupCarrierKey: 'ALLEGRO' }, zamowienie)).toBe(false)
    expect(moznaAnulowacPaczke({ ...przesylka, pickupCarrierKey: 'INPOST' }, zamowienie)).toBe(true)
    expect(moznaAnulowacPaczke({ ...przesylka, handedOverAt: dzis }, zamowienie)).toBe(false)
  })

  it.each(['WYSLANE', 'ODEBRANE'])('zamówienie %s: bez anulowania', (status) => {
    expect(moznaAnulowacPaczke(przesylka, { ...zamowienie, status })).toBe(false)
  })

  it('rozpoczęty dokument sprzedaży tej przesyłki blokuje anulowanie; dokument innej przesyłki nie', () => {
    expect(moznaAnulowacPaczke(przesylka, { ...zamowienie, fakturowniaDokument: { shipmentId: 'p1' } })).toBe(false)
    expect(moznaAnulowacPaczke(przesylka, { ...zamowienie, fakturowniaDokument: { shipmentId: 'inna' } })).toBe(true)
  })
})

describe('odmowa anulowania po stronie serwera (odmowaAnulowania)', () => {
  it('paczka ręczna: numer wycofuje się na karcie zamówienia', () => {
    expect(odmowaAnulowania({ ...doAnulowania, adapterKey: RECZNA_KEY })).toMatch(/Wycofaj numer/)
  })

  it.each(['TWORZENIE', 'NIEJEDNOZNACZNA', 'BLAD', 'ANULOWANA'] as const)('stan %s: tylko utworzona przesyłka', (state) => {
    expect(odmowaAnulowania({ ...doAnulowania, state })).toBe('Anuluje się tylko utworzoną przesyłkę.')
  })

  it('bez identyfikatora u przewoźnika: odmowa', () => {
    expect(odmowaAnulowania({ ...doAnulowania, externalRef: null })).toBe('Anuluje się tylko utworzoną przesyłkę.')
  })

  it('bez zamówienia sprawdza tylko przesyłkę', () => {
    expect(odmowaAnulowania(doAnulowania)).toBeNull()
    expect(odmowaAnulowania(doAnulowania, null)).toBeNull()
  })

  it.each(['WYSLANE', 'ODEBRANE'] as const)('główna przesyłka zamówienia %s: anulowanie tylko w panelu przewoźnika', (status) => {
    expect(odmowaAnulowania(doAnulowania, { status })).toBe('Paczka jest już wysłana: anulowanie tylko w panelu przewoźnika.')
  })

  it('dodatkowa przesyłka wysłanego zamówienia nie jest blokowana statusem zamówienia', () => {
    expect(odmowaAnulowania({ ...doAnulowania, extraNo: 1 }, { status: 'WYSLANE' })).toBeNull()
  })

  it.each(['DO_REALIZACJI', 'SPAKOWANE', 'DO_WYSLANIA', 'DO_WYJASNIENIA'] as const)('zamówienie %s: można pytać przewoźnika', (status) => {
    expect(odmowaAnulowania(doAnulowania, { status })).toBeNull()
  })

  it('paczka przekazana kurierowi: odmowa także przed statusem Wysłane i dla dosyłki', () => {
    expect(odmowaAnulowania({ ...doAnulowania, handedOverAt: dzis })).toMatch(/przekazana kurierowi/)
    expect(odmowaAnulowania({ ...doAnulowania, handedOverAt: dzis, extraNo: 1 }, { status: 'SPAKOWANE' })).toMatch(/przekazana kurierowi/)
  })

  it('usługa Allegro: odmowa przed pytaniem przewoźnika', () => {
    expect(odmowaAnulowania({ ...doAnulowania, pickupCarrierKey: 'ALLEGRO' })).toMatch(/usługi Allegro/)
  })

  it('paczka przed przekazaniem, usługa InPost: można pytać przewoźnika', () => {
    expect(odmowaAnulowania({ ...doAnulowania, pickupCarrierKey: 'INPOST' }, { status: 'SPAKOWANE' })).toBeNull()
  })
})

describe('sprawy 1.5 po anulowaniu', () => {
  const paczka = { id: 'p1', carrier: 'ALLEGRO' as const, trackingNumber: 'stary', labelFetchedAt: dzis, createdAt: new Date('2026-12-18T09:00:00Z'), packageNo: 1, extraNo: 0, labelError: null }

  it('anulowana przesyłka sama nie jest sprawą nadania', () => {
    expect(sprawaPrzesylki({ ...paczka, state: 'ANULOWANA' }, dzis)).toBeNull()
  })

  it('nieudane ponowne nadanie po anulowaniu jest sprawą nadania', () => {
    expect(sprawaPrzesylki({ ...paczka, id: 'p2', state: 'BLAD', trackingNumber: null, labelFetchedAt: null }, dzis)).toMatchObject({ rodzaj: 'nadanie', powod: 'Przewoźnik nie utworzył przesyłki.' })
  })
})

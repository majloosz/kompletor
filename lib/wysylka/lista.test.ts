// czyste funkcje listy przesyłek (bez bazy).
import { describe, expect, it } from 'vitest'
import { ALLEGRO_WYSYLAM_ZAPIS_KEY } from '../adaptery/allegro-wysylam-zapis'
import { BASE_COURIER_ZAPIS_KEY } from '../adaptery/basecourier-zapis'
import { INPOST_SHIPX_ZAPIS_KEY } from '../adaptery/inpost-zapis'
import { anulowalnaNaLiscie, filtryPrzesylekZ, idPrzesylekZ, kluczKonta, nazwaModulu } from './lista'
import { RECZNA_KEY } from './nadanie'

// licznik „Anuluj przesyłki” liczy tylko to, czego serwer nie odrzuci przed adapterem (luka z 3.1 planu obiegu)
describe('lista przesyłek: anulowalna (licznik „Anuluj przesyłki”)', () => {
  const gotowa = { adapterKey: BASE_COURIER_ZAPIS_KEY, state: 'UTWORZONA', externalRef: 'ext-1', extraNo: 0, handedOverAt: null, pickupCarrierKey: null } as const
  const spakowane = { status: 'SPAKOWANE' } as const

  it('zwykła utworzona przesyłka przewoźnika, który anuluje: anulowalna', () => {
    expect(anulowalnaNaLiscie(gotowa, spakowane)).toBe(true)
    expect(anulowalnaNaLiscie({ ...gotowa, adapterKey: ALLEGRO_WYSYLAM_ZAPIS_KEY, pickupCarrierKey: 'INPOST' }, spakowane)).toBe(true)
  })

  it('paczka przekazana kurierowi: nieanulowalna', () => {
    expect(anulowalnaNaLiscie({ ...gotowa, handedOverAt: new Date('2026-12-19T09:00:00Z') }, spakowane)).toBe(false)
  })

  it('usługa Allegro (pickupCarrierKey ALLEGRO): nieanulowalna', () => {
    expect(anulowalnaNaLiscie({ ...gotowa, adapterKey: ALLEGRO_WYSYLAM_ZAPIS_KEY, pickupCarrierKey: 'ALLEGRO' }, spakowane)).toBe(false)
  })

  it.each(['TWORZENIE', 'NIEJEDNOZNACZNA', 'BLAD', 'ANULOWANA'] as const)('stan %s: nieanulowalna', (state) => {
    expect(anulowalnaNaLiscie({ ...gotowa, state }, spakowane)).toBe(false)
  })

  it('bez identyfikatora u przewoźnika, przewoźnik bez anulowania albo paczka ręczna: nieanulowalna', () => {
    expect(anulowalnaNaLiscie({ ...gotowa, externalRef: null }, spakowane)).toBe(false)
    expect(anulowalnaNaLiscie({ ...gotowa, adapterKey: INPOST_SHIPX_ZAPIS_KEY }, spakowane)).toBe(false)
    expect(anulowalnaNaLiscie({ ...gotowa, adapterKey: RECZNA_KEY }, spakowane)).toBe(false)
  })

  it.each(['WYSLANE', 'ODEBRANE'] as const)('zamówienie %s: główna nieanulowalna, dodatkowa jak serwer', (status) => {
    expect(anulowalnaNaLiscie(gotowa, { status })).toBe(false)
    expect(anulowalnaNaLiscie({ ...gotowa, extraNo: 1 }, { status })).toBe(true)
  })

  it('dosyłka wysłanego zamówienia przekazana kurierowi: nieanulowalna', () => {
    expect(anulowalnaNaLiscie({ ...gotowa, extraNo: 1, handedOverAt: new Date('2026-12-19T09:00:00Z') }, { status: 'WYSLANE' })).toBe(false)
  })
})

describe('lista przesyłek: pomocnicze', () => {
  it('nazwa modułu bez opisu technicznego', () => {
    expect(nazwaModulu('DPD Polska (bezpośrednio, zapis za wyłącznikiem)')).toBe('DPD Polska')
    expect(nazwaModulu('InPost ShipX z tworzeniem przesyłek (za wyłącznikiem)')).toBe('InPost ShipX')
    expect(nazwaModulu('Base Courier')).toBe('Base Courier')
  })
  it('klucz konta i identyfikatory z adresu', () => {
    expect(kluczKonta('dpd.services.zapis.v1', 'EMPIK')).toBe('dpd.services.zapis.v1~EMPIK')
    expect(kluczKonta('dpd.services.zapis.v1', null)).toBe('dpd.services.zapis.v1')
    expect(idPrzesylekZ('a1,b2,a1,../x, c3 ', 10)).toEqual({ ids: ['a1', 'b2', 'c3'], zaDuzo: false })
    expect(idPrzesylekZ(['a1,b2', 'c3'], 2)).toEqual({ ids: ['a1', 'b2'], zaDuzo: true })
  })
  it('filtry: numer bez spacji, konto drugie', () => {
    expect(filtryPrzesylekZ({ numer: ' 0000 1234 ', konto: 'dpd.services.zapis.v1~EMPIK' })).toMatchObject({ numer: '00001234', konto: 'dpd.services.zapis.v1~EMPIK' })
  })
})

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { KorektaGabarytu } from '@/app/(panel)/zamowienia/[id]/korekta-gabarytu'
import { ALLEGRO_WYSYLAM_ZAPIS_KEY } from '../adaptery/allegro-wysylam-zapis'
import { INPOST_SHIPX_ZAPIS_KEY } from '../adaptery/inpost-zapis'
import { kontraktKorektyEtykiety, stanKorektyEtykiety } from './korekta-etykiety'

vi.mock('@/app/(panel)/zamowienia/[id]/korekta-gabarytu-akcja', () => ({ korektaGabarytuAkcja: vi.fn() }))

const profil = { id: 'b', nazwa: 'Karton B', lengthCm: 40, widthCm: 24, heightCm: 16, weightG: 2000 }
const dzis = new Date('2026-12-10T09:00:00Z')

describe('kontrakt korekty etykiety', () => {
  it.each([
    [INPOST_SHIPX_ZAPIS_KEY, false],
    [ALLEGRO_WYSYLAM_ZAPIS_KEY, true],
  ])('pokazuje dostępne działania dla %s i umożliwia zachowanie etykiety po odmowie', (adapterKey, anuluje) => {
    const kontrakt = kontraktKorektyEtykiety(adapterKey)!
    expect(kontrakt.anuluje).toBe(anuluje)
    const html = renderToStaticMarkup(createElement(KorektaGabarytu, {
      orderId: 'zam', shipmentId: 'przesylka', dane: {
        kontrakt,
        dotychczasowy: { gabaryt: 'A', wagaKg: 1, numer: 'stary', profil: { ...profil, nazwa: 'Karton A' } },
        profile: [], zgloszenie: profil, stan: 'DOTYCHCZASOWA', nowyNumer: null,
      },
    }))
    expect(html).toContain('Karton B')
    expect(html).toContain('Karton A')
    expect(html).toContain('stary')
    expect(html.includes('Anulowanie w Kompletorze jest dostępne')).toBe(anuluje)
    expect(html).toContain('Zostaje dotychczasowa etykieta')
    expect(html).not.toContain('Zamknij po sprawdzeniu nowej etykiety')
  })

  it('pomija manifesty odczytu i moduły spoza tego obiegu', () => {
    for (const key of ['inpost.shipx.v1', 'allegro.wysylam.v1', 'reczna']) expect(kontraktKorektyEtykiety(key)).toBeNull()
  })

  it('potwierdza wymianę po anulowaniu i pojawieniu się kolejnego numeru z etykietą', () => {
    const stara = { state: 'UTWORZONA', trackingNumber: 'stara' }
    const anulowana = { ...stara, state: 'ANULOWANA' }
    const nowa = { trackingNumber: 'nowa', labelFetchedAt: dzis }
    expect(stanKorektyEtykiety(stara, nowa)).toBe('DOTYCHCZASOWA')
    expect(stanKorektyEtykiety(anulowana, null)).toBe('CZEKA_NA_NOWA')
    expect(stanKorektyEtykiety(anulowana, { ...nowa, labelFetchedAt: null })).toBe('CZEKA_NA_NOWA')
    expect(stanKorektyEtykiety(anulowana, { ...nowa, trackingNumber: 'stara' })).toBe('CZEKA_NA_NOWA')
    expect(stanKorektyEtykiety(anulowana, nowa)).toBe('NOWA_GOTOWA')
  })
})

// Granice wymiany etykiety (2.2, testy 20.12.2026): tylko potwierdzone anulowanie zmienia stan, a nowa etykieta
// musi mieć niepusty numer inny niż stary. Opis obecnego działania, bez zmiany kodu.
describe('granice stanu korekty etykiety', () => {
  const nowa = { trackingNumber: 'nowa', labelFetchedAt: dzis }

  it.each(['UTWORZONA', 'TWORZENIE', 'NIEJEDNOZNACZNA', 'BLAD'])('stara w stanie %s: zostaje dotychczasowa, nawet gdy jest gotowa nowa', (state) => {
    expect(stanKorektyEtykiety({ state, trackingNumber: 'stara' }, nowa)).toBe('DOTYCHCZASOWA')
    expect(stanKorektyEtykiety({ state, trackingNumber: 'stara' }, null)).toBe('DOTYCHCZASOWA')
  })

  it('nowa z etykietą, ale bez numeru albo z pustym numerem: czeka na nową', () => {
    const anulowana = { state: 'ANULOWANA', trackingNumber: 'stara' }
    expect(stanKorektyEtykiety(anulowana, { ...nowa, trackingNumber: null })).toBe('CZEKA_NA_NOWA')
    expect(stanKorektyEtykiety(anulowana, { ...nowa, trackingNumber: '' })).toBe('CZEKA_NA_NOWA')
  })

  it('stara bez numeru: każda nowa etykieta z numerem kończy wymianę', () => {
    expect(stanKorektyEtykiety({ state: 'ANULOWANA', trackingNumber: null }, nowa)).toBe('NOWA_GOTOWA')
    expect(stanKorektyEtykiety({ state: 'ANULOWANA', trackingNumber: null }, { ...nowa, labelFetchedAt: null })).toBe('CZEKA_NA_NOWA')
  })

  it('numery porównywane dokładnie: różnica tylko w spacjach albo wielkości liter liczy się jako nowy numer', () => {
    // do decyzji (plan 2.2): ten sam numer zapisany inaczej zamknąłby wymianę bez nowej etykiety
    const anulowana = { state: 'ANULOWANA', trackingNumber: 'ABC123' }
    expect(stanKorektyEtykiety(anulowana, { ...nowa, trackingNumber: 'ABC123' })).toBe('CZEKA_NA_NOWA')
    expect(stanKorektyEtykiety(anulowana, { ...nowa, trackingNumber: ' ABC123' })).toBe('NOWA_GOTOWA')
    expect(stanKorektyEtykiety(anulowana, { ...nowa, trackingNumber: 'abc123' })).toBe('NOWA_GOTOWA')
  })
})

describe('blok „Zmień gabaryt przesyłki” według stanu korekty', () => {
  const kontrakt = { operator: 'Wysyłam z Allegro', anuluje: true }
  const dotychczasowy = { gabaryt: 'A', wagaKg: 1, numer: 'stary', profil: null }
  const render = (dane: Partial<Parameters<typeof KorektaGabarytu>[0]['dane']>) => renderToStaticMarkup(createElement(KorektaGabarytu, {
    orderId: 'zam', shipmentId: 'przesylka',
    dane: { kontrakt, dotychczasowy, profile: [], zgloszenie: profil, stan: 'DOTYCHCZASOWA', nowyNumer: null, ...dane },
  }))

  it('po anulowaniu, przed nową etykietą: bez żadnego przycisku zamknięcia i bez opisu anulowania', () => {
    const html = render({ stan: 'CZEKA_NA_NOWA' })
    expect(html).toContain('Dotychczasowa etykieta jest anulowana')
    expect(html).toContain('Zmiana gabarytu do wyjaśnienia')
    expect(html).not.toContain('Zostaje dotychczasowa etykieta')
    expect(html).not.toContain('Zamknij po sprawdzeniu nowej etykiety')
    expect(html).not.toContain('Anulowanie w Kompletorze jest dostępne')
    expect(html).not.toContain('Zgłoś zmianę gabarytu')
  })

  it('nowa etykieta gotowa: nowy numer i tylko zamknięcie po sprawdzeniu nowej etykiety', () => {
    const html = render({ stan: 'NOWA_GOTOWA', nowyNumer: 'NOWY-1' })
    expect(html).toContain('Nowy numer nadania NOWY-1')
    expect(html).toContain('Zamknij po sprawdzeniu nowej etykiety')
    expect(html).not.toContain('Zostaje dotychczasowa etykieta')
    expect(html).not.toContain('Anulowanie w Kompletorze jest dostępne')
  })

  it('bez zgłoszenia: wybór profilu, a przycisk zgłoszenia dopiero po wyborze', () => {
    const html = render({ zgloszenie: null, profile: [profil] })
    expect(html).toContain('Zmień gabaryt przesyłki')
    expect(html).toContain('Wybierz profil paczki')
    expect(html).not.toContain('Zgłoś zmianę gabarytu')
    expect(html).not.toContain('Zostaje dotychczasowa etykieta')
  })

  it('bez zgłoszenia i bez profili przewoźnika: podpowiedź dodania profilu', () => {
    const html = render({ zgloszenie: null, profile: [], kontrakt: { operator: 'InPost ShipX', anuluje: false } })
    expect(html).toContain('Dodaj profil paczki dla InPost ShipX')
    expect(html).not.toContain('Wybierz profil paczki')
    expect(html).not.toContain('Zgłoś zmianę gabarytu')
  })
})

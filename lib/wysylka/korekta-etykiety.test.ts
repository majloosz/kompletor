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

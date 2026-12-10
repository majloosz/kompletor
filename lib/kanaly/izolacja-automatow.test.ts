import { describe, expect, it } from 'vitest'
import { regulaWykluczaKonto } from './izolacja-automatow'

describe('izolacja konta przed aktywacją zgodnie z pilotażem cienia', () => {
  it('odrzuca regułę bez wykluczenia oraz źródło obejmujące konto', () => {
    expect(regulaWykluczaKonto([], 'ALLEGRO', 'sklep-1')).toBe(false)
    expect(regulaWykluczaKonto([{ typ: 'zrodlo', wartosci: ['ALLEGRO'] }], 'ALLEGRO', 'sklep-1')).toBe(false)
    expect(regulaWykluczaKonto([{ typ: 'zrodlo', wartosci: ['ALLEGRO:sklep-1'] }], 'ALLEGRO', 'sklep-1')).toBe(false)
  })

  it('rozpoznaje wykluczenie konta bez wykluczenia innego konta', () => {
    const conditions = [{ typ: 'zrodlo', nie: true, wartosci: ['ALLEGRO:sklep-1'] }]
    expect(regulaWykluczaKonto(conditions, 'ALLEGRO', 'sklep-1')).toBe(true)
    expect(regulaWykluczaKonto(conditions, 'ALLEGRO', 'sklep-2')).toBe(false)
    expect(regulaWykluczaKonto([{ typ: 'zrodlo', wartosci: ['WOO:sklep-2'] }], 'ALLEGRO', 'sklep-1')).toBe(true)
  })

  it('nie uznaje nieczytelnych warunków za dowód izolacji', () => {
    expect(regulaWykluczaKonto(null, 'ALLEGRO', 'sklep-1')).toBe(false)
    expect(regulaWykluczaKonto([{ typ: 'zrodlo', nie: 'tak', wartosci: ['ALLEGRO'] }], 'ALLEGRO', 'sklep-1')).toBe(false)
    expect(regulaWykluczaKonto([{ typ: 'zrodlo', wartosci: [] }], 'ALLEGRO', 'sklep-1')).toBe(false)
  })
})

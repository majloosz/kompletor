import { describe, expect, it } from 'vitest'
import { opisOdliczania } from './odliczanie'

const teraz = Date.parse('2026-03-30T10:00:00Z')
const za = (min: number, s = 0) => teraz + min * 60_000 + s * 1000

describe('odliczanie w kolejce pakowania', () => {
  it('do odbioru kuriera albo do nadania Allegro', () => {
    expect(opisOdliczania(za(45), teraz, true)).toBe('do odbioru 45 min')
    expect(opisOdliczania(za(45), teraz, false)).toBe('do nadania 45 min')
  })

  it('od godziny pokazuje godziny i minuty', () => {
    expect(opisOdliczania(za(59), teraz, true)).toBe('do odbioru 59 min')
    expect(opisOdliczania(za(60), teraz, true)).toBe('do odbioru 1 godz. 0 min')
    expect(opisOdliczania(za(125), teraz, true)).toBe('do odbioru 2 godz. 5 min')
  })

  it('niepełną minutę ucina, a po terminie liczy czas spóźnienia', () => {
    expect(opisOdliczania(za(0, 59), teraz, true)).toBe('do odbioru 0 min')
    expect(opisOdliczania(za(0), teraz, false)).toBe('do nadania 0 min')
    expect(opisOdliczania(za(0, -1), teraz, true)).toBe('po czasie 1 min')
    expect(opisOdliczania(za(-75), teraz, false)).toBe('po czasie 1 godz. 15 min')
  })

  it('odświeżenie zegara zmienia tylko czas, nie cel odliczania', () => {
    const doMs = za(61)
    expect(opisOdliczania(doMs, teraz, true)).toBe('do odbioru 1 godz. 1 min')
    expect(opisOdliczania(doMs, teraz + 15_000 * 8, true)).toBe('do odbioru 59 min')
  })
})

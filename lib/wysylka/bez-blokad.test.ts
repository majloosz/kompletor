// Granice przełącznika „nadanie bez blokad” (lib/wysylka/bez-blokad.ts, pilotaż 2026-12-18): które zapisy
// NADANIE_BEZ_BLOKAD wyłączają tryb, które go włączają, kiedy działa wartość domyślna i skąd funkcja czyta ustawienie.
// Bez bazy i sieci. vitest.config.mts ustawia NADANIE_BEZ_BLOKAD=0 dla wszystkich testów, więc odczyt z process.env
// sprawdzany jest przez vi.stubEnv i przywracany po każdym teście.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NADANIE_BEZ_BLOKAD_DOMYSLNIE, nadanieBezBlokad } from './bez-blokad'

const tryb = (v: string | undefined) => nadanieBezBlokad({ NADANIE_BEZ_BLOKAD: v })

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('nadanieBezBlokad: wyłączenie (pełne blokady)', () => {
  it('„0”, „false” i „nie” wyłączają tryb', () => {
    for (const v of ['0', 'false', 'nie']) expect(tryb(v), v).toBe(false)
  })

  it('wielkość liter bez znaczenia', () => {
    for (const v of ['FALSE', 'False', 'fAlSe', 'NIE', 'Nie', 'nIE']) expect(tryb(v), v).toBe(false)
  })

  it('białe znaki na brzegach są pomijane (spacja, tabulator, nowa linia, CR, twarda spacja)', () => {
    for (const v of [' 0', '0 ', '  0  ', '\t0', '0\n', '\r\n0\r\n', '\u00A00\u00A0', ' FALSE ', '\tnie\n']) expect(tryb(v), JSON.stringify(v)).toBe(false)
  })
})

describe('nadanieBezBlokad: włączenie', () => {
  it('„1”, „true” i „tak” włączają tryb', () => {
    for (const v of ['1', 'true', 'tak']) expect(tryb(v), v).toBe(true)
  })

  it('wielkość liter i białe znaki na brzegach bez znaczenia', () => {
    for (const v of ['TRUE', 'True', 'TAK', 'Tak', ' 1 ', '\t1\n', ' TRUE ', '\u00A0tak\u00A0']) expect(tryb(v), JSON.stringify(v)).toBe(true)
  })
})

describe('nadanieBezBlokad: wartość domyślna', () => {
  it('brak ustawienia = wartość domyślna (pusty obiekt, klucz z undefined)', () => {
    expect(nadanieBezBlokad({})).toBe(NADANIE_BEZ_BLOKAD_DOMYSLNIE)
    expect(tryb(undefined)).toBe(NADANIE_BEZ_BLOKAD_DOMYSLNIE)
  })

  it('pusty tekst i same białe znaki = brak ustawienia, nie wyłączenie', () => {
    for (const v of ['', ' ', '   ', '\t', '\n', '\u00A0']) expect(tryb(v), JSON.stringify(v)).toBe(NADANIE_BEZ_BLOKAD_DOMYSLNIE)
  })

  it('domyślnie włączony (pilotaż 2026-12-18): produkcja bez ustawienia nadaje bez blokad', () => {
    expect(NADANIE_BEZ_BLOKAD_DOMYSLNIE).toBe(true)
    expect(nadanieBezBlokad({})).toBe(true)
  })

  it('liczy się tylko klucz NADANIE_BEZ_BLOKAD zapisany wielkimi literami', () => {
    expect(nadanieBezBlokad({ nadanie_bez_blokad: '0' })).toBe(NADANIE_BEZ_BLOKAD_DOMYSLNIE)
    expect(nadanieBezBlokad({ NADANIE_BEZ_BLOKAD_X: '0', NADANIE_BLOKADY: '0' })).toBe(NADANIE_BEZ_BLOKAD_DOMYSLNIE)
    expect(nadanieBezBlokad({ nadanie_bez_blokad: '0', NADANIE_BEZ_BLOKAD: '1' })).toBe(true)
  })
})

describe('nadanieBezBlokad: źródło ustawienia', () => {
  it('bez argumentu czyta process.env (konfiguracja testów: 0 = pełne blokady)', () => {
    expect(process.env['NADANIE_BEZ_BLOKAD']).toBe('0')
    expect(nadanieBezBlokad()).toBe(false)
  })

  it('bez argumentu widzi zmianę process.env w trakcie działania (bez zapamiętania pierwszego odczytu)', () => {
    vi.stubEnv('NADANIE_BEZ_BLOKAD', '1')
    expect(nadanieBezBlokad()).toBe(true)
    vi.stubEnv('NADANIE_BEZ_BLOKAD', 'nie')
    expect(nadanieBezBlokad()).toBe(false)
    vi.stubEnv('NADANIE_BEZ_BLOKAD', ' ')
    expect(nadanieBezBlokad()).toBe(NADANIE_BEZ_BLOKAD_DOMYSLNIE)
  })

  it('jawny obiekt env zastępuje process.env w całości (brak klucza nie sięga do process.env)', () => {
    expect(process.env['NADANIE_BEZ_BLOKAD']).toBe('0')
    expect(nadanieBezBlokad({})).toBe(NADANIE_BEZ_BLOKAD_DOMYSLNIE)
    vi.stubEnv('NADANIE_BEZ_BLOKAD', '1')
    expect(nadanieBezBlokad({ NADANIE_BEZ_BLOKAD: '0' })).toBe(false)
  })

  it('odczyt nie zmienia przekazanego obiektu', () => {
    const env = Object.freeze({ NADANIE_BEZ_BLOKAD: ' TAK ' })
    expect(nadanieBezBlokad(env)).toBe(true)
    expect(env).toEqual({ NADANIE_BEZ_BLOKAD: ' TAK ' })
  })
})

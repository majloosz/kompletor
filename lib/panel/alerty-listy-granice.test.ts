// Granice alertów nad listą zamówień (R9): limit trzech alertów, odmiana liczebników wokół 1, 2–4, 5, 11–14 i 21–24,
// podpis „Ignoruj” (1–9 cyfr, dokładne porównanie tekstu) i identyfikator firmy (1–64 znaki). Tylko obecne działanie.
import { describe, expect, it } from 'vitest'
import { MAKS_ALERTOW, ukryteAlertyZ, wybierzAlerty, zIgnorowanym } from './alerty-listy'
import { DNI_BEZ_RUCHU } from './zamowienia-lista'

const tylko = (pole: 'poTerminie' | 'bezRuchu' | 'braki' | 'ponadStan', n: number) => {
  const d = { bezRuchu: 0, braki: 0, ponadStan: 0, [pole]: n }
  return wybierzAlerty(d, {})[0]?.tekst
}

describe('limit alertów nad listą', () => {
  it('2, 3 i 4 niezerowe liczniki dają 2, 3 i 3 alerty (MAKS_ALERTOW = 3)', () => {
    expect(MAKS_ALERTOW).toBe(3)
    expect(wybierzAlerty({ bezRuchu: 1, braki: 1, ponadStan: 0 }, {})).toHaveLength(2)
    expect(wybierzAlerty({ bezRuchu: 1, braki: 1, ponadStan: 1 }, {}).map((a) => a.rodzaj)).toEqual(['bez_ruchu', 'braki', 'ponad_stan'])
    expect(wybierzAlerty({ poTerminie: 1, bezRuchu: 1, braki: 1, ponadStan: 1 }, {}).map((a) => a.rodzaj)).toEqual(['po_terminie', 'bez_ruchu', 'braki'])
  })

  it('schowany jeden i pominięty widok: z czterech zostają dwa; wszystkie schowane: pusto', () => {
    const d = { poTerminie: 1, bezRuchu: 2, braki: 3, ponadStan: 4 }
    expect(wybierzAlerty(d, { braki: '3' }, 'po_terminie').map((a) => a.rodzaj)).toEqual(['bez_ruchu', 'ponad_stan'])
    expect(wybierzAlerty(d, { po_terminie: '1', bez_ruchu: '2', braki: '3', ponad_stan: '4' })).toEqual([])
  })

  it('nieznany rodzaj w `pomin` niczego nie chowa', () => {
    const d = { poTerminie: 1, bezRuchu: 1, braki: 1, ponadStan: 1 }
    expect(wybierzAlerty(d, {}, 'cokolwiek').map((a) => a.rodzaj)).toEqual(['po_terminie', 'bez_ruchu', 'braki'])
  })

  it('poTerminie 0 i brak pola (firma bez harmonogramu) nie dają alertu, 1 już daje', () => {
    expect(wybierzAlerty({ poTerminie: 0, bezRuchu: 0, braki: 0, ponadStan: 0 }, {})).toEqual([])
    expect(wybierzAlerty({ bezRuchu: 0, braki: 0, ponadStan: 0 }, {})).toEqual([])
    expect(tylko('poTerminie', 1)).toBe('1 zamówienie czeka na wysyłkę po terminie.')
  })
})

describe('odmiana liczebników w tekście alertu', () => {
  it('1 / 2 / 4 / 5 zamówień po terminie', () => {
    expect(tylko('poTerminie', 2)).toBe('2 zamówienia czekają na wysyłkę po terminie.')
    expect(tylko('poTerminie', 4)).toBe('4 zamówienia czekają na wysyłkę po terminie.')
    expect(tylko('poTerminie', 5)).toBe('5 zamówień czeka na wysyłkę po terminie.')
  })

  it('11–14: forma „wiele”, 21 „wiele”, 22 i 24 „kilka”, 25 „wiele”', () => {
    for (const n of [11, 12, 13, 14, 21, 25]) expect(tylko('braki', n)).toBe(`${n} braków towaru czeka na decyzję.`)
    for (const n of [22, 24]) expect(tylko('braki', n)).toBe(`${n} braki towaru czekają na decyzję.`)
  })

  it('setki: 101, 111, 112 i 114 „wiele”, 102 i 122 „kilka”', () => {
    for (const n of [101, 111, 112, 114]) expect(tylko('ponadStan', n)).toBe(`${n} produktów sprzedanych ponad stan magazynu.`)
    for (const n of [102, 122]) expect(tylko('ponadStan', n)).toBe(`${n} produkty sprzedane ponad stan magazynu.`)
  })

  it('przesyłki bez ruchu: 1, 2, 5 i 12, z liczbą dni z DNI_BEZ_RUCHU', () => {
    expect(tylko('bezRuchu', 1)).toBe(`1 przesyłka jest w drodze dłużej niż ${DNI_BEZ_RUCHU} dni i nie ma odbioru.`)
    expect(tylko('bezRuchu', 2)).toBe(`2 przesyłki są w drodze dłużej niż ${DNI_BEZ_RUCHU} dni i nie ma odbioru.`)
    expect(tylko('bezRuchu', 5)).toBe(`5 przesyłek jest w drodze dłużej niż ${DNI_BEZ_RUCHU} dni i nie ma odbioru.`)
    expect(tylko('bezRuchu', 12)).toBe(`12 przesyłek jest w drodze dłużej niż ${DNI_BEZ_RUCHU} dni i nie ma odbioru.`)
  })
})

describe('podpis „Ignoruj”', () => {
  it('schowany przy 4: liczba 3 i 5 wraca, 4 zostaje schowana', () => {
    const d = (n: number) => ({ bezRuchu: 0, braki: n, ponadStan: 0 })
    expect(wybierzAlerty(d(3), { braki: '4' })).toHaveLength(1)
    expect(wybierzAlerty(d(4), { braki: '4' })).toEqual([])
    expect(wybierzAlerty(d(5), { braki: '4' })).toHaveLength(1)
  })

  it('porównanie dokładne jako tekst: podpis „04” nie chowa alertu z liczbą 4', () => {
    expect(ukryteAlertyZ({ o: { braki: '04' } }, 'o')).toEqual({ braki: '04' })
    expect(wybierzAlerty({ bezRuchu: 0, braki: 4, ponadStan: 0 }, { braki: '04' })[0]?.podpis).toBe('4')
  })

  it('zIgnorowanym: podpis 1 i 9 cyfr przechodzi, pusty i 10 cyfr daje null', () => {
    expect(zIgnorowanym({}, 'o', 'braki', '0')).toEqual({ o: { braki: '0' } })
    expect(zIgnorowanym({}, 'o', 'braki', '123456789')).toEqual({ o: { braki: '123456789' } })
    expect(zIgnorowanym({}, 'o', 'braki', '')).toBeNull()
    expect(zIgnorowanym({}, 'o', 'braki', '1234567890')).toBeNull()
    expect(zIgnorowanym({}, 'o', 'braki', ' 1')).toBeNull()
    expect(zIgnorowanym({}, 'o', 'braki', '1.5')).toBeNull()
  })

  it('ukryteAlertyZ: 9 cyfr zostaje, 10 cyfr, pusty tekst i liczba (nie tekst) odpadają', () => {
    const j = { o: { po_terminie: '999999999', bez_ruchu: '1000000000', braki: '', ponad_stan: 4 } }
    expect(ukryteAlertyZ(j, 'o')).toEqual({ po_terminie: '999999999' })
  })
})

describe('identyfikator firmy w zapisie „Ignoruj”', () => {
  it('id z 1 i 64 znaków przechodzi, pusty i 65 znaków daje null, znak spoza [\\w-] też', () => {
    const id64 = 'a'.repeat(64)
    expect(zIgnorowanym({}, 'a', 'braki', '1')).toEqual({ a: { braki: '1' } })
    expect(zIgnorowanym({}, id64, 'braki', '1')).toEqual({ [id64]: { braki: '1' } })
    expect(zIgnorowanym({}, '', 'braki', '1')).toBeNull()
    expect(zIgnorowanym({}, 'a'.repeat(65), 'braki', '1')).toBeNull()
    expect(zIgnorowanym({}, 'org.a', 'braki', '1')).toBeNull()
  })

  it('inne firmy: klucz 64 znaków zostaje, 65 znaków znika z zapisu, śmieciowa wartość daje pusty obiekt', () => {
    const id64 = 'b'.repeat(64)
    const id65 = 'c'.repeat(65)
    const j = zIgnorowanym({ [id64]: { braki: '2' }, [id65]: { braki: '3' }, smieci: 'x' }, 'a', 'braki', '1')
    expect(j).toEqual({ [id64]: { braki: '2' }, smieci: {}, a: { braki: '1' } })
  })

  it('ten sam rodzaj nadpisuje podpis, pozostałe rodzaje firmy zostają', () => {
    const j = zIgnorowanym({ a: { braki: '2', bez_ruchu: '7' } }, 'a', 'braki', '3')
    expect(j).toEqual({ a: { braki: '3', bez_ruchu: '7' } })
  })
})

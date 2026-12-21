// Granice stref magazynu (`lib/pakowanie/strefy.ts`), z których korzysta kolejka pakowania i filtr stref:
// klucz strefy (1–40 znaków, bez „MIESZANE”), nazwa (1–40 znaków po przycięciu), kolejność i priorytet (0–100 000,
// liczby całkowite), wzorzec reguły (1–300 znaków), klucz z nazwy (32 znaki, przyrostki _2, _3…), kolejność
// reguł o równym priorytecie, sortowanie stref po polsku oraz nazwa i kolor nieznanej strefy.
// Czyste funkcje, bez bazy, dane zmyślone. Pozostałe przypadki stref: pakowanie.test.ts.
import { describe, expect, it } from 'vitest'
import {
  isZoneColor,
  matchesZone,
  orderZone,
  parseZoneFilter,
  productZone,
  sortZones,
  validateZoneDef,
  validateZoneRule,
  ZONE_KEY_RE,
  zoneColor,
  zoneCounts,
  zoneKeyFromName,
  zoneName,
  type ZoneDefT,
} from './strefy'

const strefa = (d: Partial<ZoneDefT> = {}): ZoneDefT => ({ key: 'REGAL_A', name: 'regał A', color: 'zielen', sortOrder: 10, ...d })
const regula = (priority: number, pattern = 'x', zone = 'REGAL_A') => ({ priority, pattern, zone })

describe('klucz strefy', () => {
  it('ma od 1 do 40 znaków i zaczyna się literą albo cyfrą', () => {
    expect(ZONE_KEY_RE.test('A')).toBe(true)
    expect(ZONE_KEY_RE.test('9')).toBe(true)
    expect(ZONE_KEY_RE.test('A'.repeat(40))).toBe(true)
    expect(ZONE_KEY_RE.test('A'.repeat(41))).toBe(false)
    expect(ZONE_KEY_RE.test('')).toBe(false)
    expect(ZONE_KEY_RE.test('_A')).toBe(false)
    expect(ZONE_KEY_RE.test('a')).toBe(false)
    expect(ZONE_KEY_RE.test('A-B')).toBe(false)
  })

  it('w definicji strefy: 40 znaków przechodzi, 41 i „MIESZANE” nie', () => {
    expect(() => validateZoneDef(strefa({ key: 'A'.repeat(40) }))).not.toThrow()
    expect(() => validateZoneDef(strefa({ key: 'A'.repeat(41) }))).toThrow(/Zły klucz/)
    expect(() => validateZoneDef(strefa({ key: 'MIESZANE' }))).toThrow(/Zły klucz/)
    expect(() => validateZoneDef(strefa({ key: 'MIESZANE_2' }))).not.toThrow()
  })
})

describe('nazwa, kolor i kolejność strefy', () => {
  it('nazwa ma najwyżej 40 znaków po przycięciu spacji', () => {
    expect(() => validateZoneDef(strefa({ name: 'n'.repeat(40) }))).not.toThrow()
    expect(() => validateZoneDef(strefa({ name: `  ${'n'.repeat(40)}  ` }))).not.toThrow()
    expect(() => validateZoneDef(strefa({ name: 'n'.repeat(41) }))).toThrow(/40 znaków/)
    expect(() => validateZoneDef(strefa({ name: 'n' }))).not.toThrow()
    expect(() => validateZoneDef(strefa({ name: '' }))).toThrow(/nazwę/)
  })

  it('kolor tylko z listy, bez kluczy wbudowanych w obiekt', () => {
    expect(isZoneColor('szary')).toBe(true)
    expect(isZoneColor('Szary')).toBe(false)
    expect(isZoneColor('toString')).toBe(false)
    expect(isZoneColor('')).toBe(false)
    expect(isZoneColor(null)).toBe(false)
    expect(() => validateZoneDef(strefa({ color: 'constructor' }))).toThrow(/kolor/)
  })

  it('kolejność od 0 do 100 000, tylko liczby całkowite', () => {
    expect(() => validateZoneDef(strefa({ sortOrder: 0 }))).not.toThrow()
    expect(() => validateZoneDef(strefa({ sortOrder: 100_000 }))).not.toThrow()
    expect(() => validateZoneDef(strefa({ sortOrder: 100_001 }))).toThrow(/kolejność/)
    expect(() => validateZoneDef(strefa({ sortOrder: -1 }))).toThrow(/kolejność/)
    expect(() => validateZoneDef(strefa({ sortOrder: 10.5 }))).toThrow(/kolejność/)
    expect(() => validateZoneDef(strefa({ sortOrder: Number.NaN }))).toThrow(/kolejność/)
  })
})

describe('reguła strefy', () => {
  it('priorytet od 0 do 100 000, tylko liczby całkowite', () => {
    expect(() => validateZoneRule(regula(0))).not.toThrow()
    expect(() => validateZoneRule(regula(100_000))).not.toThrow()
    expect(() => validateZoneRule(regula(100_001))).toThrow(/priorytet/)
    expect(() => validateZoneRule(regula(-1))).toThrow(/priorytet/)
    expect(() => validateZoneRule(regula(1.5))).toThrow(/priorytet/)
  })

  it('wzorzec ma od 1 do 300 znaków (liczonych ze spacjami)', () => {
    expect(() => validateZoneRule(regula(1, 'a'.repeat(300)))).not.toThrow()
    expect(() => validateZoneRule(regula(1, 'a'.repeat(301)))).toThrow(/300 znaków/)
    expect(() => validateZoneRule(regula(1, ` ${'a'.repeat(299)} `))).toThrow(/300 znaków/)
    expect(() => validateZoneRule(regula(1, ''))).toThrow(/pusty/)
    expect(() => validateZoneRule(regula(1, '\t'))).toThrow(/pusty/)
  })

  it('wzorzec poprawny bez flagi u, a zły z nią, jest odrzucany', () => {
    // `\-` poza klasą znaków jest dozwolone w zwykłym wyrażeniu, ale nie w trybie Unicode (flaga u).
    expect(() => new RegExp('a\\-b')).not.toThrow()
    expect(() => validateZoneRule(regula(1, 'a\\-b'))).toThrow(/Zły wzorzec/)
  })

  it('strefa reguły: zły format odrzucony także bez listy stref firmy', () => {
    expect(() => validateZoneRule(regula(1, 'x', 'A'.repeat(40)))).not.toThrow()
    expect(() => validateZoneRule(regula(1, 'x', 'A'.repeat(41)))).toThrow(/Nieznana strefa/)
    expect(() => validateZoneRule(regula(1, 'x', 'REGAL_A'), [])).toThrow(/Nieznana strefa/)
  })
})

describe('klucz strefy z nazwy', () => {
  it('przycina podstawę do 32 znaków, a przyrostek mieści się w limicie klucza', () => {
    const k32 = zoneKeyFromName('A'.repeat(32), [])
    expect(k32).toBe('A'.repeat(32))
    expect(zoneKeyFromName('A'.repeat(33), [])).toBe('A'.repeat(32))
    const zPrzyrostkiem = zoneKeyFromName('A'.repeat(50), [k32])
    expect(zPrzyrostkiem).toBe(`${'A'.repeat(32)}_2`)
    expect(ZONE_KEY_RE.test(zPrzyrostkiem)).toBe(true)
  })

  it('kolejne przyrostki pomijają zajęte klucze', () => {
    expect(zoneKeyFromName('Regał', ['REGAL', 'REGAL_2'])).toBe('REGAL_3')
    expect(zoneKeyFromName('Regał', ['REGAL', 'REGAL_3'])).toBe('REGAL_2')
    const zajete = ['REGAL', ...Array.from({ length: 9 }, (_, i) => `REGAL_${i + 2}`)]
    expect(zoneKeyFromName('Regał', zajete)).toBe('REGAL_11')
  })

  it('nazwa z cyfrą na początku, polskimi znakami i znakami łączonymi', () => {
    expect(zoneKeyFromName('1. piętro', [])).toBe('1_PIETRO')
    expect(zoneKeyFromName('Łąka ŹŻ', [])).toBe('LAKA_ZZ')
    expect(zoneKeyFromName('Cafe\u0301', [])).toBe('CAFE')
    expect(zoneKeyFromName('   ', [])).toBe('STREFA')
    expect(zoneKeyFromName('Strefa', ['STREFA'])).toBe('STREFA_2')
  })

  it('„mieszane” w nazwie: klucz z przedrostkiem S_, także przy zajętym', () => {
    expect(zoneKeyFromName('mieszane', [])).toBe('S_MIESZANE')
    expect(zoneKeyFromName('Mieszane', ['S_MIESZANE'])).toBe('S_MIESZANE_2')
    expect(zoneKeyFromName('Mieszane 2', [])).toBe('MIESZANE_2')
  })

  it('cięcie na 32. znaku może zostawić podkreślnik na końcu (klucz nadal poprawny)', () => {
    // Obserwacja (plan obiegu, 1.4): `slice(0, 32)` działa po zdjęciu podkreślników z brzegów.
    const k = zoneKeyFromName(`${'A'.repeat(31)} B`, [])
    expect(k).toBe(`${'A'.repeat(31)}_`)
    expect(ZONE_KEY_RE.test(k)).toBe(true)
    expect(zoneKeyFromName(`${'A'.repeat(31)} B`, [k])).toBe(`${'A'.repeat(31)}__2`)
  })
})

describe('strefa produktu i zamówienia', () => {
  it('przy równym priorytecie wygrywa pierwsza reguła w kolejności podanej', () => {
    const p = { title: 'Kawa', sku: 'K-1', packingZone: null }
    expect(productZone(p, [regula(5, 'kawa', 'PIERWSZA'), regula(5, 'kawa', 'DRUGA')]).zone).toBe('PIERWSZA')
    expect(productZone(p, [regula(5, 'kawa', 'DRUGA'), regula(5, 'kawa', 'PIERWSZA')]).zone).toBe('DRUGA')
    expect(productZone(p, [regula(5, 'kawa', 'PIATKA'), regula(0, 'kawa', 'ZERO')]).zone).toBe('ZERO')
  })

  it('wielkość liter bez znaczenia, także polskich', () => {
    const rules = [regula(1, 'łódź', 'LODZ')]
    expect(productZone({ title: 'KUBEK ŁÓDŹ', sku: 'X', packingZone: null }, rules).zone).toBe('LODZ')
  })

  it('reguła pasująca tylko do SKU i zła reguła zapisana wcześniej', () => {
    expect(productZone({ title: 'Kubek', sku: 'REG-A-1', packingZone: null }, [regula(1, '^reg-a-', 'REGAL_A')])).toEqual({ zone: 'REGAL_A', source: 'REGULA' })
    expect(productZone({ title: '(', sku: '(', packingZone: null }, [regula(1, '(', 'ZLA'), regula(2, '\\(', 'DOBRA')]).zone).toBe('DOBRA')
  })

  it('pusta ręczna strefa nie zastępuje reguły', () => {
    expect(productZone({ title: 'Kawa', sku: 'K', packingZone: '' }, [regula(1, 'kawa', 'KAWY')])).toEqual({ zone: 'KAWY', source: 'REGULA' })
  })

  it('jedna pozycja i jedna pozycja bez strefy', () => {
    expect(orderZone(['REGAL_A'])).toBe('REGAL_A')
    expect(orderZone([null])).toBeNull()
    expect(orderZone([null, 'REGAL_A'])).toBe('MIESZANE')
  })
})

describe('filtr stref na kolejce', () => {
  const defs = [{ key: 'REGAL_A' }]

  it('nazwy filtrów „wszystkie” i małe litery klucza nie są strefą', () => {
    expect(parseZoneFilter('wszystkie', defs)).toBe('wszystkie')
    expect(parseZoneFilter('regal_a', defs)).toBe('wszystkie')
    expect(parseZoneFilter('', defs)).toBe('wszystkie')
    expect(parseZoneFilter('REGAL_A', defs)).toBe('REGAL_A')
  })

  it('zamówienie bez strefy widać tylko we „wszystkie”', () => {
    expect(matchesZone(null, 'wszystkie')).toBe(true)
    expect(matchesZone(null, 'mieszane')).toBe(false)
    expect(matchesZone(null, 'REGAL_A')).toBe(false)
    expect(matchesZone('MIESZANE', 'REGAL_A')).toBe(false)
    expect(matchesZone('REGAL_A', 'mieszane')).toBe(false)
  })

  it('liczniki pustej kolejki', () => {
    expect(zoneCounts([])).toEqual({ wszystkie: 0, mieszane: 0, bez: 0, strefy: {} })
  })
})

describe('sortowanie, nazwa i kolor strefy', () => {
  it('po kolejności, przy równej po nazwie w porządku polskim, bez zmiany wejścia', () => {
    const wejscie = [
      { sortOrder: 10, name: 'Łąka' },
      { sortOrder: 10, name: 'Lody' },
      { sortOrder: 10, name: 'Ćma' },
      { sortOrder: 10, name: 'Czarny' },
      { sortOrder: 0, name: 'Żurawie' },
    ]
    expect(sortZones(wejscie).map((d) => d.name)).toEqual(['Żurawie', 'Czarny', 'Ćma', 'Lody', 'Łąka'])
    expect(wejscie[0]?.name).toBe('Łąka')
  })

  it('nieznany klucz: nazwa to sam klucz, kolor szary', () => {
    const defs = [{ key: 'REGAL_A', name: 'regał A', color: 'zielen' }]
    expect(zoneName(defs, 'REGAL_A')).toBe('regał A')
    expect(zoneName(defs, 'USUNIETA')).toBe('USUNIETA')
    expect(zoneName(defs, null)).toBeNull()
    expect(zoneColor(defs, 'REGAL_A')).toBe('zielen')
    expect(zoneColor(defs, 'USUNIETA')).toBe('szary')
    expect(zoneColor(defs, null)).toBe('szary')
    expect(zoneColor([{ key: 'X', color: 'rozowy' }], 'X')).toBe('szary')
  })
})

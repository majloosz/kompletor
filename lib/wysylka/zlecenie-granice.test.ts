// Granice czystych funkcji zlecenia Base Courier (lib/wysylka/zlecenie.ts): odczyt ustawienia `ubezpieczenie`,
// rachunek zwrotu pobrań, opis numerów i referencja w „Zawartości przesyłki”, odszukanie referencji w polu obciętym
// przez API, godziny podjazdu i informacja o pobraniu bez ubezpieczenia w podglądzie nadania. Bez bazy i sieci.
// Rozdział adresu (`rozdzielAdres`, `zRozdzielonymAdresem`) sprawdza lib/wysylka/przesylka.test.ts.
import { describe, expect, it } from 'vitest'
import { kontoPobranPoprawne, opisNumerowZamowienia, parseUbezpieczenie, polaPodjazdu, problemUbezpieczeniaPobrania, zawartoscMaReferencje, zawartoscPrzesylki } from './zlecenie'

const KLUCZ = 'basecourier.zapis.v1'
const CYFRY_26 = '12345678901234567890123456'
const REF = 'abcdef12-3456-4789-8abc-0123456789ab'

describe('parseUbezpieczenie: granice kwoty i zapisu', () => {
  it('liczba: 0 i ujemna to brak, grosz to kwota, NaN i nieskończoność to brak', () => {
    expect(parseUbezpieczenie(0)).toBeNull()
    expect(parseUbezpieczenie(-0.01)).toBeNull()
    expect(parseUbezpieczenie(0.01)).toBe(0.01)
    expect(parseUbezpieczenie(Number.NaN)).toBeNull()
    expect(parseUbezpieczenie(Number.POSITIVE_INFINITY)).toBeNull()
  })

  it('tekst „0” i „0,00” to brak, „0,01” i „0.01” to grosz', () => {
    expect(parseUbezpieczenie('0')).toBeNull()
    expect(parseUbezpieczenie('0,00')).toBeNull()
    expect(parseUbezpieczenie('0,01')).toBe(0.01)
    expect(parseUbezpieczenie('0.01')).toBe(0.01)
  })

  it('najwyżej dwie cyfry po przecinku: 12,5 i 12,50 przechodzą, 12,345 i „12,” nie', () => {
    expect(parseUbezpieczenie('12,5')).toBe(12.5)
    expect(parseUbezpieczenie('12,50')).toBe(12.5)
    expect(parseUbezpieczenie('12,345')).toBeNull()
    expect(parseUbezpieczenie('12,')).toBeNull()
    expect(parseUbezpieczenie(',5')).toBeNull()
  })

  it('białe znaki na brzegach są przycinane, w środku liczby odrzucają zapis', () => {
    expect(parseUbezpieczenie('  100  ')).toBe(100)
    expect(parseUbezpieczenie('\t250,00\n')).toBe(250)
    expect(parseUbezpieczenie('1 000')).toBeNull()
  })

  it('znak, wykładnik i separator tysięcy nie są kwotą', () => {
    expect(parseUbezpieczenie('-5')).toBeNull()
    expect(parseUbezpieczenie('+5')).toBeNull()
    expect(parseUbezpieczenie('1e3')).toBeNull()
    expect(parseUbezpieczenie('1,000')).toBeNull()
  })

  it('„pobranie” bez względu na wielkość liter i białe znaki na brzegach', () => {
    expect(parseUbezpieczenie('POBRANIE')).toBe('pobranie')
    expect(parseUbezpieczenie('  Pobranie\t')).toBe('pobranie')
    expect(parseUbezpieczenie('pobranie ')).toBe('pobranie')
    expect(parseUbezpieczenie('pobraniem')).toBeNull()
  })

  it('puste, same białe znaki i typy inne niż liczba i tekst to brak ustawienia', () => {
    expect(parseUbezpieczenie('   ')).toBeNull()
    expect(parseUbezpieczenie(undefined)).toBeNull()
    expect(parseUbezpieczenie(null)).toBeNull()
    expect(parseUbezpieczenie(true)).toBeNull()
    expect(parseUbezpieczenie({ kwota: 100 })).toBeNull()
  })
})

describe('kontoPobranPoprawne: rachunek zwrotu pobrań', () => {
  it('dokładnie 26 cyfr; 25 i 27 odrzucone', () => {
    expect(kontoPobranPoprawne(CYFRY_26)).toBe(CYFRY_26)
    expect(kontoPobranPoprawne(CYFRY_26.slice(1))).toBeNull()
    expect(kontoPobranPoprawne(`${CYFRY_26}0`)).toBeNull()
  })

  it('przedrostek PL w dowolnej wielkości liter, także po białych znakach', () => {
    expect(kontoPobranPoprawne(`PL${CYFRY_26}`)).toBe(CYFRY_26)
    expect(kontoPobranPoprawne(`pl${CYFRY_26}`)).toBe(CYFRY_26)
    expect(kontoPobranPoprawne(` Pl ${CYFRY_26}`)).toBe(CYFRY_26)
  })

  it('PL tylko raz i tylko na początku; inny kraj odrzucony', () => {
    expect(kontoPobranPoprawne(`PLPL${CYFRY_26}`)).toBeNull()
    expect(kontoPobranPoprawne(`${CYFRY_26.slice(0, 2)}PL${CYFRY_26.slice(2)}`)).toBeNull()
    expect(kontoPobranPoprawne(`DE${CYFRY_26}`)).toBeNull()
  })

  it('każdy biały znak w środku usuwany (spacja, tabulator, LF, twarda spacja), myślniki nie', () => {
    expect(kontoPobranPoprawne(`12 3456\t7890\n1234\u00a0567890123456`)).toBe(CYFRY_26)
    expect(kontoPobranPoprawne(`12-3456-7890-1234-5678-9012-3456`)).toBeNull()
  })

  it('brak wartości i typy inne niż tekst dają null', () => {
    expect(kontoPobranPoprawne(null)).toBeNull()
    expect(kontoPobranPoprawne(undefined)).toBeNull()
    expect(kontoPobranPoprawne('')).toBeNull()
    expect(kontoPobranPoprawne(Number(CYFRY_26) as unknown as string)).toBeNull()
  })
})

describe('opisNumerowZamowienia i zawartoscPrzesylki', () => {
  it('bez numerów: pusty opis i sama referencja w zawartości', () => {
    expect(opisNumerowZamowienia()).toBe('')
    expect(opisNumerowZamowienia(null)).toBe('')
    expect(zawartoscPrzesylki('abc')).toBe('ref. abc')
  })

  it('numer Kompletora 0 jest wypisany (sprawdzenie undefined, nie prawdziwości)', () => {
    expect(opisNumerowZamowienia(undefined, 0)).toBe('Kompletor #0')
    expect(zawartoscPrzesylki('abc', null, 0)).toBe('ref. abc; Kompletor #0')
  })

  it('numer źródła z samych białych znaków jest pomijany', () => {
    expect(opisNumerowZamowienia('  \t\r\n ', 7)).toBe('Kompletor #7')
    expect(zawartoscPrzesylki('abc', '   ')).toBe('ref. abc')
  })

  it('CR, LF i tabulator na brzegach numeru znikają po przycięciu', () => {
    expect(opisNumerowZamowienia('\tSD-1\r\n')).toBe('zam. SD-1')
  })

  it('kolejność: najpierw Kompletor, potem numer źródła, separator „; ”', () => {
    expect(opisNumerowZamowienia('SD-1', 42)).toBe('Kompletor #42; zam. SD-1')
    expect(zawartoscPrzesylki(REF, 'SD-1', 42)).toBe(`ref. ${REF}; Kompletor #42; zam. SD-1`)
  })
})

describe('zawartoscMaReferencje: pole obcięte przez API', () => {
  it('prefiks 13 znaków (8-4 z myślnikiem) wystarcza, 12 znaków już nie', () => {
    expect(zawartoscMaReferencje(`ref. ${REF.slice(0, 13)}`, REF)).toBe(true)
    expect(zawartoscMaReferencje(`ref. ${REF.slice(0, 12)}`, REF)).toBe(false)
  })

  it('prefiks porównywany bez względu na wielkość liter', () => {
    expect(zawartoscMaReferencje(`ref. ${REF.slice(0, 13).toUpperCase()}`, REF)).toBe(true)
    expect(zawartoscMaReferencje(`ref. ${REF.slice(0, 13)}`, REF.toUpperCase())).toBe(true)
  })

  it('kolejność warunków: pełna referencja wygrywa nawet obok innego pełnego UUID', () => {
    const inny = 'ffffffff-0000-4000-8000-000000000000'
    expect(zawartoscMaReferencje(`${inny} ref. ${REF}`, REF)).toBe(true)
    expect(zawartoscMaReferencje(`ref. ${inny} ${REF.slice(0, 13)}`, REF)).toBe(false)
  })

  it('referencja zaczynająca się jak UUID (8-4-) korzysta z prefiksu, krótsza nie', () => {
    expect(zawartoscMaReferencje('ref. abcdef12-3456', 'abcdef12-3456-xyz')).toBe(true)
    expect(zawartoscMaReferencje('ref. abcdef12-345', 'abcdef12-345-xyz')).toBe(false)
  })

  it('pusta zawartość nie niesie niepustej referencji', () => {
    expect(zawartoscMaReferencje('', REF)).toBe(false)
    expect(zawartoscMaReferencje('', 'ref-ok')).toBe(false)
  })
})

describe('polaPodjazdu: godziny i minuty jako dwie cyfry', () => {
  it('początek i koniec doby: 0 → 00:00, 1439 → 23:59', () => {
    expect(polaPodjazdu({ data: '2026-12-22', odMin: 0, doMin: 1439 })).toEqual({
      pickup_date: '2026-12-22',
      pickup_ready_time: '00',
      pickup_ready_time_minute: '00',
      pickup_close_time: '23',
      pickup_close_time_minute: '59',
    })
  })

  it('granica godziny: 59 → 00:59, 60 → 01:00, 61 → 01:01', () => {
    const p = (odMin: number) => polaPodjazdu({ data: '2026-12-22', odMin, doMin: 960 })
    expect([p(59).pickup_ready_time, p(59).pickup_ready_time_minute]).toEqual(['00', '59'])
    expect([p(60).pickup_ready_time, p(60).pickup_ready_time_minute]).toEqual(['01', '00'])
    expect([p(61).pickup_ready_time, p(61).pickup_ready_time_minute]).toEqual(['01', '01'])
  })

  it('godziny dwucyfrowe bez dopełnienia: 600 → 10:00, 959 → 15:59', () => {
    const w = polaPodjazdu({ data: '2026-12-22', odMin: 600, doMin: 959 })
    expect([w.pickup_ready_time, w.pickup_ready_time_minute, w.pickup_close_time, w.pickup_close_time_minute]).toEqual(['10', '00', '15', '59'])
  })

  it('data przechodzi bez zmian, także pusta', () => {
    expect(polaPodjazdu({ data: '', odMin: 540, doMin: 900 }).pickup_date).toBe('')
    expect(polaPodjazdu({ data: ' 2026-12-24 ', odMin: 540, doMin: 900 }).pickup_date).toBe(' 2026-12-24 ')
  })
})

describe('problemUbezpieczeniaPobrania: granice pobrania i ustawienia', () => {
  it('pobranie 0,01 zł bez ubezpieczenia daje INFO; 0, ujemne i NaN nie', () => {
    expect(problemUbezpieczeniaPobrania(KLUCZ, 0.01, null)).toMatchObject({ kod: 'ubezpieczenie_pobrania', poziom: 'INFO' })
    expect(problemUbezpieczeniaPobrania(KLUCZ, 0, null)).toBeNull()
    expect(problemUbezpieczeniaPobrania(KLUCZ, -5, null)).toBeNull()
    expect(problemUbezpieczeniaPobrania(KLUCZ, Number.NaN, null)).toBeNull()
  })

  it('ubezpieczenie 0, „0” i nieczytelne („12,345”) liczy się jak brak', () => {
    expect(problemUbezpieczeniaPobrania(KLUCZ, 50, 0)).not.toBeNull()
    expect(problemUbezpieczeniaPobrania(KLUCZ, 50, '0')).not.toBeNull()
    expect(problemUbezpieczeniaPobrania(KLUCZ, 50, '12,345')).not.toBeNull()
  })

  it('„pobranie” z białymi znakami i inną wielkością liter oraz kwota 0,01 zł wyłączają informację', () => {
    expect(problemUbezpieczeniaPobrania(KLUCZ, 50, '  POBRANIE ')).toBeNull()
    expect(problemUbezpieczeniaPobrania(KLUCZ, 50, 0.01)).toBeNull()
    expect(problemUbezpieczeniaPobrania(KLUCZ, 50, '0,01')).toBeNull()
  })

  it('klucz adaptera porównywany dokładnie: wielkie litery, brak i inny moduł Base Courier dają null', () => {
    expect(problemUbezpieczeniaPobrania(KLUCZ.toUpperCase(), 50, null)).toBeNull()
    expect(problemUbezpieczeniaPobrania(undefined, 50, null)).toBeNull()
    expect(problemUbezpieczeniaPobrania(null, 50, null)).toBeNull()
    expect(problemUbezpieczeniaPobrania('basecourier.v1', 50, null)).toBeNull()
  })
})

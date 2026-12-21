// Granice rozpoznawania kodu z czytnika i wklejonego tekstu (`lib/stanowisko/kod-tekst.ts`): długość numeru
// zamówienia (1–18 cyfr, w treści 5–18), przedrostek konta (1–4 litery), dosyłka (1–3 cyfry), identyfikator
// z kanału (4–64 znaki), numer nadania (8–40 znaków, w treści 10–40), fragmenty kodu z etykiety (ciąg 11–48 znaków),
// limity długości (kod 128 znaków po zdjęciu otoczki, tekst 500 znaków, wejście 2000 znaków), limit 20 numerów
// i 40 przesyłek, tryb wklejenia (64 znaki, 2 słowa) i krótki goły numer w „Szukaj”. Czyste funkcje, bez bazy, dane zmyślone.
import { describe, expect, it } from 'vitest'
import { kandydaciKodu, krotkiGolyNumer, MAX_TEKSTU, MIN_FRAGMENTU, trybWklejenia } from './kod-tekst'

const kod = (t: string) => kandydaciKodu(t, 'kod')
const tekst = (t: string) => kandydaciKodu(t, 'tekst')
const cyfry = (n: number) => Array.from({ length: n }, (_, i) => String((i + 1) % 10)).join('')
/** 47 cyfr bez powtarzających się odcinków 10 cyfr (fragmenty kodu nie zlewają się w jeden). */
const CIAG_1 = '31415926535897932384626433832795028841971693993'
const CIAG_2 = '27182818284590452353602874713526624977572470936'

describe('tryb kod: numer zamówienia', () => {
  it('1 i 18 cyfr to numer; 19 cyfr już tylko identyfikator dokładny (bez przedrostka) i numer nadania', () => {
    expect(kod('7').numery).toEqual([{ przedrostek: null, numer: '7' }])
    expect(kod(cyfry(18)).numery).toEqual([{ przedrostek: null, numer: cyfry(18) }])
    expect(kod(`SD${cyfry(18)}`).numery).toEqual([{ przedrostek: 'SD', numer: cyfry(18) }])
    const k19 = kod(cyfry(19))
    expect(k19.numery).toEqual([{ przedrostek: null, numer: cyfry(19) }])
    expect(k19.przesylki).toEqual([cyfry(19)])
    // z przedrostkiem 19 cyfr nie daje numeru z przedrostkiem konta, tylko całe słowo dokładnie
    expect(kod(`SD${cyfry(19)}`).numery).toEqual([
      { przedrostek: null, numer: `SD${cyfry(19)}` },
      { przedrostek: null, numer: `sd${cyfry(19)}` },
    ])
  })

  it('przedrostek konta 1 i 4 litery; 5 liter to cały identyfikator, nie przedrostek', () => {
    expect(kod('S 48213').numery).toEqual([{ przedrostek: 'S', numer: '48213' }])
    expect(kod('ABCD 48213').numery).toEqual([{ przedrostek: 'ABCD', numer: '48213' }])
    expect(kod('ABCDE 48213').numery).toEqual([
      { przedrostek: null, numer: 'ABCDE48213' },
      { przedrostek: null, numer: 'abcde48213' },
    ])
  })

  it('przedrostek małymi literami jest podnoszony; „NR”, „ZAM”, „ID” to słowa, nie przedrostek', () => {
    expect(kod('sd48213').numery).toEqual([{ przedrostek: 'SD', numer: '48213' }])
    expect(kod('ID 48213').numery).toEqual([{ przedrostek: null, numer: '48213' }])
    expect(kod('ZAM48213').numery).toEqual([{ przedrostek: null, numer: '48213' }])
  })

  it('dosyłka: 1 i 3 cyfry po myślniku; 4 cyfry to identyfikator dokładny', () => {
    expect(kod('SD 48213-1').numery).toEqual([{ przedrostek: 'SD', numer: '48213-1' }])
    expect(kod('SD 48213-999').numery).toEqual([{ przedrostek: 'SD', numer: '48213-999' }])
    expect(kod('SD 48213-1000').numery).toEqual([
      { przedrostek: null, numer: 'SD48213-1000' },
      { przedrostek: null, numer: 'sd48213-1000' },
    ])
    // sam myślnik na końcu: 4+ znaki, więc identyfikator dokładny
    expect(kod('48213-').numery).toEqual([{ przedrostek: null, numer: '48213-' }])
  })

  it('identyfikator z kanału: 4 i 64 znaki; 3 i 65 znaków bez kandydata numeru', () => {
    expect(kod('AB-1').numery).toEqual([
      { przedrostek: null, numer: 'AB-1' },
      { przedrostek: null, numer: 'ab-1' },
    ])
    expect(kod('A-1').numery).toEqual([])
    const id64 = `x${'-'.repeat(62)}1`
    expect(kod(id64).numery).toEqual([{ przedrostek: null, numer: id64 }])
    expect(kod(`x${'-'.repeat(63)}1`).numery).toEqual([])
    // pierwszy znak musi być literą albo cyfrą
    expect(kod('_abc1').numery).toEqual([])
  })
})

describe('tryb kod: numer nadania i fragmenty z etykiety', () => {
  it('numer nadania od 8 do 40 znaków z co najmniej jedną cyfrą', () => {
    expect(kod(cyfry(7)).przesylki).toEqual([])
    expect(kod(cyfry(8)).przesylki).toEqual([cyfry(8)])
    expect(kod(`AB${cyfry(38)}`).przesylki).toEqual([`AB${cyfry(38)}`])
    expect(kod('ABCDEFGHIJ').przesylki).toEqual([])
    // małe litery zapisywane wielkimi
    expect(kod('ab123456').przesylki).toEqual(['AB123456'])
  })

  it('41 znaków: bez numeru nadania w całości, ale z fragmentami 40 znaków i krótszymi', () => {
    const k = kod(`A${cyfry(40)}`)
    expect(k.przesylki).toEqual([])
    expect(k.fragmentyPrzesylki).toContain(cyfry(40))
    expect(k.fragmentyPrzesylki).toContain(`A${cyfry(39)}`)
  })

  it('fragmenty: ciąg 10 znaków bez fragmentów, 11 znaków daje dwa fragmenty po 10', () => {
    expect(MIN_FRAGMENTU).toBe(10)
    expect(kod(cyfry(10)).fragmentyPrzesylki).toEqual([])
    expect(kod('12345678901').fragmentyPrzesylki).toEqual(['1234567890', '2345678901'])
  })

  it('fragmenty bez cyfry pomijane, bez powtórzeń', () => {
    // „ABCDEFGHIJ” (10 liter) nie jest fragmentem, „1111111111” występuje raz
    const k = kod('ABCDEFGHIJ1')
    expect(k.fragmentyPrzesylki).toEqual(['BCDEFGHIJ1'])
    expect(kod('11111111111').fragmentyPrzesylki).toEqual(['1111111111'])
  })

  it('ciąg 48 znaków daje fragmenty (najdłuższy 47 znaków), 49 znaków żadnych', () => {
    const c = CIAG_1
    const k48 = kod(`A${c}`)
    expect(k48.fragmentyPrzesylki[0]).toBe(`A${c.slice(0, 46)}`)
    expect(k48.fragmentyPrzesylki).toContain(c)
    // fragmenty długości 47…10: 2 + 3 + … + 39 = 779
    expect(k48.fragmentyPrzesylki).toHaveLength(779)
    expect(k48.fragmentyPrzesylki.every((f) => f.length >= 10 && f.length <= 47)).toBe(true)
    expect(kod(`A${cyfry(48)}`).fragmentyPrzesylki).toEqual([])
  })

  it('limit 1200 fragmentów przy dwóch ciągach po 48 znaków', () => {
    const [a, b] = [`A${CIAG_1}`, `B${CIAG_2}`]
    const k = kod(`${a}-${b}`)
    expect(k.fragmentyPrzesylki).toHaveLength(1200)
    // oba ciągi także dokładnie, bo nie są całym kodem
    expect(k.przesylki).toEqual([a, b])
  })

  it('ciąg z kodu QR: krótszy niż 10 znaków nie jest numerem nadania', () => {
    const k = kod('https://example.test/s?n=123456789')
    expect(k.przesylki).toEqual([])
    expect(kod('https://example.test/s?n=1234567890').przesylki).toEqual(['1234567890'])
  })
})

describe('tryb kod: limity długości', () => {
  it('128 znaków po zdjęciu otoczki rozpoznawane, 129 już nie', () => {
    const numer = '602000000000000000000017'
    const adres = (dl: number) => {
      const poczatek = 'https://example.test/sledzenie?numer='
      return `${poczatek}${numer}&x=${'a'.repeat(dl - poczatek.length - numer.length - 3)}`
    }
    expect(adres(128)).toHaveLength(128)
    expect(kod(adres(128)).przesylki).toContain(numer)
    expect(kod(adres(129)).przesylki).toEqual([])
  })

  it('otoczka nie wlicza się do 128 znaków', () => {
    const numer = '602000000000000000000017'
    const adres = `https://example.test/s?n=${numer}&x=${'a'.repeat(128 - 28 - numer.length)}`
    expect(adres).toHaveLength(128)
    expect(kod(`Zamówienie nr ${adres}.`).przesylki).toContain(numer)
  })

  it('spacje wewnątrz kodu są usuwane: „602 000 …” to jeden numer nadania', () => {
    expect(kod('6020 0000 0000 0000 0000 0017').przesylki).toEqual(['602000000000000000000017'])
  })

  it('wejście dłuższe niż 2000 znaków nie jest czytane w żadnym trybie', () => {
    const dlugi = `nr 48213 ${'a'.repeat(MAX_TEKSTU * 4 - 9)}`
    expect(dlugi).toHaveLength(2000)
    expect(tekst(dlugi).numery).toEqual([{ przedrostek: null, numer: '48213' }])
    expect(tekst(`${dlugi}a`).numery).toEqual([])
    expect(kod(`${'a'.repeat(2001)}`)).toEqual({ karta: null, koszyk: null, numery: [], przesylki: [], fragmentyPrzesylki: [] })
  })

  it('znaki sterujące, zero-width i identyfikator AIM nie zmieniają numeru', () => {
    expect(kod(']C1\u200b48213\r\n').numery).toEqual([{ przedrostek: null, numer: '48213' }])
    expect(kod('\u00a0SD\u00a048213\u00a0').numery).toEqual([{ przedrostek: 'SD', numer: '48213' }])
  })
})

describe('tryb tekst: numer zamówienia z kontekstem', () => {
  it('4 cyfry po „nr” to nie numer (kwota, rok), 5 i 18 cyfr tak; 19 cyfr tylko numer nadania', () => {
    expect(tekst('Zapłata nr 4821 przelewem').numery).toEqual([])
    expect(tekst('Zapłata nr 48213 przelewem').numery).toEqual([{ przedrostek: null, numer: '48213' }])
    expect(tekst(`Zapłata nr ${cyfry(18)} przelewem`).numery).toEqual([{ przedrostek: null, numer: cyfry(18) }])
    const k19 = tekst(`Zapłata nr ${cyfry(19)} przelewem`)
    expect(k19.numery).toEqual([])
    expect(k19.przesylki).toEqual([cyfry(19)])
  })

  it('przedrostek wielkimi literami: 1 i 4 litery; 5 liter bez kontekstu', () => {
    expect(tekst('Przelew S 48213 dziękuję').numery).toEqual([{ przedrostek: 'S', numer: '48213' }])
    expect(tekst('Przelew ABCD 48213 dziękuję').numery).toEqual([{ przedrostek: 'ABCD', numer: '48213' }])
    expect(tekst('Przelew ABCDE 48213 dziękuję').numery).toEqual([])
    // „Sd” nie jest przedrostkiem (nie same wielkie litery) ani kontekstem
    expect(tekst('Przelew Sd 48213 dziękuję').numery).toEqual([])
  })

  it('kwota z kropką albo przecinkiem po numerze nie jest numerem; kropka na końcu zdania jest', () => {
    expect(tekst('nr 12345,50 zł').numery).toEqual([])
    expect(tekst('nr 12345.50 zł').numery).toEqual([])
    expect(tekst('Zapłata za nr 12345.').numery).toEqual([{ przedrostek: null, numer: '12345' }])
  })

  it('dosyłka w treści: 1 i 3 cyfry po myślniku dają jeden kandydat z dosyłką', () => {
    expect(tekst('Zapłata nr 48213-1 dziękuję').numery).toEqual([{ przedrostek: null, numer: '48213-1' }])
    expect(tekst('Zapłata nr 48213-999 dziękuję').numery).toEqual([{ przedrostek: null, numer: '48213-999' }])
    // 4 cyfry po myślniku: obserwacja w docs/plan-obiegu-zamowien.md (1.3), bez testu utrwalającego
  })

  it('data z myślnikami nie jest numerem w kanale', () => {
    expect(tekst('Przelew z dnia 2026-12-21 dziękuję').numery).toEqual([])
    expect(tekst('Przelew za WZ-2026-77 dziękuję').numery).toEqual([{ przedrostek: null, numer: 'WZ-2026-77' }])
  })

  it('czytane jest tylko pierwsze 500 znaków po oczyszczeniu', () => {
    const doKonca = (dl: number) => `${'a'.repeat(dl - 9)} nr 48213`
    expect(doKonca(500)).toHaveLength(MAX_TEKSTU)
    expect(tekst(doKonca(500)).numery).toEqual([{ przedrostek: null, numer: '48213' }])
    // przy 501 znakach ostatnia cyfra jest ucięta: zostaje „4821”, za krótkie na numer
    expect(tekst(doKonca(501)).numery).toEqual([])
  })

  it('limit 20 numerów i 40 numerów nadania', () => {
    const numery = Array.from({ length: 25 }, (_, i) => `#${10000 + i}`).join(' ')
    const k = tekst(numery)
    expect(k.numery).toHaveLength(20)
    expect(k.numery[19]).toEqual({ przedrostek: null, numer: '10019' })
    // numery 10-znakowe, żeby 45 sztuk zmieściło się w limicie 500 znaków tekstu
    const listy = Array.from({ length: 45 }, (_, i) => `60200000${String(i).padStart(2, '0')}`).join(' ')
    expect(listy.length).toBeLessThanOrEqual(MAX_TEKSTU)
    expect(tekst(listy).przesylki).toHaveLength(40)
    expect(tekst(listy).przesylki[39]).toBe('6020000039')
  })

  it('numer nadania w treści od 10 do 40 znaków; 9 i 41 znaków pomijane', () => {
    expect(tekst(`list ${cyfry(9)} wysłany`).przesylki).toEqual([])
    expect(tekst(`list ${cyfry(10)} wysłany`).przesylki).toEqual([cyfry(10)])
    expect(tekst(`list A${cyfry(39)} wysłany`).przesylki).toEqual([`A${cyfry(39)}`])
    expect(tekst(`list A${cyfry(40)} wysłany`).przesylki).toEqual([])
    // w treści nie ma fragmentów
    expect(tekst(`list A${cyfry(30)} wysłany`).fragmentyPrzesylki).toEqual([])
  })
})

describe('tryb wklejenia', () => {
  it('64 znaki po zdjęciu otoczki to kod, 65 to tekst', () => {
    expect(trybWklejenia('a'.repeat(64))).toBe('kod')
    expect(trybWklejenia('a'.repeat(65))).toBe('tekst')
    expect(trybWklejenia(`Zamówienie nr ${'a'.repeat(64)}.`)).toBe('kod')
  })

  it('2 słowa to kod, 3 słowa to tekst', () => {
    expect(trybWklejenia('SD 48213')).toBe('kod')
    expect(trybWklejenia('SD 48213 x')).toBe('tekst')
    // otoczka nie liczy się jako słowo
    expect(trybWklejenia('Zamówienie nr SD 48213')).toBe('kod')
  })
})

describe('krótki goły numer w „Szukaj”', () => {
  it.each([
    ['1', true],
    ['1234-1', true],
    ['1234-999', true],
    ['1234-1000', false],
    ['12345-1', false],
    ['12 34', true],
    ['', false],
    ['#', false],
    ['-12', false],
  ])('%s → %s', (f, wyj) => expect(krotkiGolyNumer(f)).toBe(wyj))
})

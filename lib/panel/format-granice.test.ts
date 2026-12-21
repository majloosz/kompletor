import { describe, expect, it } from 'vitest'
import { channelPrefix, int, money, numerDoPokazania, numerDoPokazaniaPelny, outsideCoreNote, qty, shortExternalId, when } from './format'

const N = '\u00a0' // twarda spacja, jak NBSP w format.ts

describe('granice formatu kwot', () => {
  it('grupuje tysiące od 1 000 zł: 999,99 bez spacji, 1 000,00 i 9 999,99 ze spacją, 10 000,00 jak Intl', () => {
    expect(money(999.99)).toBe(`999,99${N}zł`)
    expect(money(1000)).toBe(`1${N}000,00${N}zł`)
    expect(money(9999.99)).toBe(`9${N}999,99${N}zł`)
    expect(money(10000)).toBe(`10${N}000,00${N}zł`)
  })

  it('zaokrąglenie przez próg grupowania daje kwotę już pogrupowaną', () => {
    expect(money(999.999)).toBe(`1${N}000,00${N}zł`)
    expect(money(9999.999)).toBe(`10${N}000,00${N}zł`)
  })

  it('kwota siedmiocyfrowa i ujemny tysiąc grupowane w całości', () => {
    expect(money(1234567.5)).toBe(`1${N}234${N}567,50${N}zł`)
    expect(money(-1000)).toBe(`-1${N}000,00${N}zł`)
  })

  it('nieliczba i nieskończoność dają kreskę, także z walutą', () => {
    expect(money(Number.NaN)).toBe('—')
    expect(money(Number.POSITIVE_INFINITY, 'EUR')).toBe('—')
    expect(money('abc')).toBe('—')
    expect(money(undefined)).toBe('—')
  })

  it('waluta złożona z samych spacji i „pln” małymi literami to złote', () => {
    expect(money(1, '   ')).toBe(`1,00${N}zł`)
    expect(money(1, ' pln ')).toBe(`1,00${N}zł`)
  })

  it('liczba całkowita: 999, 1 000 i 10 000', () => {
    expect(int(999)).toBe('999')
    expect(int(1000)).toBe(`1${N}000`)
    expect(int(10000)).toBe(`10${N}000`)
  })
})

describe('granice ilości w jednostce bazowej', () => {
  it('999 g zostaje w gramach, od 1000 g kilogramy (także z gramem ponad)', () => {
    expect(qty(999, 'KG')).toBe(`999${N}g`)
    expect(qty(1000, 'KG')).toBe(`1${N}kg`)
    expect(qty(1001, 'KG')).toBe(`1,001${N}kg`)
  })

  it('ujemne ilości: próg liczony od wartości bezwzględnej', () => {
    expect(qty(-999, 'KG')).toBe(`-999${N}g`)
    expect(qty(-1000, 'KG')).toBe(`-1${N}kg`)
  })

  it('tona i więcej: 999,999 kg bez grupowania, 1 000 kg i 1 234,567 kg z grupowaniem', () => {
    expect(qty(999999, 'KG')).toBe(`999,999${N}kg`)
    expect(qty(1000000, 'KG')).toBe(`1${N}000${N}kg`)
    expect(qty(1234567, 'KG')).toBe(`1${N}234,567${N}kg`)
  })

  it('sztuki nie przechodzą na inną jednostkę przy 1000', () => {
    expect(qty(1000, 'SZT')).toBe(`1${N}000${N}szt.`)
  })
})

describe('granice „dziś” i „wczoraj” (Warszawa, czas zimowy UTC+1)', () => {
  const now = new Date('2026-12-21T11:00:00Z') // 12:00 w Warszawie

  it('północ dziś: 00:00:00.000 to dziś, 1 ms wcześniej wczoraj', () => {
    expect(when(new Date('2026-12-20T23:00:00.000Z'), now)).toBe('dziś 00:00')
    expect(when(new Date('2026-12-20T22:59:59.999Z'), now)).toBe('wczoraj 23:59')
  })

  it('północ wczoraj: 00:00 to wczoraj, 1 ms wcześniej data z dniem i miesiącem', () => {
    expect(when(new Date('2026-12-19T23:00:00.000Z'), now)).toBe('wczoraj 00:00')
    expect(when(new Date('2026-12-19T22:59:59.999Z'), now)).toBe('19.12 23:59')
  })

  it('chwila w przyszłości: koniec dnia to dziś, następna północ to data', () => {
    expect(when(new Date('2026-12-21T22:59:59.999Z'), now)).toBe('dziś 23:59')
    expect(when(new Date('2026-12-21T23:00:00.000Z'), now)).toBe('22.12 00:00')
  })
})

describe('granice skracania numerów', () => {
  it('id z kanału do 12 znaków bez zmian, od 13 skrócone do 9 i wielokropka', () => {
    expect(shortExternalId('123456789012')).toBe('123456789012')
    expect(shortExternalId('1234567890123')).toBe('123456789…')
  })

  it('numer do pokazania: id do 24 znaków w całości, od 25 skrócone; wersja pełna nigdy', () => {
    const id24 = 'a'.repeat(24)
    const id25 = 'a'.repeat(25)
    expect(numerDoPokazania({ externalId: id24 })).toBe(id24)
    expect(numerDoPokazania({ externalId: id25 })).toBe(`${'a'.repeat(9)}…`)
    expect(numerDoPokazaniaPelny({ externalId: id25 })).toBe(id25)
  })

  it('numer z kanału z samych spacji nie wygrywa z id z kanału', () => {
    expect(numerDoPokazania({ channelNumber: '   ', externalId: '31007' })).toBe('31007')
    expect(numerDoPokazaniaPelny({ channelNumber: '   ', externalId: '31007' })).toBe('31007')
  })
})

describe('granice przedrostka numeru sklepu', () => {
  it('jedno słowo: 1 litera zostaje, dłuższe ucięte do 2 wielkich liter', () => {
    expect(channelPrefix('WOO', 'a')).toBe('A')
    expect(channelPrefix('WOO', 'ab')).toBe('AB')
    expect(channelPrefix('WOO', 'abc')).toBe('AB')
  })

  it('inicjały: 3 słowa dają 3 litery, 4 słowa ucięte do 3', () => {
    expect(channelPrefix('WOO', 'Duzy Sklep Online')).toBe('DSO')
    expect(channelPrefix('WOO', 'Moj Duzy Sklep Online')).toBe('MDS')
  })

  it('nazwa bez żadnego słowa zaczynającego się literą daje SKL', () => {
    expect(channelPrefix('WOO', '123')).toBe('SKL')
    expect(channelPrefix('WOO', '   ')).toBe('SKL')
  })
})

describe('granice odmiany w adnotacji sprzedaży', () => {
  const o = (notIngested: number) => outsideCoreNote({ beforeStart: 0, notIngested, skipped: 0, cancelled: 0 })
  const tekst = (liczba: string, forma: string) => `w tym ${liczba} jeszcze ${forma} do realizacji (nie ma ich w realizacji systemu)`

  it('0 bez adnotacji; 4 i 22 forma „kilka”; 5, 14, 21 i 112 forma „wiele”', () => {
    expect(o(0)).toBeNull()
    expect(o(4)).toBe(tekst('4', 'nieprzyjęte'))
    expect(o(5)).toBe(tekst('5', 'nieprzyjętych'))
    expect(o(14)).toBe(tekst('14', 'nieprzyjętych'))
    expect(o(21)).toBe(tekst('21', 'nieprzyjętych'))
    expect(o(22)).toBe(tekst('22', 'nieprzyjęte'))
    expect(o(112)).toBe(tekst('112', 'nieprzyjętych'))
  })

  it('liczba od 1 000 z grupowaniem tysięcy', () => {
    expect(o(1000)).toBe(tekst(`1${N}000`, 'nieprzyjętych'))
    expect(o(1002)).toBe(tekst(`1${N}002`, 'nieprzyjęte'))
  })
})

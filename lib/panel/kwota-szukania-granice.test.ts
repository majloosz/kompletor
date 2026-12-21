import { describe, expect, it } from 'vitest'
import { groszeZ, kwotaDoPola, kwotaZAdresu, warunekKwotyZFrazy, warunekZakresuKwot } from './kwota-szukania'

describe('granice odczytu kwoty', () => {
  it('przyjmuje największą kwotę z ośmioma cyframi przed przecinkiem', () => {
    expect(groszeZ('99999999,99')).toEqual({ grosze: 9999999999, zGroszami: true })
    expect(groszeZ('99 999 999,99')).toEqual({ grosze: 9999999999, zGroszami: true })
  })

  it('odrzuca kwotę o grosz większą od maksymalnej, także z grupowaniem', () => {
    expect(groszeZ('100000000,00')).toBeNull()
    expect(groszeZ('100 000 000,00')).toBeNull()
  })

  it('rozróżnia zero bez groszy, zero z groszami i najmniejszą dodatnią kwotę', () => {
    expect(groszeZ('0')).toEqual({ grosze: 0, zGroszami: false })
    expect(groszeZ('0,0')).toEqual({ grosze: 0, zGroszami: true })
    expect(groszeZ('0,00')).toEqual({ grosze: 0, zGroszami: true })
    expect(groszeZ('0,01')).toEqual({ grosze: 1, zGroszami: true })
  })

  it('odrzuca ułamki grosza, także gdy trzecia cyfra to zero', () => {
    expect(groszeZ('0,001')).toBeNull()
    expect(groszeZ('0,010')).toBeNull()
    expect(groszeZ('99999999,990')).toBeNull()
  })

  it('wymaga trzech cyfr w każdej grupie tysięcy po pierwszej', () => {
    expect(groszeZ('999 999,99')).toEqual({ grosze: 99999999, zGroszami: true })
    expect(groszeZ('1 00,00')).toBeNull()
    expect(groszeZ('1 0000,00')).toBeNull()
    expect(groszeZ('1000 000,00')).toBeNull()
  })
})

describe('granice wyszukiwania po kwocie', () => {
  it('zero bez groszy daje przedział od zera do jednego złotego z wyłączeniem górnej granicy', () => {
    expect(warunekKwotyZFrazy('0')).toEqual({ totalGross: { gte: '0.00', lt: '1.00' } })
  })

  it('zero z groszami oraz jeden grosz dają dokładne porównanie', () => {
    expect(warunekKwotyZFrazy('0,00')).toEqual({ totalGross: { equals: '0.00' } })
    expect(warunekKwotyZFrazy('0,01')).toEqual({ totalGross: { equals: '0.01' } })
  })

  it('zachowuje wszystkie cyfry maksymalnej kwoty z groszami', () => {
    expect(warunekKwotyZFrazy('99 999 999,99')).toEqual({ totalGross: { equals: '99999999.99' } })
  })

  it('dla maksymalnej liczby całych złotych wyznacza górną granicę kolejnego złotego', () => {
    expect(warunekKwotyZFrazy('99999999')).toEqual({ totalGross: { gte: '99999999.00', lt: '100000000.00' } })
    expect(warunekKwotyZFrazy('100000000')).toBeNull()
  })
})

describe('granice filtra „Kwota od – do”', () => {
  it('normalizuje skrajne dopuszczalne kwoty z adresu i do pola formularza', () => {
    const od = kwotaZAdresu('0,0')
    const do_ = kwotaZAdresu('99 999 999,99 PLN')
    expect(od).toBe('0.00')
    expect(do_).toBe('99999999.99')
    expect(kwotaDoPola(od)).toBe('0,00')
    expect(kwotaDoPola(do_)).toBe('99999999,99')
    expect(warunekZakresuKwot(od, do_)).toEqual({ totalGross: { gte: '0.00', lte: '99999999.99' } })
  })

  it('odrzuca granice z adresem przekraczającym limit kwoty lub precyzji grosza', () => {
    expect(kwotaZAdresu('100000000,00')).toBeUndefined()
    expect(kwotaZAdresu('0,001')).toBeUndefined()
  })

  it('odrzuca śmieci także za dawnym limitem 40 znaków', () => {
    expect(kwotaZAdresu('12,34' + ' '.repeat(35) + 'x')).toBeUndefined()
  })

  it('przyjmuje maksymalną kwotę z walutą i spacjami przy limicie 64 znaków', () => {
    const kwota = ' '.repeat(23) + '99 999 999,99 PLN.' + ' '.repeat(23)
    expect(kwota).toHaveLength(64)
    expect(kwotaZAdresu(kwota)).toBe('99999999.99')
    expect(kwotaZAdresu(' 99 999 999,99 zł ')).toBe('99999999.99')
    expect(kwotaZAdresu(kwota + ' ')).toBeUndefined()
  })

  it('odrzuca absurdalnie długi parametr nawet z poprawną kwotą na początku', () => {
    expect(kwotaZAdresu('12,34' + ' '.repeat(10_000))).toBeUndefined()
  })

  it('uwzględnia zero jako samodzielną dolną i górną granicę', () => {
    expect(warunekZakresuKwot('0.00', undefined)).toEqual({ totalGross: { gte: '0.00' } })
    expect(warunekZakresuKwot(undefined, '0.00')).toEqual({ totalGross: { lte: '0.00' } })
  })

  it('równe granice oznaczają zakres obejmujący dokładnie tę kwotę', () => {
    expect(warunekZakresuKwot('0.01', '0.01')).toEqual({ totalGross: { gte: '0.01', lte: '0.01' } })
  })

  it('zamienia odwrócone granice różniące się o grosz na przełomie złotego', () => {
    expect(warunekZakresuKwot('10.00', '9.99')).toEqual({ totalGross: { gte: '9.99', lte: '10.00' } })
  })
})

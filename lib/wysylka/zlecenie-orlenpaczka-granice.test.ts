// Granice przygotowania i zlecenia Orlen Paczki, bez bazy i sieci.
import { describe, expect, it } from 'vitest'
import type { PreparedParcel, RecipientAddress, ShipmentInput, ShipmentProblem } from '../adaptery/kontrakt'
import { kodPunktuOrlen, ustawieniaOrlen, wyliczPrzesylkeOrlen } from './orlenpaczka'
import type { NadawcaDpd } from './zlecenie-dpd'
import { nadawcaOrlen, odbiorcaOrlen, odciskReferencji, telefonOrlen, zlecenieOrlen } from './zlecenie-orlenpaczka'

const REF = 'a1b2c3d4-e5f6-5789-8abc-def012345678'
const PUNKT = 'WS-116263-C3-01'
const WEJSCIE: ShipmentInput = { carrier: 'ORLEN_PACZKA', gabaryt: 'ORLEN_M', weightG: 1500, weightComplete: true, paymentState: 'PAID', paymentMethod: 'przelew', totalGross: 99, codAmountUncertain: null, pickupPoint: PUNKT }
const ADRES: RecipientAddress = { imieNazwisko: 'Jan Testowy', firma: null, ulica: null, numerDomu: null, numerLokalu: null, kodPocztowy: null, miasto: null, kraj: 'PL', telefon: '600100200', email: null }
const NADAWCA: NadawcaDpd = { name: 'Firma Testowa', fullName: 'Firma Testowa', address: 'Prosta 1', city: 'Testowo', postalCode: '00-001', countryCode: 'PL', phone: '500100200', email: 'firma@example.invalid' }
const U = ustawieniaOrlen({})
const GOTOWA = wyliczPrzesylkeOrlen(WEJSCIE, U)
const problem = (kod: string, poziom: ShipmentProblem['poziom']): ShipmentProblem => ({ kod, poziom, tekst: kod })
const odb = (zmiany: Partial<RecipientAddress>) => odbiorcaOrlen({ ...ADRES, ...zmiany })
const nad = (zmiany: Partial<NadawcaDpd>) => nadawcaOrlen({ ...NADAWCA, ...zmiany })
const zlec = (zmiany: Partial<PreparedParcel> = {}, opts: Partial<Parameters<typeof zlecenieOrlen>[3]> = {}) =>
  zlecenieOrlen({ ...GOTOWA, ...zmiany }, odb({}).odbiorca!, nad({}).nadawca!, { reference: REF, ...opts })

describe('wyliczPrzesylkeOrlen', () => {
  it.each([19_999, 20_000])('masa %i g mieści się w limicie', (weightG) => {
    expect(wyliczPrzesylkeOrlen({ ...WEJSCIE, weightG }, U)).toMatchObject({ weightKg: weightG / 1000, problems: [] })
  })

  it('20 001 g przekracza limit o gram', () => {
    expect(wyliczPrzesylkeOrlen({ ...WEJSCIE, weightG: 20_001 }, U)).toMatchObject({ weightKg: 20.001, problems: [expect.objectContaining({ kod: 'waga_limit', poziom: 'BLAD' })] })
  })

  it('waga domyślna firmy na granicy i o gram ponad nią', () => {
    const w = { ...WEJSCIE, weightG: null, weightComplete: false }
    expect(wyliczPrzesylkeOrlen(w, ustawieniaOrlen({ defaultWeightKg: 20 }))).toMatchObject({ weightKg: 20, problems: [expect.objectContaining({ kod: 'waga_domyslna', poziom: 'INFO' })] })
    expect(wyliczPrzesylkeOrlen(w, ustawieniaOrlen({ defaultWeightKg: 20.001 })).problems.map((p) => p.kod)).toEqual(['waga_domyslna', 'waga_limit'])
  })

  it.each([['ORLEN_S', 'S', 8], ['ORLEN_M', 'M', 19], ['ORLEN_L', 'L', 41]])('gabaryt %s wyznacza komplet wymiarów', (gabaryt, courierCode, sideXCm) => {
    expect(wyliczPrzesylkeOrlen({ ...WEJSCIE, gabaryt }, U)).toMatchObject({ courierCode, sideXCm, sideYCm: 38, sideZCm: 60, problems: [] })
  })

  it('pobranie 1 grosza i pobranie o nieznanej kwocie blokują nadanie', () => {
    for (const totalGross of [0.01, 0, null]) {
      expect(wyliczPrzesylkeOrlen({ ...WEJSCIE, paymentState: 'COD', totalGross }, U)).toMatchObject({ codAmount: null, problems: [expect.objectContaining({ kod: 'pobranie', poziom: 'BLAD' })] })
    }
  })

  it('pobranie z metody niezależnie od wielkości liter, po opłaceniu bez blokady', () => {
    const w = { ...WEJSCIE, paymentMethod: ' Za PoBrAnIeM ', totalGross: 0.01 }
    expect(wyliczPrzesylkeOrlen({ ...w, paymentState: 'UNPAID' }, U).problems).toEqual([expect.objectContaining({ kod: 'pobranie', poziom: 'BLAD' })])
    expect(wyliczPrzesylkeOrlen(w, U).problems).toEqual([])
  })

  it('kolejność problemów: konfiguracja, przewoźnik, gabaryt, punkt, waga, pobranie', () => {
    const p = wyliczPrzesylkeOrlen({ ...WEJSCIE, carrier: 'DPD', gabaryt: 'INPOST_A', pickupPoint: ' ', weightG: 20_001, weightComplete: false, paymentState: 'COD' }, ustawieniaOrlen({ defaultWeightKg: -1 }))
    expect(p.problems.map(({ kod, poziom }) => [kod, poziom])).toEqual([
      ['ustawienie', 'BLAD'], ['kod_kuriera', 'BLAD'], ['gabaryt', 'BLAD'], ['punkt', 'BLAD'],
      ['waga_domyslna', 'OSTRZEZENIE'], ['waga_limit', 'BLAD'], ['pobranie', 'BLAD'],
    ])
  })

  it('kod punktu przycina brzegi i normalizuje litery', () => {
    expect(kodPunktuOrlen(' \tws-116263-c3-01\n')).toBe(PUNKT)
    expect(wyliczPrzesylkeOrlen({ ...WEJSCIE, pickupPoint: ' \tws-116263-c3-01\n' }, U)).toMatchObject({ pickupPoint: PUNKT, problems: [] })
  })

  it.each(['W-116263-C3-01', 'WSS-116263-C3-01', 'WS-11626-C3-01', 'WS-1162630-C3-01', 'WS-116263-C-01', 'WS-116263-C3-001', 'WS-116263-C_-01', 'WS-116263-C3- 1'])('odrzuca kod punktu %s', (pickupPoint) => {
    expect(wyliczPrzesylkeOrlen({ ...WEJSCIE, pickupPoint }, U)).toMatchObject({ pickupPoint: null, problems: [expect.objectContaining({ kod: 'punkt_format', poziom: 'BLAD' })] })
  })
})

describe('odbiorcaOrlen i telefon', () => {
  it('białe znaki w imieniu i nazwisku, ostatnie słowo jako nazwisko, kraj pl', () => {
    expect(odb({ imieNazwisko: '  Jan\tAdam\nTestowy  ', kraj: ' pl ' })).toEqual({ odbiorca: { FirstName: 'Jan Adam', LastName: 'Testowy', CompanyName: null, PhoneNumber: '600100200', EMail: null }, braki: [] })
  })

  it('brak imienia zastępuje firma; jedno słowo bez firmy nie wystarcza', () => {
    expect(odb({ imieNazwisko: null, firma: ' Firma ' }).odbiorca).toMatchObject({ FirstName: null, LastName: null, CompanyName: 'Firma' })
    expect(odb({ imieNazwisko: 'Jan' }).braki).toEqual(['imie_nazwisko (jedno słowo)'])
  })

  it('kraj spoza PL ma pierwszeństwo przed brakami odbiorcy', () => {
    expect(odb({ imieNazwisko: null, telefon: null, kraj: ' CZ ' })).toEqual({ odbiorca: null, braki: ['kraj'] })
  })

  it.each([
    ['imie', 30, 'imie (za długie)'], ['nazwisko', 30, 'nazwisko (za długie)'],
    ['firma', 70, 'firma (za długa)'], ['email', 60, 'email (za długi)'],
  ] as const)('limit pola %s to %i znaków po przycięciu', (pole, limit, brak) => {
    const dane = (n: number): Partial<RecipientAddress> => {
      const tekst = 'a'.repeat(n)
      if (pole === 'imie') return { imieNazwisko: ` ${tekst} Testowy ` }
      if (pole === 'nazwisko') return { imieNazwisko: ` Jan ${tekst} ` }
      if (pole === 'email') return { email: ` ${'a'.repeat(n - 16)}@example.invalid ` }
      return { firma: ` ${tekst} ` }
    }
    expect(odb(dane(limit)).braki).toEqual([])
    expect(odb(dane(limit + 1))).toEqual({ odbiorca: null, braki: [brak] })
  })

  it('kolejność braków telefonu i przekroczeń długości', () => {
    expect(odb({ telefon: '123', imieNazwisko: `${'a'.repeat(31)} ${'b'.repeat(31)}`, firma: 'c'.repeat(71), email: 'd'.repeat(61) })).toEqual({ odbiorca: null, braki: ['telefon (format)', 'imie (za długie)', 'nazwisko (za długie)', 'firma (za długa)', 'email (za długi)'] })
  })

  it('telefon musi mieć 9 cyfr po prefiksie; tabulator i nawiasy są usuwane', () => {
    expect(telefonOrlen('\t(+48) 600-100-200\n')).toBe('600100200')
    for (const telefon of ['+48 60010020', '+48 6001002000', '60010020', '6001002000', '+49 600100200', '600.100.200']) expect(telefonOrlen(telefon)).toBeNull()
  })
})

describe('nadawcaOrlen', () => {
  it.each([['ulica', 30, 'ulica (za długa)'], ['miasto', 30, 'miasto (za długie)'], ['nazwa', 70, 'nazwa (za długa)']] as const)('limit pola %s to %i znaków', (pole, limit, brak) => {
    const dane = (n: number): Partial<NadawcaDpd> => pole === 'ulica' ? { address: ` ${'a'.repeat(n)} 1 ` } : pole === 'miasto' ? { city: 'a'.repeat(n) } : { name: 'a'.repeat(n) }
    expect(nad(dane(limit)).braki).toEqual([])
    expect(nad(dane(limit + 1))).toEqual({ nadawca: null, braki: [brak] })
  })

  it('kod pocztowy wymaga dokładnie 5 cyfr, z myślnikiem lub bez; brzegi są przycinane', () => {
    for (const postalCode of [' 00-001 ', '\t00001\n']) expect(nad({ postalCode }).nadawca?.SenderPostCode).toBe('00-001')
    for (const postalCode of ['0001', '000001', '00 001', '0-0001']) expect(nad({ postalCode }).braki).toEqual(['kod pocztowy'])
  })

  it('kolejność braków nadawcy', () => {
    expect(nad({ address: 'Prosta', phone: '123', email: null, postalCode: '123', countryCode: 'DE', city: 'a'.repeat(31), name: 'b'.repeat(71) })).toEqual({ nadawca: null, braki: ['adres (ulica i numer budynku osobno)', 'telefon', 'email', 'kod pocztowy', 'kraj', 'miasto (za długie)', 'nazwa (za długa)'] })
  })
})

describe('odcisk i zlecenieOrlen', () => {
  it('odcisk wymaga 16 znaków alfanumerycznych po normalizacji', () => {
    expect(() => odciskReferencji(' ABCDEFGH-1234567 ')).toThrow(/za krótka/)
    expect(odciskReferencji(' ABCDEFGH-12345678 ')).toBe('KMPABCDEFGH12345678')
  })

  it('odcisk ma najwyżej 30 znaków, wielkość liter i kreski nie zmieniają wyniku', () => {
    expect(odciskReferencji('a'.repeat(26))).toBe(`KMP${'A'.repeat(26)}`)
    expect(odciskReferencji('a'.repeat(27))).toBe(`KMP${'A'.repeat(27)}`)
    expect(odciskReferencji(`${'A'.repeat(27)}-B`)).toBe(`KMP${'A'.repeat(27)}`)
  })

  it('BLAD wygrywa z ostrzeżeniami, nawet gdy potwierdzono kod błędu', () => {
    expect(() => zlec({ problems: [problem('robocza', 'OSTRZEZENIE'), problem('pierwszy', 'BLAD'), problem('drugi', 'BLAD')], pickupPoint: null }, { potwierdzoneOstrzezenia: ['pierwszy', 'drugi'] })).toThrow('przesyłka z błędami: pierwszy, drugi')
  })

  it('niepotwierdzone ostrzeżenia zachowują kolejność i wygrywają z brakiem punktu', () => {
    expect(() => zlec({ pickupPoint: null, problems: [problem('a', 'OSTRZEZENIE'), problem('b', 'OSTRZEZENIE'), problem('c', 'OSTRZEZENIE')] }, { potwierdzoneOstrzezenia: ['b', 'A'] })).toThrow('niepotwierdzone wartości robocze: a, c')
  })

  it('INFO nie wymaga potwierdzenia, potwierdzone ostrzeżenie przepuszcza zlecenie', () => {
    expect(zlec({ problems: [problem('info', 'INFO'), problem('robocza', 'OSTRZEZENIE')] }, { potwierdzoneOstrzezenia: ['robocza'] })).toMatchObject({ DestinationCode: PUNKT, BoxSize: 'M' })
  })

  it('po problemach kolejno punkt, rozmiar, pobranie i referencja', () => {
    const bledne = { pickupPoint: null, courierCode: 'm', codAmount: 0.01 }
    expect(() => zlec(bledne, { reference: '' })).toThrow('brak kodu punktu Orlen Paczki')
    expect(() => zlec({ ...bledne, pickupPoint: PUNKT }, { reference: '' })).toThrow('brak rozmiaru paczki S, M albo L')
    expect(() => zlec({ ...bledne, pickupPoint: PUNKT, courierCode: 'M' }, { reference: '' })).toThrow('Orlen Paczka nie obsługuje pobrania')
    expect(() => zlec({}, { reference: '' })).toThrow(/referencja przesyłki za krótka/)
  })

  it('również zerowa kwota pobrania jest odrzucana', () => {
    expect(() => zlec({ codAmount: 0 })).toThrow('Orlen Paczka nie obsługuje pobrania')
  })
})

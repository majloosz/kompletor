// granice czystych funkcji Pocztex Kurier (lib/wysylka/pocztapolska.ts): format S…2XL z wymiarów i wagi, parametry
// przesyłki, GUID z referencji, adresat i nadawca w polach adresType oraz treść `addShipment`. Bez bazy i sieci,
// dane fikcyjne. Testy opisują obecne działanie; klasyfikacja błędów eNadawcy ma osobny plik (pocztapolska-kody.test.ts).
import { describe, expect, it } from 'vitest'
import type { PreparedParcel, RecipientAddress, ShipmentInput, ShipmentProblem } from '../adaptery/kontrakt'
import { adresatPP, formatPP, GUID_PP_RE, guidZReferencji, nadawcaPP, ustawieniaPP, wyliczPrzesylkePP, zleceniePP, type AdresPP } from './pocztapolska'
import type { NadawcaDpd } from './zlecenie-dpd'

const REF = 'a1b2c3d4-e5f6-5789-8abc-def012345678'
const WEJSCIE: ShipmentInput = { carrier: 'POCZTA_POLSKA', gabaryt: 'POCZTA_POLSKA', weightG: 1500, weightComplete: true, paymentState: 'PAID', paymentMethod: 'przelew', totalGross: 99, codAmountUncertain: null, pickupPoint: null }
const U = ustawieniaPP({ defaultSideXCm: 15, defaultSideYCm: 30, defaultSideZCm: 40 })
const POBRANIE_PP = 'Pobranie w module Poczty Polskiej nie jest jeszcze obsługiwane: wybierz innego przewoźnika albo zmień płatność.'

const ADRESAT: RecipientAddress = { imieNazwisko: 'Jan Testowy', firma: null, ulica: 'Testowa', numerDomu: '1', numerLokalu: '2', kodPocztowy: '00-001', miasto: 'Testowo', kraj: 'PL', telefon: '600 100 200', email: 'jan@example.invalid' }
const NADAWCA: NadawcaDpd = { name: 'Firma Testowa', fullName: 'Firma Testowa sp. z o.o.', address: 'ul. Magazynowa 5/2', city: 'Testowo', postalCode: '00-002', countryCode: 'PL', phone: '+48 500 000 000', email: 'magazyn@example.invalid' }
const GOTOWA: PreparedParcel = { courierCode: 'M', gabaryt: 'POCZTA_POLSKA', sideXCm: 15, sideYCm: 30, sideZCm: 40, weightKg: 1.5, codAmount: null, pickupPoint: null, problems: [] }
const blad = (kod: string): ShipmentProblem => ({ kod, poziom: 'BLAD', tekst: kod })
const ostrz = (kod: string): ShipmentProblem => ({ kod, poziom: 'OSTRZEZENIE', tekst: kod })

describe('formatPP: progi formatów Pocztex', () => {
  it('kolejność boków nie ma znaczenia (boki sortowane rosnąco)', () => {
    expect(formatPP([65, 9, 40], 1000)).toBe('S')
    expect(formatPP([40, 65, 9], 1000)).toBe('S')
  })

  it('S do 9×40×65 włącznie; 1 cm więcej na dowolnym boku = następny format, który go mieści', () => {
    expect(formatPP([9, 40, 65], 1000)).toBe('S')
    expect(formatPP([10, 40, 65], 1000)).toBe('M')
    expect(formatPP([9, 41, 65], 1000)).toBe('L')
    expect(formatPP([9, 40, 66], 1000)).toBe('XL')
    expect(formatPP([9.5, 40, 65], 1000)).toBe('M')
  })

  it('M do 20×40×65, L do 40×42×65, XL do 60×60×70 (granice włącznie)', () => {
    expect(formatPP([20, 40, 65], 1000)).toBe('M')
    expect(formatPP([21, 40, 65], 1000)).toBe('L')
    expect(formatPP([40, 42, 65], 1000)).toBe('L')
    expect(formatPP([40, 43, 65], 1000)).toBe('XL')
    expect(formatPP([41, 42, 65], 1000)).toBe('XL')
    expect(formatPP([60, 60, 70], 1000)).toBe('XL')
  })

  it('ponad XL: 2XL przy sumie boków do 250 cm i najdłuższym do 120 cm', () => {
    expect(formatPP([60, 60, 71], 1000)).toBe('2XL')
    expect(formatPP([61, 60, 70], 1000)).toBe('2XL')
    expect(formatPP([10, 120, 120], 1000)).toBe('2XL')
    expect(formatPP([11, 120, 120], 1000)).toBeNull()
    expect(formatPP([5, 5, 121], 1000)).toBeNull()
  })

  it('waga: S…XL do 20 kg włącznie, powyżej tylko 2XL do 30 kg włącznie, potem brak formatu', () => {
    expect(formatPP([9, 40, 65], 20_000)).toBe('S')
    expect(formatPP([9, 40, 65], 20_001)).toBe('2XL')
    expect(formatPP([60, 60, 70], 30_000)).toBe('2XL')
    expect(formatPP([60, 60, 70], 30_001)).toBeNull()
  })

  it('nieczytelne liczby (NaN w boku albo wadze) = brak formatu', () => {
    expect(formatPP([Number.NaN, 30, 40], 1000)).toBeNull()
    expect(formatPP([15, 30, 40], Number.NaN)).toBeNull()
  })
})

describe('wyliczPrzesylkePP: parametry przesyłki', () => {
  it('wymiary z ustawień w kolejności z konfiguracji, format z posortowanych; punkt i pobranie zawsze puste', () => {
    const p = wyliczPrzesylkePP({ ...WEJSCIE, pickupPoint: 'POP-WAW1' }, ustawieniaPP({ defaultSideXCm: 65, defaultSideYCm: 9, defaultSideZCm: 40 }))
    expect(p).toEqual({ courierCode: 'S', gabaryt: 'POCZTA_POLSKA', sideXCm: 65, sideYCm: 9, sideZCm: 40, weightKg: 1.5, codAmount: null, pickupPoint: null, problems: [] })
  })

  it('bez kompletu wymiarów (także 2 z 3): robocze 40×30×20 cm (format M) z ostrzeżeniem', () => {
    const ost = { kod: 'wymiary_domyslne', poziom: 'OSTRZEZENIE', tekst: 'Wymiary robocze 40×30×20 cm: ustaw wymiary paczki w regule przewoźnika Poczta Polska.' }
    for (const u of [ustawieniaPP({}), ustawieniaPP({ defaultSideXCm: 15, defaultSideYCm: 30 })]) {
      const p = wyliczPrzesylkePP(WEJSCIE, u)
      expect([p.courierCode, p.sideXCm, p.sideYCm, p.sideZCm]).toEqual(['M', 40, 30, 20])
      expect(p.problems).toEqual([ost])
    }
  })

  it('kolejność problemów: ustawienie, przewoźnik, wymiary, waga, pobranie', () => {
    const p = wyliczPrzesylkePP({ ...WEJSCIE, carrier: 'DPD', weightG: null, weightComplete: false, paymentState: 'COD' }, ustawieniaPP({ defaultSideXCm: 'abc', defaultSideYCm: 30, defaultSideZCm: 40 }))
    expect(p.problems.map((x) => [x.kod, x.poziom])).toEqual([
      ['ustawienie', 'BLAD'],
      ['kod_kuriera', 'BLAD'],
      ['wymiary_domyslne', 'OSTRZEZENIE'],
      ['waga_domyslna', 'OSTRZEZENIE'],
      ['pobranie', 'BLAD'],
    ])
  })

  it('paczka poza 2XL: BLAD „gabaryt” z wymiarami jak w konfiguracji i wagą w kg, bez formatu', () => {
    const p = wyliczPrzesylkePP(WEJSCIE, ustawieniaPP({ defaultSideXCm: 60, defaultSideYCm: 60, defaultSideZCm: 121 }))
    expect(p.courierCode).toBeNull()
    expect(p.problems).toEqual([{ kod: 'gabaryt', poziom: 'BLAD', tekst: 'Paczka 60×60×121 cm, 1.5 kg nie mieści się w formatach Pocztex Kurier (do 2XL: suma boków 250 cm, najdłuższy 120 cm, 30 kg).' }])
  })

  it('waga paczki 20 / 20,001 / 30 / 30,001 kg: M, 2XL, 2XL, BLAD', () => {
    const kod = (g: number) => wyliczPrzesylkePP({ ...WEJSCIE, weightG: g }, U).courierCode
    expect([kod(20_000), kod(20_001), kod(30_000), kod(30_001)]).toEqual(['M', '2XL', '2XL', null])
    expect(wyliczPrzesylkePP({ ...WEJSCIE, weightG: 30_001 }, U).problems[0]!.tekst).toContain('Paczka 15×30×40 cm, 30.001 kg')
  })

  it('waga niepełna: 1 kg wbudowane z ostrzeżeniem, waga domyślna firmy jako INFO', () => {
    const bez = { ...WEJSCIE, weightG: null, weightComplete: false }
    const a = wyliczPrzesylkePP(bez, U)
    expect([a.weightKg, a.problems.map((x) => [x.kod, x.poziom])]).toEqual([1, [['waga_domyslna', 'OSTRZEZENIE']]])
    const b = wyliczPrzesylkePP(bez, ustawieniaPP({ defaultSideXCm: 15, defaultSideYCm: 30, defaultSideZCm: 40, defaultWeightKg: 2 }))
    expect([b.weightKg, b.problems.map((x) => [x.kod, x.poziom])]).toEqual([2, [['waga_domyslna', 'INFO']]])
  })

  it('każde pobranie w złotych (COD, metoda „za pobraniem”, PARTIAL, nieznana kwota) = jeden BLAD modułu', () => {
    const przypadki: Partial<ShipmentInput>[] = [
      { paymentState: 'COD' },
      { paymentState: 'UNPAID', paymentMethod: 'Za pobraniem' },
      { paymentState: 'PARTIAL', paymentMethod: 'pobranie' },
      { paymentState: 'COD', totalGross: null },
    ]
    for (const z of przypadki) expect(wyliczPrzesylkePP({ ...WEJSCIE, ...z }, U).problems, JSON.stringify(z)).toEqual([{ kod: 'pobranie', poziom: 'BLAD', tekst: POBRANIE_PP }])
  })

  it('nieopłacone bez pobrania: tylko ostrzeżenie „nieoplacone”; opłacone: bez problemów', () => {
    expect(wyliczPrzesylkePP({ ...WEJSCIE, paymentState: 'UNPAID' }, U).problems.map((x) => [x.kod, x.poziom])).toEqual([['nieoplacone', 'OSTRZEZENIE']])
    expect(wyliczPrzesylkePP(WEJSCIE, U).problems).toEqual([])
  })
})

describe('guidZReferencji', () => {
  it('referencja od 16 znaków po obcięciu brzegów; 15 znaków albo krótsza = wyjątek', () => {
    expect(guidZReferencji('0123456789abcdef')).toMatch(GUID_PP_RE)
    expect(() => guidZReferencji('0123456789abcde')).toThrow('referencja przesyłki za krótka na GUID eNadawcy')
    expect(() => guidZReferencji(`   ${'0123456789abcde'}   `)).toThrow('za krótka')
    expect(() => guidZReferencji('')).toThrow('za krótka')
    // białe znaki na brzegach nie zmieniają GUID, wielkość liter tak
    expect(guidZReferencji(` ${REF}\n`)).toBe(guidZReferencji(REF))
    expect(guidZReferencji(REF.toUpperCase())).not.toBe(guidZReferencji(REF))
    expect(guidZReferencji(REF)).toMatch(GUID_PP_RE)
  })
})

describe('adresatPP', () => {
  it('pełny adres: kod bez kreski, komórka 9 cyfr, telefon stacjonarny pusty, kraj „Polska”', () => {
    expect(adresatPP(ADRESAT)).toEqual({
      adres: { nazwa: 'Jan Testowy', nazwa2: null, ulica: 'Testowa', numerDomu: '1', numerLokalu: '2', miejscowosc: 'Testowo', kodPocztowy: '00001', kraj: 'Polska', telefon: null, mobile: '600100200', email: 'jan@example.invalid' },
      braki: [],
    })
  })

  it('kraj: brak, „pl” i „ PL ” = Polska; inny kraj = tylko brak „kraj”, bez sprawdzania reszty', () => {
    for (const kraj of [null, 'pl', ' PL ']) expect(adresatPP({ ...ADRESAT, kraj }).braki, String(kraj)).toEqual([])
    const pusty: RecipientAddress = { imieNazwisko: null, firma: null, ulica: null, numerDomu: null, numerLokalu: null, kodPocztowy: null, miasto: null, kraj: 'DE', telefon: null, email: null }
    expect(adresatPP(pusty)).toEqual({ adres: null, braki: ['kraj'] })
  })

  it('wszystkie pola puste: braki w stałej kolejności', () => {
    const pusty: RecipientAddress = { imieNazwisko: '  ', firma: '', ulica: null, numerDomu: ' ', numerLokalu: null, kodPocztowy: null, miasto: null, kraj: null, telefon: null, email: null }
    expect(adresatPP(pusty)).toEqual({ adres: null, braki: ['imie_nazwisko', 'ulica', 'numer_domu', 'miasto', 'kod_pocztowy', 'telefon'] })
  })

  it('wielokrotne spacje zwinięte, puste pola opcjonalne = null', () => {
    const a = adresatPP({ ...ADRESAT, imieNazwisko: '  Jan   Testowy ', ulica: 'Nowa  Droga', numerLokalu: '   ', email: '' }).adres!
    expect([a.nazwa, a.ulica, a.numerLokalu, a.email]).toEqual(['Jan Testowy', 'Nowa Droga', null, null])
  })

  it('nazwa z firmy, gdy brak imienia; firma obok imienia jako nazwa2 (inna niż nazwa, najwyżej 60 znaków)', () => {
    expect(adresatPP({ ...ADRESAT, imieNazwisko: null, firma: 'Firma Testowa' }).adres).toMatchObject({ nazwa: 'Firma Testowa', nazwa2: null })
    expect(adresatPP({ ...ADRESAT, firma: 'Firma Testowa' }).adres).toMatchObject({ nazwa: 'Jan Testowy', nazwa2: 'Firma Testowa' })
    expect(adresatPP({ ...ADRESAT, firma: 'Jan Testowy' }).adres!.nazwa2).toBeNull()
    const dluga = adresatPP({ ...ADRESAT, firma: 'F'.repeat(70) })
    expect([dluga.braki, dluga.adres!.nazwa2]).toEqual([[], 'F'.repeat(60)])
  })

  it('nazwa 60 znaków przechodzi, 61 = brak „za długie” (także nazwa z firmy)', () => {
    expect(adresatPP({ ...ADRESAT, imieNazwisko: 'A'.repeat(60) }).adres!.nazwa).toHaveLength(60)
    expect(adresatPP({ ...ADRESAT, imieNazwisko: 'A'.repeat(61) })).toEqual({ adres: null, braki: ['imie_nazwisko (za długie)'] })
    expect(adresatPP({ ...ADRESAT, imieNazwisko: null, firma: 'F'.repeat(61) }).braki).toEqual(['imie_nazwisko (za długie)'])
  })

  it('kod pocztowy: 00-001, 00001 i „00 001” czytelne; inny podział, za długi i półpauza nie', () => {
    for (const k of ['00-001', '00001', '00 001', ' 00-001 ']) expect(adresatPP({ ...ADRESAT, kodPocztowy: k }).adres?.kodPocztowy, k).toBe('00001')
    for (const k of ['0-0001', '00-0010', '00–001', '00-01', 'AB-123']) expect(adresatPP({ ...ADRESAT, kodPocztowy: k }).braki, k).toEqual(['kod_pocztowy'])
  })

  it('telefon: +48, 0048 i nawiasy czytelne; brak = „telefon”, zły numer = „telefon (format)”, przed „za długie”', () => {
    for (const t of ['+48 600 100 200', '0048600100200', '48600100200', '(600) 100-200']) expect(adresatPP({ ...ADRESAT, telefon: t }).adres?.mobile, t).toBe('600100200')
    expect(adresatPP({ ...ADRESAT, telefon: null }).braki).toEqual(['telefon'])
    expect(adresatPP({ ...ADRESAT, telefon: '' }).braki).toEqual(['telefon'])
    expect(adresatPP({ ...ADRESAT, telefon: '+49 151 12345678' }).braki).toEqual(['telefon (format)'])
    expect(adresatPP({ ...ADRESAT, telefon: '12345', imieNazwisko: 'A'.repeat(61) }).braki).toEqual(['telefon (format)', 'imie_nazwisko (za długie)'])
  })
})

describe('nadawcaPP', () => {
  it('dane firmy: adres podzielony na ulicę, budynek i lokal, ten sam numer jako telefon i komórka; nazwa przycinana do 60 znaków bez braku', () => {
    expect(nadawcaPP(NADAWCA)).toEqual({
      adres: { nazwa: 'Firma Testowa', nazwa2: null, ulica: 'Magazynowa', numerDomu: '5', numerLokalu: '2', miejscowosc: 'Testowo', kodPocztowy: '00002', kraj: 'Polska', telefon: '500000000', mobile: '500000000', email: 'magazyn@example.invalid' },
      braki: [],
    })
    const a = nadawcaPP({ ...NADAWCA, name: 'N'.repeat(70), email: null }).adres!
    expect([a.nazwa, a.email]).toEqual(['N'.repeat(60), null])
  })

  it('zapisy adresu: „m.” jako lokal, cyfra w nazwie ulicy, linia bez numeru = brak', () => {
    expect(nadawcaPP({ ...NADAWCA, address: 'Prosta 12A m. 3' }).adres).toMatchObject({ ulica: 'Prosta', numerDomu: '12A', numerLokalu: '3' })
    expect(nadawcaPP({ ...NADAWCA, address: 'Aleja 3 Maja 7' }).adres).toMatchObject({ ulica: 'Aleja 3 Maja', numerDomu: '7', numerLokalu: null })
    expect(nadawcaPP({ ...NADAWCA, address: 'Magazynowa' }).braki).toEqual(['adres (ulica i numer budynku osobno)'])
  })

  it('kraj: pusty i „pl” przechodzą, inny = brak; braki w stałej kolejności', () => {
    expect(nadawcaPP({ ...NADAWCA, countryCode: '' }).braki).toEqual([])
    expect(nadawcaPP({ ...NADAWCA, countryCode: 'pl' }).braki).toEqual([])
    expect(nadawcaPP({ ...NADAWCA, address: 'Magazynowa', postalCode: 'x', countryCode: 'DE', phone: '1' })).toEqual({ adres: null, braki: ['adres (ulica i numer budynku osobno)', 'kod pocztowy', 'kraj', 'telefon'] })
  })
})

describe('zleceniePP: treść addShipment', () => {
  const ADRES = adresatPP(ADRESAT).adres as AdresPP
  const NAD = nadawcaPP(NADAWCA).adres as AdresPP
  const zlec = (p: Partial<PreparedParcel> = {}, o: { reference?: string; dataNadania?: string; potwierdzoneOstrzezenia?: string[] } = {}) =>
    zleceniePP({ ...GOTOWA, ...p }, ADRES, NAD, { reference: REF, dataNadania: '2026-11-10', ...o })

  it('pełna treść: GUID z referencji, numer klienta = 20 znaków referencji bez kresek, masa w gramach, kopie adresów', () => {
    const z = zlec()
    expect(z.guid).toBe(guidZReferencji(REF))
    expect(z.przesylka).toEqual({
      '@xsi:type': 'tns:pocztex2021KurierType',
      '@guid': guidZReferencji(REF),
      '@planowanaDataNadania': '2026-11-10',
      '@numerPrzesylkiKlienta': 'a1b2c3d4e5f657898abc',
      adres: ADRES,
      nadawca: NAD,
      masa: 1500,
      format: 'M',
      ponadgabaryt: false,
      uiszczaOplate: 'NADAWCA',
    })
    expect(z.przesylka['adres']).not.toBe(ADRES)
    expect(zlec({}, { reference: ` ${REF} ` }).przesylka['@numerPrzesylkiKlienta']).toBe('a1b2c3d4e5f657898abc')
  })

  it('ponadgabaryt tylko przy 2XL', () => {
    expect(zlec({ courierCode: '2XL' }).przesylka['ponadgabaryt']).toBe(true)
    for (const f of ['S', 'L', 'XL']) expect(zlec({ courierCode: f }).przesylka['ponadgabaryt'], f).toBe(false)
  })

  it('BLAD blokuje zawsze (także potwierdzony), z kodami w kolejności, przed ostrzeżeniami i referencją', () => {
    expect(() => zlec({ problems: [blad('gabaryt'), ostrz('wymiary_domyslne'), blad('pobranie')] }, { potwierdzoneOstrzezenia: ['gabaryt', 'wymiary_domyslne'], reference: 'krotka' }))
      .toThrowError(/^przesyłka z błędami: gabaryt, pobranie$/)
  })

  it('ostrzeżenie blokuje, dopóki nie jest potwierdzone; INFO nie blokuje', () => {
    const problems = [ostrz('wymiary_domyslne'), ostrz('waga_domyslna'), { kod: 'info', poziom: 'INFO' as const, tekst: 'i' }]
    expect(() => zlec({ problems })).toThrowError(/^niepotwierdzone wartości robocze: wymiary_domyslne, waga_domyslna$/)
    expect(() => zlec({ problems }, { potwierdzoneOstrzezenia: ['wymiary_domyslne'] })).toThrowError(/^niepotwierdzone wartości robocze: waga_domyslna$/)
    expect(zlec({ problems }, { potwierdzoneOstrzezenia: ['wymiary_domyslne', 'waga_domyslna'] }).przesylka['format']).toBe('M')
  })

  it('format spoza S…2XL (brak, małe litery, XXL) = wyjątek', () => {
    for (const f of [null, 's', 'XXL', '']) expect(() => zlec({ courierCode: f }), String(f)).toThrow('brak formatu paczki Pocztex (S…2XL)')
  })

  it('pobranie (także 0 zł) = wyjątek', () => {
    for (const c of [0, 99]) expect(() => zlec({ codAmount: c }), String(c)).toThrow('pobranie nieobsługiwane w module Poczty Polskiej')
  })

  it('data nadania tylko RRRR-MM-DD', () => {
    for (const d of ['10.11.2026', '2026-11-10T08:00', '2026-1-10', '']) expect(() => zlec({}, { dataNadania: d }), d).toThrow('zła data nadania')
  })

  it('masa: zaokrąglenie do grama, 0 g po zaokrągleniu albo brak wagi = wyjątek', () => {
    expect(zlec({ weightKg: 0.001 }).przesylka['masa']).toBe(1)
    expect(zlec({ weightKg: 0.0016 }).przesylka['masa']).toBe(2)
    for (const w of [0, 0.0004, null, -1]) expect(() => zlec({ weightKg: w }), String(w)).toThrow('brak wagi paczki')
  })

  it('za krótka referencja (po sprawdzeniu paczki) = wyjątek GUID', () => {
    expect(() => zlec({}, { reference: '0123456789abcde' })).toThrow('referencja przesyłki za krótka na GUID eNadawcy')
  })
})

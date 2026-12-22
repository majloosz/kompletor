// granice czystych funkcji GLS ADE (lib/wysylka/gls.ts): ustawienie codLimit, parametry przesyłki (waga, punkt,
// pobranie, kolejność problemów), odcisk referencji, odbiorca w polach ADE i treść `adePreparingBox_Insert`. Bez bazy
// i sieci, dane fikcyjne. Testy opisują obecne działanie; adapter na atrapie ADE sprawdza lib/adaptery/gls.test.ts.
import { describe, expect, it } from 'vitest'
import type { PreparedParcel, RecipientAddress, ShipmentInput, ShipmentProblem } from '../adaptery/kontrakt'
import { GLS_KURIER, GLS_PUNKT, LIMIT_POBRANIA_GLS, LIMIT_WAGI_GLS_G, MAX_PACZEK_GLS, odbiorcaGls, odciskGls, ustawieniaGls, WAGA_MIN_GLS_G, wyliczPrzesylkeGls, zlecenieGls, type OdbiorcaGls } from './gls'
import type { NadawcaDpd } from './zlecenie-dpd'

const REF = 'a1b2c3d4-e5f6-5789-8abc-def012345678'
const NOW = new Date('2026-11-09T10:00:00Z')
const U = ustawieniaGls({})
const WEJSCIE: ShipmentInput = { carrier: 'GLS', gabaryt: 'GLS', weightG: 1500, weightComplete: true, paymentState: 'PAID', paymentMethod: 'przelew', totalGross: 99, codAmountUncertain: null, pickupPoint: null }
const COD: ShipmentInput = { ...WEJSCIE, paymentState: 'COD', paymentMethod: 'za pobraniem' }
const ADRES: RecipientAddress = { imieNazwisko: 'Jan Testowy', firma: null, ulica: 'Testowa', numerDomu: '1', numerLokalu: '2', kodPocztowy: '00-001', miasto: 'Testowo', kraj: 'PL', telefon: '600 100 200', email: 'jan@example.invalid' }
const NADAWCA: NadawcaDpd = { name: 'Firma Testowa', fullName: 'Firma Testowa sp. z o.o.', address: 'ul. Magazynowa 5/2', city: 'Testowo', postalCode: '00-002', countryCode: 'PL', phone: '+48 500 000 000', email: 'magazyn@example.invalid' }
const ODB: OdbiorcaGls = { rname1: 'Jan Testowy', rname2: null, rcountry: 'PL', rzipcode: '00001', rcity: 'Testowo', rstreet: 'Testowa 1/2', rphone: '600 100 200', rcontact: 'jan@example.invalid' }
const GOTOWA: PreparedParcel = { courierCode: GLS_KURIER, gabaryt: 'GLS', sideXCm: null, sideYCm: null, sideZCm: null, weightKg: 1.5, codAmount: null, pickupPoint: null, problems: [] }
const problem = (kod: string, poziom: ShipmentProblem['poziom']): ShipmentProblem => ({ kod, poziom, tekst: kod })
const kody = (p: PreparedParcel) => p.problems.map((x) => x.kod)
const zlec = (parcel: Partial<PreparedParcel> = {}, o: Partial<Parameters<typeof zlecenieGls>[3]> = {}, nadawca: NadawcaDpd = NADAWCA) =>
  zlecenieGls({ ...GOTOWA, ...parcel }, ODB, nadawca, { reference: REF, teraz: NOW, ...o })

describe('ustawieniaGls: codLimit', () => {
  it('brak, null i pusty tekst = domyślny limit bez problemu', () => {
    expect(U).toEqual({ sideXCm: null, sideYCm: null, sideZCm: null, weightKg: null, problemy: [], codLimit: LIMIT_POBRANIA_GLS })
    for (const codLimit of [undefined, null, '']) expect(ustawieniaGls({ codLimit })).toMatchObject({ codLimit: 10_000, problemy: [] })
  })

  it('zakres (0, 1 000 000] włącznie z górną granicą, bez wymogu liczby całkowitej; tekst liczbowy z białymi znakami przyjęty', () => {
    for (const [v, n] of [[1_000_000, 1_000_000], [0.01, 0.01], ['500', 500], [' 500 ', 500], ['1e3', 1000]] as const) expect(ustawieniaGls({ codLimit: v })).toMatchObject({ codLimit: n, problemy: [] })
  })

  it('0, ujemny, ponad 1 000 000, NaN, nieskończoność, tekst nieliczbowy i same spacje = domyślny limit i BLAD „ustawienie”', () => {
    for (const codLimit of [0, -1, 1_000_000.01, Number.NaN, Number.POSITIVE_INFINITY, 'abc', '   ', '500 zł']) {
      const u = ustawieniaGls({ codLimit })
      expect(u.codLimit).toBe(LIMIT_POBRANIA_GLS)
      expect(u.problemy).toEqual([expect.objectContaining({ kod: 'ustawienie', poziom: 'BLAD', tekst: expect.stringContaining('codLimit') })])
    }
  })

  it('problemy wymiarów i wagi przed problemem codLimit; wymiary i waga z ustawień przechodzą bez zmian', () => {
    const u = ustawieniaGls({ defaultSideXCm: 0, defaultWeightKg: 'x', codLimit: -5 })
    expect(u.problemy.map((p) => p.tekst.match(/ustawienia (\w+)/)?.[1])).toEqual(['defaultSideXCm', 'defaultWeightKg', 'codLimit'])
    expect(ustawieniaGls({ defaultSideXCm: 10, defaultSideYCm: 20, defaultSideZCm: 30, defaultWeightKg: 2 })).toMatchObject({ sideXCm: 10, sideYCm: 20, sideZCm: 30, weightKg: 2, problemy: [] })
  })
})

describe('wyliczPrzesylkeGls: waga', () => {
  it('minimum 10 g włącznie: 10 g bez problemu, 9 g = waga_zakres', () => {
    expect(WAGA_MIN_GLS_G).toBe(10)
    expect(wyliczPrzesylkeGls({ ...WEJSCIE, weightG: 10 }, U)).toMatchObject({ weightKg: 0.01, problems: [] })
    const p = wyliczPrzesylkeGls({ ...WEJSCIE, weightG: 9 }, U)
    expect(p.problems).toEqual([expect.objectContaining({ kod: 'waga_zakres', poziom: 'BLAD' })])
    expect(p.weightKg).toBe(0.009)
  })

  it('limit 31 500 g włącznie: 31 500 g bez problemu, 31 501 g = waga_limit', () => {
    expect(LIMIT_WAGI_GLS_G).toBe(31_500)
    expect(wyliczPrzesylkeGls({ ...WEJSCIE, weightG: 31_500 }, U)).toMatchObject({ weightKg: 31.5, problems: [] })
    expect(kody(wyliczPrzesylkeGls({ ...WEJSCIE, weightG: 31_501 }, U))).toEqual(['waga_limit'])
  })

  it('waga 0 g przy pełnym składzie = wbudowane 1 kg z ostrzeżeniem; waga domyślna firmy 5 g = INFO i waga_zakres', () => {
    expect(wyliczPrzesylkeGls({ ...WEJSCIE, weightG: 0 }, U)).toMatchObject({ weightKg: 1, problems: [expect.objectContaining({ kod: 'waga_domyslna', poziom: 'OSTRZEZENIE' })] })
    const p = wyliczPrzesylkeGls({ ...WEJSCIE, weightG: null, weightComplete: false }, ustawieniaGls({ defaultWeightKg: 0.005 }))
    expect(p.problems.map((x) => [x.kod, x.poziom])).toEqual([['waga_domyslna', 'INFO'], ['waga_zakres', 'BLAD']])
  })
})

describe('wyliczPrzesylkeGls: punkt GLS', () => {
  it('kod punktu 3 i 20 znaków (litery, cyfry, myślnik, bez względu na wielkość liter) bez problemu; 2 i 21 = punkt_format', () => {
    for (const punkt of ['ABC', 'A'.repeat(20), 'pl-123', 'PL12345']) expect(wyliczPrzesylkeGls({ ...WEJSCIE, pickupPoint: punkt }, U)).toMatchObject({ courierCode: GLS_PUNKT, pickupPoint: punkt, problems: [] })
    for (const punkt of ['AB', 'A'.repeat(21)]) expect(kody(wyliczPrzesylkeGls({ ...WEJSCIE, pickupPoint: punkt }, U))).toEqual(['punkt_format'])
  })

  it('podkreślnik, spacja w środku i litera spoza ASCII = punkt_format, a przesyłka zostaje punktowa z tym kodem', () => {
    for (const punkt of ['PL_123', 'PL 123', 'PŁ123']) {
      const p = wyliczPrzesylkeGls({ ...WEJSCIE, pickupPoint: punkt }, U)
      expect(kody(p)).toEqual(['punkt_format'])
      expect(p).toMatchObject({ courierCode: GLS_PUNKT, pickupPoint: punkt })
    }
  })

  it('białe znaki na brzegach obcięte; same białe znaki i pusty tekst = kurier pod adres bez punktu', () => {
    expect(wyliczPrzesylkeGls({ ...WEJSCIE, pickupPoint: ' \tPL123\n' }, U)).toMatchObject({ courierCode: GLS_PUNKT, pickupPoint: 'PL123', problems: [] })
    for (const pickupPoint of ['', '   ', '\t\n', null]) expect(wyliczPrzesylkeGls({ ...WEJSCIE, pickupPoint }, U)).toMatchObject({ courierCode: GLS_KURIER, pickupPoint: null, problems: [] })
  })
})

describe('wyliczPrzesylkeGls: pobranie i kolejność problemów', () => {
  it('pobranie równe limitowi bez problemu, o 1 grosz więcej = pobranie_limit (domyślny 10 000 zł i codLimit firmy)', () => {
    expect(wyliczPrzesylkeGls({ ...COD, totalGross: 10_000 }, U)).toMatchObject({ codAmount: 10_000, problems: [] })
    expect(kody(wyliczPrzesylkeGls({ ...COD, totalGross: 10_000.01 }, U))).toEqual(['pobranie_limit'])
    const u = ustawieniaGls({ codLimit: '500' })
    expect(wyliczPrzesylkeGls({ ...COD, totalGross: 500 }, u)).toMatchObject({ codAmount: 500, problems: [] })
    expect(kody(wyliczPrzesylkeGls({ ...COD, totalGross: 500.01 }, u))).toEqual(['pobranie_limit'])
  })

  it('limit porównywany z kwotą po zaokrągleniu do grosza (10 000,004 zł = 10 000 zł)', () => {
    expect(wyliczPrzesylkeGls({ ...COD, totalGross: 10_000.004 }, U)).toMatchObject({ codAmount: 10_000, problems: [] })
  })

  it('nieznana kwota (częściowa płatność) = BLAD „pobranie” bez kwoty i bez pobranie_limit', () => {
    const p = wyliczPrzesylkeGls({ ...COD, paymentState: 'PARTIAL', totalGross: 50_000 }, U)
    expect(p.codAmount).toBeNull()
    expect(kody(p)).toEqual(['pobranie'])
  })

  it('waluta pobrania bez względu na wielkość liter i białe znaki: „ pln ” bez problemu, „ eur ” = pobranie_waluta', () => {
    expect(wyliczPrzesylkeGls({ ...COD, totalGross: 120, currency: ' pln ' }, U)).toMatchObject({ codAmount: 120, problems: [] })
    expect(kody(wyliczPrzesylkeGls({ ...COD, totalGross: 120, currency: ' eur ' }, U))).toEqual(['pobranie_waluta'])
  })

  it('kolejność: ustawienie, przewoźnik, punkt, waga, pobranie, limit pobrania; wymiary bez problemu „wymiary_domyslne”', () => {
    const p = wyliczPrzesylkeGls({ ...COD, carrier: 'DPD', pickupPoint: 'X', weightG: 40_000, totalGross: 20_000 }, ustawieniaGls({ codLimit: 'zly' }))
    expect(kody(p)).toEqual(['ustawienie', 'przewoznik', 'punkt_format', 'waga_limit', 'pobranie_limit'])
    expect(p.problems.every((x) => x.poziom === 'BLAD')).toBe(true)
    expect(wyliczPrzesylkeGls(WEJSCIE, ustawieniaGls({ defaultSideXCm: 10, defaultSideYCm: 20, defaultSideZCm: 30 }))).toMatchObject({ sideXCm: 10, sideYCm: 20, sideZCm: 30, gabaryt: 'GLS', problems: [] })
  })
})

describe('odciskGls', () => {
  it('UUID: „KMP” i 22 pierwsze znaki bez kresek, wielkimi literami, razem 25', () => {
    expect(odciskGls(REF)).toBe('KMPA1B2C3D4E5F657898ABCDE')
    expect(odciskGls('X'.repeat(40))).toHaveLength(25)
    expect(odciskGls('0123456789abcdef012345')).toBe('KMP0123456789ABCDEF012345')
  })

  it('16 znaków liter i cyfr wystarcza (odcisk 19 znaków); 15 = wyjątek, kreski i spacje się nie liczą', () => {
    expect(odciskGls('0123456789abcdef')).toBe('KMP0123456789ABCDEF')
    expect(odciskGls(' 0123 4567-89ab cdef ')).toBe('KMP0123456789ABCDEF')
    for (const r of ['0123456789abcde', '0123-4567-89ab-cde', '----------------------', '']) expect(() => odciskGls(r)).toThrow(/za krótka/)
  })

  it('wielkość liter bez znaczenia; litery spoza ASCII pomijane', () => {
    expect(odciskGls(REF.toUpperCase())).toBe(odciskGls(REF))
    expect(() => odciskGls('0123456789abcdeą')).toThrow(/za krótka/)
    expect(odciskGls('ą0123456789abcdef')).toBe('KMP0123456789ABCDEF')
  })
})

describe('odbiorcaGls', () => {
  it('pełny adres: kod bez kreski, numer domu i lokalu po ukośniku', () => {
    expect(odbiorcaGls(ADRES)).toEqual({ odbiorca: ODB, braki: [] })
  })

  it('kraj: brak, pusty, „pl” i „ pl ” = PL; inny kraj = wyłącznie brak „kraj”, nawet przy pozostałych brakach', () => {
    for (const kraj of [null, '', 'pl', ' pl ']) expect(odbiorcaGls({ ...ADRES, kraj }).odbiorca?.rcountry).toBe('PL')
    expect(odbiorcaGls({ ...ADRES, kraj: 'DE', imieNazwisko: null, ulica: null, kodPocztowy: null, miasto: null })).toEqual({ odbiorca: null, braki: ['kraj'] })
  })

  it('braki w stałej kolejności: imieNazwisko, ulica, kodPocztowy, miasto; same białe znaki = brak', () => {
    const pusty: RecipientAddress = { imieNazwisko: null, firma: null, ulica: null, numerDomu: null, numerLokalu: null, kodPocztowy: null, miasto: null, kraj: null, telefon: null, email: null }
    expect(odbiorcaGls(pusty)).toEqual({ odbiorca: null, braki: ['imieNazwisko', 'ulica', 'kodPocztowy', 'miasto'] })
    expect(odbiorcaGls({ ...ADRES, imieNazwisko: '  ', ulica: '\t', miasto: ' \n ' }).braki).toEqual(['imieNazwisko', 'ulica', 'miasto'])
  })

  it('nazwa: osoba przed firmą, firma jako rname2 tylko obok osoby; 40 znaków bez zmian, 41 przycięte; białe znaki zwinięte', () => {
    expect(odbiorcaGls({ ...ADRES, imieNazwisko: null, firma: 'Firma X' }).odbiorca).toMatchObject({ rname1: 'Firma X', rname2: null })
    expect(odbiorcaGls({ ...ADRES, firma: 'Firma X' }).odbiorca).toMatchObject({ rname1: 'Jan Testowy', rname2: 'Firma X' })
    expect(odbiorcaGls({ ...ADRES, imieNazwisko: 'A'.repeat(40) }).odbiorca?.rname1).toBe('A'.repeat(40))
    expect(odbiorcaGls({ ...ADRES, imieNazwisko: 'A'.repeat(41), firma: 'B'.repeat(41) }).odbiorca).toMatchObject({ rname1: 'A'.repeat(40), rname2: 'B'.repeat(40) })
    expect(odbiorcaGls({ ...ADRES, imieNazwisko: ' Jan \t  Testowy\n' }).odbiorca?.rname1).toBe('Jan Testowy')
  })

  it('kod pocztowy: 00-001, 00001 i „00 001” przyjęte; 4 albo 6 cyfr i litera zamiast cyfry = brak', () => {
    for (const kodPocztowy of ['00-001', '00001', '00 001']) expect(odbiorcaGls({ ...ADRES, kodPocztowy }).odbiorca?.rzipcode).toBe('00001')
    for (const kodPocztowy of ['0000', '000001', '00-0O1', '']) expect(odbiorcaGls({ ...ADRES, kodPocztowy }).braki).toEqual(['kodPocztowy'])
  })

  it('ulica z numerem: sam lokal, bez numeru, ulica 45 znaków z „12/3” mieści się w 50; ulica 51 znaków przycięta do 50', () => {
    expect(odbiorcaGls({ ...ADRES, numerDomu: null, numerLokalu: '5' }).odbiorca?.rstreet).toBe('Testowa 5')
    expect(odbiorcaGls({ ...ADRES, numerDomu: '  ', numerLokalu: null }).odbiorca?.rstreet).toBe('Testowa')
    expect(odbiorcaGls({ ...ADRES, ulica: 'U'.repeat(45), numerDomu: '12', numerLokalu: '3' }).odbiorca?.rstreet).toBe(`${'U'.repeat(45)} 12/3`)
    expect(odbiorcaGls({ ...ADRES, ulica: 'U'.repeat(51), numerDomu: null, numerLokalu: null }).odbiorca?.rstreet).toBe('U'.repeat(50))
  })

  it('limity: miasto 30, telefon 20, e-mail 60 znaków (o 1 więcej przycięte); pusty telefon i e-mail = null bez braku', () => {
    const o = odbiorcaGls({ ...ADRES, miasto: 'M'.repeat(31), telefon: '1'.repeat(21), email: 'e'.repeat(61) }).odbiorca!
    expect([o.rcity, o.rphone, o.rcontact]).toEqual(['M'.repeat(30), '1'.repeat(20), 'e'.repeat(60)])
    const r = odbiorcaGls({ ...ADRES, miasto: 'M'.repeat(30), telefon: '   ', email: '' })
    expect(r.braki).toEqual([])
    expect(r.odbiorca).toMatchObject({ rcity: 'M'.repeat(30), rphone: null, rcontact: null })
  })
})

describe('zlecenieGls: blokady', () => {
  it('BLAD blokuje także potwierdzony i przed sprawdzeniem referencji; kody wszystkich błędów w komunikacie', () => {
    const parcel = { problems: [problem('punkt_format', 'BLAD'), problem('waga_limit', 'BLAD')] }
    expect(() => zlec(parcel, { potwierdzoneOstrzezenia: ['punkt_format', 'waga_limit'] })).toThrow('przesyłka ma błędy: punkt_format, waga_limit')
    expect(() => zlec(parcel, { reference: 'krotka' })).toThrow(/błędy/)
  })

  it('INFO nie blokuje; niepotwierdzone ostrzeżenie blokuje przed limitem liczby paczek', () => {
    expect(() => zlec({ problems: [problem('waga_domyslna', 'INFO')] })).not.toThrow()
    expect(() => zlec({ problems: [problem('nieoplacone', 'OSTRZEZENIE')] }, { wagiKg: Array(21).fill(1), potwierdzoneOstrzezenia: ['inne'] })).toThrow('niepotwierdzone ostrzeżenia: nieoplacone')
  })

  it('liczba paczek: 20 przyjęte, 21 = wyjątek; pusta lista wag = waga z przesyłki', () => {
    expect(MAX_PACZEK_GLS).toBe(20)
    expect(zlec({}, { wagiKg: Array(20).fill(1) }).dane).toMatchObject({ quantity: 20, weight: '20.00' })
    expect(() => zlec({}, { wagiKg: Array(21).fill(1) })).toThrow(/najwyżej 20/)
    expect(zlec({}, { wagiKg: [] }).dane).toMatchObject({ quantity: 1, weight: '1.50', parcels: [{ weight: '1.50' }] })
  })

  it('waga każdej paczki od 0,01 do 31,5 kg włącznie; 0,009, 31,501, NaN i brak wagi przesyłki = wyjątek', () => {
    expect(zlec({}, { wagiKg: [0.01, 31.5] }).dane).toMatchObject({ weight: '31.51', parcels: [{ weight: '0.01' }, { weight: '31.50' }] })
    for (const wagiKg of [[0.009], [31.501], [1, Number.NaN], [1, 0]]) expect(() => zlec({}, { wagiKg })).toThrow(/waga każdej paczki/)
    expect(() => zlec({ weightKg: null })).toThrow(/waga każdej paczki/)
  })

  it('pobranie 1 grosz i równe limitowi (domyślnemu i podanemu) przyjęte, z dwoma miejscami po przecinku', () => {
    expect(zlec({ codAmount: 0.01 })).toMatchObject({ dane: { srv_bool: { cod: true, cod_amount: '0.01' } }, kontrolne: { pobranie: 0.01 } })
    expect(zlec({ codAmount: 10_000 }).dane).toMatchObject({ srv_bool: { cod_amount: '10000.00' } })
    expect(zlec({ codAmount: 500 }, { codLimit: 500 }).dane).toMatchObject({ srv_bool: { cod: true, cod_amount: '500.00' } })
    expect(() => zlec({ codAmount: 500.01 }, { codLimit: 500 })).toThrow(/500 zł/)
  })

  it('referencja za krótka sprawdzana po wagach i pobraniu', () => {
    expect(() => zlec({}, { reference: '0123456789abcde' })).toThrow(/za krótka/)
    expect(() => zlec({ codAmount: 0 }, { reference: 'x' })).toThrow(/pobrania/)
  })
})

describe('zlecenieGls: treść', () => {
  it('data nadania to dzień w Warszawie: północ zimą (UTC+1) i latem (UTC+2) co do milisekundy', () => {
    expect(zlec({}, { teraz: new Date('2026-11-09T22:59:59.999Z') }).kontrolne.data).toBe('2026-11-09')
    expect(zlec({}, { teraz: new Date('2026-11-09T23:00:00.000Z') }).kontrolne.data).toBe('2026-11-10')
    expect(zlec({}, { teraz: new Date('2026-06-30T21:59:59.999Z') }).dane.date).toBe('2026-06-30')
    expect(zlec({}, { teraz: new Date('2026-06-30T22:00:00.000Z') }).dane.date).toBe('2026-07-01')
  })

  it('nadawca: nazwa 40, miasto 30, ulica 50 znaków; nazwa2 pusta, gdy pełna nazwa = nazwa; kraj pusty = PL, małe litery podniesione; kod bez kreski', () => {
    const d = zlec({}, {}, { ...NADAWCA, name: 'N'.repeat(41), fullName: 'N'.repeat(41), city: 'C'.repeat(31), address: 'A'.repeat(51), countryCode: '', postalCode: '00-002' }).dane
    expect(d.sendaddr).toEqual({ name1: 'N'.repeat(40), name2: '', country: 'PL', zipcode: '00002', city: 'C'.repeat(30), street: 'A'.repeat(50) })
    expect(zlec({}, {}, { ...NADAWCA, countryCode: 'de' }).dane.sendaddr).toMatchObject({ country: 'DE', name1: 'Firma Testowa', name2: 'Firma Testowa sp. z o.o.' })
  })

  it('punkt tylko przy kodzie GLS_SDS: kod kuriera z kodem punktu nie wysyła srv_sds', () => {
    const p = zlec({ courierCode: GLS_PUNKT, pickupPoint: 'PL12345' })
    expect(p.dane).toMatchObject({ srv_bool: { sds: true }, srv_sds: { id: 'PL12345' } })
    expect(p.kontrolne.punkt).toBe('PL12345')
    const k = zlec({ courierCode: GLS_KURIER, pickupPoint: 'PL12345' })
    expect(k.dane).toMatchObject({ srv_bool: { sds: false } })
    expect(k.dane).not.toHaveProperty('srv_sds')
    expect(k.kontrolne.punkt).toBeNull()
  })

  it('odbiorca w treści bez zmian, odcisk w references i przy każdej paczce, uwagi puste', () => {
    const z = zlec({}, { wagiKg: [1, 2] })
    expect(z.dane).toMatchObject({ ...ODB, references: z.odcisk, notes: '', parcels: [{ reference: z.odcisk }, { reference: z.odcisk }] })
    expect(z.kontrolne).toEqual({ kod: '00001', ulica: 'Testowa 1/2', punkt: null, pobranie: 0, waga: 3, data: '2026-11-09' })
  })
})

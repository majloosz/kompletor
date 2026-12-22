// Granice przygotowania zlecenia DPD (lib/wysylka/zlecenie-dpd.ts): czyste funkcje, bez bazy i sieci. Dane fikcyjne.
// Uzupełnia lib/wysylka/dpd.test.ts (przykłady treści żądania i odbiorcy): tu progi co do znaku, grama i grosza,
// kolejność odmów, przycinanie i białe znaki. Wątpliwe zachowania są opisane w docs/plan-obiegu-zamowien.md (3.1)
// jako obserwacje, bez testów, które by je utrwalały.
import { describe, expect, it } from 'vitest'
import type { PreparedParcel, RecipientAddress, ShipmentProblem } from '../adaptery/kontrakt'
import { BRAK_TELEFONU_ZAGRANICZNEGO } from './telefon'
import { buildPackagesPayload, odbiorcaDpd, parseNadawca, telefonDpd, wagaDoDpd, type NadawcaDpd, type OdbiorcaDpd, type UstawieniaZleceniaDpd } from './zlecenie-dpd'

const PACZKA: PreparedParcel = { courierCode: 'DPD_CLASSIC', gabaryt: 'DPD', sideXCm: 40, sideYCm: 30, sideZCm: 20, weightKg: 2, codAmount: null, pickupPoint: null, problems: [] }
const PUNKT: PreparedParcel = { ...PACZKA, courierCode: 'DPD_PICKUP', pickupPoint: 'PL11033' }
const ODB: OdbiorcaDpd = { nazwa: 'Jan Testowy', firma: null, ulica: 'ul. Testowa', numerDomu: '1', numerLokalu: null, kodPocztowy: '00-001', miasto: 'Testowo', telefon: '600100200', email: 'jan@example.invalid', kraj: 'PL' }
const ODB_DE: OdbiorcaDpd = { ...ODB, kodPocztowy: '10115', miasto: 'Berlin', telefon: null, kraj: 'DE' }
const NADAWCA: NadawcaDpd = { name: 'Firma Testowa', fullName: 'Firma Testowa sp. z o.o.', address: 'ul. Magazynowa 5', city: 'Testowo', postalCode: '00-002', countryCode: 'PL', phone: '500000000', email: 'magazyn@example.invalid' }
const UST: UstawieniaZleceniaDpd = { payerFid: '1495', reference: 'ORD-1/1' }

const ADRES: RecipientAddress = { imieNazwisko: 'Jan Testowy', firma: null, ulica: 'ul. Testowa', numerDomu: '1', numerLokalu: null, kodPocztowy: '00-001', miasto: 'Testowo', kraj: 'PL', telefon: null, email: null }

const problem = (kod: string, poziom: ShipmentProblem['poziom']): ShipmentProblem => ({ kod, poziom, tekst: kod })
const zbuduj = (p: Partial<PreparedParcel> = {}, o: Partial<OdbiorcaDpd> = {}, u: Partial<UstawieniaZleceniaDpd> = {}, n: Partial<NadawcaDpd> = {}) =>
  buildPackagesPayload({ ...PACZKA, ...p }, { ...ODB, ...o }, { ...NADAWCA, ...n }, { ...UST, ...u }) as { generationPolicy: string; packages: Record<string, unknown>[] }
const pkg = (...a: Parameters<typeof zbuduj>) => zbuduj(...a).packages[0]!
const odmowa = (...a: Parameters<typeof zbuduj>): string => {
  try {
    zbuduj(...a)
  } catch (e) {
    return (e as Error).message
  }
  return 'BEZ ODMOWY'
}

describe('buildPackagesPayload: FID płatnika i referencja', () => {
  it('FID od 1 do 10 cyfr przechodzi i idzie jako liczba', () => {
    expect(pkg({}, {}, { payerFid: '1' })['payerFID']).toBe(1)
    expect(pkg({}, {}, { payerFid: '1234567890' })['payerFID']).toBe(1234567890)
  })

  it('FID 11 cyfr, pusty, z białymi znakami, ułamkowy albo ujemny = odmowa', () => {
    for (const payerFid of ['12345678901', '', ' 1495', '1495 ', '14.95', '-1', '1e3', '１４９５']) {
      expect(odmowa({}, {}, { payerFid })).toBe('Zły numer FID płatnika DPD')
    }
  })

  it('referencja 1 i 50 znaków przechodzi bez zmian, 51 i pusta = odmowa', () => {
    expect(pkg({}, {}, { reference: 'R' })['reference']).toBe('R')
    expect(pkg({}, {}, { reference: 'x'.repeat(50) })['reference']).toBe('x'.repeat(50))
    expect(odmowa({}, {}, { reference: 'x'.repeat(51) })).toBe('Referencja przesyłki DPD: od 1 do 50 znaków')
    expect(odmowa({}, {}, { reference: '' })).toBe('Referencja przesyłki DPD: od 1 do 50 znaków')
  })
})

describe('buildPackagesPayload: problemy przesyłki', () => {
  it('BLAD blokuje także potwierdzony', () => {
    expect(odmowa({ problems: [problem('waga_limit', 'BLAD')] }, {}, { potwierdzoneOstrzezenia: ['waga_limit'] })).toBe('Przesyłka nie jest gotowa: waga_limit')
  })

  it('OSTRZEZENIE i INFO przechodzą tylko po potwierdzeniu (host dopisuje kody INFO do potwierdzonych)', () => {
    const problems = [problem('wymiary_domyslne', 'OSTRZEZENIE'), problem('waga_domyslna', 'INFO')]
    expect(odmowa({ problems })).toBe('Przesyłka nie jest gotowa: wymiary_domyslne, waga_domyslna')
    expect(odmowa({ problems }, {}, { potwierdzoneOstrzezenia: ['wymiary_domyslne'] })).toBe('Przesyłka nie jest gotowa: waga_domyslna')
    expect(odmowa({ problems }, {}, { potwierdzoneOstrzezenia: ['wymiary_domyslne', 'waga_domyslna'] })).toBe('BEZ ODMOWY')
  })

  it('kody w komunikacie w kolejności problemów, powtórzony kod powtórzony', () => {
    const problems = [problem('b', 'BLAD'), problem('a', 'OSTRZEZENIE'), problem('b', 'BLAD')]
    expect(odmowa({ problems })).toBe('Przesyłka nie jest gotowa: b, a, b')
  })
})

describe('buildPackagesPayload: kolejność odmów', () => {
  it('problemy przed FID, FID przed referencją, referencja przed wymiarami', () => {
    expect(odmowa({ problems: [problem('x', 'BLAD')] }, {}, { payerFid: 'zly', reference: '' })).toBe('Przesyłka nie jest gotowa: x')
    expect(odmowa({}, {}, { payerFid: 'zly', reference: '' })).toBe('Zły numer FID płatnika DPD')
    expect(odmowa({ weightKg: null }, {}, { reference: '' })).toBe('Referencja przesyłki DPD: od 1 do 50 znaków')
  })

  it('wymiary przed punktem, punkt przed odbiorcą, odbiorca przed adresem', () => {
    expect(odmowa({ ...PUNKT, pickupPoint: null, sideZCm: null }, { nazwa: '' })).toBe('Przesyłka nie jest gotowa: brak wymiarów albo wagi')
    expect(odmowa({ ...PUNKT, pickupPoint: null }, { nazwa: '' })).toBe('Przesyłka nie jest gotowa: punkt')
    expect(odmowa({}, { nazwa: '', ulica: null })).toBe('Przesyłka nie jest gotowa: odbiorca')
  })

  it('adres przed krajem, kraj przed pobraniem za granicą', () => {
    expect(odmowa({}, { ...ODB_DE, kraj: 'CH', miasto: null })).toBe('Przesyłka nie jest gotowa: adres odbiorcy')
    expect(odmowa({ codAmount: 10 }, { ...ODB_DE, kraj: 'CH' })).toBe('Przesyłka nie jest gotowa: DPD za granicę tylko pod adres w Unii Europejskiej')
    expect(odmowa({ codAmount: 10 }, ODB_DE)).toBe('Przesyłka nie jest gotowa: pobranie za granicą wymaga osobnej umowy z DPD')
  })
})

describe('buildPackagesPayload: wymiary, waga, punkt i adres', () => {
  it('każdy brakujący bok albo waga osobno = odmowa', () => {
    for (const brak of ['sideXCm', 'sideYCm', 'sideZCm', 'weightKg'] as const) {
      expect(odmowa({ [brak]: null })).toBe('Przesyłka nie jest gotowa: brak wymiarów albo wagi')
    }
  })

  it('punkt: pusty kod punktu = odmowa; bez adresu odbiorcy przechodzi jako pudoReceiver', () => {
    expect(odmowa({ ...PUNKT, pickupPoint: '' })).toBe('Przesyłka nie jest gotowa: punkt')
    const p = pkg(PUNKT, { ulica: null, kodPocztowy: null, miasto: null, telefon: null, email: null })
    expect(p['receiver']).toBeUndefined()
    expect(p['pudoReceiver']).toEqual({ countryCode: 'PL', name: 'Jan Testowy' })
    expect(p['services']).toEqual([{ code: 'DPD_PICKUP', attributes: [{ code: 'PUDO', value: 'PL11033' }] }])
  })

  it('o punkcie decyduje kod usługi: kurier z wpisanym punktem idzie pod adres, bez usługi DPD_PICKUP', () => {
    const p = pkg({ pickupPoint: 'PL11033' })
    expect(p['pudoReceiver']).toBeUndefined()
    expect(p['receiver']).toMatchObject({ address: 'ul. Testowa 1' })
    expect(p['services']).toBeUndefined()
  })

  it('kurier: brak każdego z pól ulica, kod, miasto osobno = odmowa (także pusty tekst)', () => {
    for (const o of [{ ulica: null }, { kodPocztowy: null }, { miasto: null }, { ulica: '' }, { kodPocztowy: '' }, { miasto: '' }]) {
      expect(odmowa({}, o)).toBe('Przesyłka nie jest gotowa: adres odbiorcy')
    }
  })

  it('adres: numer domu z lokalem po ukośniku, bez numeru domu sama ulica', () => {
    expect(pkg({}, { numerDomu: '12A', numerLokalu: '3' })['receiver']).toMatchObject({ address: 'ul. Testowa 12A/3' })
    expect(pkg({}, { numerDomu: '12A' })['receiver']).toMatchObject({ address: 'ul. Testowa 12A' })
    expect(pkg({}, { ulica: 'ul. Testowa 12A/3', numerDomu: null })['receiver']).toMatchObject({ address: 'ul. Testowa 12A/3' })
  })

  it('waga w treści zaokrąglona w górę do 10 g, boki bez zmian', () => {
    expect(pkg({ weightKg: 0.011, sideXCm: 1, sideYCm: 300, sideZCm: 150 })['parcels']).toEqual([{ weight: 0.02, sizeX: 1, sizeY: 300, sizeZ: 150 }])
  })
})

describe('buildPackagesPayload: kody pocztowe, kraj i kontakt', () => {
  it('kod pocztowy w kraju bez kreski i białych znaków, u nadawcy tak samo', () => {
    expect(pkg({}, { kodPocztowy: ' 00 - 001 ' })['receiver']).toMatchObject({ postalCode: '00001', countryCode: 'PL' })
    expect(pkg({}, {}, {}, { postalCode: ' 61-100 ' })['sender']).toMatchObject({ postalCode: '61100' })
  })

  it('kod pocztowy za granicą wielkimi literami bez spacji i kresek', () => {
    expect(pkg({}, { ...ODB_DE, kraj: 'NL', kodPocztowy: '1234 ab' })['receiver']).toMatchObject({ postalCode: '1234AB', countryCode: 'NL' })
    expect(pkg({}, { ...ODB_DE, kraj: 'CZ', kodPocztowy: '110 00' })['receiver']).toMatchObject({ postalCode: '11000', countryCode: 'CZ' })
  })

  it('pusty kraj odbiorcy = PL (nadanie krajowe, bez przeliczania telefonu)', () => {
    expect(pkg({}, { kraj: '', telefon: '600 100 20' })['receiver']).toMatchObject({ countryCode: 'PL', phone: '600 100 20' })
  })

  it('za granicą: terytorium poza Unią, kraj spoza Unii i punkt = odmowa', () => {
    const unia = 'Przesyłka nie jest gotowa: DPD za granicę tylko pod adres w Unii Europejskiej'
    expect(odmowa({}, { ...ODB_DE, kodPocztowy: '78266' })).toBe(unia)
    expect(odmowa({}, { ...ODB_DE, kodPocztowy: '78265' })).toBe('BEZ ODMOWY')
    expect(odmowa({}, { ...ODB_DE, kraj: 'NO', kodPocztowy: '0150' })).toBe(unia)
    expect(odmowa(PUNKT, ODB_DE)).toBe(unia)
  })

  it('pobranie za granicą odmawia przy każdej kwocie, także 0', () => {
    expect(odmowa({ codAmount: 0 }, ODB_DE)).toBe('Przesyłka nie jest gotowa: pobranie za granicą wymaga osobnej umowy z DPD')
    expect(odmowa({ codAmount: null }, ODB_DE)).toBe('BEZ ODMOWY')
  })

  it('pobranie w kraju: kwota z dwoma miejscami, 1 grosz i 5000 zł', () => {
    expect(pkg({ codAmount: 0.01 })['services']).toEqual([{ code: 'COD', attributes: [{ code: 'AMOUNT', value: '0.01' }, { code: 'CURRENCY', value: 'PLN' }] }])
    expect(pkg({ codAmount: 5000 })['services']).toEqual([{ code: 'COD', attributes: [{ code: 'AMOUNT', value: '5000.00' }, { code: 'CURRENCY', value: 'PLN' }] }])
  })

  it('telefon za granicą: cyfry z prefiksem bez „+”; nieczytelny pomijany w treści', () => {
    expect(pkg({}, { ...ODB_DE, telefon: '+49 151 2345 6789' })['receiver']).toMatchObject({ phone: '4915123456789' })
    const bez = pkg({}, { ...ODB_DE, telefon: '151 2345 6789' })['receiver'] as Record<string, unknown>
    expect('phone' in bez).toBe(false)
  })

  it('brak telefonu i e-maila = brak kluczy; firma jako company u odbiorcy i w punkcie', () => {
    const r = pkg({}, { telefon: null, email: '', firma: 'Firma Odbiorcy' })['receiver']
    expect(r).toEqual({ company: 'Firma Odbiorcy', name: 'Jan Testowy', address: 'ul. Testowa 1', city: 'Testowo', postalCode: '00001', countryCode: 'PL' })
    expect(pkg(PUNKT, { firma: 'Firma Odbiorcy', telefon: null, email: null })['pudoReceiver']).toEqual({ countryCode: 'PL', name: 'Jan Testowy', company: 'Firma Odbiorcy' })
  })

  it('nadawca bez e-maila = brak klucza email', () => {
    const s = pkg({}, {}, {}, { email: null })['sender'] as Record<string, unknown>
    expect('email' in s).toBe(false)
  })
})

describe('wagaDoDpd', () => {
  it('progi co do grama: 1 g i 10 g = 0,01 kg, 11 g = 0,02 kg, 20 g bez zmiany', () => {
    expect(wagaDoDpd(0.001)).toBe(0.01)
    expect(wagaDoDpd(0.01)).toBe(0.01)
    expect(wagaDoDpd(0.011)).toBe(0.02)
    expect(wagaDoDpd(0.02)).toBe(0.02)
  })

  it('ułamek grama poniżej połowy znika przed zaokrągleniem w górę (10,4 g = 0,01 kg)', () => {
    expect(wagaDoDpd(0.0104)).toBe(0.01)
  })

  it('wokół limitów: 1999 g = 2 kg, 31 500 g bez zmiany, 31 501 g = 31,51 kg', () => {
    expect(wagaDoDpd(1.999)).toBe(2)
    expect(wagaDoDpd(31.5)).toBe(31.5)
    expect(wagaDoDpd(31.501)).toBe(31.51)
  })
})

describe('telefonDpd', () => {
  it('w kraju bez zmian, także nieczytelny', () => {
    expect(telefonDpd('600 100 20', 'PL')).toBe('600 100 20')
    expect(telefonDpd('+48 600 100 200', 'PL')).toBe('+48 600 100 200')
  })

  it('null zostaje null', () => {
    expect(telefonDpd(null, 'DE')).toBeNull()
  })

  it('za granicą „+” i „00” dają te same cyfry z prefiksem', () => {
    expect(telefonDpd('+49 151 2345 6789', 'DE')).toBe('4915123456789')
    expect(telefonDpd('0049 151 2345 6789', 'DE')).toBe('4915123456789')
  })

  it('za granicą numer bez prefiksu = null; polski z +48 dokładnie 9 cyfr', () => {
    expect(telefonDpd('151 2345 6789', 'DE')).toBeNull()
    expect(telefonDpd('+48 600 100 200', 'DE')).toBe('48600100200')
    expect(telefonDpd('+48 600 100 20', 'DE')).toBeNull()
    expect(telefonDpd('+48 600 100 2000', 'DE')).toBeNull()
  })
})

describe('odbiorcaDpd', () => {
  it('białe znaki na brzegach przycinane, w środku bez zmian; same białe znaki = brak', () => {
    const r = odbiorcaDpd({ ...ADRES, imieNazwisko: '  Jan  Testowy ', ulica: ' ul.  Testowa ', numerLokalu: '   ', email: ' \t' }, false)
    expect(r.odbiorca).toMatchObject({ nazwa: 'Jan  Testowy', ulica: 'ul.  Testowa', numerLokalu: null, email: null })
  })

  it('nazwa z firmy, gdy imię i nazwisko to same białe znaki', () => {
    expect(odbiorcaDpd({ ...ADRES, imieNazwisko: '   ', firma: ' Firma ' }, false).odbiorca).toMatchObject({ nazwa: 'Firma', firma: 'Firma' })
  })

  it('braki w stałej kolejności: imieNazwisko, ulica, kodPocztowy, miasto', () => {
    expect(odbiorcaDpd({ ...ADRES, imieNazwisko: ' ', ulica: ' ', kodPocztowy: ' ', miasto: ' ' }, false)).toEqual({ odbiorca: null, braki: ['imieNazwisko', 'ulica', 'kodPocztowy', 'miasto'] })
  })

  it('kraj: białe znaki i małe litery normalizowane, brak = PL', () => {
    expect(odbiorcaDpd({ ...ADRES, kraj: ' pl ' }, false).odbiorca).toMatchObject({ kraj: 'PL' })
    expect(odbiorcaDpd({ ...ADRES, kraj: '   ' }, false).odbiorca).toMatchObject({ kraj: 'PL' })
    expect(odbiorcaDpd({ ...ADRES, kraj: ' de ', kodPocztowy: '10115' }, false).odbiorca).toMatchObject({ kraj: 'DE' })
  })

  it('kraj odrzucony zwraca tylko brak „kraj”, przed brakami pól', () => {
    expect(odbiorcaDpd({ ...ADRES, kraj: 'DE', imieNazwisko: null, ulica: null }, true)).toEqual({ odbiorca: null, braki: ['kraj'] })
    expect(odbiorcaDpd({ ...ADRES, kraj: 'CH', imieNazwisko: null }, false)).toEqual({ odbiorca: null, braki: ['kraj'] })
    expect(odbiorcaDpd({ ...ADRES, kraj: 'FI', kodPocztowy: 'AX-22100' }, false)).toEqual({ odbiorca: null, braki: ['kraj'] })
  })

  it('kod pocztowy za granicą: 3 i 11 znaków = brak, 4 i 10 przechodzą; pierwszy znak musi być literą albo cyfrą', () => {
    const kod = (kodPocztowy: string) => odbiorcaDpd({ ...ADRES, kraj: 'NL', kodPocztowy }, false).braki
    const zly = 'kodPocztowy (za granicą od 4 do 10 liter i cyfr)'
    expect(kod('123')).toEqual([zly])
    expect(kod('1234')).toEqual([])
    expect(kod('12345-6789A')).toEqual([])
    expect(kod('12345678901')).toEqual([zly])
    expect(kod('-1234')).toEqual([zly])
    expect(kod('12 34')).toEqual([])
  })

  it('za granicą kolejność braków: nazwa, kod, miasto, telefon', () => {
    expect(odbiorcaDpd({ ...ADRES, kraj: 'DE', imieNazwisko: null, kodPocztowy: '12', miasto: null, telefon: '151 2345 6789' }, false)).toEqual({
      odbiorca: null,
      braki: ['imieNazwisko', 'kodPocztowy (za granicą od 4 do 10 liter i cyfr)', 'miasto', BRAK_TELEFONU_ZAGRANICZNEGO],
    })
  })

  it('za granicą telefon z samych białych znaków albo sam prefiks nie jest brakiem', () => {
    expect(odbiorcaDpd({ ...ADRES, kraj: 'DE', kodPocztowy: '10115', telefon: '   ' }, false).odbiorca).toMatchObject({ telefon: null })
    expect(odbiorcaDpd({ ...ADRES, kraj: 'DE', kodPocztowy: '10115', telefon: '0049' }, false).braki).toEqual([])
  })

  it('punkt w kraju nie sprawdza adresu, tylko nazwę', () => {
    expect(odbiorcaDpd({ ...ADRES, ulica: null, kodPocztowy: null, miasto: null }, true).braki).toEqual([])
    expect(odbiorcaDpd({ ...ADRES, imieNazwisko: null, ulica: null }, true).braki).toEqual(['imieNazwisko'])
  })
})

describe('parseNadawca', () => {
  const PROFIL = { firma: { nazwa: 'Profil  Firmy', adres: { ulica: 'ul. Profilowa 12', kodPocztowy: '61-100', miasto: 'Poznań' }, telefon: '612000000', email: 'biuro@example.invalid' } }

  it('settings puste, null, tablica albo tekst = wszystkie braki w stałej kolejności', () => {
    for (const s of [null, undefined, [], 'x', { nadawca: null }, { nadawca: [] }]) {
      expect(parseNadawca(s as never)).toEqual({ nadawca: null, braki: ['name', 'address', 'city', 'postalCode', 'phone'] })
    }
  })

  it('pole nadawcy z samych białych znaków albo nie tekst = wartość z profilu firmy', () => {
    const n = parseNadawca({ ...PROFIL, nadawca: { name: '   ', phone: 500000000, city: ' Gniezno ' } }).nadawca
    expect(n).toEqual({ name: 'Profil Firmy', fullName: 'Profil Firmy', address: 'ul. Profilowa 12', city: 'Gniezno', postalCode: '61-100', countryCode: 'PL', phone: '612000000', email: 'biuro@example.invalid' })
  })

  it('niepełny adres w profilu nie daje żadnego pola adresu', () => {
    const bezMiasta = { firma: { ...PROFIL.firma, adres: { ulica: 'ul. Profilowa 12', kodPocztowy: '61-100' } } }
    expect(parseNadawca(bezMiasta)).toEqual({ nadawca: null, braki: ['address', 'city', 'postalCode'] })
    expect(parseNadawca({ ...bezMiasta, nadawca: { city: 'Poznań' } }).braki).toEqual(['address', 'postalCode'])
  })

  it('kraj: nadpisanie, potem profil, potem PL; e-mail z samych spacji = e-mail profilu albo null', () => {
    expect(parseNadawca({ ...PROFIL, nadawca: { countryCode: 'DE' } }).nadawca?.countryCode).toBe('DE')
    expect(parseNadawca({ firma: { ...PROFIL.firma, adres: { ...PROFIL.firma.adres, kodKraju: 'CZ' } } }).nadawca?.countryCode).toBe('CZ')
    expect(parseNadawca({ ...PROFIL, nadawca: { email: '  ' } }).nadawca?.email).toBe('biuro@example.invalid')
    expect(parseNadawca({ firma: { nazwa: 'Profil', adres: PROFIL.firma.adres, telefon: '612000000' } }).nadawca?.email).toBeNull()
  })

  it('pełna nazwa przycięta, a bez niej nazwa', () => {
    expect(parseNadawca({ ...PROFIL, nadawca: { name: ' Krótka ', fullName: ' Pełna nazwa ' } }).nadawca).toMatchObject({ name: 'Krótka', fullName: 'Pełna nazwa' })
    expect(parseNadawca({ ...PROFIL, nadawca: { name: ' Krótka ', fullName: '  ' } }).nadawca).toMatchObject({ fullName: 'Krótka' })
  })
})

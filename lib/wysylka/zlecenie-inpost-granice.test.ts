import { describe, expect, it } from 'vitest'
import type { PreparedParcel } from '../adaptery/kontrakt'
import { buildShipmentPayload } from './zlecenie-inpost'

// Fikcyjne dane przygotowanej przesyłki, bez adaptera HTTP i bazy.
const KURIER: PreparedParcel = {
  courierCode: 'inpost_courier_standard', gabaryt: 'INPOST_KURIER',
  sideXCm: 40, sideYCm: 30, sideZCm: 20, weightKg: 1,
  codAmount: null, pickupPoint: null, problems: [],
}
const ALLEGRO: PreparedParcel = { ...KURIER, courierCode: 'inpost_courier_allegro' }
const PACZKOMAT: PreparedParcel = {
  ...KURIER, courierCode: 'inpost_locker_standard', gabaryt: 'INPOST_B', pickupPoint: 'TST001',
}
const ODBIORCA = {
  imieNazwisko: 'Jan Testowy', ulica: 'Testowa', numerDomu: '1', numerLokalu: null,
  kodPocztowy: '00-001', miasto: 'Testowo', telefon: '600100200', email: 'a1+b2@allegromail.pl', kraj: 'PL',
}
const UST = { sendingMethod: 'dispatch_order' }
const NIEGOTOWA = 'Przesyłka nie jest gotowa: '

describe('buildShipmentPayload – granice wymiarów i wagi', () => {
  it.each([null, 0, -1, NaN, Infinity])('odrzuca wagę %s kuriera', (weightKg) => {
    expect(() => buildShipmentPayload({ ...KURIER, weightKg }, ODBIORCA, UST)).toThrow(`${NIEGOTOWA}wymiary`)
  })

  it('przyjmuje dodatnią wagę 1 g i przelicza centymetry na milimetry', () => {
    expect(buildShipmentPayload({ ...KURIER, weightKg: 0.001, sideZCm: 1 }, ODBIORCA, UST)['parcels']).toEqual([
      { dimensions: { length: 400, width: 300, height: 10, unit: 'mm' }, weight: { amount: 0.001, unit: 'kg' } },
    ])
  })

  it.each(['sideXCm', 'sideYCm', 'sideZCm'] as const)('odrzuca zerowy bok %s dodatkowej paczki', (bok) => {
    expect(() => buildShipmentPayload(KURIER, ODBIORCA, {
      ...UST, dodatkowePaczki: [{ ...KURIER, [bok]: 0 }],
    })).toThrow(`${NIEGOTOWA}wymiary`)
  })

  it('paczkomat bez profilu korzysta z szablonu nawet bez wymiarów i wagi', () => {
    const paczka = { ...PACZKOMAT, sideXCm: null, sideYCm: null, sideZCm: null, weightKg: null }
    expect(buildShipmentPayload(paczka, ODBIORCA, UST)['parcels']).toEqual([{ template: 'medium' }])
    expect(() => buildShipmentPayload({ ...paczka, profilPaczkiId: 'karton' }, ODBIORCA, UST)).toThrow(`${NIEGOTOWA}wymiary`)
  })

  it('paczkomat z profilem odrzuca NaN w wymiarach', () => {
    expect(() => buildShipmentPayload({ ...PACZKOMAT, profilPaczkiId: 'karton', sideYCm: NaN }, ODBIORCA, UST)).toThrow(`${NIEGOTOWA}wymiary`)
  })
})

describe('buildShipmentPayload – granice pobrania Allegro', () => {
  it.each([0, -0.01, NaN, 0.99, 5000.01])('odrzuca pobranie %s zł', (codAmount) => {
    expect(() => buildShipmentPayload({ ...ALLEGRO, codAmount }, ODBIORCA, UST)).toThrow(
      `${NIEGOTOWA}Kwota pobrania InPost dla Allegro musi wynosić od 1 do 5000 zł.`,
    )
  })

  it.each([1, 1.01, 4999.99, 5000])('przyjmuje pobranie %s zł', (codAmount) => {
    expect(buildShipmentPayload({ ...ALLEGRO, codAmount }, ODBIORCA, UST)['cod']).toEqual({ amount: codAmount, currency: 'PLN' })
  })
})

describe('buildShipmentPayload – tekst i dane odbiorcy', () => {
  it.each([99, 100, 101])('komentarz o długości %i znaków Unicode', (dlugosc) => {
    const komentarz = '📦'.repeat(dlugosc - 1) + 'Ż'
    expect(buildShipmentPayload(KURIER, ODBIORCA, { ...UST, komentarz })['comments']).toBe(
      dlugosc <= 100 ? komentarz : '📦'.repeat(100),
    )
  })

  it('pomija pusty komentarz, zachowuje białe znaki niepustego', () => {
    expect(buildShipmentPayload(KURIER, ODBIORCA, { ...UST, komentarz: '' })).not.toHaveProperty('comments')
    expect(buildShipmentPayload(KURIER, ODBIORCA, { ...UST, komentarz: ' \t ' })['comments']).toBe(' \t ')
  })

  it('normalizuje białe znaki nazwiska wieloczłonowego i kraju', () => {
    const odbiorca = { ...ODBIORCA, imieNazwisko: ' \tJan\n Nowak  Kowalski\t ', kraj: ' pl \n' }
    expect(buildShipmentPayload(KURIER, odbiorca, UST)['receiver']).toMatchObject({
      first_name: 'Jan', last_name: 'Nowak Kowalski', address: { country_code: 'PL' },
    })
  })

  it('jedno słowo po przycięciu staje się nazwiskiem', () => {
    expect(buildShipmentPayload(KURIER, { ...ODBIORCA, imieNazwisko: '  Testowy ' }, UST)['receiver']).toMatchObject({ first_name: '', last_name: 'Testowy' })
  })

  it.each(['A1+B2@ALLEGROMAIL.COM', 'a1+b2@USER.ALLEGROMAIL.PL'])('zachowuje maskowany e-mail %s', (email) => {
    expect(buildShipmentPayload(ALLEGRO, { ...ODBIORCA, email }, UST)['receiver']).toMatchObject({ email })
  })

  it.each([' a1+b2@allegromail.pl', 'a1+b2@allegromail.pl ', 'a1+@allegromail.pl'])('odrzuca maskowany e-mail %j', (email) => {
    expect(() => buildShipmentPayload(ALLEGRO, { ...ODBIORCA, email }, UST)).toThrow(`${NIEGOTOWA}wymagany pełny maskowany e-mail transakcji Allegro`)
  })
})

describe('buildShipmentPayload – kolejność odmów', () => {
  it('różne usługi mają pierwszeństwo przed problemami i błędnym krajem', () => {
    const paczka: PreparedParcel = { ...KURIER, problems: [{ kod: 'waga', poziom: 'BLAD', tekst: 'Waga' }] }
    expect(() => buildShipmentPayload(paczka, { ...ODBIORCA, kraj: 'DE' }, { ...UST, dodatkowePaczki: [ALLEGRO] })).toThrow(
      `${NIEGOTOWA}paczki mają różne usługi albo punkty odbioru`,
    )
  })

  it('zbiera problemy w kolejności paczek i kodów, z pominięciem potwierdzonych ostrzeżeń', () => {
    const glowna: PreparedParcel = { ...KURIER, problems: [
      { kod: 'robocza', poziom: 'OSTRZEZENIE', tekst: 'Robocza' },
      { kod: 'waga', poziom: 'BLAD', tekst: 'Waga' },
    ] }
    const dodatkowa: PreparedParcel = { ...KURIER, problems: [
      { kod: 'wymiary', poziom: 'OSTRZEZENIE', tekst: 'Wymiary' },
      { kod: 'waga', poziom: 'BLAD', tekst: 'Waga' },
    ] }
    expect(() => buildShipmentPayload(glowna, ODBIORCA, { ...UST, dodatkowePaczki: [dodatkowa] }, ['robocza', 'waga'])).toThrow(
      new Error(`${NIEGOTOWA}waga, wymiary, waga`),
    )
  })

  it('kraj jest sprawdzany przed telefonem, telefon przed kodem usługi', () => {
    const paczka = { ...KURIER, courierCode: 'INPOST_COURIER_STANDARD' }
    expect(() => buildShipmentPayload(paczka, { ...ODBIORCA, kraj: 'DE', telefon: '' }, UST)).toThrow(`${NIEGOTOWA}kraj`)
    expect(() => buildShipmentPayload(paczka, { ...ODBIORCA, telefon: '' }, UST)).toThrow(`${NIEGOTOWA}telefon`)
    expect(() => buildShipmentPayload(paczka, ODBIORCA, UST)).toThrow(`${NIEGOTOWA}nieznana usługa ShipX`)
  })

  it('przy przekroczeniu wagi i wymiarów Allegro zwraca pierwszy problem (waga)', () => {
    expect(() => buildShipmentPayload({ ...ALLEGRO, weightKg: 30.001, sideXCm: 81 }, ODBIORCA, UST)).toThrow(
      `${NIEGOTOWA}Paczka waży 30.001 kg, limit to 30 kg.`,
    )
  })
})

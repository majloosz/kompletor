// Granice harmonogramu odbiorów przewoźników (lib/pakowanie/harmonogram.ts), bez bazy. Uzupełnia podstawowe przypadki
// z pakowanie.test.ts i termin-kolejki.test.ts. Daty w Warszawie: czas zimowy (UTC+1) od 25.10.2026, letni (UTC+2)
// od 29.03.2026. 27.10.2026 to wtorek, 21.12.2026 poniedziałek, 24.12.2026 (Wigilia, wolna od 2025) czwartek.
import { describe, expect, it } from 'vitest'
import {
  canPromiseToday,
  countdownText,
  dayLabel,
  formatHm,
  isoWeekday,
  isPickupDay,
  lastArrival,
  lastPickupBy,
  minutesUntil,
  nextPickup,
  parseHm,
  validateSchedule,
  warsawMinute,
  type PickupArrivalT,
  type PickupScheduleT,
} from './harmonogram'

const DPD: PickupScheduleT = { carrier: 'DPD', weekdays: [1, 2, 3, 4, 5], pickupMinute: 13 * 60, promiseUntilMinute: 12 * 60, active: true }
const at = (iso: string) => new Date(iso)
const przyjazd = (carrier: PickupArrivalT['carrier'], pickupDay: string, iso: string): PickupArrivalT => ({ carrier, pickupDay, arrivedAt: at(iso), actorName: 'Magazyn testowy' })

describe('granice zapisu godziny odbioru', () => {
  it('parseHm: od 00:00 do 23:59, spacje na brzegach przycięte', () => {
    expect(parseHm('00:00')).toBe(0)
    expect(parseHm('0:00')).toBe(0)
    expect(parseHm('23:59')).toBe(1439)
    expect(parseHm('20:00')).toBe(1200)
    expect(parseHm(' 13:00 ')).toBe(780)
  })

  it('parseHm: godzina 24 i wyżej, minuta 60, brak dwukropka, sekundy i trzy cyfry godziny dają null', () => {
    expect(parseHm('24:00')).toBeNull()
    expect(parseHm('29:00')).toBeNull()
    expect(parseHm('23:60')).toBeNull()
    expect(parseHm('9:5')).toBeNull()
    expect(parseHm('013:00')).toBeNull()
    expect(parseHm('1300')).toBeNull()
    expect(parseHm('13:00:00')).toBeNull()
    expect(parseHm('')).toBeNull()
  })

  it('formatHm: zera wiodące, pełna godzina i ostatnia minuta doby; każda minuta doby wraca przez parseHm bez zmian', () => {
    expect(formatHm(0)).toBe('00:00')
    expect(formatHm(60)).toBe('01:00')
    expect(formatHm(1439)).toBe('23:59')
    for (let m = 0; m < 1440; m++) expect(parseHm(formatHm(m))).toBe(m)
  })
})

describe('granice walidacji harmonogramu', () => {
  it('godziny 0 i 1439 są poprawne, „wyślemy dziś do” może być równe godzinie odbioru', () => {
    expect(() => validateSchedule({ ...DPD, pickupMinute: 0, promiseUntilMinute: 0 })).not.toThrow()
    expect(() => validateSchedule({ ...DPD, pickupMinute: 1439, promiseUntilMinute: 1439 })).not.toThrow()
    expect(() => validateSchedule({ ...DPD, promiseUntilMinute: DPD.pickupMinute })).not.toThrow()
  })

  it('godzina ujemna, 1440, ułamkowa i NaN odrzucone z nazwą pola', () => {
    expect(() => validateSchedule({ ...DPD, pickupMinute: -1 })).toThrow('Zła godzina odbioru: -1')
    expect(() => validateSchedule({ ...DPD, pickupMinute: 780.5 })).toThrow('Zła godzina odbioru: 780.5')
    expect(() => validateSchedule({ ...DPD, pickupMinute: Number.NaN })).toThrow('Zła godzina odbioru: NaN')
    expect(() => validateSchedule({ ...DPD, pickupMinute: 1439, promiseUntilMinute: 1440 })).toThrow(/wyślemy dziś do.*1440/)
    expect(() => validateSchedule({ ...DPD, promiseUntilMinute: -1 })).toThrow(/wyślemy dziś do.*-1/)
  })

  it('dni tygodnia: 1 i 7 poprawne, 0, 8 i ułamek odrzucone, powtórzenie odrzucone', () => {
    expect(() => validateSchedule({ ...DPD, weekdays: [1, 7] })).not.toThrow()
    expect(() => validateSchedule({ ...DPD, weekdays: [0] })).toThrow('Dni tygodnia tylko 1')
    expect(() => validateSchedule({ ...DPD, weekdays: [8] })).toThrow('Dni tygodnia tylko 1')
    expect(() => validateSchedule({ ...DPD, weekdays: [1.5] })).toThrow('Dni tygodnia tylko 1')
    expect(() => validateSchedule({ ...DPD, weekdays: [7, 1, 7] })).toThrow('Powtórzony dzień tygodnia')
  })

  it('nieaktywny harmonogram też nie może mieć „wyślemy dziś do” po odbiorze ani przewoźnika BRAK', () => {
    expect(() => validateSchedule({ ...DPD, active: false, promiseUntilMinute: DPD.pickupMinute + 1 })).toThrow('nie może być później niż odbiór')
    expect(() => validateSchedule({ ...DPD, active: false, carrier: 'BRAK' })).toThrow('nie istnieje')
  })
})

describe('granice dni odbioru', () => {
  it('isoWeekday: poniedziałek 1, sobota 6, niedziela 7, także po przełomie roku', () => {
    expect(isoWeekday('2026-12-21')).toBe(1)
    expect(isoWeekday('2026-12-26')).toBe(6)
    expect(isoWeekday('2026-12-27')).toBe(7)
    expect(isoWeekday('2027-01-01')).toBe(5)
  })

  it('święta ruchome i stałe zamykają dzień roboczy: Wigilia, Poniedziałek Wielkanocny, Boże Ciało, Nowy Rok', () => {
    expect(isPickupDay(DPD, '2026-12-23')).toBe(true)
    expect(isPickupDay(DPD, '2026-12-24')).toBe(false)
    expect(isPickupDay(DPD, '2026-04-06')).toBe(false)
    expect(isPickupDay(DPD, '2026-06-04')).toBe(false)
    expect(isPickupDay(DPD, '2027-01-01')).toBe(false)
  })

  it('odbiór w niedzielę: zwykła niedziela tak, Wielkanoc i Zielone Świątki nie', () => {
    const niedziela = { ...DPD, weekdays: [7] }
    expect(isPickupDay(niedziela, '2026-12-27')).toBe(true)
    expect(isPickupDay(niedziela, '2026-04-05')).toBe(false)
    expect(isPickupDay(niedziela, '2026-05-24')).toBe(false)
  })
})

describe('granice najbliższego odbioru', () => {
  it('lastArrival: brak przyjazdów daje null, inny przewoźnik pomijany, wygrywa najpóźniejszy niezależnie od kolejności, remis zostawia pierwszy', () => {
    expect(lastArrival([], 'DPD')).toBeNull()
    expect(lastArrival([przyjazd('ALLEGRO', '2026-10-27', '2026-10-27T12:00:00Z')], 'DPD')).toBeNull()
    const wczesny = przyjazd('DPD', '2026-10-26', '2026-10-26T12:00:00Z')
    const pozny = przyjazd('DPD', '2026-10-27', '2026-10-27T12:00:00Z')
    expect(lastArrival([pozny, wczesny], 'DPD')).toBe(pozny)
    expect(lastArrival([wczesny, pozny], 'DPD')).toBe(pozny)
    const remis = { ...pozny, actorName: 'Drugi magazynier' }
    expect(lastArrival([pozny, remis], 'DPD')).toBe(pozny)
  })

  it('spóźniony kurier: odbiór zostaje dzisiejszy do 23:59:59.999 w Warszawie, od północy przechodzi na następny dzień (zima i lato)', () => {
    expect(nextPickup(DPD, [], at('2026-10-27T22:59:59.999Z'))!.day).toBe('2026-10-27')
    expect(nextPickup(DPD, [], at('2026-10-27T23:00:00.000Z'))!.day).toBe('2026-10-28')
    expect(nextPickup(DPD, [], at('2026-06-02T21:59:59.999Z'))!.day).toBe('2026-06-02')
    expect(nextPickup(DPD, [], at('2026-06-02T22:00:00.000Z'))!.day).toBe('2026-06-03')
  })

  it('po „Przyjechał” przed świętami: z 23.12 na 28.12, z 31.12 na 4.01 następnego roku', () => {
    expect(nextPickup(DPD, [przyjazd('DPD', '2026-12-23', '2026-12-23T12:10:00Z')], at('2026-12-23T12:30:00Z'))!.day).toBe('2026-12-28')
    const n = nextPickup(DPD, [przyjazd('DPD', '2026-12-31', '2026-12-31T12:10:00Z')], at('2026-12-31T12:30:00Z'))!
    expect(n.day).toBe('2027-01-04')
    expect(n.at.toISOString()).toBe('2027-01-04T12:00:00.000Z')
  })

  it('odbiór w dniu zmiany czasu na zimowy: 13:00 w niedzielę 25.10 to 12:00 UTC, „wyślemy dziś do” 11:00 UTC', () => {
    const n = nextPickup({ ...DPD, weekdays: [7] }, [], at('2026-10-25T00:30:00Z'))!
    expect(n.day).toBe('2026-10-25')
    expect(n.at.toISOString()).toBe('2026-10-25T12:00:00.000Z')
    expect(n.promiseUntil.toISOString()).toBe('2026-10-25T11:00:00.000Z')
  })

  it('aktywny harmonogram bez dni nie znajduje odbioru w 21 dniach (null); zamknięty dzień w przyszłości też jest pomijany', () => {
    expect(nextPickup({ ...DPD, weekdays: [] }, [], at('2026-10-27T10:00:00Z'))).toBeNull()
    const zamknieteDwa = [przyjazd('DPD', '2026-10-27', '2026-10-27T12:00:00Z'), przyjazd('DPD', '2026-10-28', '2026-10-27T12:00:00Z')]
    expect(nextPickup(DPD, zamknieteDwa, at('2026-10-27T12:30:00Z'))!.day).toBe('2026-10-29')
  })

  it('lastPickupBy: odbiór dokładnie teraz się liczy, 1 ms później nie (wcześniejszych dni nie bierze), termin przed dziś daje null', () => {
    const odbiorDzis = at('2026-10-27T12:00:00Z')
    const termin = at('2026-10-27T15:00:00Z')
    expect(lastPickupBy(DPD, [], odbiorDzis, termin)).toEqual(odbiorDzis)
    expect(lastPickupBy(DPD, [], at('2026-10-27T12:00:00.001Z'), termin)).toBeNull()
    expect(lastPickupBy(DPD, [], at('2026-10-27T08:00:00Z'), at('2026-10-26T15:00:00Z'))).toBeNull()
  })
})

describe('granice obietnicy „wyślemy dziś”', () => {
  it('do 1 ms przed godziną obietnicy tak, dokładnie o niej nie', () => {
    // 12:00 CET = 11:00 UTC
    expect(canPromiseToday(DPD, [], at('2026-10-27T10:59:59.999Z'))).toBe(true)
    expect(canPromiseToday(DPD, [], at('2026-10-27T11:00:00.000Z'))).toBe(false)
  })

  it('obietnica równa godzinie odbioru działa do 1 ms przed odbiorem; obietnica 00:00 nigdy', () => {
    const rowna = { ...DPD, promiseUntilMinute: DPD.pickupMinute }
    expect(canPromiseToday(rowna, [], at('2026-10-27T11:59:59.999Z'))).toBe(true)
    expect(canPromiseToday(rowna, [], at('2026-10-27T12:00:00.000Z'))).toBe(false)
    expect(canPromiseToday({ ...DPD, promiseUntilMinute: 0 }, [], at('2026-10-26T23:00:00.000Z'))).toBe(false)
  })

  it('bez harmonogramu, w Wigilię i po „Przyjechał” dziś (odbiór jutro) nie obiecuje', () => {
    expect(canPromiseToday(null, [], at('2026-10-27T08:00:00Z'))).toBe(false)
    expect(canPromiseToday(undefined, [], at('2026-10-27T08:00:00Z'))).toBe(false)
    expect(canPromiseToday(DPD, [], at('2026-12-24T08:00:00Z'))).toBe(false)
    expect(canPromiseToday(DPD, [przyjazd('DPD', '2026-10-27', '2026-10-27T08:00:00Z')], at('2026-10-27T08:30:00Z'))).toBe(false)
  })
})

describe('granice odliczania i opisów', () => {
  it('minutesUntil zaokrągla w dół: 59 999 ms to 0, 60 000 ms to 1, 1 ms po czasie to -1, minuta i 1 ms po czasie to -2', () => {
    const odbior = at('2026-10-27T12:00:00Z')
    expect(minutesUntil(odbior, at('2026-10-27T11:59:00.001Z'))).toBe(0)
    expect(minutesUntil(odbior, at('2026-10-27T11:59:00.000Z'))).toBe(1)
    expect(minutesUntil(odbior, odbior)).toBe(0)
    expect(minutesUntil(odbior, at('2026-10-27T12:00:00.001Z'))).toBe(-1)
    expect(minutesUntil(odbior, at('2026-10-27T12:01:00.000Z'))).toBe(-1)
    expect(minutesUntil(odbior, at('2026-10-27T12:01:00.001Z'))).toBe(-2)
  })

  it('countdownText: 59 i 60 minut, pełna doba bez dni, „po czasie” przy -1, -60 i -61', () => {
    expect(countdownText(59)).toBe('do odjazdu 0:59')
    expect(countdownText(60)).toBe('do odjazdu 1:00')
    expect(countdownText(1440)).toBe('do odjazdu 24:00')
    expect(countdownText(-1)).toBe('po czasie 0:01')
    expect(countdownText(-60)).toBe('po czasie 1:00')
    expect(countdownText(-61)).toBe('po czasie 1:01')
  })

  it('dayLabel: 6 dni naprzód to dzień tygodnia (także niedz.), 7 dni i wczoraj to data; minuta 0 to 00:00, null bez godziny', () => {
    const pon = at('2026-12-21T10:00:00Z')
    expect(dayLabel('2026-12-21', null, pon)).toBe('dziś')
    expect(dayLabel('2026-12-21', 0, pon)).toBe('dziś 00:00')
    expect(dayLabel('2026-12-23', 780, pon)).toBe('śr. 13:00')
    expect(dayLabel('2026-12-27', 780, pon)).toBe('niedz. 13:00')
    expect(dayLabel('2026-12-28', 780, pon)).toBe('28.12 13:00')
    expect(dayLabel('2026-12-20', 780, pon)).toBe('20.12 13:00')
  })

  it('dayLabel liczy „dziś” i „jutro” w Warszawie, także na przełomie roku', () => {
    // 31.12 23:30 CET → 1.01 to jutro; 1.01 00:30 CET → 1.01 to dziś
    expect(dayLabel('2027-01-01', 780, at('2026-12-31T22:30:00Z'))).toBe('jutro 13:00')
    expect(dayLabel('2027-01-01', 780, at('2026-12-31T23:30:00Z'))).toBe('dziś 13:00')
    expect(dayLabel('2027-01-05', 780, at('2026-12-31T22:30:00Z'))).toBe('wt. 13:00')
  })

  it('warsawMinute: 23:59 i północ w zimie i w lecie; przy cofnięciu zegara 02:30 występuje dwa razy', () => {
    expect(warsawMinute(at('2026-10-27T22:59:59.999Z'))).toBe(1439)
    expect(warsawMinute(at('2026-10-27T23:00:00.000Z'))).toBe(0)
    expect(warsawMinute(at('2026-06-02T21:59:00Z'))).toBe(1439)
    expect(warsawMinute(at('2026-06-02T22:00:00Z'))).toBe(0)
    expect(warsawMinute(at('2026-10-25T00:30:00Z'))).toBe(150)
    expect(warsawMinute(at('2026-10-25T01:30:00Z'))).toBe(150)
  })
})

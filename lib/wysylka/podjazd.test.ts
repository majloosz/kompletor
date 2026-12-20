// Termin podjazdu kuriera: propozycja z harmonogramu odbiorów firmy i wybór dnia oraz okna dla przewoźnika.
import { describe, expect, it } from 'vitest'
import { fromWarsaw } from '../rdzen/kalendarz'
import type { PickupArrivalT, PickupScheduleT } from '../pakowanie/harmonogram'
import { dzisDzienOdbioru, OKNO_PODJAZDU_MIN, parseOknoPodjazdu, parseTerminyPodjazdu, propozycjaPodjazdu, wybierzPodjazd } from './podjazd'

// pt. 20.11.2026, pon. 23.11.2026
const o = (day: string, hm: string) => fromWarsaw(day, (Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))) * 60_000)
const DPD: PickupScheduleT = { carrier: 'DPD', weekdays: [1, 2, 3, 4, 5], pickupMinute: 13 * 60, promiseUntilMinute: 12 * 60, active: true }

describe('dziś jeszcze może przyjechać kurier (dzisDzienOdbioru)', () => {
  it('dzień odbioru bez „Przyjechał” = tak, także po godzinie „wyślemy dziś do”; po „Przyjechał” albo w dzień bez odbiorów = nie', () => {
    expect(dzisDzienOdbioru(DPD, [], o('2026-11-23', '09:00'))).toBe(true)
    expect(dzisDzienOdbioru(DPD, [], o('2026-11-23', '15:00'))).toBe(true)
    const a: PickupArrivalT[] = [{ carrier: 'DPD', pickupDay: '2026-11-23', arrivedAt: o('2026-11-23', '10:00'), actorName: 'x' }]
    expect(dzisDzienOdbioru(DPD, a, o('2026-11-23', '10:30'))).toBe(false)
    expect(dzisDzienOdbioru(DPD, [{ ...a[0]!, carrier: 'PACZKOMATY' }], o('2026-11-23', '10:30'))).toBe(true)
    expect(dzisDzienOdbioru(DPD, [], o('2026-11-21', '09:00'))).toBe(false)
    expect(dzisDzienOdbioru({ ...DPD, weekdays: [2, 4] }, [], o('2026-11-23', '09:00'))).toBe(false)
    expect(dzisDzienOdbioru(null, [], o('2026-11-21', '09:00'))).toBe(true)
    expect(dzisDzienOdbioru({ ...DPD, active: false }, [], o('2026-11-21', '09:00'))).toBe(true)
  })
})

describe('propozycja podjazdu z harmonogramu', () => {
  it('przed godziną „wyślemy dziś do”: dziś, okno od godziny odbioru przez 2 godziny', () => {
    const p = propozycjaPodjazdu(DPD, [], o('2026-11-20', '09:30'))
    expect(p).toMatchObject({ odMin: 13 * 60, doMin: 15 * 60 })
    expect(p!.dni.slice(0, 3)).toEqual(['2026-11-20', '2026-11-23', '2026-11-24'])
    expect(OKNO_PODJAZDU_MIN).toBe(120)
  })

  it('po godzinie granicznej: następny dzień odbioru z harmonogramu (piątek → poniedziałek)', () => {
    expect(propozycjaPodjazdu(DPD, [], o('2026-11-20', '12:00'))!.dni[0]).toBe('2026-11-23')
    expect(propozycjaPodjazdu(DPD, [], o('2026-11-21', '08:00'))!.dni[0]).toBe('2026-11-23')
  })

  it('„Przyjechał” dziś zamyka dzisiejszy odbiór: podjazd na następny dzień', () => {
    const a: PickupArrivalT[] = [{ carrier: 'DPD', pickupDay: '2026-11-23', arrivedAt: o('2026-11-23', '10:00'), actorName: 'x' }]
    expect(propozycjaPodjazdu(DPD, a, o('2026-11-23', '10:30'))!.dni[0]).toBe('2026-11-24')
    // przyjazd innego przewoźnika niczego nie zamyka
    expect(propozycjaPodjazdu(DPD, [{ ...a[0]!, carrier: 'PACZKOMATY' }], o('2026-11-23', '10:30'))!.dni[0]).toBe('2026-11-23')
  })

  it('święto pomijane; brak albo wyłączony harmonogram = null', () => {
    // 11.11.2026 (śr.) Święto Niepodległości
    expect(propozycjaPodjazdu(DPD, [], o('2026-11-10', '13:00'))!.dni[0]).toBe('2026-11-12')
    expect(propozycjaPodjazdu(null, [], o('2026-11-20', '09:00'))).toBeNull()
    expect(propozycjaPodjazdu({ ...DPD, active: false }, [], o('2026-11-20', '09:00'))).toBeNull()
  })

  it('odbiór późnym wieczorem: okno kończy się najpóźniej 23:45, minuty co kwadrans', () => {
    const p = propozycjaPodjazdu({ ...DPD, pickupMinute: 22 * 60 + 50, promiseUntilMinute: 20 * 60 }, [], o('2026-11-20', '09:00'))
    expect(p).toMatchObject({ odMin: 22 * 60 + 45, doMin: 23 * 60 + 45 })
  })
})

describe('okno z ustawienia konta i terminy przewoźnika', () => {
  it('okno „HH:MM-HH:MM”; złe albo odwrócone = null', () => {
    expect(parseOknoPodjazdu('10:00-15:30')).toEqual({ odMin: 600, doMin: 930 })
    expect(parseOknoPodjazdu(' 9:00 - 14:00 ')).toEqual({ odMin: 540, doMin: 840 })
    for (const z of ['', '15:00-10:00', '10:00', 'x', null, 5]) expect(parseOknoPodjazdu(z)).toBeNull()
  })

  it('terminy z odpowiedzi przewoźnika: daty RRRR-MM-DD i godziny domyślne', () => {
    expect(parseTerminyPodjazdu({ success: true, data: { dates: { '2026-11-23': 'pon.', '2026-11-24': 'wt.', zle: 'x' }, start_default_hour: 8, end_default_hour: 16 } })).toEqual({ daty: ['2026-11-23', '2026-11-24'], odGodz: 8, doGodz: 16 })
    expect(parseTerminyPodjazdu({ success: true, data: { dates: [] } })).toBeNull()
    expect(parseTerminyPodjazdu({ success: false })).toBeNull()
  })
})

describe('wybór podjazdu', () => {
  const prop = { dni: ['2026-11-23', '2026-11-24', '2026-11-25'], odMin: 780, doMin: 900 }
  it('okno stałe (DPD): dziś idzie cały przedział bez przycinania; za mało czasu = następny dzień', () => {
    const dni = { ...prop, dni: ['2026-11-23', '2026-11-24'] }
    const stale = { odMin: 9 * 60, doMin: 17 * 60 }
    expect(wybierzPodjazd(dni, stale, null, o('2026-11-23', '09:55'), true).podjazd).toEqual({ data: '2026-11-23', odMin: 540, doMin: 1020 })
    expect(wybierzPodjazd(dni, stale, null, o('2026-11-23', '16:30'), true).podjazd).toEqual({ data: '2026-11-24', odMin: 540, doMin: 1020 })
    expect(wybierzPodjazd({ ...prop, dni: ['2026-11-24'] }, stale, null, o('2026-11-23', '11:53'), true).podjazd).toEqual({ data: '2026-11-24', odMin: 540, doMin: 1020 })
    // bez znacznika zachowanie jak dotąd: początek przycięty do bieżącej godziny
    expect(wybierzPodjazd(dni, stale, null, o('2026-11-23', '09:55')).podjazd).toEqual({ data: '2026-11-23', odMin: 600, doMin: 1020 })
  })

  it('bez terminów przewoźnika: pierwszy dzień z harmonogramu', () => {
    expect(wybierzPodjazd(prop, null, null, o('2026-11-20', '15:00'))).toEqual({ podjazd: { data: '2026-11-23', odMin: 780, doMin: 900 }, uwaga: null })
  })

  it('terminy przewoźnika: pierwszy dzień harmonogramu, który przewoźnik przyjmuje; okno z ustawienia konta wygrywa', () => {
    const api = { daty: ['2026-11-24', '2026-11-25'], odGodz: 8, doGodz: 16 }
    expect(wybierzPodjazd(prop, { odMin: 600, doMin: 840 }, api, o('2026-11-20', '15:00')).podjazd).toEqual({ data: '2026-11-24', odMin: 600, doMin: 840 })
  })

  it('żaden dzień harmonogramu nie pasuje: najbliższy termin przewoźnika po pierwszym dniu harmonogramu, z uwagą', () => {
    const w = wybierzPodjazd({ ...prop, dni: ['2026-11-23'] }, null, { daty: ['2026-11-20', '2026-11-26'], odGodz: 8, doGodz: 16 }, o('2026-11-20', '15:00'))
    expect(w.podjazd).toEqual({ data: '2026-11-26', odMin: 780, doMin: 900 })
    expect(w.uwaga).toMatch(/26\.11/)
  })

  it('bez harmonogramu: terminy i godziny domyślne przewoźnika; dziś tylko, gdy zostało co najmniej godzinę okna', () => {
    const api = { daty: ['2026-11-20', '2026-11-23'], odGodz: 8, doGodz: 16 }
    expect(wybierzPodjazd(null, null, api, o('2026-11-20', '09:10')).podjazd).toEqual({ data: '2026-11-20', odMin: 9 * 60 + 15, doMin: 16 * 60 })
    expect(wybierzPodjazd(null, null, api, o('2026-11-20', '15:10')).podjazd).toEqual({ data: '2026-11-23', odMin: 8 * 60, doMin: 16 * 60 })
  })

  it('nic do wyboru: bez podjazdu z uwagą dla magazynu', () => {
    const w = wybierzPodjazd(null, null, null, o('2026-11-20', '09:00'))
    expect(w.podjazd).toBeNull()
    expect(w.uwaga).toMatch(/harmonogram/)
  })
})

describe('granice okna podjazdu', () => {
  const prop = { dni: ['2026-11-23', '2026-11-24'], odMin: 780, doMin: 900 }

  it.each([
    ['13:59', '2026-11-23', 840],
    ['14:00', '2026-11-23', 840],
    ['14:01', '2026-11-24', 780],
  ] as const)('okno ruchome o %s: minimum 60 minut po zaokrągleniu początku', (hm, data, odMin) => {
    expect(wybierzPodjazd(prop, null, null, o('2026-11-23', hm))).toEqual({
      podjazd: { data, odMin, doMin: 900 }, uwaga: null,
    })
  })

  it.each([
    ['13:59', '2026-11-23'],
    ['14:00', '2026-11-23'],
    ['14:01', '2026-11-24'],
  ] as const)('okno stałe o %s: minimum 60 minut bez przesuwania początku', (hm, data) => {
    expect(wybierzPodjazd(prop, { odMin: 780, doMin: 900 }, null, o('2026-11-23', hm), true)).toEqual({
      podjazd: { data, odMin: 780, doMin: 900 }, uwaga: null,
    })
  })

  it('ruchome okno o końcu poza kwadransem odpada mimo 60 minut przed zaokrągleniem', () => {
    const okno = { odMin: 780, doMin: 901 }
    const teraz = o('2026-11-23', '14:01')
    expect(wybierzPodjazd(prop, okno, null, teraz).podjazd).toEqual({ data: '2026-11-24', ...okno })
    expect(wybierzPodjazd(prop, okno, null, teraz, true).podjazd).toEqual({ data: '2026-11-23', ...okno })
  })

  it('brak przyszłego zgodnego terminu: nie wybiera daty sprzed harmonogramu ani dzisiejszego za krótkiego okna', () => {
    const api = { daty: ['2026-11-22', '2026-11-23'], odGodz: 8, doGodz: 17 }
    expect(wybierzPodjazd(prop, null, api, o('2026-11-23', '14:01'))).toEqual({
      podjazd: null,
      uwaga: 'Przewoźnik nie podał terminu podjazdu zgodnego z harmonogramem firmy: przesyłka bez daty podjazdu, sprawdź podjazd w panelu przewoźnika.',
    })
  })

  it('okno krótsze od 60 minut odpada dziś, ale przechodzi na następny dzień', () => {
    const okno = { odMin: 780, doMin: 839 }
    expect(wybierzPodjazd(prop, okno, null, o('2026-11-23', '12:00'))).toEqual({
      podjazd: { data: '2026-11-24', ...okno }, uwaga: null,
    })
  })
})

describe('granice odczytu okna i terminów podjazdu', () => {
  it('skrajne poprawne godziny i okno jednominutowe', () => {
    expect(parseOknoPodjazdu('0:00-23:59')).toEqual({ odMin: 0, doMin: 1439 })
    expect(parseOknoPodjazdu('23:58-23:59')).toEqual({ odMin: 1438, doMin: 1439 })
  })

  it.each(['00:00-00:00', '23:59-24:00', '12:60-13:00', '-1:00-10:00', '10:0-11:00'])('odrzuca niepoprawne okno %s', (okno) => {
    expect(parseOknoPodjazdu(okno)).toBeNull()
  })

  it('godziny domyślne z API: 0 i 23 są poprawne, także jako tekst', () => {
    const dates = { '2026-11-24': 'wt.', '2026-11-23': 'pon.' }
    expect(parseTerminyPodjazdu({ data: { dates, start_default_hour: 0, end_default_hour: '23' } })).toEqual({
      daty: ['2026-11-23', '2026-11-24'], odGodz: 0, doGodz: 23,
    })
  })

  it.each([-1, 24, 8.5, NaN, Infinity, '24', '8.5', ' 8 ', true])('błędna godzina API %s nie usuwa poprawnych dat ani drugiej godziny', (godzina) => {
    const dates = { '2026-11-23': 'pon.' }
    expect(parseTerminyPodjazdu({ data: { dates, start_default_hour: godzina, end_default_hour: 16 } })).toEqual({
      daty: ['2026-11-23'], odGodz: null, doGodz: 16,
    })
  })

  it('odczyt dat z API sprawdza format, także dla nieistniejącego dnia kalendarza', () => {
    const terminy = parseTerminyPodjazdu({ data: { dates: { '2026-2-30': 'zły format', '2026-02-30': 'nieistniejący dzień' }, start_default_hour: 8, end_default_hour: 16 } })
    expect(terminy).toEqual({ daty: ['2026-02-30'], odGodz: 8, doGodz: 16 })
    expect(wybierzPodjazd(null, null, terminy, o('2026-02-27', '09:00'))).toEqual({
      podjazd: { data: '2026-02-30', odMin: 480, doMin: 960 }, uwaga: null,
    })
  })
})

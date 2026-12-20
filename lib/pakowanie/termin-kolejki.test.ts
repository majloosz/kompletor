import type { Carrier, OrderStatus } from '@prisma/client'
import { describe, expect, it } from 'vitest'
import { dayLabel, lastPickupBy, type PickupScheduleT } from './harmonogram'
import { najpilniejsze, porownajPilnosc, terminKolejki, znacznikPrzypiecia, type TerminKolejki, type ZamowienieZTerminem } from './kolejka'

const odbior: PickupScheduleT = { carrier: 'ALLEGRO', weekdays: [1, 2, 3, 4, 5], pickupMinute: 14 * 60, promiseUntilMinute: 11 * 60, active: true }
const date = (d: string) => new Date(d)
const zam: ZamowienieZTerminem = {
  channel: 'ALLEGRO', channelAccountId: 'allegro', blOrderId: null, channelDispatchDue: '2026-03-30T12:15:00Z',
  status: 'DO_REALIZACJI', carrier: 'ALLEGRO', paymentState: 'PAID', createdAtChannel: date('2026-03-25T10:00:00Z'),
}

describe('termin kolejki', () => {
  it('bierze ostatni możliwy odbiór i godzinę przewoźnika po zmianie czasu', () => {
    const now = date('2026-03-27T09:00:00Z')
    const wynik = terminKolejki(zam, [odbior], [], now)
    expect(wynik?.odbior).toEqual(date('2026-03-30T12:00:00Z'))
    expect(wynik?.pilneOd).toEqual(date('2026-03-30T11:00:00Z'))
    expect(wynik?.ostrzezenie).toBeNull()
  })

  it('pomija weekend, święto i odbiór po terminie Allegro', () => {
    expect(lastPickupBy(odbior, [], date('2026-04-03T08:00:00Z'), date('2026-04-07T10:00:00Z'))).toEqual(date('2026-04-03T12:00:00Z'))
  })

  it('po zimowej zmianie czasu odbiór 14:00 to 13:00 UTC', () => {
    // 25.10.2026 koniec czasu letniego: pt. 23.10 14:00 = 12:00 UTC, pon. 26.10 14:00 = 13:00 UTC
    const wynik = terminKolejki({ ...zam, channelDispatchDue: '2026-10-26T13:30:00Z' }, [odbior], [], date('2026-10-23T13:00:00Z'))
    expect(wynik).toMatchObject({ odbior: date('2026-10-26T13:00:00Z'), ostrzezenie: null, pilneOd: date('2026-10-26T12:00:00Z') })
  })

  it('termin Allegro bez godziny w święto: ostatni odbiór dzień wcześniej, na ekranie sam dzień', () => {
    // śr. 11.11.2026 (Święto Niepodległości) → odbiór wt. 10.11 14:00 (CET = 13:00 UTC)
    const now = date('2026-11-09T08:00:00Z')
    const wynik = terminKolejki({ ...zam, channelDispatchDue: '2026-11-11' }, [odbior], [], now)
    expect(wynik).toMatchObject({ allegro: '2026-11-11', odbior: date('2026-11-10T13:00:00Z'), ostrzezenie: null })
    expect(dayLabel(wynik!.allegro!, null, now)).toBe('śr.')
  })

  it('ostrzega, gdy termin Allegro wypada przed kolejnym odbiorem, a po terminie zgłasza minięcie', () => {
    // wt. 31.03 10:00 (Warszawa): odbiór tego dnia o 14:00 jest za późno, poniedziałkowy już minął
    const due = '2026-03-31T08:00:00Z'
    const wynik = terminKolejki({ ...zam, channelDispatchDue: due }, [odbior], [], date('2026-03-31T06:00:00Z'))
    expect(wynik).toMatchObject({ odbior: null, ostrzezenie: 'Brak dostępnego odbioru przed terminem Allegro', pilneOd: date('2026-03-30T12:00:00Z') })
    // weekend: w sobotę przed terminem w poniedziałek 10:00 nie ma już żadnego odbioru (piątkowy minął)
    expect(terminKolejki({ ...zam, channelDispatchDue: '2026-03-30T08:00:00Z' }, [odbior], [], date('2026-03-28T09:00:00Z'))?.ostrzezenie)
      .toBe('Brak dostępnego odbioru przed terminem Allegro')
    expect(terminKolejki({ ...zam, channelDispatchDue: due }, [odbior], [], date('2026-03-31T09:00:00Z'))?.ostrzezenie).toBe('Minął termin nadania Allegro')
  })

  it('ostrzega po wcześniejszym przyjeździe, gdy kolejny odbiór wypada po terminie Allegro', () => {
    const arrivedAt = date('2026-03-30T10:30:00Z')
    const wynik = terminKolejki(zam, [odbior], [{ carrier: 'ALLEGRO', pickupDay: '2026-03-30', arrivedAt, actorName: 'Test' }], date('2026-03-30T10:45:00Z'))
    expect(wynik).toMatchObject({ odbior: null, ostrzezenie: 'Brak dostępnego odbioru przed terminem Allegro', pilneOd: arrivedAt })
    expect(terminKolejki(zam, [odbior], [], date('2026-03-30T12:05:00Z'))?.ostrzezenie).toBe(wynik?.ostrzezenie)
  })

  it('uwzględnia odbiór dokładnie w terminie Allegro, ale nie późniejszy choćby o milisekundę', () => {
    const now = date('2026-03-31T08:00:00Z')
    const odbiorAt = date('2026-03-31T12:00:00Z')
    const naCzas = { ...zam, channelDispatchDue: odbiorAt.toISOString() }
    expect(terminKolejki(naCzas, [odbior], [], now)).toMatchObject({
      odbior: odbiorAt, ostrzezenie: null, pilneOd: date('2026-03-31T11:00:00Z'), sortAt: odbiorAt.getTime(),
    })

    const wczesniejszyTermin = { ...zam, channelDispatchDue: '2026-03-31T11:59:59.999Z' }
    expect(terminKolejki(wczesniejszyTermin, [odbior], [], now)).toMatchObject({
      odbior: null, ostrzezenie: 'Brak dostępnego odbioru przed terminem Allegro',
      pilneOd: date('2026-03-30T12:00:00Z'), sortAt: date(wczesniejszyTermin.channelDispatchDue).getTime(),
    })
    expect(terminKolejki(naCzas, [odbior], [], odbiorAt)).toMatchObject({ odbior: odbiorAt, ostrzezenie: null })
    expect(terminKolejki(naCzas, [odbior], [], new Date(odbiorAt.getTime() + 1))).toMatchObject({
      odbior: null, ostrzezenie: 'Minął termin nadania Allegro', pilneOd: odbiorAt,
    })
  })

  it('przyjazd innego przewoźnika nie zamyka odbioru przed terminem Allegro', () => {
    const now = date('2026-03-30T10:45:00Z')
    const arrivedAt = date('2026-03-30T10:30:00Z')
    const przyjazd = { carrier: 'DPD' as const, pickupDay: '2026-03-30', arrivedAt, actorName: 'Test' }
    const harmonogramDpd: PickupScheduleT = { ...odbior, carrier: 'DPD', pickupMinute: 13 * 60 }

    const wynik = terminKolejki(zam, [harmonogramDpd, odbior], [przyjazd], now)
    expect(wynik).toMatchObject({ odbior: date('2026-03-30T12:00:00Z'), ostrzezenie: null, pilneOd: date('2026-03-30T11:00:00Z') })

    const przyjazdAllegro = { ...przyjazd, carrier: 'ALLEGRO' as const, arrivedAt: date('2026-03-30T10:40:00Z') }
    const poPrzyjezdzie = terminKolejki(zam, [harmonogramDpd, odbior], [przyjazd, przyjazdAllegro], now)
    expect(poPrzyjezdzie).toMatchObject({ odbior: null, ostrzezenie: 'Brak dostępnego odbioru przed terminem Allegro', pilneOd: przyjazdAllegro.arrivedAt })
  })

  it('bez harmonogramu zachowuje termin Allegro i pokazuje dzień bez godziny', () => {
    const now = date('2026-03-30T08:00:00Z')
    const wynik = terminKolejki({ ...zam, channelDispatchDue: '2026-03-31' }, [], [], now)
    expect(wynik).toMatchObject({ allegro: '2026-03-31', odbior: null, ostrzezenie: 'Brak harmonogramu odbiorów' })
    expect(dayLabel(wynik!.allegro!, null, now)).toBe('jutro')
    expect(terminKolejki({ ...zam, channelDispatchDue: null }, [], [], now)).toBeNull()
  })

  it('zachowuje ograniczenia płatności i kont w podglądzie', () => {
    const now = date('2026-03-30T08:00:00Z')
    const cien = { konta: [{ channel: zam.channel, channelAccountId: zam.channelAccountId }], otwarteWBl: [2] }
    expect(terminKolejki({ ...zam, paymentState: 'UNPAID' }, [odbior], [], now)).toBeNull()
    expect(terminKolejki({ ...zam, paymentState: 'PARTIAL' }, [odbior], [], now)).toBeNull()
    expect(terminKolejki({ ...zam, paymentState: 'COD' }, [odbior], [], now)).not.toBeNull()
    expect(terminKolejki(zam, [odbior], [], now, cien)).toBeNull()
    expect(terminKolejki({ ...zam, blOrderId: 2 }, [odbior], [], now, cien)).not.toBeNull()
  })

  it('lokalna obietnica bierze godzinę graniczną, a odliczanie godzinę odbioru', () => {
    const now = date('2026-03-30T11:00:00Z')
    const przed = terminKolejki({ ...zam, channel: 'WOO', createdAtChannel: date('2026-03-30T08:59:00Z') }, [odbior], [], now)
    const po = terminKolejki({ ...zam, channel: 'WOO', createdAtChannel: date('2026-03-30T09:01:00Z') }, [odbior], [], now)
    expect(przed?.odbior).toEqual(date('2026-03-30T12:00:00Z'))
    expect(po?.odbior).toEqual(date('2026-03-31T12:00:00Z'))
  })

  it('przypięcie i odpięcie zmieniają kolejność bez zmiany terminów', () => {
    const now = date('2026-03-27T09:00:00Z')
    const a = { ...zam, packedAt: null, zone: null, id: 'a', pinnedAt: null, termin: terminKolejki(zam, [odbior], [], now) }
    const b = { ...a, id: 'b', pinnedAt: now, termin: null }
    expect([a, b].sort(porownajPilnosc).map((o) => o.id)).toEqual(['b', 'a'])
    expect([a, { ...b, pinnedAt: null }].sort(porownajPilnosc).map((o) => o.id)).toEqual(['a', 'b'])
    expect(a.termin?.odbior).toEqual(date('2026-03-30T12:00:00Z'))
  })
})

describe('widok „Najpilniejsze” i przypinanie', () => {
  const termin = (sortAt: string, ostrzezenie: string | null = null): TerminKolejki => ({ allegro: null, odbior: date(sortAt), ostrzezenie, pilneOd: date(sortAt), sortAt: date(sortAt).getTime() })
  const wiersz = (id: string, over: { termin?: TerminKolejki | null; pinnedAt?: Date | null; status?: OrderStatus; carrier?: Carrier | null; createdAtChannel?: Date } = {}) => ({
    id, carrier: 'DPD' as Carrier | null, status: 'DO_REALIZACJI' as OrderStatus, packedAt: null, createdAtChannel: date('2026-03-25T10:00:00Z'), zone: null,
    pinnedAt: null as Date | null, termin: null as TerminKolejki | null, ...over,
  })
  const ids = (rows: { id: string }[]) => rows.map((r) => r.id)

  it('dwa przypięte: ostatnio przypięte na górze, oba przed terminowymi', () => {
    const wczesny = wiersz('wczesny', { termin: termin('2026-03-30T08:00:00Z') })
    const p1 = wiersz('p1', { pinnedAt: date('2026-03-30T07:00:00Z'), termin: termin('2026-04-02T12:00:00Z') })
    const p2 = wiersz('p2', { pinnedAt: date('2026-03-30T07:05:00Z'), termin: termin('2026-04-03T12:00:00Z') })
    expect(ids([wczesny, p1, p2].sort(porownajPilnosc))).toEqual(['p2', 'p1', 'wczesny'])
    expect(ids([p2, wczesny, p1].sort(porownajPilnosc))).toEqual(['p2', 'p1', 'wczesny'])
  })

  it('przypięte przed zamówieniem z ostrzeżeniem terminowym, ostrzeżenie przed zwykłym terminem', () => {
    const ostrzezenie = wiersz('ostrzezenie', { termin: termin('2026-03-31T12:00:00Z', 'Minął termin nadania Allegro') })
    const zwykle = wiersz('zwykle', { termin: termin('2026-03-30T12:00:00Z') })
    const przypiete = wiersz('przypiete', { pinnedAt: date('2026-03-30T07:00:00Z'), termin: termin('2026-04-03T12:00:00Z') })
    expect(ids([zwykle, ostrzezenie, przypiete].sort(porownajPilnosc))).toEqual(['przypiete', 'ostrzezenie', 'zwykle'])
  })

  it('cofnięcie przypięcia wraca do kolejności terminowej', () => {
    const a = wiersz('a', { termin: termin('2026-03-30T12:00:00Z') })
    const b = wiersz('b', { termin: termin('2026-03-31T12:00:00Z') })
    const c = wiersz('c', { termin: termin('2026-04-01T12:00:00Z'), pinnedAt: date('2026-03-30T07:00:00Z') })
    expect(ids([a, b, c].sort(porownajPilnosc))).toEqual(['c', 'a', 'b'])
    expect(ids([a, b, { ...c, pinnedAt: null }].sort(porownajPilnosc))).toEqual(['a', 'b', 'c'])
  })

  it('przypięcie nie zmienia terminu ani ostrzeżenia', () => {
    const now = date('2026-03-27T09:00:00Z')
    const bez = terminKolejki(zam, [odbior], [], now)
    const zPrzypieciem = terminKolejki({ ...zam, pinnedAt: now } as ZamowienieZTerminem, [odbior], [], now)
    expect(zPrzypieciem).toEqual(bez)
    const t = termin('2026-03-31T12:00:00Z', 'Brak harmonogramu odbiorów')
    const [przypiete] = najpilniejsze([{ orders: [wiersz('x', { termin: t, pinnedAt: now })] }])
    expect(przypiete?.termin).toBe(t)
    expect(przypiete?.termin).toEqual(termin('2026-03-31T12:00:00Z', 'Brak harmonogramu odbiorów'))
  })

  it('łączy grupy kurierów, pomija spakowane (także przypięte), bez terminu na końcu, remis po dacie zamówienia', () => {
    const dpd = { orders: [
      wiersz('dpd-pozny', { termin: termin('2026-04-01T12:00:00Z') }),
      wiersz('dpd-spakowane', { status: 'SPAKOWANE', pinnedAt: date('2026-03-30T07:00:00Z'), termin: termin('2026-03-30T08:00:00Z') }),
    ] }
    const inpost = { orders: [
      wiersz('inpost-wczesny', { carrier: 'PACZKOMATY', termin: termin('2026-03-30T12:00:00Z') }),
      wiersz('inpost-bez-terminu-nowe', { carrier: 'PACZKOMATY', createdAtChannel: date('2026-03-26T10:00:00Z') }),
      wiersz('inpost-bez-terminu-stare', { carrier: 'PACZKOMATY' }),
    ] }
    expect(ids(najpilniejsze([dpd, inpost]))).toEqual(['inpost-wczesny', 'dpd-pozny', 'inpost-bez-terminu-stare', 'inpost-bez-terminu-nowe'])
  })

  it('znacznik 📌 tylko przy przypiętym, niespakowanym zamówieniu', () => {
    const teraz = date('2026-03-30T07:00:00Z')
    expect(znacznikPrzypiecia(wiersz('przypiete', { pinnedAt: teraz }))?.tekst).toBe('📌')
    expect(znacznikPrzypiecia(wiersz('przypiete', { pinnedAt: teraz }))?.opis).toContain('Odepnij')
    expect(znacznikPrzypiecia(wiersz('zwykle'))).toBeNull()
    expect(znacznikPrzypiecia(wiersz('zwykle', { termin: termin('2026-03-30T08:00:00Z', 'Minął termin nadania Allegro') }))).toBeNull()
    // przypięcie sprzed czyszczenia przy spakowaniu: spakowane nie dostaje znacznika
    expect(znacznikPrzypiecia(wiersz('spakowane', { status: 'SPAKOWANE', pinnedAt: teraz }))).toBeNull()
  })
})

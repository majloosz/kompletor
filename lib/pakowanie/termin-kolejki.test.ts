import { describe, expect, it } from 'vitest'
import { dayLabel, lastPickupBy, type PickupScheduleT } from './harmonogram'
import { porownajPilnosc, terminKolejki, type ZamowienieZTerminem } from './kolejka'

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

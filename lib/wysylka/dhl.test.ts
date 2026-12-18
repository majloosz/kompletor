// Przewoźnik DHL (kurier DHL Parcel) i zawsze widoczne odbiory Orlen Paczki / DHL. Czyste funkcje, bez bazy.
import { describe, expect, it } from 'vitest'
import { CARRIER_SHORT, PICKUP_CARRIERS, PICKUP_CARRIERS_NA_ZADANIE, nextPickup, validateSchedule, type PickupScheduleT } from '../pakowanie/harmonogram'
import { CARRIER_LABEL } from '../panel/format'
import { PRZEWOZNICY_WSZYSCY, wybierzStatusFirmy, validateStatusFirmy } from '../panel/statusy'
import { ukladStatusow } from '../panel/uklad-statusow'
import { PRZEWOZNICY } from '../panel/zamowienia-lista'
import { DEFAULT_CARRIER_RULES, carrierFromRules, validateCarrierRule, type CarrierRuleT } from '../rdzen/przewoznicy'
import { PRZEWOZNICY_WARUNKU } from '../automaty/schemat'
import { gabarytyDla } from '../stanowisko/gabaryty'
import { PRZEWOZNICY_W_REGULE } from './reguly'
import { rodzajDostawy } from './zmiana-sposobu'

describe('przewoźnik DHL', () => {
  it('jest na listach: reguły, odbiory, warunki automatów, statusy i filtr listy zamówień', () => {
    expect(PRZEWOZNICY_W_REGULE).toContain('DHL')
    expect(PICKUP_CARRIERS).toContain('DHL')
    expect(PRZEWOZNICY_WARUNKU).toContain('DHL')
    expect(PRZEWOZNICY_WSZYSCY).toContain('DHL')
    expect(PRZEWOZNICY).toContain('DHL')
    expect(CARRIER_LABEL.DHL).toBe('DHL')
    expect(CARRIER_SHORT.DHL).toBe('DHL')
    expect(gabarytyDla('DHL')).toEqual(['DHL'])
    expect(rodzajDostawy('DHL')).toBe('ADRES')
  })

  it('reguła z przewoźnikiem DHL przechodzi walidację (bez modułu i z Base Courier)', () => {
    expect(() => validateCarrierRule({ priority: 15, channel: null, pattern: 'dhl', carrier: 'DHL', shippingModule: 'BRAK' })).not.toThrow()
    expect(() => validateCarrierRule({ priority: 15, channel: 'WOO', pattern: 'kurier dhl', carrier: 'DHL', shippingModule: 'BASE_COURIER', adapterKey: 'basecourier.v1' })).not.toThrow()
  })

  it('metoda dostawy z DHL trafia do DHL; Allegro (także DHL BOX) zostaje przy regule Allegro', () => {
    const reguly: CarrierRuleT[] = [...DEFAULT_CARRIER_RULES, { priority: 35, channel: null, pattern: 'dhl', carrier: 'DHL', shippingModule: 'BRAK' }]
    expect(carrierFromRules(reguly, 'WOO', 'Kurier DHL')).toEqual({ carrier: 'DHL', shippingModule: 'BRAK' })
    expect(carrierFromRules(reguly, 'SHOPER', 'DHL Parcel - kurier')).toEqual({ carrier: 'DHL', shippingModule: 'BRAK' })
    expect(carrierFromRules(reguly, 'ALLEGRO', 'Allegro Automat DHL BOX 24/7').carrier).toBe('ALLEGRO')
    expect(carrierFromRules(reguly, 'ALLEGRO', 'Allegro Kurier DHL').carrier).toBe('ALLEGRO')
    // reguły startowe bez DHL: nic się nie zmienia, DHL poza Allegro = do wyjaśnienia
    expect(carrierFromRules(DEFAULT_CARRIER_RULES, 'WOO', 'Kurier DHL').carrier).toBe('BRAK')
  })

  it('układ statusów: „Do realizacji DHL” przypisany do przewoźnika DHL, Allegro dalej w „Pozostałe”', () => {
    const { statusy } = ukladStatusow([], [])
    const dhl = statusy.find((x) => x.name === 'Do realizacji DHL')!
    expect(dhl.carriers).toEqual(['DHL'])
    const defs = statusy.map((x, sortOrder) => ({ ...x, sortOrder, key: `S${sortOrder}` }))
    for (const d of defs) expect(() => validateStatusFirmy(d)).not.toThrow()
    expect(wybierzStatusFirmy(defs, { status: 'DO_REALIZACJI', carrier: 'DHL' })?.name).toBe('Do realizacji DHL')
    expect(wybierzStatusFirmy(defs, { status: 'DO_REALIZACJI', carrier: 'ALLEGRO' })?.name).toBe('Do realizacji Pozostałe')
  })
})

describe('odbiory Orlen Paczki i DHL', () => {
  it('Orlen Paczka i DHL nie są „na żądanie” (zawsze w karcie Odbiory); GLS i Poczta Polska zostają na żądanie', () => {
    expect(Object.keys(PICKUP_CARRIERS_NA_ZADANIE).sort()).toEqual(['GLS', 'POCZTA_POLSKA'])
    expect(PICKUP_CARRIERS.filter((c) => !(c in PICKUP_CARRIERS_NA_ZADANIE))).toEqual(['DPD', 'PACZKOMATY', 'ALLEGRO', 'DPD_EMPIK', 'OSOBISTY', 'INPOST_KURIER', 'ORLEN_PACZKA', 'DHL'])
  })

  it('harmonogram DHL liczy najbliższy odbiór jak u innych przewoźników', () => {
    const s: PickupScheduleT = { carrier: 'DHL', weekdays: [1, 2, 3, 4, 5], pickupMinute: 16 * 60, promiseUntilMinute: 15 * 60, active: true }
    expect(() => validateSchedule(s)).not.toThrow()
    // czwartek 17.12.2026, 10:00 w Warszawie (UTC+1)
    const now = new Date('2026-12-17T09:00:00Z')
    expect(nextPickup(s, [], now)?.day).toBe('2026-12-17')
    expect(nextPickup(s, [{ carrier: 'DHL', pickupDay: '2026-12-17', arrivedAt: now, actorName: 'x' }], now)?.day).toBe('2026-12-18')
  })
})

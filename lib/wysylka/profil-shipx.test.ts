import { describe, expect, it } from 'vitest'
import { PII_SENTINELS } from '../adaptery/suita-kontraktowa'
import type { PreparedParcel } from '../adaptery/kontrakt'
import { buildShipmentPayload } from './zlecenie-inpost'

const odbiorca = { imieNazwisko: PII_SENTINELS[0]!, ulica: PII_SENTINELS[3]!, numerDomu: '1', kodPocztowy: '00-001', miasto: 'Testowo', telefon: '600100200', email: PII_SENTINELS[1]!, kraj: 'PL' }
const paczka: PreparedParcel = { profilPaczkiId: 'mala', courierCode: 'inpost_locker_standard', gabaryt: 'INPOST_A', sideXCm: 8, sideYCm: 25, sideZCm: 25, weightKg: 0.6, codAmount: null, pickupPoint: 'WAW01A', problems: [] }

describe('ShipX: profil paczki według KOMP-9', () => {
  it('przekazuje wymiary, wagę, usługę i punkt paczkomatu', () => {
    const w = buildShipmentPayload(paczka, odbiorca, { sendingMethod: 'dispatch_order' })
    expect(w.service).toBe('inpost_locker_standard')
    expect(w.parcels).toEqual([{ template: 'small', dimensions: { length: 250, width: 250, height: 80, unit: 'mm' }, weight: { amount: 0.6, unit: 'kg' } }])
    expect(w.custom_attributes).toEqual({ sending_method: 'dispatch_order', target_point: 'WAW01A' })
    expect(w).not.toHaveProperty('cod')
  })
  it('przekazuje kurierowi profil i kwotę pobrania', () => {
    const w = buildShipmentPayload({ ...paczka, courierCode: 'inpost_courier_standard', gabaryt: 'INPOST_KURIER', pickupPoint: null, codAmount: 59.9 }, odbiorca, { sendingMethod: 'dispatch_order' })
    expect(w.service).toBe('inpost_courier_standard')
    expect(w.parcels).toEqual([{ dimensions: { length: 250, width: 250, height: 80, unit: 'mm' }, weight: { amount: 0.6, unit: 'kg' } }])
    expect(w.cod).toEqual({ amount: 59.9, currency: 'PLN' })
  })
  it('blokuje paczkę bez wymiaru i bez punktu', () => {
    expect(() => buildShipmentPayload({ ...paczka, sideXCm: null }, odbiorca, { sendingMethod: 'dispatch_order' })).toThrow(/wymiary/)
    expect(() => buildShipmentPayload({ ...paczka, pickupPoint: null }, odbiorca, { sendingMethod: 'dispatch_order' })).toThrow(/punkt/)
  })
})

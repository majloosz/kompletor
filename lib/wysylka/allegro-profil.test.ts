import { describe, expect, it } from 'vitest'
import { defaultOption, deliveryProposal } from '../../tests/allegro-wysylam-atrapa'
import { sprawdzPropozycjeProfilu } from './allegro-profil'
import type { PreparedParcel } from '../adaptery/kontrakt'

const paczka: PreparedParcel = { courierCode: null, gabaryt: 'ALLEGRO_A', sideXCm: 8, sideYCm: 25, sideZCm: 25, weightKg: 0.6, codAmount: 59.9, pickupPoint: null, problems: [], profilPaczkiId: 'mala' }
const zamowienie = { orderId: 'checkout-form', metoda: 'Allegro Wysyłka z Polski do Czech - Odbiór w Punkcie Packeta', kraj: 'CZ', punkt: 'CZ123', waluta: 'CZK' }
function propozycja() {
  const body = deliveryProposal('checkout-form', [defaultOption({ deliveryType: 'PICKUP_POINT', destinationCountry: 'CZ', limits: { dimensions: { length: 50, width: 40, height: 30 }, weight: 10, cashOnDelivery: { amount: '5000.00', currency: 'CZK' } } })])
  const input = body.suggestedInput as Record<string, unknown>
  input.receiver = { countryCode: 'CZ', point: 'CZ123' }
  input.cashOnDelivery = { amount: '59.90', currency: 'CZK' }
  return body
}

describe('profil paczki: zgodność propozycji Allegro z zamówieniem (KOMP-9)', () => {
  it('akceptuje usługę Packeta PL–CZ z zgodnym pobraniem i wymiarami', () => {
    expect(sprawdzPropozycjeProfilu(propozycja(), paczka, zamowienie)).toBeNull()
  })
  it('akceptuje krajową usługę Allegro ORLEN Paczka bez pobrania', () => {
    const body = deliveryProposal('checkout-form', [defaultOption({ deliveryType: 'PICKUP_POINT' })])
    const input = body.suggestedInput as Record<string, unknown>
    input.cashOnDelivery = null
    expect(sprawdzPropozycjeProfilu(body, { ...paczka, codAmount: null }, { orderId: 'checkout-form', metoda: 'Allegro ORLEN Paczka', kraj: 'PL', punkt: 'WAW01A', waluta: null })).toBeNull()
  })
  it('zatrzymuje brak metody, inny punkt, kraj, walutę albo kwotę', () => {
    for (const z of [{ ...zamowienie, metoda: null }, { ...zamowienie, punkt: 'CZ124' }, { ...zamowienie, kraj: 'PL' }, { ...zamowienie, waluta: 'PLN' }]) {
      expect(sprawdzPropozycjeProfilu(propozycja(), paczka, z)).not.toBeNull()
    }
    expect(sprawdzPropozycjeProfilu(propozycja(), { ...paczka, codAmount: 60 }, zamowienie)).not.toBeNull()
  })
  it('zatrzymuje brak punktu przy dostawie do punktu', () => {
    const body = propozycja()
    ;(body.suggestedInput as Record<string, unknown>).receiver = { countryCode: 'CZ' }
    expect(sprawdzPropozycjeProfilu(body, paczka, { ...zamowienie, punkt: null })).toContain('Brak punktu')
  })
  it('zatrzymuje zbyt dużą paczkę i niejednoznaczną usługę', () => {
    expect(sprawdzPropozycjeProfilu(propozycja(), { ...paczka, sideZCm: 51 }, zamowienie)).toContain('limit')
    const body = propozycja()
    ;(body.deliveryOptions as unknown[]).push((body.deliveryOptions as unknown[])[0])
    expect(sprawdzPropozycjeProfilu(body, paczka, zamowienie)).toContain('jednoznacznej')
  })
})

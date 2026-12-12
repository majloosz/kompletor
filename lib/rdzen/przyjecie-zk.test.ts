import { describe, expect, it } from 'vitest'
import { wooOrderFromApi } from '../adaptery/woo'
import { statusPrzyjeciaZk } from './zamowienia'

describe('przyjęcie zamówień do ZK', () => {
  it.each([
    ['PAID', 'BLIK', 'ZK'],
    ['COD', 'Za pobraniem', 'ZK'],
    ['UNPAID', 'Przelew', 'ZK'],
    ['UNPAID', 'Przelew bankowy', 'ZK'],
    ['UNPAID', 'WIRE_TRANSFER (AF)', 'ZK'],
    ['UNPAID', 'Przelewy24', null],
    ['PARTIAL', 'ONLINE (AF)', null],
    ['UNPAID', 'Szybki przelew bankowy', null],
  ] as const)('%s, %s → %s', (paymentState, paymentMethod, companyStatus) => {
    expect(statusPrzyjeciaZk({ paymentState, paymentMethod })).toEqual({ status: companyStatus ? 'DO_REALIZACJI' : 'NOWE', companyStatus })
  })

  it.each([['bacs', 'Wpłata na rachunek', 'ZK'], ['przelewy24', 'Przelew', null]] as const)('Woo rozpoznaje %s po kodzie metody', (metoda, tytul, wynik) => {
    const o = wooOrderFromApi({
      id: 1, date_created_gmt: '2026-12-10T12:00:00', status: 'on-hold', total: '10',
      payment_method: metoda, payment_method_title: tytul,
      line_items: [{ id: 1, product_id: 1, quantity: 1, total: '10', total_tax: '0' }],
    })
    expect(statusPrzyjeciaZk(o).companyStatus).toBe(wynik)
  })
})

import { describe, expect, it } from 'vitest'
import { AtrapaFakturowni } from '../../tests/fakturownia-atrapa'
import type { LiniaDokumentu } from '../dokumenty/pozycje'
import { zlozDokumentFakturowni } from './dokument'
import { uzgodnij } from './faktury'
import { kartaWysylki } from './sprzedaz-dane'

const usluga = { id: 201, name: 'Kurier', service: '1', package: '0' }

describe('Płatna dostawa w Fakturowni', () => {
  it('pobiera potwierdzoną kartę usługi', async () => {
    const atrapa = new AtrapaFakturowni()
    atrapa.towary = [usluga]
    expect(await kartaWysylki(atrapa.klient(), 201)).toEqual({ id: 201, nazwa: 'Kurier' })
    expect(atrapa.zadania).toEqual([{ metoda: 'GET', sciezka: '/products/201.json' }])
  })

  it('przy braku konfiguracji zatrzymuje sprzedaż przed odczytem karty', async () => {
    const atrapa = new AtrapaFakturowni()
    await expect(kartaWysylki(atrapa.klient(), undefined)).rejects.toThrow('Uzupełnij numer karty usługi dostawy')
    expect(atrapa.zadania).toEqual([])
  })

  it.each([
    { przypadek: 'brakująca karta', karty: [] },
    { przypadek: 'towar', karty: [{ ...usluga, service: false }] },
    { przypadek: 'pakiet', karty: [{ ...usluga, package: true }] },
    { przypadek: 'brak nazwy', karty: [{ ...usluga, name: ' ' }] },
  ])(
    'odrzuca nieprawidłową kartę ($przypadek)',
    async ({ karty }) => {
      const atrapa = new AtrapaFakturowni()
      atrapa.towary = karty
      await expect(kartaWysylki(atrapa.klient(), 201)).rejects.toThrow('Nie potwierdzono karty usługi dostawy')
    },
  )

  it('potwierdza pełną pozycję dostawy na paragonie i wyłącznie towary na WZ', async () => {
    const atrapa = new AtrapaFakturowni()
    const oid = 'zamowienie/1/1'
    const linie: LiniaDokumentu[] = [
      { sku: 'A', pozycja: 0, sztukOferty: 2, goodId: null, nazwa: 'Bombka', ilosc: 2, jednostka: 'szt.', cenaBruttoGr: 1000, bruttoGr: 2000, stawkaVat: '23' },
      { sku: null, pozycja: -1, sztukOferty: 1, goodId: 0, nazwa: 'Wysyłka', ilosc: 1, jednostka: 'szt.', cenaBruttoGr: 1250, bruttoGr: 1250, stawkaVat: '5', wysylka: true },
    ]
    const { body: { invoice } } = zlozDokumentFakturowni({
      oid, orderId: 'zamowienie', linie, kontrahent: { name: '', street: '', city: '', zip: '' },
      chceFakture: false, vatUe: false, magazynId: 91, towary: new Map([['a', 101]]),
      wysylka: { id: usluga.id, nazwa: usluga.name },
      platnosc: 'transfer', zaplaconoGr: 0, data: '2026-12-10',
    })
    const wysylka = { product_id: 201, name: 'Kurier', quantity: '1', quantity_unit: 'szt.', tax: '5', total_price_gross: '12.50' }
    expect(invoice.positions).toMatchObject([{ product_id: 101 }, wysylka])

    const migawka = { ...invoice, wysylkaProduktId: usluga.id }
    const doc = { ...invoice, id: 501, number: 'PA 1', price_gross: '32.50', warehouse_document_id: 601 }
    const wz = { id: 601, kind: 'wz', warehouse_id: 91, invoice_ids: [501], warehouse_actions: [{ product_id: 101, quantity: '2' }] }
    atrapa.dokumenty = [wz]
    await expect(uzgodnij(atrapa.klient(), doc, 501, oid, migawka)).resolves.toBe('PA 1')

    const [towar] = invoice.positions as Record<string, unknown>[]
    const zlaDostawa = { ...doc, positions: [towar, { ...wysylka, tax: '23' }] }
    await expect(uzgodnij(atrapa.klient(), zlaDostawa, 501, oid, migawka)).rejects.toThrow('treść odczytanego dokumentu')

    wz.warehouse_actions.push({ product_id: 201, quantity: '1' })
    await expect(uzgodnij(atrapa.klient(), doc, 501, oid, migawka)).rejects.toThrow('powiązane WZ nie potwierdza rozchodu')
  })
})

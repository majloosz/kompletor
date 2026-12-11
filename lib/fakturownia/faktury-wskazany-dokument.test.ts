import { describe, expect, it } from 'vitest'
import { KlientFakturowni } from './klient'
import { odczytajWskazanyDokument } from './faktury'

const pozycje = [{ product_id: 114, name: 'Bombka', quantity: '2', total_price_gross: '25.98', tax: 23 }]
const migawka = { kind: 'receipt', currency: 'PLN', warehouse_id: 7, positions: pozycje, paid: '0.00', payment_type: 'transfer' }
const faktura = { ...migawka, id: 950, oid: 'zamowienie/1/1', number: 'PA 15/3/2026', price_gross: '25.98', exclude_from_stock_level: false, warehouse_document_id: 803 }
const wz = { id: 803, kind: 'wz', warehouse_id: 7, invoice_ids: [950] }
const akcje = [{ id: 1701, warehouse_document_id: 803, product_id: 114, quantity: 2 }]

function klient() {
  const zadania: string[] = []
  const api = new KlientFakturowni({
    subdomena: 'przyklad', token: 'test', minIntervalMs: 0, proby: 1,
    fetch: async (url, init) => {
      const sciezka = new URL(String(url)).pathname
      zadania.push(`${init?.method ?? 'GET'} ${sciezka}`)
      if (sciezka === '/invoices/950.json') return Response.json(faktura)
      if (sciezka === '/warehouse_documents/803.json') return Response.json(wz)
      const adres = new URL(String(url))
      if (sciezka === '/warehouse_actions.json' && adres.searchParams.get('warehouse_document_id') === '803') return Response.json(adres.searchParams.get('page') === '1' ? akcje : [])
      return new Response(null, { status: 404 })
    },
  })
  return { api, zadania }
}

describe('Dokument do WZ wskazanego przez operatora (KOMP-18)', () => {
  it('odczytuje zgodny paragon i jego WZ bez wystawiania dokumentu', async () => {
    const { api, zadania } = klient()
    expect(await odczytajWskazanyDokument(api, '950', 'zamowienie/1/1', migawka, '803')).toEqual({ docId: '950', number: 'PA 15/3/2026' })
    expect(zadania).toEqual(['GET /invoices/950.json', 'GET /warehouse_documents/803.json', 'GET /warehouse_actions.json', 'GET /warehouse_actions.json'])
  })
  it('odrzuca dokument przypisany do innego WZ', async () => {
    const { api, zadania } = klient()
    await expect(odczytajWskazanyDokument(api, '950', 'zamowienie/1/1', migawka, '804')).rejects.toThrow('brak wskazanego WZ')
    expect(zadania).toEqual(['GET /invoices/950.json'])
  })
  it('przy braku dokumentu tylko odczytuje i nie próbuje go wystawić', async () => {
    const { api, zadania } = klient()
    expect(await odczytajWskazanyDokument(api, '951', 'zamowienie/1/1', migawka, '803')).toBeNull()
    expect(zadania).toEqual(['GET /invoices/951.json'])
  })
})

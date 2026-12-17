import { describe, expect, it } from 'vitest'
import { KlientFakturowni } from './klient'
import { BladTresci } from './dokument'
import { daneSprzedawcyWdt, nabywcaFaktury } from './sprzedaz-dane'

const dzial = { id: 7, name: 'Sprzedawca', tax_no: 'PL 526-025-02-74', country: 'PL', street: 'Testowa 1', city: 'Warszawa', post_code: '00-001', email: 'test@example.invalid', bank_account: 'PL00123456789012345678901234' }
const invoice = { kind: 'wdt', department_id: 7, buyer_name: 'Firma HU', buyer_company: true, buyer_country: 'HU', buyer_tax_no: 'HU12345678', buyer_tax_no_kind: 'nip_ue' }
function konto(department: unknown = dzial, clients: object[] = []) {
  const requests: string[] = []
  const api = new KlientFakturowni({ subdomena: 'test', token: 'test', minIntervalMs: 0, fetch: async (url, init) => {
    const u = new URL(url)
    requests.push(`${init?.method} ${u.pathname}${u.search}`)
    if (u.pathname === '/departments/7.json') return Response.json(department)
    if (u.pathname === '/clients.json') return Response.json(u.searchParams.get('page') === '1' ? clients : [])
    throw new Error('Nieoczekiwane żądanie')
  } })
  return { api, requests }
}

describe('Dane nowego WDT', () => {
  it('pobiera komplet danych sprzedawcy z działu, bez mutacji danych do snapshotu', async () => {
    const { api, requests } = konto()
    const before = structuredClone(invoice)
    expect(await daneSprzedawcyWdt(api, invoice)).toEqual({ seller_name: 'Sprzedawca', seller_tax_no: 'PL5260250274', seller_tax_no_kind: 'nip_ue', seller_country: 'PL', seller_street: 'Testowa 1', seller_city: 'Warszawa', seller_post_code: '00-001', seller_email: 'test@example.invalid', seller_bank_account: 'PL00123456789012345678901234', should_update_department: '0' })
    expect(invoice).toEqual(before)
    expect(requests).toEqual(['GET /departments/7.json'])
  })
  it('opcjonalny email i konto przesyła jako null', async () => {
    const { api } = konto({ ...dzial, tax_no: '5260250274', email: undefined, bank_account: undefined })
    expect(await daneSprzedawcyWdt(api, invoice)).toMatchObject({ seller_tax_no: 'PL5260250274', seller_email: null, seller_bank_account: null })
  })
  it.each([{ id: 8 }, { country: 'HU' }, { tax_no: '123' }, { name: '' }, { street: '' }, { city: '' }, { post_code: '' }])('blokuje niepotwierdzony dział %j', async zmiana => {
    const { api } = konto({ ...dzial, ...zmiana })
    await expect(daneSprzedawcyWdt(api, invoice)).rejects.toBeInstanceOf(BladTresci)
  })
  it('brak działu blokuje WDT przed żądaniem', async () => {
    const { api, requests } = konto()
    await expect(daneSprzedawcyWdt(api, { kind: 'wdt' })).rejects.toBeInstanceOf(BladTresci)
    expect(requests).toEqual([])
  })
  it.each(['vat', 'receipt'])('nie odczytuje działu dla %s', async kind => {
    const { api, requests } = konto()
    expect(await daneSprzedawcyWdt(api, { ...invoice, kind })).toEqual({})
    expect(requests).toEqual([])
  })
  it.each(['vat', 'wdt'])('zachowuje HU i nip_ue obok client_id dla %s', async kind => {
    const { api, requests } = konto(dzial, [{ id: 77, tax_no: 'HU12345678', name: 'Firma HU', company: true, country: 'HU' }])
    expect(await nabywcaFaktury(api, { ...invoice, kind }, '')).toEqual({ kind, department_id: 7, client_id: 77, buyer_tax_no: 'HU12345678', buyer_tax_no_kind: 'nip_ue' })
    expect(requests.every(r => r.includes('tax_no=HU12345678'))).toBe(true)
  })
  it('zachowuje nabywcę WDT bez istniejącej karty', async () => {
    const { api } = konto()
    expect(await nabywcaFaktury(api, invoice, '')).toEqual(invoice)
  })
})

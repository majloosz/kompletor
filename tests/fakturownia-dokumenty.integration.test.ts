// Dokument sprzedaży w Fakturowni wspólnym torem dokumentów bez rozchodu (przebiegDokumentow + FakturyFakturowni)
// na atrapie API: zwolnienie rezerwacji przed dokumentem, PA/FS z oid próby, KSeF dla NIP-u, niejasny wynik (500 po
// zapisie) rozstrzygnięty po oid bez drugiego dokumentu, błąd jednoznaczny = flaga i alert, PDF. Dane fikcyjne.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { OrderRecipient } from '@/lib/adaptery/kontrakt'
import { listaFaktur } from '@/lib/dokumenty/lista'
import { pdfFakturyZamowienia } from '@/lib/dokumenty/pdf'
import { setSecret } from '@/lib/sekrety'
import { FakturyFakturowni } from '@/lib/fakturownia/faktury'
import { zarezerwuj } from '@/lib/fakturownia/rezerwacje'
import { parseUstawieniaFakturowni } from '@/lib/fakturownia/ustawienia'
import { przebiegDokumentow, torDokumentow } from '@/lib/rdzen/kolejka-wfirmy'
import { packOrder } from '@/lib/rdzen/rozchod'
import { DEFAULT_WAREHOUSE } from '@/lib/rdzen/stan'
import { ingestOrder } from '@/lib/rdzen/zamowienia'
import { testDb, testSystemDb, truncateAll } from './db'
import { AtrapaFakturowni } from './fakturownia-atrapa'
import { order, product, seedBase, T0 } from './rdzen-fixtures'

const db = testDb()
afterAll(() => db.$disconnect())

const u = parseUstawieniaFakturowni({ fakturownia: { magazynId: 30115, produkty: ['bombka-1'], rezerwacje: true, dokumenty: true, suchyPrzebieg: false } })
const towary = new Map([['bombka-1', 101]])
const osoba: OrderRecipient = { dostawa: { imieNazwisko: 'Jan Testowy', firma: null, ulica: 'Długa', numerDomu: '1', numerLokalu: null, kodPocztowy: '00-001', miasto: 'Warszawa', kraj: 'PL', telefon: null, email: null } as never, punktOdbioru: null, faktura: null, problemy: [] }
const firma: OrderRecipient = { ...osoba, faktura: { nazwa: 'Testowa Sp. z o.o.', nip: '1234567890', ulica: 'Krótka 2', kodPocztowy: '00-002', miasto: 'Kraków', kraj: 'PL' } }
const budzet = () => ({ left: 100, take() { return this.left-- > 0 } })

async function przebieg(api: AtrapaFakturowni, odbiorca: OrderRecipient) {
  const tor = await torDokumentow(db, 'fakturownia.v1')
  expect(tor).not.toBeNull()
  const f = new FakturyFakturowni(db, api.klient(), u, { odbiorca: async () => odbiorca, towary: async () => towary, now: () => T0 })
  return przebiegDokumentow(db, f, tor!, { now: new Date(), clock: () => new Date(), budget: budzet(), konta: null, sprawdzFiltr: async () => true })
}

async function spakowane(o: { wantInvoiceNip?: boolean } = {}): Promise<string> {
  const p = await product(db, 'BOMBKA-1', 10, { priceGross: 10 })
  const r = await ingestOrder(db, order([{ productId: p, qty: 2, unitPriceGross: 10 }], { totalGross: 35, shippingCostGross: 15, ...o } as never), { now: T0 })
  return r.orderId!
}

describe('Fakturownia: dokument sprzedaży torem dokumentów', () => {
  let api: AtrapaFakturowni
  beforeEach(async () => {
    await truncateAll(db)
    await seedBase(db)
    await db.warehouse.updateMany({ where: { id: DEFAULT_WAREHOUSE }, data: { stockSource: 'KOMPLETOR', wfirmaWarehouseId: null } })
    await testSystemDb().organization.update({ where: { id: 'test_a' }, data: { settings: { faktury: { program: 'fakturownia.v1', fakturyWlaczone: true, fakturyWlaczoneOd: T0.toISOString(), wystawiajPrzy: 'SPAKOWANE' } } as never } })
    api = new AtrapaFakturowni()
    api.towary = [{ id: 101, code: 'BOMBKA-1' }]
  })

  it('paragon osoby prywatnej: rezerwacja zwolniona przed dokumentem, oid próby, rozchód z magazynu, bez KSeF; drugi przebieg nic nie wystawia', async () => {
    const id = await spakowane()
    await zarezerwuj(db, api.klient(), id, u, towary)
    expect(api.dokumenty).toHaveLength(1)
    await packOrder(db, id, { now: T0 })
    const r = await przebieg(api, osoba)
    expect(r).toEqual({ wystawione: 1, limit: null })
    expect(api.dokumenty).toHaveLength(0) // rezerwacja zwolniona
    expect(api.faktury).toHaveLength(1)
    const f = api.faktury[0]!
    expect(f).toMatchObject({ kind: 'receipt', oid: `${id}/1/1`, oid_unique: 'yes', warehouse_id: 30115, exclude_from_stock_level: false, gov_save_and_send: false, buyer_name: 'Jan Testowy' })
    expect(f['positions']).toEqual([
      { product_id: 101, name: expect.any(String), quantity: '2', quantity_unit: 'szt.', tax: '23', total_price_gross: '20.00' },
      { name: 'Wysyłka', quantity: '1', quantity_unit: 'szt.', tax: '23', total_price_gross: '15.00' },
    ])
    const a = await db.invoiceAttempt.findFirstOrThrow({ where: { orderId: id } })
    expect(a).toMatchObject({ state: 'ISSUED', documentOnly: true, wfirmaDocId: String(f['id']), number: f['number'] })
    expect(await przebieg(api, osoba)).toEqual({ wystawione: 0, limit: null })
    expect(api.faktury).toHaveLength(1)
  })

  it('faktura z polskim NIP-em idzie do KSeF i PDF zachowuje dostawcę po zmianie programu', async () => {
    const id = await spakowane({ wantInvoiceNip: true })
    await packOrder(db, id, { now: T0 })
    await przebieg(api, firma)
    expect(api.faktury[0]).toMatchObject({ kind: 'vat', buyer_tax_no: '1234567890', gov_save_and_send: true })
    const a = await db.invoiceAttempt.findFirstOrThrow({ where: { orderId: id } })
    expect(a.program).toBe('fakturownia.v1')
    const env = { APP_ENCRYPTION_KEY: 'aa'.repeat(32) }
    await setSecret(db, 'FAKTUROWNIA_DOMENA', 'test', env)
    await setSecret(db, 'FAKTUROWNIA_TOKEN', 't', env)
    await testSystemDb().organization.update({ where: { id: 'test_a' }, data: { settings: { faktury: { program: 'wfirma' } } } })
    const pdf = await pdfFakturyZamowienia(db, id, { secrets: { env, envFallback: false }, actorId: 'operator-testowy', fetch: api.fetch.bind(api), attemptId: a.id })
    expect(Buffer.from(pdf.bytes).toString()).toBe(`%PDF-1.4 faktura ${a.number}`)
    expect(api.zadania.at(-1)).toMatchObject({ metoda: 'GET', sciezka: `/invoices/${a.wfirmaDocId}.pdf` })
    expect((await listaFaktur(db, { zakladka: 'faktury' })).wiersze[0]).toMatchObject({ program: 'fakturownia.v1', numer: a.number })
  })

  it('500 po zapisie: próba niejasna, rozstrzygnięcie po oid daje ten sam dokument, bez drugiego', async () => {
    const id = await spakowane()
    await packOrder(db, id, { now: T0 })
    api.bladFaktury = { status: 500, poZapisie: true }
    await przebieg(api, osoba)
    expect(api.faktury).toHaveLength(1)
    expect(await db.invoiceAttempt.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ state: 'UNKNOWN' })
    await db.invoiceAttempt.updateMany({ data: { nextFindAt: new Date(Date.now() - 1000) } })
    await przebieg(api, osoba)
    expect(api.faktury).toHaveLength(1)
    expect(await db.invoiceAttempt.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ state: 'ISSUED', wfirmaDocId: String(api.faktury[0]!['id']) })
  })

  it('odrzucenie (422) = błąd jednoznaczny: flaga fakturaBlad i alert, bez ponawiania w kółko', async () => {
    const id = await spakowane()
    await packOrder(db, id, { now: T0 })
    api.bladFaktury = { status: 422, poZapisie: false }
    await przebieg(api, osoba)
    expect(await db.invoiceAttempt.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ state: 'FAILED' })
    const o = await db.order.findUniqueOrThrow({ where: { id } })
    expect((o.flags as Record<string, unknown>)['fakturaBlad']).toBe(true)
    expect(await db.alert.count({ where: { kind: 'FAKTURA_BLAD', ref: id } })).toBe(1)
    expect(await przebieg(api, osoba)).toEqual({ wystawione: 0, limit: null })
  })
})

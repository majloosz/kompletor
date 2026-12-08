import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { listaFaktur } from '@/lib/dokumenty/lista'
import { pdfFakturyZamowienia } from '@/lib/dokumenty/pdf'
import { FakturyFakturowni } from '@/lib/fakturownia/faktury'
import { zarezerwuj } from '@/lib/fakturownia/rezerwacje'
import { FAKTUROWNIA_KEY, parseUstawieniaFakturowni, SEKRET_DOMENA, SEKRET_TOKEN } from '@/lib/fakturownia/ustawienia'
import { przebiegDokumentow, torDokumentow } from '@/lib/rdzen/kolejka-wfirmy'
import { markShipped, readyForDispatch } from '@/lib/rdzen/przejscia'
import { packOrder, resolveUnknownInvoices } from '@/lib/rdzen/rozchod'
import { DEFAULT_WAREHOUSE } from '@/lib/rdzen/stan'
import { ingestOrder } from '@/lib/rdzen/zamowienia'
import { setSecret } from '@/lib/sekrety'
import { ORG_A, testDb, testSystemDb, truncateAll } from './db'
import { AtrapaFakturowni } from './fakturownia-atrapa'
import { order, product, seedBase, stockOf, T0 } from './rdzen-fixtures'

const db = testDb()
afterAll(() => db.$disconnect())

const u = parseUstawieniaFakturowni({ fakturownia: { magazynId: 30115, produkty: ['bombka-1'], rezerwacje: true, suchyPrzebieg: false } })
const towary = new Map([['bombka-1', 101]])
const env = { APP_ENCRYPTION_KEY: 'aa'.repeat(32) }
const stanowisko = { statusy: ['SPAKOWANE', 'DO_WYSLANIA', 'WYSLANE'] as const, tylkoNaZadanie: false, od: T0 }
const migawka = {
  kind: 'receipt', currency: 'PLN', warehouse_id: 30115, payment_type: 'cod', paid: '0.00',
  positions: [
    { product_id: 101, name: 'Bombka choinkowa', quantity: '2', tax: '23', total_price_gross: '20.00' },
    { name: 'Wysyłka', quantity: '1', tax: '23', total_price_gross: '15.00' },
  ],
}

async function zamowienie() {
  const productId = await product(db, 'BOMBKA-1', 10)
  const r = await ingestOrder(db, order([{ productId, qty: 2, unitPriceGross: 10 }], { totalGross: 35, shippingCostGross: 15 }), { now: T0 })
  return { id: r.orderId!, productId }
}

function proba(orderId: string, attemptNo = 1) {
  return db.invoiceAttempt.create({ data: {
    orderId, packageNo: 1, attemptNo, idExternal: `${orderId}/1/${attemptNo}`, program: FAKTUROWNIA_KEY, documentOnly: true,
    state: 'UNKNOWN', nextFindAt: T0, payload: { fakturownia: migawka },
  } })
}

function istniejacaSprzedaz(api: AtrapaFakturowni, oid: string) {
  api.faktury.push({ ...migawka, id: 713, oid, number: 'PA 713/10/2026', price_gross: '35.00', warehouse_document_id: 714, exclude_from_stock_level: false })
  api.dokumenty.push({ id: 714, number: 'WZ 714/10/2026', warehouse_id: 30115, kind: 'wz', invoice_ids: [713], warehouse_actions: [{ product_id: 101, quantity: '-2' }] })
}

function zakazaneZapisy(api: AtrapaFakturowni) {
  return api.zadania.filter((z) => z.metoda === 'DELETE' || z.metoda === 'POST' && z.sciezka === '/invoices.json')
}

describe('Fakturownia: blokada zapisu i uzgodnienie istniejących dokumentów (KOMP-11)', () => {
  let api: AtrapaFakturowni
  beforeEach(async () => {
    await truncateAll(db)
    await seedBase(db)
    await db.warehouse.updateMany({ where: { id: DEFAULT_WAREHOUSE }, data: { stockSource: 'KOMPLETOR', wfirmaWarehouseId: null } })
    await testSystemDb().organization.update({ where: { id: ORG_A }, data: { settings: { faktury: {
      program: FAKTUROWNIA_KEY, fakturyWlaczone: true, fakturyWlaczoneOd: T0.toISOString(), wystawiajPrzy: 'SPAKOWANE', przedWysylka: true,
    } } } })
    api = new AtrapaFakturowni()
  })

  it('samo pakowanie, przygotowanie przesyłki i status wysłano nie autoryzują zapisu ani zwolnienia', async () => {
    const { id, productId } = await zamowienie()
    await zarezerwuj(db, api.klient(), id, u, towary)
    await packOrder(db, id, { now: T0 })
    expect(await torDokumentow(db, FAKTUROWNIA_KEY)).toBeNull()
    const przebieg = () => przebiegDokumentow(db, new FakturyFakturowni(db, api.klient()), { ...stanowisko, statusy: [...stanowisko.statusy] }, {
      now: new Date(), clock: () => new Date(), budget: { left: 10, take() { return this.left-- > 0 } }, konta: null, sprawdzFiltr: async () => true,
    })
    await przebieg()
    expect(await stockOf(db, productId)).toMatchObject({ physical: 10, reserved: 2, available: 8 })
    expect(await readyForDispatch(db, id, { now: T0 })).toBe('DO_WYSLANIA')
    await db.orderEvent.create({ data: { orderId: id, kind: 'PRZESYLKA_UTWORZONA', actorId: 'system:w zalozeniu' } })
    await przebieg()
    expect(await markShipped(db, id, { now: T0, trackingNo: 'PACZKA-1' })).toBe('WYSLANE')
    await przebieg()
    expect(await db.invoiceAttempt.count({ where: { orderId: id } })).toBe(0)
    expect(zakazaneZapisy(api)).toEqual([])
    expect(api.dokumenty).toHaveLength(1)
    expect(await stockOf(db, productId)).toMatchObject({ physical: 8, reserved: 0, available: 8 })
    expect(await db.stockMovement.count({ where: { orderId: id, source: 'OWN_DISPATCH' } })).toBe(1)
  })

  it('PDF istniejącej faktury po zmianie programu: przejściowe 422 nie uruchamia sprzedaży', async () => {
    const { id } = await zamowienie()
    const p = await proba(id)
    istniejacaSprzedaz(api, p.idExternal)
    const a = await db.invoiceAttempt.update({ where: { id: p.id }, data: { state: 'ISSUED', wfirmaDocId: '713', number: 'PA 713/10/2026' } })
    await setSecret(db, SEKRET_DOMENA, 'test', env)
    await setSecret(db, SEKRET_TOKEN, 't', env)
    await testSystemDb().organization.update({ where: { id: ORG_A }, data: { settings: { faktury: { program: 'wfirma' } } } })
    const czytaj = (fetch: (url: string, init?: RequestInit) => Promise<Response>) => pdfFakturyZamowienia(db, id, { secrets: { env, envFallback: false }, actorId: 'operator-testowy', fetch, attemptId: a.id })
    await expect(czytaj(async (url, init) => {
      expect(new URL(url).pathname).toBe('/invoices/713.pdf')
      expect(init?.method).toBe('GET')
      return Response.json({}, { status: 422 })
    })).rejects.toThrow()
    const pdf = await czytaj(api.fetch.bind(api))
    expect(Buffer.from(pdf.bytes).toString()).toBe('%PDF-1.4 faktura PA 713/10/2026')
    expect(api.zadania).toEqual([{ metoda: 'GET', sciezka: '/invoices/713.pdf' }])
    expect((await listaFaktur(db, { zakladka: 'faktury' })).wiersze[0]).toMatchObject({ program: FAKTUROWNIA_KEY, numer: 'PA 713/10/2026' })
  })

  it('po utracie odpowiedzi puste wyniki nie tworzą nowej próby; ten sam dokument po odczycie treści i WZ', async () => {
    const { id } = await zamowienie()
    const p = await proba(id)
    for (const min of [0, 3, 6, 12]) {
      await resolveUnknownInvoices(db, new FakturyFakturowni(db, api.klient()), { now: new Date(T0.getTime() + min * 60_000) })
      expect(await db.invoiceAttempt.findMany({ where: { orderId: id }, select: { state: true, idExternal: true } })).toEqual([{ state: 'UNKNOWN', idExternal: p.idExternal }])
    }
    expect(await db.alert.count({ where: { kind: 'FAKTURA_BLAD', ref: id } })).toBe(1)
    istniejacaSprzedaz(api, p.idExternal)
    expect(await resolveUnknownInvoices(db, new FakturyFakturowni(db, api.klient()), { now: new Date(T0.getTime() + 18 * 60_000) })).toMatchObject({ found: 1, retried: 0 })
    expect(await db.invoiceAttempt.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ state: 'ISSUED', wfirmaDocId: '713', number: 'PA 713/10/2026' })
    expect(zakazaneZapisy(api)).toEqual([])
  })

  it.each(['dwa dokumenty', 'inna kwota', 'inne pozycje', 'brak WZ', 'brak migawki', 'stara referencja'] as const)('nie potwierdza próby: %s', async (przypadek) => {
    const { id } = await zamowienie()
    const p = await proba(id)
    const stara = przypadek === 'stara referencja' ? await proba(id, 2) : null
    if (stara) await db.invoiceAttempt.update({ where: { id: stara.id }, data: { state: 'FAILED' } })
    istniejacaSprzedaz(api, stara?.idExternal ?? p.idExternal)
    const f = api.faktury[0]!
    if (przypadek === 'dwa dokumenty') api.faktury.push({ ...f, id: 730, number: 'PA 730/10/2026' })
    if (przypadek === 'inna kwota') f['price_gross'] = '40.00'
    if (przypadek === 'inne pozycje') f['positions'] = [{ ...migawka.positions[0], product_id: 102 }, migawka.positions[1]]
    if (przypadek === 'brak WZ') api.dokumenty.length = 0
    if (przypadek === 'brak migawki') await db.invoiceAttempt.update({ where: { id: p.id }, data: { payload: [] } })
    expect(await resolveUnknownInvoices(db, new FakturyFakturowni(db, api.klient()), { now: T0 })).toMatchObject({ errors: 1, retried: 0 })
    expect(await db.invoiceAttempt.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ state: 'UNKNOWN', wfirmaDocId: null })
    expect(await db.alert.count({ where: { ref: id, closedAt: null } })).toBe(1)
    expect(zakazaneZapisy(api)).toEqual([])
  })
})

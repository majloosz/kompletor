// Rezerwacje w Fakturowni na atrapie API: jedna rezerwacja na zamówienie (także po awarii między POST a zapisem id),
// tylko towar z podzbioru, sprawdzone zwolnienie (cudzy dokument nie jest usuwany). Dane fikcyjne.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { parseUstawieniaFakturowni } from '@/lib/fakturownia/ustawienia'
import { BladRezerwacji, numerRezerwacji, zarezerwuj, zwolnij } from '@/lib/fakturownia/rezerwacje'
import { ingestOrder } from '@/lib/rdzen/zamowienia'
import { DEFAULT_WAREHOUSE } from '@/lib/rdzen/stan'
import { testDb, truncateAll } from './db'
import { AtrapaFakturowni } from './fakturownia-atrapa'
import { order, product, seedBase } from './rdzen-fixtures'

const db = testDb()
afterAll(() => db.$disconnect())

const u = (o: Record<string, unknown> = {}) => parseUstawieniaFakturowni({ fakturownia: { magazynId: 30115, produkty: ['bombka-1', 'szyszki-kg'], rezerwacje: true, suchyPrzebieg: false, ...o } })
const indeks = new Map([['bombka-1', 101], ['szyszki-kg', 105]])

async function zamowienie(): Promise<string> {
  const a = await product(db, 'BOMBKA-1', 10)
  const b = await product(db, 'POZA-LISTA', 10)
  const c = await product(db, 'SZYSZKI-KG', 5000, { unit: 'KG' })
  const r = await ingestOrder(db, order([{ productId: a, qty: 2 }, { productId: b, qty: 1 }, { productId: c, qty: 1500 }]))
  return r.orderId!
}

describe('Fakturownia: rezerwacje', () => {
  let api: AtrapaFakturowni
  beforeEach(async () => {
    await truncateAll(db)
    await seedBase(db)
    await db.warehouse.updateMany({ where: { id: DEFAULT_WAREHOUSE }, data: { stockSource: 'KOMPLETOR', wfirmaWarehouseId: null } })
    api = new AtrapaFakturowni()
  })

  it('tworzy res REZ/<id> z towarem z podzbioru (kg), drugi przebieg nic nie wysyła', async () => {
    const id = await zamowienie()
    expect(await zarezerwuj(db, api.klient(), id, u(), indeks)).toBe('UTWORZONA')
    expect(api.dokumenty).toHaveLength(1)
    expect(api.dokumenty[0]).toMatchObject({ kind: 'res', number: numerRezerwacji(id), warehouse_id: 30115, warehouse_actions: [{ product_id: 101, quantity: 2 }, { product_id: 105, quantity: 1.5 }] })
    const w = await db.fakturowniaRezerwacja.findFirstOrThrow({ where: { orderId: id } })
    expect(w).toMatchObject({ stan: 'AKTYWNA', docId: String(api.dokumenty[0]!['id']) })
    const n = api.zadania.length
    expect(await zarezerwuj(db, api.klient(), id, u(), indeks)).toBe('JUZ_JEST')
    expect(api.zadania.length).toBe(n)
  })

  it('po awarii (wiersz TWORZENIE, dokument już jest) znajduje dokument po numerze zamiast drugiego POST', async () => {
    const id = await zamowienie()
    await db.fakturowniaRezerwacja.create({ data: { orderId: id, numer: numerRezerwacji(id), pozycje: { '101': 2, '105': 1.5 } } })
    api.dokumenty.push({ id: 77, kind: 'res', number: numerRezerwacji(id), warehouse_id: 30115, warehouse_actions: [{ product_id: 101, quantity: '2.0' }, { product_id: 105, quantity: '1.5' }] })
    expect(await zarezerwuj(db, api.klient(), id, u(), indeks)).toBe('ZNALEZIONA')
    expect(api.zadania.filter((z) => z.metoda === 'POST')).toHaveLength(0)
    expect(await db.fakturowniaRezerwacja.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ stan: 'AKTYWNA', docId: '77' })
  })

  it('suchy przebieg: bez wywołań zapisu i bez wiersza', async () => {
    const id = await zamowienie()
    expect(await zarezerwuj(db, api.klient(), id, u({ suchyPrzebieg: true }), indeks)).toBe('SUCHY')
    expect(api.zadania).toHaveLength(0)
    expect(await db.fakturowniaRezerwacja.count()).toBe(0)
  })

  it('zwolnienie: sprawdza dokument, usuwa, potwierdza 404; ponowienie bez wywołań', async () => {
    const id = await zamowienie()
    await zarezerwuj(db, api.klient(), id, u(), indeks)
    expect(await zwolnij(db, api.klient(), id, u())).toBe('ZWOLNIONA')
    expect(api.dokumenty).toHaveLength(0)
    expect(await db.fakturowniaRezerwacja.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ stan: 'ZWOLNIONA' })
    const n = api.zadania.length
    expect(await zwolnij(db, api.klient(), id, u())).toBe('JUZ_ZWOLNIONA')
    expect(api.zadania.length).toBe(n)
  })

  it('dokument w innym magazynie albo powiązany z WZ: nie usuwa', async () => {
    const id = await zamowienie()
    await zarezerwuj(db, api.klient(), id, u(), indeks)
    api.dokumenty[0]!['warehouse_document_id'] = 555
    await expect(zwolnij(db, api.klient(), id, u())).rejects.toBeInstanceOf(BladRezerwacji)
    api.dokumenty[0]!['warehouse_document_id'] = null
    api.dokumenty[0]!['warehouse_id'] = 1
    await expect(zwolnij(db, api.klient(), id, u())).rejects.toThrow('nie jest rezerwacją')
    expect(api.zadania.filter((z) => z.metoda === 'DELETE')).toHaveLength(0)
  })

  it('dokument zniknął bez naszego usunięcia: błąd trwały (mógł zostać zamieniony na WZ)', async () => {
    const id = await zamowienie()
    await zarezerwuj(db, api.klient(), id, u(), indeks)
    api.dokumenty.length = 0
    await expect(zwolnij(db, api.klient(), id, u())).rejects.toMatchObject({ trwaly: true })
  })
})

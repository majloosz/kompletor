// Rezerwacje w Fakturowni na atrapie API: jedna rezerwacja na zamówienie (także po awarii między POST a zapisem id),
// tylko towar z podzbioru, sprawdzone zwolnienie (cudzy dokument nie jest usuwany). Dane fikcyjne.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { parseUstawieniaFakturowni } from '@/lib/fakturownia/ustawienia'
import { BladRezerwacji, numerRezerwacji, zarezerwuj, zwolnij } from '@/lib/fakturownia/rezerwacje'
import { KlientFakturowni, kluczKontaFakturowni } from '@/lib/fakturownia/klient'
import { cancelOrder, ingestOrder } from '@/lib/rdzen/zamowienia'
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
    expect(w).toMatchObject({ stan: 'AKTYWNA', docId: String(api.dokumenty[0]!['id']), providerAccountKey: kluczKontaFakturowni(api.klient()) })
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
    expect(await db.fakturowniaRezerwacja.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ stan: 'AKTYWNA', docId: '77', providerAccountKey: null })
  })

  it('KOMP-16: inne konto nie przejmuje zapisanej rezerwacji', async () => {
    const id = await zamowienie()
    await zarezerwuj(db, api.klient(), id, u(), indeks)
    const przed = await db.fakturowniaRezerwacja.findFirstOrThrow({ where: { orderId: id } })
    const zadania = api.zadania.length
    const inneKonto = new KlientFakturowni({ subdomena: 'inny-sklep', token: 't', minIntervalMs: 0, fetch: (url, init) => api.fetch(url, init) })
    expect(await zarezerwuj(db, inneKonto, id, u(), indeks)).toBe('WSTRZYMANA')
    expect(await zwolnij(db, inneKonto, id, u(), indeks)).toBe('WSTRZYMANA')
    expect(api.zadania).toHaveLength(zadania)
    expect(await db.fakturowniaRezerwacja.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ providerAccountKey: przed.providerAccountKey, docId: przed.docId })
  })

  it('KOMP-11: po utracie odpowiedzi i restarcie pusta lista nie zezwala na drugi POST', async () => {
    const id = await zamowienie()
    let ukryta = true
    const klient = () => new KlientFakturowni({ subdomena: 'test', token: 't', minIntervalMs: 0, fetch: async (url, init) => {
      if (new URL(url).pathname === '/warehouse_documents.json') {
        if (init?.method === 'GET' && ukryta) return Response.json([])
        if (init?.method === 'POST' && !api.dokumenty.length) {
          await api.fetch(url, init)
          throw new TypeError('połączenie zerwane po przyjęciu rezerwacji')
        }
      }
      return api.fetch(url, init)
    } })
    await expect(zarezerwuj(db, klient(), id, u(), indeks)).rejects.toThrow()
    for (let i = 0; i < 2; i++) {
      await zarezerwuj(db, klient(), id, u(), indeks).catch(() => undefined)
      expect(api.zadania.filter((z) => z.metoda === 'POST')).toHaveLength(1)
    }
    ukryta = false
    expect(await zarezerwuj(db, klient(), id, u(), indeks)).toBe('ZNALEZIONA')
    expect(await db.fakturowniaRezerwacja.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ stan: 'AKTYWNA', docId: String(api.dokumenty[0]?.['id']) })
  })

  it('KOMP-11: anulowanie z nieznanym skutkiem POST nie potwierdza zwolnienia bez ID', async () => {
    const id = await zamowienie()
    await db.fakturowniaRezerwacja.create({ data: { orderId: id, numer: numerRezerwacji(id), pozycje: { '101': 2, '105': 1.5 } } })
    await cancelOrder(db, id)
    await zwolnij(db, api.klient(), id, u(), indeks).catch(() => undefined)
    expect(await db.fakturowniaRezerwacja.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ stan: 'TWORZENIE', docId: null })
    expect(api.zadania.filter((z) => z.metoda === 'DELETE')).toHaveLength(0)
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
    await cancelOrder(db, id)
    expect(await zwolnij(db, api.klient(), id, u(), indeks)).toBe('ZWOLNIONA')
    expect(api.dokumenty).toHaveLength(0)
    expect(await db.fakturowniaRezerwacja.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ stan: 'ZWOLNIONA' })
    const n = api.zadania.length
    expect(await zwolnij(db, api.klient(), id, u(), indeks)).toBe('JUZ_ZWOLNIONA')
    expect(api.zadania.length).toBe(n)
  })

  it('dokument w innym magazynie albo powiązany z WZ: nie usuwa', async () => {
    const id = await zamowienie()
    await zarezerwuj(db, api.klient(), id, u(), indeks)
    await cancelOrder(db, id)
    api.dokumenty[0]!['warehouse_document_id'] = 555
    await expect(zwolnij(db, api.klient(), id, u(), indeks)).rejects.toBeInstanceOf(BladRezerwacji)
    api.dokumenty[0]!['warehouse_document_id'] = null
    api.dokumenty[0]!['warehouse_id'] = 1
    await expect(zwolnij(db, api.klient(), id, u(), indeks)).rejects.toThrow('nie jest rezerwacją')
    expect(api.zadania.filter((z) => z.metoda === 'DELETE')).toHaveLength(0)
  })

  it.each(['dwa dokumenty', 'inne ilości'] as const)('KOMP-11: po anulowaniu nie usuwa, gdy %s', async (przypadek) => {
    const id = await zamowienie()
    await zarezerwuj(db, api.klient(), id, u(), indeks)
    await cancelOrder(db, id)
    if (przypadek === 'dwa dokumenty') api.dokumenty.push({ ...api.dokumenty[0], id: 700 })
    else api.dokumenty[0]!['warehouse_actions'] = [{ product_id: 101, quantity: 3 }, { product_id: 105, quantity: '1.5' }]
    await expect(zwolnij(db, api.klient(), id, u(), indeks)).rejects.toMatchObject({ trwaly: true })
    expect(api.zadania.filter((z) => z.metoda === 'DELETE')).toHaveLength(0)
    expect(await db.fakturowniaRezerwacja.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ stan: 'AKTYWNA' })
  })

  it('KOMP-11: ponownie sprawdza zamówienie, które anulowano podczas odczytu rezerwacji', async () => {
    const id = await zamowienie()
    let sprawdzone = false
    const klient = new KlientFakturowni({ subdomena: 'test', token: 't', minIntervalMs: 0, fetch: async (url, init) => {
      if (!sprawdzone && new URL(url).pathname === '/warehouse_documents.json' && init?.method === 'GET') {
        sprawdzone = true
        await cancelOrder(db, id)
      }
      return api.fetch(url, init)
    } })
    expect(await zarezerwuj(db, klient, id, u(), indeks)).toBe('WSTRZYMANA')
    expect(api.zadania.filter((z) => z.metoda === 'POST')).toHaveLength(0)
    expect(await db.fakturowniaRezerwacja.count()).toBe(0)
  })

  it('KOMP-11: utrata odpowiedzi DELETE rozstrzyga się po ID, bez drugiego DELETE', async () => {
    const id = await zamowienie()
    await zarezerwuj(db, api.klient(), id, u(), indeks)
    await cancelOrder(db, id)
    const klient = new KlientFakturowni({ subdomena: 'test', token: 't', minIntervalMs: 0, fetch: async (url, init) => {
      const r = await api.fetch(url, init)
      if (init?.method === 'DELETE') throw new TypeError('połączenie zerwane po usunięciu')
      return r
    } })
    await expect(zwolnij(db, klient, id, u(), indeks)).rejects.toThrow('błąd połączenia')
    expect(await db.fakturowniaRezerwacja.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ stan: 'ZWALNIANIE' })
    expect(await zwolnij(db, api.klient(), id, u(), indeks)).toBe('ZWOLNIONA')
    expect(api.zadania.filter((z) => z.metoda === 'DELETE')).toHaveLength(1)
    expect(api.dokumenty).toEqual([])
  })

  it('dokument zniknął bez naszego usunięcia: błąd trwały (mógł zostać zamieniony na WZ)', async () => {
    const id = await zamowienie()
    await zarezerwuj(db, api.klient(), id, u(), indeks)
    await cancelOrder(db, id)
    api.dokumenty.length = 0
    await expect(zwolnij(db, api.klient(), id, u(), indeks)).rejects.toMatchObject({ trwaly: true })
  })
})

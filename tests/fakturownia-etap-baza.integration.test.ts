import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { KlientFakturowni, kluczKontaFakturowni } from '@/lib/fakturownia/klient'
import { zapiszOczekiwanieNaDokument } from '@/lib/fakturownia/etap-dokumentu'
import { ingestOrder } from '@/lib/rdzen/zamowienia'
import { DEFAULT_WAREHOUSE } from '@/lib/rdzen/stan'
import { ORG_A, ORG_B, testDb, truncateAll } from './db'
import { order, product, seedBase } from './rdzen-fixtures'

const db = testDb()
const dbB = testDb({ organizationId: ORG_B })
const konto = 'a'.repeat(64)
afterAll(async () => { await db.$disconnect(); await dbB.$disconnect() })

async function przygotuj(rezId: string, klient: PrismaClient = db, kontoRezerwacji = konto) {
  const p = await product(klient, `BOMBKA-${rezId}`, 10)
  const { orderId } = await ingestOrder(klient, order([{ productId: p, qty: 2 }]))
  const id = orderId!
  const shipment = await klient.shipment.create({ data: {
    orderId: id, packageNo: 1, reference: `PACZKA-${rezId}`, adapterKey: 'shipx', carrier: 'PACZKOMATY', state: 'UTWORZONA',
  } })
  await klient.fakturowniaRezerwacja.create({ data: {
    orderId: id, numer: `REZ/${id}`, docId: rezId, stan: 'AKTYWNA', pozycje: { '101': 2 }, providerAccountKey: kontoRezerwacji,
  } })
  return { orderId: id, shipmentId: shipment.id }
}

function dane(ref: { orderId: string; shipmentId: string }, rezId: string) {
  return { ...ref, packageNo: 1, localWarehouseId: DEFAULT_WAREHOUSE, providerAccountKey: konto, warehouseId: 30115, rezId, snapshot: { wersja: 1 }, snapshotDigest: 'testowy-skrot' }
}

describe('Fakturownia: ograniczenia etapu dokumentu (KOMP-16)', () => {
  beforeEach(async () => { await truncateAll(db); await seedBase(db); await seedBase(dbB) })

  it('po zapisaniu etykiety zapisuje jeden etap, wyłącznie po odczytach Fakturowni (KOMP-16)', async () => {
    const odczyty: string[] = []
    const api = new KlientFakturowni({ subdomena: 'przyklad', token: 'test', minIntervalMs: 0, proby: 1, fetch: async (url, init) => {
      const adres = new URL(String(url))
      odczyty.push(`${init?.method ?? 'GET'} ${adres.pathname}`)
      if (adres.pathname === '/warehouse_documents/49.json') return Response.json({ id: 49, kind: 'res', warehouse_id: 30115 })
      return Response.json(adres.searchParams.get('page') === '1' ? [{ id: 1018, warehouse_document_id: 49, product_id: 101, quantity: 2 }] : [])
    } })
    const a = await przygotuj('49', db, kluczKontaFakturowni(api))
    const zapisz = () => zapiszOczekiwanieNaDokument(db, api, a.orderId, 30115, ['BOMBKA-49'], new Map([['bombka-49', 101]]))
    expect(await zapisz()).toBe(false)
    expect(odczyty).toEqual([])
    await db.shipment.update({ where: { id: a.shipmentId }, data: {
      trackingNumber: '630123456789012345678901', labelFormat: 'PDF', labelFetchedAt: new Date(),
      labelCiphertext: Buffer.from([8]), labelIv: Buffer.alloc(12), labelAuthTag: Buffer.alloc(16), labelKeyVersion: 1,
    } })
    expect(await zapisz()).toBe(true)
    expect(await zapisz()).toBe(false)
    expect(odczyty).toEqual(['GET /warehouse_documents/49.json', 'GET /warehouse_actions.json', 'GET /warehouse_actions.json'])
    expect(await db.fakturowniaDokument.findMany({ where: { orderId: a.orderId } })).toMatchObject([{ shipmentId: a.shipmentId, rezId: '49', state: 'OCZEKUJE_NA_WZ' }])
  })

  // Decyzja Miłosza 21.12.2026 (luka opisana w PR #79): poza obiegiem ZK dokument blokują tylko braki otwarte. Brak
  // cofnięty („Jednak jest”, RESOLVED) albo zamknięty korektą ilości (CANCELLED) nie zatrzymuje „Generowania dokumentu”.
  it('poza obiegiem ZK braki zamknięte (cofnięty, anulowany) nie blokują dokumentu, otwarty blokuje', async () => {
    const api = new KlientFakturowni({ subdomena: 'przyklad', token: 'test', minIntervalMs: 0, proby: 1, fetch: async (url) => {
      const adres = new URL(String(url))
      if (adres.pathname === '/warehouse_documents/61.json') return Response.json({ id: 61, kind: 'res', warehouse_id: 30115 })
      return Response.json(adres.searchParams.get('page') === '1' ? [{ id: 1061, warehouse_document_id: 61, product_id: 101, quantity: 2 }] : [])
    } })
    const a = await przygotuj('61', db, kluczKontaFakturowni(api))
    await db.shipment.update({ where: { id: a.shipmentId }, data: {
      trackingNumber: '630123456789012345678961', labelFormat: 'PDF', labelFetchedAt: new Date(),
      labelCiphertext: Buffer.from([8]), labelIv: Buffer.alloc(12), labelAuthTag: Buffer.alloc(16), labelKeyVersion: 1,
    } })
    const linia = await db.orderLine.findFirstOrThrow({ where: { orderId: a.orderId }, select: { id: true, productId: true } })
    const brak = (state: 'OPEN' | 'RESOLVED' | 'CANCELLED') => db.shortage.create({ data: { orderId: a.orderId, orderLineId: linia.id, productId: linia.productId!, qtyBase: 1, state } })
    const zapisz = () => zapiszOczekiwanieNaDokument(db, api, a.orderId, 30115, ['BOMBKA-61'], new Map([['bombka-61', 101]]))
    const otwarty = await brak('OPEN')
    expect(await zapisz()).toBe(false)
    expect(await db.fakturowniaDokument.count({ where: { orderId: a.orderId } })).toBe(0)
    // „Jednak jest”: brak cofnięty; drugi brak zamknięty korektą ilości
    await db.shortage.update({ where: { id: otwarty.id }, data: { state: 'RESOLVED', resolvedAt: new Date() } })
    await brak('CANCELLED')
    expect(await zapisz()).toBe(true)
    expect(await zapisz()).toBe(false)
    expect(await db.fakturowniaDokument.findMany({ where: { orderId: a.orderId } })).toMatchObject([{ shipmentId: a.shipmentId, rezId: '61', state: 'OCZEKUJE_NA_WZ' }])
  })

  it('wiąże rezerwację i przesyłkę z tym samym zamówieniem i paczką', async () => {
    const a = await przygotuj('41')
    const b = await przygotuj('42')
    const innaPaczka = await db.shipment.create({ data: {
      orderId: a.orderId, packageNo: 2, reference: 'PACZKA-41-2', adapterKey: 'shipx', carrier: 'PACZKOMATY', state: 'UTWORZONA',
    } })
    await expect(db.fakturowniaDokument.create({ data: { ...dane(a, '41'), shipmentId: b.shipmentId } })).rejects.toThrow()
    await expect(db.fakturowniaDokument.create({ data: { ...dane(a, '41'), shipmentId: innaPaczka.id } })).rejects.toThrow()
    await expect(db.fakturowniaDokument.create({ data: dane(a, '42') })).rejects.toThrow()
    await expect(db.fakturowniaDokument.create({ data: dane(a, '41') })).resolves.toMatchObject({ orderId: a.orderId, shipmentId: a.shipmentId })
  })

  it('nie przyjmuje częściowego dowodu WZ ani zakończenia bez dokumentów', async () => {
    const a = await przygotuj('51')
    const base = dane(a, '51')
    await expect(db.fakturowniaDokument.create({ data: { ...base, wzId: '81' } })).rejects.toThrow()
    await expect(db.fakturowniaDokument.create({ data: { ...base, state: 'OCZEKUJE_NA_SPRZEDAZ' } })).rejects.toThrow()
    await expect(db.fakturowniaDokument.create({ data: { ...base, state: 'UZGODNIONY' } })).rejects.toThrow()
    await expect(db.fakturowniaDokument.create({ data: { ...base, saleId: '91' } })).rejects.toThrow()
    await expect(db.fakturowniaDokument.create({ data: base })).resolves.toMatchObject({ state: 'OCZEKUJE_NA_WZ' })
  })

  it('nie pozwala użyć rezerwacji starszej niż przypisanie konta', async () => {
    const a = await przygotuj('61')
    await db.fakturowniaRezerwacja.updateMany({ where: { orderId: a.orderId }, data: { providerAccountKey: null } })
    await expect(db.fakturowniaDokument.create({ data: dane(a, '61') })).rejects.toThrow()
  })

  it('RLS ukrywa sprawę innej firmy i odrzuca zapis z jej identyfikatorem', async () => {
    const a = await przygotuj('71')
    const b = await przygotuj('72', dbB)
    await db.fakturowniaDokument.create({ data: dane(a, '71') })
    expect(await dbB.fakturowniaDokument.findMany()).toEqual([])
    expect(await dbB.fakturowniaDokument.updateMany({ where: { orderId: a.orderId }, data: { reviewReason: 'obca firma' } })).toMatchObject({ count: 0 })
    await expect(dbB.fakturowniaDokument.create({ data: { ...dane(b, '72'), organizationId: ORG_A } })).rejects.toThrow()
  })

  it('jedno konto nie może przypisać tej samej WZ dwóm firmom, również równocześnie', async () => {
    const a = await przygotuj('81')
    const b = await przygotuj('82', dbB)
    const proof = { wzId: '913', wzOperatorId: 'magazynier', wzConfirmedAt: new Date('2026-10-15T08:00:00Z'), wzVerification: 'OSWIADCZENIE_OPERATORA' as const, state: 'OCZEKUJE_NA_SPRZEDAZ' as const }
    const wyniki = await Promise.allSettled([
      db.fakturowniaDokument.create({ data: { ...dane(a, '81'), ...proof } }),
      dbB.fakturowniaDokument.create({ data: { ...dane(b, '82'), ...proof } }),
    ])
    expect(wyniki.filter((w) => w.status === 'fulfilled')).toHaveLength(1)
    expect(wyniki.filter((w) => w.status === 'rejected')).toHaveLength(1)
  })

  it('różne konta mogą używać tych samych identyfikatorów dokumentów', async () => {
    const inneKonto = 'b'.repeat(64)
    const a = await przygotuj('91')
    const b = await przygotuj('91', dbB, inneKonto)
    const proof = { wzId: '914', wzOperatorId: 'magazynier', wzConfirmedAt: new Date('2026-10-15T08:00:00Z'), wzVerification: 'OSWIADCZENIE_OPERATORA' as const, state: 'OCZEKUJE_NA_SPRZEDAZ' as const }
    await db.fakturowniaDokument.create({ data: { ...dane(a, '91'), ...proof } })
    await expect(dbB.fakturowniaDokument.create({ data: { ...dane(b, '91'), providerAccountKey: inneKonto, ...proof } })).resolves.toMatchObject({ wzId: '914' })
  })
})

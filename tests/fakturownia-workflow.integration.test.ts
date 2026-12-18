// Workflow Miłosza (18.12.2026, docs/plan-obiegu-zamowien.md „Workflow docelowy”): ZK → RES → realizacja u kuriera
// albo „Błąd”; po nadaniu dokument; błąd dokumentu → „Błąd”; numer przesyłki do sklepu po „Wysłane”.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { defaultRegistry } from '@/lib/adaptery/domyslne'
import { dokumentyZFormularza, programyDoWyboru, zapiszDokumentySprzedazy } from '@/lib/dokumenty/zapis'
import { stanObieguZk } from '@/lib/fakturownia/obieg-zk'
import { nadanieCzekaNaDokument, oznaczBladDokumentuZk, oznaczGenerowanieDokumentuZk, ZDARZENIE_STATUSU_ZK } from '@/lib/fakturownia/statusy-obiegu'
import { przebiegFakturowni } from '@/lib/fakturownia/zadanie'
import { fakturowniaZFormularza } from '@/lib/fakturownia/zapis'
import { packOrder } from '@/lib/rdzen/rozchod'
import { STATUS_BLAD, STATUS_GENEROWANIE_DOKUMENTU, STATUS_ZK } from '@/lib/rdzen/statusy'
import { ingestOrder } from '@/lib/rdzen/zamowienia'
import { ORG_A, testDb, truncateAll } from './db'
import { AtrapaFakturowni } from './fakturownia-atrapa'
import { ACC, order, product, seedBase, T0 } from './rdzen-fixtures'

const db = testDb()
const env = { APP_ENCRYPTION_KEY: 'aa'.repeat(32), CUSTOMER_DATA_KEYS: '1:' + 'b'.repeat(64), EKRANY_PRACA: '1' }
afterAll(() => db.$disconnect())

async function przygotuj(statusyBledu = true) {
  await truncateAll(db)
  await seedBase(db)
  await db.warehouse.updateMany({ data: { stockSource: 'KOMPLETOR', wfirmaWarehouseId: null } })
  await db.channelConfig.updateMany({ where: { OR: [ACC.WOO_SD, ACC.EMPIK] }, data: { statusMode: 'PRACA' } })
  const form = new FormData()
  for (const [k, v] of Object.entries({
    program: 'fakturownia.v1', wystawiajPrzy: 'SPAKOWANE', rodzaj: 'faktura', fakturyWlaczonePole: 'tak', fakturowniaPole: 'tak',
    'fakturownia.magazynId': '30115', 'fakturownia.dzialId': '7', 'fakturownia.subdomena': 'test', 'fakturownia.token': 'test',
    'fakturownia.rezerwacje': 'tak', 'fakturownia.obiegZk': 'tak', 'fakturownia.tryb': 'zapis',
    'fakturownia.produkty': 'SKU-A',
  })) form.set(k, v)
  await zapiszDokumentySprzedazy(db, { zrodlo: null, dokumenty: dokumentyZFormularza(form) }, 'test', programyDoWyboru(defaultRegistry().list()),
    { env, now: T0, fakturownia: fakturowniaZFormularza(form)! })
  // truncateAll zakłada preset firmy z domyślnymi statusami (m.in. SPAKOWANE) — workflow testujemy na dokładnym zestawie.
  await db.orderStatusDef.deleteMany()
  await db.orderStatusDef.createMany({ data: [
    { key: STATUS_ZK, name: 'ZK', baseStatus: 'DO_REALIZACJI', sortOrder: 10 },
    { key: 'DO_REALIZACJI_INPOST', name: 'Do realizacji InPost', baseStatus: 'DO_REALIZACJI', carriers: ['PACZKOMATY', 'INPOST_KURIER'], sortOrder: 20 },
    { key: 'DO_REALIZACJI_POZOSTALE', name: 'Do realizacji Pozostałe', baseStatus: 'DO_REALIZACJI', sortOrder: 30 },
    { key: 'SPAKOWANE', name: 'Spakowane', baseStatus: 'SPAKOWANE', sortOrder: 40 },
    ...(statusyBledu ? [
      { key: STATUS_BLAD, name: 'Błąd', baseStatus: 'DO_REALIZACJI' as const, color: 'czerwony', sortOrder: 50 },
      { key: STATUS_GENEROWANIE_DOKUMENTU, name: 'Generowanie dokumentu', baseStatus: 'SPAKOWANE' as const, color: 'turkusowy', sortOrder: 60 },
    ] : []),
  ] })
}

const przebieg = (api: AtrapaFakturowni) => przebiegFakturowni(db, { organizationId: ORG_A, now: T0, secrets: { env, envFallback: false }, fetch: api.fetch.bind(api), minIntervalMs: 0 })
const status = (id: string) => db.order.findUniqueOrThrow({ where: { id }, select: { status: true, companyStatus: true } })
const posty = (api: AtrapaFakturowni) => api.zadania.filter((z) => z.metoda === 'POST').length

describe('krok 1: ZK → rezerwacja → realizacja u kuriera albo Błąd', () => {
  beforeEach(() => przygotuj())

  it('brak towaru w Fakturowni → „Błąd”, po poprawce jeden RES i realizacja u przewoźnika', async () => {
    const api = new AtrapaFakturowni()
    const a = await product(db, 'SKU-A', 10)
    const id = (await ingestOrder(db, order([{ productId: a, qty: 1 }], { deliveryMethod: 'Paczkomaty InPost' }), { now: T0 })).orderId!
    expect(await status(id)).toEqual({ status: 'DO_REALIZACJI', companyStatus: STATUS_ZK })

    expect(await przebieg(api)).toMatchObject({ rezerwacje: { BLAD: 1 } })
    expect(await status(id)).toEqual({ status: 'DO_REALIZACJI', companyStatus: STATUS_BLAD })
    expect(posty(api)).toBe(0)
    // drugi przebieg bez poprawki: dalej błąd, bez drugiego wpisu w historii
    await przebieg(api)
    expect(await db.orderEvent.count({ where: { orderId: id, kind: ZDARZENIE_STATUSU_ZK } })).toBe(1)

    api.towary.push({ id: 101, code: 'SKU-A' })
    expect(await przebieg(api)).toMatchObject({ rezerwacje: { UTWORZONA: 1 }, doRealizacji: 1, bledy: [] })
    expect(await stanObieguZk(db, id)).toMatchObject({ stan: 'POTWIERDZONA' })
    const carrier = (await db.order.findUniqueOrThrow({ where: { id }, select: { carrier: true } })).carrier
    expect(await status(id)).toEqual({ status: 'DO_REALIZACJI', companyStatus: carrier === 'PACZKOMATY' || carrier === 'INPOST_KURIER' ? 'DO_REALIZACJI_INPOST' : 'DO_REALIZACJI_POZOSTALE' })

    // ponowienie po sukcesie nic nie dubluje
    expect(await przebieg(api)).toMatchObject({ bledy: [] })
    expect(posty(api)).toBe(1)
    expect(await db.fakturowniaRezerwacja.count({ where: { orderId: id } })).toBe(1)
  })

  it.each([0, 1])('brak lokalnego towaru (stan %i) oznacza Błąd bez częściowego RES', async (stan) => {
    const api = new AtrapaFakturowni()
    api.towary.push({ id: 101, code: 'SKU-A' })
    const a = await product(db, 'SKU-A', stan)
    const id = (await ingestOrder(db, order([{ productId: a, qty: 2 }]), { now: T0 })).orderId!
    expect(await przebieg(api)).toMatchObject({ rezerwacje: { BLAD: 1 } })
    expect(await status(id)).toEqual({ status: 'DO_REALIZACJI', companyStatus: STATUS_BLAD })
    expect(posty(api)).toBe(0)
    expect((await stanObieguZk(db, id))?.powod).toContain('przydział całego towaru')
  })

  it('przesyłka utworzona w ZK przed RES nie uruchamia dokumentu ani błędu', async () => {
    const api = new AtrapaFakturowni()
    api.towary.push({ id: 101, code: 'SKU-A' })
    const id = (await ingestOrder(db, order([{ offerExternalId: '1', sku: 'SKU-A', qty: 1 }]), { now: T0 })).orderId!
    await db.shipment.create({ data: {
      orderId: id, packageNo: 1, reference: 'ZK-1', adapterKey: 'shipx', carrier: 'PACZKOMATY',
      state: 'UTWORZONA', trackingNumber: '123456', labelFetchedAt: T0,
    } })
    expect(await status(id)).toEqual({ status: 'DO_REALIZACJI', companyStatus: STATUS_ZK })
    expect(await db.reservation.count({ where: { orderId: id } })).toBe(0)
    expect(await przebieg(api)).toMatchObject({ rezerwacje: { UTWORZONA: 1 }, bledy: [] })
    expect(await db.fakturowniaDokument.count({ where: { orderId: id } })).toBe(0)
    expect((await status(id)).companyStatus).not.toBe(STATUS_BLAD)
  })

  it('nieopłacony przelew z RES zostaje w ZK do wpłaty', async () => {
    const api = new AtrapaFakturowni()
    api.towary.push({ id: 101, code: 'SKU-A' })
    const a = await product(db, 'SKU-A', 10)
    const id = (await ingestOrder(db, order([{ productId: a, qty: 1 }], { paymentState: 'UNPAID', paymentMethod: 'Przelew' }), { now: T0 })).orderId!
    expect(await status(id)).toEqual({ status: 'DO_REALIZACJI', companyStatus: STATUS_ZK })
    expect(await przebieg(api)).toMatchObject({ rezerwacje: { UTWORZONA: 1 }, bledy: [] })
    expect(await status(id)).toEqual({ status: 'DO_REALIZACJI', companyStatus: STATUS_ZK })
  })

  it('firma bez statusu „Błąd”: zamówienie zostaje w ZK jak dotąd', async () => {
    await przygotuj(false)
    const api = new AtrapaFakturowni()
    const a = await product(db, 'SKU-A', 10)
    const id = (await ingestOrder(db, order([{ productId: a, qty: 1 }]), { now: T0 })).orderId!
    expect(await przebieg(api)).toMatchObject({ rezerwacje: { BLAD: 1 } })
    expect(await status(id)).toEqual({ status: 'DO_REALIZACJI', companyStatus: STATUS_ZK })
  })
})

describe('kroki 2–3: dokument, Błąd i numer przesyłki do sklepu', () => {
  beforeEach(() => przygotuj())

  async function spakowane() {
    const api = new AtrapaFakturowni()
    api.towary.push({ id: 101, code: 'SKU-A' })
    const a = await product(db, 'SKU-A', 10)
    const id = (await ingestOrder(db, order([{ productId: a, qty: 1 }]), { now: T0 })).orderId!
    await przebieg(api)
    await packOrder(db, id)
    expect(await status(id)).toMatchObject({ status: 'SPAKOWANE' })
    return id
  }

  it('„Błąd” tylko w Spakowane, schodzi po postępie i nie zmienia etapu', async () => {
    const id = await spakowane()
    expect(await oznaczBladDokumentuZk(db, id, 'Allegro odrzuciło PDF')).toBe(true)
    expect(await oznaczBladDokumentuZk(db, id, 'Allegro odrzuciło PDF')).toBe(false)
    expect(await status(id)).toEqual({ status: 'SPAKOWANE', companyStatus: STATUS_BLAD })
    expect(await oznaczGenerowanieDokumentuZk(db, id, 'czeka na KSeF')).toBe(true)
    expect(await status(id)).toEqual({ status: 'SPAKOWANE', companyStatus: STATUS_GENEROWANIE_DOKUMENTU })
    expect(await oznaczGenerowanieDokumentuZk(db, id, 'czeka na KSeF')).toBe(false)
  })

  it('numer przesyłki czeka na dokument w obiegu ZK i wychodzi po „Wysłane”', async () => {
    const id = await spakowane()
    expect(await nadanieCzekaNaDokument(db, id)).toBe(true)
    await db.order.update({ where: { id }, data: { status: 'WYSLANE' } })
    expect(await nadanieCzekaNaDokument(db, id)).toBe(false)
    const empik = (await ingestOrder(db, order([{ productId: (await product(db, 'SKU-E', 5)), qty: 1 }], { channel: 'EMPIK' }), { now: T0 })).orderId!
    expect(await nadanieCzekaNaDokument(db, empik)).toBe(false)
  })
})

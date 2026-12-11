import { ALLEGRO_SECRETS as S } from '@/lib/adaptery/allegro'
import { writeAccountSecrets } from '@/lib/adaptery/rotacja-sekretow'
import { setSecret } from '@/lib/sekrety'
import { moveOrder } from '@/lib/rdzen/przejscia'
import { pdfFakturyZamowienia } from '@/lib/dokumenty/pdf'
import { API, AUTH, FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, FakeAllegroZapis, UA } from './allegro-zapis-atrapa'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { defaultRegistry } from '@/lib/adaptery/domyslne'
import { dokumentyZFormularza, programyDoWyboru, zapiszDokumentySprzedazy } from '@/lib/dokumenty/zapis'
import { fakturowniaZFormularza } from '@/lib/fakturownia/zapis'
import { przebiegFakturowni } from '@/lib/fakturownia/zadanie'
import { rozpakujPdf } from '@/lib/klienci/pdf-fakturowni'
import { PUSTY_REKORD } from '@/lib/klienci/rekord'
import { zapiszRekordKlienta } from '@/lib/klienci/zapis'
import { packOrder } from '@/lib/rdzen/rozchod'
import { anulujPrzesylke } from '@/lib/wysylka/nadanie'
import { sprawdzZmianeProgramuFakturowni } from '@/lib/fakturownia/zapis'
import { cancelOrder, ingestOrder } from '@/lib/rdzen/zamowienia'
import { ORG_A, testDb, truncateAll } from './db'
import { AtrapaFakturowni } from './fakturownia-atrapa'
import { ACC, order, product, seedBase, stockOf } from './rdzen-fixtures'

const db = testDb()
const env = { APP_ENCRYPTION_KEY: 'aa'.repeat(32), CUSTOMER_DATA_KEYS: '1:' + 'b'.repeat(64), CUSTOMER_LOOKUP_KEY: 'd'.repeat(64) }
const now = new Date('2026-10-15T10:00:00Z')
afterAll(() => db.$disconnect())

class Sklep extends AtrapaFakturowni {
  brakPdf = false
  ksef = false
  akceptacja = false
  dokumentyAllegro: unknown[] = []
  linki: unknown[] = []
  wysylki = 0
  utrataWz = false
  override async fetch(url: string, init?: RequestInit) {
    const { pathname, searchParams } = new URL(url)
    if (new URL(url).origin === API) {
      if (pathname.endsWith('/invoices')) return Response.json({ links: this.linki, invoices: this.dokumentyAllegro.map(invoiceNumber => ({
        invoiceNumber, id: 'fv', file: { uploadedAt: now.toISOString(), securityVerification: { status: this.akceptacja ? 'ACCEPTED' : 'WAITING' } },
      })) })
      this.wysylki++
      if (pathname.endsWith('/files')) {
        const form = init?.body as FormData
        const pdf = await (form.get('file') as Blob).text()
        if (!pdf.startsWith('%PDF-')) throw new Error('Zły PDF')
        this.dokumentyAllegro.push(form.get('invoiceNumber'))
        return Response.json({ id: 'fv' }, { status: 201 })
      }
      if (pathname.endsWith('/links')) {
        this.linki.push({ id: 'pa', ...JSON.parse(String(init?.body)) })
        throw new Error('Utrata odpowiedzi po zapisaniu linku')
      }
      throw new Error('Nieoczekiwany zasób Allegro')
    }
    if (this.brakPdf && pathname.endsWith('.pdf')) return new Response(null, { status: 503 })
    if (pathname === '/products/101.json') return Response.json(this.towary[0])
    if (pathname === '/clients.json') return Response.json([])
    if (searchParams.has('fields[invoice]')) return Response.json(this.ksef ? { gov_status: 'ok', gov_id: 'test' } : { gov_status: 'pending' })
    const res = await super.fetch(url, init)
    const f = this.faktury[0]
    if (f && init?.method === 'POST' && pathname === '/invoices.json') {
      const positions = f.positions as { total_price_gross: string }[]
      const brutto = positions.reduce((suma, p) => suma + Number(p.total_price_gross), 0)
      Object.assign(f, { price_gross: brutto.toFixed(2), client_id: 35, token: 'testowy' })
    }
    if (f && init?.method === 'POST' && pathname === '/warehouse_documents.json') {
      f.warehouse_document_id = this.dokumenty[0]?.id
      if (this.utrataWz) return new Response(null, { status: 500 })
    }
    return res
  }
}

beforeEach(async () => {
  await truncateAll(db)
  await seedBase(db)
  await db.warehouse.updateMany({ data: { stockSource: 'KOMPLETOR', wfirmaWarehouseId: null } })
  await db.channelConfig.updateMany({ where: ACC.WOO_SD, data: { statusMode: 'PRACA' } })
  const form = new FormData()
  for (const [k,v] of Object.entries({
    program: 'fakturownia.v1', wystawiajPrzy: 'SPAKOWANE', rodzaj: 'faktura', fakturyWlaczonePole: 'tak', fakturowniaPole: 'tak',
    'fakturownia.magazynId': '30115', 'fakturownia.dzialId': '7', 'fakturownia.subdomena': 'sklep-testowy', 'fakturownia.token': 'test',
    'fakturownia.rezerwacje': 'tak', 'fakturownia.obiegZk': 'tak', 'fakturownia.tryb': 'zapis',
    'fakturownia.paragonVat8Sku': 'BOMBKA-1',
    'fakturownia.wysylkaProduktId': '201', wysylkaStawka: '5',
  })) form.set(k, v)
  await zapiszDokumentySprzedazy(db, { zrodlo: null, dokumenty: dokumentyZFormularza(form) }, 'test', programyDoWyboru(defaultRegistry().list()),
    { env, now, fakturownia: fakturowniaZFormularza(form)! })
})

async function przygotuj(faktura = false, allegro = false, kosztWysylki = 0, wariant?: 'cod' | 'eur') {
  if (allegro) {
    await db.channelConfig.updateMany({ where: ACC.ALLEGRO, data: {
      adapterKey: 'allegro.zapis.v1', statusMode: 'PRACA', config: { apiUrl: API, authUrl: AUTH, userAgent: UA, zapisWlaczony: true },
    } })
    await setSecret(db, S.clientId, FAKE_CLIENT_ID, env, ACC.ALLEGRO)
    await setSecret(db, S.clientSecret, FAKE_CLIENT_SECRET, env, ACC.ALLEGRO)
    const pair = new FakeAllegroZapis().base.issuePair()
    await writeAccountSecrets(db, ACC.ALLEGRO, {
      [S.access]: pair.access, [S.refresh]: pair.refresh, [S.expiresAt]: new Date(Date.now() + 3600000).toISOString(),
    }, env)
  }
  const api = new Sklep()
  api.towary = [
    { id: 101, name: 'Bombka z karty', code: 'BOMBKA-1', tax: 23 },
    { id: 201, name: 'Opłata za dostawę kurierską', service: true, package: false, tax: 23 },
  ]
  const wykonaj = () => przebiegFakturowni(db, { organizationId: ORG_A, now, secrets: { env, envFallback: false }, fetch: api.fetch.bind(api), minIntervalMs: 0 })
  const p = await product(db, 'BOMBKA-1', 10)
  const totalGross = 20 + kosztWysylki
  const orderId = (await ingestOrder(db, order([{ productId: p, qty: 2 }], {
    channel: allegro ? 'ALLEGRO' : 'WOO_SD', totalGross, shippingCostGross: kosztWysylki, wantInvoiceNip: faktura,
    currency: wariant === 'eur' ? 'EUR' : 'PLN',
    ...(wariant === 'cod' ? { paymentState: 'COD' as const, paymentMethod: 'za pobraniem' }
      : { paidAt: new Date('2026-10-13T23:15:00Z'), paidAmount: totalGross }),
  }), { now })).orderId!
  await db.orderLine.updateMany({ where: { orderId }, data: { channelName: 'Bombka Woo', vatRate: wariant === 'eur' ? '19' : undefined } })
  await zapiszRekordKlienta(db, orderId, { ...PUSTY_REKORD,
    dostawa: { imieNazwisko: 'Jan Testowy', firma: null, ulica: 'Testowa 1', numerDomu: null, numerLokalu: null, kodPocztowy: '00-001', miasto: 'Testowo', kraj: wariant === 'eur' ? 'DE' : 'PL' },
    faktura: faktura ? { nazwa: 'Firma Testowa', nip: '5260001246', ulica: 'Testowa 1', kodPocztowy: '00-001', miasto: 'Testowo', kraj: 'PL' } : null,
    email: 'klient@example.test',
  }, { source: 'KANAL', fetchedAt: now, env })
  expect(await wykonaj()).toMatchObject({ rezerwacje: { UTWORZONA: 1 }, bledy: [] })
  await packOrder(db, orderId, { now })
  const s = await db.shipment.create({ data: {
    orderId, packageNo: 1, reference: 'PACZKA-1', adapterKey: 'shipx', carrier: 'PACZKOMATY', state: 'UTWORZONA', trackingNumber: '630123456789012345678901',
  } })
  expect((await wykonaj()).bledy).toEqual([])
  expect(api.faktury).toHaveLength(0)
  await db.shipment.update({ where: { id: s.id }, data: {
    labelFormat: 'PDF', labelFetchedAt: now, labelCiphertext: Buffer.from([8]), labelIv: Buffer.alloc(12), labelAuthTag: Buffer.alloc(16), labelKeyVersion: 1,
  } })
  const status = async () => (await db.order.findUniqueOrThrow({ where: { id: orderId } })).status
  return { api, wykonaj, orderId, p, status }
}

describe('Woo, od etykiety do dokumentu i rozchodu', () => {
  it('pobiera kartę płatnej dostawy, wystawia pozycję z ustawioną stawką i uzgadnia WZ bez usługi', async () => {
    const { api, wykonaj, status } = await przygotuj(false, false, 12.5)
    expect((await wykonaj()).bledy).toEqual([])
    expect(api.zadania).toContainEqual({ metoda: 'GET', sciezka: '/products/201.json' })
    expect(api.faktury).toMatchObject([{ price_gross: '32.50', positions: [
      { product_id: 101, quantity: '2' },
      { product_id: 201, name: 'Opłata za dostawę kurierską', quantity: '1', tax: '5', total_price_gross: '12.50' },
    ] }])
    expect(api.faktury[0]).not.toHaveProperty('wysylkaProduktId')
    expect(api.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 101, quantity: '2' }] }])
    expect(await status()).toBe('WYSLANE')
  })

  it('wstrzymuje dokument dla częściowego zamówienia i wyświetla przyczynę przy RES', async () => {
    const { api, wykonaj, orderId, status } = await przygotuj()
    await db.orderLine.updateMany({ where: { orderId }, data: { qtyRejected: 1 } })
    expect((await wykonaj()).bledy).toEqual([expect.stringContaining('kompletność paczki')])
    expect(await db.fakturowniaRezerwacja.findFirst({ where: { orderId } })).toMatchObject({
      stan: 'AKTYWNA', lastError: expect.stringContaining('Wstrzymano dokument'),
    })
    expect(api.faktury).toHaveLength(0)
    expect(await status()).toBe('SPAKOWANE')
  })

  it('przełączenie konta w cień nie pozwala ominąć rozpoczętej sprzedaży', async () => {
    const { api, wykonaj, orderId, status } = await przygotuj(true)
    await wykonaj()
    await db.channelConfig.updateMany({ where: ACC.WOO_SD, data: { statusMode: 'CIEN' } })
    api.ksef = true
    await wykonaj()
    await expect(moveOrder(db, orderId, 'DO_WYSLANIA')).rejects.toThrow('Obieg ZK')
    expect(await status()).toBe('SPAKOWANE')
    await db.channelConfig.updateMany({ where: ACC.WOO_SD, data: { statusMode: 'PRACA' } })
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(api.faktury).toHaveLength(1)
  })

  it('przy pobraniu nie rejestruje wpłaty przed rozliczeniem', async () => {
    const { api, wykonaj, status } = await przygotuj(false, false, 0, 'cod')
    expect((await wykonaj()).bledy).toEqual([])
    expect(api.faktury).toMatchObject([{ kind: 'receipt', payment_type: 'Opłata za pobraniem', paid: '0.00' }])
    expect(api.faktury[0]).not.toHaveProperty('paid_date')
    expect(await status()).toBe('WYSLANE')
  })

  it('dla sprzedaży w EUR bez NIP wybiera FS i zachowuje walutę', async () => {
    const { api, wykonaj, status } = await przygotuj(false, false, 0, 'eur')
    expect((await wykonaj()).bledy).toEqual([])
    expect(api.faktury).toMatchObject([{ kind: 'vat', currency: 'EUR', paid: '20.00', positions: [{ tax: '23' }], gov_save_and_send: false }])
    expect(await status()).toBe('WYSLANE')
  })

  it('po niedostępności PDF wznawia pobranie bez drugiej sprzedaży i WZ', async () => {
    const { api, wykonaj, status } = await przygotuj()
    api.brakPdf = true
    expect((await wykonaj()).bledy.length).toBeGreaterThan(0)
    expect(await status()).toBe('SPAKOWANE')
    api.brakPdf = false
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(api.faktury).toHaveLength(1)
    expect(api.dokumenty).toHaveLength(1)
  })

  it('po utracie odpowiedzi PA i WZ odzyskuje obie operacje, zapisuje PDF i wydaje tylko raz', async () => {
    const { api, wykonaj, orderId, p, status } = await przygotuj()
    api.bladFaktury = { status: 500, poZapisie: true }
    api.utrataWz = true
    const pierwszy = await wykonaj()
    expect(api.faktury, JSON.stringify(pierwszy)).toMatchObject([{ kind: 'receipt', payment_type: 'tpay', paid: '20.00', paid_date: '2026-10-14', department_id: 7,
      positions: [{ name: 'Bombka z karty', tax: '8' }], gov_save_and_send: false }])
    expect(await status()).toBe('SPAKOWANE')
    await wykonaj()
    expect(api.dokumenty).toMatchObject([{ kind: 'wz' }])
    expect(await status()).toBe('SPAKOWANE')
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect((await wykonaj()).bledy).toEqual([])
    const d = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    expect(d).toMatchObject({ state: 'UZGODNIONY', completedAt: expect.any(Date), pdfSavedAt: expect.any(Date) })
    expect(Buffer.from(rozpakujPdf(env, d), 'base64').toString()).toContain('%PDF-')
    expect(JSON.stringify(d.saleSnapshot)).not.toMatch(/Jan Testowy|Testowa 1|klient@example/)
    expect(await db.invoiceAttempt.findMany({ where: { orderId } })).toMatchObject([{ state: 'ISSUED', documentOnly: true, wfirmaDocId: d.saleId }])
    expect(api.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    expect(await stockOf(db, p)).toMatchObject({ physical: 8, reserved: 0 })
  })
  it('FS z NIP czeka na potwierdzenie KSeF bez ponownego zlecenia sprzedaży', async () => {
    const { api, wykonaj, status } = await przygotuj(true)
    const pierwszy = await wykonaj()
    expect(api.faktury, JSON.stringify(pierwszy)).toMatchObject([{ kind: 'vat', positions: [{ name: 'Bombka Woo', tax: '23' }], gov_save_and_send: true }])
    expect(await status()).toBe('SPAKOWANE')
    expect(api.zadania.some(x => x.sciezka.includes('.pdf'))).toBe(false)
    api.ksef = true
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(api.faktury).toHaveLength(1)
    expect(api.dokumenty).toHaveLength(1)
  })
  it('pozostawia RES i zatrzymuje sprzedaż gdy istnieje dokument o tym oid', async () => {
    const { api, wykonaj, status, orderId } = await przygotuj()
    api.faktury.push({ id: 301, oid: orderId + '/1/1', kind: 'receipt' })
    await wykonaj()
    expect(await status()).toBe('SPAKOWANE')
    expect(api.dokumenty).toMatchObject([{ kind: 'res' }])
    expect(api.zadania.some(x => x.metoda === 'DELETE')).toBe(false)
    expect(await db.invoiceAttempt.count()).toBe(0)
  })
})

describe('Allegro, od etykiety do potwierdzenia dokumentu', () => {
  it('wstrzymuje wydanie do akceptacji PDF i nie wysyła go drugi raz', async () => {
    const { api, wykonaj, status, orderId } = await przygotuj(true, true)
    api.ksef = true
    await expect(moveOrder(db, orderId, 'DO_WYSLANIA')).rejects.toThrow('Obieg ZK')
    const r = await wykonaj()
    expect(r.bledy).toEqual([expect.stringContaining('weryfikację PDF')])
    expect(await status()).toBe('SPAKOWANE')
    const pdf = await pdfFakturyZamowienia(db, orderId, { actorId: 'test', secrets: { env, envFallback: false }, fetch: async () => { throw new Error('brak połączenia') } })
    expect(Buffer.from(pdf.bytes).toString()).toContain('%PDF-')
    expect(api.dokumentyAllegro).toEqual([pdf.numer])
    api.akceptacja = true
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(api.wysylki).toBe(1)
    expect(api.faktury).toHaveLength(1)
  })
  it('po utracie odpowiedzi odzyskuje link do paragonu z listy Allegro', async () => {
    const { api, wykonaj, status } = await przygotuj(false, true)
    await wykonaj()
    expect(await status()).toBe('SPAKOWANE')
    expect(api.linki).toEqual([{ id: 'pa', url: 'https://sklep-testowy.fakturownia.pl/invoice/testowy.pdf' }])
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(api.wysylki).toBe(1)
    expect(api.faktury).toHaveLength(1)
  })
})

it('podczas oczekiwania na KSeF chroni powiązanie przesyłki i kieruje anulowaną sprzedaż do korekty', async () => {
  const { wykonaj, orderId, p, api } = await przygotuj(true)
  await wykonaj()
  const d = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
  expect(d.saleStartedAt).not.toBeNull()
  await db.shipment.update({ where: { id: d.shipmentId }, data: { externalRef: 'test' } })
  expect(await anulujPrzesylke(db, d.shipmentId, { userId: 'test' })).toMatchObject({ wynik: 'ODMOWA', komunikat: expect.stringContaining('Fakturowni') })
  await expect(sprawdzZmianeProgramuFakturowni(db, true)).rejects.toThrow('Rozlicz')
  await cancelOrder(db, orderId)
  api.ksef = true
  await wykonaj()
  expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'ANULOWANE', flags: { doKorekty: true } })
  expect(await stockOf(db, p)).toMatchObject({ physical: 8, reserved: 0 })
  expect(await db.fakturowniaDokument.findFirst({ where: { orderId } })).toMatchObject({ state: 'DO_WYJASNIENIA', completedAt: null })
  expect(api.faktury).toHaveLength(1)
})

it('zapisuje datę i kwotę wpłaty otrzymanej w kolejnej rewizji Woo', async () => {
  const productId = await product(db, 'TEST-DATA', 5)
  const wejscie = order([{ productId, qty: 2 }], { paymentState: 'UNPAID', totalGross: 20 })
  const { orderId } = await ingestOrder(db, wejscie, { now })
  const paidAt = new Date('2026-10-13T23:15:00Z')
  await ingestOrder(db, { ...wejscie, externalRevision: '2', paymentState: 'PAID', paidAt }, { now })
  const po = await db.order.findUniqueOrThrow({ where: { id: orderId! } })
  expect(po).toMatchObject({ paymentState: 'PAID', flags: { platnoscKanalu: { data: paidAt.toISOString(), kwota: '20.00' } } })
})

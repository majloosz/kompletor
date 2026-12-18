import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFailed, vi } from 'vitest'
import { skanujKarte, zapiszWynik } from '@/app/(stanowisko)/stanowisko/akcje'
import { pobierzEtykieteAkcja, utworzPrzesylkeAkcja } from '@/app/(panel)/zamowienia/[id]/akcje-przesylka'
import { defaultRegistry } from '@/lib/adaptery/domyslne'
import { loadChannelAccounts } from '@/lib/adaptery/konta'
import { ALLEGRO_SECRETS } from '@/lib/adaptery/allegro'
import { writeAccountSecrets } from '@/lib/adaptery/rotacja-sekretow'
import { createUserWithHash, grantMembership } from '@/lib/auth/sesje'
import { pollAccount } from '@/lib/cien/odczyt-zamowien'
import { zapiszZKanalu } from '@/lib/klienci/zapis'
import { pdfFakturyZamowienia } from '@/lib/dokumenty/pdf'
import { przebiegFakturowni } from '@/lib/fakturownia/zadanie'
import { przebiegZapisuKanalow } from '@/lib/kanaly/zapis-host'
import { requirePermission } from '@/lib/panel/kontekst'
import { drukujKarty } from '@/lib/stanowisko/karty'
import { gabarytyDla } from '@/lib/stanowisko/gabaryty'
import { moveOrder } from '@/lib/rdzen/przejscia'
import { setSecret } from '@/lib/sekrety'
import { zapiszProfilePaczek } from '@/lib/wysylka/profile-paczki-baza'
import { checkoutForm } from './allegro-atrapa'
import { BC_ETYKIETA, BC_KEY, BC_LOGIN, BC_SANDBOX, bcAtrapa } from './basecourier-atrapa'
import { API, AUTH, deliveryProposal, FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, FakeAllegroZapis, ORDERS_WRITE, UA } from './allegro-zapis-atrapa'
import { ORG_A, testDb, testSystemDb, truncateAll } from './db'
import { NADAWCA_TESTOWY } from './dpd-atrapa'
import { drukarka, fetchDruku, raportStanu, stanowiskoZTokenem, zadanie, zaleznosci } from './druk-pomocnicze'
import { AtrapaSprzedazy, skonfigurujObiegFakturowni } from './fakturownia-obieg-atrapa'
import { INPOST_ORG, INPOST_SANDBOX, INPOST_TOKEN, inpostAtrapa } from './inpost-atrapa'
import { ACC, expectInvariants, offer, product, seedBase, stockOf } from './rdzen-fixtures'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/panel/kontekst', () => ({ requirePermission: vi.fn() }))

const db = testDb()
const sys = testSystemDb()
const WOO = 'https://woo.example.test'
const FAKTUROWNIA = 'https://sklep-testowy.fakturownia.pl'
const WO_ID = '48213'
const AL_ID = '29a8e3c0-7f1b-11ef-9d6f-0d1c5b7a1e01'
const SKU = 'BOMBKA-1'
const now = new Date(Date.now() - 10 * 60_000)
const minutesLater = (min: number) => new Date(now.getTime() + min * 60_000)
const createdAt = minutesLater(2).toISOString()
const wersja = process.env.GITHUB_SHA ?? `${execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()} (kopia robocza)`
const env = {
  APP_MODE: 'self-host', EKRANY_PRACA: '1', DANE_KLIENTA_ZAPIS: '1', INPOST_TOKEN,
  APP_ENCRYPTION_KEY: 'aa'.repeat(32), CUSTOMER_DATA_KEYS: `1:${'b'.repeat(64)}`, CUSTOMER_LOOKUP_KEY: 'd'.repeat(64),
}
const secrets = { env, envFallback: false }
const registry = defaultRegistry()
const http = { minIntervalMs: 0, pollDelayMs: 0, retry: { attempts: 1, baseDelayMs: 0 } }
const kartaTowaru = { id: 101, name: 'Bombka z karty', code: SKU, tax: 23 }
let userId: string

beforeEach(async () => {
  await truncateAll()
  await seedBase(db)
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v)
  await db.warehouse.updateMany({ data: { stockSource: 'KOMPLETOR', wfirmaWarehouseId: null } })
  const osoba = { email: 'magazyn@example.test', name: 'Magazyn' }
  const { id } = await createUserWithHash(sys, { ...osoba, passwordHash: 'test' })
  const user = { id, ...osoba }
  userId = id
  await grantMembership(sys, { email: osoba.email, organizationId: ORG_A, role: 'MAGAZYN' })
  vi.mocked(requirePermission).mockResolvedValue({ db, user, permissions: new Set(['pakowanie.stanowisko']) } as Awaited<ReturnType<typeof requirePermission>>)
  await skonfigurujObiegFakturowni(db, env, now)
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })
afterAll(() => db.$disconnect())

// 'Woo PA' i 'Woo COD' nadają przez ShipX, 'Woo Base Courier PA' przez Base Courier (docelowy przepływ Woo, luka 1.1).
type Scenariusz = 'Woo PA' | 'Woo Base Courier PA' | 'Allegro FS' | 'Allegro PA' | 'Woo COD' | 'Anulowanie'

function odpowiedziWoo(cod: boolean) {
  const order = {
    id: Number(WO_ID), status: 'processing', total: '20.00', shipping_total: '0.00', shipping_tax: '0.00', currency: 'PLN',
    date_created_gmt: createdAt, date_modified_gmt: createdAt, date_paid_gmt: cod ? null : createdAt,
    payment_method: cod ? 'cod' : 'tpay', payment_method_title: cod ? 'Za pobraniem' : 'Tpay',
    line_items: [{ id: 7, product_id: 10, name: 'Bombka ze sklepu', quantity: 2, total: '16.26', total_tax: '3.74' }],
    shipping_lines: [{ method_title: cod ? 'Kurier InPost' : 'Paczkomaty InPost', total: '0.00', total_tax: '0.00' }],
    billing: { first_name: 'Jan', last_name: 'Testowy', address_1: 'Testowa 1', postcode: '60-001', city: 'Poznań', country: 'PL', phone: '+48500100200', email: 'jan@example.test' },
    meta_data: [{ key: '_punkt', value: 'POZ08M' }],
  }
  const notatki: { note: string }[] = []
  const zmianyStatusu: string[] = []
  function fetch(url: URL, init?: RequestInit): Response {
    const metoda = init?.method ?? 'GET'
    const path = url.pathname.replace('/wp-json/wc/v3', '')
    if (path === '/orders' && metoda === 'GET') return Response.json([order])
    if (path === `/orders/${WO_ID}` && metoda === 'GET') return Response.json(order)
    if (path === `/orders/${WO_ID}` && metoda === 'PUT') {
      const { status } = JSON.parse(String(init?.body))
      zmianyStatusu.push(status)
      order.status = status
      return Response.json(order)
    }
    if (path === `/orders/${WO_ID}/notes` && metoda === 'GET') return Response.json(notatki)
    if (path === `/orders/${WO_ID}/notes` && metoda === 'POST') {
      const wpis = { id: notatki.length + 1, ...JSON.parse(String(init?.body)) }
      notatki.push(wpis)
      return Response.json(wpis, { status: 201 })
    }
    throw new Error(`Nieoczekiwane żądanie Woo: ${metoda} ${path}`)
  }
  return { order, notatki, zmianyStatusu, fetch }
}

async function uruchom(scenariusz: Scenariusz, opcje: { brakSku?: boolean; brakEtykiety?: boolean } = {}) {
  const allegro = scenariusz.startsWith('Allegro')
  const faktura = scenariusz === 'Allegro FS'
  const cod = scenariusz === 'Woo COD'
  const baseCourier = scenariusz === 'Woo Base Courier PA'
  const externalId = allegro ? AL_ID : WO_ID
  const konto = allegro ? ACC.ALLEGRO : ACC.WOO_SD
  const woo = odpowiedziWoo(cod)
  const al = new FakeAllegroZapis()
  const shipx = inpostAtrapa()
  const bc = bcAtrapa()
  const fk = new AtrapaSprzedazy()
  fk.towary = opcje.brakSku ? [] : [kartaTowaru]
  fk.ksef = true
  fk.weryfikacjaPdf = 'ACCEPTED'
  const transport = {
    opoznionaEtykieta: !!opcje.brakEtykiety,
    fetch: async (url: string, init?: RequestInit) => {
      const adres = new URL(url)
      if (adres.origin === WOO) return woo.fetch(adres, init)
      const dokumentAllegro = adres.origin === API && (adres.pathname.startsWith(`/order/${AL_ID}/billing-documents/`) || adres.pathname === `/order/checkout-forms/${AL_ID}/invoices`)
      if (adres.origin === FAKTUROWNIA || dokumentAllegro) return fk.fetch(url, init)
      if (adres.origin === API || adres.origin === AUTH) return al.fetch(url, init)
      if (adres.origin === INPOST_SANDBOX) {
        if (transport.opoznionaEtykieta && adres.pathname.endsWith('/label')) return new Response(null, { status: 404 })
        return shipx.fetchImpl(url, init)
      }
      if (adres.origin === new URL(BC_SANDBOX).origin) return bc.fetchImpl(url, init)
      throw new Error(`Nieznany host próby: ${adres.origin}`)
    },
  }
  vi.stubGlobal('fetch', transport.fetch)
  const nowImport = minutesLater(3)
  if (allegro) {
    al.base.clock = () => nowImport.getTime()
    const form = checkoutForm({ id: AL_ID, updatedAt: createdAt, lines: [{ id: '7', offerId: '10', qty: 2, price: 10 }], paid: 20, invoice: faktura, deliveryMethod: 'Allegro One Box', pickupPoint: { id: 'WAW01A', name: 'Punkt fikcyjny' } })
    if (!faktura) delete form.invoice
    al.base.forms.set(AL_ID, form)
    const proposal = deliveryProposal(AL_ID)
    const input = proposal.suggestedInput as Record<string, unknown>
    input.cashOnDelivery = null
    al.wys.proposals.set(AL_ID, proposal)
    await db.channelConfig.updateMany({ where: konto, data: { statusMode: 'PRACA', adapterKey: 'allegro.zapis.v1', config: { apiUrl: API, authUrl: AUTH, userAgent: UA, zapisWlaczony: true } } })
    await setSecret(db, ALLEGRO_SECRETS.clientId, FAKE_CLIENT_ID, env, konto)
    await setSecret(db, ALLEGRO_SECRETS.clientSecret, FAKE_CLIENT_SECRET, env, konto)
    const pair = al.base.issuePair([ORDERS_WRITE, 'allegro:api:orders:read', 'allegro:api:shipments:write', 'allegro:api:shipments:read'].join(' '))
    await writeAccountSecrets(db, konto, { [ALLEGRO_SECRETS.access]: pair.access, [ALLEGRO_SECRETS.refresh]: pair.refresh, [ALLEGRO_SECRETS.expiresAt]: new Date(Date.now() + 3600000).toISOString() }, env)
    await db.carrierRule.updateMany({ where: { carrier: 'ALLEGRO' }, data: { adapterKey: 'allegro.wysylam.zapis.v1', config: { zapisWlaczony: true } } })
  } else {
    await db.channelConfig.updateMany({ where: konto, data: { statusMode: 'PRACA', trackingMode: 'PRACA', adapterKey: 'woo.rest.zapis.v1', config: { baseUrl: WOO, pickupPointMetaKey: '_punkt', zapisWlaczony: true } } })
    for (const k of ['WOO_CONSUMER_KEY', 'WOO_CONSUMER_SECRET', 'WOO_WRITE_KEY', 'WOO_WRITE_SECRET']) await setSecret(db, k, `test-${k}`, env, konto)
    if (baseCourier) {
      // Paczkomaty InPost z Woo przez Base Courier: sekrety z env (self-host), nadawca w ustawieniach firmy (bez niego
      // Base Courier odmawia), reguła PACZKOMATY jak w tests/basecourier-nadanie.integration.test.ts.
      vi.stubEnv('BASE_COURIER_LOGIN', BC_LOGIN)
      vi.stubEnv('BASE_COURIER_API_KEY', BC_KEY)
      const org = await sys.organization.findUniqueOrThrow({ where: { id: ORG_A }, select: { settings: true } })
      await sys.organization.update({ where: { id: ORG_A }, data: { settings: { ...((org.settings as object | null) ?? {}), nadawca: NADAWCA_TESTOWY } } })
      await db.carrierRule.updateMany({ where: { carrier: 'PACZKOMATY' }, data: { shippingModule: 'BASE_COURIER', adapterKey: 'basecourier.zapis.v1', config: { baseUrl: BC_SANDBOX, zapisWlaczony: true } } })
    }
    const shipxRegula = { shippingModule: 'INPOST_SHIPX', adapterKey: 'inpost.shipx.zapis.v1', config: { baseUrl: INPOST_SANDBOX, organizationId: INPOST_ORG, zapisWlaczony: true, codLimit: 100 } } as const
    if (cod) await db.carrierRule.create({ data: { ...shipxRegula, priority: 5, pattern: 'kurier inpost', carrier: 'INPOST_KURIER' } })
    else if (!baseCourier) await db.carrierRule.updateMany({ where: { carrier: 'PACZKOMATY' }, data: shipxRegula })
  }
  await zapiszProfilePaczek(db, [{ id: 'test', nazwa: 'Karton próbny', operator: allegro ? 'allegro' : baseCourier ? 'basecourier' : 'shipx', lengthCm: 30, widthCm: 20, heightCm: 8, weightG: 500 }], userId)
  const productId = await product(db, SKU, 10)
  await offer(db, allegro ? 'ALLEGRO' : 'WOO_SD', '10', productId)
  const acc = (await loadChannelAccounts(db)).find(k => k.channel === konto.channel && k.channelAccountId === konto.channelAccountId)!
  const poll = (at = nowImport) => pollAccount(db, acc, { registry, secrets, fetch: transport.fetch, http, now: () => at })
  expect(await poll()).toMatchObject({ nowe: 1, doPonowienia: 0, bledyTrwale: 0 })
  expect(await poll()).toMatchObject({ nowe: 0, doPonowienia: 0, bledyTrwale: 0 })
  const order = await db.order.findFirstOrThrow({ where: { ...konto, externalId } })
  if (allegro) expect(order).toMatchObject({ status: 'DO_REALIZACJI', carrier: 'ALLEGRO', shippingModule: 'WYSYLAM_Z_ALLEGRO' })
  const orderId = order.id
  await zapiszZKanalu(db, orderId, { registry, secrets, actorId: 'system:test', fetch: transport.fetch, now: () => nowImport })
  expect(await db.orderCustomer.count({ where: { orderId } })).toBe(1)
  const wykonaj = () => przebiegFakturowni(db, { organizationId: ORG_A, now: nowImport, secrets, fetch: transport.fetch, minIntervalMs: 0 })
  const status = async () => (await db.order.findUniqueOrThrow({ where: { id: orderId } })).status
  const rez = () => db.fakturowniaRezerwacja.findFirst({ where: { orderId } })
  const paczka = () => db.shipment.findFirstOrThrow({ where: { orderId } })
  const wydane = () => db.stockMovement.findMany({ where: { orderId, deltaPhysical: { lt: 0 } } })
  return { orderId, externalId, status, rez, paczka, wydane, wykonaj, transport, productId, poll, woo, al, fk, shipx, bc }
}

type Obieg = Awaited<ReturnType<typeof uruchom>>

async function potwierdzRezerwacje(obieg: Obieg) {
  expect(await obieg.wykonaj()).toMatchObject({ rezerwacje: { UTWORZONA: 1 }, bledy: [] })
  const rez = await obieg.rez()
  expect(rez).toMatchObject({ stan: 'AKTYWNA', docId: expect.any(String), lastError: null })
  expect(obieg.fk.dokumenty).toMatchObject([{ id: Number(rez!.docId), kind: 'res', warehouse_actions: [{ product_id: 101, quantity: 2 }] }])
  expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 10, reserved: 2 })
  return rez!.docId!
}

async function spakuj(obieg: Obieg) {
  await moveOrder(db, obieg.orderId, 'ZBIERANIE', { actorId: `user:${userId}` })
  const { wydruki } = await drukujKarty(db, [obieg.orderId], { userId, nazwa: 'Magazyn' })
  const ekran = await skanujKarte(`]C1${wydruki[0]!.kod}\r\n`, false)
  expect(ekran).toMatchObject({ typ: 'ok', zamowienie: { id: obieg.orderId, tryb: 'PRACA', pozycje: [{ sku: SKU, ilosc: 2 }] } })
  if (ekran.typ !== 'ok') throw new Error('Zamówienie nie otworzyło się na stanowisku')
  const dane = { drillId: ekran.cwiczenie.drillId, wynik: 'SPAKOWANE' as const, gabaryt: gabarytyDla(ekran.zamowienie.carrier)[0]!, uwagiOdhaczone: true }
  const { klucz } = ekran.zamowienie.pozycje[0]!
  expect(await zapiszWynik({ ...dane, zebrane: { [klucz]: 1 } })).toMatchObject({ ok: false, komunikat: expect.stringMatching(/Nie wszystko zebrane/) })
  expect(await obieg.status()).toBe('ZBIERANIE')
  expect(await db.shipment.count({ where: { orderId: obieg.orderId } })).toBe(0)
  expect(await obieg.wykonaj()).toMatchObject({ bledy: [] })
  expect(obieg.fk.faktury).toHaveLength(0)
  expect(await zapiszWynik({ ...dane, zebrane: { [klucz]: 2 } })).toMatchObject({ ok: true, wynik: { wynik: 'SPAKOWANE' } })
  expect(await obieg.status()).toBe('SPAKOWANE')
  expect(await db.packDrill.findUnique({ where: { id: dane.drillId } })).toMatchObject({ orderId: obieg.orderId, outcome: 'SPAKOWANE', lines: [{ p: obieg.productId, q: 2, zebrane: 2 }] })
  await obieg.wykonaj()
  expect(obieg.fk.faktury).toHaveLength(0)
  return dane.drillId
}

async function nadaj(orderId: string, stanowisko: string) {
  const pierwszy = await utworzPrzesylkeAkcja(orderId, 'profil_test', [], stanowisko)
  const ostrzezenia = pierwszy.doPotwierdzenia
  return ostrzezenia?.length
    ? utworzPrzesylkeAkcja(orderId, 'profil_test', ostrzezenia.map(p => p.kod), stanowisko, ostrzezenia)
    : pierwszy
}

async function przygotujDruk() {
  const st = await stanowiskoZTokenem(db)
  const fetch = fetchDruku(zaleznosci(sys, { [ORG_A]: db }))
  const raport = (id: string, dane: Record<string, unknown>) => zadanie(fetch, st.token, 'POST', `/api/druk/zlecenia/${id}/wynik`, { stanowisko: st.code, ...dane })
  const kolejka = () => zadanie(fetch, st.token, 'GET', `/api/druk/zlecenia?stanowisko=${st.code}`).then(r => r.json())
  await raportStanu(fetch, st.token, st.code, ['A4', 'TERMICZNA_1', 'TERMICZNA_2'].map(rola => drukarka(rola)))
  return { ...st, raport, kolejka, plik: (id: string) => zadanie(fetch, st.token, 'GET', `/api/druk/pliki/${id}`).then(r => r.text()) }
}

function zapiszWynikProby(scenariusz: Scenariusz, wynik: 'zaliczony' | 'błąd', identyfikatory: Record<string, string | null>) {
  const wpis = { scenariusz, wersja, data: new Date().toISOString(), wynik, ...identyfikatory }
  if (process.env.RAPORT_OBIEGU_ZAMOWIEN) appendFileSync(process.env.RAPORT_OBIEGU_ZAMOWIEN, `- \`${JSON.stringify(wpis)}\`\n`)
  console.info(JSON.stringify(wpis))
}

describe('Pełny obieg zamówienia ZK', () => {
  it.each(['Woo PA', 'Woo Base Courier PA', 'Allegro FS', 'Allegro PA', 'Woo COD'] as const)('%s przez stanowisko, przewoźnika, druk i sprzedaż', async (scenariusz) => {
    const allegro = scenariusz.startsWith('Allegro')
    const faktura = scenariusz === 'Allegro FS'
    const opoznienia = scenariusz === 'Woo PA'
    const baseCourier = scenariusz === 'Woo Base Courier PA'
    const identyfikatory: Record<string, string | null> = { externalId: allegro ? AL_ID : WO_ID }
    onTestFailed(() => zapiszWynikProby(scenariusz, 'błąd', identyfikatory))
    const obieg = await uruchom(scenariusz, { brakSku: opoznienia, brakEtykiety: opoznienia })
    const { orderId, status, wykonaj, paczka, fk, shipx, al, bc } = obieg
    identyfikatory.orderId = orderId
    if (opoznienia) {
      expect(await wykonaj()).toMatchObject({ rezerwacje: { BLAD: 1 } })
      expect(await obieg.rez()).toMatchObject({ stan: 'BLAD', lastError: expect.stringMatching(/SKU bombka-1/i) })
      await expect(moveOrder(db, orderId, 'ZBIERANIE')).rejects.toThrow(/RES|SKU|Fakturown/)
      expect(obieg.fk.dokumenty).toHaveLength(0)
      fk.towary.push(kartaTowaru)
    }
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    identyfikatory.pakowanieId = await spakuj(obieg)
    const druk = await przygotujDruk()
    const pierwszeNadanie = await nadaj(orderId, druk.id)
    expect(pierwszeNadanie).toMatchObject({ blad: null })
    const przesylka = await paczka()
    Object.assign(identyfikatory, { shipmentId: przesylka.id, numerNadania: przesylka.trackingNumber, operatorPrzesylkiId: przesylka.externalRef })
    expect(przesylka).toMatchObject({ state: 'UTWORZONA', trackingNumber: expect.any(String), externalRef: expect.any(String) })
    if (baseCourier) {
      // Base Courier: numer listu i etykieta od razu przy nadaniu (createOrderV2 + getWaybill), bez ShipX.
      // Wymiary z profilu „Karton próbny” 30×20×8 cm, 500 g (Base Courier: side_x najkrótszy bok).
      expect(przesylka).toMatchObject({ carrier: 'PACZKOMATY', adapterKey: 'basecourier.zapis.v1', labelFormat: 'PDF', labelError: null })
      expect(bc.calls.map(c => c.endpoint)).toEqual(['createOrderV2.json', 'getWaybill.json'])
      expect(bc.zamowienia).toMatchObject([{ id: Number(przesylka.externalRef), waybill_no: przesylka.trackingNumber, status: 'created', Order: { taker_point: 'POZ08M' }, CourierSearch: { courier_code: 'paczkomaty', side_x: 8, side_y: 20, side_z: 30, weight: 0.5 } }])
      expect(bc.zamowienia[0]!.package_content).toContain(przesylka.reference)
      expect(shipx.shipments).toEqual([])
    }
    if (opoznienia) {
      expect(przesylka).toMatchObject({ labelCiphertext: null, labelError: expect.stringMatching(/Etykieta jeszcze niedostępna/) })
      expect(await druk.kolejka()).toEqual({ zlecenia: [] })
      expect((await wykonaj()).bledy).toEqual([])
      expect(fk.faktury).toHaveLength(0)
      expect(await status()).toBe('SPAKOWANE')
      obieg.transport.opoznionaEtykieta = false
      expect(await pobierzEtykieteAkcja(orderId, przesylka.id)).toMatchObject({ blad: null })
    }
    expect(await paczka()).toMatchObject({ id: przesylka.id, labelFormat: 'PDF', labelFetchedAt: expect.any(Date) })
    const poNadaniu = await nadaj(orderId, druk.id)
    expect(poNadaniu).toMatchObject({ blad: null, druk: { id: expect.any(String) } })
    const printId = poNadaniu.druk!.id
    identyfikatory.printId = printId
    expect((await nadaj(orderId, druk.id)).druk?.id).toBe(printId)
    expect(await druk.kolejka()).toMatchObject({ zlecenia: [{ id: printId }] })
    const etykieta = await druk.plik(printId)
    expect(etykieta).toMatch(/^%PDF-/)
    if (baseCourier) expect(etykieta).toBe(BC_ETYKIETA)
    let zapasId: string | null = null
    if (opoznienia) {
      expect((await druk.raport(printId, { wynik: 'BLAD', komunikat: 'Drukarka odrzuciła próbny wydruk', rolaZapasowa: 'TERMICZNA_2' })).ok).toBe(true)
      const zapas = await db.printJob.findFirstOrThrow({ where: { fallbackOfId: printId } })
      zapasId = zapas.id
      identyfikatory.zapasId = zapasId
      expect(zapas).toMatchObject({ orderIds: [orderId], role: 'TERMICZNA_2', status: 'OCZEKUJE' })
      expect(await druk.kolejka()).toMatchObject({ zlecenia: [{ id: zapas.id }] })
      expect(await druk.plik(zapas.id)).toBe(etykieta)
      expect((await druk.raport(zapas.id, { wynik: 'OK', drukarka: 'Termiczna zapasowa' })).ok).toBe(true)
      fk.bladFaktury = { status: 500, poZapisie: true }
      fk.utrataWz = true
      expect((await wykonaj()).bledy.length).toBeGreaterThan(0)
      expect(await status()).toBe('SPAKOWANE')
      expect(fk.faktury).toHaveLength(1)
      expect((await wykonaj()).bledy.length).toBeGreaterThan(0)
      expect(fk.dokumenty).toMatchObject([{ kind: 'wz' }])
    } else {
      expect((await druk.raport(printId, { wynik: 'OK', drukarka: 'Termiczna testowa' })).ok).toBe(true)
    }
    if (faktura) {
      fk.odmowaPdf = true
      expect((await wykonaj()).bledy).toEqual([expect.stringContaining('Allegro odrzuciło dokument')])
      expect(await status()).toBe('SPAKOWANE')
      expect(fk.dokumentyAllegro).toHaveLength(0)
      fk.odmowaPdf = false
      fk.weryfikacjaPdf = 'REJECTED'
      expect((await wykonaj()).bledy).toEqual([expect.stringContaining('Allegro odrzuciło PDF faktury')])
      expect(await status()).toBe('SPAKOWANE')
      expect((await wykonaj()).bledy).toEqual([expect.stringContaining('Allegro odrzuciło PDF faktury')])
      expect(fk.dokumentyAllegro).toHaveLength(1)
      // Atrapa potwierdza istniejący wpis po interwencji u dostawcy. Worker wznawia odczyt tego samego ID.
      fk.weryfikacjaPdf = 'ACCEPTED'
    }
    if (scenariusz === 'Allegro PA') {
      expect((await wykonaj()).bledy.length).toBeGreaterThan(0)
      expect(await status()).toBe('SPAKOWANE')
    }
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    const dokument = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    Object.assign(identyfikatory, { saleId: dokument.saleId, wzId: dokument.wzId, allegroDocumentId: dokument.allegroDocumentId })
    const pdf = await pdfFakturyZamowienia(db, orderId, { actorId: 'system:test', secrets, fetch: async () => { throw new Error('PDF ma być zapisany w Kompletorze') } })
    expect(Buffer.from(pdf.bytes).toString()).toMatch(/^%PDF-/)
    expect(dokument).toMatchObject({ orderId, shipmentId: przesylka.id, rezId: resId, saleId: String(fk.faktury[0]?.id), wzId: String(fk.dokumenty[0]?.id), completedAt: expect.any(Date) })
    expect(fk.faktury).toMatchObject([{ number: pdf.numer, kind: faktura ? 'vat' : 'receipt', warehouse_document_id: fk.dokumenty[0]?.id, paid: scenariusz === 'Woo COD' ? '0.00' : '20.00' }])
    expect(fk.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 101, quantity: '2' }] }])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    const rozchody = await obieg.wydane()
    expect(rozchody).toMatchObject([{ productId: obieg.productId, deltaPhysical: -2 }])
    if (scenariusz === 'Woo COD') {
      expect(fk.faktury[0]).not.toHaveProperty('paid_date')
      expect(shipx.shipments[0]?.body).toMatchObject({ cod: { amount: 20, currency: 'PLN' } })
    }
    if (allegro) {
      expect(al.created).toEqual([przesylka.externalRef])
      expect(dokument.allegroDocumentId).toBe(faktura ? 'fv' : 'pa')
      expect(fk.dokumentyAllegro).toEqual(faktura ? [pdf.numer] : [])
      expect(fk.linki).toEqual(faktura ? [] : [{ id: 'pa', url: `${FAKTUROWNIA}/invoice/testowy.pdf` }])
      expect(fk.wysylki).toBe(faktura ? 2 : 1)
    } else {
      if (baseCourier) {
        expect(bc.ile('createOrderV2.json')).toBe(1)
        expect(bc.zamowienia.map(z => String(z.id))).toEqual([przesylka.externalRef])
        expect(shipx.shipments).toEqual([])
      } else {
        expect(shipx.shipments.map(s => String(s.id))).toEqual([przesylka.externalRef])
        expect(bc.calls).toEqual([])
      }
      const zapisy = () => przebiegZapisuKanalow(db, { registry, secrets, fetch: obieg.transport.fetch, http, now: new Date() })
      await zapisy()
      await zapisy()
      expect(obieg.woo.zmianyStatusu).toEqual(['completed'])
      expect(obieg.woo.notatki).toMatchObject([{ note: expect.stringContaining(przesylka.trackingNumber!) }])
    }
    expect((await wykonaj()).bledy).toEqual([])
    expect(await paczka()).toMatchObject({ id: przesylka.id, trackingNumber: przesylka.trackingNumber })
    expect(await db.shipment.count({ where: { orderId } })).toBe(1)
    expect(await db.fakturowniaDokument.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: dokument.id }])
    expect(await obieg.wydane()).toEqual(rozchody)
    expect(await db.printJob.findMany({ where: { orderIds: { has: orderId } }, orderBy: { createdAt: 'asc' }, select: { id: true, status: true } }))
      .toEqual(zapasId ? [{ id: printId, status: 'BLAD' }, { id: zapasId, status: 'OK' }] : [{ id: printId, status: 'OK' }])
    expect(await druk.kolejka()).toEqual({ zlecenia: [] })
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 8, reserved: 0 })
    await expectInvariants(db)
    zapiszWynikProby(scenariusz, 'zaliczony', { ...identyfikatory, stockMovementId: rozchody[0]!.id })
  }, 60_000)

  it('anulowanie z Woo przed nadaniem zwalnia ten sam RES i lokalną rezerwację', async () => {
    const identyfikatory: Record<string, string | null> = { externalId: WO_ID }
    onTestFailed(() => zapiszWynikProby('Anulowanie', 'błąd', identyfikatory))
    const obieg = await uruchom('Anulowanie')
    const { orderId, fk, woo, poll } = obieg
    identyfikatory.orderId = orderId
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    woo.order.status = 'cancelled'
    woo.order.date_modified_gmt = minutesLater(4).toISOString()
    expect(await poll(minutesLater(5))).toMatchObject({ zmiany: 1, nowe: 0 })
    expect(await obieg.status()).toBe('ANULOWANE')
    expect((await obieg.wykonaj()).bledy).toEqual([])
    expect((await obieg.wykonaj()).bledy).toEqual([])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 10, reserved: 0 })
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([{ metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` }])
    expect(fk.dokumenty).toHaveLength(0)
    expect(fk.faktury).toHaveLength(0)
    expect(await obieg.wydane()).toEqual([])
    expect(await db.shipment.count({ where: { orderId } })).toBe(0)
    expect(await db.printJob.count({ where: { orderIds: { has: orderId } } })).toBe(0)
    await expectInvariants(db)
    zapiszWynikProby('Anulowanie', 'zaliczony', identyfikatory)
  })
})

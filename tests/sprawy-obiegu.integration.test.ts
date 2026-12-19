import type { Prisma } from '@prisma/client'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { przypnijDoKolejki } from '@/app/(panel)/pakowanie/akcje'
import { kluczAutomatycznejEtykiety, NIE_ZLECONO_ETYKIETY, prefiksRecznejEtykiety } from '@/lib/druk/klucz-etykiety'
import { packingQueue } from '@/lib/pakowanie/dane'
import { flagiPotwierdzeniaZk } from '@/lib/fakturownia/obieg-zk'
import { BLAD_KSEF, CZEKA_NA_KSEF } from '@/lib/fakturownia/oczekiwanie-ksef'
import { FAKTUROWNIA_KEY } from '@/lib/fakturownia/ustawienia'
import { requirePermission } from '@/lib/panel/kontekst'
import { ZWYKLE_OCZEKIWANIE_ALLEGRO } from '@/lib/panel/sprawy-obiegu'
import { sprawyObieguNaZadanie } from '@/lib/panel/sprawy-obiegu-dane'
import { idPasujacych, licznikiPanelu } from '@/lib/panel/zamowienia-lista'
import { packOrder } from '@/lib/rdzen/rozchod'
import { DEFAULT_WAREHOUSE } from '@/lib/rdzen/stan'
import { ingestOrder } from '@/lib/rdzen/zamowienia'
import { ETYKIETA_ODLOZONA, ETYKIETA_POTWIERDZONA, POWOD_WSTRZYMANIA_ODLOZONEJ } from '@/lib/wysylka/druk-paczki'
import { stanDrukuEtykiety } from '@/lib/wysylka/stan-druku-etykiety'
import { podgladKorekty, zapiszKorekteEtykiety } from '@/lib/wysylka/korekta-etykiety-dane'
import { zapiszProfilePaczek } from '@/lib/wysylka/profile-paczki-baza'
import { testDb, truncateAll } from './db'
import { skonfigurujObiegFakturowni } from './fakturownia-obieg-atrapa'
import { ACC, order, product, seedBase } from './rdzen-fixtures'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/panel/kontekst', () => ({ requirePermission: vi.fn() }))

const db = testDb()
let towar: string
const od = new Date(Date.now() - 3_600_000)

beforeEach(async () => {
  await truncateAll()
  await seedBase(db)
  towar = await product(db, 'OBIEG-TEST', 100)
  await db.channelConfig.updateMany({ where: ACC.ALLEGRO, data: { statusMode: 'PRACA' } })
  vi.mocked(requirePermission).mockResolvedValue({ db } as Awaited<ReturnType<typeof requirePermission>>)
})
afterAll(() => db.$disconnect())

async function wyslanaPaczka() {
  const o = await ingestOrder(db, order([{ productId: towar, qty: 1 }], { channel: 'ALLEGRO', createdAtChannel: od }))
  const orderId = o.orderId!
  await db.order.update({ where: { id: orderId }, data: { status: 'WYSLANE' } })
  return db.shipment.create({
    data: {
      orderId, packageNo: 1, carrier: 'ALLEGRO', adapterKey: 'allegro.wysylam.zapis.v1', reference: `test-${orderId}`,
      state: 'UTWORZONA', trackingNumber: `test-${orderId}`, labelFetchedAt: od, createdAt: od,
    },
  })
}

describe('Wymaga działania i najpilniejsze zamówienia', () => {
  it('pokazuje awarię wspólnej drukarki po wysłaniu, po wydruku usuwa tylko naprawioną sprawę', async () => {
    const [s1, s2] = await Promise.all([wyslanaPaczka(), wyslanaPaczka()])
    const st = await db.printStation.create({ data: { code: 'test', name: 'Pakowanie testowe' } })
    const wydruk = { stationId: st.id, type: 'etykieta', source: 'PANEL', role: 'TERMICZNA_1', format: 'pdf', expiresAt: new Date() } as const
    for (const s of [s1, s2]) await db.printJob.create({
      data: { ...wydruk, status: 'BLAD', idempotencyKey: kluczAutomatycznejEtykiety(s.id), orderIds: [s.orderId], createdAt: od },
    })
    const problem = await sprawyObieguNaZadanie(db)
    expect(problem.get(s1.orderId)?.sprawy[0]).toMatchObject({ rodzaj: 'druk', drukarka: { klucz: `${st.id}:TERMICZNA_1` } })
    expect(problem.get(s2.orderId)?.sprawy[0]?.drukarka?.klucz).toBe(problem.get(s1.orderId)?.sprawy[0]?.drukarka?.klucz)
    const widok = await idPasujacych(db, { widok: 'wymaga' }, 10)
    expect(new Set(widok.ids)).toEqual(new Set([s1.orderId, s2.orderId]))
    expect((await licznikiPanelu(db)).grupy.wymaga).toBe(2)
    await db.printJob.create({
      data: { ...wydruk, status: 'OK', idempotencyKey: `${prefiksRecznejEtykiety(s1.id)}ponow`, orderIds: [s1.orderId] },
    })
    expect((await idPasujacych(db, { widok: 'wymaga' }, 10)).ids).toEqual([s2.orderId])
    await db.orderEvent.create({ data: { orderId: s2.orderId, kind: ETYKIETA_POTWIERDZONA, actorId: 'test', data: { shipmentId: s2.id } } })
    expect((await licznikiPanelu(db)).grupy.wymaga).toBe(0)
  })

  it.each([ETYKIETA_ODLOZONA, NIE_ZLECONO_ETYKIETY])('zachowuje stan %s bez zlecenia po zmianie statusu', async (kind) => {
    const s = await wyslanaPaczka()
    await db.orderEvent.create({ data: { orderId: s.orderId, kind, actorId: 'test', data: { shipmentId: s.id }, createdAt: od } })
    // odłożenie (decyzja 18.12.2026) wstrzymuje numer przesyłki dla sklepu także po „Wysłane”: powód wstrzymania zamiast stanu druku
    expect((await sprawyObieguNaZadanie(db)).get(s.orderId)?.sprawy[0]?.powod).toBe(kind === ETYKIETA_ODLOZONA ? POWOD_WSTRZYMANIA_ODLOZONEJ : stanDrukuEtykiety(null))
    await db.orderEvent.create({ data: { orderId: s.orderId, kind: ETYKIETA_POTWIERDZONA, actorId: 'test', data: { shipmentId: s.id } } })
    expect((await idPasujacych(db, { widok: 'wymaga' }, 10)).razem).toBe(0)
  })

  it('odświeża termin, oznacza zagrożone nadanie i pozwala zmienić kolejność przypięciem', async () => {
    const utworz = async (dispatchDue: string) => (await ingestOrder(db, order([{ productId: towar, qty: 1 }], {
      channel: 'ALLEGRO', createdAtChannel: od, dispatchDue,
    }))).orderId!
    const deadline = new Date(Date.now() - 30 * 60_000).toISOString()
    const pilne = await utworz(deadline)
    const pozniejsze = await utworz(new Date(Date.now() + 24 * 3_600_000).toISOString())
    const kolejka = () => packingQueue(db, { tab: 'naprawde', zone: 'wszystkie', najpilniejsze: true })
    expect((await kolejka()).najpilniejsze?.map((o) => o.id)).toEqual([pilne, pozniejsze])
    expect((await sprawyObieguNaZadanie(db)).get(pilne)?.sprawy[0]).toMatchObject({ rodzaj: 'termin', powod: 'Minął termin nadania Allegro' })
    const f = new FormData()
    f.set('orderId', pozniejsze)
    f.set('przypnij', 'tak')
    await przypnijDoKolejki(f)
    expect((await kolejka()).najpilniejsze?.map((o) => o.id)).toEqual([pozniejsze, pilne])
    f.set('przypnij', 'nie')
    await przypnijDoKolejki(f)
    expect((await kolejka()).najpilniejsze?.map((o) => o.id)).toEqual([pilne, pozniejsze])
    expect((await db.order.findUniqueOrThrow({ where: { id: pilne } })).channelDispatchDue).toBe(deadline)
  })

  it('nie przypina spakowanego zamówienia, a spakowanie czyści przypięcie bez zmiany terminu', async () => {
    const termin = new Date(Date.now() + 24 * 3_600_000).toISOString()
    const utworz = async () => (await ingestOrder(db, order([{ productId: towar, qty: 1 }], {
      channel: 'ALLEGRO', createdAtChannel: od, dispatchDue: termin,
    }))).orderId!
    const [spakowane, przypiete] = [await utworz(), await utworz()]
    const przypnij = async (orderId: string, wartosc: 'tak' | 'nie') => {
      const f = new FormData()
      f.set('orderId', orderId)
      f.set('przypnij', wartosc)
      await przypnijDoKolejki(f)
    }
    const stan = async (id: string) => db.order.findUniqueOrThrow({ where: { id }, select: { packingPinnedAt: true, channelDispatchDue: true } })
    await db.order.update({ where: { id: spakowane }, data: { status: 'SPAKOWANE' } })
    await przypnij(spakowane, 'tak')
    expect(await stan(spakowane)).toEqual({ packingPinnedAt: null, channelDispatchDue: termin })

    // przypięte przed spakowaniem: „Spakowano” (packOrder, wspólna droga każdego spakowania) zdejmuje przypięcie,
    // termin zostaje; zamówienie cofnięte później do pakowania nie wróci samo na górę „Najpilniejsze”
    await przypnij(przypiete, 'tak')
    expect((await stan(przypiete)).packingPinnedAt).toBeInstanceOf(Date)
    await packOrder(db, przypiete)
    expect(await stan(przypiete)).toEqual({ packingPinnedAt: null, channelDispatchDue: termin })
    await przypnij(przypiete, 'nie')
    expect(await stan(przypiete)).toEqual({ packingPinnedAt: null, channelDispatchDue: termin })
  })

  it('pokazuje zgłoszenie gabarytu i czeka na nową etykietę po potwierdzonym anulowaniu starej', async () => {
    const s = await wyslanaPaczka()
    await zapiszProfilePaczek(db, [{ id: 'b', nazwa: 'Karton B', lengthCm: 48, widthCm: 38, heightCm: 17, weightG: 2000, operator: 'allegro' }], 'test')
    expect(await zapiszKorekteEtykiety(db, s.orderId, s.id, { profilId: 'b' }, 'test')).toBeNull()
    expect((await sprawyObieguNaZadanie(db)).get(s.orderId)?.sprawy[0]?.rodzaj).toBe('gabaryt')
    expect(await zapiszKorekteEtykiety(db, s.orderId, s.id, { zakoncz: 'nowa' }, 'test')).toMatch(/Poczekaj/)
    expect(await db.shipment.findUnique({ where: { id: s.id }, select: { state: true } })).toEqual({ state: 'UTWORZONA' })
    await db.shipment.update({ where: { id: s.id }, data: { state: 'ANULOWANA' } })
    expect((await podgladKorekty(db, s.orderId, s.id))?.stan).toBe('CZEKA_NA_NOWA')
    expect(await zapiszKorekteEtykiety(db, s.orderId, s.id, { zakoncz: 'dotychczasowa' }, 'test')).toMatch(/potwierdził anulowanie/)
    await db.shipment.create({ data: {
      orderId: s.orderId, packageNo: 1, carrier: 'ALLEGRO', adapterKey: s.adapterKey, reference: 'nowa-referencja',
      state: 'UTWORZONA', trackingNumber: 'nowy-numer-testowy', labelFetchedAt: new Date(),
    } })
    expect((await podgladKorekty(db, s.orderId, s.id))?.stan).toBe('NOWA_GOTOWA')
    expect(await zapiszKorekteEtykiety(db, s.orderId, s.id, { zakoncz: 'nowa' }, 'test')).toBeNull()
    expect((await idPasujacych(db, { widok: 'wymaga' }, 10)).razem).toBe(0)
    expect(await db.shipment.count({ where: { orderId: s.orderId, state: 'UTWORZONA' } })).toBe(1)
  })

  // decyzja Miłosza 18.12.2026: brak SKU to zawsze sprawa, także poza obiegiem ZK i bez terminu nadania
  it('SKU poza obiegiem ZK: niepowiązana pozycja bez terminu Allegro i harmonogramu jest sprawą, po powiązaniu znika', async () => {
    const orderId = (await ingestOrder(db, order([{ productId: towar, qty: 1 }, { offerExternalId: 'NIEPOWIAZANA-WOO', sku: 'BRAK-SKU-WOO', qty: 1 }]))).orderId!
    const o = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { channel: true, channelDispatchDue: true, status: true } })
    expect(o).toMatchObject({ channel: 'WOO', channelDispatchDue: null })
    expect(o.status).not.toBe('ANULOWANE')
    expect(await db.carrierPickup.count({ where: { active: true } })).toBe(0)
    expect(await db.orderLine.count({ where: { orderId, productId: null } })).toBe(1)

    expect(await sprawyObieguNaZadanie(db).then((m) => m.get(orderId)?.sprawy)).toEqual([expect.objectContaining({
      rodzaj: 'sku', powod: 'Pozycja nie jest powiązana z produktem magazynowym.', etap: 'Przyjęte zamówienie',
    })])
    expect((await idPasujacych(db, { widok: 'wymaga' }, 10)).ids.filter((id) => id === orderId)).toEqual([orderId])

    // istniejące wykluczenia statusów zostają: anulowane i wysłane nie są sprawą SKU
    for (const status of ['ANULOWANE', 'WYSLANE'] as const) {
      await db.order.update({ where: { id: orderId }, data: { status } })
      expect((await sprawyObieguNaZadanie(db)).has(orderId)).toBe(false)
    }
    await db.order.update({ where: { id: orderId }, data: { status: o.status } })
    expect((await sprawyObieguNaZadanie(db)).get(orderId)?.sprawy.map((s) => s.rodzaj)).toEqual(['sku'])

    await db.orderLine.updateMany({ where: { orderId, productId: null }, data: { productId: towar } })
    expect((await sprawyObieguNaZadanie(db)).has(orderId)).toBe(false)
  })
})

// 1.5: SKU, RES, brak PA/FS, PDF i Allegro przez `sprawyObieguNaZadanie` (dotąd tylko reguły w `lib/panel/sprawy-obiegu.test.ts`).
// Obieg ZK włączony jak w `fakturownia-obieg.integration.test.ts`; stany rezerwacji i dokumentu zapisane wprost w bazie,
// żeby każdy problem wywołać osobno i sprawdzić, że po naprawie znika tylko on.
describe('Sprawy obiegu ZK w „Wymaga działania”', () => {
  const env = { APP_ENCRYPTION_KEY: 'aa'.repeat(32), CUSTOMER_DATA_KEYS: '1:' + 'b'.repeat(64) }
  // klucz konta jak z `kluczKontaFakturowni` (CHECK `FakturowniaRezerwacja_konto_check`: 64 znaki hex)
  const konto = 'a'.repeat(64)
  // identyfikator RES z Fakturowni: kanoniczna liczba (CHECK `FakturowniaDokument_kanoniczne_id_check`)
  const rezId = '501'
  const sprawy = async (id: string) => (await sprawyObieguNaZadanie(db)).get(id)?.sprawy ?? []
  const wWymaga = async (id: string) => (await idPasujacych(db, { widok: 'wymaga' }, 10)).ids.includes(id)

  beforeEach(async () => {
    await db.warehouse.updateMany({ data: { stockSource: 'KOMPLETOR', wfirmaWarehouseId: null } })
    await skonfigurujObiegFakturowni(db, env, new Date(od.getTime() - 60_000))
  })

  async function zamowienieZk(linie: Parameters<typeof order>[0] = [{ productId: towar, qty: 1 }]) {
    return (await ingestOrder(db, order(linie, { channel: 'ALLEGRO', createdAtChannel: od }))).orderId!
  }
  const rezerwacja = (orderId: string, data: { stan: 'TWORZENIE' | 'AKTYWNA' | 'BLAD'; docId?: string; lastError?: string }) =>
    db.fakturowniaRezerwacja.create({ data: { orderId, numer: `RES-${orderId}`, pozycje: {}, providerAccountKey: konto, createdAt: od, ...data } })

  /** SPAKOWANE z potwierdzoną RES i etykietą sprzed `od` — stan, w którym przebieg powinien już założyć dokument. */
  async function spakowanePoNadaniu() {
    const orderId = await zamowienieZk()
    await rezerwacja(orderId, { stan: 'AKTYWNA', docId: rezId })
    await db.order.update({ where: { id: orderId }, data: { status: 'SPAKOWANE' } })
    const s = await db.shipment.create({ data: {
      orderId, packageNo: 1, carrier: 'ALLEGRO', adapterKey: 'allegro.wysylam.zapis.v1', reference: `test-${orderId}`,
      state: 'UTWORZONA', trackingNumber: `test-${orderId}`, labelFetchedAt: od, createdAt: od,
    } })
    return { orderId, shipmentId: s.id }
  }
  const dokument = (orderId: string, shipmentId: string) => db.fakturowniaDokument.create({ data: {
    orderId, packageNo: 1, shipmentId, rezId, providerAccountKey: konto, localWarehouseId: DEFAULT_WAREHOUSE,
    warehouseId: 30115, snapshot: {}, snapshotDigest: 'test',
  } })

  it('SKU: niepowiązana pozycja jest jedną sprawą (bez duplikatu z błędu RES) i znika po powiązaniu', async () => {
    const orderId = await zamowienieZk([{ productId: towar, qty: 1 }, { offerExternalId: 'NIEPOWIAZANA', sku: 'BRAK-SKU-1', qty: 1 }])
    expect(await db.orderLine.count({ where: { orderId, productId: null } })).toBe(1)
    expect(await sprawy(orderId)).toEqual([expect.objectContaining({
      rodzaj: 'sku', powod: 'Pozycja nie jest powiązana z produktem magazynowym.', etap: 'Przyjęte zamówienie',
    })])
    expect(await wWymaga(orderId)).toBe(true)
    // błąd RES z powodu tego samego SKU nie dubluje sprawy
    await rezerwacja(orderId, { stan: 'BLAD', lastError: 'Brak towaru o SKU BRAK-SKU-1 w Fakturowni.' })
    expect((await sprawy(orderId)).map((s) => s.rodzaj)).toEqual(['sku'])
    await db.orderLine.updateMany({ where: { orderId, productId: null }, data: { productId: towar } })
    // pozycja powiązana, ale RES nadal zgłasza SKU: zostaje sprawa z rezerwacji
    expect(await sprawy(orderId)).toEqual([expect.objectContaining({
      rodzaj: 'sku', powod: 'Brak jednoznacznego powiązania SKU dla rezerwacji.', etap: 'Przyjęte zamówienie', od,
    })])
    await db.fakturowniaRezerwacja.updateMany({ where: { orderId }, data: { stan: 'AKTYWNA', docId: rezId, lastError: null } })
    expect((await sprawyObieguNaZadanie(db)).has(orderId)).toBe(false)
  })

  // decyzja 4b (19.12.2026): SKU znane w Fakturowni to nie problem. Lokalny dowód: RES obiegu ZK potwierdzona
  // z zapisem `fakturowniaZk` (zakładana po SKU z kanału także dla pozycji bez produktu Kompletora).
  it('SKU znane w Fakturowni: niepowiązana pozycja z potwierdzoną RES obiegu ZK nie jest sprawą', async () => {
    // przyjęcie przez ZK (`przyjecieZk`): bez statusu firmy ZK pozycja bez produktu daje DO_WYJASNIENIA
    // („niezmapowana oferta”), a takie zamówienie nie dostaje RES z zapisem `fakturowniaZk`
    await db.orderStatusDef.create({ data: { key: 'ZK', name: 'ZK', baseStatus: 'DO_REALIZACJI' } })
    const orderId = await zamowienieZk([{ productId: towar, qty: 1 }, { offerExternalId: 'TYLKO-FAKTUROWNIA', sku: 'SKU-FAKTUROWNI', qty: 1 }])
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true, companyStatus: true } })).toEqual({ status: 'DO_REALIZACJI', companyStatus: 'ZK' })
    expect(await db.orderLine.count({ where: { orderId, productId: null } })).toBe(1)
    // RES bez zapisu potwierdzenia ZK nie dowodzi, że Fakturownia zna SKU pozycji z kanału
    await rezerwacja(orderId, { stan: 'AKTYWNA', docId: rezId })
    expect((await sprawy(orderId)).map((s) => s.rodzaj)).toEqual(['sku'])
    const { flags } = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { flags: true } })
    await db.order.update({ where: { id: orderId }, data: { flags: flagiPotwierdzeniaZk({ flags }, 'test', rezId, 30115) } })
    expect((await sprawyObieguNaZadanie(db)).has(orderId)).toBe(false)
    expect(await wWymaga(orderId)).toBe(false)
    // pozycja zmieniona w kanale po potwierdzeniu RES (np. nowe SKU): sprawa wraca
    await db.orderLine.updateMany({ where: { orderId, productId: null }, data: { channelSku: 'INNE-SKU' } })
    expect((await sprawy(orderId)).map((s) => s.rodzaj)).toEqual(['sku'])
  })

  it('RES: brak potwierdzenia i niezgodność są sprawą także po spakowaniu, potwierdzona RES ją usuwa', async () => {
    const orderId = await zamowienieZk()
    await rezerwacja(orderId, { stan: 'TWORZENIE' })
    expect(await sprawy(orderId)).toEqual([expect.objectContaining({
      rodzaj: 'res', powod: 'Brak potwierdzenia pełnej rezerwacji RES.', etap: 'Przyjęte zamówienie', od,
    })])
    expect(await wWymaga(orderId)).toBe(true)
    await db.fakturowniaRezerwacja.updateMany({ where: { orderId }, data: {
      stan: 'AKTYWNA', docId: rezId, lastError: 'Wstrzymano dokument: kompletność paczki (test).',
    } })
    await db.order.update({ where: { id: orderId }, data: { status: 'SPAKOWANE' } })
    expect(await sprawy(orderId)).toEqual([expect.objectContaining({
      rodzaj: 'res', powod: 'Sprawdź zgodność RES z paczką i etykietą.', etap: 'Fakturownia zwróciła numer RES', od,
    })])
    await db.fakturowniaRezerwacja.updateMany({ where: { orderId }, data: { lastError: null } })
    expect((await sprawyObieguNaZadanie(db)).has(orderId)).toBe(false)
  })

  it('brak PA/FS bez rekordu dokumentu: sprawa w SPAKOWANE po etykiecie, znika po założeniu dokumentu', async () => {
    const { orderId, shipmentId } = await spakowanePoNadaniu()
    expect(await sprawy(orderId)).toEqual([expect.objectContaining({
      rodzaj: 'sprzedaz', powod: 'Po nadaniu brakuje potwierdzenia wystawienia PA lub FS.', etap: 'Etykieta i numer nadania', od,
    })])
    expect(await wWymaga(orderId)).toBe(true)
    // znane zachowanie (1.5, otwarte): ta reguła działa tylko w SPAKOWANE
    await db.order.update({ where: { id: orderId }, data: { status: 'ZEBRANE' } })
    expect((await sprawyObieguNaZadanie(db)).has(orderId)).toBe(false)
    await db.order.update({ where: { id: orderId }, data: { status: 'SPAKOWANE' } })
    // świeży rekord dokumentu bez błędu to zwykły przebieg, nie sprawa
    await dokument(orderId, shipmentId)
    expect((await sprawyObieguNaZadanie(db)).has(orderId)).toBe(false)
  })

  it('dokument: sprzedaż, WZ, PDF i Allegro po kolei; oczekiwanie na KSeF i weryfikację Allegro nie jest sprawą', async () => {
    const { orderId, shipmentId } = await spakowanePoNadaniu()
    await dokument(orderId, shipmentId)
    const zmien = (data: Prisma.FakturowniaDokumentUncheckedUpdateManyInput) => db.fakturowniaDokument.updateMany({ where: { shipmentId }, data })

    // jak `lib/fakturownia/sprzedaz.ts`: zwolnienie, sprzedaż i WZ trwają w OCZEKUJE_NA_WZ (wzId dopiero przy UZGODNIONY)
    const oid = `${orderId}/1/1`
    await zmien({ releaseStartedAt: od, saleStartedAt: od, expectedOid: oid, identityMethod: 'OID', deliveryError: 'Fakturownia odrzuciła sprzedaż (test).' })
    expect(await sprawy(orderId)).toEqual([expect.objectContaining({
      rodzaj: 'sprzedaz', powod: 'Brak potwierdzenia wystawienia PA lub FS.', etap: 'Zwolniona rezerwacja RES', od,
    })])
    expect(await wWymaga(orderId)).toBe(true)
    // sprawa dokumentu z błędem zostaje po zmianie statusu zamówienia
    await db.order.update({ where: { id: orderId }, data: { status: 'WYSLANE' } })
    expect((await sprawy(orderId)).map((s) => s.rodzaj)).toEqual(['sprzedaz'])
    await db.order.update({ where: { id: orderId }, data: { status: 'SPAKOWANE' } })

    await zmien({ wzStartedAt: od })
    expect(await sprawy(orderId)).toEqual([expect.objectContaining({
      rodzaj: 'sprzedaz', powod: 'Sprzedaż istnieje, lecz brakuje potwierdzenia WZ.', etap: 'Dokument sprzedaży w Fakturowni',
    })])

    // UZGODNIONY wymaga sprzedaży, WZ z dowodem i próby faktury (CHECK `FakturowniaDokument_stan_check` i `_dowod_wz_check`)
    const proba = await db.invoiceAttempt.create({ data: {
      orderId, packageNo: 1, attemptNo: 1, idExternal: oid, program: FAKTUROWNIA_KEY, state: 'ISSUED', documentOnly: true, wfirmaDocId: '601',
    } })
    await zmien({
      state: 'UZGODNIONY', saleId: '601', wzId: '701', invoiceAttemptId: proba.id,
      wzConfirmedAt: od, wzOperatorId: 'automat:etykieta', wzVerification: 'POCHODZENIE_DOSTAWCY', deliveryError: CZEKA_NA_KSEF,
    })
    expect((await sprawyObieguNaZadanie(db)).has(orderId)).toBe(false)
    await zmien({ deliveryError: BLAD_KSEF })
    expect((await sprawy(orderId)).map((s) => s.rodzaj)).toEqual(['ksef'])

    await zmien({ deliveryError: 'Fakturownia nie zwróciła PDF (test).' })
    expect(await sprawy(orderId)).toEqual([expect.objectContaining({
      rodzaj: 'pdf', powod: 'Brakuje PDF dokumentu sprzedaży.', etap: 'PA lub FS i WZ potwierdzone w Fakturowni',
    })])

    await zmien({ pdfSavedAt: od, allegroStartedAt: od, deliveryError: 'Allegro odrzuciło dokument (test).' })
    expect(await sprawy(orderId)).toEqual([expect.objectContaining({
      rodzaj: 'allegro', powod: 'Allegro odrzuciło dokument sprzedaży.', etap: 'PDF zapisany w Kompletorze', od,
    })])
    await zmien({ deliveryError: 'Allegro nie odpowiada (test).' })
    expect((await sprawy(orderId))[0]?.powod).toBe('Allegro nie potwierdziło przyjęcia dokumentu sprzedaży.')
    await zmien({ deliveryError: ZWYKLE_OCZEKIWANIE_ALLEGRO })
    expect((await sprawyObieguNaZadanie(db)).has(orderId)).toBe(false)

    await zmien({ deliveryError: null, allegroDocumentId: 'allegro-dok-1', completedAt: new Date() })
    await db.order.update({ where: { id: orderId }, data: { status: 'WYSLANE' } })
    expect((await sprawyObieguNaZadanie(db)).has(orderId)).toBe(false)
    expect(await wWymaga(orderId)).toBe(false)
  })
})

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { przypnijDoKolejki } from '@/app/(panel)/pakowanie/akcje'
import { kluczAutomatycznejEtykiety, NIE_ZLECONO_ETYKIETY, prefiksRecznejEtykiety } from '@/lib/druk/klucz-etykiety'
import { packingQueue } from '@/lib/pakowanie/dane'
import { requirePermission } from '@/lib/panel/kontekst'
import { sprawyObieguNaZadanie } from '@/lib/panel/sprawy-obiegu-dane'
import { idPasujacych, licznikiPanelu } from '@/lib/panel/zamowienia-lista'
import { packOrder } from '@/lib/rdzen/rozchod'
import { ingestOrder } from '@/lib/rdzen/zamowienia'
import { ETYKIETA_ODLOZONA, ETYKIETA_POTWIERDZONA } from '@/lib/wysylka/druk-paczki'
import { podgladKorekty, zapiszKorekteEtykiety } from '@/lib/wysylka/korekta-etykiety-dane'
import { zapiszProfilePaczek } from '@/lib/wysylka/profile-paczki-baza'
import { testDb, truncateAll } from './db'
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
    expect((await sprawyObieguNaZadanie(db)).get(s.orderId)?.sprawy[0]?.powod).toContain('Brak automatycznego')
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
})

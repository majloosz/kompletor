// 2.1 „Automatyczne nadanie po zamknięciu kartonu” (docs/plan-obiegu-zamowien.md). Od decyzji Miłosza 2026-12-19
// nadanie tylko z guzika: `bramkaNadaniaPoPakowaniu` zawsze odmawia (lib/wysylka/nadanie-automatyczne.ts). Warunki
// automatu (`warunkiNadaniaPoPakowaniu`), wybór jedynego profilu, ustawienie par stanowisko–reguła i jeden automatyczny wydruk
// na przesyłkę (`zlecDrukPoAutomatycznymNadaniu`). Bez bazy: atrapa klienta Prisma z samymi odczytami bramki.
// Pełny przebieg z przewoźnikiem: tests/przesylki-nadanie.integration.test.ts (ShipX) i
// tests/allegro-wysylam-nadanie.integration.test.ts (Wysyłam z Allegro).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { kluczAutomatycznejEtykiety, NIE_ZLECONO_ETYKIETY } from '@/lib/druk/klucz-etykiety'
import { BladDruku } from '@/lib/druk/zlecenia'
import {
  adapterNadaniaPoPakowaniu, bramkaNadaniaPoPakowaniu, DRUK_PO_AUTOMATYCZNYM_NADANIU, jedynyProfilPoPakowaniu, paryNadaniaPoPakowaniu, stanowiskaNadaniaPoPakowaniu,
  ustawNadaniePoPakowaniu, warunkiNadaniaPoPakowaniu, zlecDrukPoAutomatycznymNadaniu,
} from './nadanie-po-pakowaniu'
import { AUTOMATYCZNE_NADANIE_WLACZONE, POWOD_NADANIE_TYLKO_Z_GUZIKA } from './nadanie-automatyczne'

const { utworzZlecenie } = vi.hoisted(() => ({ utworzZlecenie: vi.fn() }))
vi.mock('@/lib/druk/zlecenia', async (orig) => ({ ...(await orig<typeof import('@/lib/druk/zlecenia')>()), utworzZlecenie }))

const SHIPX = 'inpost.shipx.zapis.v1'
const WYSYLAM = 'allegro.wysylam.zapis.v1'
const BASE_COURIER = 'basecourier.zapis.v1'
const profil = (id: string, operator?: 'shipx' | 'allegro' | 'basecourier', ukryty?: boolean) => ({ id, nazwa: `Profil ${id}`, lengthCm: 20, widthCm: 15, heightCm: 10, weightG: 800, ...(operator ? { operator } : {}), ...(ukryty !== undefined ? { ukryty } : {}) })

describe('adapterNadaniaPoPakowaniu: moduły z automatycznym nadaniem', () => {
  it.each([SHIPX, 'inpost.shipx.v1', 'inpost.shipx.zapis.v2', WYSYLAM, 'allegro.wysylam.v1'])('%s: dopuszczony', (k) => {
    expect(adapterNadaniaPoPakowaniu(k)).toBe(true)
  })

  // Stan na 19.12.2026: Base Courier ma profile paczek (`profilDlaModulu`) i przyciski, ale nie automatyczne nadanie.
  // Plan 2.1 wymienia Base Courier w odbiorze — decyzja Miłosza, czy dopuścić (zmiana tego wyrażenia i testów).
  it.each([BASE_COURIER, 'basecourier.v1', 'dpd.zapis.v1', 'inpost.shipx.zapis', 'xinpost.shipx.zapis.v1', ''])('%s: niedopuszczony (obecne zachowanie)', (k) => {
    expect(adapterNadaniaPoPakowaniu(k)).toBe(false)
  })
})

describe('paryNadaniaPoPakowaniu: pary stanowisko–reguła z ustawień firmy', () => {
  it('czyta tylko poprawne pary, resztę pomija', () => {
    expect(paryNadaniaPoPakowaniu({ nadaniePoPakowaniu: [
      { stationId: 'st1', ruleId: 'r1' },
      { stationId: 'st-2', ruleId: 'r1' },
      { stationId: 'st3' },
      { stationId: 'st4', ruleId: 5 },
      null,
      { stationId: 'a'.repeat(41), ruleId: 'r1' },
      { stationId: 'st5', ruleId: 'r2', inne: true },
    ] })).toEqual([{ stationId: 'st1', ruleId: 'r1' }, { stationId: 'st5', ruleId: 'r2', inne: true }])
  })

  it.each([undefined, null, {}, { nadaniePoPakowaniu: 'st1' }, { nadaniePoPakowaniu: {} }, []])('brak ustawienia (%j) = wyłączone wszędzie', (s) => {
    expect(paryNadaniaPoPakowaniu(s)).toEqual([])
  })
})

describe('jedynyProfilPoPakowaniu: jednoznaczny profil dla modułu', () => {
  it('jeden profil przewoźnika daje jego kod, profile innych przewoźników i ukryte się nie liczą', () => {
    const s = { profilePaczek: [profil('mala', 'shipx'), profil('flakon', 'allegro'), profil('stara', 'shipx', true), profil('bc', 'basecourier')] }
    expect(jedynyProfilPoPakowaniu(s, SHIPX)).toBe('profil_mala')
    expect(jedynyProfilPoPakowaniu(s, WYSYLAM)).toBe('profil_flakon')
  })

  it('kilka pasujących profili (także profil bez przewoźnika) = brak automatu, wybór ręczny', () => {
    expect(jedynyProfilPoPakowaniu({ profilePaczek: [profil('mala', 'shipx'), profil('duza', 'shipx')] }, SHIPX)).toBeNull()
    expect(jedynyProfilPoPakowaniu({ profilePaczek: [profil('mala', 'shipx'), profil('wspolny')] }, SHIPX)).toBeNull()
  })

  it('brak profilu, zepsute ustawienia albo moduł bez profili = brak automatu', () => {
    expect(jedynyProfilPoPakowaniu({ profilePaczek: [profil('flakon', 'allegro')] }, SHIPX)).toBeNull()
    expect(jedynyProfilPoPakowaniu({}, SHIPX)).toBeNull()
    expect(jedynyProfilPoPakowaniu({ profilePaczek: [profil('mala', 'shipx'), { id: 'zly' }] }, SHIPX)).toBeNull()
    expect(jedynyProfilPoPakowaniu({ profilePaczek: [profil('mala')] }, 'dpd.zapis.v1')).toBeNull()
  })
})

type Stan = {
  settings: unknown
  stanowisko: boolean
  drill: { outcome: string; actorId: string; orderId: string } | null
  zamowienie: { status: string; packageNo: number; parentOrderId: string | null } | null
  dziecko: boolean
  odrzucone: boolean
  brak: boolean
  dosylka: boolean
}

const PARA = { stationId: 'st1', ruleId: 'r1' }
const A = { ...PARA, orderId: 'o1', organizationId: 'org1', drillId: 'd1', userId: 'u1', adapterKey: SHIPX }

function stan(z: Partial<Stan> = {}): Stan {
  return {
    settings: { nadaniePoPakowaniu: [PARA], profilePaczek: [profil('mala', 'shipx'), profil('flakon', 'allegro')] },
    stanowisko: true,
    drill: { outcome: 'SPAKOWANE', actorId: 'u1', orderId: 'o1' },
    zamowienie: { status: 'SPAKOWANE', packageNo: 1, parentOrderId: null },
    dziecko: false, odrzucone: false, brak: false, dosylka: false,
    ...z,
  }
}

/** Atrapa odczytów bramki: filtry `where` sprawdzane tak, jak robi to baza dla pól, od których zależy wynik. */
function atrapa(s: Stan) {
  const db = {
    organization: { findUnique: vi.fn(async () => ({ settings: s.settings })) },
    printStation: { findFirst: vi.fn(async ({ where }: { where: { id: string; disabledAt: null } }) => (s.stanowisko && where.id === 'st1' && where.disabledAt === null ? { id: 'st1' } : null)) },
    packDrill: { findFirst: vi.fn(async ({ where }: { where: { id: string; orderId: string; actorId: string; outcome: string } }) => {
      const d = s.drill
      return d && where.id === 'd1' && d.orderId === where.orderId && d.actorId === where.actorId && d.outcome === where.outcome ? { id: 'd1' } : null
    }) },
    order: {
      findUnique: vi.fn(async () => s.zamowienie),
      findFirst: vi.fn(async () => (s.dziecko ? { id: 'o2' } : null)),
    },
    orderLine: { findFirst: vi.fn(async () => (s.odrzucone ? { id: 'l1' } : null)) },
    shortage: { findFirst: vi.fn(async () => (s.brak ? { id: 'b1' } : null)) },
    shipment: { findFirst: vi.fn(async () => (s.dosylka ? { id: 's9' } : null)) },
  }
  return db as unknown as Parameters<typeof bramkaNadaniaPoPakowaniu>[0] & typeof db
}

const WYLACZONE = { powod: expect.stringContaining('wyłączone') }
const NIEKOMPLETNE = { powod: expect.stringContaining('całego zamówienia spakowanego na tym stanowisku') }
const PROFIL = { powod: expect.stringContaining('jednego profilu') }

describe('nadanie tylko z guzika (decyzja Miłosza 2026-12-19): automat po „Spakowane” nie nadaje', () => {
  it('stała wyłącznika: automat wyłączony w kodzie, nie konfiguracją', () => {
    expect(AUTOMATYCZNE_NADANIE_WLACZONE).toBe(false)
  })

  it.each([['InPost ShipX', SHIPX, 'profil_mala'], ['Wysyłam z Allegro', WYSYLAM, 'profil_flakon']])('%s: skonfigurowana para stanowisko–reguła i komplet warunków = odmowa bez odczytu zamówienia', async (_, adapterKey, gabaryt) => {
    const db = atrapa(stan())
    // te same dane spełniają wszystkie warunki automatu (zapisana para, jeden profil, całe spakowane zamówienie)
    expect(await warunkiNadaniaPoPakowaniu(db, { ...A, adapterKey })).toEqual({ gabaryt })
    db.order.findUnique.mockClear()
    expect(await bramkaNadaniaPoPakowaniu(db, { ...A, adapterKey })).toEqual({ powod: POWOD_NADANIE_TYLKO_Z_GUZIKA })
    expect(db.order.findUnique).not.toHaveBeenCalled()
  })

  it('stanowisko nie dostaje listy stanowisk z automatem, mimo zapisanej pary (stanNadania → autoStanowiska puste)', async () => {
    const db = { organization: { findUnique: vi.fn(async () => ({ settings: { nadaniePoPakowaniu: [PARA] } })) } }
    expect(await stanowiskaNadaniaPoPakowaniu(db as unknown as Parameters<typeof stanowiskaNadaniaPoPakowaniu>[0], PARA.ruleId)).toEqual([])
    expect(db.organization.findUnique).not.toHaveBeenCalled()
  })

  it('nowej pary nie da się włączyć: odmowa przed jakimkolwiek zapisem (wyłączenie zapisanej pary: testy integracyjne)', async () => {
    const db = { $transaction: vi.fn() }
    expect(await ustawNadaniePoPakowaniu(db as unknown as Parameters<typeof ustawNadaniePoPakowaniu>[0], { stationId: 'st2', ruleId: 'r1' }, true, 'u1')).toBe(false)
    expect(db.$transaction).not.toHaveBeenCalled()
  })
})

describe('warunkiNadaniaPoPakowaniu: warunki automatu po „Spakowane” (bez wyłącznika z guzika)', () => {
  it('kompletne zamówienie spakowane na włączonym stanowisku z jednym profilem przewoźnika: nadanie z tym profilem', async () => {
    expect(await warunkiNadaniaPoPakowaniu(atrapa(stan()), A)).toEqual({ gabaryt: 'profil_mala' })
    expect(await warunkiNadaniaPoPakowaniu(atrapa(stan()), { ...A, adapterKey: WYSYLAM })).toEqual({ gabaryt: 'profil_flakon' })
  })

  it('para stanowisko–reguła niewłączona, inna reguła albo stanowisko wyłączone: odmowa', async () => {
    expect(await warunkiNadaniaPoPakowaniu(atrapa(stan({ settings: { profilePaczek: [profil('mala', 'shipx')] } })), A)).toEqual(WYLACZONE)
    expect(await warunkiNadaniaPoPakowaniu(atrapa(stan()), { ...A, ruleId: 'r2' })).toEqual(WYLACZONE)
    expect(await warunkiNadaniaPoPakowaniu(atrapa(stan({ stanowisko: false })), A)).toEqual(WYLACZONE)
  })

  it('moduł bez automatu (Base Courier, DPD) nawet przy włączonej parze: odmowa (obecne zachowanie, zob. plan 2.1)', async () => {
    const s = stan({ settings: { nadaniePoPakowaniu: [PARA], profilePaczek: [profil('bc', 'basecourier')] } })
    expect(await warunkiNadaniaPoPakowaniu(atrapa(s), { ...A, adapterKey: BASE_COURIER })).toEqual(WYLACZONE)
    expect(await warunkiNadaniaPoPakowaniu(atrapa(s), { ...A, adapterKey: 'dpd.zapis.v1' })).toEqual(WYLACZONE)
  })

  it('pakowanie próbne (CIEN): ćwiczenie „SPAKOWANE”, ale zamówienie bez statusu SPAKOWANE — odmowa, etykieta nie powstaje', async () => {
    // lib/stanowisko/cwiczenie.ts: w trybie CIEN zapis idzie tylko do PackDrill, `packOrderInTx` nie rusza statusu
    expect(await warunkiNadaniaPoPakowaniu(atrapa(stan({ zamowienie: { status: 'ZBIERANIE', packageNo: 1, parentOrderId: null } })), A)).toEqual(NIEKOMPLETNE)
  })

  it.each<[string, Partial<Stan>]>([
    ['brak ćwiczenia', { drill: null }],
    ['ćwiczenie „Nie spakowano”', { drill: { outcome: 'NIE_SPAKOWANO', actorId: 'u1', orderId: 'o1' } }],
    ['ćwiczenie innej osoby', { drill: { outcome: 'SPAKOWANE', actorId: 'u2', orderId: 'o1' } }],
    ['ćwiczenie innego zamówienia', { drill: { outcome: 'SPAKOWANE', actorId: 'u1', orderId: 'o2' } }],
    ['brak zamówienia', { zamowienie: null }],
    ['zamówienie już wysłane', { zamowienie: { status: 'WYSLANE', packageNo: 1, parentOrderId: null } }],
    ['druga paczka zamówienia', { zamowienie: { status: 'SPAKOWANE', packageNo: 2, parentOrderId: null } }],
    ['zamówienie podzielone (część)', { zamowienie: { status: 'SPAKOWANE', packageNo: 1, parentOrderId: 'o0' } }],
    ['zamówienie podzielone (rodzic z częścią)', { dziecko: true }],
    ['pozycja odrzucona albo bez produktu', { odrzucone: true }],
    ['otwarty brak', { brak: true }],
    ['aktywna przesyłka dodatkowa (dosyłka)', { dosylka: true }],
  ])('%s: odmowa bez nadania', async (_, z) => {
    expect(await warunkiNadaniaPoPakowaniu(atrapa(stan(z)), A)).toEqual(NIEKOMPLETNE)
  })

  it('kilka profili dla przewoźnika albo żaden: odmowa z prośbą o wybór ręczny', async () => {
    const kilka = stan({ settings: { nadaniePoPakowaniu: [PARA], profilePaczek: [profil('mala', 'shipx'), profil('duza', 'shipx')] } })
    expect(await warunkiNadaniaPoPakowaniu(atrapa(kilka), A)).toEqual(PROFIL)
    const zaden = stan({ settings: { nadaniePoPakowaniu: [PARA], profilePaczek: [profil('flakon', 'allegro')] } })
    expect(await warunkiNadaniaPoPakowaniu(atrapa(zaden), A)).toEqual(PROFIL)
  })

  it('kolejność odmów: wyłączona para przed kompletnością, kompletność przed profilem', async () => {
    const wszystko = stan({ settings: { profilePaczek: [] }, drill: null })
    expect(await warunkiNadaniaPoPakowaniu(atrapa(wszystko), A)).toEqual(WYLACZONE)
    const bezProfilu = stan({ settings: { nadaniePoPakowaniu: [PARA], profilePaczek: [] }, brak: true })
    expect(await warunkiNadaniaPoPakowaniu(atrapa(bezProfilu), A)).toEqual(NIEKOMPLETNE)
  })

  it('pyta o dosyłkę tylko o nieanulowane przesyłki dodatkowe i o braki inne niż rozwiązane/anulowane', async () => {
    const db = atrapa(stan())
    await warunkiNadaniaPoPakowaniu(db, A)
    expect(db.shipment.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { orderId: 'o1', extraNo: { gt: 0 }, state: { not: 'ANULOWANA' } } }))
    expect(db.shortage.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { orderId: 'o1', state: { notIn: ['RESOLVED', 'CANCELLED'] } } }))
    expect(db.orderLine.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { orderId: 'o1', removed: false, OR: [{ qtyRejected: { gt: 0 } }, { productId: null }] } }))
  })
})

describe('zlecDrukPoAutomatycznymNadaniu: jedno automatyczne zlecenie wydruku na przesyłkę', () => {
  const S = { id: 's1', orderId: 'o1', attempt: 2, trackingNumber: '620000', requestedBy: 'u1' }
  const NOW = new Date('2026-12-19T10:00:00Z')
  const plik = Buffer.from('ZPL')

  function dbDruku(o: { decyzja?: unknown; zlecenie?: boolean } = {}) {
    const db = {
      orderEvent: { findFirst: vi.fn(async () => (o.decyzja === undefined ? null : { data: o.decyzja })), create: vi.fn(async () => ({})) },
      printJob: { findFirst: vi.fn(async () => (o.zlecenie ? { id: 'pj1' } : null)) },
    }
    return db as unknown as Parameters<typeof zlecDrukPoAutomatycznymNadaniu>[0] & typeof db
  }

  beforeEach(() => { utworzZlecenie.mockClear(); utworzZlecenie.mockImplementation(async () => undefined) })

  it('decyzja automatu dla tej przesyłki i próby: jedno zlecenie na stanowisko z decyzji, klucz przesyłki', async () => {
    const db = dbDruku({ decyzja: { shipmentId: 's1', stationId: 'st1', attempt: 2 } })
    await zlecDrukPoAutomatycznymNadaniu(db, S, 'ZPL', plik, NOW)
    expect(db.orderEvent.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { orderId: 'o1', kind: DRUK_PO_AUTOMATYCZNYM_NADANIU, AND: [{ data: { path: ['shipmentId'], equals: 's1' } }, { data: { path: ['attempt'], equals: 2 } }] },
    }))
    expect(utworzZlecenie).toHaveBeenCalledOnce()
    const [, z] = utworzZlecenie.mock.calls[0]! as [unknown, { stationId: string; typ: string; klucz: string; orderIds: string[]; rysuj: () => Promise<unknown> }]
    expect(z).toMatchObject({ stationId: 'st1', typ: 'etykieta', zrodlo: 'PANEL', klucz: kluczAutomatycznejEtykiety('s1'), kto: 'u1', orderIds: ['o1'], now: NOW })
    expect(await z.rysuj()).toEqual({ pliki: { zpl: plik }, opis: 'Etykieta 620000' })
  })

  it('PDF i brak numeru: plik PDF, opis ogólny', async () => {
    await zlecDrukPoAutomatycznymNadaniu(dbDruku({ decyzja: { stationId: 'st1' } }), { ...S, trackingNumber: null }, 'PDF', plik, NOW)
    const [, z] = utworzZlecenie.mock.calls[0]! as [unknown, { rysuj: () => Promise<unknown> }]
    expect(await z.rysuj()).toEqual({ pliki: { pdf: plik }, opis: 'Etykieta przesyłki' })
  })

  it('przesyłka bez decyzji automatu (nadanie przyciskiem): pobranie etykiety niczego nie drukuje automatycznie', async () => {
    const db = dbDruku()
    await zlecDrukPoAutomatycznymNadaniu(db, S, 'PDF', plik, NOW)
    expect(db.printJob.findFirst).not.toHaveBeenCalled()
    expect(utworzZlecenie).not.toHaveBeenCalled()
  })

  it('zlecenie z tym kluczem już jest (opóźniony numer, ponowne „Pobierz etykietę”): bez drugiego wydruku', async () => {
    const db = dbDruku({ decyzja: { stationId: 'st1' }, zlecenie: true })
    await zlecDrukPoAutomatycznymNadaniu(db, S, 'PDF', plik, NOW)
    expect(db.printJob.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { idempotencyKey: kluczAutomatycznejEtykiety('s1') } }))
    expect(utworzZlecenie).not.toHaveBeenCalled()
  })

  it('błąd druku (np. brak drukarki): zdarzenie NIE_ZLECONO_ETYKIETY z powodem, bez wyjątku', async () => {
    utworzZlecenie.mockImplementation(async () => { throw new BladDruku('Stanowisko nie ma drukarki etykiet.') })
    const db = dbDruku({ decyzja: { stationId: 'st1' } })
    await expect(zlecDrukPoAutomatycznymNadaniu(db, S, 'PDF', plik, NOW)).resolves.toBeUndefined()
    expect(db.orderEvent.create).toHaveBeenCalledWith({ data: { orderId: 'o1', kind: NIE_ZLECONO_ETYKIETY, actorId: 'system:wysylka', data: { shipmentId: 's1', powod: 'Stanowisko nie ma drukarki etykiet.' } } })
  })

  it('inny błąd niż błąd druku idzie wyżej', async () => {
    utworzZlecenie.mockImplementation(async () => { throw new Error('baza') })
    const db = dbDruku({ decyzja: { stationId: 'st1' } })
    await expect(zlecDrukPoAutomatycznymNadaniu(db, S, 'PDF', plik, NOW)).rejects.toThrow('baza')
    expect(db.orderEvent.create).not.toHaveBeenCalled()
  })
})

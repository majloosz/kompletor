// Granice okna automatu „Po utworzeniu etykiety” (21.12.2026): które zamówienia worker `kontynuujSciezki` i licznik
// potwierdzenia przy włączeniu procedury (`ileDomknieAutomat`) biorą do domknięcia. Bez bazy: `whereKandydatow` to
// czysty filtr Prisma, a `wstrzymanePoEtykiecie` i `ileDomknieAutomat` dostają atrapę klienta z zapisem zapytań.
import { describe, expect, it } from 'vitest'
import { SCIEZKA_WSTRZYMANA, SCIEZKA_ZATRZYMANA } from '../rdzen/sciezka'
import { ileDomknieAutomat, KONTYNUACJA_PO_MS, OKNO_PO_ETYKIECIE_MS, PRZED_SPAKOWANIEM, whereKandydatow, wstrzymanePoEtykiecie } from './po-etykiecie'

const NOW = new Date('2026-12-21T10:00:00.000Z')
const T = NOW.getTime()
const ms = (d: number) => new Date(T - d)

type Zakres = { gte?: Date; lte?: Date }
/** Zakres createdAt z filtra przesyłek kandydata (Prisma: gte i lte włącznie). */
function zakres(where: ReturnType<typeof whereKandydatow>): Zakres {
  const some = (where.carrierShipments as { some: { state: string; createdAt: Zakres } }).some
  expect(some.state).toBe('UTWORZONA')
  return some.createdAt
}
function wZakresie(z: Zakres, d: Date): boolean {
  return (!z.gte || d.getTime() >= z.gte.getTime()) && (!z.lte || d.getTime() <= z.lte.getTime())
}

describe('whereKandydatow: okno przesyłek dla workera', () => {
  it('stałe: okno 3 doby, worker od 2 minut (młodsze obsługuje hak przy utworzeniu)', () => {
    expect(OKNO_PO_ETYKIECIE_MS).toBe(3 * 86_400_000)
    expect(KONTYNUACJA_PO_MS).toBe(2 * 60_000)
  })

  it('tylko zamówienia przed „Spakowane”', () => {
    const w = whereKandydatow(NOW)
    expect(w.status).toEqual({ in: ['DO_REALIZACJI', 'ZBIERANIE', 'ZEBRANE'] })
    expect([...PRZED_SPAKOWANIEM]).toEqual(['DO_REALIZACJI', 'ZBIERANIE', 'ZEBRANE'])
  })

  it('granica starości: dokładnie 3 doby wchodzi, 1 ms starsza już nie (domyka człowiek przyciskiem „Domknij”)', () => {
    const z = zakres(whereKandydatow(NOW))
    expect(z.gte).toEqual(ms(OKNO_PO_ETYKIECIE_MS))
    expect(wZakresie(z, ms(OKNO_PO_ETYKIECIE_MS))).toBe(true)
    expect(wZakresie(z, ms(OKNO_PO_ETYKIECIE_MS - 1))).toBe(true)
    expect(wZakresie(z, ms(OKNO_PO_ETYKIECIE_MS + 1))).toBe(false)
  })

  it('granica młodości: przesyłka sprzed dokładnie 2 minut wchodzi, 1 ms młodsza zostaje dla haka', () => {
    const z = zakres(whereKandydatow(NOW))
    expect(z.lte).toEqual(ms(KONTYNUACJA_PO_MS))
    expect(wZakresie(z, ms(KONTYNUACJA_PO_MS))).toBe(true)
    expect(wZakresie(z, ms(KONTYNUACJA_PO_MS + 1))).toBe(true)
    expect(wZakresie(z, ms(KONTYNUACJA_PO_MS - 1))).toBe(false)
    expect(wZakresie(z, NOW)).toBe(false)
  })

  it('doTeraz (licznik przy włączeniu procedury): bez dolnej granicy wieku, ta sama granica 3 dób', () => {
    const z = zakres(whereKandydatow(NOW, { doTeraz: true }))
    expect(z.lte).toBeUndefined()
    expect(wZakresie(z, NOW)).toBe(true)
    expect(wZakresie(z, ms(1))).toBe(true)
    expect(wZakresie(z, ms(KONTYNUACJA_PO_MS - 1))).toBe(true)
    expect(wZakresie(z, ms(OKNO_PO_ETYKIECIE_MS))).toBe(true)
    expect(wZakresie(z, ms(OKNO_PO_ETYKIECIE_MS + 1))).toBe(false)
  })

  it('nie zmienia przekazanej daty', () => {
    const now = new Date(T)
    whereKandydatow(now)
    whereKandydatow(now, { doTeraz: true })
    expect(now.getTime()).toBe(T)
  })
})

type Wiersz = { id: string; carrierShipments: { createdAt: Date }[]; events: { createdAt: Date }[] }
function atrapaZamowien(wiersze: Wiersz[]) {
  const zapytania: unknown[] = []
  const liczenia: unknown[] = []
  return {
    zapytania,
    liczenia,
    order: {
      findMany: async (args: unknown) => {
        zapytania.push(args)
        return wiersze
      },
      count: async (args: unknown) => {
        liczenia.push(args)
        return 7
      },
    },
  }
}
const wiersz = (id: string, przesylka: number | null, wstrzymanie: number | null): Wiersz => ({
  id,
  carrierShipments: przesylka === null ? [] : [{ createdAt: ms(przesylka) }],
  events: wstrzymanie === null ? [] : [{ createdAt: ms(wstrzymanie) }],
})

describe('wstrzymanePoEtykiecie: wstrzymanie przez osobę a nowa etykieta', () => {
  it('wstrzymanie w tej samej milisekundzie co etykieta wstrzymuje (jak `wstrzymanyTx` w rdzeniu: gte)', async () => {
    const db = atrapaZamowien([wiersz('rowno', 60_000, 60_000)])
    expect(await wstrzymanePoEtykiecie(db as never, {})).toEqual(['rowno'])
  })

  it('wstrzymanie 1 ms po etykiecie wstrzymuje, 1 ms przed nią nie (nowa etykieta znosi wstrzymanie)', async () => {
    const db = atrapaZamowien([wiersz('po', 60_000, 60_000 - 1), wiersz('przed', 60_000, 60_000 + 1)])
    expect(await wstrzymanePoEtykiecie(db as never, {})).toEqual(['po'])
  })

  it('bez przesyłki UTWORZONA każde wstrzymanie się liczy; bez wpisu wstrzymania nic', async () => {
    const db = atrapaZamowien([wiersz('bez-przesylki', null, OKNO_PO_ETYKIECIE_MS * 10), wiersz('bez-wpisu', 60_000, null)])
    expect(await wstrzymanePoEtykiecie(db as never, {})).toEqual(['bez-przesylki'])
  })

  it('zapytanie: przekazany filtr kandydatów + wpis SCIEZKA_WSTRZYMANA, najnowsza UTWORZONA i najnowszy wpis', async () => {
    const db = atrapaZamowien([])
    const where = whereKandydatow(NOW)
    await wstrzymanePoEtykiecie(db as never, where)
    const q = db.zapytania[0] as { where: Record<string, unknown>; select: { carrierShipments: Record<string, unknown>; events: Record<string, unknown> } }
    expect(q.where).toEqual({ ...where, events: { some: { kind: SCIEZKA_WSTRZYMANA } } })
    expect(q.select.carrierShipments).toMatchObject({ where: { state: 'UTWORZONA' }, orderBy: { createdAt: 'desc' }, take: 1 })
    expect(q.select.events).toMatchObject({ where: { kind: SCIEZKA_WSTRZYMANA }, orderBy: { createdAt: 'desc' }, take: 1 })
  })
})

describe('ileDomknieAutomat: liczba do potwierdzenia przy włączeniu procedury', () => {
  function atrapa(odmowy: string[], wiersze: Wiersz[]) {
    const z = atrapaZamowien(wiersze)
    const alerty: unknown[] = []
    return {
      ...z,
      alerty,
      alert: {
        findMany: async (args: unknown) => {
          alerty.push(args)
          return odmowy.map((ref) => ({ ref }))
        },
      },
    }
  }

  it('liczy całe okno do teraz (bez progu 2 minut) i wyklucza otwarte odmowy ścieżki oraz wstrzymane', async () => {
    const db = atrapa(['odm-1'], [wiersz('wstrz', 60_000, 60_000), wiersz('nowa-etykieta', 60_000, 60_000 + 1)])
    expect(await ileDomknieAutomat(db as never, NOW)).toBe(7)
    expect(db.alerty[0]).toMatchObject({ where: { kind: SCIEZKA_ZATRZYMANA, closedAt: null, dedupeKey: { startsWith: 'sciezka:' } } })
    const c = db.liczenia[0] as { where: ReturnType<typeof whereKandydatow> & { id?: { notIn: string[] } } }
    expect(c.where.id).toEqual({ notIn: ['odm-1', 'wstrz'] })
    const z = zakres(c.where)
    expect(z.lte).toBeUndefined()
    expect(z.gte).toEqual(ms(OKNO_PO_ETYKIECIE_MS))
    expect(c.where.status).toEqual({ in: [...PRZED_SPAKOWANIEM] })
  })

  it('bez odmów i wstrzymań: zapytanie bez warunku `id`', async () => {
    const db = atrapa([], [wiersz('nowa-etykieta', 0, 1)])
    await ileDomknieAutomat(db as never, NOW)
    const c = db.liczenia[0] as { where: Record<string, unknown> }
    expect('id' in c.where).toBe(false)
    expect(c.where).toEqual(whereKandydatow(NOW, { doTeraz: true }))
  })
})

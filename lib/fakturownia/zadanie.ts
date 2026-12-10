// Przebieg Fakturowni firmy (zadanie workera `fakturownia`, co 2 min). Działa tylko, gdy program do faktur firmy to
// `fakturownia.v1`, jest magazyn i są sekrety. Każdy krok za własnym przełącznikiem (domyślnie wyłączone):
//   1. katalog: stany co 10 min, ceny co 90 min;
//   2. rezerwacje `res` dla zamówień przyjętych po włączeniu rezerwacji (konta w trybie Aktywny);
//   3. zwolnienie rezerwacji anulowanych zamówień (dokument sprzedaży już jest = błąd dla obsługi, nie usuwanie);
//   4. odczyt wyniku prób wystawienia sprzed blokady; bez potwierdzenia nadania nie ma nowych prób.
// Suchy przebieg nie zmienia bazy ani Fakturowni.
// Błąd jednego zamówienia zostaje przy nim (alert, stan BLAD), reszta przebiegu idzie dalej.
import type { Prisma, PrismaClient } from '@prisma/client'
import { parseUstawieniaDokumentow } from '../dokumenty/ustawienia'
import { resolveUnknownInvoices } from '../rdzen/rozchod'
import { resolveSecrets, type SecretSource } from '../sekrety'
import type { FetchLike } from '../zrodla/http'
import { FakturyFakturowni } from './faktury'
import { zapiszOczekiwanieNaDokument } from './etap-dokumentu'
import { przebiegKatalogu, type WynikKatalogu, indeksTowarow } from './katalog'
import { KlientFakturowni } from './klient'
import { BladRezerwacji, oznaczBladRezerwacji, STATUSY_REZERWACJI, zarezerwuj, zwolnij } from './rezerwacje'
import { FAKTUROWNIA_BRAK_NADANIA, FAKTUROWNIA_JOB, FAKTUROWNIA_KEY, katalogNalezny, parseUstawieniaFakturowni, SEKRET_DOMENA, SEKRET_TOKEN, SEKRETY_FAKTUROWNI } from './ustawienia'


export interface WynikPrzebiegu {
  pominiety?: string
  suchy?: boolean
  katalog?: Pick<WynikKatalogu, 'zapisane' | 'suchy'> & { zmian: { stany: number; ceny: number }; pominiete: number }
  rezerwacje?: Record<string, number>
  zwolnienia?: Record<string, number>
  dokumenty?: { wystawione: 0; blokada: string; odzyskane?: number; oczekujace?: number }
  bledy: string[]
}

const ostatniKatalog = new Map<string, { konfiguracja: string; stany?: number; ceny?: number }>()

export interface ZaleznosciPrzebiegu {
  secrets: SecretSource
  organizationId: string
  fetch?: FetchLike
  now?: Date
  signal?: AbortSignal
  /** Odstęp klienta HTTP (testy: 0). */
  minIntervalMs?: number
}

const licz = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1)

export async function przebiegFakturowni(db: PrismaClient, deps: ZaleznosciPrzebiegu): Promise<WynikPrzebiegu> {
  const now = deps.now ?? new Date()
  const wynik: WynikPrzebiegu = { bledy: [] }
  const org = await db.organization.findFirst({ select: { settings: true } })
  if (parseUstawieniaDokumentow(org?.settings ?? null, { maWfirme: false }).program !== FAKTUROWNIA_KEY) return { ...wynik, pominiety: 'program do faktur to nie Fakturownia' }
  const u = parseUstawieniaFakturowni(org?.settings ?? null)
  if (!u.magazynId) return { ...wynik, pominiety: 'brak magazynu Fakturowni' }
  const proby = await db.invoiceAttempt.count({ where: { program: FAKTUROWNIA_KEY, documentOnly: true, state: { in: ['UNKNOWN', 'SENDING'] } } })
  if (!(u.stany || u.ceny || u.rezerwacje || u.dokumenty || proby)) return { ...wynik, pominiety: 'wszystkie funkcje wyłączone' }
  const s = await resolveSecrets(db, SEKRETY_FAKTUROWNI, { ...deps.secrets, envFallback: false })
  if (!s[SEKRET_DOMENA] || !s[SEKRET_TOKEN]) return { ...wynik, pominiety: 'brak subdomeny albo tokenu Fakturowni' }
  const fetchApi: FetchLike = (url, init) => {
    deps.signal?.throwIfAborted()
    return (deps.fetch ?? fetch)(url, init)
  }
  const api = new KlientFakturowni({ subdomena: s[SEKRET_DOMENA], token: s[SEKRET_TOKEN], fetch: fetchApi, ...(deps.minIntervalMs !== undefined ? { minIntervalMs: deps.minIntervalMs, przerwaMs: 1 } : {}) })
  wynik.suchy = u.suchyPrzebieg

  let indeks: Promise<Map<string, number>> | undefined
  const towary = () => indeks ??= api.wszystkie('/products.json').then((rows) => indeksTowarow(rows).poKodzie)

  const konfiguracja = JSON.stringify([api.origin, u.magazynId, u.cennikId, u.cennikKlucz, u.produkty, u.stany, u.ceny, u.suchyPrzebieg])
  const poprzedni = ostatniKatalog.get(deps.organizationId)
  const ostatni = poprzedni?.konfiguracja === konfiguracja ? poprzedni : { konfiguracja }
  const nalezny = katalogNalezny(u, ostatni, now)
  deps.signal?.throwIfAborted()
  if (nalezny.stany || nalezny.ceny) {
    try {
      const k = await przebiegKatalogu(db, api, { ...u, ...nalezny }, { now, ...(deps.signal ? { signal: deps.signal } : {}) })
      ostatniKatalog.set(deps.organizationId, { ...ostatni, ...(nalezny.stany ? { stany: now.getTime() } : {}), ...(nalezny.ceny ? { ceny: now.getTime() } : {}) })
      wynik.katalog = { zapisane: k.zapisane, suchy: k.suchy, zmian: { stany: k.stany.length, ceny: k.ceny.length }, pominiete: k.pominiete.length }
      if (k.pominiete.length) console.log(`[${FAKTUROWNIA_JOB}] firma ${deps.organizationId}: katalog pominięte ${JSON.stringify(k.pominiete.slice(0, 50))}`)
    } catch (e) {
      wynik.bledy.push(`katalog: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))
    }
  }

  if (u.rezerwacje && u.rezerwacjeOd) {
    wynik.rezerwacje = {}
    wynik.zwolnienia = {}
    const konta = await db.channelConfig.findMany({ where: { statusMode: 'PRACA' }, select: { channel: true, channelAccountId: true } })
    const zPodzbioru = (await db.product.findMany({ where: { kind: 'STOCKED', sku: { in: u.produkty, mode: 'insensitive' } }, select: { id: true } })).map((p) => p.id)
    const kwalifikacja: Prisma.OrderWhereInput = {
      status: { in: [...STATUSY_REZERWACJI] },
      OR: konta,
      events: { some: { kind: 'PRZYJETE', createdAt: { gte: new Date(u.rezerwacjeOd) } } },
      reservations: { some: { state: 'ACTIVE', productId: { in: zPodzbioru } } },
      invoices: { none: { state: { in: ['SENDING', 'UNKNOWN', 'ISSUED'] } } },
    }
    const wToku = u.suchyPrzebieg ? [] : await db.fakturowniaRezerwacja.findMany({
      where: { stan: 'TWORZENIE', order: kwalifikacja }, orderBy: [{ updatedAt: 'asc' }, { orderId: 'asc' }], take: 25, select: { orderId: true },
    })
    const nowe = await db.order.findMany({
      where: { ...kwalifikacja, fakturowniaRezerwacje: { none: {} } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 50 - wToku.length, select: { id: true },
    })
    for (const id of [...wToku.map((r) => r.orderId), ...nowe.map((r) => r.id)]) {
      deps.signal?.throwIfAborted()
      try {
        licz(wynik.rezerwacje, await zarezerwuj(db, api, id, u, await towary(), { now }))
      } catch (e) {
        licz(wynik.rezerwacje, 'BLAD')
        if (e instanceof BladRezerwacji && e.trwaly && !u.suchyPrzebieg) await oznaczBladRezerwacji(db, id, e)
        else wynik.bledy.push(`rezerwacja ${id}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))
      }
    }
    const anulowane = await db.fakturowniaRezerwacja.findMany({
      where: { stan: { in: ['TWORZENIE', 'AKTYWNA', 'ZWALNIANIE'] }, order: { status: 'ANULOWANE' } },
      orderBy: [{ updatedAt: 'asc' }, { orderId: 'asc' }],
      select: { orderId: true },
      take: 50,
    })
    for (const { orderId: id } of anulowane) {
      deps.signal?.throwIfAborted()
      if (u.suchyPrzebieg) { licz(wynik.zwolnienia, 'SUCHY'); continue }
      try {
        licz(wynik.zwolnienia, await zwolnij(db, api, id, u, await towary()))
      } catch (e) {
        licz(wynik.zwolnienia, 'BLAD')
        if (e instanceof BladRezerwacji && e.trwaly && !u.suchyPrzebieg) await oznaczBladRezerwacji(db, id, e)
        else wynik.bledy.push(`zwolnienie ${id}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))
      }
    }
  }

  if (u.dokumenty || proby) wynik.dokumenty = { wystawione: 0, blokada: FAKTUROWNIA_BRAK_NADANIA }
  if (u.dokumenty && !u.suchyPrzebieg && wynik.dokumenty) {
    const magazynId = u.magazynId
    const paczki = await db.fakturowniaRezerwacja.findMany({
      where: { stan: 'AKTYWNA', providerAccountKey: { not: null }, order: {
        status: { not: 'ANULOWANE' }, fakturowniaDokument: { is: null },
        carrierShipments: { some: { state: 'UTWORZONA', extraNo: 0, labelFetchedAt: { not: null }, trackingNumber: { not: null } } },
      } },
      select: { orderId: true },
    })
    wynik.dokumenty.oczekujace = 0
    for (const { orderId } of paczki) {
      deps.signal?.throwIfAborted()
      try {
        if (await zapiszOczekiwanieNaDokument(db, api, orderId, magazynId, u.produkty, await towary())) wynik.dokumenty.oczekujace++
      } catch {
        wynik.bledy.push(`dokument ${orderId}: nie udało się potwierdzić gotowości paczki`)
      }
    }
  }
  if (proby && !u.suchyPrzebieg && wynik.dokumenty) {
    const budget = { left: 50, take() { deps.signal?.throwIfAborted(); return this.left-- > 0 } }
    try {
      const r = await resolveUnknownInvoices(db, new FakturyFakturowni(db, api), { now, budget })
      wynik.dokumenty.odzyskane = r.found
    } catch (e) {
      wynik.bledy.push(`dokumenty: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))
    }
  }
  return wynik
}

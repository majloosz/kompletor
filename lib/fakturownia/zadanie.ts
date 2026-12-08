// Przebieg Fakturowni firmy (zadanie workera `fakturownia`, co 2 min). Działa tylko, gdy program do faktur firmy to
// `fakturownia.v1`, jest magazyn i są sekrety. Każdy krok za własnym przełącznikiem (domyślnie wyłączone):
//   1. katalog (stany, ceny) co 10 min;
//   2. rezerwacje `res` dla zamówień przyjętych po włączeniu rezerwacji (konta w trybie Aktywny);
//   3. zwolnienie rezerwacji anulowanych zamówień (dokument sprzedaży już jest = błąd dla obsługi, nie usuwanie);
//   4. dokumenty sprzedaży wspólnym torem dokumentów (wystawianie włączone w Ustawieniach → Dokumenty sprzedaży).
// Suchy przebieg: katalog i rezerwacje liczą plan, dokumenty tylko liczba czekających; zero zapisów.
// Błąd jednego zamówienia zostaje przy nim (alert, stan BLAD), reszta przebiegu idzie dalej.
import type { PrismaClient } from '@prisma/client'
import type { OrderRecipient } from '../adaptery/kontrakt'
import { parseUstawieniaDokumentow } from '../dokumenty/ustawienia'
import { pendingDocuments, przebiegDokumentow, torDokumentow } from '../rdzen/kolejka-wfirmy'
import { resolveSecrets, type SecretSource } from '../sekrety'
import type { FetchLike } from '../zrodla/http'
import { FakturyFakturowni } from './faktury'
import { przebiegKatalogu, type WynikKatalogu, indeksTowarow } from './katalog'
import { KlientFakturowni } from './klient'
import { BladRezerwacji, oznaczBladRezerwacji, zarezerwuj, zwolnij } from './rezerwacje'
import { FAKTUROWNIA_JOB, FAKTUROWNIA_KEY, katalogNalezny, parseUstawieniaFakturowni, SEKRET_DOMENA, SEKRET_TOKEN, SEKRETY_FAKTUROWNI } from './ustawienia'


/** Statusy przyjętego zamówienia przed dokumentem sprzedaży: wtedy towar ma rezerwację w Fakturowni. */
const STATUSY_REZERWACJI = ['DO_REALIZACJI', 'ZBIERANIE', 'ZEBRANE', 'SPAKOWANE'] as const

export interface WynikPrzebiegu {
  pominiety?: string
  suchy?: boolean
  katalog?: Pick<WynikKatalogu, 'zapisane' | 'suchy'> & { zmian: { stany: number; ceny: number }; pominiete: number }
  rezerwacje?: Record<string, number>
  zwolnienia?: Record<string, number>
  dokumenty?: { wystawione: number; czeka?: number; limit: boolean }
  bledy: string[]
}

/** Ostatni przebieg katalogu w tym procesie (firma → chwila); restart workera = jeden przebieg więcej. */
const ostatniKatalog = new Map<string, { konfiguracja: string; czas: Date }>()
/** Indeks towarów Fakturowni (kod → id) na 10 min, jak produkcja (PRODUCT_INDEX_TTL): lista towarów to wiele stron. */
const indeksy = new Map<string, { origin: string; do: number; poKodzie: Map<string, number> }>()
const INDEKS_MS = 10 * 60_000

export interface ZaleznosciPrzebiegu {
  secrets: SecretSource
  organizationId: string
  odbiorca(orderId: string): Promise<OrderRecipient | null>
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
  if (!(u.stany || u.ceny || u.rezerwacje || u.dokumenty)) return { ...wynik, pominiety: 'wszystkie funkcje wyłączone' }
  const s = await resolveSecrets(db, SEKRETY_FAKTUROWNI, { ...deps.secrets, envFallback: false })
  if (!s[SEKRET_DOMENA] || !s[SEKRET_TOKEN]) return { ...wynik, pominiety: 'brak subdomeny albo tokenu Fakturowni' }
  const fetchApi: FetchLike = (url, init) => {
    deps.signal?.throwIfAborted()
    return (deps.fetch ?? fetch)(url, init)
  }
  const api = new KlientFakturowni({ subdomena: s[SEKRET_DOMENA], token: s[SEKRET_TOKEN], fetch: fetchApi, ...(deps.minIntervalMs !== undefined ? { minIntervalMs: deps.minIntervalMs, przerwaMs: 1 } : {}) })
  wynik.suchy = u.suchyPrzebieg

  const towary = async () => {
    const c = indeksy.get(deps.organizationId)
    deps.signal?.throwIfAborted()
    if (c && c.origin === api.origin && c.do > now.getTime()) return c.poKodzie
    const poKodzie = indeksTowarow(await api.wszystkie('/products.json')).poKodzie
    indeksy.set(deps.organizationId, { origin: api.origin, do: now.getTime() + INDEKS_MS, poKodzie })
    return poKodzie
  }

  const konfiguracja = JSON.stringify([api.origin, u.magazynId, u.cennikId, u.cennikKlucz, u.produkty, u.stany, u.ceny, u.suchyPrzebieg])
  const ostatni = ostatniKatalog.get(deps.organizationId)
  deps.signal?.throwIfAborted()
  if (katalogNalezny(u, ostatni?.konfiguracja === konfiguracja ? ostatni.czas : undefined, now)) {
    try {
      const k = await przebiegKatalogu(db, api, u, { now, ...(deps.signal ? { signal: deps.signal } : {}) })
      ostatniKatalog.set(deps.organizationId, { konfiguracja, czas: now })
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
    const nowe = konta.length && zPodzbioru.length
      ? await db.order.findMany({
          where: {
            status: { in: [...STATUSY_REZERWACJI] },
            OR: konta,
            events: { some: { kind: 'PRZYJETE', createdAt: { gte: new Date(u.rezerwacjeOd) } } },
            reservations: { some: { state: 'ACTIVE', productId: { in: zPodzbioru } } },
            fakturowniaRezerwacje: { none: { stan: { not: 'TWORZENIE' } } },
            invoices: { none: { state: { in: ['SENDING', 'UNKNOWN', 'ISSUED'] } } },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 50,
          select: { id: true },
        })
      : []
    for (const { id } of nowe) {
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
        if (await db.invoiceAttempt.count({ where: { orderId: id, state: 'ISSUED' } })) throw new BladRezerwacji('Zamówienie anulowane po wystawieniu dokumentu sprzedaży: rezerwacji nie ma już czego zwalniać, potrzebna korekta', true)
        licz(wynik.zwolnienia, await zwolnij(db, api, id, u))
      } catch (e) {
        licz(wynik.zwolnienia, 'BLAD')
        if (e instanceof BladRezerwacji && e.trwaly && !u.suchyPrzebieg) await oznaczBladRezerwacji(db, id, e)
        else wynik.bledy.push(`zwolnienie ${id}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))
      }
    }
  }

  if (u.dokumenty) {
    deps.signal?.throwIfAborted()
    const tor = await torDokumentow(db, FAKTUROWNIA_KEY)
    const konta = tor ? await db.channelConfig.findMany({ where: { statusMode: 'PRACA' }, select: { channel: true, channelAccountId: true } }) : []
    if (tor && u.suchyPrzebieg) wynik.dokumenty = { wystawione: 0, czeka: (await pendingDocuments(db, tor, 100, konta)).length, limit: false }
    else if (tor) {
      const faktury = new FakturyFakturowni(db, api, u, { odbiorca: deps.odbiorca, towary, ...(deps.fetch ? { fetch: deps.fetch } : {}), now: () => now })
      let left = 50
      const budget = { get left() { return left }, set left(v: number) { left = v }, take: () => { deps.signal?.throwIfAborted(); return left > 0 && left-- > 0 } }
      try {
        const r = await przebiegDokumentow(db, faktury, tor, { now, clock: () => new Date(), budget, konta, sprawdzFiltr: async () => true })
        wynik.dokumenty = { wystawione: r.wystawione, limit: !!r.limit }
      } catch (e) {
        wynik.bledy.push(`dokumenty: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))
      }
    }
  }
  return wynik
}

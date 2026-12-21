// Przebieg Fakturowni firmy (zadanie workera `fakturownia`, co 2 min). Działa tylko, gdy program do faktur firmy to
// `fakturownia.v1`, jest magazyn i są sekrety. Każdy krok za własnym przełącznikiem (domyślnie wyłączone):
//   1. rezerwacje `res` dla zamówień przyjętych po włączeniu rezerwacji (konta w trybie Aktywny);
//   2. zwolnienie rezerwacji anulowanych zamówień (dokument sprzedaży już jest = błąd dla obsługi, nie usuwanie)
//      oraz korekta RES w obiegu ZK po zmianie ilości przez biuro (stary RES zwolniony, nowy na poprawione pozycje);
//   3. katalog: stany co 10 min oraz po zmianach RES w pełnym obiegu ZK, ceny co 90 min;
//   4. sprzedaż w obiegu ZK po etykiecie oraz odczyt wcześniejszych prób.
// Suchy przebieg nie zmienia bazy ani Fakturowni.
// Błąd jednego zamówienia zostaje przy nim (alert, stan BLAD), reszta przebiegu idzie dalej.
import type { Prisma, PrismaClient } from '@prisma/client'
import { parseUstawieniaDokumentow } from '../dokumenty/ustawienia'
import { resolveUnknownInvoices } from '../rdzen/rozchod'
import { resolveSecrets, type SecretSource } from '../sekrety'
import type { FetchLike } from '../zrodla/http'
import { zewnetrznyStan } from './zrodlo-stanu'
import { zakonczDokument } from './finalizacja'
import { paczkaOdlozona, zamowienieOdlozone } from '../wysylka/druk-paczki'
import { BladPrzekazania } from './allegro'
import { BladTresci } from './dokument'
import { sprzedaj } from './sprzedaz'
import { FakturyFakturowni } from './faktury'
import { przebiegKorektFakturowni } from './korekta-zadanie'
import { zapisKorektFakturowni } from '../zwroty/dane-korekty-fakturowni'
import { zapiszOczekiwanieNaDokument } from './etap-dokumentu'
import { przebiegKatalogu, type WynikKatalogu, indeksTowarow } from './katalog'
import { BladFakturowni, KlientFakturowni } from './klient'
import { BRAK_TOWARU_ZK, BRAKI_OTWARTE, KANALY_OBIEGU_ZK, kanalObieguZk, obiegZkWlaczony } from './obieg-zk'
import { CZEKA_NA_KSEF } from './oczekiwanie-ksef'
import { BladRezerwacji, oznaczBladRezerwacji, oznaczBladZk, skorygujRezerwacjeZk, STATUSY_REZERWACJI, zarezerwuj, zwolnij } from './rezerwacje'
import { STATUS_BLAD, STATUS_ZK } from '../rdzen/statusy'
import { OPLACONE_DO_REALIZACJI, oznaczBladDokumentuZk, oznaczBladRezerwacjiZk, przejdzDoRealizacji, oznaczGenerowanieDokumentuZk } from './statusy-obiegu'
import { FAKTUROWNIA_BRAK_NADANIA, FAKTUROWNIA_JOB, FAKTUROWNIA_KEY, katalogNalezny, parseUstawieniaFakturowni, SEKRET_DOMENA, SEKRET_TOKEN, SEKRETY_FAKTUROWNI } from './ustawienia'


export interface WynikPrzebiegu {
  pominiety?: string
  suchy?: boolean
  katalog?: Pick<WynikKatalogu, 'zapisane' | 'suchy'> & { zmian: { stany: number; ceny: number }; pominiete: number }
  rezerwacje?: Record<string, number>
  zwolnienia?: Record<string, number>
  /** korekty RES po zmianie ilości przez biuro (`skorygujRezerwacjeZk`, decyzja 21.12.2026): wynik → liczba */
  korektyRes?: Record<string, number>
  /** zamówienia z ZK po potwierdzonym RES przeniesione do realizacji u przewoźnika (statusy-obiegu.ts) */
  doRealizacji?: number
  /** `wstrzymane`: paczki odłożone do wyjaśnienia (sprzedaż albo finalizacja czeka na „Wznów paczkę”) */
  dokumenty?: { wystawione: number; blokada?: string; odzyskane?: number; oczekujace?: number; wstrzymane?: number }
  korekty?: Awaited<ReturnType<typeof przebiegKorektFakturowni>>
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
  const korekty = zapisKorektFakturowni(org?.settings)
  if (!(u.stany || u.ceny || u.rezerwacje || u.dokumenty || proby || korekty)) return { ...wynik, pominiety: 'wszystkie funkcje wyłączone' }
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

  const konfiguracja = JSON.stringify([api.origin, u.magazynId, u.cennikId, u.cennikKlucz, u.pelnyKatalog ? null : u.produkty, u.stany, u.ceny, u.suchyPrzebieg, !!u.rezerwacjeZewnetrzne])
  const poprzedni = ostatniKatalog.get(deps.organizationId)
  const ostatni = poprzedni?.konfiguracja === konfiguracja ? poprzedni : { konfiguracja }
  const konta = u.rezerwacje && u.rezerwacjeOd
    ? await db.channelConfig.findMany({ where: { statusMode: 'PRACA' }, select: { channel: true, channelAccountId: true } })
    : []
  if (u.rezerwacje && u.rezerwacjeOd) {
    const zk = obiegZkWlaczony(u)
    wynik.rezerwacje = {}
    wynik.zwolnienia = {}
    const zPodzbioru = !u.pelnyKatalog && u.produkty.length
      ? (await db.product.findMany({ where: { kind: 'STOCKED', sku: { in: u.produkty, mode: 'insensitive' } }, select: { id: true } })).map((p) => p.id)
      : []
    const kwalifikacja: Prisma.OrderWhereInput = {
      status: { in: [...STATUSY_REZERWACJI] },
      OR: konta.map((konto) => zk && kanalObieguZk(konto.channel)
        ? { ...konto, OR: [
            { reservations: { some: { state: 'ACTIVE' } } },
            { lines: { some: { removed: false, productId: null } } },
            { status: 'DO_REALIZACJI', companyStatus: { in: [STATUS_ZK, STATUS_BLAD, 'BLAD_REZERWACJI'] }, shortages: { some: { state: { in: ['OPEN', 'SHIP_LATER'] } } } },
          ] }
        : { ...konto, reservations: { some: { state: 'ACTIVE', ...(u.pelnyKatalog ? {} : { productId: { in: zPodzbioru } }) } } }),
      events: { some: { kind: 'PRZYJETE', createdAt: { gte: new Date(u.rezerwacjeOd) } } },
      invoices: { none: { state: { in: ['SENDING', 'UNKNOWN', 'ISSUED'] } } },
    }
    const wToku = u.suchyPrzebieg ? [] : await db.fakturowniaRezerwacja.findMany({
      where: { stan: 'TWORZENIE', order: kwalifikacja }, orderBy: [{ updatedAt: 'asc' }, { orderId: 'asc' }], take: 25, select: { orderId: true },
    })
    const nowe = await db.order.findMany({
      where: { ...kwalifikacja, fakturowniaRezerwacje: { none: {} } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: (zk ? 45 : 50) - wToku.length, select: { id: true },
    })
    const doPonowienia = zk ? await db.fakturowniaRezerwacja.findMany({
      where: { stan: 'BLAD', docId: null, providerAccountKey: null, pozycje: { equals: {} }, order: { ...kwalifikacja, channel: { in: [...KANALY_OBIEGU_ZK] } } },
      orderBy: [{ updatedAt: 'asc' }, { orderId: 'asc' }],
      take: 50 - wToku.length - nowe.length,
      select: { orderId: true },
    }) : []
    for (const id of [...wToku.map((r) => r.orderId), ...nowe.map((r) => r.id), ...doPonowienia.map((r) => r.orderId)]) {
      deps.signal?.throwIfAborted()
      try {
        const stan = await zarezerwuj(db, api, id, u, await towary(), { now })
        licz(wynik.rezerwacje, stan)
        if (zk && !u.suchyPrzebieg && stan === 'NIEPOTWIERDZONA') {
          await oznaczBladRezerwacjiZk(db, id, 'Nie potwierdzono zapisu RES w Fakturowni. Worker ponowi odczyt.')
        }
      } catch (e) {
        licz(wynik.rezerwacje, 'BLAD')
        if (!u.suchyPrzebieg && (e instanceof BladRezerwacji || e instanceof BladFakturowni) && zk && await db.order.count({ where: { id, channel: { in: [...KANALY_OBIEGU_ZK] } } })) {
          await oznaczBladZk(db, id, e instanceof BladRezerwacji ? e : new BladRezerwacji(e.message, false))
          // workflow krok 1: RES się nie utworzył → „Błąd” (suchy przebieg nie zmienia statusów)
          await oznaczBladRezerwacjiZk(db, id, e.message).catch((b) => { wynik.bledy.push(`status błędu ${id}: ${b instanceof Error ? b.message : String(b)}`.slice(0, 300)) })
        }
        else if (e instanceof BladRezerwacji && e.trwaly && !u.suchyPrzebieg) await oznaczBladRezerwacji(db, id, e)
        else wynik.bledy.push(`rezerwacja ${id}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))
      }
    }
    // korekta RES po zmianie ilości przez biuro (decyzja Miłosza 21.12.2026): zamówienie z „Błąd” albo po braku towaru,
    // przed spakowaniem, bez otwartego braku; stary RES zwolniony, nowy na poprawione pozycje (`skorygujRezerwacjeZk`)
    if (zk && !u.suchyPrzebieg) {
      wynik.korektyRes = {}
      const doKorekty = await db.order.findMany({
        where: {
          channel: { in: [...KANALY_OBIEGU_ZK] }, status: { in: ['DO_REALIZACJI', 'ZBIERANIE', 'ZEBRANE'] },
          shortages: { none: { state: { in: BRAKI_OTWARTE } } },
          OR: [
            { fakturowniaRezerwacje: { some: { stan: 'ZWALNIANIE' } } },
            { fakturowniaRezerwacje: { some: { stan: 'AKTYWNA', docId: { not: null } } },
              OR: [{ companyStatus: { in: [STATUS_BLAD, 'BLAD_REZERWACJI'] } }, { events: { some: { kind: BRAK_TOWARU_ZK } } }] },
          ],
        },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }], take: 50, select: { id: true },
      })
      for (const { id } of doKorekty) {
        deps.signal?.throwIfAborted()
        try {
          const stan = await skorygujRezerwacjeZk(db, api, id, u, towary, { now })
          if (stan !== 'NIE_DOTYCZY') licz(wynik.korektyRes, stan)
        } catch (e) {
          licz(wynik.korektyRes, 'BLAD')
          if (e instanceof BladRezerwacji || e instanceof BladFakturowni) await oznaczBladZk(db, id, e instanceof BladRezerwacji ? e : new BladRezerwacji(e.message, false))
          wynik.bledy.push(`korekta RES ${id}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))
        }
      }
    }
    // workflow krok 1: potwierdzony RES → realizacja u przewoźnika (z „ZK” i z „Błąd” po udanym ponowieniu)
    if (zk && !u.suchyPrzebieg) {
      const potwierdzone = await db.order.findMany({
        where: { status: 'DO_REALIZACJI', channel: { in: [...KANALY_OBIEGU_ZK] },
          // opłacone z ZK idą do realizacji; „Błąd” po udanym ponowieniu schodzi także bez wpłaty (wraca do ZK)
          OR: [{ companyStatus: STATUS_ZK, paymentState: { in: [...OPLACONE_DO_REALIZACJI] } }, { companyStatus: { in: [STATUS_BLAD, 'BLAD_REZERWACJI'] } }],
          fakturowniaRezerwacje: { some: { stan: 'AKTYWNA', docId: { not: null } } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 50, select: { id: true },
      })
      for (const { id } of potwierdzone) {
        deps.signal?.throwIfAborted()
        try {
          if (await przejdzDoRealizacji(db, id)) wynik.doRealizacji = (wynik.doRealizacji ?? 0) + 1
        } catch (e) {
          wynik.bledy.push(`realizacja ${id}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))
        }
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

  const nalezny = katalogNalezny(u, ostatni, now)
  if (zewnetrznyStan(u) && (wynik.rezerwacje?.UTWORZONA || wynik.rezerwacje?.ZNALEZIONA || wynik.zwolnienia?.ZWOLNIONA || wynik.korektyRes?.UTWORZONA || wynik.korektyRes?.ZNALEZIONA)) nalezny.stany = true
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

  const obieg = obiegZkWlaczony(u) && u.dokumenty
  const zamowieniaZk: Prisma.OrderWhereInput = obieg ? {
    status: 'SPAKOWANE', OR: konta.filter(k => kanalObieguZk(k.channel)),
    events: { some: { kind: 'PRZYJETE', createdAt: { gte: new Date(u.rezerwacjeOd!) } } },
  } : { status: { not: 'ANULOWANE' } }
  if (u.dokumenty || proby) wynik.dokumenty = { wystawione: 0, ...(!obieg ? { blokada: FAKTUROWNIA_BRAK_NADANIA } : {}) }
  if (u.dokumenty && !u.suchyPrzebieg && wynik.dokumenty) {
    const magazynId = u.magazynId
    const paczki = await db.fakturowniaRezerwacja.findMany({
      where: { stan: 'AKTYWNA', providerAccountKey: { not: null }, order: {
        ...zamowieniaZk, fakturowniaDokument: { is: null },
        carrierShipments: { some: { state: 'UTWORZONA', extraNo: 0, labelFetchedAt: { not: null }, trackingNumber: { not: null } } },
      } },
      select: { orderId: true },
    })
    wynik.dokumenty.oczekujace = 0
    for (const { orderId } of paczki) {
      deps.signal?.throwIfAborted()
      try {
        if (await zapiszOczekiwanieNaDokument(db, api, orderId, magazynId, u.pelnyKatalog ? null : u.produkty, await towary())) {
          if (obieg) await oznaczGenerowanieDokumentuZk(db, orderId, 'Rozpoczęto generowanie dokumentu.')
          wynik.dokumenty.oczekujace++
          continue
        }
        if (!obieg) continue
      } catch {
        if (!obieg) {
          wynik.bledy.push(`dokument ${orderId}: nie udało się potwierdzić gotowości paczki`)
          continue
        }
      }
      // odłożona paczka to decyzja osoby, nie błąd: bez „Błąd” i bez lastError; powód pokazuje sprawa druku
      if (await zamowienieOdlozone(db, orderId)) {
        wynik.dokumenty.wstrzymane = (wynik.dokumenty.wstrzymane ?? 0) + 1
        continue
      }
      const lastError = 'Wstrzymano dokument. Sprawdź kompletność paczki, etykietę z numerem i zgodność rezerwacji RES w Fakturowni.'
      wynik.bledy.push(`dokument ${orderId}: ${lastError}`)
      await db.fakturowniaRezerwacja.updateMany({ where: { orderId, stan: 'AKTYWNA', lastError: null }, data: { lastError } })
      // workflow krok 2: paczka po nadaniu nie przeszła do dokumentu → „Błąd” (ponowienie w kolejnym przebiegu)
      if (obieg) await oznaczBladDokumentuZk(db, orderId, lastError).catch((b) => { wynik.bledy.push(`status błędu ${orderId}: ${b instanceof Error ? b.message : String(b)}`.slice(0, 300)) })
    }
  }
  if (obieg && !u.suchyPrzebieg && wynik.dokumenty) {
    const zadania = await db.fakturowniaDokument.findMany({
      where: { completedAt: null, state: { in: ['OCZEKUJE_NA_WZ', 'UZGODNIONY'] }, order: zamowieniaZk },
      select: { id: true, orderId: true, state: true, shipmentId: true, saleStartedAt: true, releaseStartedAt: true }, orderBy: { updatedAt: 'asc' }, take: 50,
    })
    for (const { id, orderId, state, shipmentId, saleStartedAt, releaseStartedAt } of zadania) {
      deps.signal?.throwIfAborted()
      let powod = 'Sprawdź kompletność zamówienia, rezerwację i ustawienia konta.'
      // „Błąd” tylko przy błędzie; oczekiwanie na odczyt w Fakturowni albo na KSeF to zwykłe czekanie
      let blad = true
      // paczka odłożona do wyjaśnienia (decyzja 18.12.2026): sprzedaż jeszcze nieruszona w Fakturowni czeka; sprzedaż
      // już rozpoczęta (RES zwalniany, PA/FS w drodze) kończy się, ale PDF, Allegro i „Wysłane” czekają na wznowienie
      const wstrzymana = () => paczkaOdlozona(db, orderId, shipmentId)
      const wstrzymaj = () => { wynik.dokumenty!.wstrzymane = (wynik.dokumenty!.wstrzymane ?? 0) + 1 }
      if ((state === 'UZGODNIONY' || (!saleStartedAt && !releaseStartedAt)) && await wstrzymana()) {
        wstrzymaj()
        continue
      }
      try {
        await oznaczGenerowanieDokumentuZk(db, orderId, 'Rozpoczęto generowanie dokumentu.')
        const stan = state === 'UZGODNIONY' ? state : await sprzedaj(db, api, orderId, u, await towary(), now, fetchApi, deps.secrets)
        if (stan === 'CZEKA_KSEF') {
          await db.fakturowniaDokument.updateMany({
            where: { id, completedAt: null, OR: [{ deliveryError: null }, { deliveryError: { not: CZEKA_NA_KSEF } }] },
            data: { deliveryError: CZEKA_NA_KSEF },
          })
          await oznaczGenerowanieDokumentuZk(db, orderId, 'Dokument wystawiony, czeka na przyjęcie w KSeF.')
          continue
        }
        if (stan === 'UZGODNIONY') {
          if (state !== stan) wynik.dokumenty.wystawione++
          if (await wstrzymana()) {
            wstrzymaj()
            continue
          }
          // sukces: finalizacja zdejmuje „Błąd” i przenosi do „Wysłane” w jednej transakcji
          if (await zakonczDokument(db, api, id, deps, now)) continue
          // odłożenie w trakcie finalizacji: zakonczDokument sprawdza je pod blokadą i nie przenosi do „Wysłane”
          if (await wstrzymana()) {
            wstrzymaj()
            continue
          }
        }
        if (stan === 'CZEKA') {
          powod = 'Oczekiwanie na potwierdzenie rezerwacji, sprzedaży lub WZ w Fakturowni.'
          blad = false
        }
      } catch (e) {
        powod = e instanceof BladPrzekazania || e instanceof BladTresci ? e.message : 'Sprawdź dokument, WZ, dostęp do PDF i połączenie z operatorem.'
      }
      wynik.bledy.push(`dokument ${orderId}: ${powod}`)
      await db.fakturowniaDokument.updateMany({ where: { id, completedAt: null }, data: { deliveryError: powod } })
      // workflow krok 3: paragon/faktura, WZ, PDF albo przekazanie do Allegro się nie udało → „Błąd”
      if (!blad) await oznaczGenerowanieDokumentuZk(db, orderId, powod)
      if (blad) await oznaczBladDokumentuZk(db, orderId, powod).catch((b) => { wynik.bledy.push(`status błędu ${orderId}: ${b instanceof Error ? b.message : String(b)}`.slice(0, 300)) })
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
  if (korekty) {
    try {
      wynik.korekty = await przebiegKorektFakturowni(db, api, now, deps.signal)
    } catch (e) {
      wynik.bledy.push(`korekty: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))
    }
  }
  return wynik
}

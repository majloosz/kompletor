// Rezerwacja towaru w Fakturowni: dokument magazynowy `res` o numerze „REZ/<id zamówienia>” w magazynie z ustawień
// (jak produkcja: REZ/BL/<id>, app/providers.py). Rezerwacja zmniejsza dostępność w Fakturowni, więc inne źródła
// sprzedaży widzą towar zajęty od przyjęcia zamówienia, nie od faktury.
//
// Odporność na awarie: wiersz `FakturowniaRezerwacja` (TWORZENIE) powstaje przed POST; każde ponowienie najpierw szuka
// dokumentu po numerze, więc awaria między POST a zapisem id nie daje drugiej rezerwacji. Zwolnienie jest sprawdzone:
// dokument musi mieć rodzaj `res`, nasz numer i nasz magazyn, nie może być powiązany z WZ ani fakturą; po DELETE
// odczyt musi dać 404. Inaczej błąd dla obsługi (stan BLAD i alert), nigdy usuwanie cudzego dokumentu.
import type { Prisma, PrismaClient } from '@prisma/client'
import { organizationIdOf } from '../db'
import { alert } from '../rdzen/stan'
import { BladFakturowni, type KlientFakturowni } from './klient'
import { normalizujSku, type UstawieniaFakturowni } from './ustawienia'

export const numerRezerwacji = (orderId: string) => `REZ/${orderId}`
export const opisRezerwacji = (orderId: string) => `Rezerwacja do zamówienia Kompletora ${orderId}`

export class BladRezerwacji extends Error {
  constructor(
    message: string,
    /** true = ponowienie nic nie zmieni (decyzja obsługi); false = spróbować w następnym przebiegu. */
    readonly trwaly: boolean,
  ) {
    super(message)
    this.name = 'BladRezerwacji'
  }
}

/** Pozycje rezerwacji: id towaru Fakturowni → ilość w jednostce Fakturowni. */
export type PozycjeRezerwacji = Record<string, number>

type Dok = Record<string, unknown>

export function pasujeDoRezerwacji(doc: Dok | null | undefined, orderId: string, magazynId: number): boolean {
  return !!doc && doc['kind'] === 'res' && doc['number'] === numerRezerwacji(orderId) && String(doc['warehouse_id']) === String(magazynId)
}

/** Dokument powiązany z wydaniem albo sprzedażą (jak produkcja `cancellation_reservation_linked`): nie usuwamy. */
export function rezerwacjaPowiazana(doc: Dok): boolean {
  const linki = ['invoice_id', 'invoice_ids', 'invoices', 'warehouse_document_id', 'warehouse_document_ids', 'related_document_id', 'related_document_ids', 'wz_id', 'wz_ids', 'converted_to_id']
  const pusty = (v: unknown) => v === null || v === undefined || v === '' || v === 0 || v === '0' || (Array.isArray(v) && !v.length)
  return linki.some((k) => !pusty(doc[k])) || ['closed', 'completed', 'converted', 'cancelled'].some((k) => doc[k] === true || doc[k] === 'true' || doc[k] === 1)
}

/** Suma ilości z akcji magazynowych dokumentu: id towaru → ilość. */
export function ilosciZAkcji(akcje: unknown): PozycjeRezerwacji | null {
  if (!Array.isArray(akcje)) return null
  const out: PozycjeRezerwacji = {}
  for (const a of akcje as Dok[]) {
    const id = String(a?.['product_id'] ?? '')
    const q = Math.abs(Number(a?.['quantity']))
    if (!/^\d+$/.test(id) || !Number.isFinite(q) || q === 0) return null
    out[id] = Math.round(((out[id] ?? 0) + q) * 1000) / 1000
  }
  return out
}

const takieSame = (a: PozycjeRezerwacji, b: PozycjeRezerwacji) => {
  const ka = Object.keys(a).sort()
  const kb = Object.keys(b).sort()
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && Math.abs(a[k]! - b[k]!) < 1e-6)
}

/**
 * Pozycje do rezerwacji z rezerwacji Kompletora (ACTIVE) zamówienia, tylko produkty z podzbioru Fakturowni. Kg: gramy
 * Kompletora na kg Fakturowni. Towar z podzbioru bez jednoznacznego towaru w Fakturowni = błąd trwały (nie rezerwujemy
 * części zamówienia po cichu).
 */
export async function pozycjeDoRezerwacji(db: PrismaClient, orderId: string, u: UstawieniaFakturowni, poKodzie: Map<string, number>): Promise<PozycjeRezerwacji> {
  const res = await db.reservation.findMany({ where: { orderId, state: 'ACTIVE' }, select: { productId: true, qtyBase: true } })
  if (!res.length) return {}
  const produkty = await db.product.findMany({ where: { id: { in: [...new Set(res.map((r) => r.productId))] } }, select: { id: true, sku: true, unit: true, kind: true } })
  const byId = new Map(produkty.map((p) => [p.id, p]))
  const out: PozycjeRezerwacji = {}
  for (const r of res) {
    const p = byId.get(r.productId)
    if (!p || p.kind !== 'STOCKED' || !u.produkty.includes(normalizujSku(p.sku))) continue
    const towar = poKodzie.get(normalizujSku(p.sku))
    if (!towar) throw new BladRezerwacji(`Produkt ${p.sku} z listy Fakturowni nie ma jednoznacznego towaru w Fakturowni (kod)`, true)
    const q = p.unit === 'KG' ? r.qtyBase / 1000 : r.qtyBase
    out[String(towar)] = Math.round(((out[String(towar)] ?? 0) + q) * 1000) / 1000
  }
  return out
}

async function akcjeDokumentu(api: KlientFakturowni, doc: Dok): Promise<PozycjeRezerwacji | null> {
  if (Array.isArray(doc['warehouse_actions'])) return ilosciZAkcji(doc['warehouse_actions'])
  return ilosciZAkcji(await api.wszystkie('/warehouse_actions.json', { warehouse_document_id: String(doc['id']) }))
}

/** Dokument rezerwacji po numerze (przegląd listy dokumentów magazynowych). Dwa = błąd trwały. */
export async function znajdzRezerwacje(api: KlientFakturowni, orderId: string, magazynId: number): Promise<Dok | null> {
  const found: Dok[] = []
  for await (const rows of api.strony('/warehouse_documents.json')) for (const r of rows) if (pasujeDoRezerwacji(r, orderId, magazynId)) found.push(r)
  if (found.length > 1) throw new BladRezerwacji(`W Fakturowni są ${found.length} rezerwacje ${numerRezerwacji(orderId)}: usuń nadmiarową ręcznie`, true)
  return found[0] ?? null
}

async function zapisz(db: PrismaClient, orderId: string, data: Partial<{ docId: string | null; stan: 'TWORZENIE' | 'AKTYWNA' | 'ZWALNIANIE' | 'ZWOLNIONA' | 'BLAD'; pozycje: PozycjeRezerwacji; lastError: string | null }>): Promise<void> {
  const d = { ...data, ...(data.pozycje ? { pozycje: data.pozycje as Prisma.InputJsonObject } : {}) } as Prisma.FakturowniaRezerwacjaUncheckedUpdateInput
  await db.fakturowniaRezerwacja.update({ where: { organizationId_orderId: { organizationId: await orgId(db), orderId } }, data: d })
}

const orgId = async (db: PrismaClient): Promise<string> => organizationIdOf(db)

export type WynikRezerwacji = 'UTWORZONA' | 'ZNALEZIONA' | 'JUZ_JEST' | 'BEZ_POZYCJI' | 'SUCHY'

/**
 * Rezerwacja zamówienia w Fakturowni. Idempotentne: istniejąca rezerwacja (wiersz albo dokument o numerze) nie
 * powstaje drugi raz. Zmiana pozycji po rezerwacji = błąd trwały (obsługa decyduje, produkcja tak samo).
 */
export async function zarezerwuj(db: PrismaClient, api: KlientFakturowni, orderId: string, u: UstawieniaFakturowni, poKodzie: Map<string, number>, opts: { now?: Date } = {}): Promise<WynikRezerwacji> {
  if (!u.magazynId) throw new BladRezerwacji('Brak magazynu Fakturowni w ustawieniach', true)
  const magazyn = u.magazynId
  const organizationId = await orgId(db)
  const wiersz = await db.fakturowniaRezerwacja.findUnique({ where: { organizationId_orderId: { organizationId, orderId } } })
  if (wiersz && wiersz.stan !== 'TWORZENIE') return 'JUZ_JEST'
  const pozycje = await pozycjeDoRezerwacji(db, orderId, u, poKodzie)
  if (!Object.keys(pozycje).length) return 'BEZ_POZYCJI'
  if (wiersz && !takieSame(wiersz.pozycje as PozycjeRezerwacji, pozycje)) throw new BladRezerwacji('Pozycje zamówienia zmieniły się w trakcie zakładania rezerwacji w Fakturowni', true)
  if (u.suchyPrzebieg) return 'SUCHY'

  let doc = await znajdzRezerwacje(api, orderId, magazyn)
  let wynik: WynikRezerwacji = 'ZNALEZIONA'
  if (!wiersz) await db.fakturowniaRezerwacja.create({ data: { orderId, numer: numerRezerwacji(orderId), pozycje: pozycje as Prisma.InputJsonObject } })
  if (!doc) {
    const now = opts.now ?? new Date()
    let utworzony: Dok
    try {
      utworzony = await api.json<Dok>('POST', '/warehouse_documents.json', {
        json: {
          warehouse_document: {
            kind: 'res',
            number: numerRezerwacji(orderId),
            warehouse_id: magazyn,
            ...(u.klientRezerwacjiId ? { client_id: u.klientRezerwacjiId } : {}),
            issue_date: now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }),
            description: opisRezerwacji(orderId),
            warehouse_actions: Object.entries(pozycje).map(([product_id, quantity]) => ({ product_id: Number(product_id), quantity })),
          },
        },
      })
    } catch (e) {
      // odrzucenie przed zapisem (4xx poza 429): dokument nie powstał, wiersz można założyć od nowa po poprawce
      if (e instanceof BladFakturowni && e.httpStatus && e.httpStatus >= 400 && e.httpStatus < 500 && e.httpStatus !== 429) {
        await db.fakturowniaRezerwacja.delete({ where: { organizationId_orderId: { organizationId, orderId } } })
        throw new BladRezerwacji(`Fakturownia odrzuciła rezerwację: ${e.message}`, true)
      }
      throw e // niejasne: następny przebieg szuka po numerze
    }
    doc = await api.odczyt<Dok>(`/warehouse_documents/${String(utworzony['id'])}.json`)
    wynik = 'UTWORZONA'
  }
  if (!doc || !pasujeDoRezerwacji(doc, orderId, magazyn)) throw new BladRezerwacji(`Dokument ${numerRezerwacji(orderId)} w Fakturowni nie zgadza się z rezerwacją (rodzaj, numer albo magazyn)`, true)
  const akcje = await akcjeDokumentu(api, doc)
  if (!akcje || !takieSame(akcje, pozycje)) throw new BladRezerwacji(`Ilości w rezerwacji ${numerRezerwacji(orderId)} w Fakturowni różnią się od zamówienia`, true)
  await zapisz(db, orderId, { docId: String(doc['id']), stan: 'AKTYWNA', lastError: null })
  return wynik
}

export type WynikZwolnienia = 'ZWOLNIONA' | 'JUZ_ZWOLNIONA' | 'BRAK' | 'SUCHY'

/**
 * Sprawdzone zwolnienie rezerwacji (anulowanie albo przed wystawieniem dokumentu sprzedaży, który sam rozlicza stan).
 * Dokument zniknięty bez naszego DELETE = błąd trwały: mógł zostać zamieniony na WZ, sprawdza obsługa.
 */
export async function zwolnij(db: PrismaClient, api: KlientFakturowni, orderId: string, u: UstawieniaFakturowni): Promise<WynikZwolnienia> {
  if (!u.magazynId) throw new BladRezerwacji('Brak magazynu Fakturowni w ustawieniach', true)
  const magazyn = u.magazynId
  const organizationId = await orgId(db)
  const w = await db.fakturowniaRezerwacja.findUnique({ where: { organizationId_orderId: { organizationId, orderId } } })
  if (!w) return 'BRAK'
  if (w.stan === 'ZWOLNIONA') return 'JUZ_ZWOLNIONA'
  if (u.suchyPrzebieg) return 'SUCHY'
  let docId = w.docId
  if (!docId) {
    const d = await znajdzRezerwacje(api, orderId, magazyn)
    if (!d) {
      await zapisz(db, orderId, { stan: 'ZWOLNIONA', lastError: null })
      return 'JUZ_ZWOLNIONA'
    }
    docId = String(d['id'])
  }
  const sciezka = `/warehouse_documents/${docId}.json`
  const doc = await api.odczyt<Dok>(sciezka)
  if (!doc) {
    if (w.stan === 'ZWALNIANIE') {
      await zapisz(db, orderId, { stan: 'ZWOLNIONA', lastError: null })
      return 'ZWOLNIONA'
    }
    throw new BladRezerwacji(`Rezerwacji ${w.numer} nie ma w Fakturowni, choć Kompletor jej nie usuwał: sprawdź, czy nie zamieniono jej na WZ`, true)
  }
  if (!pasujeDoRezerwacji(doc, orderId, magazyn)) throw new BladRezerwacji(`Dokument ${docId} w Fakturowni nie jest rezerwacją ${w.numer} w magazynie ${magazyn}: nie usuwam`, true)
  if (rezerwacjaPowiazana(doc)) throw new BladRezerwacji(`Rezerwacja ${w.numer} jest powiązana z WZ albo fakturą w Fakturowni: nie usuwam`, true)
  await zapisz(db, orderId, { docId, stan: 'ZWALNIANIE' })
  await api.zadanie('DELETE', sciezka, { brakJakoNull: true })
  if (await api.odczyt(sciezka)) throw new BladRezerwacji(`Rezerwacja ${w.numer} nadal jest w Fakturowni po usunięciu`, false)
  await zapisz(db, orderId, { stan: 'ZWOLNIONA', lastError: null })
  return 'ZWOLNIONA'
}

/** Błąd trwały rezerwacji: stan BLAD, ślad i alert dla obsługi (raz na zamówienie). */
export async function oznaczBladRezerwacji(db: PrismaClient, orderId: string, e: BladRezerwacji): Promise<void> {
  const organizationId = await orgId(db)
  const lastError = e.message.slice(0, 1000)
  await db.fakturowniaRezerwacja.upsert({
    where: { organizationId_orderId: { organizationId, orderId } },
    create: { orderId, numer: numerRezerwacji(orderId), pozycje: {}, stan: 'BLAD', lastError },
    update: { stan: 'BLAD', lastError },
  })
  await alert(db, 'FAKTUROWNIA_REZERWACJA', orderId, `Rezerwacja w Fakturowni: ${e.message}`.slice(0, 1000), `fakturownia-rezerwacja:${orderId}`)
}

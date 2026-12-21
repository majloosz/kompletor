import { obiegZkWlaczony } from './zrodlo-stanu'
import { czekaWZk, STATUS_BLAD } from '../rdzen/statusy'
import { createHash } from 'node:crypto'
import type { Order, Prisma, ShortageState } from '@prisma/client'
import { programFaktur } from '../dokumenty/ustawienia'
import { obiekt } from '../pomocniki/json'
import { alert, DEFAULT_WAREHOUSE, loadCatalog, partsOf, type Db, type Tx } from '../rdzen/stan'
import { FAKTUROWNIA_KEY, normalizujSku, parseUstawieniaFakturowni, type UstawieniaFakturowni } from './ustawienia'

type ZamowienieZk = Pick<Order, 'id' | 'channel' | 'channelAccountId' | 'flags' | 'status'>

export const KANALY_OBIEGU_ZK = ['WOO', 'ALLEGRO'] as const
export const kanalObieguZk = (kanal: string) => KANALY_OBIEGU_ZK.some((k) => k === kanal)

export { obiegZkWlaczony }

export async function czyZamowienieWObieguZk(db: Db | Tx, o: ZamowienieZk, u: UstawieniaFakturowni): Promise<boolean> {
  if (!obiegZkWlaczony(u) || !kanalObieguZk(o.channel)) return false
  const [konto, przyjecie] = await Promise.all([
    db.channelConfig.findFirst({ where: { channel: o.channel, channelAccountId: o.channelAccountId, statusMode: 'PRACA' }, select: { channel: true } }),
    db.orderEvent.findFirst({ where: { orderId: o.id, kind: 'PRZYJETE', createdAt: { gte: new Date(u.rezerwacjeOd!) } }, select: { id: true } }),
  ])
  return !!konto && !!przyjecie
}

export type PozycjaZk = { id: string; sku: string; tysiaczne: number }
export type PelnePozycjeZk = { pozycje: PozycjaZk[]; lokalnyMagazynId: string | null; migawka: string }

/**
 * Braki otwarte: paczka jeszcze czeka na towar (przed spakowaniem). Brak cofnięty („Jednak jest”, RESOLVED) albo
 * zamknięty korektą ilości (CANCELLED) już nie wstrzymuje obiegu ani dokumentu (decyzja Miłosza 21.12.2026).
 */
export const BRAKI_OTWARTE: ShortageState[] = ['OPEN', 'SHIP_LATER']

export async function pelnePozycjeZk(db: Db | Tx, orderId: string): Promise<PelnePozycjeZk | { powod: string }> {
  const [linie, rezerwacje, brak] = await Promise.all([
    db.orderLine.findMany({ where: { orderId, removed: false }, select: { id: true, productId: true, qty: true, qtyRejected: true, channelSku: true } }),
    db.reservation.findMany({ where: { orderId, state: 'ACTIVE' }, select: { orderLineId: true, productId: true, warehouseId: true, qtyBase: true } }),
    db.shortage.findFirst({ where: { orderId, state: { in: BRAKI_OTWARTE } }, select: { id: true } }),
  ])
  const katalog = await loadCatalog(db, linie.flatMap((l) => l.productId && l.qty > l.qtyRejected ? [l.productId] : []))
  const oczekiwane = new Map<string, number>()
  const zKanalu = new Map<string, number>()
  for (const l of linie) {
    const ilosc = l.qty - l.qtyRejected
    if (ilosc <= 0) continue
    if (!l.productId) {
      const sku = normalizujSku(l.channelSku)
      if (!sku) return { powod: 'Brak SKU pozycji z kanału. Nie można sprawdzić towaru w Fakturowni.' }
      zKanalu.set(sku, (zKanalu.get(sku) ?? 0) + ilosc * 1000)
      continue
    }
    const produkt = katalog.get(l.productId)
    if (!produkt) return { powod: 'Brakuje produktu magazynowego w katalogu Kompletora.' }
    const skladniki = partsOf(produkt)
    if (produkt.kind === 'BUNDLE' && !skladniki.length) return { powod: 'Zestaw nie ma składników magazynowych.' }
    for (const s of skladniki) oczekiwane.set(JSON.stringify([l.id, s.productId]), s.perUnit * ilosc)
  }
  const poLinii = new Map<string, number>()
  const poProdukcie = new Map<string, number>()
  const magazyny = new Set<string>()
  for (const r of rezerwacje) {
    const klucz = JSON.stringify([r.orderLineId, r.productId])
    poLinii.set(klucz, (poLinii.get(klucz) ?? 0) + r.qtyBase)
    poProdukcie.set(r.productId, (poProdukcie.get(r.productId) ?? 0) + r.qtyBase)
    magazyny.add(r.warehouseId)
  }
  if (brak || poLinii.size !== oczekiwane.size || [...oczekiwane].some(([klucz, ilosc]) => poLinii.get(klucz) !== ilosc))
    return { powod: 'Czeka na przydział całego towaru do kompletacji.' }
  if (magazyny.size > 1) return { powod: 'Pozycje zamówienia są zarezerwowane w kilku magazynach.' }
  const lokalnyMagazynId = [...magazyny][0] ?? (zKanalu.size ? DEFAULT_WAREHOUSE : null)
  const produkty = await db.product.findMany({
    where: { id: { in: [...poProdukcie.keys()] } },
    select: { id: true, sku: true, unit: true, kind: true },
    orderBy: { id: 'asc' },
  })
  if (produkty.length !== poProdukcie.size) return { powod: 'Brakuje produktu magazynowego w katalogu Kompletora.' }
  const pozycje: PozycjaZk[] = []
  for (const p of produkty) {
    const sku = normalizujSku(p.sku)
    if (!sku) return { powod: 'Produkt magazynowy nie ma SKU w Kompletorze.' }
    const tysiaczne = poProdukcie.get(p.id)! * (p.unit === 'KG' ? 1 : 1000)
    if (p.kind !== 'STOCKED' || !Number.isSafeInteger(tysiaczne) || tysiaczne <= 0) return { powod: `Nieprawidłowa pozycja magazynowa SKU ${sku}.` }
    pozycje.push({ id: p.id, sku, tysiaczne: tysiaczne + (zKanalu.get(sku) ?? 0) })
    zKanalu.delete(sku)
  }
  for (const sku of [...zKanalu.keys()].sort()) pozycje.push({ id: `sku:${sku}`, sku, tysiaczne: zKanalu.get(sku)! })
  const migawka = createHash('sha256').update(JSON.stringify([lokalnyMagazynId, pozycje])).digest('hex')
  return { pozycje, lokalnyMagazynId, migawka }
}

export function mapujPozycjeZk(p: PelnePozycjeZk, towary: ReadonlyMap<string, number>): { pozycje: Record<string, number> } | { powod: string } {
  const pozycje: Record<string, number> = {}
  for (const { sku, tysiaczne } of p.pozycje) {
    const id = towary.get(sku)
    if (!id) return { powod: `SKU ${sku} nie ma jednoznacznego towaru magazynowego w Fakturowni. Popraw powiązanie. Kompletor ponowi próbę.` }
    if (id in pozycje) return { powod: `Kilka produktów Kompletora pasuje do kodu ${sku}. Popraw powiązanie. Kompletor ponowi próbę.` }
    pozycje[id] = tysiaczne / 1000
  }
  return { pozycje }
}

export function dowodZk(o: Pick<Order, 'flags'>) {
  return obiekt(obiekt(o.flags)['fakturowniaZk'])
}

export function flagiPotwierdzeniaZk(o: Pick<Order, 'flags'>, migawka: string, docId: string, magazynId: number): Prisma.InputJsonValue {
  return { ...obiekt(o.flags), fakturowniaZk: { migawka, docId, magazynId } } as Prisma.InputJsonValue
}

/** Zdarzenie zamówienia: brak towaru zgłoszony przy kompletacji w obiegu ZK po potwierdzonym RES (decyzja Miłosza 19.12.2026, 17:00). */
export const BRAK_TOWARU_ZK = 'BRAK_TOWARU_ZK'
/**
 * Przyczyna statusu „Błąd” przy braku towaru w obiegu ZK (decyzja Miłosza 19.12.2026, 17:00): bez paczki częściowej,
 * bez ręcznego domykania. Biuro poprawia ilości na dostępne, potem RES koryguje się sam (`skorygujRezerwacjeZk`,
 * decyzja 21.12.2026) i zwykły tok do dokumentu i „Wysłane”. Nadania brak nie blokuje (decyzja 21.12.2026).
 */
export const POWOD_BRAKU_TOWARU_ZK = 'Brak towaru przy kompletacji. Paczki nie spakujesz, dopóki biuro nie poprawi ilości zamówienia na te, które są na stanie (Przerwij zbieranie, potem zmiana ilości pozycji). Po korekcie rezerwacja RES w Fakturowni poprawi się sama, a zamówienie wróci do zwykłego toku: pakowanie, nadanie, dokument sprzedaży i „Wysłane”.'
/** Komunikat po nadaniu mimo braku towaru w obiegu ZK (decyzja Miłosza 21.12.2026: brak nie blokuje nadania). */
export const OSTRZEZENIE_NADANIA_Z_BRAKIEM_ZK = 'Uwaga: zamówienie ma brak towaru (status „Błąd”). Przesyłka powstała mimo braku. Dokument sprzedaży powstanie dopiero po korekcie ilości przez biuro i spakowaniu.'
/** Zdarzenie zmiany statusu firmy w obiegu ZK (statusy-obiegu.ts). */
export const ZDARZENIE_STATUSU_ZK = 'STATUS_OBIEGU_ZK'
const POWOD_COFNIECIA_BRAKU_ZK = 'Brak towaru cofnięty („Jednak jest”). Cały towar zgodny z RES, zamówienie wraca do toku.'
/** Etapy przed spakowaniem: tu brak towaru wstrzymuje obieg ZK (po spakowaniu brak już nie wchodzi, `markMissingInTx`). */
export const PRZED_SPAKOWANIEM_ZK: readonly string[] = ['DO_REALIZACJI', 'ZBIERANIE', 'ZEBRANE']

/**
 * Brak towaru zgłoszony przy kompletacji (stanowisko, transakcja „Na półce nie było”) w obiegu ZK z potwierdzonym RES:
 * zdarzenie z przyczyną, alert i status firmy „Błąd” (gdy jest aktywny). Spakowanie i nadanie odmawiają
 * (`stanObieguZk` → OCZEKUJE z `POWOD_BRAKU_TOWARU_ZK`), aż biuro poprawi ilości. Poza obiegiem ZK nic nie robi.
 */
export async function oznaczBrakTowaruZkTx(tx: Tx, orderId: string, actorId: string): Promise<boolean> {
  const o = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true, companyStatus: true } })
  if (!PRZED_SPAKOWANIEM_ZK.includes(o.status)) return false
  if ((await stanObieguZk(tx, orderId))?.powod !== POWOD_BRAKU_TOWARU_ZK) return false
  await tx.orderEvent.create({ data: { orderId, kind: BRAK_TOWARU_ZK, actorId, data: { powod: POWOD_BRAKU_TOWARU_ZK } } })
  await alert(tx, BRAK_TOWARU_ZK, orderId, POWOD_BRAKU_TOWARU_ZK, `brak-towaru-zk:${orderId}`)
  if (o.companyStatus === STATUS_BLAD) return true
  if (!await tx.orderStatusDef.count({ where: { key: STATUS_BLAD, active: true, baseStatus: 'DO_REALIZACJI' } })) return true
  const n = await tx.order.updateMany({ where: { id: orderId, status: o.status, companyStatus: o.companyStatus }, data: { companyStatus: STATUS_BLAD } })
  if (n.count) await tx.orderEvent.create({ data: { orderId, kind: ZDARZENIE_STATUSU_ZK, actorId: 'system:fakturownia', data: { etap: o.status, z: o.companyStatus, na: STATUS_BLAD, powod: POWOD_BRAKU_TOWARU_ZK.slice(0, 300) } } })
  return true
}

/**
 * „Jednak jest” przed spakowaniem: gdy cały towar znów zgadza się z RES (POTWIERDZONA), alert braku się zamyka, a gdy
 * „Błąd” ustawił brak towaru (`oznaczBrakTowaruZkTx`), status firmy wraca do poprzedniego. Inny „Błąd” zostaje.
 * Z „Do realizacji” zdejmuje go też worker (`przejdzDoRealizacji`), gdy pozycje znów zgadzają się z RES.
 */
export async function zdejmijBrakTowaruZkTx(tx: Tx, orderId: string): Promise<boolean> {
  const o = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true, companyStatus: true } })
  if (!PRZED_SPAKOWANIEM_ZK.includes(o.status)) return false
  if ((await stanObieguZk(tx, orderId))?.stan !== 'POTWIERDZONA') return false
  await tx.alert.updateMany({ where: { kind: BRAK_TOWARU_ZK, ref: orderId, closedAt: null }, data: { closedAt: new Date(), dedupeKey: null } })
  if (o.companyStatus !== STATUS_BLAD) return false
  const ostatnia = await tx.orderEvent.findFirst({ where: { orderId, kind: ZDARZENIE_STATUSU_ZK }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { data: true } })
  const d = obiekt(ostatnia?.data)
  if (d['na'] !== STATUS_BLAD || d['powod'] !== POWOD_BRAKU_TOWARU_ZK.slice(0, 300)) return false
  const z = typeof d['z'] === 'string' ? d['z'] : null
  const n = await tx.order.updateMany({ where: { id: orderId, status: o.status, companyStatus: STATUS_BLAD }, data: { companyStatus: z } })
  if (n.count) await tx.orderEvent.create({ data: { orderId, kind: ZDARZENIE_STATUSU_ZK, actorId: 'system:fakturownia', data: { etap: o.status, z: STATUS_BLAD, na: z, powod: POWOD_COFNIECIA_BRAKU_ZK } } })
  return n.count > 0
}

type StanZk =
  | { stan: 'POTWIERDZONA'; powod: null; pelne: PelnePozycjeZk }
  | { stan: 'OCZEKUJE' | 'BEZ_TOWARU' | 'ANULOWANA'; powod: string | null }

export async function stanObieguZk(db: Db | Tx, orderId: string): Promise<StanZk | null> {
  const o = await db.order.findUnique({ where: { id: orderId }, select: { id: true, channel: true, channelAccountId: true, flags: true, status: true, companyStatus: true } })
  if (!o) return null
  const czeka = kanalObieguZk(o.channel) && czekaWZk(o)
  const org = await db.organization.findFirst({ select: { settings: true } })
  const u = org && programFaktur(org.settings) === FAKTUROWNIA_KEY ? parseUstawieniaFakturowni(org.settings) : null
  if (!u || !obiegZkWlaczony(u)) {
    return czeka ? { stan: 'OCZEKUJE', powod: 'Zamówienie czeka w ZK. Rezerwacje w Fakturowni są wyłączone.' } : null
  }
  if (!await czyZamowienieWObieguZk(db, o, u)) {
    if (!czeka && !dowodZk(o)['docId']) return null
    return { stan: 'OCZEKUJE', powod: 'Rozpoczęty obieg ZK został wstrzymany. Sprawdź tryb pracy konta sprzedaży.' }
  }
  const r = await db.fakturowniaRezerwacja.findFirst({ where: { orderId }, select: { docId: true, providerAccountKey: true, stan: true, lastError: true } })
  if (o.status === 'ANULOWANE') {
    const powod = !r || r.stan === 'ZWOLNIONA' || (r.stan === 'BLAD' && !r.docId && !r.providerAccountKey) ? null : r.lastError ?? 'Czeka na potwierdzenie zwolnienia RES w Fakturowni.'
    return { stan: 'ANULOWANA', powod }
  }
  const p = await pelnePozycjeZk(db, orderId)
  if ('powod' in p) {
    // brak towaru po potwierdzonym RES (decyzja 19.12.2026, 17:00): czeka na korektę ilości przez biuro, bez paczki częściowej
    if (r?.stan === 'AKTYWNA' && r.docId && await db.shortage.count({ where: { orderId, state: { in: BRAKI_OTWARTE } } }))
      return { stan: 'OCZEKUJE', powod: POWOD_BRAKU_TOWARU_ZK }
    return { stan: 'OCZEKUJE', powod: p.powod }
  }
  if (!p.pozycje.length && !r?.docId) return { stan: 'BEZ_TOWARU', powod: null }
  if (!u.magazynId) return { stan: 'OCZEKUJE', powod: 'Wybierz magazyn Fakturowni, aby zarezerwować towar.' }
  const proof = dowodZk(o)
  if (r?.stan === 'AKTYWNA' && r.docId) {
    if (proof['migawka'] === p.migawka && proof['docId'] === r.docId && proof['magazynId'] === u.magazynId)
      return { stan: 'POTWIERDZONA', powod: null, pelne: p }
    return { stan: 'OCZEKUJE', powod: 'Aktualne pozycje lub magazyn różnią się od potwierdzonego RES. Sprawdź rezerwację w Fakturowni.' }
  }
  return { stan: 'OCZEKUJE', powod: r?.lastError ?? 'Czeka na potwierdzenie pełnej rezerwacji RES w Fakturowni.' }
}

// Statusy firmy w obiegu ZK według workflow Miłosza (18.12.2026, docs/plan-obiegu-zamowien.md, „Workflow docelowy”):
//   1. ZK → potwierdzony RES → „Do realizacji <kurier>” (status domyślny etapu dla przewoźnika); RES się nie utworzył →
//      „Błąd rezerwacji” (ten sam etap DO_REALIZACJI, worker dalej ponawia, sukces zdejmuje błąd).
//   2–3. Spakowane + etykieta z numerem → dokument; błąd sprzedaży, WZ, PDF albo przekazania do Allegro → „Błąd
//      dokumentu” (etap SPAKOWANE, worker ponawia); sukces → „Wysłane” (finalizacja.ts) i dopiero wtedy numer nadania
//      idzie do sklepu (`nadanieCzekaNaDokument`, lib/kanaly/zapis-host.ts).
// Tylko nazwy nad etapem rdzenia (Order.companyStatus): bez nowego etapu, bez migracji. Status błędu działa, gdy firma
// ma go aktywnego z właściwym etapem (Ustawienia → Statusy zamówień, przycisk układu zakłada oba).
import type { Carrier, OrderStatus, PaymentState, PrismaClient } from '@prisma/client'
import { wybierzStatusFirmy, type StatusFirmyT } from '../panel/statusy'
import { lockOrder } from '../rdzen/przejscia'
import { czekaWZk, STATUS_BLAD_DOKUMENTU, STATUS_BLAD_REZERWACJI, STATUS_ZK, STATUSY_BLEDU_ZK } from '../rdzen/statusy'
import { runTx, type Tx } from '../rdzen/stan'
import { programFaktur } from '../dokumenty/ustawienia'
import { czyZamowienieWObieguZk, kanalObieguZk, stanObieguZk } from './obieg-zk'
import { FAKTUROWNIA_KEY, parseUstawieniaFakturowni } from './ustawienia'

export const ZDARZENIE_STATUSU_ZK = 'STATUS_OBIEGU_ZK'
const AKTOR = 'system:fakturownia'

/** Status firmy „do realizacji” dla przewoźnika po potwierdzonym RES: bez ZK i statusów błędów. null = nazwa etapu. */
export function celRealizacji<T extends StatusFirmyT>(defs: readonly T[], carrier: Carrier | null): T | null {
  const zwykle = defs.filter((d) => d.key !== STATUS_ZK && !STATUSY_BLEDU_ZK.includes(d.key))
  return wybierzStatusFirmy(zwykle, { status: 'DO_REALIZACJI', carrier, companyStatus: null })
}

/** Etapy, w których dokument obiegu ZK jeszcze nie jest zamknięty (numer nadania czeka). */
const PRZED_WYSLANIEM: ReadonlySet<OrderStatus> = new Set<OrderStatus>(['DO_REALIZACJI', 'ZBIERANIE', 'ZEBRANE', 'SPAKOWANE', 'DO_WYSLANIA', 'DO_WYJASNIENIA'])

export interface FaktyNadaniaZk {
  kanal: string
  status: OrderStatus
  /** zamówienie w obiegu ZK (konto w pracy, przyjęte po włączeniu rezerwacji) i włączony automat dokumentów */
  wObieguZDokumentem: boolean
  /** dokument bieżącej paczki zamknięty: sprzedaż, WZ, PDF w Kompletorze i (Allegro) przekazanie */
  dokumentZamkniety: boolean
}

/** Czysta reguła: numer nadania do sklepu dopiero po dokumencie i PDF (krok 3 workflow). */
export function nadanieCzeka(f: FaktyNadaniaZk): boolean {
  return kanalObieguZk(f.kanal) && f.wObieguZDokumentem && PRZED_WYSLANIEM.has(f.status) && !f.dokumentZamkniety
}

/** Numer nadania zamówienia z obiegu ZK czeka na zamknięcie dokumentu (zapis kanału odkładany bez liczenia prób). */
export async function nadanieCzekaNaDokument(db: PrismaClient, orderId: string): Promise<boolean> {
  const o = await db.order.findUnique({ where: { id: orderId }, select: { id: true, channel: true, channelAccountId: true, flags: true, status: true, packageNo: true } })
  if (!o || !kanalObieguZk(o.channel) || !PRZED_WYSLANIEM.has(o.status)) return false
  const org = await db.organization.findFirst({ select: { settings: true } })
  if (!org || programFaktur(org.settings) !== FAKTUROWNIA_KEY) return false
  const u = parseUstawieniaFakturowni(org.settings)
  const wObieguZDokumentem = u.dokumenty && await czyZamowienieWObieguZk(db, o, u)
  if (!wObieguZDokumentem) return false
  const dokumentZamkniety = !!await db.fakturowniaDokument.count({ where: { orderId, packageNo: o.packageNo, completedAt: { not: null } } })
  return nadanieCzeka({ kanal: o.channel, status: o.status, wObieguZDokumentem, dokumentZamkniety })
}

async function aktywnyStatus(tx: Tx, key: string, baseStatus: OrderStatus): Promise<boolean> {
  return !!await tx.orderStatusDef.count({ where: { key, active: true, baseStatus } })
}

async function zapiszZmiane(tx: Tx, orderId: string, etap: OrderStatus, z: string | null, na: string | null, powod: string): Promise<boolean> {
  const n = await tx.order.updateMany({ where: { id: orderId, status: etap, companyStatus: z }, data: { companyStatus: na } })
  if (!n.count) return false
  await tx.orderEvent.create({ data: { orderId, kind: ZDARZENIE_STATUSU_ZK, actorId: AKTOR, data: { etap, z, na, powod: powod.slice(0, 300) } } })
  return true
}

/**
 * Płatności, przy których zamówienie z ZK idzie do realizacji (jak `isPaid` w rdzeniu). Nieopłacony przelew też czeka
 * w ZK z RES (statusPrzyjeciaZk), ale do realizacji (i do statusu „w realizacji” w sklepie) idzie dopiero po wpłacie.
 */
export const OPLACONE_DO_REALIZACJI: readonly PaymentState[] = ['PAID', 'COD']

/**
 * Krok 1, sukces: opłacone (albo za pobraniem) zamówienie w ZK (albo „Błąd rezerwacji”) z potwierdzonym RES dostaje
 * status realizacji swojego przewoźnika. Idempotentne: poza ZK, bez wpłaty albo bez potwierdzonego RES nic nie robi.
 */
export async function przejdzDoRealizacji(db: PrismaClient, orderId: string): Promise<boolean> {
  return runTx(db, async (tx) => {
    const o = await lockOrder(tx, orderId)
    if (!czekaWZk(o)) return false
    if ((await stanObieguZk(tx, orderId))?.stan !== 'POTWIERDZONA') return false
    if (!OPLACONE_DO_REALIZACJI.includes(o.paymentState)) {
      // RES jest, wpłaty jeszcze nie: błąd rezerwacji schodzi, zamówienie wraca do „ZK” i czeka na płatność
      return o.companyStatus === STATUS_BLAD_REZERWACJI &&
        zapiszZmiane(tx, orderId, 'DO_REALIZACJI', STATUS_BLAD_REZERWACJI, STATUS_ZK, 'Rezerwacja RES w Fakturowni potwierdzona. Zamówienie czeka w ZK na płatność.')
    }
    const defs = await tx.orderStatusDef.findMany({ where: { active: true }, select: { key: true, name: true, customerName: true, color: true, groupKey: true, sortOrder: true, baseStatus: true, carriers: true, active: true } })
    const cel = celRealizacji(defs, o.carrier)
    return zapiszZmiane(tx, orderId, 'DO_REALIZACJI', o.companyStatus, cel?.key ?? null, 'Rezerwacja RES w Fakturowni potwierdzona. Zamówienie do realizacji u przewoźnika.')
  })
}

/** Krok 1, błąd: RES się nie utworzył. Tylko z „ZK”; worker dalej ponawia (wiersz FakturowniaRezerwacja w stanie BLAD). */
export async function oznaczBladRezerwacjiZk(db: PrismaClient, orderId: string, powod: string): Promise<boolean> {
  return runTx(db, async (tx) => {
    const o = await lockOrder(tx, orderId)
    if (o.status !== 'DO_REALIZACJI' || o.companyStatus !== STATUS_ZK) return false
    if (!await aktywnyStatus(tx, STATUS_BLAD_REZERWACJI, 'DO_REALIZACJI')) return false
    return zapiszZmiane(tx, orderId, 'DO_REALIZACJI', STATUS_ZK, STATUS_BLAD_REZERWACJI, powod)
  })
}

/** Kroki 2–3, błąd: dokument, WZ, PDF albo przekazanie do Allegro. Zamówienie zostaje „Spakowane” i worker ponawia. */
export async function oznaczBladDokumentuZk(db: PrismaClient, orderId: string, powod: string): Promise<boolean> {
  return runTx(db, async (tx) => {
    const o = await lockOrder(tx, orderId)
    if (o.status !== 'SPAKOWANE' || o.companyStatus === STATUS_BLAD_DOKUMENTU) return false
    if (!await aktywnyStatus(tx, STATUS_BLAD_DOKUMENTU, 'SPAKOWANE')) return false
    return zapiszZmiane(tx, orderId, 'SPAKOWANE', o.companyStatus, STATUS_BLAD_DOKUMENTU, powod)
  })
}

/** Kroki 2–3, postęp po błędzie (dokument w drodze, czeka na KSeF): „Błąd dokumentu” schodzi, wraca status domyślny. */
export async function zdejmijBladDokumentuZk(db: PrismaClient, orderId: string, powod: string): Promise<boolean> {
  // bez blokady: warunkowy update na (etap, status błędu) wystarcza, a brak błędu = nic do zrobienia
  if (!await db.order.count({ where: { id: orderId, status: 'SPAKOWANE', companyStatus: STATUS_BLAD_DOKUMENTU } })) return false
  return runTx(db, (tx) => zdejmijBladDokumentuZkTx(tx, orderId, powod))
}

/** Jak `zdejmijBladDokumentuZk`, w transakcji wywołującego (finalizacja dokumentu). */
export function zdejmijBladDokumentuZkTx(tx: Tx, orderId: string, powod: string): Promise<boolean> {
  return zapiszZmiane(tx, orderId, 'SPAKOWANE', STATUS_BLAD_DOKUMENTU, null, powod)
}

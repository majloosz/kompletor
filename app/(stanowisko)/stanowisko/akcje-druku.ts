'use server'

import { revalidatePath } from 'next/cache'
import { prefiksRecznejEtykiety } from '@/lib/druk/klucz-etykiety'
import { agentDziala, drukarkiZBazy, jestRola } from '@/lib/druk/role'
import { BladDruku, utworzZlecenie } from '@/lib/druk/zlecenia'
import { requirePermission } from '@/lib/panel/kontekst'
import { drukPaczki, ETYKIETA_ODLOZONA, ETYKIETA_POTWIERDZONA, ETYKIETA_WZNOWIONA, oczekujeNaDruk, paczkaOdlozona } from '@/lib/wysylka/druk-paczki'
import { etykietaPrzesylkiPoId } from '@/lib/wysylka/etykieta-przewoznika'
import { powodBlokadyEtykiety } from '@/lib/wysylka/etykiety-zbiorcze'
import { RECZNA_KEY } from '@/lib/wysylka/nadanie'

const ID = /^[a-z0-9]{1,40}$/i

export async function stanDrukuPaczki(orderId: string) {
  const ctx = await requirePermission('pakowanie.stanowisko')
  const { db } = ctx
  if (!ID.test(orderId)) return null
  const przesylka = await db.shipment.findFirst({
    where: { orderId, extraNo: 0 },
    orderBy: { createdAt: 'desc' },
    select: { id: true, state: true, trackingNumber: true, adapterKey: true, labelFetchedAt: true },
  })
  if (!przesylka || przesylka.state === 'ANULOWANA' || przesylka.adapterKey === RECZNA_KEY) return null
  return {
    id: przesylka.id,
    stan: przesylka.state,
    numer: przesylka.trackingNumber,
    etykieta: !!przesylka.labelFetchedAt,
    druk: await drukPaczki(db, przesylka.id, orderId),
  }
}

/**
 * Decyzja o paczce z paska „Wydruk etykiety” (stanowisko) i z drogi paczki na karcie zamówienia („Wznów paczkę”).
 * „odloz” wstrzymuje sprzedaż w obiegu ZK i numer przesyłki dla kanału (`paczkaOdlozona`), „wznow” to zdejmuje;
 * „wznow” przy paczce, która nie jest odłożona, niczego nie zapisuje (podwójne kliknięcie, dwie karty).
 */
export async function zapiszDecyzjeDruku(orderId: string, shipmentId: string, decyzja: 'odloz' | 'potwierdz' | 'wznow') {
  const ctx = await requirePermission('pakowanie.stanowisko')
  const { db, user } = ctx
  if (!ID.test(orderId) || !ID.test(shipmentId) || (decyzja !== 'odloz' && decyzja !== 'potwierdz' && decyzja !== 'wznow')) return false
  const p = await db.shipment.findFirst({ where: { id: shipmentId, orderId, state: { not: 'ANULOWANA' }, adapterKey: { not: RECZNA_KEY } }, select: { labelFetchedAt: true } })
  if (!p || (decyzja === 'potwierdz' && !p.labelFetchedAt)) return false
  if (decyzja === 'wznow' && !await paczkaOdlozona(db, orderId, shipmentId)) return true
  const kind = decyzja === 'odloz' ? ETYKIETA_ODLOZONA : decyzja === 'wznow' ? ETYKIETA_WZNOWIONA : ETYKIETA_POTWIERDZONA
  await db.orderEvent.create({ data: { orderId, kind, actorId: `user:${user.id}`, data: { shipmentId } } })
  revalidatePath(`/zamowienia/${orderId}`)
  return true
}

export async function ponowDrukPaczki(a: { orderId: string; shipmentId: string; stationId: string; rola?: string; sprawdzono: boolean; klucz: string }) {
  const ctx = await requirePermission('pakowanie.stanowisko')
  const { db, user } = ctx
  if (!ID.test(a.orderId) || !ID.test(a.shipmentId) || !ID.test(a.stationId) || !/^[a-f0-9-]{36}$/i.test(a.klucz)) return 'Nieprawidłowe dane zlecenia druku.'
  const p = await db.shipment.findFirst({ where: { id: a.shipmentId, orderId: a.orderId, state: 'UTWORZONA', extraNo: 0, adapterKey: { not: RECZNA_KEY } }, select: { id: true } })
  if (!p) return 'Nie ma takiej aktywnej przesyłki.'
  try {
    const klucz = prefiksRecznejEtykiety(p.id) + a.klucz
    const druk = await drukPaczki(db, p.id, a.orderId)
    if (oczekujeNaDruk(druk.status) && !(await db.printJob.findFirst({ where: { id: druk.id ?? '', idempotencyKey: klucz }, select: { id: true } }))) {
      return 'Zlecenie nadal czeka na wynik. Sprawdź kolejkę Windows.'
    }
    if (druk.id && !a.sprawdzono) return 'Sprawdź fizyczny wydruk i kolejkę Windows przed ponowieniem.'
    const blokada = await powodBlokadyEtykiety(db, p.id)
    if (blokada) return blokada
    if (a.rola) {
      const st = await db.printStation.findUnique({ where: { id: a.stationId }, select: { disabledAt: true, lastReportAt: true, printers: true } })
      if (!jestRola(a.rola) || !st || st.disabledAt || !agentDziala(st.lastReportAt, new Date()) || !drukarkiZBazy(st.printers).some((d) => d.rola === a.rola && d.stan === 'DOSTEPNA')) return 'Drukarka zapasowa jest niedostępna.'
    }
    const e = await etykietaPrzesylkiPoId(db, p.id)
    await utworzZlecenie(db, {
      stationId: a.stationId, rola: a.rola, typ: 'etykieta', zrodlo: 'PANEL',
      klucz, kto: user.id, orderIds: [a.orderId],
      rysuj: async () => ({ pliki: { pdf: e.pdf, zpl: e.zpl }, opis: e.opis }),
    })
    return null
  } catch (e) {
    if (e instanceof BladDruku) return e.message
    throw e
  }
}

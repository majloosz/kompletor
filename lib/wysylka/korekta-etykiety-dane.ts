import type { PrismaClient } from '@prisma/client'
import { organizationIdOf } from '../db'
import { obiekt } from '../pomocniki/json'
import { kluczBlokadyPrzesylki } from '../rdzen/brakuje'
import { advisoryLock, runTx, type Tx } from '../rdzen/stan'
import { GABARYTY, isGabaryt } from '../stanowisko/gabaryty'
import { kontraktKorektyEtykiety, moznaAnulowacPaczke, PROFIL_NADANIA, stanKorektyEtykiety, ZAMKNIETO_KOREKTE_ETYKIETY, ZGLOSZONO_KOREKTE_ETYKIETY } from './korekta-etykiety'
import { odczytajProfile, profilDlaModulu } from './profil-paczki'
import { profilePaczki } from './profile-paczki-baza'

async function odczyt(db: PrismaClient | Tx, orderId: string, shipmentId: string) {
  const [s, wpis, zapisanyProfil] = await Promise.all([
    db.shipment.findFirst({ where: { id: shipmentId, orderId, extraNo: 0 }, select: {
      state: true, carrier: true, adapterKey: true, packageNo: true, parcelSize: true, weightKg: true, trackingNumber: true, labelFetchedAt: true,
      id: true, externalRef: true, pickupCarrierKey: true, handedOverAt: true,
      order: { select: { status: true, fakturowniaDokument: { select: { shipmentId: true } } } },
    } }),
    db.orderEvent.findFirst({ where: { orderId, kind: { in: [ZGLOSZONO_KOREKTE_ETYKIETY, ZAMKNIETO_KOREKTE_ETYKIETY] }, data: { path: ['shipmentId'], equals: shipmentId } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { kind: true, data: true } }),
    db.orderEvent.findFirst({ where: { orderId, kind: PROFIL_NADANIA, data: { path: ['shipmentId'], equals: shipmentId } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { data: true } }),
  ])
  if (!s) return null
  const kontrakt = kontraktKorektyEtykiety(s.adapterKey)
  if (!kontrakt) return null
  const nowa = s.state === 'ANULOWANA' ? await db.shipment.findFirst({
    where: { id: { not: shipmentId }, orderId, packageNo: s.packageNo, extraNo: 0, state: 'UTWORZONA' }, select: { id: true, trackingNumber: true, labelFetchedAt: true },
  }) : null
  const stan = stanKorektyEtykiety(s, nowa)
  const zgloszenie = wpis?.kind === ZGLOSZONO_KOREKTE_ETYKIETY ? odczytajProfile([obiekt(wpis.data).nowyProfil])[0] ?? null : null
  const profil = odczytajProfile([obiekt(zapisanyProfil?.data).profil])[0] ?? null
  return { s, kontrakt, stan, zgloszenie, nowa, profil }
}

export async function podgladKorekty(db: PrismaClient, orderId: string, shipmentId: string) {
  organizationIdOf(db)
  const o = await odczyt(db, orderId, shipmentId)
  if (!o || (o.s.state !== 'UTWORZONA' && !o.zgloszenie)) return null
  const profile = o.zgloszenie ? [] : (await profilePaczki(db)).filter((p) => profilDlaModulu(p, o.s.adapterKey))
  const stara = o.s.parcelSize
  return {
    kontrakt: { ...o.kontrakt, anuluje: o.kontrakt.anuluje && moznaAnulowacPaczke(o.s, o.s.order) },
    dotychczasowy: {
      gabaryt: isGabaryt(stara) ? GABARYTY[stara] : stara,
      wagaKg: o.s.weightKg?.toNumber() ?? null,
      numer: o.s.trackingNumber,
      profil: o.profil,
    },
    profile,
    zgloszenie: o.zgloszenie,
    stan: o.stan,
    nowyNumer: o.nowa?.trackingNumber ?? null,
  }
}

export async function zapiszKorekteEtykiety(db: PrismaClient, orderId: string, shipmentId: string, wybor: { profilId: string } | { zakoncz: 'dotychczasowa' | 'nowa' }, actorId: string): Promise<string | null> {
  organizationIdOf(db)
  const profile = 'profilId' in wybor ? await profilePaczki(db) : []
  return runTx(db, async (tx) => {
    await advisoryLock(tx, kluczBlokadyPrzesylki(orderId))
    const o = await odczyt(tx, orderId, shipmentId)
    if (!o) return 'Przesyłka nie obsługuje zgłoszenia korekty.'
    if ('profilId' in wybor) {
      const profil = profile.find((p) => p.id === wybor.profilId && profilDlaModulu(p, o.s.adapterKey))
      if (!profil) return 'Ten profil jest niedostępny dla przewoźnika przesyłki.'
      if (o.zgloszenie) return 'Zmiana gabarytu czeka już na wyjaśnienie.'
      if (o.s.state !== 'UTWORZONA') return 'Otwórz aktualną przesyłkę przed zgłoszeniem zmiany.'
      await tx.orderEvent.create({ data: {
        orderId, kind: ZGLOSZONO_KOREKTE_ETYKIETY, actorId,
        data: { shipmentId, poprzedniNumer: o.s.trackingNumber, poprzedniGabaryt: o.s.parcelSize, nowyProfil: { ...profil } },
      } })
      return null
    }
    if (!o.zgloszenie) return 'Ta sprawa została już zamknięta.'
    if (wybor.zakoncz === 'dotychczasowa' && o.stan !== 'DOTYCHCZASOWA') return 'Przewoźnik potwierdził anulowanie dotychczasowej etykiety.'
    if (wybor.zakoncz === 'nowa' && o.stan !== 'NOWA_GOTOWA') return 'Poczekaj na potwierdzone anulowanie, nową etykietę i nowy numer.'
    await tx.orderEvent.create({ data: {
      orderId, kind: ZAMKNIETO_KOREKTE_ETYKIETY, actorId,
      data: { shipmentId, wynik: wybor.zakoncz, poprzedniNumer: o.s.trackingNumber, nowyNumer: wybor.zakoncz === 'nowa' ? o.nowa?.trackingNumber ?? null : null },
    } })
    return null
  })
}

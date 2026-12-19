import type { Prisma, PrismaClient } from '@prisma/client'
import { cache } from 'react'
import { organizationIdOf } from '../db'
import { programFaktur } from '../dokumenty/ustawienia'
import { NIE_ZLECONO_ETYKIETY } from '../druk/klucz-etykiety'
import { BRAK_TOWARU_ZK, dowodZk, KANALY_OBIEGU_ZK, obiegZkWlaczony, POWOD_BRAKU_TOWARU_ZK } from '../fakturownia/obieg-zk'
import { STATUS_BLAD } from '../rdzen/statusy'
import { STATUSY_REZERWACJI } from '../fakturownia/rezerwacje'
import { FAKTUROWNIA_KEY, parseUstawieniaFakturowni } from '../fakturownia/ustawienia'
import { numerListy } from '../karta/opis'
import { terminKolejki } from '../pakowanie/kolejka'
import { aktualneZlecenieEtykiety, decyzjaDruku, ETYKIETA_ODLOZONA, ETYKIETA_POTWIERDZONA, ETYKIETA_WZNOWIONA, statusEtykiety } from '../wysylka/druk-paczki'
import { ZAMKNIETO_KOREKTE_ETYKIETY, ZGLOSZONO_KOREKTE_ETYKIETY } from '../wysylka/korekta-etykiety'
import { obiekt } from '../pomocniki/json'
import { CZAS_NA_PRZEBIEG_MS, sprawaDokumentu, sprawaDruku, sprawaPrzesylki, sprawaRezerwacji, sprawaSku, type SprawaObiegu } from './sprawy-obiegu'
import { daneTerminowNaZadanie } from './termin-wysylki-dane'
import { STATUSY_PRZED_WYSYLKA } from './termin-wysylki'

const przesylka = {
  id: true, carrier: true, state: true, trackingNumber: true, labelFetchedAt: true, labelError: true, createdAt: true, packageNo: true, extraNo: true,
} satisfies Prisma.ShipmentSelect

const dokument = {
  createdAt: true, state: true, completedAt: true, releaseStartedAt: true, saleStartedAt: true, wzStartedAt: true,
  pdfSavedAt: true, deliveryError: true, reviewReason: true, allegroStartedAt: true, allegroDocumentId: true,
} satisfies Prisma.FakturowniaDokumentSelect

const polaDruku = {
  id: true, status: true, createdAt: true, reportedAt: true,
  expiresAt: true, stationId: true, station: { select: { name: true } }, role: true,
} satisfies Prisma.PrintJobSelect
const zlecenie = { ...polaDruku, orderIds: true, idempotencyKey: true, fallback: { select: polaDruku } } satisfies Prisma.PrintJobSelect

export type SprawyZamowienia = { id: string; numer: string; sprawy: SprawaObiegu[] }

async function otwarteBledyDruku(db: PrismaClient, now: Date): Promise<string[]> {
  const rows = await db.$queryRaw<{ orderId: string }[]>`
    SELECT DISTINCT s."orderId"
    FROM "PrintJob" p
    LEFT JOIN "PrintJob" rodzic ON rodzic.id = p."fallbackOfId"
    JOIN "Shipment" s ON s."organizationId" = p."organizationId"
      AND s."orderId" = ANY(p."orderIds") AND s.state <> 'ANULOWANA'
      AND (COALESCE(rodzic."idempotencyKey", p."idempotencyKey") = 'etykieta-' || s.id || '-auto'
        OR starts_with(COALESCE(rodzic."idempotencyKey", p."idempotencyKey"), 'ety-' || s.id || '-'))
    WHERE p.type = 'etykieta'
      AND (p.status IN ('BLAD', 'WYGASLO') OR (p.status IN ('OCZEKUJE', 'PRZYGOTOWANIE') AND p."expiresAt" <= ${now}))
      AND NOT EXISTS (
        SELECT 1
        FROM "PrintJob" ok
        LEFT JOIN "PrintJob" oryginal ON oryginal.id = ok."fallbackOfId"
        WHERE ok."organizationId" = p."organizationId" AND ok.type = 'etykieta' AND ok.status = 'OK'
          AND ok."createdAt" >= p."createdAt" AND s."orderId" = ANY(ok."orderIds")
          AND (COALESCE(oryginal."idempotencyKey", ok."idempotencyKey") = 'etykieta-' || s.id || '-auto'
            OR starts_with(COALESCE(oryginal."idempotencyKey", ok."idempotencyKey"), 'ety-' || s.id || '-'))
      )`
  return rows.map((r) => r.orderId)
}

export const sprawyObieguNaZadanie = cache(async (db: PrismaClient): Promise<Map<string, SprawyZamowienia>> => {
  organizationIdOf(db)
  const [terminy, org, konta] = await Promise.all([
    daneTerminowNaZadanie(db),
    db.organization.findFirst({ select: { settings: true } }),
    db.channelConfig.findMany({ where: { statusMode: 'PRACA', channel: { in: [...KANALY_OBIEGU_ZK] } }, select: { channel: true, channelAccountId: true } }),
  ])
  const now = terminy.now
  const u = parseUstawieniaFakturowni(org?.settings ?? null)
  const zkOd = org && programFaktur(org.settings) === FAKTUROWNIA_KEY && obiegZkWlaczony(u) ? new Date(u.rezerwacjeOd!) : null
  const poProgu: Prisma.OrderWhereInput = zkOd ? {
    OR: konta,
    events: { some: { kind: 'PRZYJETE', createdAt: { gte: zkOd } } },
  } : { id: '__brak__' }
  const aktywnaPrzesylka: Prisma.ShipmentWhereInput = { state: { not: 'ANULOWANA' } }
  // statusy, w których reguła SKU poniżej (`oczekujeNaRes`) zgłasza niepowiązaną pozycję
  const statusySku = [...STATUSY_REZERWACJI, 'DO_WYJASNIENIA'] as const
  const [bladDruku, decyzjeDruku] = await Promise.all([
    otwarteBledyDruku(db, now),
    db.orderEvent.findMany({ where: { kind: { in: [ETYKIETA_ODLOZONA, NIE_ZLECONO_ETYKIETY] } }, distinct: ['orderId'], select: { orderId: true } }),
  ])
  const zamowieniaDruk = [...new Set([...bladDruku, ...decyzjeDruku.map((d) => d.orderId)])]
  const zlecenia = zamowieniaDruk.length ? db.printJob.findMany({
    where: { type: 'etykieta', orderIds: { hasSome: zamowieniaDruk } }, select: zlecenie,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  }) : []
  const [zamowienia, wydruki] = await Promise.all([
    db.order.findMany({
      where: {
        OR: [
          {
            status: { in: [...STATUSY_PRZED_WYSYLKA] }, paymentState: { in: ['PAID', 'COD'] },
            OR: [
              { channel: 'ALLEGRO', channelDispatchDue: { not: null } },
              { carrier: { in: terminy.harmonogramy.map((s) => s.carrier) } },
            ],
          },
          { id: { in: zamowieniaDruk } },
          { events: { some: { kind: ZGLOSZONO_KOREKTE_ETYKIETY } } },
          { status: { not: 'ANULOWANE' }, fakturowniaDokument: { is: { completedAt: null, OR: [{ deliveryError: { not: null } }, { reviewReason: { not: null } }] } } },
          { status: { not: 'ANULOWANE' }, carrierShipments: { some: { ...aktywnaPrzesylka, OR: [{ state: { in: ['BLAD', 'NIEJEDNOZNACZNA', 'TWORZENIE'] } }, { labelFetchedAt: null }, { trackingNumber: null }] } } },
          { AND: [poProgu, { status: { in: [...statusySku] } }] },
          // brak SKU to zawsze sprawa (decyzja Miłosza 18.12.2026): także poza obiegiem ZK, bez terminu Allegro i harmonogramu
          { status: { in: [...statusySku] }, lines: { some: { productId: null, removed: false } } },
        ],
      },
      select: {
        id: true, externalId: true, channelNumber: true, cardNo: true, channel: true, channelAccountId: true, carrier: true, blOrderId: true, status: true, companyStatus: true,
        paymentState: true, createdAtChannel: true, createdAt: true, channelDispatchDue: true,
        flags: true,
        lines: { where: { productId: null, removed: false }, select: { qty: true, qtyRejected: true, updatedAt: true } },
        carrierShipments: { where: aktywnaPrzesylka, select: przesylka },
        fakturowniaDokument: { select: dokument },
        fakturowniaRezerwacje: { select: { stan: true, docId: true, lastError: true, createdAt: true, updatedAt: true }, take: 1 },
        events: {
          where: { OR: [{ kind: { in: [ETYKIETA_ODLOZONA, ETYKIETA_POTWIERDZONA, ETYKIETA_WZNOWIONA, NIE_ZLECONO_ETYKIETY, ZGLOSZONO_KOREKTE_ETYKIETY, ZAMKNIETO_KOREKTE_ETYKIETY, BRAK_TOWARU_ZK] } }, ...(zkOd ? [{ kind: 'PRZYJETE', createdAt: { gte: zkOd } }] : [])] },
          select: { kind: true, data: true, createdAt: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        },
      },
    }),
    zlecenia,
  ])
  const drukPoZamowieniu = new Map<string, typeof wydruki>()
  for (const z of wydruki) for (const id of z.orderIds) {
    const jobs = drukPoZamowieniu.get(id) ?? []
    jobs.push(z)
    drukPoZamowieniu.set(id, jobs)
  }
  const wynik = new Map<string, SprawyZamowienia>()
  for (const o of zamowienia) {
    const sprawy: SprawaObiegu[] = []
    const dodaj = (s: SprawaObiegu | null) => { if (s) sprawy.push(s) }
    const termin = terminKolejki(o, terminy.harmonogramy, terminy.przyjazdy, now, terminy.cien)
    const gotowa = o.carrierShipments.find((s) => s.extraNo === 0 && s.state === 'UTWORZONA' && s.labelFetchedAt && s.trackingNumber)
    if (termin?.pilneOd && termin.pilneOd <= now) {
      dodaj({ rodzaj: 'termin', powod: termin.ostrzezenie ?? 'Zbliża się termin nadania.', etap: o.status === 'SPAKOWANE' ? 'Zamówienie spakowane' : 'Zamówienie przyjęte do realizacji', od: termin.pilneOd })
    }
    const przyjecie = o.events.find((e) => e.kind === 'PRZYJETE')
    const wZk = przyjecie && konta.some((k) => k.channel === o.channel && k.channelAccountId === o.channelAccountId)
    const oczekujeNaRes = (statusySku as readonly string[]).includes(o.status)
    const r = o.fakturowniaRezerwacje[0]
    // decyzja 4b (19.12.2026): SKU znane w Fakturowni (potwierdzona RES obiegu ZK) nie jest sprawą
    if (oczekujeNaRes) dodaj(sprawaSku(o.lines, r, dowodZk(o)['docId'], !!o.fakturowniaDokument, o.createdAt))
    const zdarzeniaDruku = o.events.filter((e) => e.kind === ETYKIETA_ODLOZONA || e.kind === ETYKIETA_POTWIERDZONA || e.kind === ETYKIETA_WZNOWIONA || e.kind === NIE_ZLECONO_ETYKIETY)
    const jobs = drukPoZamowieniu.get(o.id) ?? []
    // ta sama reguła co `paczkaOdlozona` (bez NIE_ZLECONO_ETYKIETY): odłożona paczka wstrzymuje sprzedaż i numer przesyłki
    const decyzjePaczki = zdarzeniaDruku.filter((e) => e.kind !== NIE_ZLECONO_ETYKIETY)
    const odlozona = (sId: string) => decyzjaDruku(sId, decyzjePaczki, aktualneZlecenieEtykiety(sId, jobs)) === ETYKIETA_ODLOZONA
    if (wZk && oczekujeNaRes && !o.fakturowniaDokument) {
      const problem = sprawaRezerwacji(r, przyjecie.createdAt, now)
      if (problem?.rodzaj !== 'sku' || !sprawy.some((s) => s.rodzaj === 'sku')) dodaj(problem)
      // brak towaru po RES (decyzja 19.12.2026, 17:00): „Błąd” do korekty ilości przez biuro, przyczyna w „Wymaga działania”
      const brakTowaru = o.status !== 'SPAKOWANE' && o.companyStatus === STATUS_BLAD ? o.events.find((e) => e.kind === BRAK_TOWARU_ZK) : undefined
      if (brakTowaru) dodaj({ rodzaj: 'res', powod: POWOD_BRAKU_TOWARU_ZK, etap: 'Brak towaru przy kompletacji', od: brakTowaru.createdAt })
      // odłożona paczka: brak PA/FS to skutek decyzji, powód pokazuje sprawa druku niżej
      if (!problem && o.status === 'SPAKOWANE' && u.dokumenty && gotowa?.labelFetchedAt && !odlozona(gotowa.id) && now.getTime() - gotowa.labelFetchedAt.getTime() >= CZAS_NA_PRZEBIEG_MS) {
        dodaj({ rodzaj: 'sprzedaz', powod: 'Po nadaniu brakuje potwierdzenia wystawienia PA lub FS.', etap: 'Etykieta i numer nadania', od: gotowa.labelFetchedAt })
      }
    }
    if (o.fakturowniaDokument && (wZk || o.fakturowniaDokument.deliveryError || o.fakturowniaDokument.reviewReason)) dodaj(sprawaDokumentu(o.fakturowniaDokument, o.channel, now))
    const korekty = new Set<unknown>()
    for (const e of o.events) {
      if (e.kind !== ZGLOSZONO_KOREKTE_ETYKIETY && e.kind !== ZAMKNIETO_KOREKTE_ETYKIETY) continue
      const { shipmentId } = obiekt(e.data)
      if (!shipmentId || korekty.has(shipmentId)) continue
      korekty.add(shipmentId)
      if (e.kind === ZGLOSZONO_KOREKTE_ETYKIETY)
        dodaj({ rodzaj: 'gabaryt', powod: 'Zmiana gabarytu przesyłki czeka na wyjaśnienie.', etap: 'Gabaryt i numer pierwotnej przesyłki zapisane', od: e.createdAt })
    }
    for (const s of o.carrierShipments) {
      if (o.status !== 'ANULOWANE') dodaj(sprawaPrzesylki(s, now))
      const druk = aktualneZlecenieEtykiety(s.id, jobs)
      const decyzja = decyzjaDruku(s.id, zdarzeniaDruku, druk)
      if (decyzja === ETYKIETA_POTWIERDZONA) continue
      const wstrzymana = o.status !== 'ANULOWANE' && odlozona(s.id)
      // wznowienie zdejmuje odłożenie: zostaje tylko ewentualny problem samego druku
      const odlozono = wstrzymana
        ? decyzjePaczki.find((e) => decyzjaDruku(s.id, [e], druk) === ETYKIETA_ODLOZONA)?.createdAt
        : decyzja && decyzja !== ETYKIETA_WZNOWIONA ? zdarzeniaDruku.find((e) => decyzjaDruku(s.id, [e], druk) === decyzja)?.createdAt : undefined
      const wToku = druk?.status === 'PRZYGOTOWANIE' || druk?.status === 'OCZEKUJE'
      const blad = (j: Parameters<typeof statusEtykiety>[0]) => ['BLAD', 'WYGASLO'].includes(statusEtykiety(j, now) ?? '')
      const bledy = wToku
        ? jobs.flatMap((j) => blad(j.fallback) ? [j] : blad(j) ? [{ ...j, fallback: null }] : [])
        : []
      const poBledzie = aktualneZlecenieEtykiety(s.id, bledy)
      dodaj(sprawaDruku(s, druk ?? undefined, odlozono ?? poBledzie?.reportedAt ?? poBledzie?.createdAt, now, wstrzymana))
    }
    if (sprawy.length) wynik.set(o.id, { id: o.id, numer: numerListy(o).numer, sprawy })
  }
  return wynik
})

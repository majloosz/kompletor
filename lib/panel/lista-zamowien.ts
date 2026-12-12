// Pozycje zamówień do listy „Zamówienia” (uwaga właściciela 28.10: „ten widok jest ultra nieczytelny”).
// Osobno od `ordersPage` (lib/panel/dane.ts), żeby nie ruszać wspólnego modelu wiersza: lista pokazuje przy KAŻDEJ
// pozycji, czy brakuje do niej towaru (otwarte braki z `Shortage.orderLineId`), zamiast ogólnej plakietki
// „brakuje: N poz.” przy zamówieniu.
import type { Channel, PrismaClient } from '@prisma/client'
import { organizationIdOf } from '@/lib/db'
import { OPEN_SHORTAGE, productInfo, ZGLOSZONY_W_CIENIU } from './dane'
import { bezpiecznyAdresZdjecia } from '@/lib/produkty/zdjecia-url'
import { buildListLines, type ListLine } from './lista-zamowien-linie'

export { buildListLines, isMissing, type ListLine } from './lista-zamowien-linie'

/** Pozycje (bez usuniętych w kanale) dla zamówień z jednej strony listy, w kolejności z kanału. */
export async function orderListLines(db: PrismaClient, orderIds: string[]): Promise<Map<string, ListLine[]>> {
  organizationIdOf(db)
  if (!orderIds.length) return new Map()
  const rows = await db.orderLine.findMany({
    where: { orderId: { in: orderIds }, removed: false },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, orderId: true, offerId: true, order: { select: { channel: true, channelAccountId: true } }, productId: true, channelName: true, qty: true, qtyRejected: true, shortages: { where: OPEN_SHORTAGE, select: { productId: true, qtyBase: true, presale: true } } },
  })
  const lines = rows.map((l) => ({ ...l, qty: l.qty - l.qtyRejected })).filter((l) => l.qty > 0) // poza paczką: dosłane, zamienione, odrzucone
  // brak zgłoszony na stanowisku w cieniu nie jest wierszem Shortage, a na liście ma być widoczny
  const fixes = await db.packDrillFix.findMany({ where: { orderId: { in: orderIds }, ...ZGLOSZONY_W_CIENIU }, select: { orderLineId: true, productId: true, qtyBase: true } })
  const withFixes = lines.map((l) => {
    const extra = fixes.filter((f) => f.orderLineId === l.id)
    if (!extra.length) return l
    const shortages = [...l.shortages]
    for (const f of extra) {
      const known = shortages.filter((s) => s.productId === f.productId).reduce((sum, s) => sum + s.qtyBase, 0)
      if (f.qtyBase > known) shortages.push({ productId: f.productId, qtyBase: f.qtyBase - known, presale: false })
    }
    return { ...l, shortages }
  })
  const ids = withFixes.flatMap((l) => [l.productId, ...l.shortages.map((s) => s.productId)]).filter((x): x is string => !!x)
  const [info, zdjecia, oferty] = await Promise.all([
    productInfo(db, ids),
    db.productImage.findMany({
      where: { productId: { in: [...new Set(withFixes.flatMap((l) => l.productId ? [l.productId] : []))] } },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, productId: true, sourceUrl: true },
    }),
    zdjeciaOfert(db, withFixes),
  ])
  const glowne = new Map<string, string>()
  const lokalne = new Map<string, string>()
  for (const z of zdjecia) {
    if (!glowne.has(z.productId)) glowne.set(z.productId, z.id)
    if (z.sourceUrl) lokalne.set(JSON.stringify([z.productId, z.sourceUrl]), z.id)
  }
  return buildListLines(withFixes.map((l) => {
    const oferta = l.offerId && oferty.get(klucz(l.order, l.offerId))
    if (!oferta) return l
    if (l.order.channel === 'ALLEGRO') {
      const url = new URL(oferta.url)
      return url.origin === 'https://a.allegroimg.com' ? { ...l, zdjecieOferty: url.href } : l
    }
    const zdjecie = lokalne.get(JSON.stringify([l.productId, oferta.url]))
    return zdjecie ? { ...l, zdjecie } : { ...l, zdjecieOferty: `/api/produkty/oferty/${oferta.id}` }
  }), info, glowne)
}

type Konto = { channel: Channel; channelAccountId: string }
const klucz = (konto: Konto, id: string) => JSON.stringify([konto.channel, konto.channelAccountId, id])

async function zdjeciaOfert(db: PrismaClient, lines: { order: Konto; offerId: string | null }[]) {
  const konta = new Map<string, Konto & { externalId: { in: string[] } }>()
  for (const { order, offerId } of lines) {
    if (!offerId || (order.channel !== 'ALLEGRO' && order.channel !== 'WOO')) continue
    const key = klucz(order, '')
    const konto = konta.get(key) ?? { ...order, externalId: { in: [] as string[] } }
    konto.externalId.in.push(offerId)
    konta.set(key, konto)
  }
  const out = new Map<string, { id: string; url: string }>()
  if (!konta.size) return out
  const rows = await db.channelOfferRead.findMany({
    where: { OR: [...konta.values()] },
    select: { id: true, channel: true, channelAccountId: true, externalId: true, imageUrls: true },
  })
  for (const row of rows) {
    const url = row.imageUrls.find(bezpiecznyAdresZdjecia)
    if (url) out.set(klucz(row, row.externalId), { id: row.id, url })
  }
  return out
}

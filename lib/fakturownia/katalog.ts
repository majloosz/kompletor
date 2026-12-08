// Stany i ceny z Fakturowni dla podzbioru produktów (jak produkcyjny katalog Base<>Fakturownia, app/catalog.py).
//
// Reguły:
//   - produkt Kompletora = towar Fakturowni o tym samym kodzie (`code` = SKU, bez wielkości liter); kod, który
//     w Fakturowni ma kilka towarów, jest pomijany i logowany (nie wiadomo, który stan jest właściwy);
//   - stan z listy `products.json?warehouse_id=` (`warehouse_quantity`); towar nieobecny w liście = 0 (lista pomija
//     zerowe stany); towar na wagę: Fakturownia liczy w kg, Kompletor w gramach;
//   - produkt z rezerwacją albo fakturą w toku w Kompletorze jest pomijany przy zapisie stanu (produkcja: towar
//     z rezerwacją w Base pomijany), bo rezerwacja w Fakturowni już zmniejsza stan i liczylibyśmy ją dwa razy;
//   - cena brutto z cennika PLN (`price_lists/<id>.json`, pozycje `priceable_type = Product`); brak ceny albo kilka
//     różnych cen = bez zmiany;
//   - ta sama wartość = bez zapisu (idempotentne); suchy przebieg = sam plan.
// Zapis stanu idzie przez rdzeń (`korektaStanu`: blokada, ruch OWN_CORRECTION, outbox do kanałów).
import type { PrismaClient } from '@prisma/client'
import { organizationIdOf } from '../db'
import { korektaStanu } from '../kanaly/korekta-stanu'
import { DEFAULT_WAREHOUSE } from '../rdzen/stan'
import type { KlientFakturowni } from './klient'
import { normalizujSku, type UstawieniaFakturowni } from './ustawienia'

export type PowodPominiecia = 'BRAK_W_FAKTUROWNI' | 'DUBLET_KODU' | 'BRAK_PRODUKTU' | 'NIE_TOWAR' | 'REZERWACJA' | 'BRAK_CENY' | 'KONFLIKT_CENY' | 'ZLA_ILOSC'

export interface Pominiecie {
  sku: string
  powod: PowodPominiecia
}

export interface TowarFakturowni {
  id: number
  code: string
}

/** Indeks towarów po kodzie. Kod z kilkoma towarami trafia do `dublety` (pomijany). */
export function indeksTowarow(rows: readonly Record<string, unknown>[]): { poKodzie: Map<string, number>; dublety: Set<string> } {
  const wszystkie = new Map<string, Set<number>>()
  for (const r of rows) {
    const kod = normalizujSku(r['code'])
    const id = Number(r['id'])
    if (!kod || !Number.isSafeInteger(id) || id <= 0) continue
    wszystkie.set(kod, (wszystkie.get(kod) ?? new Set()).add(id))
  }
  const poKodzie = new Map<string, number>()
  const dublety = new Set<string>()
  for (const [kod, ids] of wszystkie) {
    if (ids.size === 1) poKodzie.set(kod, [...ids][0]!)
    else dublety.add(kod)
  }
  return { poKodzie, dublety }
}

/** Stany z listy magazynu: id towaru → ilość w jednostce Fakturowni. Towar spoza listy = 0 (wołający). */
export function stanyZMagazynu(rows: readonly Record<string, unknown>[]): Map<number, number> {
  const out = new Map<number, number>()
  for (const r of rows) {
    const id = Number(r['id'])
    const ilosc = r['warehouse_quantity']
    const q = typeof ilosc === 'number' || (typeof ilosc === 'string' && ilosc.trim()) ? Number(ilosc) : NaN
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Fakturownia: pozycja magazynu bez identyfikatora towaru')
    out.set(id, q)
  }
  return out
}

export class BladCennika extends Error {}

/** Ceny brutto z cennika: id towaru → cena (zł) albo `null` przy kilku różnych cenach (konflikt). */
export function cenyZCennika(cennik: unknown, cennikId: number): Map<number, number | null> {
  const c = cennik as Record<string, unknown> | null
  if (!c || typeof c !== 'object' || Number(c['id']) !== cennikId) throw new BladCennika(`cennik ${cennikId}: odpowiedź nie dotyczy tego cennika`)
  if (c['currency'] !== 'PLN') throw new BladCennika(`cennik ${cennikId}: waluta ${String(c['currency'])}, oczekiwana PLN`)
  const rows = c['price_list_positions']
  if (!Array.isArray(rows)) throw new BladCennika(`cennik ${cennikId}: brak pozycji`)
  const out = new Map<number, number | null>()
  for (const r of rows as Record<string, unknown>[]) {
    if (!r || r['priceable_type'] !== 'Product') continue
    const id = Number(r['priceable_id'])
    const cena = Number(r['price_gross'])
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(cena) || cena <= 0) continue
    const zaokr = Math.round(cena * 100) / 100
    out.set(id, out.has(id) && out.get(id) !== zaokr ? null : zaokr)
  }
  return out
}

export interface ProduktKatalogu {
  id: string
  sku: string
  kind: string
  unit: 'SZT' | 'KG'
  /** Stan fizyczny w Kompletorze (jednostka bazowa). */
  stan: number
  /** Produkt ma rezerwację ACTIVE/CONSUMING albo ruch w toku: stanu nie zapisujemy. */
  zajety: boolean
  /** Cena w docelowym cenniku Kompletora (zł) albo null. */
  cena: number | null
}

export interface PlanKatalogu {
  stany: { productId: string; sku: string; z: number; na: number }[]
  ceny: { productId: string; sku: string; z: number | null; na: number }[]
  pominiete: Pominiecie[]
}

/** Ilość Fakturowni → jednostka bazowa Kompletora (gramy przy KG). null = nie da się zapisać (ułamek sztuki, ujemna). */
export function naJednostkeBazowa(ilosc: number, unit: 'SZT' | 'KG'): number | null {
  const v = unit === 'KG' ? Math.round(ilosc * 1000) : ilosc
  return Number.isInteger(v) && v >= 0 && v <= 10_000_000 ? v : null
}

/** Plan zapisu (czysty): które stany i ceny się zmieniają, co pominięte i dlaczego. */
export function planKatalogu(w: {
  produkty: readonly ProduktKatalogu[]
  podzbior: readonly string[]
  indeks: ReturnType<typeof indeksTowarow>
  stany: Map<number, number> | null
  ceny: Map<number, number | null> | null
}): PlanKatalogu {
  const plan: PlanKatalogu = { stany: [], ceny: [], pominiete: [] }
  const poSku = new Map<string, ProduktKatalogu | null>()
  for (const p of w.produkty) {
    const sku = normalizujSku(p.sku)
    poSku.set(sku, poSku.has(sku) ? null : p)
  }
  for (const sku of w.podzbior) {
    const p = poSku.get(sku)
    if (p === undefined) {
      plan.pominiete.push({ sku, powod: 'BRAK_PRODUKTU' })
      continue
    }
    if (p === null || w.indeks.dublety.has(sku)) {
      plan.pominiete.push({ sku, powod: 'DUBLET_KODU' })
      continue
    }
    const towar = w.indeks.poKodzie.get(sku)
    if (!towar) {
      plan.pominiete.push({ sku, powod: 'BRAK_W_FAKTUROWNI' })
      continue
    }
    if (w.stany) {
      if (p.kind !== 'STOCKED') plan.pominiete.push({ sku, powod: 'NIE_TOWAR' })
      else if (p.zajety) plan.pominiete.push({ sku, powod: 'REZERWACJA' })
      else {
        const na = naJednostkeBazowa(w.stany.get(towar) ?? 0, p.unit)
        if (na === null) plan.pominiete.push({ sku, powod: 'ZLA_ILOSC' })
        else if (na !== p.stan) plan.stany.push({ productId: p.id, sku: p.sku, z: p.stan, na })
      }
    }
    if (w.ceny) {
      const c = w.ceny.get(towar)
      if (c === undefined) plan.pominiete.push({ sku, powod: 'BRAK_CENY' })
      else if (c === null) plan.pominiete.push({ sku, powod: 'KONFLIKT_CENY' })
      else if (c !== p.cena) plan.ceny.push({ productId: p.id, sku: p.sku, z: p.cena, na: c })
    }
  }
  return plan
}

export interface WynikKatalogu extends PlanKatalogu {
  zapisane: { stany: number; ceny: number }
  suchy: boolean
}

/**
 * Przebieg katalogu: odczyt Fakturowni, plan, zapis (poza suchym przebiegiem). Klient firmy (RLS). Cennik Kompletora
 * o kluczu `cennikKlucz` musi istnieć (zakłada go człowiek w Ustawieniach → Cenniki); brak = ceny pominięte z błędem.
 */
export async function przebiegKatalogu(db: PrismaClient, api: KlientFakturowni, u: UstawieniaFakturowni, opts: { now?: Date; warehouseId?: string; signal?: AbortSignal } = {}): Promise<WynikKatalogu> {
  const now = opts.now ?? new Date()
  const wh = opts.warehouseId ?? DEFAULT_WAREHOUSE
  if (!u.magazynId) throw new Error('Fakturownia: brak magazynu w ustawieniach')
  const zCenami = u.ceny && !!u.cennikId && !!u.cennikKlucz
  const cennik = zCenami ? await db.priceList.findFirst({ where: { key: u.cennikKlucz!, source: 'KOMPLETOR' }, select: { id: true, currency: true } }) : null
  if (zCenami && !cennik) throw new Error(`Fakturownia: nie ma cennika Kompletora o kluczu „${u.cennikKlucz}”`)
  if (cennik && cennik.currency !== 'PLN') throw new Error(`Fakturownia: cennik „${u.cennikKlucz}” nie jest w PLN`)

  const indeks = indeksTowarow(await api.wszystkie('/products.json'))
  const stany = u.stany ? stanyZMagazynu(await api.wszystkie('/products.json', { warehouse_id: u.magazynId })) : null
  const ceny = cennik ? cenyZCennika(await api.odczyt(`/price_lists/${u.cennikId}.json`), u.cennikId!) : null

  const rows = await db.product.findMany({ select: { id: true, sku: true, kind: true, unit: true } })
  const wPodzbiorze = rows.filter((p) => u.produkty.includes(normalizujSku(p.sku)))
  const ids = wPodzbiorze.map((p) => p.id)
  const [stock, zajete, wpisy] = await Promise.all([
    db.stock.findMany({ where: { productId: { in: ids }, warehouseId: wh }, select: { productId: true, physical: true, pendingDelta: true } }),
    db.reservation.findMany({ where: { productId: { in: ids }, warehouseId: wh, state: { in: ['ACTIVE', 'CONSUMING'] } }, select: { productId: true }, distinct: ['productId'] }),
    cennik ? db.priceListEntry.findMany({ where: { priceListId: cennik.id, productId: { in: ids } }, select: { productId: true, priceGross: true } }) : Promise.resolve([]),
  ])
  const stanOf = new Map(stock.map((s) => [s.productId, s]))
  const zajety = new Set(zajete.map((r) => r.productId))
  const cenaOf = new Map(wpisy.map((e) => [e.productId, Number(e.priceGross)]))
  const produkty: ProduktKatalogu[] = wPodzbiorze.map((p) => {
    const s = stanOf.get(p.id)
    return { id: p.id, sku: p.sku, kind: p.kind, unit: p.unit, stan: s?.physical ?? 0, zajety: zajety.has(p.id) || (s?.pendingDelta ?? 0) !== 0, cena: cenaOf.get(p.id) ?? null }
  })
  const plan = planKatalogu({ produkty, podzbior: u.produkty, indeks, stany, ceny })
  const wynik: WynikKatalogu = { ...plan, zapisane: { stany: 0, ceny: 0 }, suchy: u.suchyPrzebieg }
  if (u.suchyPrzebieg) return wynik

  for (const s of plan.stany) {
    opts.signal?.throwIfAborted()
    const r = await korektaStanu(db, { productId: s.productId, physicalAfter: s.na, reason: 'stan z magazynu Fakturowni' }, { actorId: 'system:fakturownia', now, warehouseId: wh, wolnyStanPrzed: s.z })
    if (r.delta) wynik.zapisane.stany++
  }
  if (cennik && plan.ceny.length) {
    const organizationId = organizationIdOf(db)
    for (const c of plan.ceny) {
      opts.signal?.throwIfAborted()
      const kwota = c.na.toFixed(2)
      await db.priceListEntry.upsert({
        where: { organizationId_priceListId_productId: { organizationId, priceListId: cennik.id, productId: c.productId } },
        create: { priceListId: cennik.id, productId: c.productId, priceGross: kwota, priceNet: null, source: 'FAKTUROWNIA', readAt: now, changedAt: now, changedBy: 'system:fakturownia' },
        update: { priceGross: kwota, priceNet: null, source: 'FAKTUROWNIA', readAt: now, changedAt: now, changedBy: 'system:fakturownia' },
      })
      wynik.zapisane.ceny++
    }
  }
  return wynik
}

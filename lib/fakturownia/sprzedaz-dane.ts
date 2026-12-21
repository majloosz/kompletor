import type { PrismaClient } from '@prisma/client'
import { defaultRegistry } from '../adaptery/domyslne'
import { stawka, zlozPozycjeDokumentu } from '../dokumenty/pozycje'
import { odbiorcaDoCelu } from '../klienci/wejscia'
import { flagsOf, type Flags } from '../rdzen/rezerwacja'
import type { SecretSource } from '../sekrety'
import { daneDokumentuZamowienia } from '../dokumenty/dane-zamowienia'
import { dzienWystawienia, formaPlatnosci } from '../dokumenty/platnosci'
import type { FetchLike } from '../zrodla/http'
import { BladTresci, numerVies, viesAktywny, zlozDokumentFakturowni, type KontrahentDokumentu } from './dokument'
import type { KlientFakturowni } from './klient'
import { identyfikatorFakturowni, normalizujSku, type UstawieniaFakturowni } from './ustawienia'

type Dok = Record<string, unknown>
const tekst = (v: unknown) => typeof v === 'string' ? v.trim() : ''
const norm = (v: unknown) => tekst(v).toLowerCase().replace(/\s+/g, ' ')
const firma = (v: unknown) => v === true || v === 1 || v === '1' || v === 'true' || v === 'yes'

export async function nabywcaFaktury(api: KlientFakturowni, invoice: Dok, email: string): Promise<Dok> {
  if (invoice.kind !== 'vat' && invoice.kind !== 'wdt') return invoice
  const nip = (v: unknown) => {
    const n = tekst(v).replace(/[\s-]/g, '').toUpperCase()
    return invoice.buyer_country === 'PL' ? n.replace(/^PL(?=\d{10}$)/, '') : n
  }
  const numer = nip(invoice.buyer_tax_no)
  const adres = norm(email)
  if (!numer && (!adres || invoice.buyer_company)) return invoice
  const rows = await api.wszystkie('/clients.json', numer ? { tax_no: numer } : { email: adres })
  const wybrane = rows.filter(r => numer ? nip(r.tax_no) === numer : norm(r.email) === adres && !firma(r.company) && !tekst(r.tax_no))
  if (wybrane.length > 1) throw new BladTresci('Kilku kontrahentów pasuje do faktury')
  const karta = wybrane[0]
  if (!karta) return numer ? invoice : { ...invoice, buyer_email: email.trim() }
  const id = identyfikatorFakturowni(karta.id)
  if (!id) throw new BladTresci('Brak identyfikatora kontrahenta')
  const obecne = { ...karta, name: karta.name || [karta.first_name, karta.last_name].join(' '), country: karta.country || 'PL' } as Dok
  const pola = ['name', 'street', 'post_code', 'city', 'country'].filter(k => tekst(invoice['buyer_' + k]))
  if (firma(karta.company) !== invoice.buyer_company || pola.some(k => norm(obecne[k]) !== norm(invoice['buyer_' + k]))) {
    const client = Object.fromEntries(pola.map(k => [k, invoice['buyer_' + k]]))
    await api.zadanie('PUT', `/clients/${id}.json`, { json: { client: { ...client, company: invoice.buyer_company } } })
  }
  return { ...bezNabywcy(invoice), client_id: id,
    ...(invoice.buyer_tax_no_kind === 'nip_ue' ? { buyer_tax_no: invoice.buyer_tax_no, buyer_tax_no_kind: 'nip_ue' } : {}),
  }
}

export async function daneSprzedawcyWdt(api: KlientFakturowni, invoice: Dok): Promise<Dok> {
  if (invoice.kind !== 'wdt') return {}
  const id = identyfikatorFakturowni(invoice.department_id)
  if (!id) throw new BladTresci('Brak działu dla faktury WDT')
  const dzial = await api.odczyt(`/departments/${id}.json`)
  const nip = tekst(dzial?.tax_no).replace(/[\s-]/g, '').toUpperCase().replace(/^PL/, '')
  const pola = ['name', 'street', 'city', 'post_code', 'country']
  if (!dzial || identyfikatorFakturowni(dzial.id) !== id || dzial.country !== 'PL' || !/^\d{10}$/.test(nip) || pola.some(k => !tekst(dzial[k]))) {
    throw new BladTresci('Nie potwierdzono działu sprzedawcy dla faktury WDT')
  }
  return {
    ...Object.fromEntries(pola.map(k => ['seller_' + k, dzial[k]])),
    seller_tax_no: 'PL' + nip,
    seller_tax_no_kind: 'nip_ue',
    seller_email: dzial.email ?? null,
    seller_bank_account: dzial.bank_account ?? null,
    should_update_department: '0',
  }
}

export const bezNabywcy = (invoice: Dok) => Object.fromEntries(Object.entries(invoice).filter(([k]) => !k.startsWith('buyer_')))

export function metodaFakturowni(metoda: string, pobranie: boolean) {
  const m = norm(metoda)
  if (m.includes('allegro finance') || m === 'online (af)') return 'Allegro Finance'
  if (pobranie) return m.includes('inpost') ? 'Inpost' : 'Opłata za pobraniem'
  if (m.includes('blik') || m.includes('szybki przelew bankowy')) return 'tpay'
  if (/idopay|payu|amazon|przelewy24|online \(p24\)/.test(m)) return 'Płatność mobilna'
  if (m.includes('przelew') || m === 'wire_transfer') return 'Przelew'
  if (m.includes('gotówka')) return 'cash'
  if (!m) throw new BladTresci('Brak metody płatności')
  return metoda.trim()
}

/**
 * Dzień wpłaty na dokument i kontrola kwoty. Przy znanej kwocie z kanału różnicę muszą wyjaśnić wpisy z karty
 * (kwota kanału + wpłaty/dopłaty − zwroty = zapłacono, np. zwrot różnicy po korekcie ilości przez biuro); dzień
 * wpłaty to wtedy dzień pierwotnej wpłaty z kanału albo najwcześniejszej wpłaty/dopłaty z karty. Bez kwoty kanału
 * jak dotąd: najwyżej jedna wpłata z karty równa kwocie zapłaconej.
 */
export function dataWplatyDokumentu(kanal: Flags['platnoscKanalu'], wpisy: { kind: string; amount: { toString(): string }; paidAt: Date }[], zaplaconoGr: number, waluta: string) {
  const gr = (v: { toString(): string }) => Math.round(Number(v) * 100)
  if (kanal?.waluta && kanal.waluta !== waluta) throw new BladTresci('Inna waluta wpłaty niż zamówienia')
  const ruchGr = wpisy.reduce((s, w) => s + (w.kind === 'ZWROT' ? -1 : 1) * gr(w.amount), 0)
  if (kanal?.kwota && gr(kanal.kwota) + ruchGr !== zaplaconoGr) throw new BladTresci('Kwota wpłaty z kanału nie odpowiada zamówieniu')
  if (!zaplaconoGr && !wpisy.length) return undefined
  let data: Date
  if (kanal?.kwota) {
    // cała wpłata zwrócona: dokument bez wpłaty wymaga decyzji biura
    if (zaplaconoGr <= 0) throw new BladTresci('Kilka wpłat lub zwrot wymaga sprawdzenia')
    const wplaty = wpisy.filter(w => w.kind !== 'ZWROT').map(w => w.paidAt).sort((a, b) => a.getTime() - b.getTime())
    data = kanal.data ? new Date(kanal.data) : wplaty[0] ?? new Date('')
  } else {
    if (wpisy.length > 1 || (kanal?.data && wpisy.length)) throw new BladTresci('Kilka wpłat lub zwrot wymaga sprawdzenia')
    const wpis = wpisy[0]
    if (wpis && (wpis.kind === 'ZWROT' || gr(wpis.amount) !== zaplaconoGr)) throw new BladTresci('Niezgodna wpłata z karty zamówienia')
    data = wpis?.paidAt ?? new Date(kanal?.data ?? '')
  }
  if (!Number.isFinite(data.getTime()) || data.getTime() <= 0) throw new BladTresci('Brak potwierdzonej daty wpłaty')
  return dzienWystawienia(data)
}

export async function kartaWysylki(api: KlientFakturowni, id: number | undefined) {
  if (!id) throw new BladTresci('Uzupełnij numer karty usługi dostawy w ustawieniach Fakturowni')
  const karta = await api.odczyt(`/products/${id}.json`)
  const nazwa = tekst(karta?.name)
  if (!karta || identyfikatorFakturowni(karta.id) !== id || !firma(karta.service) || firma(karta.package) || !nazwa) {
    throw new BladTresci('Nie potwierdzono karty usługi dostawy w Fakturowni')
  }
  return { id, nazwa }
}

export async function daneSprzedazy(db: PrismaClient, api: KlientFakturowni, orderId: string, oid: string, u: UstawieniaFakturowni, towary: ReadonlyMap<string, number>, now: Date, fetchApi: FetchLike, secrets: SecretSource) {
  const { odbiorca } = await odbiorcaDoCelu(db, orderId, 'FAKTURA', { modul: 'faktury', registry: defaultRegistry(), secrets, fetch: fetchApi, emailFakturowni: true })
  const d = await daneDokumentuZamowienia(db, orderId, { program: 'Fakturowni', odbiorca: async () => odbiorca })
  if (d.kind === 'ERROR') throw new BladTresci(d.message)
  if (!u.magazynId || d.paczkiDodatkowe || d.o.parentOrderId) throw new BladTresci('Wymagany magazyn i pełna paczka')
  const platnosc = formaPlatnosci(d.o.paymentMethod, d.o.paymentState, d.cfg.platnosci) === 'cod' ? 'cod' : 'transfer'
  const linie = d.o.lines.filter(l => !l.removed)
  const karty = new Map<number, Dok>()
  const kartaTowaru = async (id: number, sku: string) => {
    const card = karty.get(id) ?? await api.odczyt(`/products/${id}.json`)
    if (!card || identyfikatorFakturowni(card.id) !== id || normalizujSku(card.code) !== sku || !tekst(card.name)) throw new BladTresci('Nie potwierdzono towaru do sprzedaży')
    karty.set(id, card)
    return card
  }
  for (const [i, pozycja] of d.pozycje.entries()) {
    const row = linie[i]
    if (row?.productId !== null || pozycja.qty <= pozycja.qtyOdrzucone) continue
    const sku = normalizujSku(row.channelSku)
    if (!sku) throw new BladTresci('Pozycja zamówienia nie ma SKU do sprawdzenia w Fakturowni')
    const id = towary.get(sku)
    if (!id) throw new BladTresci(`Brak jednoznacznego towaru dla SKU ${sku} w Fakturowni`)
    pozycja.sku = sku
    pozycja.rodzaj = 'STOCKED'
    pozycja.naOferte = 1
    pozycja.nazwa = tekst(row.channelName) || tekst((await kartaTowaru(id, sku)).name)
    if (pozycja.stawkaVat === null) {
      const { tax } = await kartaTowaru(id, sku)
      pozycja.stawkaVat = String(tax) === '-1' ? 'zw' : stawka(String(tax))
    }
  }
  const p = zlozPozycjeDokumentu({
    totalGross: d.totalGross, pozycje: d.pozycje, wysylka: d.cfg.wysylka, kosztWysylki: d.kosztWysylki,
    rabatMaksProcent: d.cfg.rabatMaksProcent, pobranie: platnosc === 'cod', towarBezPowiazania: true,
  })
  const problem = p.problemy.find(x => !x.dotyczyProgramu || x.dotyczyProgramu === 'fakturownia.v1')
  if (problem || p.bruttoGr !== Math.round(d.totalGross * 100)) throw new BladTresci('Niezgodne pozycje zamówienia: ' + (problem?.kod ?? 'kwota'))
  const wysylka = p.linie.some(l => l.wysylka) ? await kartaWysylki(api, u.wysylkaProduktId) : undefined
  const k = d.kontrahent
  const kontrahent: KontrahentDokumentu = {
    name: tekst(k.name), street: tekst(k.street), zip: tekst(k.zip), city: tekst(k.city), nip: tekst(k.nip),
    country: tekst(k.country) || odbiorca?.dostawa?.kraj || 'PL',
  }
  const vies = numerVies(kontrahent.nip, kontrahent.country)
  const vatUe = !!vies && await viesAktywny(fetchApi, vies.kraj, vies.numer)
  const fs = d.chceFakture || vatUe || d.waluta !== 'PLN'
  const zagraniczna = [kontrahent.country, odbiorca?.dostawa?.kraj].some(kraj => kraj && kraj.toUpperCase() !== 'PL')
  for (const l of p.linie) {
    if (l.wysylka || l.usluga) continue
    if (zagraniczna && !vatUe && Number(l.stawkaVat) >= 17 && Number(l.stawkaVat) <= 27) l.stawkaVat = '23'
    const id = towary.get(normalizujSku(l.sku))
    if (!id) throw new BladTresci('Brak jednoznacznego towaru dla pozycji sprzedaży')
    const sku = normalizujSku(l.sku)
    const vatZKarty = !vatUe && u.vatZKartySku?.includes(sku)
    if (!fs || vatZKarty) {
      const card = await kartaTowaru(id, sku)
      if (vatZKarty) l.stawkaVat = String(card.tax) === '-1' ? 'zw' : stawka(String(card.tax))
      else if (!fs && l.stawkaVat === '23' && u.paragonVat8Sku?.includes(sku)) l.stawkaVat = '8'
      if (!fs) l.nazwa = tekst(card.name)
    }
    if (fs) {
      const row = linie[l.pozycja]
      if (row?.productId && !l.zestawSku && d.skuProduktu.get(row.productId) === l.sku && row.channelName?.trim()) l.nazwa = row.channelName.trim()
    }
  }
  const flagi = flagsOf(d.o)
  const zaplaconoGr = d.o.paymentState === 'PARTIAL' ? Math.round(Number(flagi.wplataKanalu) * 100)
    : d.zaplaconoGr === 'CALOSC' ? p.bruttoGr : d.zaplaconoGr
  // nadpłata (np. po korekcie ilości przez biuro) nie trafia na dokument: najpierw zwrot różnicy z karty zamówienia
  if (zaplaconoGr > p.bruttoGr) throw new BladTresci(`Wpłata większa od kwoty dokumentu o ${((zaplaconoGr - p.bruttoGr) / 100).toFixed(2)} ${d.waluta}: zapisz zwrot różnicy na karcie zamówienia`)
  const dataWplaty = dataWplatyDokumentu(flagi.platnoscKanalu, d.o.payments, zaplaconoGr, d.waluta)
  const t = zlozDokumentFakturowni({ oid, orderId, linie: p.linie, kontrahent, chceFakture: d.chceFakture, vatUe, krajDostawy: odbiorca?.dostawa?.kraj, magazynId: u.magazynId,
    towary, wysylka, platnosc, zaplaconoGr, dataWplaty, data: dzienWystawienia(now), waluta: d.waluta })
  t.body.invoice.payment_type = metodaFakturowni(d.o.paymentMethod, platnosc === 'cod')
  if (u.dzialId) t.body.invoice.department_id = u.dzialId
  if (fs && u.miejsceWystawienia) t.body.invoice.place = u.miejsceWystawienia
  return { ...t, wysylkaProduktId: wysylka?.id, email: odbiorca?.dostawa?.email ?? '' }
}

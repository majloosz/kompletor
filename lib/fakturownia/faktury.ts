// Fakturownia jako program dokumentów w torze „dokument bez rozchodu” (lib/rdzen/kolejka-wfirmy.ts `przebiegDokumentow`,
// lib/rdzen/rozchod.ts `issueDocument`). Ten sam interfejs co wFirma (`FakturyWfirma`: wystaw, odszukaj po prefiksie),
// więc rdzeń prowadzi próbę (InvoiceAttempt), rozstrzyga niejasny wynik i stawia błąd bez kopii logiki.
//
// Wystawienie (jak produkcja, app/order_workflow.py `issue_order`):
//   1. dokument z wcześniejszej próby tej paczki (po `oid`) = ten sam dokument, nie drugi;
//   2. treść z neutralnych danych zamówienia (`daneDokumentuZamowienia`, `zlozPozycjeDokumentu`);
//   3. VIES dla zagranicznego numeru VAT UE (niedostępny = LIMIT: próba wraca później, bez alertu);
//   4. sprawdzone zwolnienie rezerwacji `res` (dokument sprzedaży sam rozlicza stan magazynu Fakturowni);
//   5. POST invoices.json z `oid_unique`; 422 z zajętym `oid` = dokument już jest (odszukanie po `oid`).
// Wyjątek (sieć, 5xx po zapisie) rdzeń traktuje jak TIMEOUT i odszukuje dokument po `oid`.
import type { PrismaClient } from '@prisma/client'
import type { OrderRecipient } from '../adaptery/kontrakt'
import { zlozPozycjeDokumentu } from '../dokumenty/pozycje'
import { type FakturyWfirma, FindValidationError, type FoundInvoice, type InvoiceLine, type IssueResult } from '../rdzen/rozchod'
import { daneDokumentuZamowienia } from '../wfirma/adapter-zapis'
import { BladFakturowni, type KlientFakturowni } from './klient'
import { BladTresci, BladVies, type KontrahentDokumentu, numerVies, viesAktywny, zlozDokumentFakturowni } from './dokument'
import { BladRezerwacji, zwolnij } from './rezerwacje'
import { FAKTUROWNIA_KEY, type UstawieniaFakturowni } from './ustawienia'

export interface ZaleznosciFaktur {
  /** Odbiorca przycięty do faktury (lib/klienci/wejscia.ts `odbiorcaDoCelu`, cel FAKTURA); null = brak danych. */
  odbiorca(orderId: string): Promise<OrderRecipient | null>
  /** Kod towaru → id towaru Fakturowni (jednoznaczne kody, `indeksTowarow`). */
  towary(): Promise<ReadonlyMap<string, number>>
  fetch?: (url: string, init?: RequestInit) => Promise<Response>
  now?: () => Date
}

const tekst = (v: unknown) => (typeof v === 'string' ? v : '')

export function kontrahentZWfirmy(k: Record<string, unknown>): KontrahentDokumentu {
  return { name: tekst(k['name']), ...(k['nip'] ? { nip: tekst(k['nip']) } : {}), street: tekst(k['street']), zip: tekst(k['zip']), city: tekst(k['city']), ...(k['country'] ? { country: tekst(k['country']) } : {}) }
}

export class FakturyFakturowni implements FakturyWfirma {
  readonly program = FAKTUROWNIA_KEY

  constructor(
    private readonly db: PrismaClient,
    private readonly api: KlientFakturowni,
    private readonly u: UstawieniaFakturowni,
    private readonly deps: ZaleznosciFaktur,
  ) {}

  /** Dokumenty sprzedaży o `oid` z prób zaczynających się prefiksem (filtr `oid` jest dokładny, nie po prefiksie). */
  async findByPrefix(prefix: string): Promise<FoundInvoice[]> {
    const proby = await this.db.invoiceAttempt.findMany({ where: { program: this.program, idExternal: { startsWith: prefix } }, select: { idExternal: true } })
    const out: FoundInvoice[] = []
    for (const { idExternal } of proby) {
      const rows = await this.api.wszystkie('/invoices.json', { oid: idExternal, period: 'all' })
      if (rows.some((r) => r['oid'] !== idExternal)) throw new FindValidationError(`Fakturownia: filtr oid=${idExternal} nie zadziałał`)
      for (const r of rows) {
        if (r['kind'] !== 'vat' && r['kind'] !== 'receipt') continue
        const docId = String(r['id'])
        if (!/^[1-9]\d*$/.test(docId)) throw new FindValidationError('Fakturownia: brak poprawnego identyfikatora dokumentu')
        out.push({ docId, idExternal, wz: {}, number: typeof r['number'] === 'string' ? r['number'] : null })
      }
    }
    return out
  }

  async issue(req: { idExternal: string; lines: InvoiceLine[]; paymentMethod: string }): Promise<IssueResult> {
    const db = this.db
    const attempt = await db.invoiceAttempt.findFirst({ where: { program: this.program, idExternal: req.idExternal }, select: { orderId: true } })
    if (!attempt) return { kind: 'ERROR', message: 'próba faktury nie istnieje w bazie' }
    if (!this.u.magazynId) return { kind: 'ERROR', message: 'Fakturownia: brak magazynu w ustawieniach (Ustawienia → Dokumenty i faktury → Dokumenty sprzedaży)' }

    const prefix = req.idExternal.slice(0, req.idExternal.lastIndexOf('/') + 1)
    const juz = await this.findByPrefix(prefix)
    if (juz[0]) return { kind: 'OK', docId: juz[0].docId, wz: {}, number: juz[0].number ?? null }

    const d = await daneDokumentuZamowienia(db, attempt.orderId, { odbiorca: this.deps.odbiorca, produktyDodatkowe: req.lines.map((l) => l.productId), program: 'Fakturowni' })
    if (d.kind === 'ERROR') return d
    const poz = zlozPozycjeDokumentu({
      totalGross: d.totalGross,
      pozycje: d.pozycje,
      wysylka: d.cfg.wysylka,
      kosztWysylki: d.kosztWysylki,
      rabatMaksProcent: d.cfg.rabatMaksProcent,
      pobranie: d.o.paymentState === 'COD',
      towarBezPowiazania: true,
      ...(d.paczkiDodatkowe ? { paczkiDodatkowe: true } : {}),
      ...(d.rabatMatki ? { rabatMatkiNaDokumencie: true } : {}),
    })
    const problemy = poz.problemy.filter((p) => !p.dotyczyProgramu || p.dotyczyProgramu === 'fakturownia.v1')
    if (problemy.length) return { kind: 'ERROR', message: `Dokument nie dał się złożyć: ${[...new Set(problemy.map((p) => (p.sku ? `${p.kod} (${p.sku})` : p.kod)))].join(', ')}`.slice(0, 900) }

    const kontrahent = kontrahentZWfirmy(d.kontrahent)
    let vatUe = false
    const vies = d.chceFakture ? numerVies(kontrahent.nip, kontrahent.country) : null
    if (vies) {
      try {
        vatUe = await viesAktywny(this.deps.fetch ?? ((u, i) => fetch(u, i)), vies.kraj, vies.numer)
      } catch (e) {
        if (e instanceof BladVies) return { kind: 'LIMIT', message: e.message, retryAfterMs: 300_000 }
        throw e
      }
    }
    const now = this.deps.now?.() ?? new Date()
    let tresc
    try {
      tresc = zlozDokumentFakturowni({
        oid: req.idExternal,
        orderId: attempt.orderId,
        linie: poz.linie,
        kontrahent,
        chceFakture: d.chceFakture,
        vatUe,
        magazynId: this.u.magazynId,
        towary: await this.deps.towary(),
        platnosc: req.paymentMethod,
        zaplaconoGr: d.o.paymentState === 'COD' ? 0 : d.zaplaconoGr === 'CALOSC' ? poz.bruttoGr : d.zaplaconoGr,
        waluta: d.waluta,
        data: now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }),
      })
    } catch (e) {
      if (e instanceof BladTresci) return { kind: 'ERROR', message: e.message }
      throw e
    }

    try {
      await zwolnij(db, this.api, attempt.orderId, { ...this.u, suchyPrzebieg: false })
    } catch (e) {
      if (e instanceof BladRezerwacji && e.trwaly) return { kind: 'ERROR', message: `Rezerwacja w Fakturowni: ${e.message}` }
      throw e
    }

    try {
      const f = await this.api.json<Record<string, unknown>>('POST', '/invoices.json', { json: tresc.body })
      const docId = String(f['id'])
      if (!/^[1-9]\d*$/.test(docId)) throw new FindValidationError('Fakturownia: brak poprawnego identyfikatora po zapisie')
      return { kind: 'OK', docId, wz: {}, number: typeof f['number'] === 'string' ? f['number'] : null }
    } catch (e) {
      if (!(e instanceof BladFakturowni) || !e.httpStatus) throw e
      if (e.httpStatus === 429) return { kind: 'LIMIT', message: e.message, ...(e.retryAfterMs ? { retryAfterMs: e.retryAfterMs } : {}) }
      if (e.httpStatus >= 500) throw e
      // `oid` zajęty: dokument tej próby już jest (np. poprzedni zapis doszedł mimo błędu)
      const znalezione = await this.findByPrefix(req.idExternal)
      if (znalezione[0]) return { kind: 'OK', docId: znalezione[0].docId, wz: {}, number: znalezione[0].number ?? null }
      return { kind: 'ERROR', message: e.message }
    }
  }
}

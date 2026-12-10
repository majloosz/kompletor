import type { PrismaClient } from '@prisma/client'
import { FindValidationError, type FakturyWfirma, type FoundInvoice, type IssueResult } from '../rdzen/rozchod'
import type { KlientFakturowni } from './klient'
import { ilosciZAkcji } from './rezerwacje'
import { odczytajAkcjeWydania } from './uzgodnienie-wz'
import { FAKTUROWNIA_BRAK_NADANIA, FAKTUROWNIA_KEY, identyfikatorFakturowni } from './ustawienia'

type Dok = Record<string, unknown>
const obiekt = (v: unknown): Dok | null => v && typeof v === 'object' && !Array.isArray(v) ? v as Dok : null

function liczba(v: unknown, mnoznik: number): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v) ? Number(v) : NaN
  const q = Math.round(n * mnoznik)
  return n >= 0 && Number.isSafeInteger(q) && Math.abs(n * mnoznik - q) < 1e-6 ? q : null
}

const flaga = (v: unknown): boolean | null => v === true || v === 'true' || v === 1 || v === '1' ? true : v === false || v === 'false' || v === 0 || v === '0' ? false : null

function pozycje(v: unknown) {
  if (!Array.isArray(v) || !v.length) return null
  const out: string[] = []
  const towary = new Map<number, number>()
  let brutto = 0
  for (const p0 of v) {
    const p = obiekt(p0)
    if (!p) return null
    const productId = p['product_id']
    const id = identyfikatorFakturowni(productId)
    const usluga = productId === null || productId === undefined || productId === 0 || productId === '0'
    const ilosc = liczba(p['quantity'], 1000)
    const kwota = liczba(p['total_price_gross'], 100)
    const stawka = p['tax'] === 'zw' ? 'zw' : liczba(p['tax'], 1)
    const nazwa = typeof p['name'] === 'string' ? p['name'].trim() : ''
    if ((!id && !usluga) || !ilosc || kwota === null || stawka === null || !nazwa) return null
    if (id) towary.set(id, (towary.get(id) ?? 0) + ilosc)
    brutto += kwota
    out.push(JSON.stringify([id, nazwa, ilosc, kwota, stawka]))
  }
  return { podpis: out.sort().join('\n'), towary, brutto }
}

/** Migawka próby nie zawiera danych nabywcy. Starsze próby zapisywały tylko pozycje rdzenia, za mało do przejęcia dokumentu. */
async function uzgodnij(api: KlientFakturowni, doc: Dok, id: number, oid: string, migawka: Dok, wskazaneWz?: number): Promise<string> {
  const jest = pozycje(doc['positions'])
  const maByc = pozycje(migawka['positions'])
  const magazyn = identyfikatorFakturowni(migawka['warehouse_id'])
  const rodzaj = migawka['kind']
  const paid = liczba(migawka['paid'], 100)
  const bezStanu = maByc?.towary.size === 0
  const numer = typeof doc['number'] === 'string' ? doc['number'].trim() : ''
  if (identyfikatorFakturowni(doc['id']) !== id || doc['oid'] !== oid || !numer ||
      (rodzaj !== 'vat' && rodzaj !== 'receipt') || doc['kind'] !== rodzaj ||
      migawka['currency'] !== 'PLN' || doc['currency'] !== migawka['currency'] || !magazyn || identyfikatorFakturowni(doc['warehouse_id']) !== magazyn ||
      !jest || !maByc || jest.podpis !== maByc.podpis || maByc.brutto !== liczba(doc['price_gross'], 100) || maByc.brutto <= 0 ||
      flaga(doc['exclude_from_stock_level']) !== bezStanu ||
      (migawka['payment_type'] !== 'transfer' && migawka['payment_type'] !== 'cod') || doc['payment_type'] !== migawka['payment_type'] ||
      paid === null || paid > maByc.brutto || paid !== liczba(doc['paid'], 100) ||
      (paid > 0 && (typeof migawka['paid_date'] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(migawka['paid_date']) || doc['paid_date'] !== migawka['paid_date'])) ||
      (migawka['payment_type'] === 'cod' && paid !== 0)) throw new FindValidationError('Fakturownia: treść odczytanego dokumentu nie zgadza się z migawką paczki')

  const wzId = identyfikatorFakturowni(doc['warehouse_document_id'])
  if (bezStanu) {
    if (wzId || wskazaneWz !== undefined) throw new FindValidationError('Fakturownia: dokument bez towaru jest powiązany z WZ')
  } else {
    if (!wzId || (wskazaneWz !== undefined && wzId !== wskazaneWz)) throw new FindValidationError('Fakturownia: brak wskazanego WZ dokumentu sprzedaży')
    const wz = await api.odczyt<Dok>(`/warehouse_documents/${wzId}.json`)
    const linki = wz?.['invoice_ids']
    if (!wz || identyfikatorFakturowni(wz['id']) !== wzId || wz['kind'] !== 'wz' || identyfikatorFakturowni(wz['warehouse_id']) !== magazyn ||
        !Array.isArray(linki) || linki.length !== 1 || identyfikatorFakturowni(linki[0]) !== id) {
      throw new FindValidationError('Fakturownia: powiązane WZ nie potwierdza rozchodu towarów tej paczki')
    }
    const ilosci = ilosciZAkcji(await odczytajAkcjeWydania(api, wzId))
    if (!ilosci || Object.keys(ilosci).length !== maByc.towary.size || [...maByc.towary].some(([towar, ile]) => Math.round((ilosci[towar] ?? 0) * 1000) !== ile)) {
      throw new FindValidationError('Fakturownia: powiązane WZ nie potwierdza rozchodu towarów tej paczki')
    }
  }
  return numer
}

export async function odczytajWskazanyDokument(api: KlientFakturowni, dokumentId: unknown, oid: string, migawka: Dok, wskazaneWz: unknown): Promise<{ docId: string; number: string } | null> {
  const id = identyfikatorFakturowni(dokumentId)
  const wzId = identyfikatorFakturowni(wskazaneWz)
  if (!id || !wzId || !oid) throw new FindValidationError('Fakturownia: brak identyfikatora dokumentu lub wskazanego WZ')
  const doc = await api.odczyt<Dok>(`/invoices/${id}.json`)
  if (!doc) return null
  const number = await uzgodnij(api, doc, id, oid, migawka, wzId)
  return { docId: String(id), number }
}

/** Tor może czytać wynik rozpoczętej wcześniej próby. Bez trwałego nadania nie ma wywołania zapisu ani zwolnienia `res` przed sprzedażą. */
export class FakturyFakturowni implements FakturyWfirma {
  readonly program = FAKTUROWNIA_KEY

  constructor(private readonly db: PrismaClient, private readonly api: KlientFakturowni) {}

  async findByPrefix(prefix: string): Promise<FoundInvoice[]> {
    const proby = await this.db.invoiceAttempt.findMany({ where: { program: this.program, idExternal: { startsWith: prefix } }, select: { idExternal: true, payload: true } })
    const kandydaci: { id: number; proba: (typeof proby)[number] }[] = []
    for (const proba of proby) {
      const rows = await this.api.wszystkie('/invoices.json', { oid: proba.idExternal, period: 'all' })
      for (const r of rows) {
        const id = identyfikatorFakturowni(r['id'])
        if (r['oid'] !== proba.idExternal || !id) throw new FindValidationError('Fakturownia: wyszukiwanie zwróciło dokument spoza referencji lub bez identyfikatora')
        kandydaci.push({ id, proba })
      }
    }
    if (kandydaci.length > 1) throw new FindValidationError('Fakturownia: kilka dokumentów dla tej paczki; żaden nie został potwierdzony')
    const jedyny = kandydaci[0]
    if (!jedyny) return []
    const { id, proba } = jedyny
    const doc = await this.api.odczyt<Dok>(`/invoices/${id}.json`)
    const migawka = obiekt(obiekt(proba.payload)?.['fakturownia'])
    if (!doc || !migawka) throw new FindValidationError('Fakturownia: brak pełnego odczytu dokumentu lub historycznej migawki paczki; uzgodnij ręcznie')
    const number = await uzgodnij(this.api, doc, id, proba.idExternal, migawka)
    return [{ docId: String(id), idExternal: proba.idExternal, number, wz: {} }]
  }

  async issue(): Promise<IssueResult> {
    return { kind: 'ERROR', message: FAKTUROWNIA_BRAK_NADANIA }
  }
}

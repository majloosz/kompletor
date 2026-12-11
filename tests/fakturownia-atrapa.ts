// Atrapa API Fakturowni w pamięci (fetch): towary, dokumenty magazynowe, faktury z `oid_unique`, PDF.
// Kształty pól jak w API (https://github.com/fakturownia/API); dane fikcyjne. Zapisuje każde żądanie do asercji.
import { KlientFakturowni } from '@/lib/fakturownia/klient'

type Dok = Record<string, unknown>

export class AtrapaFakturowni {
  towary: Dok[] = []
  dokumenty: Dok[] = []
  faktury: Dok[] = []
  zadania: { metoda: string; sciezka: string; body?: unknown }[] = []
  /** Następne POST /invoices.json kończy się tym statusem (np. 500 po zapisie = niejasne). */
  bladFaktury: { status: number; poZapisie: boolean } | null = null
  private seq = 1000

  klient(): KlientFakturowni {
    return new KlientFakturowni({ subdomena: 'test', token: 't', fetch: (u, i) => this.fetch(u, i), minIntervalMs: 0, przerwaMs: 1 })
  }

  private odp(v: unknown, status = 200) {
    return new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
  }

  private strona<T>(rows: T[], q: URLSearchParams): T[] {
    const page = Number(q.get('page') ?? 1)
    const per = Number(q.get('per_page') ?? 100)
    return rows.slice((page - 1) * per, page * per)
  }

  async fetch(url: string, init?: RequestInit): Promise<Response> {
    const u = new URL(url)
    const metoda = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    this.zadania.push({ metoda, sciezka: u.pathname + (u.search ? u.search : ''), ...(body ? { body } : {}) })
    const p = u.pathname
    const q = u.searchParams
    if (metoda === 'GET' && p === '/products.json') return this.odp(this.strona(this.towary, q))
    const towarId = p.match(/^\/products\/(\d+)\.json$/)?.[1]
    if (metoda === 'GET' && towarId) {
      const karta = this.towary.find((t) => String(t['id']) === towarId)
      return karta ? this.odp(karta) : this.odp({}, 404)
    }
    if (metoda === 'GET' && p === '/warehouse_documents.json') return this.odp(this.strona(this.dokumenty, q))
    if (metoda === 'GET' && p === '/warehouse_actions.json') {
      const rows = this.dokumenty.flatMap((d) => Array.isArray(d['warehouse_actions'])
        ? d['warehouse_actions'].map((a: Dok, i: number) => ({ ...a, id: Number(d['id']) * 1000 + i + 1, warehouse_document_id: d['id'] }))
        : [])
      const id = q.get('warehouse_document_id')
      return this.odp(this.strona(id ? rows.filter((a) => String(a.warehouse_document_id) === id) : rows, q))
    }
    let m = p.match(/^\/warehouse_documents\/(\d+)\.json$/)
    if (m) {
      const i = this.dokumenty.findIndex((d) => String(d['id']) === m![1])
      if (i < 0) return this.odp({ code: 'error', message: 'not found' }, 404)
      if (metoda === 'DELETE') {
        this.dokumenty.splice(i, 1)
        return this.odp({})
      }
      return this.odp(this.dokumenty[i])
    }
    if (metoda === 'POST' && p === '/warehouse_documents.json') {
      const d = { id: this.seq++, ...body.warehouse_document }
      this.dokumenty.push(d)
      return this.odp(d, 201)
    }
    if (metoda === 'GET' && p === '/invoices.json') {
      const oid = q.get('oid')
      return this.odp(this.strona(oid ? this.faktury.filter((f) => f['oid'] === oid) : this.faktury, q))
    }
    if (metoda === 'POST' && p === '/invoices.json') {
      const inv = body.invoice
      if (inv.oid_unique === 'yes' && this.faktury.some((f) => f['oid'] === inv.oid)) return this.odp({ code: 'error', message: { oid: ['zajęte'] } }, 422)
      const zapisz = () => {
        const id = this.seq++
        const f = { id, number: `${inv.kind === 'receipt' ? 'PA' : 'FV'} ${id}/12/2026`, ...inv, gov_save_and_send: body.gov_save_and_send === true }
        this.faktury.push(f)
        return f
      }
      if (this.bladFaktury) {
        const b = this.bladFaktury
        this.bladFaktury = null
        if (b.poZapisie) zapisz()
        return this.odp({ message: 'błąd' }, b.status)
      }
      return this.odp(zapisz(), 201)
    }
    m = p.match(/^\/invoices\/(\d+)\.(json|pdf)$/)
    if (m) {
      const f = this.faktury.find((x) => String(x['id']) === m![1])
      if (!f) return this.odp({}, 404)
      if (m[2] === 'pdf') return new Response(new TextEncoder().encode(`%PDF-1.4 faktura ${String(f['number'])}`), { status: 200, headers: { 'content-type': 'application/pdf' } })
      return this.odp(f)
    }
    return this.odp({ message: `atrapa: nieznane ${metoda} ${p}` }, 404)
  }
}

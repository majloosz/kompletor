import type { PrismaClient } from '@prisma/client'
import { defaultRegistry } from '@/lib/adaptery/domyslne'
import { dokumentyZFormularza, programyDoWyboru, zapiszDokumentySprzedazy } from '@/lib/dokumenty/zapis'
import { fakturowniaZFormularza } from '@/lib/fakturownia/zapis'
import { API } from './allegro-zapis-atrapa'
import { AtrapaFakturowni } from './fakturownia-atrapa'

export class AtrapaSprzedazy extends AtrapaFakturowni {
  brakPdf = false
  ksef = false
  weryfikacjaPdf: 'WAITING' | 'ACCEPTED' | 'REJECTED' = 'WAITING'
  odmowaPdf = false
  dokumentyAllegro: unknown[] = []
  linki: unknown[] = []
  wysylki = 0
  utrataWz = false
  override async fetch(url: string, init?: RequestInit) {
    const { pathname, searchParams } = new URL(url)
    if (new URL(url).origin === API) {
      if (pathname.endsWith('/invoices')) return Response.json({ links: this.linki, invoices: this.dokumentyAllegro.map(invoiceNumber => ({
        invoiceNumber, id: 'fv', file: { uploadedAt: '2026-10-15T10:00:00Z', securityVerification: { status: this.weryfikacjaPdf } },
      })) })
      this.wysylki++
      if (pathname.endsWith('/files')) {
        if (this.odmowaPdf) return new Response(null, { status: 422 })
        const form = init?.body as FormData
        const pdf = await (form.get('file') as Blob).text()
        if (!pdf.startsWith('%PDF-')) throw new Error('Zły PDF')
        this.dokumentyAllegro.push(form.get('invoiceNumber'))
        return Response.json({ id: 'fv' }, { status: 201 })
      }
      if (pathname.endsWith('/links')) {
        this.linki.push({ id: 'pa', ...JSON.parse(String(init?.body)) })
        throw new Error('Utrata odpowiedzi po zapisaniu linku')
      }
      throw new Error('Nieoczekiwany zasób Allegro')
    }
    if (url === 'https://ec.europa.eu/taxation_customs/vies/rest-api/ms/HU/vat/12345678') return Response.json({ userError: 'VALID' })
    if (pathname === '/departments/7.json') return Response.json({
      id: 7, name: 'Sprzedawca testowy', country: 'PL', tax_no: '5260001246', street: 'Testowa 2', city: 'Testowo', post_code: '00-002',
    })
    if (this.brakPdf && pathname.endsWith('.pdf')) return new Response(null, { status: 503 })
    if (pathname === '/products/101.json') return Response.json(this.towary[0])
    if (pathname === '/clients.json') return Response.json([])
    if (searchParams.has('fields[invoice]')) return Response.json(this.ksef ? { gov_status: 'ok', gov_id: 'test' } : { gov_status: 'pending' })
    const res = await super.fetch(url, init)
    const f = this.faktury[0]
    if (f && init?.method === 'POST' && pathname === '/invoices.json') {
      const positions = f.positions as { total_price_gross: string }[]
      const brutto = positions.reduce((suma, p) => suma + Number(p.total_price_gross), 0)
      Object.assign(f, { price_gross: brutto.toFixed(2), client_id: 35, token: 'testowy' })
    }
    if (f && init?.method === 'POST' && pathname === '/warehouse_documents.json') {
      f.warehouse_document_id = this.dokumenty[0]?.id
      if (this.utrataWz) return new Response(null, { status: 500 })
    }
    return res
  }
}

export async function skonfigurujObiegFakturowni(db: PrismaClient, env: Record<string, string>, now: Date) {
  const form = new FormData()
  for (const [k,v] of Object.entries({
    program: 'fakturownia.v1', wystawiajPrzy: 'SPAKOWANE', rodzaj: 'faktura', fakturyWlaczonePole: 'tak', fakturowniaPole: 'tak',
    'fakturownia.magazynId': '30115', 'fakturownia.dzialId': '7', 'fakturownia.subdomena': 'sklep-testowy', 'fakturownia.token': 'test',
    'fakturownia.rezerwacje': 'tak', 'fakturownia.obiegZk': 'tak', 'fakturownia.tryb': 'zapis',
    'fakturownia.paragonVat8Sku': 'BOMBKA-1',
    'fakturownia.wysylkaProduktId': '201', wysylkaStawka: '5',
  })) form.set(k, v)
  await zapiszDokumentySprzedazy(db, { zrodlo: null, dokumenty: dokumentyZFormularza(form) }, 'test', programyDoWyboru(defaultRegistry().list()),
    { env, now, fakturownia: fakturowniaZFormularza(form)! })
}

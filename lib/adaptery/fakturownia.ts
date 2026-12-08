// Adapter programu do faktur `fakturownia.v1`: wpis w rejestrze (wybór programu w Ustawieniach → Dokumenty sprzedaży),
// test połączenia i PDF dokumentu. Wystawienie nie idzie przez `invoice.issue` adaptera, tylko torem dokumentów
// rdzenia (lib/fakturownia/faktury.ts, zadanie lib/fakturownia/zadanie.ts), bo treść dokumentu i rezerwacje potrzebują
// bazy firmy. Sekrety: subdomena konta i token API (IntegrationSecret firmy).
import { BladFakturowni, KlientFakturowni } from '../fakturownia/klient'
import { FAKTUROWNIA_KEY, SEKRET_DOMENA, SEKRET_TOKEN } from '../fakturownia/ustawienia'
import type { AdapterContext, AdapterDefinition, AdapterManifest, ChannelAdapter, ConnectionTest, InvoicePdfReader } from './kontrakt'

export const FAKTUROWNIA_MANIFEST: AdapterManifest = {
  adapterKey: FAKTUROWNIA_KEY,
  version: '1.0.0',
  displayName: 'Fakturownia',
  kind: 'invoicing',
  capabilities: ['invoice.pdf'],
  rateLimit: { requestsPerMinute: 60, maxConcurrent: 1, minPollIntervalMs: 0 },
  config: [],
  secrets: [
    { name: SEKRET_DOMENA, required: true, description: 'subdomena konta Fakturowni (np. „firma” z firma.fakturownia.pl)' },
    { name: SEKRET_TOKEN, required: true, description: 'token API Fakturowni (Ustawienia konta → Integracja → Kod autoryzacyjny API)' },
  ],
  // adapter sam tylko czyta (test połączenia, PDF); zapis w Fakturowni robi tor dokumentów za przełącznikami firmy
  readOnly: true,
}

/** Plik PDF z odpowiedzi: musi zaczynać się od „%PDF-” (Fakturownia zaraz po wysyłce do KSeF potrafi dać 422 albo HTML). */
export function pdfZOdpowiedzi(bajty: Uint8Array): string {
  if (new TextDecoder().decode(bajty.slice(0, 5)) !== '%PDF-') throw new BladFakturowni('Fakturownia: odpowiedź nie jest plikiem PDF', true)
  return Buffer.from(bajty).toString('base64')
}

export class FakturowniaAdapter implements ChannelAdapter, InvoicePdfReader {
  readonly manifest = FAKTUROWNIA_MANIFEST
  readonly api: KlientFakturowni

  constructor(ctx: Pick<AdapterContext, 'secrets' | 'fetch' | 'http'>) {
    this.api = new KlientFakturowni({ subdomena: ctx.secrets[SEKRET_DOMENA] ?? '', token: ctx.secrets[SEKRET_TOKEN] ?? '', fetch: ctx.fetch, ...(ctx.http?.minIntervalMs !== undefined ? { minIntervalMs: ctx.http.minIntervalMs } : {}) })
  }

  async testConnection(): Promise<ConnectionTest> {
    try {
      const mag = await this.api.json<unknown[]>('GET', '/warehouses.json')
      return { ok: true, message: 'Fakturownia odpowiada', details: { magazyny: Array.isArray(mag) ? mag.length : 0 } }
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) }
    }
  }

  async getInvoicePdf(docId: string): Promise<{ contentType: string; base64: string }> {
    if (!/^\d+$/.test(docId)) throw new BladFakturowni(`Fakturownia: zły identyfikator dokumentu ${docId}`, false)
    const res = (await this.api.zadanie('GET', `/invoices/${docId}.pdf`))!
    return { contentType: 'application/pdf', base64: pdfZOdpowiedzi(new Uint8Array(await res.arrayBuffer())) }
  }
}

export const FAKTUROWNIA_DEFINITION: AdapterDefinition = { manifest: FAKTUROWNIA_MANIFEST, create: (ctx) => new FakturowniaAdapter(ctx) }

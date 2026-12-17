import type { FakturowniaDokument, Order, PrismaClient } from '@prisma/client'
import { AllegroZapisAdapter } from '../adaptery/allegro-zapis'
import { defaultRegistry } from '../adaptery/domyslne'
import { createAccountAdapter, loadChannelAccounts } from '../adaptery/konta'
import { powodBlokady } from '../kanaly/zapis-host'
import { obiekt } from '../pomocniki/json'
import type { SecretSource } from '../sekrety'
import type { FetchLike } from '../zrodla/http'
import { kluczKontaFakturowni, type KlientFakturowni } from './klient'
import { ZWYKLE_OCZEKIWANIE_ALLEGRO } from '../panel/sprawy-obiegu'

export class BladPrzekazania extends Error {}

type Dokument = { url: string } | { numer: string; pdf: Uint8Array }

export function potwierdzenieAllegro(lista: Record<string, unknown>, dokument: Dokument): string | null {
  const pole = 'url' in dokument ? 'links' : 'invoices'
  const wpisy = lista[pole]
  if (!Array.isArray(wpisy)) throw new BladPrzekazania('Niepełny odczyt dokumentów Allegro.')
  const pasujace = wpisy.map(obiekt).filter(w => 'url' in dokument ? w.url === dokument.url : w.invoiceNumber === dokument.numer)
  if (!pasujace.length) return null
  const w = pasujace[0]!
  if (pasujace.length !== 1 || typeof w.id !== 'string' || !w.id) throw new BladPrzekazania('Niejednoznaczny dokument w Allegro.')
  if ('numer' in dokument) {
    const plik = obiekt(w.file)
    const status = obiekt(plik.securityVerification).status
    const dodatkowy = obiekt(plik.verification).status
    if (status === 'REJECTED' || dodatkowy === 'REJECTED') throw new BladPrzekazania('Allegro odrzuciło PDF faktury.')
    if (!plik.uploadedAt || status !== 'ACCEPTED' || dodatkowy === 'WAITING') throw new BladPrzekazania(ZWYKLE_OCZEKIWANIE_ALLEGRO)
  }
  return w.id
}

export async function przekazDoAllegro(db: PrismaClient, api: KlientFakturowni, d: FakturowniaDokument, o: Order, pdf: Uint8Array, numer: string, secrets: SecretSource, fetchApi?: FetchLike) {
  const registry = defaultRegistry()
  const konto = (await loadChannelAccounts(db)).find(k => k.channel === 'ALLEGRO' && k.channelAccountId === o.channelAccountId)
  const cfg = await db.channelConfig.findFirst({ where: { channel: 'ALLEGRO', channelAccountId: o.channelAccountId } })
  if (!konto || !cfg || powodBlokady(konto, cfg.statusMode, registry.get(konto.adapterKey)?.manifest, 'order.status.write'))
    throw new BladPrzekazania('Sprawdź konto Allegro, tryb pracy i uprawnienia zapisu zamówień.')
  const adapter = await createAccountAdapter(db, registry, konto, secrets, fetchApi ? { fetch: fetchApi } : {})
  if (!(adapter instanceof AllegroZapisAdapter)) throw new BladPrzekazania('Konto Allegro wymaga adaptera z zapisem.')
  if (kluczKontaFakturowni(api) !== d.providerAccountKey) throw new BladPrzekazania('Sprawdź konto Fakturowni.')
  let dokument: Dokument
  const rodzaj = obiekt(obiekt(d.saleSnapshot).fakturownia).kind
  if (rodzaj === 'receipt') {
    const pa = await api.odczyt<Record<string, unknown>>(`/invoices/${d.saleId}.json`)
    if (!pa || String(pa.id) !== d.saleId || pa.oid !== d.expectedOid || pa.number !== numer || pa.kind !== rodzaj ||
        typeof pa.token !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(pa.token))
      throw new BladPrzekazania('Nie potwierdzono linku PDF paragonu w Fakturowni.')
    dokument = { url: `${api.origin}/invoice/${pa.token}.pdf` }
  } else if (rodzaj === 'vat' || rodzaj === 'wdt') dokument = { numer, pdf }
  else throw new BladPrzekazania('Nieznany rodzaj dokumentu.')
  const sprawdz = async () => potwierdzenieAllegro(await adapter.dokumentyZamowienia(o.externalId), dokument)
  const istnieje = await sprawdz()
  if (istnieje) return istnieje
  if (d.allegroStartedAt || !(await db.fakturowniaDokument.updateMany({
    where: { id: d.id, allegroStartedAt: null }, data: { allegroStartedAt: new Date() },
  })).count) throw new BladPrzekazania('Sprawdź w Allegro, czy poprzednia próba przekazania dokumentu dotarła.')
  const r = await adapter.dodajDokument(o.externalId, dokument)
  if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 409) {
    await db.fakturowniaDokument.update({ where: { id: d.id }, data: { allegroStartedAt: null } })
    throw new BladPrzekazania(`Allegro odrzuciło dokument (HTTP ${r.status}). Sprawdź uprawnienia i dozwolone domeny linków.`)
  }
  const id = await sprawdz()
  if (!id) throw new BladPrzekazania('Brak potwierdzenia dokumentu w Allegro. Ponowię odczyt.')
  return id
}

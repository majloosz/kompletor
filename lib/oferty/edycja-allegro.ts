import { isDeepStrictEqual } from 'node:util'
import type { PrismaClient } from '@prisma/client'
import { AllegroZapisAdapter } from '@/lib/adaptery/allegro-zapis'
import { parseKodKonta } from '@/lib/kanaly/konta'
import { obiekt } from '@/lib/pomocniki/json'
import { ID_OFERTY, sciezkaOperacji, skrotOferty } from './allegro-weryfikacja'
import { tekstZHtml } from './tekst'
import { getAllegro, kontekstPublikacji, type ZaleznosciPublikacji } from './publikacja-serwer'

export class EdycjaOfertyError extends Error {}

async function odczytEdycji(db: PrismaClient, productId: string, klucz: string, offerId: string, deps: ZaleznosciPublikacji) {
  const konto = parseKodKonta(klucz)
  if (konto?.channel !== 'ALLEGRO' || !ID_OFERTY.test(offerId)) throw new EdycjaOfertyError('Wybierz ofertę Allegro.')
  const powiazanie = await db.channelOffer.findFirst({ where: { ...konto, productId, externalId: offerId }, select: { id: true } })
  if (!powiazanie) throw new EdycjaOfertyError('Ta oferta nie jest powiązana z produktem na tym koncie.')
  const k = await kontekstPublikacji(db, productId, klucz, deps)
  if (!k || !(k.adapter instanceof AllegroZapisAdapter) || k.podglad.kanal !== 'allegro' || !k.konto.aktywne || !k.konto.wystawianieWlaczone || k.konto.zakresOfert !== true)
    throw new EdycjaOfertyError('Włącz zapis ofert i sprawdź uprawnienia tego konta Allegro.')
  const get = getAllegro(k.adapter)
  const r = await get<Record<string, unknown>>(`/sale/product-offers/${offerId}`, [])
  if (r.status !== 200 || !r.body || String(r.body.id) !== offerId) throw new EdycjaOfertyError('Nie da się potwierdzić tej oferty na koncie Allegro.')
  return { k, adapter: k.adapter, oferta: r.body }
}

function tekstOpisu(v: unknown): string {
  const { sections } = obiekt(v)
  return (Array.isArray(sections) ? sections : []).flatMap(s => {
    const { items } = obiekt(s)
    return (Array.isArray(items) ? items : []).map(i => typeof obiekt(i).content === 'string' ? tekstZHtml(String(obiekt(i).content)) : `Zdjęcie: ${String(obiekt(i).url ?? '')}`)
  }).join('\n')
}

async function przygotuj(db: PrismaClient, productId: string, klucz: string, offerId: string, deps: ZaleznosciPublikacji) {
  const { k, adapter, oferta } = await odczytEdycji(db, productId, klucz, offerId, deps)
  if (k.podglad.kanal !== 'allegro') throw new EdycjaOfertyError('Brak podglądu Allegro.')
  const szkic = k.podglad.szkicOferty
  const zmiana: { name?: string; description?: unknown } = {}
  const roznice: { pole: string; teraz: string; poZmianie: string }[] = []
  if (typeof szkic.name === 'string' && szkic.name && szkic.name !== oferta.name) {
    roznice.push({ pole: 'Tytuł', teraz: String(oferta.name ?? ''), poZmianie: szkic.name })
    zmiana.name = szkic.name
  }
  if (szkic.description && !isDeepStrictEqual(szkic.description, oferta.description)) {
    roznice.push({ pole: 'Opis', teraz: tekstOpisu(oferta.description), poZmianie: tekstOpisu(szkic.description) })
    zmiana.description = szkic.description
  }
  const potwierdzenie = skrotOferty([productId, klucz, offerId, roznice, zmiana])
  return { adapter, apiUrl: k.acc?.config.apiUrl, roznice, potwierdzenie, zmiana }
}

export async function podgladEdycjiAllegro(db: PrismaClient, productId: string, klucz: string, offerId: string, deps: ZaleznosciPublikacji) {
  const { roznice, potwierdzenie } = await przygotuj(db, productId, klucz, offerId, deps)
  return { roznice, potwierdzenie }
}

export async function zapiszEdycjeAllegro(db: PrismaClient, productId: string, klucz: string, offerId: string, potwierdzenie: string, deps: ZaleznosciPublikacji) {
  const p = await przygotuj(db, productId, klucz, offerId, deps)
  if (p.potwierdzenie !== potwierdzenie) throw new EdycjaOfertyError('Oferta zmieniła się od podglądu. Sprawdź aktualne różnice.')
  if (!p.roznice.length) throw new EdycjaOfertyError('Nie ma zmian do zapisania.')
  try {
    const r = await p.adapter.edytujOferte(offerId, p.zmiana)
    if (r.status === 202) {
      const operacja = sciezkaOperacji(r.location, p.apiUrl, offerId)
      return { ok: false, komunikat: 'Allegro przetwarza zmianę.', ...(operacja ? { operacja } : {}) }
    }
    if (r.status >= 200 && r.status < 300) return { ok: true, komunikat: 'Allegro zapisało zmiany.' }
    return { ok: false, komunikat: `Allegro zwróciło HTTP ${r.status}. Odczytaj aktualną ofertę przed kolejną próbą.` }
  } catch {
    return { ok: false, komunikat: 'Nie ma odpowiedzi Allegro. Odczytaj aktualną ofertę przed kolejną próbą.' }
  }
}

export async function sprawdzEdycjeAllegro(db: PrismaClient, productId: string, klucz: string, offerId: string, operacja: string, deps: ZaleznosciPublikacji) {
  const { k, adapter } = await odczytEdycji(db, productId, klucz, offerId, deps)
  const sciezka = sciezkaOperacji(operacja, k.acc?.config.apiUrl, offerId)
  if (!sciezka) throw new EdycjaOfertyError('Nieprawidłowy identyfikator operacji oferty.')
  const r = await adapter.operacjaOferty(sciezka)
  return { ok: r.status === 303, komunikat: r.status === 303 ? 'Allegro zakończyło zapisywanie zmiany.' : r.status === 202 ? 'Allegro nadal przetwarza zmianę.' : `Nie potwierdzono operacji w Allegro (HTTP ${r.status}).` }
}

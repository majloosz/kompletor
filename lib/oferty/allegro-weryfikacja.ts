import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { obiekt } from '@/lib/pomocniki/json'

export const ID_OFERTY = /^[0-9]{1,20}$/
export const ID_OPERACJI = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
export const skrotOferty = (wartosc: unknown): string => createHash('sha256').update(JSON.stringify(wartosc)).digest('hex')

export function sciezkaOperacji(location: string | undefined, apiUrl: unknown, offerId?: string): string | null {
  if (!location) return null
  const origin = new URL(typeof apiUrl === 'string' ? apiUrl : 'https://api.allegro.pl').origin
  let adres: URL
  try { adres = new URL(location, origin) } catch { return null }
  const [, id, operacja] = adres.pathname.match(/^\/sale\/product-offers\/([0-9]{1,20})\/operations\/([^/]+)$/) ?? []
  if (adres.origin !== origin || adres.search || adres.hash || !id || (offerId && id !== offerId) || !operacja || !ID_OPERACJI.test(operacja)) return null
  return adres.pathname
}

const elementy = (v: unknown) => Array.isArray(v) ? v.map(obiekt) : []
const pole = (v: unknown, klucz: string): unknown => obiekt(v)[klucz]

function parametryZgodne(oczekiwane: unknown, rzeczywiste: unknown): boolean {
  const mapa = new Map(elementy(rzeczywiste).map(p => [p.id, p]))
  return elementy(oczekiwane).every(p => {
    const r = mapa.get(p.id)
    if (!r) return false
    const klucze = ['valuesIds', 'values', 'rangeValue'].filter(k => p[k] !== undefined)
    return klucze.length > 0 && klucze.every(k => {
      const a = p[k], b = r[k]
      return Array.isArray(a) && Array.isArray(b) ? isDeepStrictEqual(a.map(String).sort(), b.map(String).sort()) : isDeepStrictEqual(a, b)
    })
  })
}

export function potwierdzPublikacjeAllegro(oczekiwane: Record<string, unknown>, oferta: Record<string, unknown>): boolean {
  if (pole(oferta.publication, 'status') !== 'ACTIVE' || oferta.name !== oczekiwane.name || pole(oferta.external, 'id') !== pole(oczekiwane.external, 'id')) return false
  const cena = obiekt(pole(oczekiwane.sellingMode, 'price'))
  const cenaAllegro = obiekt(pole(oferta.sellingMode, 'price'))
  if (typeof cena.amount !== 'string' || typeof cenaAllegro.amount !== 'string' || Number(cena.amount) !== Number(cenaAllegro.amount) || cena.currency !== cenaAllegro.currency) return false
  const p = elementy(oczekiwane.productSet), r = elementy(oferta.productSet)
  return p.length === 1 && r.length === 1 && p.every(({ product }, i) => {
    const zapis = obiekt(product), odczyt = obiekt(r[i]?.product)
    return (zapis.id ? zapis.id === odczyt.id : pole(zapis.category, 'id') === (pole(odczyt.category, 'id') ?? pole(oferta.category, 'id'))) &&
      parametryZgodne(zapis.parameters, odczyt.parameters)
  }) && parametryZgodne(oczekiwane.parameters, oferta.parameters)
}

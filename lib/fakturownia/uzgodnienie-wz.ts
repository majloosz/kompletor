import { ilosciZAkcji, type PozycjeRezerwacji } from './rezerwacje'
import { identyfikatorFakturowni } from './ustawienia'
import type { KlientFakturowni } from './klient'

type Dokument = Record<string, unknown>

export type DowodWydania = {
  rezerwacjaId: string
  rezerwacjaWskazanaPrzezOperatora: string
  magazynId: number
  pozycjeRezerwacji: PozycjeRezerwacji
  pozycjePaczki: PozycjeRezerwacji
  wzWskazanePrzezOperatora: string
}

export function teSamePozycje(a: PozycjeRezerwacji, b: PozycjeRezerwacji): boolean {
  const klucze = Object.keys(a).sort()
  if (!klucze.length || klucze.length !== Object.keys(b).length) return false
  return klucze.every((k) => {
    const id = identyfikatorFakturowni(k)
    const x = a[k]
    const y = b[k]
    return id !== null && String(id) === k && typeof x === 'number' && typeof y === 'number' &&
      Number.isFinite(x) && Number.isFinite(y) && x > 0 && y > 0 &&
      Math.abs(x * 1000 - Math.round(x * 1000)) < 1e-8 &&
      Math.abs(y * 1000 - Math.round(y * 1000)) < 1e-8 && Math.round(x * 1000) === Math.round(y * 1000)
  })
}

export function sprawdzWskazaneWydanie(dowod: DowodWydania, wz: Dokument | null, akcje: unknown): boolean {
  const rezId = identyfikatorFakturowni(dowod.rezerwacjaId)
  const wzId = identyfikatorFakturowni(dowod.wzWskazanePrzezOperatora)
  const magazyn = identyfikatorFakturowni(dowod.magazynId)
  if (!rezId || identyfikatorFakturowni(dowod.rezerwacjaWskazanaPrzezOperatora) !== rezId ||
      !wzId || !magazyn || !wz || identyfikatorFakturowni(wz['id']) !== wzId ||
      wz['kind'] !== 'wz' || identyfikatorFakturowni(wz['warehouse_id']) !== magazyn ||
      !teSamePozycje(dowod.pozycjeRezerwacji, dowod.pozycjePaczki)) return false
  if (!Array.isArray(akcje) || !poprawneAkcjeWydania(akcje, wzId)) return false
  const wydane = ilosciZAkcji(akcje)
  return wydane !== null && teSamePozycje(dowod.pozycjeRezerwacji, wydane)
}

function poprawneAkcjeWydania(akcje: unknown[], id: number): boolean {
  const znaki = new Set<number>()
  for (const a of akcje) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return false
    const rekord = a as Dokument
    if (identyfikatorFakturowni(rekord['warehouse_document_id']) !== id) return false
    const q = rekord['quantity']
    const n = typeof q === 'number' || (typeof q === 'string' && /^-?\d+(?:\.\d+)?$/.test(q)) ? Number(q) : NaN
    if (!Number.isFinite(n) || n === 0) return false
    znaki.add(Math.sign(n))
  }
  return znaki.size === 1
}

export async function odczytajAkcjeWydania(api: KlientFakturowni, id: number): Promise<Dokument[] | null> {
  if (!identyfikatorFakturowni(id)) return null
  const akcje = await api.wszystkie('/warehouse_actions.json', { warehouse_document_id: id })
  return poprawneAkcjeWydania(akcje, id) ? akcje : null
}

export async function odczytajWskazaneWydanie(api: KlientFakturowni, dowod: DowodWydania): Promise<boolean> {
  const id = identyfikatorFakturowni(dowod.wzWskazanePrzezOperatora)
  if (!id) return false
  const wz = await api.odczyt<Dokument>(`/warehouse_documents/${id}.json`)
  if (!wz) return false
  const akcje = await odczytajAkcjeWydania(api, id)
  return sprawdzWskazaneWydanie(dowod, wz, akcje)
}

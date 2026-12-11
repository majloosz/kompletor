import { ilosciZAkcji, type PozycjeRezerwacji } from './rezerwacje'
import { identyfikatorFakturowni } from './ustawienia'
import { teSamePozycje } from './uzgodnienie-wz'
import type { KlientFakturowni } from './klient'

type Dokument = Record<string, unknown>
type Etykieta = {
  state: string
  packageNo: number
  extraNo: number
  trackingNumber: string | null
  labelFormat: string | null
  labelFetchedAt: Date | null
  labelCiphertext: Uint8Array | null
  labelIv: Uint8Array | null
  labelAuthTag: Uint8Array | null
  labelKeyVersion: number | null
}

export type DowodOczekiwania = {
  packageNo: number
  przesylka: Etykieta | null
  rezerwacjaId: string | null
  rezerwacjaStan: string
  magazynId: number
  pozycjeRezerwacji: PozycjeRezerwacji
  pozycjePaczki: PozycjeRezerwacji
  calaPaczka: boolean
}

function lokalnaGotowosc(d: DowodOczekiwania): boolean {
  const s = d.przesylka
  const rezId = identyfikatorFakturowni(d.rezerwacjaId)
  const magazyn = identyfikatorFakturowni(d.magazynId)
  if (!s || !Number.isSafeInteger(d.packageNo) || d.packageNo < 1 || s.state !== 'UTWORZONA' || s.packageNo !== d.packageNo || s.extraNo !== 0 || !s.trackingNumber?.trim() ||
      (s.labelFormat !== 'PDF' && s.labelFormat !== 'ZPL') || !(s.labelFetchedAt instanceof Date) || !Number.isFinite(s.labelFetchedAt.getTime()) || !s.labelCiphertext?.length || !s.labelIv?.length ||
      !s.labelAuthTag?.length || !Number.isSafeInteger(s.labelKeyVersion) || !s.labelKeyVersion || s.labelKeyVersion < 1 ||
      !d.calaPaczka || !rezId || !magazyn || d.rezerwacjaStan !== 'AKTYWNA') return false
  return teSamePozycje(d.pozycjeRezerwacji, d.pozycjePaczki)
}

export function gotowaDoOczekiwania(d: DowodOczekiwania, rezerwacja: Dokument | null, akcje: unknown): boolean {
  const rezId = identyfikatorFakturowni(d.rezerwacjaId)
  if (!lokalnaGotowosc(d) || !rezerwacja || identyfikatorFakturowni(rezerwacja['id']) !== rezId || rezerwacja['kind'] !== 'res' ||
      identyfikatorFakturowni(rezerwacja['warehouse_id']) !== d.magazynId) return false
  if (!Array.isArray(akcje) || akcje.some((a) => !a || typeof a !== 'object' || identyfikatorFakturowni((a as Dokument)['warehouse_document_id']) !== rezId)) return false
  const pozycje = ilosciZAkcji(akcje)
  return pozycje !== null && teSamePozycje(d.pozycjeRezerwacji, pozycje)
}

export async function odczytajGotowosc(api: KlientFakturowni, d: DowodOczekiwania): Promise<boolean> {
  const id = identyfikatorFakturowni(d.rezerwacjaId)
  if (!id || !lokalnaGotowosc(d)) return false
  const rezerwacja = await api.odczyt<Dokument>(`/warehouse_documents/${id}.json`)
  if (!rezerwacja) return false
  const akcje = await api.wszystkie('/warehouse_actions.json', { warehouse_document_id: id })
  return gotowaDoOczekiwania(d, rezerwacja, akcje)
}

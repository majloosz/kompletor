'use client'
import type { OperacjaPostepu, postepCwiczenia } from '@/lib/stanowisko/cwiczenie'
import type { ZmianyOffline } from '@/lib/stanowisko/zmiany-offline'

export type StanZapisu = Awaited<ReturnType<typeof postepCwiczenia>>
export interface ProbaZapisu {
  drillId: string
  rodzaj: 'ilosci' | 'pakowanie' | 'nadanie' | 'zmiana'
  zmienione?: string[]
  po?: { id: string; wersja: string | null }
}

const URL_POSTEPU = '/api/stanowisko/postep'
const PROBA = 'kompletor-pakowanie-proba'

export function kluczOperacji(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6]! & 0x0f) | 0x40
  b[8] = (b[8]! & 0x3f) | 0x80
  const h = Array.from(b, (n) => n.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export function probaZKarty(): ProbaZapisu | null {
  try {
    const zapis = sessionStorage.getItem(PROBA)
    return zapis ? JSON.parse(zapis) : null
  } catch {
    return null
  }
}

export function pamietajProbe(proba: ProbaZapisu | null) {
  try {
    if (proba) sessionStorage.setItem(PROBA, JSON.stringify(proba))
    else sessionStorage.removeItem(PROBA)
  } catch {
    // Po odświeżeniu pozycje i wynik bierzemy z bazy również bez dostępu do sessionStorage.
  }
}

const ZMIANY = 'kompletor-pakowanie-oczekujace'

/** „Cofnij”/„Wyczyść” z czasu przerwy, czekające na zapis (zostają też po odświeżeniu karty). */
export function zmianyZKarty(): ZmianyOffline | null {
  try {
    const zapis = sessionStorage.getItem(ZMIANY)
    return zapis ? JSON.parse(zapis) : null
  } catch {
    return null
  }
}

export function pamietajZmiany(z: ZmianyOffline | null) {
  try {
    if (z) sessionStorage.setItem(ZMIANY, JSON.stringify(z))
    else sessionStorage.removeItem(ZMIANY)
  } catch {
    // bez sessionStorage zmiany czekają w pamięci karty do jej odświeżenia
  }
}

export class WygaslaSesja extends Error {
  constructor() {
    super('Sesja wygasła')
  }
}

export async function sprawdzPolaczenie() {
  const r = await fetch(URL_POSTEPU, { cache: 'no-store', signal: AbortSignal.timeout(3500) })
  if (r.status === 401) throw new WygaslaSesja()
  if (r.status !== 204) throw new Error('Brak odpowiedzi stanowiska')
}

export async function stanZapisu(drillId: string, operacja: OperacjaPostepu): Promise<StanZapisu> {
  const r = await fetch(URL_POSTEPU, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ drillId, ...operacja }),
    signal: AbortSignal.timeout(8000),
  })
  if (r.status === 401) throw new WygaslaSesja()
  if (!r.ok) throw new Error('Brak potwierdzenia zapisu')
  return r.json()
}

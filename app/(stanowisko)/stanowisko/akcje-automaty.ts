'use server'
// przyciski automatycznych akcji na stanowisku pakowania (reguły „Kliknięto przycisk” z miejscem
// „Stanowisko pakowania”). Uprawnienie stanowiska; warunki, bramki kroków i idempotencję sprawdza silnik.
import { kliknijPrzycisk, przyciskiZamowienia, type PrzyciskZamowienia } from '@/lib/automaty/silnik'
import { requirePermission } from '@/lib/panel/kontekst'

const ID = /^[a-z0-9]{1,40}$/i

export async function przyciskiStanowiska(orderId: string): Promise<PrzyciskZamowienia[]> {
  const ctx = await requirePermission('pakowanie.stanowisko')
  if (!ID.test(orderId)) return []
  return przyciskiZamowienia(ctx.db, orderId, 'pakowanie').catch(() => [])
}

// `stanowisko` = stanowisko druku wybrane na tym komputerze (jak przy zwykłym nadaniu): etykieta z kroku
// „Wydrukuj etykietę” idzie tam, nie na pierwsze aktywne stanowisko firmy
export async function kliknijNaStanowisku(orderId: string, regulaId: string, klucz: string, stanowisko: string | null = null): Promise<{ blad: string | null }> {
  const ctx = await requirePermission('pakowanie.stanowisko')
  if (!ID.test(orderId)) return { blad: 'Nie ma takiego zamówienia.' }
  const st = typeof stanowisko === 'string' && ID.test(stanowisko) ? stanowisko : null
  const { blad } = await kliknijPrzycisk(ctx.db, regulaId, orderId, klucz, 'pakowanie', { stanowiskoOperatora: st })
  return { blad }
}

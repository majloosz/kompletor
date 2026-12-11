import { appModeOf } from '@/lib/organizacje'
import { kontoZeStateAllegro, zakonczAutoryzacjeWPrzegladarce } from '@/lib/kanaly/allegro-autoryzacja'
import { kodKonta } from '@/lib/kanaly/konta'
import { requirePermissionApi } from '@/lib/stanowisko/sesja-api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const HEADERS = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }
const BLADY = {
  brak: 'Nie ma pasującego połączenia. Rozpocznij połączenie z Allegro ponownie na ekranie konta.',
  odmowa: 'W Allegro odmówiono dostępu. Dotychczasowe połączenie działa dalej.',
  wygasla: 'Link albo kod Allegro wygasł. Rozpocznij połączenie ponownie.',
  blad: 'Nie udało się połączyć z Allegro. Rozpocznij połączenie ponownie.',
} as const

export async function GET(req: Request): Promise<Response> {
  const ctx = await requirePermissionApi('ustawienia')
  if (ctx instanceof Response) {
    for (const [k, v] of Object.entries(HEADERS)) ctx.headers.set(k, v)
    return ctx
  }
  const sp = new URL(req.url).searchParams
  const state = sp.get('state') ?? ''
  const ref = kontoZeStateAllegro(state)
  if (!ref || sp.getAll('state').length !== 1 || sp.getAll('code').length > 1 || sp.getAll('error').length > 1 || (!!sp.get('code') === !!sp.get('error')))
    return new Response('Niepoprawny powrót z Allegro. Wróć do ustawień kanałów i rozpocznij połączenie ponownie.', { status: 400, headers: HEADERS })
  let wynik: 'gotowe' | keyof typeof BLADY = 'blad'
  try {
    const w = await zakonczAutoryzacjeWPrzegladarce(ctx.db, ref, { state, ...(sp.get('error') ? { error: sp.get('error')! } : { code: sp.get('code')! }) }, { actorId: ctx.user.id, src: { env: process.env, envFallback: appModeOf(process.env) === 'self-host' } })
    wynik = w.stan === 'czeka' ? 'blad' : w.stan
  } catch {}
  const q: Record<string, string> = wynik === 'gotowe' ? { zapisano: 'allegro-gotowe' } : { blad: BLADY[wynik] }
  return new Response(null, { status: 303, headers: { ...HEADERS, Location: `/ustawienia/kanaly/${encodeURIComponent(kodKonta(ref))}?${new URLSearchParams(q)}#allegro` } })
}

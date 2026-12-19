'use server'

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/lib/panel/kontekst'
import { AUTOMATYCZNE_NADANIE_WLACZONE, POWOD_NADANIE_TYLKO_Z_GUZIKA } from '@/lib/wysylka/nadanie-automatyczne'
import { ustawNadaniePoPakowaniu } from '@/lib/wysylka/nadanie-po-pakowaniu'

export async function ustawNadaniePoPakowaniuAkcja(_stan: string | null, form: FormData) {
  const ctx = await requirePermission('ustawienia')
  const akcja = form.get('akcja')
  if (akcja !== 'wlacz' && akcja !== 'wylacz') return 'Wybierz działanie dla automatycznego nadania.'
  const wlacz = akcja === 'wlacz'
  if (wlacz && !AUTOMATYCZNE_NADANIE_WLACZONE) return POWOD_NADANIE_TYLKO_Z_GUZIKA
  const ok = await ustawNadaniePoPakowaniu(ctx.db, { ruleId: String(form.get('regula') ?? ''), stationId: String(form.get('stanowisko') ?? '') }, wlacz, ctx.user.id)
  revalidatePath('/ustawienia/przewoznicy')
  return ok ? (wlacz ? 'Włączono automatyczne nadanie.' : 'Wyłączono automatyczne nadanie.') : 'Wybierz aktywną regułę oraz stanowisko.'
}

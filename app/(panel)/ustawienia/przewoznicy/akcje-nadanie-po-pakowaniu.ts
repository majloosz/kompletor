'use server'

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/lib/panel/kontekst'
import { ustawNadaniePoPakowaniu } from '@/lib/wysylka/nadanie-po-pakowaniu'

export async function ustawNadaniePoPakowaniuAkcja(_stan: string | null, form: FormData) {
  const ctx = await requirePermission('ustawienia')
  const akcja = form.get('akcja')
  if (akcja !== 'wlacz' && akcja !== 'wylacz') return 'Wybierz działanie dla automatycznego nadania.'
  const wlacz = akcja === 'wlacz'
  const ok = await ustawNadaniePoPakowaniu(ctx.db, { ruleId: String(form.get('regula') ?? ''), stationId: String(form.get('stanowisko') ?? '') }, wlacz, ctx.user.id)
  revalidatePath('/ustawienia/przewoznicy')
  return ok ? (wlacz ? 'Włączono automatyczne nadanie.' : 'Wyłączono automatyczne nadanie.') : 'Wybierz aktywną regułę oraz stanowisko.'
}

'use server'

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/lib/panel/kontekst'
import { zapiszKorekteEtykiety } from '@/lib/wysylka/korekta-etykiety-dane'

export async function korektaGabarytuAkcja(orderId: string, shipmentId: string, _stan: string | null, form: FormData): Promise<string | null> {
  const ctx = await requirePermission('pakowanie.stanowisko')
  const zakoncz = form.get('zakoncz')
  const profilId = form.get('profilId')
  const wybor = zakoncz === 'dotychczasowa' || zakoncz === 'nowa'
    ? { zakoncz: zakoncz as 'dotychczasowa' | 'nowa' }
    : typeof profilId === 'string' && /^[a-z0-9_]{1,32}$/.test(profilId) ? { profilId } : null
  if (!wybor) return 'Wybierz profil nowego kartonu.'
  const powod = await zapiszKorekteEtykiety(ctx.db, orderId, shipmentId, wybor, `user:${ctx.user.id}`)
  if (!powod) {
    revalidatePath(`/zamowienia/${orderId}`)
    revalidatePath('/zamowienia')
  }
  return powod
}

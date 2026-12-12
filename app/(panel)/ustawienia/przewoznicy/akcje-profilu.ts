'use server'

import { revalidatePath } from 'next/cache'
import { randomUUID } from 'node:crypto'
import { requirePermission } from '@/lib/panel/kontekst'
import { LIMIT_PROFILI_PACZEK, odczytajProfile } from '@/lib/wysylka/profil-paczki'
import { zapiszProfilePaczek } from '@/lib/wysylka/profile-paczki-baza'

type StanProfilu = { komunikat: string }

export async function zapiszProfil(_stan: StanProfilu, form: FormData): Promise<StanProfilu> {
  const ctx = await requirePermission('ustawienia')
  const istniejacy = form.get('id')
  const id = istniejacy || randomUUID().replaceAll('-', '')
  const fields = ['lengthCm', 'widthCm', 'heightCm', 'weightG'] as const
  const numbers = Object.fromEntries(fields.map((key) => [key, Number(form.get(key))]))
  const [profil] = odczytajProfile([{ id, nazwa: form.get('nazwa'), operator: form.get('operator') || undefined, ukryty: form.has('ukryty'), wagaGabarytowa: !String(form.get('weightG') ?? '').trim(), ...numbers }])
  if (!profil) return { komunikat: 'Podaj nazwę, operatora, dodatnie wymiary i wagę paczki.' }
  const zapisano = await zapiszProfilePaczek(ctx.db, (aktualne) => {
    if (!istniejacy) return aktualne.length < LIMIT_PROFILI_PACZEK ? [...aktualne, profil] : null
    if (!aktualne.some((p) => p.id === profil.id)) return null
    return aktualne.map((p) => p.id === profil.id ? profil : p)
  }, ctx.user.id)
  if (!zapisano) return { komunikat: istniejacy ? 'Profil już nie istnieje.' : `Możesz zapisać maksymalnie ${LIMIT_PROFILI_PACZEK} profili.` }
  revalidatePath('/ustawienia/przewoznicy')
  return { komunikat: 'Zapisano profil paczki.' }
}

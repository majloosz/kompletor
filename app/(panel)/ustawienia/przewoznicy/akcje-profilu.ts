'use server'

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/lib/panel/kontekst'
import { odczytajProfile } from '@/lib/wysylka/profil-paczki'
import { profilePaczki, zapiszProfilePaczek } from '@/lib/wysylka/profile-paczki-baza'

type StanProfilu = { komunikat?: string }
type WynikProfilu = { komunikat: string }

export async function zapiszProfil(_stan: StanProfilu, form: FormData): Promise<WynikProfilu> {
  const ctx = await requirePermission('ustawienia')
  const fields = ['lengthCm', 'widthCm', 'heightCm', 'weightG'] as const
  const numbers = Object.fromEntries(fields.map((key) => [key, Number(form.get(key))]))
  const [profil] = odczytajProfile([{ id: 'mala', nazwa: `${numbers.lengthCm}×${numbers.widthCm}×${numbers.heightCm} cm`, ...numbers }])
  if (!profil) return { komunikat: 'Podaj dodatnie wymiary oraz wagę paczki.' }
  const pozostale = (await profilePaczki(ctx.db)).filter((p) => p.id !== profil.id)
  await zapiszProfilePaczek(ctx.db, [...pozostale, profil], ctx.user.id)
  revalidatePath('/ustawienia/przewoznicy')
  return { komunikat: 'Zapisano profil paczki.' }
}

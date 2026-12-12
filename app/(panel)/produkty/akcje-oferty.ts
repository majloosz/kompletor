'use server'
// Produkty → zaznaczenie na liście → „Przygotuj oferty” (3b-2): zlecenie zadania w tle, które liczy podgląd
// oferty każdego zaznaczonego produktu na każdym koncie Allegro, Empiku i sklepu (bez wystawiania), i przejście do
// raportu przebiegu. Uprawnienie jak „Wystaw” na ekranie Publikacja (`produkty.dodawanie`).
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { OFERTY_RAPORTY, PrzygotowanieError, zlecPrzygotowanieOfert } from '@/lib/oferty/masowo'
import { ponowSprawdzeniePublikacji, zlecPublikacje } from '@/lib/oferty/publikacja-masowa'
import { requirePermission } from '@/lib/panel/kontekst'

export async function przygotujOfertyZaznaczonych(form: FormData): Promise<void> {
  const ctx = await requirePermission('produkty.dodawanie')
  let id: string
  try {
    id = await zlecPrzygotowanieOfert(ctx.db, form.getAll('zaznaczone'), ctx.user.id)
  } catch (e) {
    const blad = e instanceof PrzygotowanieError ? e.message : 'Nie udało się zlecić przygotowania ofert, spróbuj ponownie za chwilę.'
    if (!(e instanceof PrzygotowanieError)) console.error(`[oferty-masowo] zlecenie: ${e instanceof Error ? e.name : 'błąd'}`)
    redirect(`/produkty?${new URLSearchParams({ blad })}`)
  }
  revalidatePath(OFERTY_RAPORTY)
  redirect(`${OFERTY_RAPORTY}/${id}`)
}

export async function publikujGotoweOferty(przebieg: string, form: FormData) {
  const ctx = await requirePermission('produkty.dodawanie')
  if (!/^[a-z0-9_-]{1,64}$/i.test(przebieg)) redirect(OFERTY_RAPORTY)
  const sciezka = `${OFERTY_RAPORTY}/${przebieg}`
  try {
    await zlecPublikacje(ctx.db, przebieg, form.getAll('oferty').map(String), ctx.user.id)
  } catch (e) {
    const blad = e instanceof PrzygotowanieError ? e.message : 'Nie udało się zlecić publikacji.'
    redirect(`${sciezka}?${new URLSearchParams({ blad })}`)
  }
  revalidatePath(sciezka)
  redirect(sciezka)
}

export async function ponowWeryfikacjeOfert(przebieg: string) {
  const ctx = await requirePermission('produkty.dodawanie')
  if (!/^[a-z0-9_-]{1,64}$/i.test(przebieg)) redirect(OFERTY_RAPORTY)
  await ponowSprawdzeniePublikacji(ctx.db, przebieg)
  revalidatePath(`${OFERTY_RAPORTY}/${przebieg}`)
}

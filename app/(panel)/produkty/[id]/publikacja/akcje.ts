'use server'
// Karta produktu → „Publikacja”: podgląd oferty na koncie kanału i „Wystaw”. Podgląd czyta kanał tylko
// przez publiczny odczyt adaptera (GET z listy ścieżek); „Wystaw” wysyła tylko przy włączonym przełączniku konta
// „Wystawianie ofert” (Ustawienia → Sprzedaż i kanały → Kanały sprzedaży → konto → „Zapis do sklepu”).
// Komunikaty błędów: tylko nasze teksty (treść wyjątku mogłaby nieść dane z kanału). Ręczny wybór kategorii i parametrów
// (3b-2b) przychodzi z przeglądarki i przechodzi przez `wyborRecznyZWejscia`; „Wystaw” liczy podgląd z tym samym wyborem.
import { revalidatePath } from 'next/cache'
import { defaultRegistry } from '@/lib/adaptery/domyslne'
import { kontekstPublikacji, wystawNaKoncie, type ZaleznosciPublikacji } from '@/lib/oferty/publikacja-serwer'
import { kafelZPodgladu, type KafelPublikacji, type WyborReczny, wyborRecznyZWejscia } from '@/lib/oferty/publikacja'
import { EdycjaOfertyError, podgladEdycjiAllegro, sprawdzEdycjeAllegro, zapiszEdycjeAllegro } from '@/lib/oferty/edycja-allegro'
import { zapiszWyborAllegro } from '@/lib/oferty/wybor-allegro'
import { appModeOf } from '@/lib/organizacje'
import { requirePermission, requireSession } from '@/lib/panel/kontekst'

const registry = defaultRegistry()
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const KLUCZ_RE = /^[A-Za-z0-9_:./-]{1,140}$/

const zaleznosci = (): ZaleznosciPublikacji => ({ registry, src: { env: process.env, envFallback: appModeOf(process.env) === 'self-host' } })

export type WynikPodgladu = { ok: true; kafel: KafelPublikacji; wybor: WyborReczny } | { ok: false; blad: string }

export async function przygotujPodgladPublikacji(productId: string, klucz: string, reczne?: unknown): Promise<WynikPodgladu> {
  const ctx = await requireSession()
  if (!ID_RE.test(productId) || !KLUCZ_RE.test(klucz)) return { ok: false, blad: 'Zły adres produktu albo konta.' }
  try {
    const k = await kontekstPublikacji(ctx.db, productId, klucz, zaleznosci(), undefined, reczne === undefined ? undefined : wyborRecznyZWejscia(reczne))
    return k
      ? { ok: true, kafel: kafelZPodgladu(k.konto, k.podglad, k.wybor), wybor: k.wybor ?? wyborRecznyZWejscia(null) }
      : { ok: false, blad: 'Nie ma takiego produktu albo konta.' }
  } catch (e) {
    console.error(`[publikacja] podgląd ${klucz}: ${e instanceof Error ? e.name : 'błąd'}`)
    return { ok: false, blad: 'Nie udało się przygotować podglądu, spróbuj ponownie za chwilę.' }
  }
}

export type WynikWystawieniaEkranu = { ok: boolean; komunikat: string }

export async function wystawOferte(productId: string, klucz: string, reczne?: unknown): Promise<WynikWystawieniaEkranu> {
  const ctx = await requirePermission('produkty.dodawanie')
  if (!ID_RE.test(productId) || !KLUCZ_RE.test(klucz)) return { ok: false, komunikat: 'Zły adres produktu albo konta.' }
  try {
    const w = await wystawNaKoncie(ctx.db, productId, klucz, zaleznosci(), ctx.user.id, wyborRecznyZWejscia(reczne))
    revalidatePath(`/produkty/${productId}/publikacja`)
    return { ok: w.kind === 'OK', komunikat: w.komunikat }
  } catch (e) {
    console.error(`[publikacja] wystawienie ${klucz}: ${e instanceof Error ? e.name : 'błąd'}`)
    return { ok: false, komunikat: 'Nie udało się wystawić: sprawdź w kanale, czy oferta nie powstała, zanim spróbujesz ponownie.' }
  }
}

export async function zapiszKategorieIParametry(productId: string, klucz: string, reczne: unknown): Promise<WynikWystawieniaEkranu> {
  const ctx = await requirePermission('produkty.dodawanie')
  if (!ID_RE.test(productId) || !KLUCZ_RE.test(klucz) || !await zapiszWyborAllegro(ctx.db, productId, klucz, reczne))
    return { ok: false, komunikat: 'Nie ma takiego produktu albo konta Allegro.' }
  return { ok: true, komunikat: 'Zapisano wybór kategorii i parametrów dla tego konta.' }
}

const bladEdycji = (e: unknown) => e instanceof EdycjaOfertyError ? e.message : 'Nie udało się potwierdzić aktualnych danych oferty w Allegro.'

export async function pobierzRozniceOferty(productId: string, klucz: string, id: string) {
  const ctx = await requirePermission('produkty.dodawanie')
  try { return { ok: true as const, ...await podgladEdycjiAllegro(ctx.db, productId, klucz, id, zaleznosci()) } }
  catch (e) { return { ok: false as const, komunikat: bladEdycji(e) } }
}

export async function zastosujZmianyOferty(productId: string, klucz: string, id: string, potwierdzenie: string): Promise<WynikWystawieniaEkranu & { operacja?: string }> {
  const ctx = await requirePermission('produkty.dodawanie')
  try { return await zapiszEdycjeAllegro(ctx.db, productId, klucz, id, potwierdzenie, zaleznosci()) }
  catch (e) { return { ok: false, komunikat: bladEdycji(e) } }
}

export async function sprawdzZmianyOferty(productId: string, klucz: string, id: string, operacja: string): Promise<WynikWystawieniaEkranu> {
  const ctx = await requirePermission('produkty.dodawanie')
  try { return await sprawdzEdycjeAllegro(ctx.db, productId, klucz, id, operacja, zaleznosci()) }
  catch (e) { return { ok: false, komunikat: bladEdycji(e) } }
}

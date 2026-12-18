'use server'
// Ustawienia → Przewoźnicy (jednym zapisem): godziny odbioru wszystkich przewoźników i reguły
// „sposób dostawy → przewoźnik → moduł wysyłki”. Tylko z uprawnieniem ustawień firmy. Najpierw walidacja całego
// formularza (błąd przy polu), potem zapis: odbiory tylko zmienione, reguły całą listą (lib/wysylka/reguly.ts).
import { revalidatePath } from 'next/cache'
import { defaultRegistry } from '@/lib/adaptery/domyslne'
import { formatHm, parseHm, PICKUP_CARRIERS, type PickupScheduleT } from '@/lib/pakowanie/harmonogram'
import { pickupSettings, saveCarrierPickup } from '@/lib/pakowanie/dane'
import { requirePermission } from '@/lib/panel/kontekst'
import { wzorzecZPola } from '@/lib/panel/slowa'
import { kontaPrzewoznikow } from '@/lib/wysylka/konta'
import { opisPrzeniesienia, regulyPrzewoznikow, RegulyError, zapiszRegulyPrzewoznikow, type RegulaPanelu } from '@/lib/wysylka/reguly'
import { poleFormularza as str } from '@/lib/pomocniki/json'

const registry = defaultRegistry()

export interface StanPrzewoznikow {
  ok?: boolean
  komunikat?: string
  /** id pola z błędem (`odbior-DPD-od`, `regula-2-slowa`) */
  pole?: string
  /** reguły po zapisie (nowe dostają id) */
  reguly?: RegulaPanelu[]
  /** Harmonogramy odczytane z bazy po zapisie. */
  odbiory?: PickupScheduleT[]
  /** reguły przeniesione na inne konto (stały baner nad formularzem, nie tylko toast) */
  przeniesienie?: string[]
}


export async function zapiszPrzewoznikow(_prev: StanPrzewoznikow, form: FormData): Promise<StanPrzewoznikow> {
  const ctx = await requirePermission('ustawienia')
  try {
    // 1. odbiory: walidacja wszystkich
    const teraz = await pickupSettings(ctx.db)
    const odbiory: PickupScheduleT[] = []
    for (const carrier of PICKUP_CARRIERS) {
      if (form.get(`odbior-${carrier}-jest`) !== 'tak') continue
      const od = parseHm(str(form, `odbior-${carrier}-od`))
      const wys = parseHm(str(form, `odbior-${carrier}-wyslemy`))
      if (od === null) return { ok: false, komunikat: 'Godzina odbioru w formacie GG:MM, np. 13:00', pole: `odbior-${carrier}-od` }
      if (wys === null) return { ok: false, komunikat: 'Godzina w formacie GG:MM, np. 12:00', pole: `odbior-${carrier}-wyslemy` }
      if (wys > od) return { ok: false, komunikat: '„Wyślemy dziś do” nie może być później niż odbiór', pole: `odbior-${carrier}-wyslemy` }
      const weekdays = [...new Set(form.getAll(`odbior-${carrier}-dni`).map(Number))].sort((a, b) => a - b)
      if (weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) return { ok: false, komunikat: 'Dni tygodnia tylko 1–7', pole: `odbior-${carrier}-dni` }
      const s = { carrier, weekdays, pickupMinute: od, promiseUntilMinute: wys, active: form.get(`odbior-${carrier}-aktywny`) === 'tak', example: false }
      if (s.active && !s.weekdays.length) return { ok: false, komunikat: 'Aktywny odbiór musi mieć co najmniej jeden dzień', pole: `odbior-${carrier}-dni` }
      const cur = teraz.find((t) => t.carrier === carrier)
      const zmiana = !cur || cur.active !== s.active || formatHm(cur.pickupMinute) !== formatHm(od) || formatHm(cur.promiseUntilMinute) !== formatHm(wys) || [...cur.weekdays].sort().join() !== [...s.weekdays].sort().join()
      if (zmiana) odbiory.push(s)
    }
    // 2. reguły: wiersze w kolejności z formularza
    const ids = form.getAll('regula-id').map(String)
    const kanaly = form.getAll('regula-kanal').map(String)
    const tryby = form.getAll('regula-tryb').map(String)
    const slowa = form.getAll('regula-slowa').map(String)
    const przewoznicy = form.getAll('regula-przewoznik').map(String)
    const moduly = form.getAll('regula-modul').map(String)
    const konta = form.getAll('regula-konto').map(String)
    const wiersze = ids.map((id, i) => ({ id: id || null, channel: kanaly[i] ?? '', pattern: wzorzecZPola(tryby[i] ?? 'slowa', slowa[i] ?? ''), carrier: przewoznicy[i] ?? '', adapterKey: moduly[i] ?? '', konto: konta[i] ?? '' }))
    // Reguły i odbiory zapisujemy w jednej transakcji, po walidacji całego formularza.
    const { zmienione, przeniesione } = await zapiszRegulyPrzewoznikow(ctx.db, registry, wiersze, ctx.user.id, {
      usunZKonfiguracja: form.getAll('regula-usun-potwierdzone').map(String),
      zapiszOdbiory: odbiory.length ? async (tx) => {
        for (const s of odbiory) {
          try {
            await saveCarrierPickup(ctx.db, s, ctx.user.id, tx)
          } catch (e) {
            throw new RegulyError(e instanceof Error && e.constructor === Error ? e.message : 'Nie udało się zapisać odbioru — spróbuj ponownie', `odbior-${s.carrier}-od`)
          }
        }
      } : undefined,
    })
    revalidatePath('/ustawienia/przewoznicy')
    revalidatePath('/pakowanie')
    const co = [odbiory.length ? `odbiory (${odbiory.length})` : null, zmienione ? 'reguły przewoźników' : null].filter(Boolean).join(' i ')
    // reguła przeniesiona na inne konto (także na moduł innego przewoźnika) bierze
    // ustawienia nowego konta i ma wyłączone nadawanie
    // co przeszło z poprzedniego konta i czego nowe nie ma, w stałym banerze (toast znika po chwili)
    let przeniesienie: string[] | undefined
    if (przeniesione.length) {
      const konta = await kontaPrzewoznikow(ctx.db, registry)
      const nazwa = (p: (typeof przeniesione)[number]) => konta.find((k) => k.sufiks === p.konto && (!p.adapterKey || k.moduly.includes(p.adapterKey)))?.nazwa ?? (p.konto ? `konto ${p.konto}` : 'konto główne')
      przeniesienie = przeniesione.map((p) => opisPrzeniesienia(p, nazwa(p)))
    }
    const przypomnienie = przeniesienie ? ' Nadawanie przeniesionych reguł jest wyłączone: szczegóły nad formularzem.' : ''
    return { ok: true, komunikat: (co ? `Zapisano: ${co}.` : 'Nic się nie zmieniło.') + przypomnienie, reguly: await regulyPrzewoznikow(ctx.db, registry), odbiory: await pickupSettings(ctx.db), ...(przeniesienie ? { przeniesienie } : {}) }
  } catch (e) {
    if (e instanceof RegulyError) return { ok: false, komunikat: e.message, pole: e.pole }
    // komunikaty walidacji (zwykły Error) pokazujemy; błąd bazy — bez szczegółów
    return { ok: false, komunikat: e instanceof Error && e.constructor === Error ? e.message : 'Nie udało się zapisać — spróbuj ponownie' }
  }
}

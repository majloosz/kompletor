import { WALUTY_REGUL_ALLEGRO } from './reguly-allegro'

export function limitDarmowegoUbezpieczenia(limity: unknown, usluga: string | null | undefined, waluta: string | null | undefined): number | null {
  if (!usluga || !WALUTY_REGUL_ALLEGRO.some((w) => w === waluta) || typeof limity !== 'string') return null
  const wpisy = [...limity.matchAll(/(?:^|,)\s*([^:]+):([A-Z]{3}):([^,]*)/g)]
  const pasujace = wpisy.filter((wpis) => wpis[1]?.trim() === usluga && wpis[2] === waluta)
  const limit = pasujace.length === 1 ? pasujace[0]?.[3]?.trim() : undefined
  return limit && /^\d+(\.\d{1,2})?$/.test(limit) && Number.isFinite(Number(limit)) ? Number(limit) : null
}

export function darmoweUbezpieczenie(
  { wartoscZamowienia, waluta }: { wartoscZamowienia?: number; waluta?: string | null },
  limity: unknown,
  usluga: string | null | undefined,
): number | null {
  if (!wartoscZamowienia || wartoscZamowienia <= 0 || !Number.isFinite(wartoscZamowienia)) return null
  const limit = limitDarmowegoUbezpieczenia(limity, usluga, waluta)
  return limit !== null && wartoscZamowienia <= limit ? wartoscZamowienia : null
}

/** DPD ma w cenie przesyłki ubezpieczenie do 1000 zł; powyżej to płatna usługa, której bez wyraźnej konfiguracji nie dokładamy. */
export const LIMIT_UBEZPIECZENIA_DPD_PLN = 1000

/** Usługa DPD (kod kuriera Base Courier `dpd`, także warianty `dpd_…`). */
export function czyUslugaDpd(usluga: string | null | undefined): boolean {
  return usluga === 'dpd' || !!usluga?.startsWith('dpd_')
}

const dodatnia = (v: number | null | undefined): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

/**
 * Górna granica ubezpieczenia DPD w PLN (decyzja Miłosza 2026-12-20: limit obejmuje całe DPD, także warianty `dpd_…`).
 * Kolejność: poprawny wpis dokładnego kodu usługi (np. `dpd_classic:PLN:…`, jak dotąd), potem wpis `dpd:PLN:…`, potem
 * domyślne 1000 zł. Wpis nieczytelny, zdublowany albo w innej walucie jest pomijany (jak dotąd).
 */
function limitUbezpieczeniaDpd(limity: unknown, usluga: string | null | undefined): number {
  return limitDarmowegoUbezpieczenia(limity, usluga, 'PLN') ?? limitDarmowegoUbezpieczenia(limity, 'dpd', 'PLN') ?? LIMIT_UBEZPIECZENIA_DPD_PLN
}

/**
 * Ubezpieczenie do wartości towaru (decyzja Miłosza 2026-12-18). Kwota = wartość zamówienia z requestu, przy pobraniu co
 * najmniej kwota pobrania. Tylko PLN: inna waluta albo brak wartości i pobrania = null (bez ubezpieczenia, bez zgadywania).
 * DPD (także warianty `dpd_…`): najwyżej limit z `limitUbezpieczeniaDpd`, domyślnie 1000 zł w cenie przesyłki, także przy
 * pobraniu ponad 1000 zł (decyzja 2026-12-20).
 * Pozostałe usługi: pełna kwota, także powyżej darmowego limitu (limit z `bezplatneUbezpieczenie` mówi tylko, ile jest w cenie).
 * Wynik 0 zł (np. wpis `dpd:PLN:0`) = null: bez ubezpieczenia, pole nie idzie do przewoźnika (decyzja 2026-12-20).
 */
export function ubezpieczenieDoWartosci(
  { wartoscZamowienia, waluta, pobranie }: { wartoscZamowienia?: number; waluta?: string | null; pobranie?: number | null },
  limity: unknown,
  usluga: string | null | undefined,
): number | null {
  if (waluta !== 'PLN') return null
  const kwota = Math.max(dodatnia(wartoscZamowienia), dodatnia(pobranie))
  if (!(kwota > 0)) return null
  const zaokraglij = (x: number) => Math.round(x * 100) / 100
  const wynik = czyUslugaDpd(usluga) ? zaokraglij(Math.min(kwota, limitUbezpieczeniaDpd(limity, usluga))) : zaokraglij(kwota)
  return wynik > 0 ? wynik : null
}

// Tekst odliczania przy zamówieniu w kolejce pakowania („do odbioru 1 godz. 5 min”, „po czasie 12 min”).
// Czysta funkcja dla komponentu Odliczanie (app/(panel)/pakowanie/odliczanie.tsx); testy w odliczanie.test.ts.
import { minutesUntil } from './harmonogram'

/** `doOdbioru`: liczy do godziny odbioru kuriera; inaczej do chwili nadania Allegro. */
export function opisOdliczania(doMs: number, terazMs: number, doOdbioru: boolean): string {
  const pozostalo = minutesUntil(new Date(doMs), new Date(terazMs))
  const minuty = Math.abs(pozostalo)
  const czas = minuty < 60 ? `${minuty} min` : `${Math.floor(minuty / 60)} godz. ${minuty % 60} min`
  const opis = pozostalo < 0 ? 'po czasie' : doOdbioru ? 'do odbioru' : 'do nadania'
  return `${opis} ${czas}`
}

export function rodzajInpostAllegro(metoda: string | null | undefined): 'locker' | 'mini' | 'courier' | 'international' | 'unknown' | null {
  if (!metoda || !/\binpost\b/i.test(metoda)) return null
  const pelnaNazwa = metoda.trim().replace(/\s+/g, ' ')
  // InPost odbiera paczkę od nadawcy, a etykietę wystawia Wysyłam z Allegro.
  if (/^Allegro International Automaty Paczkowe Czechy, InPost$/i.test(pelnaNazwa)) return 'international'
  const nazwa = pelnaNazwa.replace(/^allegro /i, '').replace(/ (?:za pobraniem|pobranie|\(pobranie\))$/i, '')
  if (/^(?:paczkomaty?|automat|locker) inpost$/i.test(nazwa)) return 'locker'
  if (/^mini\s?kurier(?:\s?24 inpost| inpost 24)$/i.test(nazwa)) return 'mini'
  if (/^kurier(?:\s?24)? inpost$/i.test(nazwa)) return 'courier'
  return 'unknown'
}

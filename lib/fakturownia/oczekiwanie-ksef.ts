export const CZEKA_NA_KSEF = 'Fakturownia potwierdziła sprzedaż i WZ. Dokument czeka na numer KSeF.'
export const BLAD_KSEF = 'Sprawdź status wysyłki do KSeF na istniejącym dokumencie w Fakturowni.'

export function stanKsefFakturowni(status: unknown, numer: unknown): 'OK' | 'CZEKA_KSEF' | 'BLAD_KSEF' {
  if (status === 'ok' && numer) return 'OK'
  if (status === 'processing' || status === 'pending' || status === 'offline' || status === 'ok') return 'CZEKA_KSEF'
  return 'BLAD_KSEF'
}

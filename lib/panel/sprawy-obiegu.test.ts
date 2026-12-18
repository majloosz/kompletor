import { describe, expect, it } from 'vitest'
import { BLAD_KSEF, CZEKA_NA_KSEF, stanKsefFakturowni } from '../fakturownia/oczekiwanie-ksef'
import { sprawaDokumentu, sprawaDruku, sprawaPrzesylki, sprawaRezerwacji, ZWYKLE_OCZEKIWANIE_ALLEGRO, type DrukSprawy, type PrzesylkaSprawy } from './sprawy-obiegu'

const od = new Date('2026-12-10T09:00:00Z')
const now = new Date('2026-12-10T09:20:00Z')
const d = {
  createdAt: od, state: 'OCZEKUJE_NA_WZ' as const, completedAt: null, deliveryError: null,
  releaseStartedAt: od, saleStartedAt: od, wzStartedAt: null, pdfSavedAt: null, reviewReason: null, allegroStartedAt: null, allegroDocumentId: null,
}
const paczka: PrzesylkaSprawy = {
  id: 'przesylka', carrier: 'ALLEGRO', state: 'UTWORZONA', createdAt: od, trackingNumber: 'test-1', labelFetchedAt: od,
  packageNo: 1, extraNo: 0, labelError: null,
}
const zlecenie: DrukSprawy = { createdAt: od, reportedAt: od, expiresAt: now, stationId: 'stacja', station: { name: 'Pakowanie' }, role: 'TERM', status: 'BLAD' }

describe('sprawy obiegu wysyłki', () => {
  it('pokazuje osobno brak SKU i brak RES, a po potwierdzeniu RES zamyka jego sprawę', () => {
    expect(sprawaRezerwacji({ stan: 'BLAD', docId: null, lastError: 'Brak SKU A12', createdAt: od }, od, now)?.rodzaj).toBe('sku')
    expect(sprawaRezerwacji(undefined, od, now)?.rodzaj).toBe('res')
    expect(sprawaRezerwacji(undefined, od, od)).toBeNull()
    expect(sprawaRezerwacji({ stan: 'AKTYWNA', docId: 'res', lastError: null, createdAt: od }, od, now)).toBeNull()
  })

  it('pokazuje kolejno brak sprzedaży, brak PDF i odrzucenie w Allegro', () => {
    expect(sprawaDokumentu(d, 'ALLEGRO', now)).toMatchObject({ rodzaj: 'sprzedaz', od })
    const sprzedaz = { ...d, state: 'UZGODNIONY' as const }
    expect(sprawaDokumentu(sprzedaz, 'ALLEGRO', now)?.rodzaj).toBe('pdf')
    const pdf = { ...sprzedaz, pdfSavedAt: od }
    const odrzucenie = sprawaDokumentu({ ...pdf, deliveryError: 'Allegro odrzuciło PDF faktury.' }, 'ALLEGRO', now)
    expect(odrzucenie).toMatchObject({ rodzaj: 'allegro', powod: 'Allegro odrzuciło dokument sprzedaży.' })
    expect(sprawaDokumentu({ ...pdf, allegroDocumentId: 'test', completedAt: now }, 'ALLEGRO', now)).toBeNull()
  })

  it('błąd dokumentu albo przeniesienia PDF zostaje sprawą (Błąd) od razu, bez czekania na próg przebiegu', () => {
    const swiezy = { ...d, createdAt: now, releaseStartedAt: now, saleStartedAt: now }
    const powod = 'Sprawdź dokument, WZ, dostęp do PDF i połączenie z operatorem.'
    expect(sprawaDokumentu({ ...swiezy, deliveryError: powod }, 'WOO', now)?.rodzaj).toBe('sprzedaz')
    expect(sprawaDokumentu({ ...swiezy, state: 'UZGODNIONY', deliveryError: powod }, 'WOO', now)?.rodzaj).toBe('pdf')
    expect(sprawaDokumentu({ ...swiezy, state: 'UZGODNIONY', pdfSavedAt: now, deliveryError: 'Allegro odrzuciło dokument (HTTP 422).' }, 'ALLEGRO', now)?.rodzaj).toBe('allegro')
    // Woo: PDF zapisany i dokument zamknięty = brak sprawy (zamówienie w „Wysłane”)
    expect(sprawaDokumentu({ ...swiezy, state: 'UZGODNIONY', pdfSavedAt: now, completedAt: now }, 'WOO', now)).toBeNull()
  })

  it('odróżnia zwykłe oczekiwanie na KSeF od błędu wysyłki i oczekiwania na sprawdzenie pliku', () => {
    expect(stanKsefFakturowni('processing', null)).toBe('CZEKA_KSEF')
    expect(stanKsefFakturowni('offline', null)).toBe('CZEKA_KSEF')
    expect(stanKsefFakturowni('send_error', null)).toBe('BLAD_KSEF')
    expect(stanKsefFakturowni('not_connected', null)).toBe('BLAD_KSEF')
    expect(stanKsefFakturowni('ok', 'numer-testowy')).toBe('OK')
    expect(sprawaDokumentu({ ...d, deliveryError: BLAD_KSEF }, 'WOO', now)?.rodzaj).toBe('ksef')
    expect(sprawaDokumentu({ ...d, deliveryError: CZEKA_NA_KSEF }, 'WOO', now)).toBeNull()
    expect(sprawaDokumentu({ ...d, deliveryError: ZWYKLE_OCZEKIWANIE_ALLEGRO }, 'ALLEGRO', now)).toBeNull()
  })

  it('pokazuje nieznany wynik nadania i opóźnioną etykietę jako problem przesyłki', () => {
    expect(sprawaPrzesylki({ ...paczka, state: 'NIEJEDNOZNACZNA' }, now)?.powod).toContain('Brak potwierdzenia')
    expect(sprawaPrzesylki({ ...paczka, labelFetchedAt: null }, now)?.powod).toContain('czeka na etykietę')
    expect(sprawaPrzesylki(paczka, now)).toBeNull()
  })

  it('wiąże awarię z drukarką, a potwierdzony wydruk usuwa wyłącznie sprawę drukowania', () => {
    const pierwsza = sprawaDruku(paczka, zlecenie, undefined, now)
    const druga = sprawaDruku({ ...paczka, id: 'druga', packageNo: 2 }, zlecenie, undefined, now)
    expect(pierwsza?.drukarka?.klucz).toBe(druga?.drukarka?.klucz)
    expect(pierwsza?.drukarka?.paczka).not.toBe(druga?.drukarka?.paczka)
    expect(sprawaDruku(paczka, { ...zlecenie, status: 'OK' }, od, now)).toBeNull()
    expect(sprawaDruku(paczka, { ...zlecenie, status: 'OCZEKUJE' }, undefined, now)?.powod).toContain('wygasło')
    expect(sprawaDruku(paczka, undefined, od, now)?.powod).toContain('Brak automatycznego')
    expect(sprawaDruku(paczka, undefined, undefined, now)).toBeNull()
    expect(sprawaDokumentu(d, 'ALLEGRO', now)?.rodzaj).toBe('sprzedaz')
  })
})

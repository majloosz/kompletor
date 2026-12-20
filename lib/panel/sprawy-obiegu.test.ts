import { describe, expect, it } from 'vitest'
import { BLAD_KSEF, CZEKA_NA_KSEF, stanKsefFakturowni } from '../fakturownia/oczekiwanie-ksef'
import { stanDrukuEtykiety } from '../wysylka/stan-druku-etykiety'
import { POWOD_WSTRZYMANIA_ODLOZONEJ } from '../wysylka/druk-paczki'
import { CZAS_NA_PRZEBIEG_MS, POWOD_NIEPOWIAZANEJ_POZYCJI, skuZnaneWFakturowni, sprawaDokumentu, sprawaDruku, sprawaPrzesylki, sprawaRezerwacji, sprawaSku, ZWYKLE_OCZEKIWANIE_ALLEGRO, type DrukSprawy, type PrzesylkaSprawy } from './sprawy-obiegu'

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

  describe('sprawa SKU z niepowiązanej pozycji (decyzja 4b z 19.12.2026)', () => {
    const potem = new Date(od.getTime() + 60_000)
    const linia = { qty: 1, qtyRejected: 0, updatedAt: od }
    const res = { stan: 'AKTYWNA' as const, docId: '501', lastError: null, updatedAt: od }

    it('SKU nieznane nigdzie: sprawa jest (bez RES, RES bez potwierdzenia, z błędem albo spoza obiegu ZK)', () => {
      const sprawa = { rodzaj: 'sku', powod: POWOD_NIEPOWIAZANEJ_POZYCJI, etap: 'Przyjęte zamówienie', od }
      expect(sprawaSku([linia], undefined, undefined, false, od)).toEqual(sprawa)
      expect(sprawaSku([linia], { ...res, stan: 'TWORZENIE', docId: null }, undefined, false, od)).toEqual(sprawa)
      expect(sprawaSku([linia], { ...res, stan: 'BLAD', docId: null, lastError: 'SKU X nie ma jednoznacznego towaru' }, undefined, false, od)).toEqual(sprawa)
      expect(sprawaSku([linia], { ...res, lastError: 'Wstrzymano dokument' }, '501', false, od)).toEqual(sprawa)
      // RES spoza obiegu ZK (bez zapisu `fakturowniaZk`) pomija pozycje bez produktu: nie jest dowodem
      expect(sprawaSku([linia], res, undefined, false, od)).toEqual(sprawa)
      // zapis potwierdzenia innego RES
      expect(sprawaSku([linia], res, '777', false, od)).toEqual(sprawa)
    })

    it('SKU znane w Fakturowni (potwierdzona RES obiegu ZK): bez sprawy', () => {
      expect(skuZnaneWFakturowni([linia], res, '501', false)).toBe(true)
      expect(sprawaSku([linia], res, '501', false, od)).toBeNull()
      // po sprzedaży RES jest zwalniana: dokument sprzedaży też mapuje SKU w Fakturowni
      expect(sprawaSku([linia], { ...res, stan: 'ZWOLNIONA', updatedAt: potem }, '501', true, od)).toBeNull()
      expect(sprawaSku([linia], { ...res, stan: 'ZWALNIANIE' }, '501', true, od)).toBeNull()
    })

    it('zwolniona RES bez dokumentu sprzedaży albo pozycja zmieniona po RES: sprawa wraca', () => {
      expect(sprawaSku([linia], { ...res, stan: 'ZWOLNIONA' }, '501', false, od)?.rodzaj).toBe('sku')
      // np. nowe SKU dopisane w kanale po potwierdzeniu RES — Fakturownia mogła go nie sprawdzić
      expect(sprawaSku([linia, { ...linia, updatedAt: potem }], res, '501', false, od)?.rodzaj).toBe('sku')
    })

    it('pozycja w całości odrzucona albo brak niepowiązanych pozycji: bez sprawy', () => {
      expect(sprawaSku([{ ...linia, qtyRejected: 1 }], undefined, undefined, false, od)).toBeNull()
      expect(sprawaSku([], undefined, undefined, false, od)).toBeNull()
      // odrzucona pozycja zmieniona po RES nie przywraca sprawy, gdy pozostałe są znane
      expect(sprawaSku([linia, { qty: 1, qtyRejected: 1, updatedAt: potem }], res, '501', false, od)).toBeNull()
    })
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

// 1.5: przyczyna, czas oczekiwania (`od`) i ostatni potwierdzony etap każdej sprawy
describe('sprawy obiegu: przyczyna, czas oczekiwania i ostatni potwierdzony etap', () => {
  const swiezo = new Date(od.getTime() + 60_000)

  it('RES: błąd zapisu bez SKU od razu, zwykły brak dopiero po czasie na przebieg; etap według numeru RES', () => {
    const blad = sprawaRezerwacji({ stan: 'BLAD', docId: null, lastError: 'Fakturownia nie odpowiedziała', createdAt: od }, od, swiezo)
    expect(blad).toEqual({ rodzaj: 'res', powod: 'Brak potwierdzenia pełnej rezerwacji RES.', etap: 'Przyjęte zamówienie', od })
    expect(sprawaRezerwacji(undefined, od, new Date(od.getTime() + CZAS_NA_PRZEBIEG_MS - 1))).toBeNull()
    expect(sprawaRezerwacji(undefined, od, new Date(od.getTime() + CZAS_NA_PRZEBIEG_MS))?.od).toBe(od)
    const niezgodna = sprawaRezerwacji({ stan: 'AKTYWNA', docId: 'res', lastError: 'Niezgodna ilość', createdAt: swiezo }, od, now)
    expect(niezgodna).toEqual({ rodzaj: 'res', powod: 'Sprawdź zgodność RES z paczką i etykietą.', etap: 'Fakturownia zwróciła numer RES', od: swiezo })
    expect(sprawaRezerwacji({ stan: 'ZWOLNIONA', docId: 'res', lastError: 'cokolwiek', createdAt: od }, od, now)).toBeNull()
  })

  it('sprzedaż: brak PA lub FS, brak WZ i etap zależny od ostatniego potwierdzonego kroku', () => {
    expect(sprawaDokumentu({ ...d, createdAt: swiezo }, 'WOO', swiezo)).toBeNull()
    expect(sprawaDokumentu({ ...d, createdAt: swiezo, reviewReason: 'Niezgodna kwota' }, 'WOO', swiezo)?.rodzaj).toBe('sprzedaz')
    const wz = new Date(od.getTime() + 5 * 60_000)
    expect(sprawaDokumentu({ ...d, wzStartedAt: wz }, 'WOO', now)).toEqual({
      rodzaj: 'sprzedaz', powod: 'Sprzedaż istnieje, lecz brakuje potwierdzenia WZ.', etap: 'Dokument sprzedaży w Fakturowni', od: wz,
    })
    expect(sprawaDokumentu(d, 'WOO', now)).toMatchObject({ powod: 'Brak potwierdzenia wystawienia PA lub FS.', etap: 'Zwolniona rezerwacja RES', od })
    // etap nie uwzględnia samego releaseStartedAt: bez rozpoczętej sprzedaży ostatni potwierdzony etap to etykieta
    expect(sprawaDokumentu({ ...d, saleStartedAt: null }, 'WOO', now)).toMatchObject({ etap: 'Etykieta i numer nadania', od })
  })

  it('PDF i Allegro: brak potwierdzenia przyjęcia różni się od odrzucenia; Woo nie czeka na Allegro', () => {
    const zapisany = { ...d, state: 'UZGODNIONY' as const, wzStartedAt: od, pdfSavedAt: od }
    expect(sprawaDokumentu({ ...zapisany, pdfSavedAt: null }, 'WOO', now)).toEqual({ rodzaj: 'pdf', powod: 'Brakuje PDF dokumentu sprzedaży.', etap: 'PA lub FS i WZ potwierdzone w Fakturowni', od })
    expect(sprawaDokumentu(zapisany, 'WOO', now)).toBeNull()
    const wyslano = new Date(od.getTime() + 2 * 60_000)
    expect(sprawaDokumentu({ ...zapisany, allegroStartedAt: wyslano }, 'ALLEGRO', now)).toEqual({
      rodzaj: 'allegro', powod: 'Allegro nie potwierdziło przyjęcia dokumentu sprzedaży.', etap: 'PDF zapisany w Kompletorze', od: wyslano,
    })
    expect(sprawaDokumentu({ ...zapisany, allegroDocumentId: 'dokument' }, 'ALLEGRO', now)).toBeNull()
  })

  it('KSeF: zwykłe oczekiwanie (także dawny opis) nie jest sprawą, błąd ma etap po WZ', () => {
    expect(sprawaDokumentu({ ...d, deliveryError: 'Oczekiwanie na potwierdzenie sprzedaży, WZ lub KSeF w Fakturowni.' }, 'WOO', now)).toBeNull()
    expect(sprawaDokumentu({ ...d, state: 'UZGODNIONY', wzStartedAt: od, deliveryError: BLAD_KSEF }, 'WOO', now)).toEqual({
      rodzaj: 'ksef', powod: 'Faktura wymaga sprawdzenia w KSeF.', etap: 'PA lub FS i WZ potwierdzone w Fakturowni', od,
    })
  })

  it('nadanie: błąd przewoźnika od razu, tworzenie i brak etykiety po czasie albo po błędzie etykiety', () => {
    expect(sprawaPrzesylki({ ...paczka, state: 'BLAD', createdAt: swiezo }, swiezo)).toEqual({ rodzaj: 'nadanie', powod: 'Przewoźnik nie utworzył przesyłki.', etap: 'Rozpoczęte nadanie', od: swiezo })
    expect(sprawaPrzesylki({ ...paczka, state: 'NIEJEDNOZNACZNA', createdAt: swiezo }, swiezo)?.etap).toBe('Rozpoczęte nadanie')
    expect(sprawaPrzesylki({ ...paczka, state: 'TWORZENIE', createdAt: swiezo }, swiezo)).toBeNull()
    expect(sprawaPrzesylki({ ...paczka, state: 'TWORZENIE' }, now)?.powod).toBe('Brak potwierdzenia, czy przewoźnik utworzył przesyłkę.')
    const bezEtykiety = { ...paczka, trackingNumber: null, labelFetchedAt: null, createdAt: swiezo }
    expect(sprawaPrzesylki(bezEtykiety, swiezo)).toBeNull()
    expect(sprawaPrzesylki({ ...bezEtykiety, labelError: 'Etykieta niedostępna' }, swiezo)).toEqual({
      rodzaj: 'nadanie', powod: 'Przesyłka czeka na potwierdzony numer i etykietę.', etap: 'Przesyłka utworzona u przewoźnika', od: swiezo,
    })
  })

  it('nadanie: niepotwierdzone tworzenie staje się sprawą dokładnie po czasie na przebieg', () => {
    const tworzenie: PrzesylkaSprawy = { ...paczka, state: 'TWORZENIE', trackingNumber: null, labelFetchedAt: null }
    const prog = new Date(od.getTime() + CZAS_NA_PRZEBIEG_MS)
    expect(sprawaPrzesylki(tworzenie, new Date(prog.getTime() - 1))).toBeNull()
    expect(sprawaPrzesylki(tworzenie, prog)).toEqual({
      rodzaj: 'nadanie', powod: 'Brak potwierdzenia, czy przewoźnik utworzył przesyłkę.', etap: 'Rozpoczęte nadanie', od,
    })
  })

  it('nadanie: numer bez etykiety staje się sprawą po czasie lub od razu po błędzie pobrania', () => {
    const bezEtykiety = { ...paczka, labelFetchedAt: null }
    const prog = new Date(od.getTime() + CZAS_NA_PRZEBIEG_MS)
    const sprawa = { rodzaj: 'nadanie', powod: 'Przesyłka ma numer i czeka na etykietę.', etap: 'Przesyłka utworzona u przewoźnika', od }
    expect(sprawaPrzesylki(bezEtykiety, new Date(prog.getTime() - 1))).toBeNull()
    expect(sprawaPrzesylki(bezEtykiety, prog)).toEqual(sprawa)
    expect(sprawaPrzesylki({ ...bezEtykiety, labelError: 'Etykieta jeszcze niedostępna' }, swiezo)).toEqual(sprawa)
    expect(sprawaPrzesylki({ ...bezEtykiety, labelFetchedAt: now }, now)).toBeNull()
  })

  it('druk: tylko przy dostępnej etykiecie; czas od odłożenia, zgłoszenia błędu albo wygaśnięcia; paczka dodatkowa w opisie', () => {
    expect(sprawaDruku({ ...paczka, labelFetchedAt: null }, zlecenie, od, now)).toBeNull()
    const odlozono = new Date(od.getTime() + 3 * 60_000)
    expect(sprawaDruku(paczka, zlecenie, odlozono, now)).toMatchObject({ etap: 'Etykieta dostępna', od: odlozono })
    const zgloszono = new Date(od.getTime() + 60_000)
    expect(sprawaDruku(paczka, { ...zlecenie, reportedAt: zgloszono }, undefined, now)?.od).toBe(zgloszono)
    const wygasa = new Date(now.getTime() + 60_000)
    expect(sprawaDruku(paczka, { ...zlecenie, status: 'OCZEKUJE', expiresAt: wygasa }, undefined, now)).toBeNull()
    const wygaslo = sprawaDruku(paczka, { ...zlecenie, status: 'OCZEKUJE', reportedAt: null, expiresAt: od }, undefined, now)
    expect(wygaslo).toMatchObject({ powod: stanDrukuEtykiety('WYGASLO'), od })
    expect(sprawaDruku({ ...paczka, packageNo: 2, extraNo: 1 }, zlecenie, undefined, now)?.drukarka).toEqual({ klucz: 'stacja:TERM', nazwa: 'Pakowanie · TERM', paczka: '2+1' })
    expect(sprawaDruku(paczka, undefined, odlozono, now)?.drukarka).toBeUndefined()
  })

  it('odłożona paczka (wstrzymana sprzedaż i numer): sprawa zawsze, także po wyniku OK i bez etykiety, z powodem wstrzymania', () => {
    const odlozono = new Date(od.getTime() + 3 * 60_000)
    for (const z of [{ ...zlecenie, status: 'OK' as const }, zlecenie, undefined]) {
      expect(sprawaDruku(paczka, z, odlozono, now, true)).toMatchObject({ rodzaj: 'druk', powod: POWOD_WSTRZYMANIA_ODLOZONEJ, etap: 'Paczka odłożona do wyjaśnienia', od: odlozono })
    }
    expect(sprawaDruku({ ...paczka, labelFetchedAt: null }, undefined, odlozono, now, true)?.powod).toBe(POWOD_WSTRZYMANIA_ODLOZONEJ)
    // bez wstrzymania (np. po „Wznów paczkę”) wynik OK zamyka sprawę jak dotąd
    expect(sprawaDruku(paczka, { ...zlecenie, status: 'OK' }, undefined, now, false)).toBeNull()
  })
})

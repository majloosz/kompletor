import type { Carrier, Channel, FakturowniaDokument, FakturowniaRezerwacja, PrintJobStatus, ShipmentState } from '@prisma/client'
import { BLAD_KSEF, CZEKA_NA_KSEF } from '../fakturownia/oczekiwanie-ksef'
import { stanDrukuEtykiety } from '../wysylka/stan-druku-etykiety'
import { POWOD_WSTRZYMANIA_ODLOZONEJ } from '../wysylka/druk-paczki'

export type SprawaObiegu = {
  rodzaj: 'sku' | 'res' | 'termin' | 'druk' | 'nadanie' | 'sprzedaz' | 'pdf' | 'allegro' | 'ksef' | 'gabaryt'
  powod: string
  etap: string
  od: Date
  drukarka?: { klucz: string; nazwa: string; paczka: string }
}

export const CZAS_NA_PRZEBIEG_MS = 4 * 60_000
export const ZWYKLE_OCZEKIWANIE_ALLEGRO = 'Oczekiwanie na weryfikację PDF przez Allegro.'
const STARE_OCZEKIWANIE = 'Oczekiwanie na potwierdzenie sprzedaży, WZ lub KSeF w Fakturowni.'

export const POWOD_NIEPOWIAZANEJ_POZYCJI = 'Pozycja nie jest powiązana z produktem magazynowym.'

export type PozycjaBezProduktu = { qty: number; qtyRejected: number; updatedAt: Date }
export type RezerwacjaSku = Pick<FakturowniaRezerwacja, 'stan' | 'docId' | 'lastError' | 'updatedAt'>

/**
 * Czy Fakturownia zna SKU niepowiązanych pozycji — tylko z danych zapisanych w Kompletorze, bez pytania Fakturowni.
 * Jedyny lokalny dowód to RES obiegu ZK potwierdzona dla tego zamówienia: przy jej zakładaniu `pelnePozycjeZk` bierze
 * pozycje bez produktu po SKU z kanału, a `mapujPozycjeZk` odrzuca każde SKU bez jednoznacznego towaru w Fakturowni.
 * Warunki: zapis potwierdzenia ZK w `Order.flags.fakturowniaZk` (`dowodDocId`) wskazuje ten sam RES, RES bez błędu
 * i aktywna (albo zwalniana/zwolniona przy istniejącym dokumencie sprzedaży, który też mapuje SKU w Fakturowni),
 * a żadna niepowiązana pozycja nie zmieniła się po ostatnim zapisie RES (np. nowe SKU dopisane w kanale później).
 * RES spoza obiegu ZK pomija pozycje bez produktu, więc nie jest dowodem (nie ma zapisu `fakturowniaZk`).
 */
export function skuZnaneWFakturowni(linie: readonly PozycjaBezProduktu[], r: RezerwacjaSku | undefined, dowodDocId: unknown, maDokument: boolean): boolean {
  if (!r?.docId || r.lastError || dowodDocId !== r.docId) return false
  if (r.stan !== 'AKTYWNA' && !(maDokument && (r.stan === 'ZWALNIANIE' || r.stan === 'ZWOLNIONA'))) return false
  return linie.every((l) => l.updatedAt.getTime() <= r.updatedAt.getTime())
}

/**
 * Sprawa SKU z niepowiązanej pozycji (decyzja Miłosza 18.12.2026: także poza obiegiem ZK). Decyzja 4b z 19.12.2026:
 * SKU znane w Fakturowni (`skuZnaneWFakturowni`) to nie problem, więc wtedy sprawy nie ma.
 */
export function sprawaSku(linie: readonly PozycjaBezProduktu[], r: RezerwacjaSku | undefined, dowodDocId: unknown, maDokument: boolean, od: Date): SprawaObiegu | null {
  const aktywne = linie.filter((l) => l.qty > l.qtyRejected)
  if (!aktywne.length || skuZnaneWFakturowni(aktywne, r, dowodDocId, maDokument)) return null
  return { rodzaj: 'sku', powod: POWOD_NIEPOWIAZANEJ_POZYCJI, etap: 'Przyjęte zamówienie', od }
}

export function sprawaRezerwacji(r: Pick<FakturowniaRezerwacja, 'createdAt' | 'stan' | 'docId' | 'lastError'> | undefined, admittedAt: Date, now: Date): SprawaObiegu | null {
  if (r?.stan === 'ZWOLNIONA' || (r?.stan === 'AKTYWNA' && !r.lastError && r.docId)) return null
  const od = r?.createdAt ?? admittedAt
  if (!r?.lastError && now.getTime() - od.getTime() < CZAS_NA_PRZEBIEG_MS) return null
  if (r?.lastError && /\bSKU\b/i.test(r.lastError)) return { rodzaj: 'sku', powod: 'Brak jednoznacznego powiązania SKU dla rezerwacji.', etap: 'Przyjęte zamówienie', od }
  return {
    rodzaj: 'res',
    powod: r?.stan === 'AKTYWNA' ? 'Sprawdź zgodność RES z paczką i etykietą.' : 'Brak potwierdzenia pełnej rezerwacji RES.',
    etap: r?.docId ? 'Fakturownia zwróciła numer RES' : 'Przyjęte zamówienie',
    od,
  }
}

export function sprawaDokumentu(d: Pick<FakturowniaDokument,
  'createdAt' | 'state' | 'completedAt' | 'releaseStartedAt' | 'saleStartedAt' | 'wzStartedAt' | 'pdfSavedAt' | 'deliveryError' | 'reviewReason' | 'allegroStartedAt' | 'allegroDocumentId'>,
  kanal: Channel, now: Date,
): SprawaObiegu | null {
  if (d.completedAt || d.deliveryError === CZEKA_NA_KSEF || d.deliveryError === STARE_OCZEKIWANIE || d.deliveryError === ZWYKLE_OCZEKIWANIE_ALLEGRO) return null
  if (!d.deliveryError && !d.reviewReason && now.getTime() - d.createdAt.getTime() < CZAS_NA_PRZEBIEG_MS) return null
  if (d.deliveryError === BLAD_KSEF) return { rodzaj: 'ksef', powod: 'Faktura wymaga sprawdzenia w KSeF.', etap: 'PA lub FS i WZ potwierdzone w Fakturowni', od: d.wzStartedAt ?? d.createdAt }
  if (d.state !== 'UZGODNIONY') return {
    rodzaj: 'sprzedaz',
    powod: d.wzStartedAt ? 'Sprzedaż istnieje, lecz brakuje potwierdzenia WZ.' : 'Brak potwierdzenia wystawienia PA lub FS.',
    etap: d.wzStartedAt ? 'Dokument sprzedaży w Fakturowni' : d.saleStartedAt ? 'Zwolniona rezerwacja RES' : 'Etykieta i numer nadania',
    od: d.wzStartedAt ?? d.saleStartedAt ?? d.releaseStartedAt ?? d.createdAt,
  }
  if (!d.pdfSavedAt) return { rodzaj: 'pdf', powod: 'Brakuje PDF dokumentu sprzedaży.', etap: 'PA lub FS i WZ potwierdzone w Fakturowni', od: d.wzStartedAt ?? d.createdAt }
  if (kanal === 'ALLEGRO' && !d.allegroDocumentId) return {
    rodzaj: 'allegro',
    powod: d.deliveryError?.startsWith('Allegro odrzuciło') ? 'Allegro odrzuciło dokument sprzedaży.' : 'Allegro nie potwierdziło przyjęcia dokumentu sprzedaży.',
    etap: 'PDF zapisany w Kompletorze',
    od: d.allegroStartedAt ?? d.pdfSavedAt,
  }
  return null
}

export type PrzesylkaSprawy = { id: string; carrier: Carrier; state: ShipmentState; trackingNumber: string | null; labelFetchedAt: Date | null; createdAt: Date; packageNo: number; extraNo: number; labelError: string | null }
export type DrukSprawy = { status: PrintJobStatus; createdAt: Date; reportedAt: Date | null; expiresAt: Date; stationId: string; station: { name: string }; role: string }

export function sprawaPrzesylki(s: PrzesylkaSprawy, now: Date): SprawaObiegu | null {
  const stara = now.getTime() - s.createdAt.getTime() >= CZAS_NA_PRZEBIEG_MS
  if (s.state === 'NIEJEDNOZNACZNA' || s.state === 'BLAD' || (s.state === 'TWORZENIE' && stara)) {
    const powod = s.state === 'BLAD' ? 'Przewoźnik nie utworzył przesyłki.' : 'Brak potwierdzenia, czy przewoźnik utworzył przesyłkę.'
    return { rodzaj: 'nadanie', powod, etap: 'Rozpoczęte nadanie', od: s.createdAt }
  }
  if (s.state === 'UTWORZONA' && (!s.trackingNumber || !s.labelFetchedAt) && (s.labelError || stara)) {
    return { rodzaj: 'nadanie', powod: s.trackingNumber ? 'Przesyłka ma numer i czeka na etykietę.' : 'Przesyłka czeka na potwierdzony numer i etykietę.', etap: 'Przesyłka utworzona u przewoźnika', od: s.createdAt }
  }
  return null
}

/**
 * Sprawa druku etykiety. `wstrzymana`: obowiązuje decyzja „Odłóż paczkę do wyjaśnienia” (`paczkaOdlozona`), która
 * wstrzymuje sprzedaż i numer przesyłki; wtedy sprawa jest zawsze (także po wyniku OK i bez etykiety), z tym powodem.
 */
export function sprawaDruku(s: PrzesylkaSprawy, druk: DrukSprawy | undefined, odlozonaAt: Date | undefined, now: Date, wstrzymana = false): SprawaObiegu | null {
  const drukarka = druk ? { drukarka: { klucz: `${druk.stationId}:${druk.role}`, nazwa: `${druk.station.name} · ${druk.role}`, paczka: s.extraNo ? `${s.packageNo}+${s.extraNo}` : String(s.packageNo) } } : {}
  if (wstrzymana) return { rodzaj: 'druk', powod: POWOD_WSTRZYMANIA_ODLOZONEJ, etap: 'Paczka odłożona do wyjaśnienia', od: odlozonaAt ?? s.labelFetchedAt ?? s.createdAt, ...drukarka }
  if (!s.labelFetchedAt || druk?.status === 'OK') return null
  const status = druk?.status
  const wygasl = !!druk && druk.expiresAt <= now
  if (!odlozonaAt && status !== 'BLAD' && status !== 'WYGASLO' && !wygasl) return null
  return {
    rodzaj: 'druk',
    powod: stanDrukuEtykiety(status === 'BLAD' ? status : wygasl ? 'WYGASLO' : status ?? null),
    etap: 'Etykieta dostępna',
    od: odlozonaAt ?? druk?.reportedAt ?? (wygasl ? druk?.expiresAt : druk?.createdAt) ?? s.labelFetchedAt,
    ...drukarka,
  }
}

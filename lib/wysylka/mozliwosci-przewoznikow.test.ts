// 3.1 „Rozszerzenia” (docs/plan-obiegu-zamowien.md): macierz możliwości trzech modułów nadawania pilotażu
// (Base Courier, InPost ShipX, Wysyłam z Allegro). Przekrojowo, bez bazy i bez sieci: manifest, metody adaptera
// (strażniki z kontraktu, z których korzysta serwer) i czyste reguły, z których panel bierze przyciski
// („Anuluj przesyłkę”, „Zmień gabaryt przesyłki”, „Sprawdź u przewoźnika”, „Zamów kuriera”). Pojedyncze warunki
// anulowania i korekty sprawdzają `anulowanie-przesylki.test.ts` i `korekta-etykiety.test.ts`; tu tylko zgodność warstw.
import type { PrismaClient } from '@prisma/client'
import { describe, expect, it } from 'vitest'
import { API, AUTH, FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, UA } from '@/tests/allegro-zapis-atrapa'
import { BC_KEY, BC_LOGIN, BC_SANDBOX } from '@/tests/basecourier-atrapa'
import { ALLEGRO_SECRETS as S } from '../adaptery/allegro'
import { ALLEGRO_WYSYLAM_ZAPIS_KEY, NAJDLUZSZE_UTWORZENIE_MS } from '../adaptery/allegro-wysylam-zapis'
import { BASE_COURIER_ZAPIS_KEY } from '../adaptery/basecourier-zapis'
import { defaultRegistry } from '../adaptery/domyslne'
import { INPOST_SHIPX_ZAPIS_KEY } from '../adaptery/inpost-zapis'
import { hasPickupOrderer, hasReferenceFinder, hasShipmentCanceller, hasShipmentCreator, hasShipmentTracker, type ChannelAdapter } from '../adaptery/kontrakt'
import type { CreateInput } from '../adaptery/rejestr'
import { przewoznicyAnulujaZKompletora } from '../rdzen/brakuje'
import type { FetchLike } from '../zrodla/http'
import { kontraktKorektyEtykiety, moznaAnulowacPaczke } from './korekta-etykiety'
import { anulowalnaNaLiscie } from './lista'
import { etykietaPrzesylkiPoId } from './etykieta-przewoznika'
import { komunikatAlertuNadania, komunikatNiejasnegoNadania, odmowaAnulowania, pokazSprawdzUPrzewoznika, progZawieszenia, przewoznikAnuluje, przewoznikOdszukuje } from './nadanie'

interface Mozliwosci {
  anulowanie: boolean
  zgloszenieGabarytu: boolean
  odszukaniePoReferencji: boolean
  zamawianieKuriera: boolean
}

// Stan z 19.12.2026. Zmiana wiersza = decyzja Miłosza i aktualizacja tabeli w 3.1 planu.
const MACIERZ: Record<string, Mozliwosci> = {
  [BASE_COURIER_ZAPIS_KEY]: { anulowanie: true, zgloszenieGabarytu: false, odszukaniePoReferencji: false, zamawianieKuriera: false },
  [INPOST_SHIPX_ZAPIS_KEY]: { anulowanie: false, zgloszenieGabarytu: true, odszukaniePoReferencji: true, zamawianieKuriera: false },
  [ALLEGRO_WYSYLAM_ZAPIS_KEY]: { anulowanie: true, zgloszenieGabarytu: true, odszukaniePoReferencji: true, zamawianieKuriera: true },
}
const MODULY = Object.keys(MACIERZ)

const integration = { organizationId: 'org', kind: 'carrier' as const, id: 'p', name: 'Przewoźnik' }
const bezSieci: FetchLike = () => Promise.reject(new Error('test macierzy nie łączy się z siecią'))

/** Adapter z włączonym zapisem: konstrukcja bez żądań, sieć odrzuca każde wywołanie. Dane fikcyjne. */
function adapter(key: string): ChannelAdapter {
  const wejscie: Record<string, Pick<CreateInput, 'rawConfig' | 'rawSecrets'>> = {
    [BASE_COURIER_ZAPIS_KEY]: { rawConfig: { baseUrl: BC_SANDBOX, zapisWlaczony: true }, rawSecrets: { BASE_COURIER_LOGIN: BC_LOGIN, BASE_COURIER_API_KEY: BC_KEY } },
    [INPOST_SHIPX_ZAPIS_KEY]: { rawConfig: { baseUrl: 'https://sandbox-api-shipx-pl.easypack24.net', organizationId: '12345', zapisWlaczony: true }, rawSecrets: { INPOST_TOKEN: 'token-testowy' } },
    [ALLEGRO_WYSYLAM_ZAPIS_KEY]: {
      rawConfig: { apiUrl: API, authUrl: AUTH, userAgent: UA, zapisWlaczony: true },
      rawSecrets: { [S.clientId]: FAKE_CLIENT_ID, [S.clientSecret]: FAKE_CLIENT_SECRET, [S.access]: 'a', [S.refresh]: 'r', [S.expiresAt]: '2026-12-19T10:00:00.000Z' },
    },
  }
  const ctx = key === ALLEGRO_WYSYLAM_ZAPIS_KEY ? { ...integration, channel: 'ALLEGRO' as const, channelAccountId: '71045' } : integration
  return defaultRegistry().create(key, { integration: ctx, ...wejscie[key]!, fetch: bezSieci, persistSecrets: async () => {} })
}

// przesyłka gotowa do anulowania z punktu widzenia samych danych (UTWORZONA, z identyfikatorem, przed przekazaniem)
const gotowa = { id: 's1', state: 'UTWORZONA', externalRef: 'ext-1', pickupCarrierKey: null as string | null, handedOverAt: null }
const zamowienie = { status: 'SPAKOWANE', fakturowniaDokument: null }

describe('manifest trzech modułów pilotażu', () => {
  it.each(MODULY)('%s: przewoźnik z zapisem, tworzy przesyłkę i śledzi ją do doręczenia', (key) => {
    const m = defaultRegistry().get(key)!.manifest
    expect(m.kind).toBe('carrier')
    expect(m.readOnly).toBe(false)
    expect(m.capabilities).toEqual(expect.arrayContaining(['shipment.prepare', 'shipment.create', 'shipment.track']))
    expect(m.trackReportsDelivered).toBe(true)
    expect(m.capabilities.includes('shipment.cancel')).toBe(MACIERZ[key]!.anulowanie)
    expect(m.capabilities.includes('reference.find')).toBe(MACIERZ[key]!.odszukaniePoReferencji)
    expect(m.capabilities.includes('shipment.pickup')).toBe(MACIERZ[key]!.zamawianieKuriera)
  })

  it('zamawianie kuriera tylko Wysyłam z Allegro, po przesyłkach i tylko przy pasku kuriera Allegro', () => {
    const m = defaultRegistry().get(ALLEGRO_WYSYLAM_ZAPIS_KEY)!.manifest
    expect(m.pickupPerShipment).toBe(true)
    expect(m.pickupCarriers).toEqual(['ALLEGRO'])
    // Base Courier zamawia podjazd razem z przesyłką (pole konta), bez osobnego przycisku i bez `shipment.pickup`
    expect(defaultRegistry().get(BASE_COURIER_ZAPIS_KEY)!.manifest.config.map((f) => f.key)).toContain('zamawiajPodjazd')
  })
})

describe('serwer: metody adaptera zgodne z manifestem', () => {
  it.each(MODULY)('%s', (key) => {
    const a = adapter(key)
    const oczekiwane = MACIERZ[key]!
    expect(hasShipmentCreator(a)).toBe(true) // tworzenie i etykieta (`getLabel`)
    expect(hasShipmentTracker(a)).toBe(true)
    expect(hasShipmentCanceller(a)).toBe(oczekiwane.anulowanie) // `anulujPrzesylke` odmawia bez tej zdolności
    expect(hasReferenceFinder(a)).toBe(oczekiwane.odszukaniePoReferencji) // „Sprawdź u przewoźnika”
    expect(hasPickupOrderer(a)).toBe(oczekiwane.zamawianieKuriera)
  })
})

describe('panel pokazuje tylko dostępne działania', () => {
  it.each(MODULY)('%s: „Anuluj przesyłkę” na karcie, liście przesyłek i w komunikatach po etykiecie', async (key) => {
    const { anulowanie } = MACIERZ[key]!
    // karta zamówienia i stanowisko (`widokPrzesylki.moznaAnulowac`)
    expect(moznaAnulowacPaczke(gotowa, zamowienie) && przewoznikAnuluje(key)).toBe(anulowanie)
    // lista przesyłek (`anulowalnaNaLiscie` w lib/wysylka/lista.ts) i komunikaty podziału po etykiecie (lib/rdzen/brakuje.ts)
    expect(anulowalnaNaLiscie({ adapterKey: key, state: 'UTWORZONA', externalRef: 'ext-1', extraNo: 0, handedOverAt: null, pickupCarrierKey: null }, { status: 'SPAKOWANE' })).toBe(anulowanie)
    expect(przewoznikAnuluje(key)).toBe(anulowanie)
    expect(await przewoznicyAnulujaZKompletora([key])).toBe(anulowanie)
    // serwer przed adapterem nie rozróżnia modułów: o odmowie ShipX decyduje dopiero brak `hasShipmentCanceller`
    expect(odmowaAnulowania({ adapterKey: key, state: 'UTWORZONA', externalRef: 'ext-1', extraNo: 0, handedOverAt: null, pickupCarrierKey: null }, { status: 'SPAKOWANE' })).toBeNull()
  })

  it.each(MODULY)('%s: „Zmień gabaryt przesyłki” na karcie zamówienia', (key) => {
    const k = kontraktKorektyEtykiety(key)
    expect(k !== null).toBe(MACIERZ[key]!.zgloszenieGabarytu)
    // podgląd korekty proponuje anulowanie tylko u przewoźnika, który anuluje z Kompletora
    if (k) expect(k.anuluje).toBe(MACIERZ[key]!.anulowanie)
  })

  it('Wysyłam z Allegro: usługa ALLEGRO bez anulowania na karcie i w podglądzie korekty, zgłoszenie gabarytu zostaje', () => {
    const allegroOne = { ...gotowa, pickupCarrierKey: 'ALLEGRO' }
    const k = kontraktKorektyEtykiety(ALLEGRO_WYSYLAM_ZAPIS_KEY)!
    expect(moznaAnulowacPaczke(allegroOne, zamowienie) && przewoznikAnuluje(ALLEGRO_WYSYLAM_ZAPIS_KEY)).toBe(false)
    // `podgladKorekty`: anuluje = kontrakt.anuluje && moznaAnulowacPaczke
    expect(k.anuluje && moznaAnulowacPaczke(allegroOne, zamowienie)).toBe(false)
    expect(odmowaAnulowania({ adapterKey: ALLEGRO_WYSYLAM_ZAPIS_KEY, state: 'UTWORZONA', externalRef: 'ext-1', extraNo: 0, handedOverAt: null, pickupCarrierKey: 'ALLEGRO' })).toMatch(/usługi Allegro/)
    // inny przewoźnik w Wysyłam z Allegro (np. InPost) anuluje się normalnie
    expect(moznaAnulowacPaczke({ ...gotowa, pickupCarrierKey: 'INPOST' }, zamowienie) && przewoznikAnuluje(ALLEGRO_WYSYLAM_ZAPIS_KEY)).toBe(true)
  })

  it('ShipX: zgłoszenie gabarytu bez anulowania, nawet gdy przesyłka spełnia warunki danych', () => {
    expect(moznaAnulowacPaczke(gotowa, zamowienie)).toBe(true)
    expect(przewoznikAnuluje(INPOST_SHIPX_ZAPIS_KEY)).toBe(false)
    expect(kontraktKorektyEtykiety(INPOST_SHIPX_ZAPIS_KEY)).toEqual({ operator: 'InPost ShipX', anuluje: false })
  })

  it.each(MODULY)('%s: „Sprawdź u przewoźnika” tylko przy module z odszukaniem po referencji', (key) => {
    const { odszukaniePoReferencji } = MACIERZ[key]!
    const now = new Date('2026-12-19T12:00:00Z')
    const niejasna = { adapterKey: key, state: 'NIEJEDNOZNACZNA' as const, updatedAt: now }
    // zawieszona w tworzeniu: po progu modułu (`progZawieszenia`), jak w `widokPrzesylki`
    const zawieszona = { adapterKey: key, state: 'TWORZENIE' as const, updatedAt: new Date(now.getTime() - progZawieszenia(key) - 1_000) }
    expect(przewoznikOdszukuje(key)).toBe(odszukaniePoReferencji)
    expect(pokazSprawdzUPrzewoznika(niejasna, now)).toBe(odszukaniePoReferencji)
    expect(pokazSprawdzUPrzewoznika(zawieszona, now)).toBe(odszukaniePoReferencji)
    // przed progiem zawieszenia i przy przesyłce rozstrzygniętej przycisku nie ma u nikogo
    expect(pokazSprawdzUPrzewoznika({ ...zawieszona, updatedAt: now }, now)).toBe(false)
    expect(pokazSprawdzUPrzewoznika({ ...niejasna, state: 'UTWORZONA' }, now)).toBe(false)
    expect(pokazSprawdzUPrzewoznika({ ...niejasna, state: 'BLAD' }, now)).toBe(false)
    // reguła panelu zgodna ze strażnikiem serwera (`sprawdzPrzesylke` odmawia bez `hasReferenceFinder`)
    expect(pokazSprawdzUPrzewoznika(niejasna, now)).toBe(hasReferenceFinder(adapter(key)))
  })

  it('„Sprawdź u przewoźnika”: nieznany moduł bez przycisku (zostaje „Rozstrzygnij ręcznie”)', () => {
    const now = new Date('2026-12-19T12:00:00Z')
    expect(przewoznikOdszukuje('nieznany.modul.v1')).toBe(false)
    expect(pokazSprawdzUPrzewoznika({ adapterKey: 'nieznany.modul.v1', state: 'NIEJEDNOZNACZNA', updatedAt: now }, now)).toBe(false)
  })

  it.each([
    [INPOST_SHIPX_ZAPIS_KEY, 4 * 60_000],
    [ALLEGRO_WYSYLAM_ZAPIS_KEY, NAJDLUZSZE_UTWORZENIE_MS + 60_000],
  ] as const)('%s: odszukanie dopiero 1 ms po progu zawieszenia tworzenia', (adapterKey, prog) => {
    const updatedAt = new Date('2026-12-20T12:00:00Z')
    const przesylka = { adapterKey, state: 'TWORZENIE' as const, updatedAt }

    expect(progZawieszenia(adapterKey)).toBe(prog)
    expect(pokazSprawdzUPrzewoznika(przesylka, new Date(updatedAt.getTime() + prog - 1))).toBe(false)
    expect(pokazSprawdzUPrzewoznika(przesylka, new Date(updatedAt.getTime() + prog))).toBe(false)
    expect(pokazSprawdzUPrzewoznika(przesylka, new Date(updatedAt.getTime() + prog + 1))).toBe(true)
  })

  it('Base Courier: anulowanie bez zgłoszenia gabarytu', () => {
    expect(moznaAnulowacPaczke(gotowa, zamowienie) && przewoznikAnuluje(BASE_COURIER_ZAPIS_KEY)).toBe(true)
    expect(kontraktKorektyEtykiety(BASE_COURIER_ZAPIS_KEY)).toBeNull()
  })
})

describe('komunikaty po niejednoznacznym nadaniu', () => {
  it.each([0, 1])('moduł z odszukaniem po referencji, extraNo=%s: dotychczasowe komunikaty', async (extraNo) => {
    const s = { adapterKey: INPOST_SHIPX_ZAPIS_KEY, reference: 'ref-123', extraNo, state: 'NIEJEDNOZNACZNA' }
    expect(komunikatNiejasnegoNadania(s)).toBe(extraNo === 0
      ? 'Nie wiadomo, czy przesyłka powstała u przewoźnika. Nie twórz jej drugi raz: kliknij „Sprawdź u przewoźnika”.'
      : 'Nie wiadomo, czy przesyłka powstała u przewoźnika. Nie dodawaj jej drugi raz: kliknij „Sprawdź u przewoźnika” w tym oknie.')
    const gdzie = extraNo === 0 ? 'na karcie zamówienia' : 'w oknie „Dodaj przesyłkę” na karcie zamówienia'
    const jaka = extraNo === 0 ? 'przesyłka' : 'dodatkowa przesyłka nr 1'
    expect(komunikatAlertuNadania(s)).toBe(`Nie wiadomo, czy ${jaka} powstała u przewoźnika (${s.adapterKey}). Sprawdź w panelu przewoźnika po referencji ref-123, potem kliknij „Sprawdź u przewoźnika” albo „Rozstrzygnij ręcznie” ${gdzie}. Nie twórz przesyłki drugi raz.`)
    const db = { shipment: { findUnique: async () => s } } as unknown as PrismaClient
    await expect(etykietaPrzesylkiPoId(db, 's1')).rejects.toMatchObject({ message: 'Nie wiadomo, czy przesyłka powstała: najpierw „Sprawdź u przewoźnika” na karcie zamówienia.' })
  })

  it.each([0, 1])('Base Courier, extraNo=%s: panel przewoźnika i rozstrzygnięcie ręczne', async (extraNo) => {
    const s = { adapterKey: BASE_COURIER_ZAPIS_KEY, reference: 'ref-123', extraNo, state: 'NIEJEDNOZNACZNA' }
    expect(komunikatNiejasnegoNadania(s)).toBe(extraNo === 0
      ? 'Nie wiadomo, czy przesyłka powstała u przewoźnika. Nie twórz jej drugi raz: sprawdź ją w panelu przewoźnika po referencji ref-123 i użyj „Rozstrzygnij ręcznie”.'
      : 'Nie wiadomo, czy przesyłka powstała u przewoźnika. Nie dodawaj jej drugi raz: sprawdź ją w panelu przewoźnika po referencji ref-123 i użyj „Rozstrzygnij ręcznie” w tym oknie.')
    const gdzie = extraNo === 0 ? 'na karcie zamówienia' : 'w oknie „Dodaj przesyłkę” na karcie zamówienia'
    const jaka = extraNo === 0 ? 'przesyłka' : 'dodatkowa przesyłka nr 1'
    expect(komunikatAlertuNadania(s)).toBe(`Nie wiadomo, czy ${jaka} powstała u przewoźnika (${s.adapterKey}). Sprawdź w panelu przewoźnika po referencji ref-123, potem kliknij „Rozstrzygnij ręcznie” ${gdzie}. Nie twórz przesyłki drugi raz.`)
    const db = { shipment: { findUnique: async () => s } } as unknown as PrismaClient
    await expect(etykietaPrzesylkiPoId(db, 's1')).rejects.toMatchObject({ message: `Nie wiadomo, czy przesyłka powstała: sprawdź ją w panelu przewoźnika po referencji ref-123 i użyj „Rozstrzygnij ręcznie” ${gdzie}.` })
  })
})

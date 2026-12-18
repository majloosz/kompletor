import { describe, expect, it } from 'vitest'
import { brakujaceBazowe, wybierzStatusFirmy } from './statusy'
import { ukladStatusow } from './uklad-statusow'
import { zoneKeyFromName } from '../pakowanie/strefy'
import { STATUS_BLAD, STATUS_GENEROWANIE_DOKUMENTU } from '../rdzen/statusy-zk'

describe('Układ statusów firmy', () => {
  const { statusy, grupy } = ukladStatusow([], [])
  const defs = statusy.map((x, sortOrder) => ({ ...x, sortOrder, key: x.klucz }))

  it('obejmuje wszystkie etapy i nie powiela wpisów', () => {
    expect(brakujaceBazowe(statusy)).toEqual([])
    expect(grupy.map((x) => x.name)).toEqual(['Do realizacji', 'Techniczne', 'Magazyn'])
    expect(ukladStatusow(statusy, grupy)).toEqual({ statusy, grupy })
    expect(statusy.filter((x) => x.group === grupy[1]!.ref).map((x) => x.name)).toEqual([
      'ZK', 'Utworzono ZK', 'Błąd', 'Do wyjaśnienia', 'Błąd importu', 'Błąd etykiety', 'Wysłane', 'Generowanie dokumentu',
    ])
  })

  it('zakłada statusy błędów obiegu ZK z kluczami, których szuka worker Fakturowni', () => {
    const rezerwacja = statusy.find((x) => x.name === 'Błąd')!
    const dokument = statusy.find((x) => x.name === 'Generowanie dokumentu')!
    expect(rezerwacja).toMatchObject({ baseStatus: 'DO_REALIZACJI', color: 'czerwony', carriers: [] })
    expect(dokument).toMatchObject({ baseStatus: 'SPAKOWANE', carriers: [] })
    expect(zoneKeyFromName(rezerwacja.name, [])).toBe(STATUS_BLAD)
    expect(zoneKeyFromName(dokument.name, [])).toBe(STATUS_GENEROWANIE_DOKUMENTU)
    // „Spakowane” zostaje statusem domyślnym etapu, „Błąd dokumentu” tylko wprost
    const zKluczami = statusy.map((x, sortOrder) => ({ ...x, sortOrder, key: zoneKeyFromName(x.name, []) }))
    expect(wybierzStatusFirmy(zKluczami, { status: 'SPAKOWANE', carrier: null })?.name).toBe('Spakowane')
    expect(wybierzStatusFirmy(zKluczami, { status: 'DO_REALIZACJI', carrier: null })?.name).toBe('Do realizacji Pozostałe')
  })

  it('zastępuje dawne definicje błędów, także po zmianie ich nazw', () => {
    const stary = { ...statusy.find((x) => x.name === 'Błąd')!, key: 'BLAD_REZERWACJI', zamowienia: 2 }
    const staryDokument = { ...stary, key: 'BLAD_DOKUMENTU', name: 'Błąd dokumentu', baseStatus: 'SPAKOWANE' as const }
    const wynik = ukladStatusow([stary, staryDokument], [])
    expect(wynik.statusy.filter((x) => x.name === 'Błąd')).toHaveLength(1)
    expect(wynik.statusy.find((x) => x.name === 'Błąd')?.key).toBe('')
    expect(wynik.statusy.some((x) => x.key === 'BLAD_REZERWACJI' || x.key === 'BLAD_DOKUMENTU')).toBe(false)
  })

  it('rozdziela przewoźników i zostawia ręczne statusy do wyboru', () => {
    for (const carrier of ['DPD', 'DPD_EMPIK', 'PACZKOMATY', 'INPOST_KURIER', 'DHL', 'ALLEGRO', null] as const) {
      const nazwa = wybierzStatusFirmy(defs, { status: 'DO_REALIZACJI', carrier })?.name
      expect(nazwa).toBe('Do realizacji ' + (carrier?.startsWith('DPD') ? 'DPD' : carrier === 'DHL' ? 'DHL' : carrier === 'ALLEGRO' || !carrier ? 'Pozostałe' : 'InPost'))
    }
    for (const d of defs) expect(wybierzStatusFirmy(defs, { status: d.baseStatus, carrier: null, companyStatus: d.key })).toBe(d)
    expect(wybierzStatusFirmy(defs, { status: 'DO_WYSLANIA', carrier: null })?.name).toBe('Do wysłania')
    expect(wybierzStatusFirmy(defs, { status: 'DO_WYJASNIENIA', carrier: null })?.name).toBe('Do wyjaśnienia')
  })

  it('zachowuje identyfikatory, dane klienta i dodatkowe statusy', () => {
    const stary = { ...statusy[0]!, name: 'Do realizacji', baseStatus: 'DO_REALIZACJI' as const, key: 'STARY', customerName: 'Przyjęte', zamowienia: 12 }
    const inny = { ...stary, name: 'Inny', key: 'INNY', klucz: 'INNY' }
    const wynik = ukladStatusow([stary, inny], [])
    expect(wynik.statusy.find((x) => x.key === 'STARY')).toMatchObject({ name: 'Do realizacji Pozostałe', customerName: 'Przyjęte', zamowienia: 12 })
    expect(wynik.statusy).toContainEqual(inny)
  })
})

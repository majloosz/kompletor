import { describe, expect, it } from 'vitest'
import { brakujaceBazowe, wybierzStatusFirmy } from './statusy'
import { ukladStatusow } from './uklad-statusow'

describe('Układ statusów firmy', () => {
  const { statusy, grupy } = ukladStatusow([], [])
  const defs = statusy.map((x, sortOrder) => ({ ...x, sortOrder, key: x.klucz }))

  it('obejmuje wszystkie etapy i nie powiela wpisów', () => {
    expect(brakujaceBazowe(statusy)).toEqual([])
    expect(grupy.map((x) => x.name)).toEqual(['Do realizacji', 'Techniczne', 'Magazyn'])
    expect(ukladStatusow(statusy, grupy)).toEqual({ statusy, grupy })
    expect(statusy.filter((x) => x.group === grupy[1]!.ref).map((x) => x.name)).toEqual([
      'ZK', 'Utworzono ZK', 'Generowanie dokumentu', 'Do wyjaśnienia', 'Błąd importu', 'Błąd etykiety', 'Wysłane',
    ])
  })

  it('rozdziela przewoźników i zostawia ręczne statusy do wyboru', () => {
    for (const carrier of ['DPD', 'DPD_EMPIK', 'PACZKOMATY', 'INPOST_KURIER', 'ALLEGRO', null] as const) {
      const nazwa = wybierzStatusFirmy(defs, { status: 'DO_REALIZACJI', carrier })?.name
      expect(nazwa).toBe('Do realizacji ' + (carrier?.startsWith('DPD') ? 'DPD' : carrier === 'ALLEGRO' || !carrier ? 'Pozostałe' : 'InPost'))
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

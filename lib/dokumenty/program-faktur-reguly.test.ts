import { describe, expect, it } from 'vitest'
import { FAKTUROWNIA_KEY } from '../fakturownia/ustawienia'
import { WFIRMA_KEYS } from '../konfiguracja'
import { ocenProgramFirmy, opisOceny, SEKRETY_WFIRMY, sladyFakturowni, sladyWfirmy, type DaneFirmyProgramu } from './program-faktur-reguly'

const firma = (d: Partial<DaneFirmyProgramu> = {}): DaneFirmyProgramu => ({ settings: {}, zrodloStanu: 'KOMPLETOR', sekrety: [], ...d })

describe('ocenProgramFirmy: jawny program', () => {
  it.each(['brak', 'wfirma', 'ksef', FAKTUROWNIA_KEY])('jawny „%s” = bez zmian, niezależnie od śladów', (program) => {
    const o = ocenProgramFirmy(firma({ settings: { faktury: { program } }, zrodloStanu: 'WFIRMA', sekrety: ['FAKTUROWNIA_TOKEN'] }))
    expect(o).toEqual({ stan: 'jawny', program })
  })

  it('klucz adaptera KSeF jako program = ksef (jawny)', () => {
    expect(ocenProgramFirmy(firma({ settings: { faktury: { program: 'ksef.fa3.v1' } } }))).toEqual({ stan: 'jawny', program: 'ksef' })
  })
})

describe('ocenProgramFirmy: firma bez jawnego programu', () => {
  it('brak śladów: zapis „brak” (dziś też działa jako brak)', () => {
    const o = ocenProgramFirmy(firma({ settings: { faktury: { przedWysylka: true } } }))
    expect(o).toMatchObject({ stan: 'zapis', dzis: 'brak', propozycja: 'brak', sladyWfirmy: [], sladyFakturowni: [] })
  })

  it('brak settings w ogóle (null): zapis „brak”', () => {
    expect(ocenProgramFirmy(firma({ settings: null }))).toMatchObject({ stan: 'zapis', propozycja: 'brak' })
  })

  it('magazyn = lustro wFirmy: zapis „wfirma” (dziś działa wFirma, inny program niedozwolony)', () => {
    const o = ocenProgramFirmy(firma({ zrodloStanu: 'WFIRMA' }))
    expect(o).toMatchObject({ stan: 'zapis', dzis: 'wfirma', propozycja: 'wfirma', sladyWfirmy: ['magazyn: lustro wFirmy'] })
  })

  it('magazyn wFirmy i ślady Fakturowni: nadal „wfirma” do zapisu, z ostrzeżeniem w powodzie', () => {
    const o = ocenProgramFirmy(firma({ zrodloStanu: 'WFIRMA', sekrety: ['FAKTUROWNIA_TOKEN'] }))
    expect(o).toMatchObject({ stan: 'zapis', propozycja: 'wfirma' })
    expect(o.stan !== 'jawny' && o.powod).toContain('Fakturowni')
  })

  it('ślady wFirmy bez magazynu wFirmy: propozycja „wfirma”, ale do decyzji (zmieniłaby dzisiejsze „brak”)', () => {
    const o = ocenProgramFirmy(firma({ sekrety: ['WFIRMA_ACCESS_KEY', 'WFIRMA_SECRET_KEY'], settings: { faktury: { seriaId: '123', kodyVat: { '23': 222 } } } }))
    expect(o).toMatchObject({ stan: 'decyzja', dzis: 'brak', propozycja: 'wfirma' })
    expect(o.stan !== 'jawny' && o.sladyWfirmy).toEqual(['sekrety: WFIRMA_ACCESS_KEY, WFIRMA_SECRET_KEY', 'ustawienia: faktury.seriaId', 'ustawienia: faktury.kodyVat'])
  })

  it('ślady Fakturowni: propozycja klucza Fakturowni, ale do decyzji (zapis włączyłby integrację)', () => {
    const o = ocenProgramFirmy(firma({ sekrety: ['FAKTUROWNIA_DOMENA', 'FAKTUROWNIA_TOKEN'], settings: { fakturownia: { magazynId: 5, stany: true } } }))
    expect(o).toMatchObject({ stan: 'decyzja', dzis: 'brak', propozycja: FAKTUROWNIA_KEY })
  })

  it('same dokumenty Fakturowni to też ślad', () => {
    expect(ocenProgramFirmy(firma({ dokumentyFakturowni: 3 }))).toMatchObject({ stan: 'decyzja', propozycja: FAKTUROWNIA_KEY })
  })

  it('ślady obu programów bez magazynu wFirmy: do decyzji, bez propozycji', () => {
    const o = ocenProgramFirmy(firma({ towaryWfirmy: 10, sekrety: ['FAKTUROWNIA_TOKEN'] }))
    expect(o).toMatchObject({ stan: 'decyzja', propozycja: null })
  })

  it('klucze wFirmy w env (self-host) = ślad wFirmy', () => {
    expect(ocenProgramFirmy(firma({ envWfirmy: true }))).toMatchObject({ stan: 'decyzja', propozycja: 'wfirma', sladyWfirmy: ['env: klucze wFirmy'] })
  })

  it('nieprawidłowa wartość pola program: do decyzji, nic do zapisu', () => {
    const o = ocenProgramFirmy(firma({ settings: { faktury: { program: 'Fakturownia!' } } }))
    expect(o).toMatchObject({ stan: 'decyzja', propozycja: null, nieprawidlowaWartosc: true })
  })

  it('program: null = jak brak pola (zapis „brak”)', () => {
    expect(ocenProgramFirmy(firma({ settings: { faktury: { program: null } } }))).toMatchObject({ stan: 'zapis', propozycja: 'brak', nieprawidlowaWartosc: false })
  })

  it('pusty obiekt fakturownia i zerowe liczniki to nie ślady', () => {
    expect(ocenProgramFirmy(firma({ settings: { fakturownia: {} }, towaryWfirmy: 0, dokumentyFakturowni: 0 }))).toMatchObject({ stan: 'zapis', propozycja: 'brak' })
  })

  it('niezmiennik: „zapis” zawsze = dzisiejsze działanie', () => {
    const warianty: DaneFirmyProgramu[] = [
      firma(),
      firma({ zrodloStanu: 'WFIRMA' }),
      firma({ envWfirmy: true }),
      firma({ sekrety: ['FAKTUROWNIA_TOKEN'] }),
      firma({ zrodloStanu: 'WFIRMA', dokumentyFakturowni: 1 }),
      firma({ settings: { faktury: { walutaZamowienia: true } } }),
    ]
    for (const d of warianty) {
      const o = ocenProgramFirmy(d)
      if (o.stan === 'zapis') expect(o.propozycja).toBe(o.dzis)
    }
  })
})

describe('ślady i raport bez wartości', () => {
  it('nazwy sekretów wFirmy zgodne z WFIRMA_KEYS', () => {
    expect([...SEKRETY_WFIRMY].sort()).toEqual([...WFIRMA_KEYS].sort())
  })

  it('raport nie zawiera wartości ustawień ani sekretów, tylko nazwy', () => {
    const d = firma({ sekrety: ['WFIRMA_ACCESS_KEY', 'FAKTUROWNIA_TOKEN'], settings: { faktury: { seriaId: 'SERIA-TAJNA-987' }, fakturownia: { magazynId: 424242 } } })
    const tekst = [...sladyWfirmy(d), ...sladyFakturowni(d), ...opisOceny('firma-x', ocenProgramFirmy(d))].join('\n')
    expect(tekst).not.toContain('SERIA-TAJNA-987')
    expect(tekst).not.toContain('424242')
    expect(tekst).toContain('faktury.seriaId')
    expect(tekst).toContain('fakturownia (magazynId)')
  })

  it('raport firmy z jawnym programem to jedna linia', () => {
    expect(opisOceny('a', { stan: 'jawny', program: 'brak' })).toEqual(['firma a: program jawny „brak” — bez zmian'])
  })
})

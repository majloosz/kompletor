// 3.1 „Rozstrzygnij ręcznie” (docs/plan-obiegu-zamowien.md): pierwsza bramka numeru wpisanego przez człowieka,
// zanim `rozstrzygnijRecznie` zapyta bazę i przewoźnika. `identyfikatorPoprawny` odrzuca numer o złym kształcie,
// a `opisRozstrzygniecia(...).odmowaNumeru` podaje wtedy komunikat. Bez bazy i bez sieci; opisuje obecne działanie
// (20.12.2026) dla Base Courier, InPost ShipX, Wysyłam z Allegro i DPD. Orlen Paczka: orlenpaczka.test.ts.
import { describe, expect, it } from 'vitest'
import { BASE_COURIER_ZAPIS_KEY } from '../adaptery/basecourier-zapis'
import { ALLEGRO_WYSYLAM_ZAPIS_KEY } from '../adaptery/allegro-wysylam-zapis'
import { INPOST_SHIPX_ZAPIS_KEY } from '../adaptery/inpost-zapis'
import { DPD_ZAPIS_KEY } from '../adaptery/dpd'
import { identyfikatorPoprawny, opisRozstrzygniecia } from './nadanie'

const REF = 'a1b2c3d4-e5f6-5789-8abc-def012345678'
const UUID = '0f8e2a4c-1b3d-4e5f-9a7b-6c5d4e3f2a1b'
const znaki = (n: number, z = '1') => z.repeat(n)

describe('Base Courier: numer zamówienia albo listu (litery i cyfry, 1–40 znaków)', () => {
  it.each([
    ['1', true],
    [znaki(40), true],
    [znaki(41), false],
    ['', false],
    ['ab12CD', true],
    ['AB-12', false],
    ['AB_12', false],
    ['AB 12', false],
    ['Ż123', false],
  ])('%j → %s', (numer, ok) => {
    expect(identyfikatorPoprawny(BASE_COURIER_ZAPIS_KEY, numer)).toBe(ok)
  })

  it('odmowa podaje oba rodzaje numeru i wskazówkę z referencją w „Zawartość przesyłki”', () => {
    const o = opisRozstrzygniecia(BASE_COURIER_ZAPIS_KEY, REF)
    expect(o.odmowaNumeru).toBe('Podaj numer zamówienia z panelu Base Courier albo numer listu przewozowego (litery i cyfry, bez spacji).')
    expect(o.wskazowka).toContain(`referencją ${REF} w polu „Zawartość przesyłki”`)
  })
})

describe('InPost ShipX: id przesyłki (same cyfry, 1–20)', () => {
  it.each([
    ['1', true],
    [znaki(20), true],
    [znaki(21), false],
    ['', false],
    ['A1', false],
    ['-1', false],
    ['1.0', false],
  ])('%j → %s', (numer, ok) => {
    expect(identyfikatorPoprawny(INPOST_SHIPX_ZAPIS_KEY, numer)).toBe(ok)
  })

  it('reguła po przedrostku obejmuje też moduł podglądu; odmowa „same cyfry”', () => {
    expect(identyfikatorPoprawny('inpost.shipx.v1', znaki(20))).toBe(true)
    expect(identyfikatorPoprawny('inpost.shipx.v1', 'A1')).toBe(false)
    expect(opisRozstrzygniecia(INPOST_SHIPX_ZAPIS_KEY, REF).odmowaNumeru).toBe('Podaj id przesyłki z panelu InPost (same cyfry).')
  })
})

describe('DPD: numer listu (wielkie litery i cyfry, 6–40)', () => {
  it.each([
    [znaki(6), true],
    [znaki(5), false],
    [znaki(40), true],
    [znaki(41), false],
    ['ABC123', true],
    ['abc123', false],
    ['ABC-123', false],
  ])('%j → %s', (numer, ok) => {
    expect(identyfikatorPoprawny(DPD_ZAPIS_KEY, numer)).toBe(ok)
  })

  it('odmowa mówi o wielkich literach i cyfrach', () => {
    expect(opisRozstrzygniecia(DPD_ZAPIS_KEY, REF).odmowaNumeru).toContain('wielkie litery i cyfry')
  })
})

describe('Wysyłam z Allegro: bramka hosta to reguła ogólna (4–60 znaków), kształt UUID sprawdza dopiero moduł', () => {
  it.each([
    [UUID, true],
    [UUID.toUpperCase(), true],
    ['abcd', true],
    ['abc', false],
    [znaki(60, 'a'), true],
    [znaki(61, 'a'), false],
    ['ab_cd', true],
    ['ab.cd', false],
  ])('%j → %s', (numer, ok) => {
    expect(identyfikatorPoprawny(ALLEGRO_WYSYLAM_ZAPIS_KEY, numer)).toBe(ok)
  })

  it('komunikat odmowy wymaga postaci 8-4-4-4-12, także dla modułu podglądu', () => {
    const odmowa = 'Podaj numer przesyłki z panelu Allegro (identyfikator w postaci 8-4-4-4-12 znaków).'
    expect(opisRozstrzygniecia(ALLEGRO_WYSYLAM_ZAPIS_KEY, REF).odmowaNumeru).toBe(odmowa)
    expect(opisRozstrzygniecia('allegro.wysylam.v1', REF).odmowaNumeru).toBe(odmowa)
  })

  it('obecne działanie: numer, który nie jest UUID, przechodzi bramkę hosta (odmowę daje confirmManual modułu)', () => {
    expect(identyfikatorPoprawny(ALLEGRO_WYSYLAM_ZAPIS_KEY, 'A1B2C3D4E5')).toBe(true)
  })
})

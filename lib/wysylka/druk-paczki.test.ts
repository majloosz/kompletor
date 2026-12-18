import { describe, expect, it } from 'vitest'
import { kluczAutomatycznejEtykiety, prefiksRecznejEtykiety } from '@/lib/druk/klucz-etykiety'
import { aktualneZlecenieEtykiety, decyzjaDruku, ETYKIETA_ODLOZONA, ETYKIETA_POTWIERDZONA, oczekujeNaDruk, statusEtykiety } from './druk-paczki'
import { stanDrukuEtykiety } from './stan-druku-etykiety'

// Czysta logika paska „Wydruk etykiety” na stanowisku pakowania (app/(stanowisko)/stanowisko/druk-paczki.tsx).
const teraz = new Date('2026-12-18T10:00:00Z')
const minut = (m: number) => new Date(teraz.getTime() + m * 60_000)

type Z = { id: string; status: 'PRZYGOTOWANIE' | 'OCZEKUJE' | 'OK' | 'BLAD' | 'WYGASLO'; createdAt: Date; expiresAt: Date }
const zlecenie = (id: string, status: Z['status'], createdAt = minut(-5), expiresAt = minut(60)): Z => ({ id, status, createdAt, expiresAt })
const zKluczem = (z: Z, idempotencyKey: string | null, fallback: Z | null = null) => ({ ...z, idempotencyKey, fallback })

const tekst = (z: Z | null) => stanDrukuEtykiety(statusEtykiety(z, teraz))

describe('statusEtykiety + stanDrukuEtykiety: komunikat dla magazyniera', () => {
  it('brak zlecenia', () => {
    expect(statusEtykiety(null, teraz)).toBeNull()
    expect(tekst(null)).toBe('Brak automatycznego zlecenia druku')
  })

  it('oczekiwanie przed terminem pozostaje oczekiwaniem', () => {
    expect(statusEtykiety(zlecenie('a', 'PRZYGOTOWANIE'), teraz)).toBe('PRZYGOTOWANIE')
    expect(statusEtykiety(zlecenie('a', 'OCZEKUJE'), teraz)).toBe('OCZEKUJE')
    expect(tekst(zlecenie('a', 'OCZEKUJE'))).toContain('mogła już zostać wydrukowana')
  })

  it('oczekujące zlecenie po terminie (także dokładnie w chwili terminu) jest wygasłe', () => {
    expect(statusEtykiety(zlecenie('a', 'OCZEKUJE', minut(-500), minut(-1)), teraz)).toBe('WYGASLO')
    expect(statusEtykiety(zlecenie('a', 'PRZYGOTOWANIE', minut(-500), teraz), teraz)).toBe('WYGASLO')
    expect(tekst(zlecenie('a', 'OCZEKUJE', minut(-500), minut(-1)))).toBe('Zlecenie wygasło; sprawdź, czy etykieta została wydrukowana')
  })

  it('wynik końcowy nie zmienia się po terminie', () => {
    expect(statusEtykiety(zlecenie('a', 'OK', minut(-500), minut(-1)), teraz)).toBe('OK')
    expect(statusEtykiety(zlecenie('a', 'BLAD', minut(-500), minut(-1)), teraz)).toBe('BLAD')
  })

  it('przyjęcie przez Windows nie jest opisane jako fizyczny wydruk', () => {
    const t = tekst(zlecenie('a', 'OK'))
    expect(t).toContain('kolejkę Windows')
    expect(t).toContain('sprawdź fizyczny wydruk')
    expect(t).not.toMatch(/wydrukowan|potwierdz/i)
  })

  it('błąd każe sprawdzić drukarkę przed ponowieniem', () => {
    expect(tekst(zlecenie('a', 'BLAD'))).toBe('Błąd lub nieznany wynik; sprawdź drukarkę przed ponowieniem')
  })

  it('oczekujeNaDruk obejmuje tylko stany przed wynikiem', () => {
    expect(oczekujeNaDruk('PRZYGOTOWANIE')).toBe(true)
    expect(oczekujeNaDruk('OCZEKUJE')).toBe(true)
    for (const s of ['OK', 'BLAD', 'WYGASLO', null] as const) expect(oczekujeNaDruk(s)).toBe(false)
  })
})

describe('aktualneZlecenieEtykiety: zlecenie konkretnej przesyłki', () => {
  const sid = 'abc'

  it('bez pasujących zleceń zwraca null', () => {
    expect(aktualneZlecenieEtykiety(sid, [])).toBeNull()
    expect(aktualneZlecenieEtykiety(sid, [zKluczem(zlecenie('x', 'OK'), null)])).toBeNull()
  })

  it('pomija zlecenia innych przesyłek, także o podobnym identyfikatorze', () => {
    const obce = [
      zKluczem(zlecenie('x', 'OK'), kluczAutomatycznejEtykiety('abc1')),
      zKluczem(zlecenie('y', 'OK'), prefiksRecznejEtykiety('abc1') + 'k'),
      zKluczem(zlecenie('z', 'OK'), 'karta-abc'),
    ]
    expect(aktualneZlecenieEtykiety(sid, obce)).toBeNull()
  })

  it('bierze najnowsze spośród automatycznego i ręcznych ponowień', () => {
    const auto = zKluczem(zlecenie('auto', 'BLAD', minut(-10)), kluczAutomatycznejEtykiety(sid))
    const reczne = zKluczem(zlecenie('reczne', 'OCZEKUJE', minut(-1)), prefiksRecznejEtykiety(sid) + 'uuid')
    expect(aktualneZlecenieEtykiety(sid, [reczne, auto])?.id).toBe('reczne')
    expect(aktualneZlecenieEtykiety(sid, [auto, reczne])?.id).toBe('reczne')
  })

  it('przy przekierowaniu na zapasową pokazuje zlecenie zapasowe', () => {
    const zapas = zlecenie('zapas', 'OK', minut(-4))
    const glowne = zKluczem(zlecenie('glowne', 'BLAD', minut(-5)), kluczAutomatycznejEtykiety(sid), zapas)
    expect(aktualneZlecenieEtykiety(sid, [glowne])?.id).toBe('zapas')
  })
})

describe('decyzjaDruku: decyzja operatora dla przesyłki', () => {
  const sid = 'abc'
  const ev = (kind: string, createdAt: Date, shipmentId: unknown = sid) => ({ kind, createdAt, data: { shipmentId } })

  it('bez zdarzeń brak decyzji', () => {
    expect(decyzjaDruku(sid, [], null)).toBeNull()
  })

  it('pomija zdarzenia innej przesyłki i bez danych', () => {
    expect(decyzjaDruku(sid, [ev(ETYKIETA_ODLOZONA, minut(-1), 'inna'), { kind: ETYKIETA_ODLOZONA, createdAt: minut(-1), data: null }], null)).toBeNull()
  })

  it('decyzja sprzed bieżącego zlecenia (np. przed ponowieniem) nie obowiązuje', () => {
    const z = zlecenie('a', 'OK', minut(-2))
    expect(decyzjaDruku(sid, [ev(ETYKIETA_POTWIERDZONA, minut(-3))], z)).toBeNull()
    expect(decyzjaDruku(sid, [ev(ETYKIETA_POTWIERDZONA, minut(-1))], z)).toBe(ETYKIETA_POTWIERDZONA)
  })

  it('bez zlecenia obowiązuje ostatnia decyzja', () => {
    expect(decyzjaDruku(sid, [ev(ETYKIETA_ODLOZONA, minut(-30))], null)).toBe(ETYKIETA_ODLOZONA)
  })
})

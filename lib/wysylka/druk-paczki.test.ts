import { describe, expect, it } from 'vitest'
import { kluczAutomatycznejEtykiety, prefiksRecznejEtykiety } from '@/lib/druk/klucz-etykiety'
import { aktualneZlecenieEtykiety, DECYZJE_DRUKU, decyzjaDruku, drukarkiZapasowe, ETYKIETA_ODLOZONA, ETYKIETA_POTWIERDZONA, ETYKIETA_WZNOWIONA, mozliwePonowienieDruku, oczekujeNaDruk, paczkaOdlozona, statusEtykiety } from './druk-paczki'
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

  it.each(['PRZYGOTOWANIE', 'OCZEKUJE'] as const)('zapasowe w stanie %s blokuje ponowny druk, a późniejsze ręczne ponowienie ma własny wynik', (status) => {
    const zapas = zlecenie('zapas', status, minut(-2), minut(1))
    const auto = zKluczem(zlecenie('auto', 'BLAD', minut(-10)), kluczAutomatycznejEtykiety(sid), zapas)
    const wczesniejsze = zKluczem(zlecenie('wczesniejsze', 'OK', minut(-5)), prefiksRecznejEtykiety(sid) + '1')

    // Liczy się czas zlecenia zapasowego, także gdy wcześniejszy ręczny wydruk ma już wynik OK.
    for (const lista of [[auto, wczesniejsze], [wczesniejsze, auto]]) {
      const aktualne = aktualneZlecenieEtykiety(sid, lista)
      expect(aktualne).toEqual(zapas)
      const paczka = { stan: 'UTWORZONA', etykieta: true, druk: { id: aktualne!.id, status: statusEtykiety(aktualne, teraz), decyzja: null } }
      expect(mozliwePonowienieDruku(paczka, true)).toBe(false)

      // Po wygaśnięciu operator nadal musi sprawdzić fizyczny wydruk i kolejkę Windows.
      paczka.druk.status = statusEtykiety(aktualne, minut(1))
      expect(paczka.druk.status).toBe('WYGASLO')
      expect(mozliwePonowienieDruku(paczka, false)).toBe(false)
      expect(mozliwePonowienieDruku(paczka, true)).toBe(true)
    }

    const ponowienie = zKluczem(zlecenie('ponowienie', 'BLAD', minut(2)), prefiksRecznejEtykiety(sid) + '2')
    const aktualne = aktualneZlecenieEtykiety(sid, [ponowienie, auto, wczesniejsze])
    expect(aktualne).toEqual(ponowienie)
    expect(statusEtykiety(aktualne, minut(3))).toBe('BLAD')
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

  it('wznowienie po odłożeniu jest obowiązującą decyzją', () => {
    expect(decyzjaDruku(sid, [ev(ETYKIETA_WZNOWIONA, minut(-1)), ev(ETYKIETA_ODLOZONA, minut(-30))], null)).toBe(ETYKIETA_WZNOWIONA)
  })
})

describe('paczkaOdlozona: wstrzymanie sprzedaży i numeru przesyłki (decyzja 18.12.2026)', () => {
  const sid = 'abc'
  const ev = (kind: string, createdAt: Date) => ({ kind, createdAt, data: { shipmentId: sid } })
  // atrapa bazy: zdarzenia już posortowane malejąco i przycięte do jednego (jak `take: 1` w zapytaniu)
  const baza = (zdarzenia: ReturnType<typeof ev>[], zlecenia: ReturnType<typeof zKluczem>[] = []) => ({
    orderEvent: { findMany: async (a: { where: { kind: { in: string[] } } }) => zdarzenia.filter((e) => a.where.kind.in.includes(e.kind)).slice(0, 1) },
    printJob: { findMany: async () => zlecenia },
  }) as unknown as Parameters<typeof paczkaOdlozona>[0]

  it('bez decyzji, po potwierdzeniu etykiety i po wznowieniu paczka nie jest wstrzymana', async () => {
    expect(await paczkaOdlozona(baza([]), 'Z', sid)).toBe(false)
    expect(await paczkaOdlozona(baza([ev(ETYKIETA_POTWIERDZONA, minut(-1)), ev(ETYKIETA_ODLOZONA, minut(-5))]), 'Z', sid)).toBe(false)
    expect(await paczkaOdlozona(baza([ev(ETYKIETA_WZNOWIONA, minut(-1)), ev(ETYKIETA_ODLOZONA, minut(-5))]), 'Z', sid)).toBe(false)
  })

  it('obowiązujące odłożenie wstrzymuje, także po wyniku OK wcześniejszego zlecenia', async () => {
    const ok = zKluczem(zlecenie('auto', 'OK', minut(-10)), kluczAutomatycznejEtykiety(sid))
    expect(await paczkaOdlozona(baza([ev(ETYKIETA_ODLOZONA, minut(-5))], [ok]), 'Z', sid)).toBe(true)
    expect(await paczkaOdlozona(baza([ev(ETYKIETA_ODLOZONA, minut(-1)), ev(ETYKIETA_WZNOWIONA, minut(-3))]), 'Z', sid)).toBe(true)
  })

  it('nowe zlecenie druku tej etykiety po odłożeniu zdejmuje wstrzymanie (jak pasek „Wydruk etykiety”)', async () => {
    const ponowienie = zKluczem(zlecenie('reczne', 'OCZEKUJE', minut(-1)), prefiksRecznejEtykiety(sid) + 'uuid')
    expect(await paczkaOdlozona(baza([ev(ETYKIETA_ODLOZONA, minut(-5))], [ponowienie]), 'Z', sid)).toBe(false)
  })

  it('decyzje są tylko o paczce: odłożenie, potwierdzenie, wznowienie', () => {
    expect(DECYZJE_DRUKU).toEqual([ETYKIETA_ODLOZONA, ETYKIETA_POTWIERDZONA, ETYKIETA_WZNOWIONA])
  })
})

describe('mozliwePonowienieDruku: ponowny druk tej samej etykiety', () => {
  type P = Parameters<typeof mozliwePonowienieDruku>[0]
  const paczka = (druk: Partial<P['druk']> = {}, p: Partial<Omit<P, 'druk'>> = {}): P => ({
    stan: 'UTWORZONA', etykieta: true, ...p, druk: { id: 'wydruk', status: 'BLAD', decyzja: null, ...druk },
  })

  it('przy znanym zleceniu najpierw trzeba sprawdzić, czy etykieta już wyszła', () => {
    for (const status of ['BLAD', 'WYGASLO', 'OK'] as const) {
      expect(mozliwePonowienieDruku(paczka({ status }), false)).toBe(false)
      expect(mozliwePonowienieDruku(paczka({ status }), true)).toBe(true)
    }
  })

  it('bez żadnego zlecenia można od razu wydrukować istniejącą etykietę', () => {
    expect(mozliwePonowienieDruku(paczka({ id: null, status: null }), false)).toBe(true)
  })

  it('zlecenie w toku blokuje ponowienie nawet po sprawdzeniu', () => {
    expect(mozliwePonowienieDruku(paczka({ status: 'OCZEKUJE' }), true)).toBe(false)
    expect(mozliwePonowienieDruku(paczka({ status: 'PRZYGOTOWANIE' }), true)).toBe(false)
  })

  it('potwierdzona etykieta na paczce kończy ponawianie; odłożenie do wyjaśnienia nie', () => {
    expect(mozliwePonowienieDruku(paczka({ decyzja: ETYKIETA_POTWIERDZONA }), true)).toBe(false)
    expect(mozliwePonowienieDruku(paczka({ decyzja: ETYKIETA_ODLOZONA }), true)).toBe(true)
  })

  it('bez pobranej etykiety albo dla nieaktywnej przesyłki nie ma czego ponawiać', () => {
    expect(mozliwePonowienieDruku(paczka({}, { etykieta: false }), true)).toBe(false)
    expect(mozliwePonowienieDruku(paczka({}, { stan: 'ANULOWANA' }), true)).toBe(false)
  })
})

describe('drukarkiZapasowe: wybór drukarki zapasowej', () => {
  const st = (id: string, agentDziala: boolean, drukarki: { rola: string; nazwa: string; stan: string }[]) => ({ id, name: `St ${id}`, agentDziala, drukarki })

  it('pomija drukarkę bieżącego zlecenia, niedostępne i stanowiska bez działającego agenta', () => {
    const lista = [
      st('a', true, [{ rola: 'etykiety', nazwa: 'Zebra', stan: 'DOSTEPNA' }, { rola: 'etykiety2', nazwa: 'Zebra 2', stan: 'DOSTEPNA' }, { rola: 'a4', nazwa: 'Laser', stan: 'OFFLINE' }]),
      st('b', true, [{ rola: 'etykiety', nazwa: 'Zebra B', stan: 'DOSTEPNA' }]),
      st('c', false, [{ rola: 'etykiety', nazwa: 'Zebra C', stan: 'DOSTEPNA' }]),
    ]
    expect(drukarkiZapasowe(lista, { stationId: 'a', rola: 'etykiety' })).toEqual([
      { id: 'a:etykiety2', nazwa: 'St a, Zebra 2' },
      { id: 'b:etykiety', nazwa: 'St b, Zebra B' },
    ])
  })

  it('bez celu zlecenia każda dostępna drukarka jest zapasowa; brak listy = brak zapasowych', () => {
    expect(drukarkiZapasowe([st('a', true, [{ rola: 'etykiety', nazwa: 'Zebra', stan: 'DOSTEPNA' }])], null)).toHaveLength(1)
    expect(drukarkiZapasowe(null, null)).toEqual([])
  })
})

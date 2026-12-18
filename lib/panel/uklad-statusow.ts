import type { Carrier, OrderStatus } from '@prisma/client'
import { STATUS_BLAD, STATUS_GENEROWANIE_DOKUMENTU } from '../rdzen/statusy-zk'
import { DOMYSLNE_STATUSY, STATUS_ZAMOWIENIA, type KolorStatusu } from './statusy'

export interface S {
  klucz: string // React key
  key: string
  name: string
  customerName: string
  color: string
  group: string // klucz grupy, odnośnik nowej albo ''
  baseStatus: OrderStatus
  carriers: Carrier[]
  active: boolean
  zamowienia: number
}
export interface G {
  klucz: string
  key: string
  ref: string
  name: string
  collapsed: boolean
}

const nazwa = (s: string) => s.trim().toLocaleLowerCase('pl')

export function ukladStatusow(s: S[], g: G[]): { statusy: S[]; grupy: G[] } {
  const grupy: G[] = []
  const statusy: S[] = []
  const pozostale = new Set(s.filter((x) => !['BLAD_REZERWACJI', 'BLAD_DOKUMENTU'].includes(x.key)))
  const znajdz = (name: string) => [...pozostale].find((x) => nazwa(x.name) === nazwa(name))
  function grupa(name: string) {
    let i = grupy.length
    while ([...g, ...grupy].some((x) => x.ref === `preset-${i}`)) i++
    const ref = `preset-${i}`
    const wpis = g.find((x) => nazwa(x.name) === nazwa(name)) ?? { klucz: ref, key: '', ref, name, collapsed: false }
    grupy.push(wpis)
    return wpis.key || wpis.ref
  }
  const realizacja = grupa('Do realizacji')
  const techniczne = grupa('Techniczne')
  const magazyn = grupa('Magazyn')

  function dodaj(baseStatus: OrderStatus, group: string, name = STATUS_ZAMOWIENIA[baseStatus].etykieta, carriers: Carrier[] = [], color?: KolorStatusu) {
    const wzor = DOMYSLNE_STATUSY.find((x) => x.baseStatus === baseStatus)!
    const kluczTechniczny = name === 'Błąd' ? STATUS_BLAD : name === 'Generowanie dokumentu' ? STATUS_GENEROWANIE_DOKUMENTU : null
    const wpis = (kluczTechniczny ? s.find((x) => x.key === kluczTechniczny) : undefined) ?? znajdz(name) ?? (name === 'Do realizacji Pozostałe' ? znajdz('Do realizacji') : undefined)
    if (wpis) pozostale.delete(wpis)
    statusy.push({
      klucz: `uklad-${name}`, key: '', customerName: '', color: color ?? wzor.color, zamowienia: 0,
      ...wpis, baseStatus, group, name, carriers, active: true,
    })
  }

  dodaj('NOWE', '')
  dodaj('DO_REALIZACJI', realizacja, 'Do realizacji DPD', ['DPD', 'DPD_EMPIK'])
  dodaj('DO_REALIZACJI', realizacja, 'Do realizacji InPost', ['PACZKOMATY', 'INPOST_KURIER'])
  dodaj('DO_REALIZACJI', realizacja, 'Do realizacji Pozostałe')
  dodaj('DO_REALIZACJI', realizacja, 'Do realizacji One')
  // przewoźnik DHL (kurier DHL Parcel); Allegro „DHL BOX” / „Kurier DHL” z Wysyłam z Allegro ma przewoźnika ALLEGRO i tu nie trafia
  dodaj('DO_REALIZACJI', realizacja, 'Do realizacji DHL', ['DHL'])
  dodaj('DO_REALIZACJI', techniczne, 'ZK')
  dodaj('DO_REALIZACJI', techniczne, 'Utworzono ZK')
  dodaj('DO_REALIZACJI', techniczne, 'Błąd', [], 'czerwony')
  dodaj('DO_WYSLANIA', magazyn)
  dodaj('DO_WYJASNIENIA', techniczne)
  dodaj('DO_WYJASNIENIA', techniczne, 'Błąd importu', [], 'czerwony')
  dodaj('DO_WYJASNIENIA', techniczne, 'Błąd etykiety', [], 'czerwony')
  dodaj('WYSLANE', techniczne)
  for (const { baseStatus } of DOMYSLNE_STATUSY) {
    if (!statusy.some((x) => x.baseStatus === baseStatus)) dodaj(baseStatus, magazyn)
  }
  dodaj('SPAKOWANE', techniczne, 'Generowanie dokumentu')
  return { statusy: [...statusy, ...pozostale], grupy: [...grupy, ...g.filter((x) => !grupy.includes(x))] }
}

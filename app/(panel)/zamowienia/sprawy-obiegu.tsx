import Link from 'next/link'
import { Baner } from '@/app/ui'
import type { Permission } from '@/lib/auth/uprawnienia'
import { when } from '@/lib/panel/format'
import type { SprawaObiegu } from '@/lib/panel/sprawy-obiegu'
import type { SprawyZamowienia } from '@/lib/panel/sprawy-obiegu-dane'

export function CzasSprawy({ od, now }: { od: Date; now: Date }) {
  const min = Math.max(0, Math.floor((now.getTime() - od.getTime()) / 60_000))
  const czas = min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} godz. ${min % 60} min` : `${Math.floor(min / 1440)} d. ${Math.floor(min % 1440 / 60)} godz.`
  return <time dateTime={od.toISOString()} title={when(od, now)}>{czas}</time>
}

function czynnosc(s: SprawaObiegu, p: ReadonlySet<Permission>, href: string): { tekst: string; href: string } | string {
  switch (s.rodzaj) {
    case 'sku':
      return p.has('zamowienia.edycja_pozycji') || p.has('produkty.dodawanie')
        ? { tekst: 'Sprawdź powiązanie SKU', href: `${href}#pozycje` } : 'Przekaż do osoby, która powiąże produkt.'
    case 'res':
      return p.has('zamowienia.faktury') ? { tekst: 'Sprawdź istniejącą rezerwację w Fakturowni', href } : 'Przekaż do biura.'
    case 'termin':
      return p.has('pakowanie.stanowisko') ? { tekst: 'Sprawdź najpilniejsze zamówienia', href: '/pakowanie?kolejnosc=pilne' } : 'Przekaż do magazynu.'
    case 'nadanie':
      return p.has('pakowanie.stanowisko') ? { tekst: 'Sprawdź przesyłkę u przewoźnika', href: `${href}#h-przesylki` } : 'Przekaż do magazynu.'
    case 'gabaryt':
      return p.has('pakowanie.stanowisko') ? { tekst: 'Otwórz zgłoszenie przy przesyłce', href: `${href}#h-przesylki` } : 'Przekaż do magazynu.'
    case 'druk':
      return p.has('pakowanie.stanowisko') ? { tekst: 'Sprawdź wydruk etykiety, otwórz przesyłkę', href: `${href}#h-przesylki` } : 'Przekaż do magazynu.'
    case 'sprzedaz':
      return p.has('zamowienia.faktury') ? { tekst: 'Sprawdź istniejącą sprzedaż i WZ w Fakturowni', href } : 'Przekaż do biura.'
    case 'pdf':
      return p.has('zamowienia.faktury') ? { tekst: 'Otwórz dokument sprzedaży i sprawdź PDF', href } : 'Przekaż do biura.'
    case 'allegro':
      return p.has('zamowienia.faktury') ? { tekst: 'Sprawdź dokumenty zamówienia w Allegro przed ponowieniem', href } : 'Przekaż do biura.'
    case 'ksef':
      return p.has('zamowienia.faktury') ? { tekst: 'Sprawdź status istniejącego dokumentu w KSeF', href } : 'Przekaż do biura.'
  }
}

export function SzczegolySprawy({ s, now, permissions, href }: { s: SprawaObiegu; now: Date; permissions: ReadonlySet<Permission>; href: string }) {
  const akcja = czynnosc(s, permissions, href)
  return (
    <div className="small">
      <strong>{s.powod}</strong>
      <div>{s.etap} · oczekuje <CzasSprawy od={s.od} now={now} /></div>
      {typeof akcja === 'string' ? akcja : <Link href={akcja.href}>{akcja.tekst}</Link>}
    </div>
  )
}

export function SprawyDrukarek({ zamowienia, widoczne, now, permissions }: {
  zamowienia: Iterable<SprawyZamowienia>; widoczne: ReadonlySet<string>; now: Date; permissions: ReadonlySet<Permission>
}) {
  const grupy = new Map<string, { nazwa: string; widoczna: boolean; paczki: { id: string; etykieta: string; s: SprawaObiegu }[] }>()
  for (const o of zamowienia) for (const s of o.sprawy) {
    const druk = s.drukarka
    if (!druk) continue
    const grupa = grupy.get(druk.klucz) ?? { nazwa: druk.nazwa, widoczna: false, paczki: [] }
    grupa.widoczna ||= widoczne.has(o.id)
    grupa.paczki.push({ id: o.id, etykieta: `${o.numer} · paczka ${druk.paczka}`, s })
    grupy.set(druk.klucz, grupa)
  }
  return (
    <>
      {[...grupy].filter(([, g]) => g.widoczna).map(([klucz, g]) => (
        <Baner key={klucz} ton="uwaga" tytul={`Problem z drukiem · ${g.nazwa}`}>
          <details>
            <summary>{g.paczki.length} paczek czeka na sprawdzenie wydruku</summary>
            <ul>
              {g.paczki.map((p) => (
                <li key={`${p.id}:${p.etykieta}`}>
                  <Link href={`/zamowienia/${p.id}#h-przesylki`}>{p.etykieta}</Link>
                  <SzczegolySprawy s={p.s} now={now} permissions={permissions} href={`/zamowienia/${p.id}`} />
                </li>
              ))}
            </ul>
          </details>
        </Baner>
      ))}
    </>
  )
}

import Link from 'next/link'
import { Karta, PrzyciskPotwierdz } from '@/app/ui'
import { kluczWiersza, type odczytajPublikacje, type PozycjaPublikacji } from '@/lib/oferty/publikacja-masowa'
import type { PodgladWierszaAllegro } from '@/lib/oferty/masowo'
import { ponowWeryfikacjeOfert, publikujGotoweOferty } from '../../akcje-oferty'

const STANY = { CZEKA: 'Czeka', SPRAWDZ: 'Oczekuje na potwierdzenie', OPUBLIKOWANA: 'Opublikowana', BLAD: 'Wymaga działania' }

type Publikacja = Awaited<ReturnType<typeof odczytajPublikacje>>

export function PublikacjaAllegro({ id, gotowe, publikacja, konto }: { id: string; gotowe?: PodgladWierszaAllegro[]; publikacja: Publikacja; konto: (klucz: string) => string }) {
  const wiersze: (PodgladWierszaAllegro | PozycjaPublikacji)[] = publikacja?.pozycje ?? gotowe ?? []
  if (!wiersze.length) return null
  const czekaja = publikacja?.pozycje.some(w => w.statusPublikacji === 'CZEKA')
  return (
    <Karta tytul={publikacja ? 'Wynik publikacji na Allegro' : 'Oferty Allegro do publikacji'}>
      <form action={publikujGotoweOferty.bind(null, id)}>
        <table className="tbl cards">
          <caption className="sr">Pozycje partii Allegro</caption>
          <thead><tr>{!publikacja && <th scope="col">Wybierz</th>}<th scope="col">Oferta</th><th scope="col">Konto</th><th scope="col">Kategoria i parametry</th><th scope="col">Cena i stan</th>{publikacja && <th scope="col">Wynik</th>}</tr></thead>
          <tbody>{wiersze.map(w => (
            <tr key={kluczWiersza(w)}>
              {!publikacja && <td data-label="Wybierz"><input type="checkbox" name="oferty" value={kluczWiersza(w)} aria-label={`${w.tytul}, ${konto(w.klucz)}`} /></td>}
              <td data-label="Oferta"><Link href={`/produkty/${w.productId}/publikacja`}>{w.tytul}</Link></td>
              <td data-label="Konto">{konto(w.klucz)}</td>
              <td data-label="Kategoria i parametry">{w.kategoria}{w.parametry.length > 0 && <details><summary>Parametry</summary><ul className="plain">{w.parametry.map((p, i) => <li key={`${p.nazwa}-${i}`}>{p.nazwa} · {p.wartosc}</li>)}</ul></details>}</td>
              <td data-label="Cena i stan">{w.cena} · {w.stan} szt.</td>
              {'statusPublikacji' in w && <td data-label="Wynik">{STANY[w.statusPublikacji]}<br />{w.komunikat}{w.offerId && <div>Oferta {w.offerId}</div>}</td>}
            </tr>
          ))}</tbody>
        </table>
        {!publikacja && <PrzyciskPotwierdz wariant="glowny" tytul="Opublikować zaznaczone oferty Allegro?" pytanie="Zatwierdzone oferty staną się aktywne na kontach wskazanych w tabeli." tak="Opublikuj">Opublikuj zaznaczone</PrzyciskPotwierdz>}
      </form>
      {publikacja?.status === 'PARTIAL' && (czekaja || publikacja.pozycje.some(w => w.statusPublikacji === 'SPRAWDZ')) && (
        <form action={ponowWeryfikacjeOfert.bind(null, id)}><button type="submit" className="btn">{czekaja ? 'Kontynuuj publikację' : 'Sprawdź wynik ponownie'}</button></form>
      )}
    </Karta>
  )
}

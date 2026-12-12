'use client'

import { useId, useState, useTransition } from 'react'
import { Przycisk, PrzyciskPotwierdz, Wybor } from '@/app/ui'
import { pobierzRozniceOferty, zastosujZmianyOferty, sprawdzZmianyOferty } from './akcje'

type Roznice = Extract<Awaited<ReturnType<typeof pobierzRozniceOferty>>, { ok: true }>

export function EdycjaAllegro({ productId, klucz, oferty }: { productId: string; klucz: string; oferty: string[] }) {
  const idPola = useId()
  const [id, setId] = useState(oferty[0]!)
  const [podglad, ustawPodglad] = useState<Roznice | null>(null)
  const [operacja, ustawOperacje] = useState<string>()
  const [komunikat, ustawKomunikat] = useState('')
  const [trwa, start] = useTransition()
  return (
    <div className="pub-reczne">
      <h3 className="small">Aktualizuj ofertę Allegro z karty produktu</h3>
      <Wybor id={idPola} etykieta="Oferta Allegro" opcje={oferty.map(wartosc => ({ wartosc, etykieta: wartosc }))} value={id} disabled={trwa} onChange={e => {
        setId(e.target.value)
        ustawPodglad(null)
        ustawOperacje(undefined)
        ustawKomunikat('')
      }} />
      <div className="actions">
        <Przycisk rozmiar="sm" ladowanie={trwa} onClick={() => start(async () => {
          const wynik = await pobierzRozniceOferty(productId, klucz, id)
          ustawPodglad(wynik.ok ? wynik : null)
          ustawKomunikat(wynik.ok ? wynik.roznice.length ? '' : 'Tytuł i opis są zgodne z ofertą.' : wynik.komunikat)
        })}>Pokaż różnice</Przycisk>
      </div>
      {podglad?.roznice.length ? <>
        <table className="tbl cards small">
          <caption className="sr">Podgląd zmian oferty {id}</caption>
          <thead><tr><th scope="col">Pole</th><th scope="col">Obecnie w Allegro</th><th scope="col">Po zmianie</th></tr></thead>
          <tbody>{podglad.roznice.map(r => <tr key={r.pole}><th scope="row">{r.pole}</th><td data-label="Obecnie">{r.teraz}</td><td data-label="Po zmianie">{r.poZmianie}</td></tr>)}</tbody>
        </table>
        <form action={() => start(async () => {
          const w = await zastosujZmianyOferty(productId, klucz, id, podglad.potwierdzenie)
          ustawKomunikat(w.komunikat)
          ustawOperacje(w.operacja)
          ustawPodglad(null)
        })}>
          <PrzyciskPotwierdz tytul="Zapisać pokazane zmiany?" pytanie={`Kompletor zaktualizuje zaznaczoną ofertę Allegro ${id}.`} tak="Zapisz w Allegro" ladowanie={trwa}>
            Zapisz zmiany
          </PrzyciskPotwierdz>
        </form>
      </> : null}
      {operacja && <Przycisk rozmiar="sm" ladowanie={trwa} onClick={() => start(async () => {
        const w = await sprawdzZmianyOferty(productId, klucz, id, operacja)
        ustawKomunikat(w.komunikat)
        if (w.ok) ustawOperacje(undefined)
      })}>Sprawdź wynik zmiany</Przycisk>}
      {komunikat && <p role="status" className="small">{komunikat}</p>}
    </div>
  )
}

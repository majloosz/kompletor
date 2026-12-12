'use client'

import { useActionState, useState } from 'react'
import type { podgladKorekty } from '@/lib/wysylka/korekta-etykiety-dane'
import { korektaGabarytuAkcja } from './korekta-gabarytu-akcja'

type Dane = NonNullable<Awaited<ReturnType<typeof podgladKorekty>>>

export function KorektaGabarytu({ orderId, shipmentId, dane }: { orderId: string; shipmentId: string; dane: Dane }) {
  const [profilId, ustawProfil] = useState('')
  const [blad, zapisz, trwa] = useActionState(korektaGabarytuAkcja.bind(null, orderId, shipmentId), null)
  const p = dane.zgloszenie ?? dane.profile.find((profil) => profil.id === profilId)
  const dotychczasowy = dane.dotychczasowy
  return (
    <details className="kz-droga-historia" open={!!dane.zgloszenie || undefined}>
      <summary>{dane.zgloszenie ? 'Zmiana gabarytu do wyjaśnienia' : 'Zmień gabaryt przesyłki'}</summary>
      <form action={zapisz}>
        <p>Dotychczasowy gabaryt {dotychczasowy.gabaryt ?? 'nieznany'}{dotychczasowy.wagaKg !== null && `, ${dotychczasowy.wagaKg} kg`}{dotychczasowy.numer && `, numer ${dotychczasowy.numer}`}.</p>
        {dotychczasowy.profil && <p>Dotychczasowy profil {dotychczasowy.profil.nazwa}, {dotychczasowy.profil.lengthCm} × {dotychczasowy.profil.widthCm} × {dotychczasowy.profil.heightCm} cm.</p>}
        {!dane.zgloszenie && dane.profile.length > 0 && (
          <label>
            Nowy profil <select className="input" name="profilId" value={profilId} onChange={(e) => ustawProfil(e.target.value)} required>
              <option value="">Wybierz profil paczki</option>
              {dane.profile.map((profil) => <option value={profil.id} key={profil.id}>{profil.nazwa}</option>)}
            </select>
          </label>
        )}
        {p && <p>Nowy profil {p.nazwa}, {p.lengthCm} × {p.widthCm} × {p.heightCm} cm, {p.weightG / 1000} kg.</p>}
        {!dane.zgloszenie && dane.profile.length === 0 && <p>Dodaj profil paczki dla {dane.kontrakt.operator} w ustawieniach przewoźników.</p>}
        {dane.stan === 'DOTYCHCZASOWA' && (
          <>
            <p>Sprawdź u przewoźnika, czy przyjmie zmianę i jaka będzie opłata. Zgłoszenie otwiera sprawę w widoku „Wymaga działania”.</p>
            {dane.kontrakt.anuluje && <p>Anulowanie w Kompletorze jest dostępne dla obsługiwanych usług i przed przekazaniem paczki oraz rozpoczęciem obiegu dokumentu. Zaczekaj na potwierdzenie przewoźnika.</p>}
          </>
        )}
        {dane.stan === 'CZEKA_NA_NOWA' && <p>Dotychczasowa etykieta jest anulowana. Sprawa czeka na nową etykietę i potwierdzony numer nadania.</p>}
        {dane.stan === 'NOWA_GOTOWA' && <p>Nowy numer nadania {dane.nowyNumer}. Sprawdź numer na paczce i w kanale przed zamknięciem sprawy.</p>}
        {blad && <p role="alert">{blad}</p>}
        {!dane.zgloszenie && p && <button className="btn small" disabled={trwa}>Zgłoś zmianę gabarytu</button>}
        {dane.zgloszenie && dane.stan === 'DOTYCHCZASOWA' && <button className="btn small" name="zakoncz" value="dotychczasowa" disabled={trwa}>Zostaje dotychczasowa etykieta</button>}
        {dane.zgloszenie && dane.stan === 'NOWA_GOTOWA' && <button className="btn small" name="zakoncz" value="nowa" disabled={trwa}>Zamknij po sprawdzeniu nowej etykiety</button>}
      </form>
    </details>
  )
}

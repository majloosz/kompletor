'use client'

import { useActionState } from 'react'
import { Karta, PoleLiczbowe, PoleTekstowe, Przelacznik, Przycisk, Wybor } from '@/app/ui'
import { LIMIT_PROFILI_PACZEK, OPERATORZY_PROFILU, type ProfilPaczki } from '@/lib/wysylka/profil-paczki'
import { zapiszProfil } from './akcje-profilu'

const operatorzy = [
  { wartosc: '', etykieta: 'Wszystkie obsługiwane moduły' },
  ...Object.entries(OPERATORZY_PROFILU).map(([wartosc, etykieta]) => ({ wartosc, etykieta })),
]
const pola = [
  { nazwa: 'lengthCm', etykieta: 'Długość', jednostka: 'cm' },
  { nazwa: 'widthCm', etykieta: 'Szerokość', jednostka: 'cm' },
  { nazwa: 'heightCm', etykieta: 'Wysokość', jednostka: 'cm' },
  { nazwa: 'weightG', etykieta: 'Waga (puste pole oblicza wagę gabarytową w górę do pełnych kg)', jednostka: 'g' },
] as const

export function FormularzProfiluPaczki({ profile }: { profile: ProfilPaczki[] }) {
  return (
    <Karta tytul="Przyciski paczek" opis="Na karcie zamówienia i stanowisku pakowania pojawią się przyciski zgodne z regułą wysyłki zamówienia. Kompletor porównuje wagę wpisaną lub obliczoną z wymiarów dla danej usługi ze znaną wagą produktów i wybiera większą.">
      {profile.map((profil) => (
        <details key={profil.id} className="ui-zaawansowane">
          <summary>{profil.nazwa} · {profil.lengthCm}×{profil.widthCm}×{profil.heightCm} cm · {profil.wagaGabarytowa ? 'waga gabarytowa' : `${profil.weightG} g`}{profil.ukryty ? ' · ukryty' : ''}</summary>
          <FormularzProfilu profil={profil} />
        </details>
      ))}
      {profile.length < LIMIT_PROFILI_PACZEK && (
        <details className="ui-zaawansowane" open={profile.length === 0}>
          <summary>Dodaj przycisk paczki</summary>
          <FormularzProfilu />
        </details>
      )}
    </Karta>
  )
}

function FormularzProfilu({ profil }: { profil?: ProfilPaczki }) {
  const [stan, akcja, trwa] = useActionState(zapiszProfil, { komunikat: '' })
  const id = `profil-paczki-${profil?.id ?? 'nowy'}`
  return (
    <form action={akcja} aria-label={profil ? `Edytuj przycisk ${profil.nazwa}` : 'Dodaj przycisk paczki'} className="stack">
      {profil && <input type="hidden" name="id" value={profil.id} />}
      <PoleTekstowe id={`${id}-nazwa`} name="nazwa" etykieta="Nazwa przycisku" required maxLength={60} defaultValue={profil?.nazwa} />
      <Wybor id={`${id}-operator`} name="operator" etykieta="Pokaż dla modułu" opcje={operatorzy} defaultValue={profil?.operator ?? ''} />
      {pola.map(({ nazwa, etykieta, jednostka }) => (
        <PoleLiczbowe key={nazwa} id={`${id}-${nazwa}`} name={nazwa} etykieta={etykieta} jednostka={jednostka} min={0.01} max={100_000} step="any" required={nazwa !== 'weightG'} defaultValue={nazwa === 'weightG' && profil?.wagaGabarytowa ? undefined : profil?.[nazwa]} />
      ))}
      {profil && <Przelacznik id={`${id}-ukryty`} name="ukryty" etykieta="Ukryj przycisk" defaultChecked={profil.ukryty} />}
      <div>
        <Przycisk type="submit" ladowanie={trwa}>{profil ? 'Zapisz przycisk' : 'Dodaj przycisk'}</Przycisk>
      </div>
      {stan.komunikat && <p role="status">{stan.komunikat}</p>}
    </form>
  )
}

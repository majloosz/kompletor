'use client'

import { useActionState } from 'react'
import { Karta } from '@/app/ui'
import type { ProfilPaczki } from '@/lib/wysylka/profil-paczki'
import { zapiszProfil } from './akcje-profilu'

export function FormularzProfiluPaczki({ profil }: { profil: ProfilPaczki | null }) {
  const [stan, akcja, trwa] = useActionState(zapiszProfil, { komunikat: '' })
  return (
    <Karta tytul="Profil paczki" opis="Zapisz wymiary i wagę rzeczywistej paczki. Profil nie wybiera przewoźnika ani pobrania.">
      <form action={akcja} aria-label="Profil paczki">
        <label>Długość (cm) <input name="lengthCm" type="number" min="0.01" step="0.01" required defaultValue={profil?.lengthCm ?? 25} /></label>{' '}
        <label>Szerokość (cm) <input name="widthCm" type="number" min="0.01" step="0.01" required defaultValue={profil?.widthCm ?? 25} /></label>{' '}
        <label>Wysokość (cm) <input name="heightCm" type="number" min="0.01" step="0.01" required defaultValue={profil?.heightCm ?? 8} /></label>{' '}
        <label>Waga (g) <input name="weightG" type="number" min="1" step="1" required defaultValue={profil?.weightG ?? ''} /></label>{' '}
        <button type="submit" disabled={trwa}>Zapisz profil</button>
        <p role="status">{stan.komunikat}</p>
      </form>
    </Karta>
  )
}

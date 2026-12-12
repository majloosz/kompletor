'use client'

import { useEffect, useState } from 'react'
import { minutesUntil } from '@/lib/pakowanie/harmonogram'

export function Odliczanie({ doMs, terazMs, doOdbioru }: { doMs: number; terazMs: number; doOdbioru: boolean }) {
  const [teraz, ustawTeraz] = useState(terazMs)
  useEffect(() => {
    const aktualizuj = () => ustawTeraz(Date.now())
    aktualizuj()
    const timer = window.setInterval(aktualizuj, 15_000)
    return () => window.clearInterval(timer)
  }, [])
  const pozostalo = minutesUntil(new Date(doMs), new Date(teraz))
  const minuty = Math.abs(pozostalo)
  const czas = minuty < 60 ? `${minuty} min` : `${Math.floor(minuty / 60)} godz. ${minuty % 60} min`
  const opis = pozostalo < 0 ? 'po czasie' : doOdbioru ? 'do odbioru' : 'do nadania'
  return <span className="mono">{opis} {czas}</span>
}

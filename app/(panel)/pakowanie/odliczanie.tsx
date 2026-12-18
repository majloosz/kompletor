'use client'

import { useEffect, useState } from 'react'
import { opisOdliczania } from '@/lib/pakowanie/odliczanie'

export function Odliczanie({ doMs, terazMs, doOdbioru }: { doMs: number; terazMs: number; doOdbioru: boolean }) {
  const [teraz, ustawTeraz] = useState(terazMs)
  useEffect(() => {
    const aktualizuj = () => ustawTeraz(Date.now())
    aktualizuj()
    const timer = window.setInterval(aktualizuj, 15_000)
    return () => window.clearInterval(timer)
  }, [])
  return <span className="mono">{opisOdliczania(doMs, teraz, doOdbioru)}</span>
}

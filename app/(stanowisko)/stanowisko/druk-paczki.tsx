'use client'
import { useCallback, useEffect, useState } from 'react'
import { useStanowiskaDruku } from '@/app/(panel)/_komponenty/druk'
import { zapamietaneStanowisko } from '@/app/(panel)/_komponenty/nadanie-przesylki'
import { drukarkiZapasowe, mozliwePonowienieDruku, oczekujeNaDruk, ETYKIETA_ODLOZONA, ETYKIETA_POTWIERDZONA, ETYKIETA_WZNOWIONA, POWOD_WSTRZYMANIA_ODLOZONEJ } from '@/lib/wysylka/druk-paczki'
import { ponowDrukPaczki, stanDrukuPaczki, zapiszDecyzjeDruku } from './akcje-druku'
import { kluczOperacji } from './polaczenie'

export function DrukPaczki({ orderId, onRozwiazane, onSiec }: { orderId: string; onRozwiazane?: () => void; onSiec: () => void }) {
  const stanowiska = useStanowiskaDruku(30_000)
  const [paczka, setPaczka] = useState<Awaited<ReturnType<typeof stanDrukuPaczki>>>(null)
  const [zajety, setZajety] = useState(false)
  const [komunikat, setKomunikat] = useState<string | null>(null)
  const [sprawdzono, setSprawdzono] = useState(false)
  const [zapasowa, setZapasowa] = useState('')
  const odswiez = useCallback(async () => {
    try {
      setPaczka(await stanDrukuPaczki(orderId))
    } catch {
      onSiec()
    }
  }, [orderId, onSiec])

  useEffect(() => {
    void odswiez()
    const timer = setInterval(() => void odswiez(), 3500)
    return () => clearInterval(timer)
  }, [odswiez])

  useEffect(() => setSprawdzono(false), [paczka?.druk.id])

  const wykonaj = async (dzialanie: () => Promise<string | null>) => {
    setZajety(true)
    try {
      setKomunikat(await dzialanie())
      await odswiez()
    } catch {
      onSiec()
    } finally {
      setZajety(false)
    }
  }

  if (!paczka) return null
  const { druk } = paczka
  const wybrane = zapamietaneStanowisko(stanowiska)
  const oczekuje = oczekujeNaDruk(druk.status)
  const doPonowienia = mozliwePonowienieDruku(paczka, sprawdzono)
  const zapasowe = drukarkiZapasowe(stanowiska, druk.cel)
  const decyzja = (d: 'odloz' | 'potwierdz' | 'wznow') => wykonaj(async () => {
    if (!await zapiszDecyzjeDruku(orderId, paczka.id, d)) return 'Nie udało się zapisać decyzji dla tej przesyłki.'
    onRozwiazane?.()
    return null
  })
  const zlec = (cel: string, rola?: string) => wykonaj(() => ponowDrukPaczki({ orderId, shipmentId: paczka.id, stationId: cel, rola, sprawdzono, klucz: kluczOperacji() }))

  return (
    <section className="st-pasek info" aria-label="Wydruk etykiety przesyłki">
      <p role="status"><b>Wydruk etykiety {paczka.numer ?? ''}</b> · {druk.tekst}</p>
      {druk.cel && <p>{druk.cel.nazwa} · {druk.cel.drukarka} · {druk.cel.agentDziala ? (druk.cel.drukarkaStan === 'DOSTEPNA' ? 'drukarka dostępna' : 'drukarka niedostępna') : 'program druku nie odpowiada'}</p>}
      {druk.szczegoly && druk.status !== 'OK' && <p>{druk.szczegoly}</p>}
      {druk.decyzja === ETYKIETA_ODLOZONA && <p>{POWOD_WSTRZYMANIA_ODLOZONEJ}</p>}
      {druk.decyzja === ETYKIETA_WZNOWIONA && <p>Paczka wznowiona po wyjaśnieniu.</p>}
      {druk.decyzja === ETYKIETA_POTWIERDZONA && <p>Potwierdzono fizyczną etykietę na paczce.</p>}
      {komunikat && <p role="alert">{komunikat}</p>}
      <div className="st-zapisane-akcje">
        <button type="button" className="btn small" disabled={zajety} onClick={() => void odswiez()}>Sprawdź kolejkę druku</button>
        {paczka.etykieta && druk.decyzja !== ETYKIETA_POTWIERDZONA && <button type="button" className="btn small" disabled={zajety} onClick={() => void decyzja('potwierdz')}>Etykieta jest na paczce</button>}
        {druk.decyzja !== ETYKIETA_ODLOZONA && druk.decyzja !== ETYKIETA_POTWIERDZONA && <button type="button" className="btn small" disabled={zajety} onClick={() => void decyzja('odloz')}>Odłóż paczkę do wyjaśnienia</button>}
        {druk.decyzja === ETYKIETA_ODLOZONA && <button type="button" className="btn small" disabled={zajety} onClick={() => void decyzja('wznow')}>Wznów paczkę</button>}
      </div>
      {!!druk.id && !oczekuje && druk.decyzja !== ETYKIETA_POTWIERDZONA && (
        <label><input type="checkbox" checked={sprawdzono} onChange={(e) => setSprawdzono(e.target.checked)} /> Sprawdziłem wydruk i kolejkę Windows. Potrzebuję tej etykiety.</label>
      )}
      {paczka.etykieta && !oczekuje && druk.decyzja !== ETYKIETA_POTWIERDZONA && (
        <div className="st-zapisane-akcje">
          {wybrane && <button type="button" className="btn small" disabled={zajety || !doPonowienia} onClick={() => void zlec(wybrane)}>{druk.id ? 'Ponów wydruk tej etykiety' : 'Wydrukuj tę etykietę'}</button>}
          {!!zapasowe.length && (
            <>
              <select aria-label="Drukarka zapasowa" value={zapasowa} onChange={(e) => setZapasowa(e.target.value)}>
                <option value="">Wybierz drukarkę zapasową</option>
                {zapasowe.map((d) => <option value={d.id} key={d.id}>{d.nazwa}</option>)}
              </select>
              <button type="button" className="btn small" disabled={zajety || !doPonowienia || !zapasowe.some((d) => d.id === zapasowa)} onClick={() => { const [id, rola] = zapasowa.split(':'); if (id && rola) void zlec(id, rola) }}>Drukuj zapasowo</button>
            </>
          )}
        </div>
      )}
    </section>
  )
}

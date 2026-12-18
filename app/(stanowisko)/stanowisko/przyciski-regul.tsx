'use client'
// przyciski automatycznych akcji firmy po „Spakowane” na stanowisku (np. „Paczka mała” = przesyłka z gabarytem).
// Przy wyłączonym nadawaniu przycisk widoczny, nieaktywny, z powodem. Klucz kliknięcia losowany na przycisk; po błędzie
// nowy (ponowne kliknięcie ponawia kroki), po sukcesie ten sam (powtórka nie zdubluje przesyłki).
// Przycisk, który nadaje albo drukuje etykietę, idzie jak zwykłe nadanie: etykieta na stanowisko druku tego komputera,
// `onOperacja` wstrzymuje następną paczkę (drukBlokada) do sprawdzenia etykiety.
import { useEffect, useState, useTransition } from 'react'
import { zapamietaneStanowisko } from '@/app/(panel)/_komponenty/nadanie-przesylki'
import type { PrzyciskZamowienia } from '@/lib/automaty/silnik'
import { kliknijNaStanowisku, przyciskiStanowiska } from './akcje-automaty'
import { wynikKliknieciaReguly } from './przyciski-regul-wynik'

const klucz = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')

export function PrzyciskiRegulStanowiska({ orderId, onStart, onOperacja, stanowiska = null }: {
  orderId: string
  onStart?: () => void
  /** jak w NadaniePrzesylki: 'start' (false = nie zaczynaj), 'wynik', 'przerwane' */
  onOperacja?: (etap: 'start' | 'wynik' | 'przerwane') => boolean | void
  /** stanowiska druku (wybór zapamiętany na tym komputerze) */
  stanowiska?: { id: string }[] | null
}) {
  const [lista, setLista] = useState<(PrzyciskZamowienia & { klucz: string })[]>([])
  const [wynik, setWynik] = useState<{ ok: boolean; tekst: string } | null>(null)
  const [trwa, start] = useTransition()
  useEffect(() => {
    let zyje = true
    przyciskiStanowiska(orderId)
      .then((l) => zyje && setLista(l.map((p) => ({ ...p, klucz: klucz() }))))
      .catch(() => {})
    return () => {
      zyje = false
    }
  }, [orderId])
  if (!lista.length) return null
  return (
    <div className="st-przyciski-regul" aria-label="Przyciski automatycznych akcji">
      {lista.map((p) => (
        <button
          key={p.regulaId}
          type="button"
          className={`btn st-btn-duzy${p.powod ? ' is-disabled' : ''}`}
          aria-disabled={p.powod ? 'true' : undefined}
          title={p.powod ?? undefined}
          disabled={trwa}
          onClick={() => {
            if (p.powod) return setWynik({ ok: false, tekst: p.powod })
            const operacja = p.nadaje ? onOperacja : undefined
            if (operacja?.('start') === false) return
            onStart?.()
            start(async () => {
              try {
                const w = wynikKliknieciaReguly(p.etykieta, await kliknijNaStanowisku(orderId, p.regulaId, p.klucz, zapamietaneStanowisko(stanowiska)))
                setWynik({ ok: w.ok, tekst: w.tekst })
                if (w.nowyKlucz) setLista((l) => l.map((x) => (x.regulaId === p.regulaId ? { ...x, klucz: klucz() } : x)))
                operacja?.('wynik')
              } catch (e) {
                if (!operacja) throw e
                operacja('przerwane')
              }
            })
          }}
        >
          {p.etykieta}
        </button>
      ))}
      {wynik && (
        <p role="status" className={wynik.ok ? 'st-muted' : 'st-blad'}>
          {wynik.tekst}
        </p>
      )}
    </div>
  )
}

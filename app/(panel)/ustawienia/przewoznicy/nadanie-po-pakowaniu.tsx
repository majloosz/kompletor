'use client'

import { useActionState } from 'react'
import { Karta, Przycisk } from '@/app/ui'
import { AUTOMATYCZNE_NADANIE_WLACZONE } from '@/lib/wysylka/nadanie-automatyczne'
import { ustawNadaniePoPakowaniuAkcja } from './akcje-nadanie-po-pakowaniu'

export function FormularzNadaniaPoPakowaniu({ reguly, stanowiska, pary }: {
  reguly: { id: string; nazwa: string }[]
  stanowiska: { id: string; name: string }[]
  pary: { ruleId: string; stationId: string }[]
}) {
  const [komunikat, ustaw, trwa] = useActionState(ustawNadaniePoPakowaniuAkcja, null)
  // nadanie tylko z guzika (lib/wysylka/nadanie-automatyczne.ts): bez zapisanych par karty nie ma, a zapisane pary
  // są tylko do usunięcia (i tak nie nadają)
  const wylaczone = !AUTOMATYCZNE_NADANIE_WLACZONE
  if (wylaczone ? !pary.length : (!reguly.length || !stanowiska.length) && !pary.length) return null
  return (
    <Karta
      tytul={wylaczone ? 'Automatyczne nadanie po spakowaniu (wyłączone)' : 'Automatyczne nadanie po spakowaniu'}
      opis={wylaczone
        ? 'Automatyczne nadanie jest wyłączone: przesyłkę tworzy operator przyciskiem gabarytu, „Utwórz przesyłkę” albo nadaniem ręcznym. Zapisane pary poniżej nic nie nadają, możesz je usunąć.'
        : 'Wybierz stanowisko i regułę. Automat wymaga całego zamówienia i jednego profilu dla przewoźnika.'}
    >
      {komunikat && <p role="status">{komunikat}</p>}
      {!!pary.length && (
        <ul className="stack">
          {pary.map((p) => (
            <li key={`${p.ruleId}:${p.stationId}`}>
              <form action={ustaw} className="ui-akcje-lista">
                <input type="hidden" name="regula" value={p.ruleId} />
                <input type="hidden" name="stanowisko" value={p.stationId} />
                <span>{reguly.find((r) => r.id === p.ruleId)?.nazwa ?? 'Usunięta reguła'} · {stanowiska.find((s) => s.id === p.stationId)?.name ?? 'Niedostępne stanowisko'}</span>
                <Przycisk type="submit" name="akcja" value="wylacz" ladowanie={trwa}>{wylaczone ? 'Usuń' : 'Wyłącz'}</Przycisk>
              </form>
            </li>
          ))}
        </ul>
      )}
      {!wylaczone && !!reguly.length && !!stanowiska.length && (
        <form action={ustaw} className="ui-akcje-lista">
          <label>Reguła przewoźnika <select className="input" name="regula">{reguly.map((r) => <option key={r.id} value={r.id}>{r.nazwa}</option>)}</select></label>
          <label>Stanowisko <select className="input" name="stanowisko">{stanowiska.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <Przycisk type="submit" name="akcja" value="wlacz" ladowanie={trwa}>Włącz</Przycisk>
        </form>
      )}
    </Karta>
  )
}

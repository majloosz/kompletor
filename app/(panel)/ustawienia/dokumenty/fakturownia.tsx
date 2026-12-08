import { Karta } from '@/app/ui'
import type { UstawieniaFakturowni } from '@/lib/fakturownia/ustawienia'

export function PolaFakturowni({ u, wybrana, subdomena, token, cenniki }: {
  u: UstawieniaFakturowni
  wybrana: boolean
  subdomena: boolean
  token: boolean
  cenniki: { key: string; name: string }[]
}) {
  return (
    <Karta zwijana otwarta={wybrana} tytul="Ustawienia Fakturowni" opis="Tylko gdy jako program do faktur wybierzesz Fakturownię.">
      <input type="hidden" name="fakturowniaPole" value="tak" />
      <div className="grid g2">
        <div className="field">
          <label htmlFor="fw-subdomena">Subdomena konta</label>
          <input className="input" id="fw-subdomena" name="fakturownia.subdomena" maxLength={100} autoComplete="off" placeholder={subdomena ? 'Zapisana — zostaw puste, bez zmiany' : 'np. moj-sklep'} />
        </div>
        <div className="field">
          <label htmlFor="fw-token">Token API Fakturowni</label>
          <input className="input" id="fw-token" name="fakturownia.token" type="password" maxLength={8192} autoComplete="new-password" placeholder={token ? 'Zapisany — zostaw puste, bez zmiany' : 'Wklej token z Fakturowni'} />
        </div>
        <div className="field">
          <label htmlFor="fw-magazyn">Numer magazynu Fakturowni</label>
          <input className="input" id="fw-magazyn" name="fakturownia.magazynId" inputMode="numeric" maxLength={16} defaultValue={u.magazynId ?? ''} />
        </div>
        <div className="field">
          <label htmlFor="fw-klient">Numer klienta na rezerwacji (opcjonalnie)</label>
          <input className="input" id="fw-klient" name="fakturownia.klientRezerwacjiId" inputMode="numeric" maxLength={16} defaultValue={u.klientRezerwacjiId ?? ''} />
        </div>
        <div className="field">
          <label htmlFor="fw-cennik">Numer cennika brutto w Fakturowni</label>
          <input className="input" id="fw-cennik" name="fakturownia.cennikId" inputMode="numeric" maxLength={16} defaultValue={u.cennikId ?? ''} />
        </div>
        <div className="field">
          <label htmlFor="fw-cennik-kompletor">Cennik docelowy Kompletora (PLN)</label>
          <select className="input" id="fw-cennik-kompletor" name="fakturownia.cennikKlucz" defaultValue={u.cennikKlucz ?? ''}>
            <option value="">Wybierz cennik</option>
            {cenniki.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>
        </div>
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <label htmlFor="fw-sku">Kody SKU do synchronizacji i rezerwacji</label>
        <textarea className="input" id="fw-sku" name="fakturownia.produkty" rows={3} defaultValue={u.produkty.join('\n')} aria-describedby="fw-sku-pomoc" />
        <span className="small muted" id="fw-sku-pomoc">Wpisz po jednym kodzie w wierszu. Pozostałe produkty zachowują dotychczasowe źródła stanów i cen.</span>
      </div>
      <label className="checkrow">
        <input type="checkbox" name="fakturownia.stany" value="tak" defaultChecked={wybrana && u.stany} />
        <span>Pobieraj stany wybranych produktów</span>
      </label>
      <label className="checkrow">
        <input type="checkbox" name="fakturownia.ceny" value="tak" defaultChecked={wybrana && u.ceny} />
        <span>Pobieraj ceny wybranych produktów</span>
      </label>
      <label className="checkrow">
        <input type="checkbox" name="fakturownia.rezerwacje" value="tak" defaultChecked={wybrana && u.rezerwacje} />
        <span>Zakładaj i zwalniaj rezerwacje<span className="sub">Tylko dla nowych zamówień z aktywnych kont. Przed wyłączeniem rozlicz otwarte rezerwacje.</span></span>
      </label>
      <div className="field">
        <label htmlFor="fw-tryb">Tryb Fakturowni</label>
        <select className="input" id="fw-tryb" name="fakturownia.tryb" defaultValue={!wybrana || u.suchyPrzebieg ? 'suchy' : 'zapis'} aria-describedby="fw-tryb-pomoc">
          <option value="suchy">Suchy przebieg (bez zapisów)</option>
          <option value="zapis">Zapis w Kompletorze i Fakturowni</option>
        </select>
        <span className="small muted" id="fw-tryb-pomoc">Suchy przebieg liczy plan bez zmian stanów i cen, zakładania rezerwacji ani wystawiania dokumentów.</span>
      </div>
    </Karta>
  )
}

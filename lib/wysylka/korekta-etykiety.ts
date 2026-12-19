import { defaultRegistry } from '../adaptery/domyslne'
import type { AdapterRegistry } from '../adaptery/rejestr'

export const ZGLOSZONO_KOREKTE_ETYKIETY = 'ZGLOSZONO_KOREKTE_ETYKIETY'
export const ZAMKNIETO_KOREKTE_ETYKIETY = 'ZAMKNIETO_KOREKTE_ETYKIETY'
export const PROFIL_NADANIA = 'PROFIL_NADANIA'

export function kontraktKorektyEtykiety(adapterKey: string, registry: AdapterRegistry = defaultRegistry()) {
  const m = registry.get(adapterKey)?.manifest
  if (!m || m.readOnly || !m.capabilities.includes('shipment.create')) return null
  if (adapterKey.startsWith('inpost.shipx.')) return { operator: 'InPost ShipX', anuluje: false }
  if (adapterKey.startsWith('allegro.wysylam.')) return { operator: 'Wysyłam z Allegro', anuluje: m.capabilities.includes('shipment.cancel') }
  return null
}

export function stanKorektyEtykiety(
  stara: { state: string; trackingNumber: string | null },
  nowa: { trackingNumber: string | null; labelFetchedAt: Date | null } | null,
): 'DOTYCHCZASOWA' | 'CZEKA_NA_NOWA' | 'NOWA_GOTOWA' {
  if (stara.state !== 'ANULOWANA') return 'DOTYCHCZASOWA'
  return nowa?.labelFetchedAt && nowa.trackingNumber && nowa.trackingNumber !== stara.trackingNumber ? 'NOWA_GOTOWA' : 'CZEKA_NA_NOWA'
}

/** Odmowa wynikająca z danych samej przesyłki, wspólna dla przycisku i serwera. */
export function odmowaAnulowaniaPaczki(
  s: { state: string; externalRef: string | null; pickupCarrierKey: string | null; handedOverAt: Date | null },
): string | null {
  if (s.state !== 'UTWORZONA' || !s.externalRef) return 'Anuluje się tylko utworzoną przesyłkę.'
  if (s.handedOverAt) return 'Paczka jest już przekazana kurierowi: anulowanie tylko w panelu przewoźnika.'
  if (s.pickupCarrierKey === 'ALLEGRO') return 'Tej usługi Allegro nie można anulować z Kompletora.'
  return null
}

export function moznaAnulowacPaczke(
  s: { id: string; state: string; externalRef: string | null; pickupCarrierKey: string | null; handedOverAt: Date | null },
  o: { status: string; fakturowniaDokument: { shipmentId: string } | null },
): boolean {
  return odmowaAnulowaniaPaczki(s) === null &&
    o.status !== 'WYSLANE' && o.status !== 'ODEBRANE' && o.fakturowniaDokument?.shipmentId !== s.id
}

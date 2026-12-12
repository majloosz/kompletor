/** Jeden automatyczny wydruk przypada na konkretną przesyłkę, niezależnie od wyzwalacza. */
export const NIE_ZLECONO_ETYKIETY = 'NIE_ZLECONO_ETYKIETY'

export function kluczAutomatycznejEtykiety(shipmentId: string): string {
  return `etykieta-${shipmentId}-auto`
}

export function prefiksRecznejEtykiety(shipmentId: string): string {
  return `ety-${shipmentId}-`
}

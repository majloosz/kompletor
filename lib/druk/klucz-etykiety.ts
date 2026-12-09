/** Jeden automatyczny wydruk przypada na konkretną przesyłkę, niezależnie od wyzwalacza. */
export function kluczAutomatycznejEtykiety(shipmentId: string): string {
  return `etykieta-${shipmentId}-auto`
}

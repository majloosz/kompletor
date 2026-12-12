import type { PreparedParcel } from '../adaptery/kontrakt'
import { isObj } from '../pomocniki/json'
import { dopasujWymiaryDoLimitu, parseDeliveryOptions, type AllegroKwota, type WymiaryPaczkiCm } from './allegro'

export function sprawdzPropozycjeProfilu(body: unknown, p: PreparedParcel, o: { orderId: string; metoda: string | null; kraj: string | null; punkt: string | null; waluta: string | null }): { ok: true; wymiary: WymiaryPaczkiCm; limitUbezpieczenia: AllegroKwota | null } | { ok: false; blad: string } {
  if (!isObj(body) || !isObj(body.suggestedInput) || !Array.isArray(body.deliveryOptions)) return { ok: false, blad: 'Brak propozycji dostawy.' }
  if (body.orderId !== o.orderId || !o.metoda || !o.kraj || !isObj(body.suggestedInput.sender) || !isObj(body.suggestedInput.receiver)) return { ok: false, blad: 'Brak zgodnego zamówienia, metody, kraju lub nadawcy.' }
  if (body.suggestedInput.sender.countryCode !== 'PL') return { ok: false, blad: 'Kraj nadawcy różni się od kraju nadania.' }
  const receiver = body.suggestedInput.receiver
  const punkt = typeof receiver.point === 'string' ? receiver.point : null
  if (punkt !== o.punkt) return { ok: false, blad: 'Punkt odbioru różni się od zamówienia.' }
  if (/punkt|paczkomat|orlen|packeta/i.test(o.metoda) && !punkt) return { ok: false, blad: 'Brak punktu odbioru wybranego w zamówieniu.' }
  if (receiver.countryCode !== o.kraj) return { ok: false, blad: 'Kraj odbiorcy różni się od zamówienia.' }
  const matches = body.deliveryOptions.filter((v): v is Record<string, unknown> => isObj(v) && typeof v.deliveryType === 'string' && v.deliveryType.length > 0 && v.packageType === 'PACKAGE' && v.originCountry === 'PL' && v.destinationCountry === o.kraj)
  if (matches.length !== 1) return { ok: false, blad: 'Brak jednoznacznej usługi dostawy z zamówienia.' }
  let parsed
  try { parsed = parseDeliveryOptions({ deliveryOptions: matches })[0] } catch { return { ok: false, blad: 'Nieczytelne limity usługi dostawy.' } }
  const d = parsed?.limits.dimensions
  if (!d?.lengthCm || !d.widthCm || !d.heightCm || !parsed?.limits.weightKg || !p.sideXCm || !p.sideYCm || !p.sideZCm || !p.weightKg) return { ok: false, blad: 'Brak wymiarów, wagi lub limitów usługi.' }
  const dop = dopasujWymiaryDoLimitu({ length: p.sideZCm, width: p.sideYCm, height: p.sideXCm }, [parsed])
  if (dop.przyciete || p.weightKg > parsed.limits.weightKg) return { ok: false, blad: 'Paczka przekracza limit usługi.' }
  const cod = body.suggestedInput.cashOnDelivery
  if (p.codAmount === null) return cod == null ? { ok: true, wymiary: dop.wymiary, limitUbezpieczenia: parsed.limits.insurance } : { ok: false, blad: 'Propozycja zawiera pobranie, którego nie ma w zamówieniu.' }
  if (!o.waluta || !isObj(cod) || cod.currency !== o.waluta || Number(cod.amount) !== p.codAmount) return { ok: false, blad: 'Kwota lub waluta pobrania różni się od zamówienia.' }
  const limit = parsed.limits.cashOnDelivery
  if (!limit || limit.currency !== o.waluta || p.codAmount > limit.amount) return { ok: false, blad: 'Brak zgodnego limitu pobrania.' }
  return { ok: true, wymiary: dop.wymiary, limitUbezpieczenia: parsed.limits.insurance }
}

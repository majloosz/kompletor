import type { PreparedParcel } from '../adaptery/kontrakt'
import { isObj } from '../pomocniki/json'
import { parseDeliveryOptions } from './allegro'
import { miesciSieWLimicie } from './profil-paczki'

export function sprawdzPropozycjeProfilu(body: unknown, p: PreparedParcel, o: { orderId: string; metoda: string | null; kraj: string | null; punkt: string | null; waluta: string | null }): string | null {
  if (!isObj(body) || !isObj(body.suggestedInput) || !Array.isArray(body.deliveryOptions)) return 'Brak propozycji dostawy.'
  if (body.orderId !== o.orderId || !o.metoda || !o.kraj || !isObj(body.suggestedInput.sender) || !isObj(body.suggestedInput.receiver)) return 'Brak zgodnego zamówienia, metody, kraju lub nadawcy.'
  if (body.suggestedInput.sender.countryCode !== 'PL') return 'Kraj nadawcy różni się od kraju nadania.'
  const receiver = body.suggestedInput.receiver
  const punkt = typeof receiver.point === 'string' ? receiver.point : null
  if (punkt !== o.punkt) return 'Punkt odbioru różni się od zamówienia.'
  if (/punkt|paczkomat|orlen|packeta/i.test(o.metoda) && !punkt) return 'Brak punktu odbioru wybranego w zamówieniu.'
  if (receiver.countryCode !== o.kraj) return 'Kraj odbiorcy różni się od zamówienia.'
  const matches = body.deliveryOptions.filter((v): v is Record<string, unknown> => isObj(v) && typeof v.deliveryType === 'string' && v.deliveryType.length > 0 && v.packageType === 'PACKAGE' && v.originCountry === 'PL' && v.destinationCountry === o.kraj)
  if (matches.length !== 1) return 'Brak jednoznacznej usługi dostawy z zamówienia.'
  let parsed
  try { parsed = parseDeliveryOptions({ deliveryOptions: matches })[0] } catch { return 'Nieczytelne limity usługi dostawy.' }
  const d = parsed?.limits.dimensions
  if (!d?.lengthCm || !d.widthCm || !d.heightCm || !parsed?.limits.weightKg || !p.sideXCm || !p.sideYCm || !p.sideZCm || !p.weightKg) return 'Brak wymiarów, wagi lub limitów usługi.'
  if (!miesciSieWLimicie({ id: 'paczka', nazwa: 'paczka', lengthCm: p.sideZCm, widthCm: p.sideYCm, heightCm: p.sideXCm, weightG: p.weightKg * 1000 }, { length: d.lengthCm, width: d.widthCm, height: d.heightCm }) || p.weightKg > parsed.limits.weightKg) return 'Paczka przekracza limit usługi.'
  const cod = body.suggestedInput.cashOnDelivery
  if (p.codAmount === null) return cod == null ? null : 'Propozycja zawiera pobranie, którego nie ma w zamówieniu.'
  if (!o.waluta || !isObj(cod) || cod.currency !== o.waluta || Number(cod.amount) !== p.codAmount) return 'Kwota lub waluta pobrania różni się od zamówienia.'
  const limit = parsed.limits.cashOnDelivery
  if (!limit || limit.currency !== o.waluta || p.codAmount > limit.amount) return 'Brak zgodnego limitu pobrania.'
  return null
}

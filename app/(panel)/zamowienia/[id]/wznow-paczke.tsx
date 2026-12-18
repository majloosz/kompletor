'use client'
// „Wznów paczkę” przy paczce odłożonej do wyjaśnienia (blok „Przesyłki” karty zamówienia). Ta sama akcja co przycisk
// na pasku „Wydruk etykiety” stanowiska (`zapiszDecyzjeDruku`, uprawnienie pakowania). Zdejmuje wstrzymanie sprzedaży
// i numeru przesyłki; akcja robi `revalidatePath` karty, więc stan druku odświeża się sam.
import { useTransition } from 'react'
import { Przycisk, useToast } from '@/app/ui'
import { zapiszDecyzjeDruku } from '@/app/(stanowisko)/stanowisko/akcje-druku'

export function WznowPaczke({ orderId, shipmentId }: { orderId: string; shipmentId: string }) {
  const toast = useToast()
  const [trwa, start] = useTransition()
  const wznow = () =>
    start(async () => {
      if (await zapiszDecyzjeDruku(orderId, shipmentId, 'wznow')) toast.sukces('Paczka wznowiona. Sprzedaż i numer przesyłki pójdą w najbliższym przebiegu.')
      else toast.blad('Nie udało się wznowić tej paczki.')
    })
  return (
    <div className="kz-poz-akcje kz-odstep-gora">
      <Przycisk rozmiar="sm" wariant="drugorzedny" onClick={wznow} ladowanie={trwa}>
        Wznów paczkę
      </Przycisk>
    </div>
  )
}

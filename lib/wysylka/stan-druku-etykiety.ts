import type { PrintJobStatus } from '@prisma/client'

export function stanDrukuEtykiety(status: PrintJobStatus | null): string {
  switch (status) {
    case 'PRZYGOTOWANIE': return 'Przygotowanie zlecenia druku'
    case 'OCZEKUJE': return 'Oczekuje na potwierdzenie; etykieta mogła już zostać wydrukowana'
    case 'OK': return 'Przyjęte przez kolejkę Windows; sprawdź fizyczny wydruk'
    case 'BLAD': return 'Błąd lub nieznany wynik; sprawdź drukarkę przed ponowieniem'
    case 'WYGASLO': return 'Zlecenie wygasło; sprawdź, czy etykieta została wydrukowana'
    default: return 'Brak automatycznego zlecenia druku'
  }
}

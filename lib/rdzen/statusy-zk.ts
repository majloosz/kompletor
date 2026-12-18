// Techniczne statusy firmy obiegu ZK.
export const STATUS_ZK = 'ZK'
export const STATUS_BLAD = 'BLAD'
export const STATUS_GENEROWANIE_DOKUMENTU = 'GENEROWANIE_DOKUMENTU'
export const STATUSY_BLEDU_ZK: readonly string[] = [STATUS_BLAD, 'BLAD_REZERWACJI', 'BLAD_DOKUMENTU']
export const STATUSY_TECHNICZNE_ZK: readonly string[] = [...STATUSY_BLEDU_ZK, STATUS_GENEROWANIE_DOKUMENTU]

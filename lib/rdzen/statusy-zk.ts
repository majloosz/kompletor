// Bez importów: używane też w kodzie panelu (lib/panel/statusy.ts).
/**
 * Statusy firmy obiegu ZK dla błędów (workflow Miłosza 18.12.2026, docs/plan-obiegu-zamowien.md). To nazwy nad
 * etapem rdzenia, bez nowego etapu: „Błąd rezerwacji” nad DO_REALIZACJI (RES się nie utworzył, zamówienie dalej czeka
 * w ZK i worker ponawia), „Błąd dokumentu” nad SPAKOWANE (paragon/faktura, WZ, PDF albo przekazanie do Allegro).
 * Klucze = `zoneKeyFromName` nazw z układu statusów, więc przycisk układu na ekranie statusów zakłada je z tymi kluczami.
 * Status działa tylko, gdy firma ma go aktywnego z tym etapem; bez niego zamówienie zostaje w ZK / „Spakowane”.
 */
export const STATUS_ZK = 'ZK'
export const STATUS_BLAD_REZERWACJI = 'BLAD_REZERWACJI'
export const STATUS_BLAD_DOKUMENTU = 'BLAD_DOKUMENTU'
export const STATUSY_BLEDU_ZK: readonly string[] = [STATUS_BLAD_REZERWACJI, STATUS_BLAD_DOKUMENTU]

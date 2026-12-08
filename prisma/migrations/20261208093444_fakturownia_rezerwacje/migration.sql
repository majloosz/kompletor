-- Fakturownia jako program do faktur (lib/fakturownia): stan rezerwacji towaru w Fakturowni (dokument `res`
-- „REZ/<id zamówienia>”), jedna na zamówienie. Tylko addytywnie: nowy typ i nowa, pusta tabela; istniejące dane bez zmian.
--
-- Cofnięcie (ręcznie): DROP TABLE "FakturowniaRezerwacja"; DROP TYPE "FakturowniaRezerwacjaStan";
BEGIN;

-- CreateEnum
CREATE TYPE "FakturowniaRezerwacjaStan" AS ENUM ('TWORZENIE', 'AKTYWNA', 'ZWALNIANIE', 'ZWOLNIONA', 'BLAD');

-- CreateTable
CREATE TABLE "FakturowniaRezerwacja" (
    "organizationId" TEXT NOT NULL DEFAULT current_setting('app.org_id'::text),
    "orderId" TEXT NOT NULL,
    "docId" TEXT,
    "numer" TEXT NOT NULL,
    "stan" "FakturowniaRezerwacjaStan" NOT NULL DEFAULT 'TWORZENIE',
    "pozycje" JSONB NOT NULL,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FakturowniaRezerwacja_pkey" PRIMARY KEY ("organizationId","orderId")
);

-- CreateIndex
CREATE INDEX "FakturowniaRezerwacja_organizationId_stan_idx" ON "FakturowniaRezerwacja"("organizationId", "stan");

-- AddForeignKey
ALTER TABLE "FakturowniaRezerwacja" ADD CONSTRAINT "FakturowniaRezerwacja_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RLS jak w 00000000000000_baza: klient firmy widzi i zapisuje tylko swoje wiersze.
ALTER TABLE "FakturowniaRezerwacja" ENABLE ROW LEVEL SECURITY;
CREATE POLICY org_isolation ON "FakturowniaRezerwacja" USING ("organizationId" = current_setting('app.org_id', true)) WITH CHECK ("organizationId" = current_setting('app.org_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "FakturowniaRezerwacja" TO logistyka_app;

COMMIT;

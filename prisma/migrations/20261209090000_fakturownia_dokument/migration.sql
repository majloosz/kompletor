BEGIN;

-- CreateEnum
CREATE TYPE "FakturowniaDokumentStan" AS ENUM ('OCZEKUJE_NA_WZ', 'OCZEKUJE_NA_SPRZEDAZ', 'UZGODNIONY', 'DO_WYJASNIENIA');

-- CreateEnum
CREATE TYPE "FakturowniaWzMetoda" AS ENUM ('OSWIADCZENIE_OPERATORA', 'POCHODZENIE_DOSTAWCY');

-- CreateEnum
CREATE TYPE "FakturowniaTozsamoscSprzedazy" AS ENUM ('OID', 'POTWIERDZONA_REFERENCJA');

-- AlterTable
ALTER TABLE "FakturowniaRezerwacja" ADD COLUMN     "providerAccountKey" TEXT;

-- CreateTable
CREATE TABLE "FakturowniaDokument" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT current_setting('app.org_id'::text),
    "orderId" TEXT NOT NULL,
    "packageNo" INTEGER NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "invoiceAttemptId" TEXT,
    "localWarehouseId" TEXT NOT NULL,
    "providerAccountKey" TEXT NOT NULL,
    "warehouseId" INTEGER NOT NULL,
    "rezId" TEXT NOT NULL,
    "wzId" TEXT,
    "saleId" TEXT,
    "expectedOid" TEXT,
    "identityMethod" "FakturowniaTozsamoscSprzedazy",
    "snapshot" JSONB NOT NULL,
    "snapshotDigest" TEXT NOT NULL,
    "state" "FakturowniaDokumentStan" NOT NULL DEFAULT 'OCZEKUJE_NA_WZ',
    "wzOperatorId" TEXT,
    "wzConfirmedAt" TIMESTAMP(3),
    "wzVerification" "FakturowniaWzMetoda",
    "reviewReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FakturowniaDokument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FakturowniaDokument_invoiceAttemptId_key" ON "FakturowniaDokument"("invoiceAttemptId");

-- CreateIndex
CREATE UNIQUE INDEX "FakturowniaDokument_organizationId_orderId_key" ON "FakturowniaDokument"("organizationId", "orderId");

-- CreateIndex
CREATE UNIQUE INDEX "FakturowniaDokument_organizationId_shipmentId_key" ON "FakturowniaDokument"("organizationId", "shipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "FakturowniaDokument_providerAccountKey_rezId_key" ON "FakturowniaDokument"("providerAccountKey", "rezId");

-- CreateIndex
CREATE UNIQUE INDEX "FakturowniaDokument_providerAccountKey_wzId_key" ON "FakturowniaDokument"("providerAccountKey", "wzId");

-- CreateIndex
CREATE UNIQUE INDEX "FakturowniaDokument_providerAccountKey_saleId_key" ON "FakturowniaDokument"("providerAccountKey", "saleId");

-- CreateIndex
CREATE UNIQUE INDEX "FakturowniaDokument_providerAccountKey_expectedOid_key" ON "FakturowniaDokument"("providerAccountKey", "expectedOid");

-- CreateIndex
CREATE UNIQUE INDEX "Order_organizationId_id_key" ON "Order"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceAttempt_organizationId_orderId_packageNo_id_key" ON "InvoiceAttempt"("organizationId", "orderId", "packageNo", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FakturowniaRezerwacja_organizationId_orderId_docId_provider_key" ON "FakturowniaRezerwacja"("organizationId", "orderId", "docId", "providerAccountKey");

-- CreateIndex
CREATE UNIQUE INDEX "Shipment_organizationId_orderId_packageNo_id_key" ON "Shipment"("organizationId", "orderId", "packageNo", "id");

-- AddForeignKey
ALTER TABLE "FakturowniaDokument" ADD CONSTRAINT "FakturowniaDokument_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FakturowniaDokument" ADD CONSTRAINT "FakturowniaDokument_organizationId_orderId_fkey" FOREIGN KEY ("organizationId", "orderId") REFERENCES "Order"("organizationId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FakturowniaDokument" ADD CONSTRAINT "FakturowniaDokument_organizationId_orderId_packageNo_shipm_fkey" FOREIGN KEY ("organizationId", "orderId", "packageNo", "shipmentId") REFERENCES "Shipment"("organizationId", "orderId", "packageNo", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FakturowniaDokument" ADD CONSTRAINT "FakturowniaDokument_organizationId_orderId_rezId_providerA_fkey" FOREIGN KEY ("organizationId", "orderId", "rezId", "providerAccountKey") REFERENCES "FakturowniaRezerwacja"("organizationId", "orderId", "docId", "providerAccountKey") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FakturowniaDokument" ADD CONSTRAINT "FakturowniaDokument_organizationId_orderId_packageNo_invoi_fkey" FOREIGN KEY ("organizationId", "orderId", "packageNo", "invoiceAttemptId") REFERENCES "InvoiceAttempt"("organizationId", "orderId", "packageNo", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FakturowniaDokument" ADD CONSTRAINT "FakturowniaDokument_organizationId_localWarehouseId_fkey" FOREIGN KEY ("organizationId", "localWarehouseId") REFERENCES "Warehouse"("organizationId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE "FakturowniaRezerwacja" ADD CONSTRAINT "FakturowniaRezerwacja_konto_check" CHECK (
  "providerAccountKey" IS NULL OR "providerAccountKey" ~ '^[0-9a-f]{64}$'
);

-- A provider ID has one decimal representation and fits the application's safe integer parser.
ALTER TABLE "FakturowniaDokument" ADD CONSTRAINT "FakturowniaDokument_kanoniczne_id_check" CHECK (
  "packageNo" > 0 AND "warehouseId" > 0
  AND "providerAccountKey" ~ '^[0-9a-f]{64}$'
  AND "rezId" ~ '^[1-9][0-9]{0,15}$' AND (length("rezId") < 16 OR "rezId" <= '9007199254740991')
  AND ("wzId" IS NULL OR ("wzId" ~ '^[1-9][0-9]{0,15}$' AND (length("wzId") < 16 OR "wzId" <= '9007199254740991')))
  AND ("saleId" IS NULL OR ("saleId" ~ '^[1-9][0-9]{0,15}$' AND (length("saleId") < 16 OR "saleId" <= '9007199254740991')))
);

ALTER TABLE "FakturowniaDokument" ADD CONSTRAINT "FakturowniaDokument_dowod_wz_check" CHECK (
  ("wzId" IS NULL AND "wzOperatorId" IS NULL AND "wzConfirmedAt" IS NULL AND "wzVerification" IS NULL)
  OR ("wzId" IS NOT NULL AND "wzOperatorId" IS NOT NULL AND btrim("wzOperatorId") <> '' AND "wzConfirmedAt" IS NOT NULL AND "wzVerification" IS NOT NULL)
);

ALTER TABLE "FakturowniaDokument" ADD CONSTRAINT "FakturowniaDokument_stan_check" CHECK (
  ("state" <> 'OCZEKUJE_NA_WZ' OR "wzId" IS NULL)
  AND ("state" <> 'OCZEKUJE_NA_SPRZEDAZ' OR "wzId" IS NOT NULL)
  AND ("saleId" IS NULL OR "wzId" IS NOT NULL)
  AND ("state" <> 'UZGODNIONY' OR ("wzId" IS NOT NULL AND "saleId" IS NOT NULL AND "invoiceAttemptId" IS NOT NULL AND "identityMethod" IS NOT NULL))
  AND ("state" <> 'DO_WYJASNIENIA' OR ("reviewReason" IS NOT NULL AND btrim("reviewReason") <> ''))
  AND (("identityMethod" = 'OID' AND "expectedOid" IS NOT NULL AND btrim("expectedOid") <> '')
       OR ("identityMethod" IS DISTINCT FROM 'OID' AND "expectedOid" IS NULL))
);

ALTER TABLE "FakturowniaDokument" ENABLE ROW LEVEL SECURITY;
CREATE POLICY org_isolation ON "FakturowniaDokument" USING ("organizationId" = current_setting('app.org_id', true)) WITH CHECK ("organizationId" = current_setting('app.org_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "FakturowniaDokument" TO logistyka_app;

COMMIT;

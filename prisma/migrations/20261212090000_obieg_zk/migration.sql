ALTER TABLE "FakturowniaDokument"
  ADD COLUMN "releaseStartedAt" TIMESTAMP(3),
  ADD COLUMN "saleStartedAt" TIMESTAMP(3),
  ADD COLUMN "wzStartedAt" TIMESTAMP(3),
  ADD COLUMN "saleSnapshot" JSONB,
  ADD COLUMN "pdfCiphertext" BYTEA,
  ADD COLUMN "pdfIv" BYTEA,
  ADD COLUMN "pdfAuthTag" BYTEA,
  ADD COLUMN "pdfKeyVersion" INTEGER,
  ADD COLUMN "pdfSavedAt" TIMESTAMP(3),
  ADD COLUMN "allegroStartedAt" TIMESTAMP(3),
  ADD COLUMN "allegroDocumentId" TEXT,
  ADD COLUMN "completedAt" TIMESTAMP(3),
  ADD COLUMN "deliveryError" TEXT;

-- Identyfikator dokumentu jest unikalny w programie, nie pomiędzy programami.
ALTER TABLE "InvoiceAttempt" ADD COLUMN "program" TEXT NOT NULL DEFAULT 'wfirma';

-- Powiązanie pozwala filtrować rezerwacje przed ograniczeniem partii zamówień.
ALTER TABLE "FakturowniaRezerwacja" ADD CONSTRAINT "FakturowniaRezerwacja_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

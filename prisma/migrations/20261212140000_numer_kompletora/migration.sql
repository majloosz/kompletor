BEGIN;

ALTER TABLE "Order" ADD COLUMN "kompletorNo" INTEGER;
ALTER TABLE "Organization" ADD COLUMN "lastOrderNo" INTEGER NOT NULL DEFAULT 201000;

WITH numbered AS (
  SELECT id, 201000 + row_number() OVER (PARTITION BY "organizationId" ORDER BY "createdAtChannel", id) AS nr
  FROM "Order"
)
UPDATE "Order" o SET "kompletorNo" = numbered.nr FROM numbered WHERE o.id = numbered.id;

UPDATE "Organization" org SET "lastOrderNo" = latest.nr
FROM (SELECT "organizationId", max("kompletorNo") AS nr FROM "Order" GROUP BY "organizationId") latest
WHERE org.id = latest."organizationId";

ALTER TABLE "Order" ALTER COLUMN "kompletorNo" SET NOT NULL;
CREATE UNIQUE INDEX "Order_organizationId_kompletorNo_key" ON "Order" ("organizationId", "kompletorNo");

GRANT UPDATE ("lastOrderNo") ON "Organization" TO logistyka_app;

CREATE FUNCTION assign_kompletor_no() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "Organization" SET "lastOrderNo" = "lastOrderNo" + 1
  WHERE id = NEW."organizationId"
  RETURNING "lastOrderNo" INTO NEW."kompletorNo";
  RETURN NEW;
END;
$$;

CREATE TRIGGER order_kompletor_no BEFORE INSERT ON "Order"
FOR EACH ROW EXECUTE FUNCTION assign_kompletor_no();

COMMIT;

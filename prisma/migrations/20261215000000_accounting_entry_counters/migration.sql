-- Contador atómico por empresa y período para la numeración de asientos.
-- Elimina la carrera entre dos emisiones simultáneas que leían el mismo MAX.
CREATE TABLE IF NOT EXISTS "accounting_entry_counters" (
  "company_id" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "last_number" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "accounting_entry_counters_pkey" PRIMARY KEY ("company_id", "period")
);

INSERT INTO "accounting_entry_counters" ("company_id", "period", "last_number")
SELECT "company_id", "period", COALESCE(MAX("entry_number"), 0)
FROM "accounting_entries"
GROUP BY "company_id", "period"
ON CONFLICT ("company_id", "period") DO UPDATE
SET "last_number" = GREATEST(
  "accounting_entry_counters"."last_number",
  EXCLUDED."last_number"
);

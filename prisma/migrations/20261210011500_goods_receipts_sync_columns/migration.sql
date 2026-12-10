-- Migración idempotente para sincronizar columnas faltantes de goods_receipts con prisma/schema/customs.prisma
ALTER TABLE "goods_receipts" ADD COLUMN IF NOT EXISTS "container_number" TEXT;
ALTER TABLE "goods_receipts" ADD COLUMN IF NOT EXISTS "seal_number" TEXT;
ALTER TABLE "goods_receipts" ADD COLUMN IF NOT EXISTS "observations" TEXT;

DO $$ BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'goods_receipts'
          AND column_name = 'observation_notes'
    ) THEN
        UPDATE "goods_receipts"
        SET "observations" = COALESCE("observations", "observation_notes")
        WHERE "observations" IS NULL AND "observation_notes" IS NOT NULL;
    END IF;
END $$;

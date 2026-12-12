-- AlterTable
ALTER TABLE "import_orders"
  ALTER COLUMN "current_stage" SET DEFAULT 'SOLICITUD',
  ALTER COLUMN "current_stage_index" SET DEFAULT 0,
  ALTER COLUMN "status" SET DEFAULT 'PENDIENTE_COMPRA',
  ADD COLUMN IF NOT EXISTS "paid_amount" DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "purchase_confirmed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "purchase_confirmed_by" TEXT;

-- AlterTable: motivo de elección al aceptar oferta y documento adjunto por proforma
ALTER TABLE "import_quotations"
  ADD COLUMN IF NOT EXISTS "award_reason" TEXT;

ALTER TABLE "import_proformas"
  ADD COLUMN IF NOT EXISTS "document_name" TEXT,
  ADD COLUMN IF NOT EXISTS "document_mime_type" TEXT,
  ADD COLUMN IF NOT EXISTS "document_size_bytes" INTEGER,
  ADD COLUMN IF NOT EXISTS "document_data" TEXT;

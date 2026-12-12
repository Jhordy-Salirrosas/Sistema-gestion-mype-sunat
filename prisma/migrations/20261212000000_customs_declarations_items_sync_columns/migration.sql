-- Migración idempotente para sincronizar columnas faltantes de customs_declarations, customs_items e import_orders con prisma/schema/customs.prisma

-- customs_declarations
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "customs_code" TEXT;
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "declaration_year" INTEGER;
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "correlative_number" TEXT;
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "dispatch_mode" TEXT NOT NULL DEFAULT '10';
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "transport_doc_number" TEXT;
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "manifest_number" TEXT;
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "has_article_160_guarantee" BOOLEAN NOT NULL DEFAULT false;

-- customs_items
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "series_order" INTEGER;
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "goods_state" TEXT NOT NULL DEFAULT 'NUEVO';
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "tpi_code" TEXT;
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "physical_quantity" DECIMAL(12, 4);
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "physical_unit" TEXT DEFAULT 'NIU';
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "net_weight_kg" DECIMAL(12, 4);
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "freight_usd" DECIMAL(14, 2) DEFAULT 0.00;
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "insurance_usd" DECIMAL(14, 2) DEFAULT 0.00;
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "cif_usd" DECIMAL(14, 2) DEFAULT 0.00;
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "cif_pen" DECIMAL(14, 2) DEFAULT 0.00;
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "igv_pen" DECIMAL(14, 2) DEFAULT 0.00;
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "ipm_pen" DECIMAL(14, 2) DEFAULT 0.00;
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "perception_pen" DECIMAL(14, 2) DEFAULT 0.00;
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "allocated_local_cost_pen" DECIMAL(14, 2) NOT NULL DEFAULT 0.00;
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "final_landed_cost_unit_pen" DECIMAL(14, 4) NOT NULL DEFAULT 0.0000;

-- import_orders
ALTER TABLE "import_orders" ADD COLUMN IF NOT EXISTS "purchase_doc_number" TEXT;
ALTER TABLE "import_orders" ADD COLUMN IF NOT EXISTS "purchase_doc_url" TEXT;

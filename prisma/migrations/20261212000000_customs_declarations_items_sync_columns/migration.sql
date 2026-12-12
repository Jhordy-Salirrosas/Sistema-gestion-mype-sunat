-- Migración idempotente para sincronizar columnas faltantes de customs_declarations, customs_items e import_orders con prisma/schema/customs.prisma

DO $$ BEGIN
  CREATE TYPE "CustomsChannel" AS ENUM ('PENDIENTE', 'VERDE', 'NARANJA', 'ROJO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "SeriesDestinationType" AS ENUM ('MERCADERIA', 'ACTIVO_FIJO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- customs_declarations
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "shipment_id" TEXT;
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "customs_code" TEXT;
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "declaration_year" INTEGER;
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "correlative_number" TEXT;
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "dispatch_mode" TEXT NOT NULL DEFAULT '10';
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "channel" "CustomsChannel" NOT NULL DEFAULT 'PENDIENTE';
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "transport_doc_number" TEXT;
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "manifest_number" TEXT;
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "has_article_160_guarantee" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "customs_declarations" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

-- customs_items
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "series_order" INTEGER;
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "product_code" TEXT;
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "goods_state" TEXT NOT NULL DEFAULT 'NUEVO';
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "destination_type" "SeriesDestinationType" NOT NULL DEFAULT 'MERCADERIA';
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "tpi_code" TEXT;
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "physical_quantity" DECIMAL(12, 4);
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "physical_unit" TEXT DEFAULT 'NIU';
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "net_weight_kg" DECIMAL(12, 4);
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "gross_weight_kg" DECIMAL(12, 4);
ALTER TABLE "customs_items" ADD COLUMN IF NOT EXISTS "ad_valorem_rate" DECIMAL(5, 2);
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
ALTER TABLE "import_orders" ADD COLUMN IF NOT EXISTS "quotation_id" TEXT;
ALTER TABLE "import_orders" ADD COLUMN IF NOT EXISTS "purchase_id" TEXT;
ALTER TABLE "import_orders" ADD COLUMN IF NOT EXISTS "purchase_doc_number" TEXT;
ALTER TABLE "import_orders" ADD COLUMN IF NOT EXISTS "purchase_doc_url" TEXT;

-- Cuentas PCGE base requeridas por default_accounting_mappings (COMPRA, PAGO, VENTA, IMPORTACION)
INSERT INTO "accounting_accounts" ("id", "code", "name", "element", "nature", "parent_code", "level", "is_active")
VALUES
  (gen_random_uuid()::text, '1041',  'Cuentas corrientes operativas',                    'Activo',            'Deudora',   '104',  4, true),
  (gen_random_uuid()::text, '12121', 'Emitidas en cartera - M.N.',                       'Activo',            'Deudora',   '1212', 5, true),
  (gen_random_uuid()::text, '20111', 'Mercaderías manufacturadas - Costo',               'Activo realizable', 'Deudora',   '2011', 5, true),
  (gen_random_uuid()::text, '2811',  'Mercaderías por recibir',                          'Activo realizable', 'Deudora',   '281',  4, true),
  (gen_random_uuid()::text, '40111', 'IGV - Cuenta propia',                              'Pasivo',            'Acreedora', '4011', 5, true),
  (gen_random_uuid()::text, '42121', 'Facturas, boletas y otros comprobantes - Emitidas','Pasivo',            'Acreedora', '4212', 5, true),
  (gen_random_uuid()::text, '6011',  'Mercaderías',                                      'Gastos',            'Deudora',   '601',  4, true),
  (gen_random_uuid()::text, '60111', 'Mercaderías - Terceros',                           'Gastos',            'Deudora',   '6011', 5, true),
  (gen_random_uuid()::text, '60911', 'Costos vinculados con las compras - Mercaderías',  'Gastos',            'Deudora',   '6091', 5, true),
  (gen_random_uuid()::text, '6111',  'Variación de mercaderías',                         'Gastos',            'Acreedora', '611',  4, true),
  (gen_random_uuid()::text, '70111', 'Mercaderías - Terceros',                           'Ingresos',          'Acreedora', '7011', 5, true)
ON CONFLICT ("code") DO NOTHING;

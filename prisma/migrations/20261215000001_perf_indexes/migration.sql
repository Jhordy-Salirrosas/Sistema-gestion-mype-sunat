-- Índices para las lecturas de compras que más crecen con el volumen:
-- estado de cuenta del proveedor y consulta de pagos por referencia de compra.
CREATE INDEX IF NOT EXISTS "idx_np_supplier_statement"
  ON "national_purchases" ("company_id", "supplier_doc_number", "status", "issue_date");

CREATE INDEX IF NOT EXISTS "idx_tm_purchase_reference"
  ON "treasury_movements" ("company_id", "source_module", "direction", "source_reference_id");

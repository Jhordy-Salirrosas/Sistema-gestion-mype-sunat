-- AlterTable
ALTER TABLE "company_treasury_accounts"
  ADD COLUMN IF NOT EXISTS "bank_code" TEXT,
  ADD COLUMN IF NOT EXISTS "bank_name" TEXT,
  ADD COLUMN IF NOT EXISTS "account_number" TEXT;

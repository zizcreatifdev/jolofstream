-- Refonte V2, prompt 9 : prêts et avances en comptabilité, retrait du module
-- Contrats (données conservées dans "ContractArchive").
-- Migration idempotente : exécutable plusieurs fois dans l'éditeur SQL
-- Supabase, sur une base avec ou sans contrats.

-- ---------------------------------------------------------------------------
-- A. Prêts et avances
-- ---------------------------------------------------------------------------

-- A1. Prêts reçus (associé ou tiers)
CREATE TABLE IF NOT EXISTS "Loan" (
    "id" TEXT NOT NULL,
    "lenderType" TEXT NOT NULL,
    "lenderUserId" TEXT,
    "lenderName" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Loan_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Loan_date_idx" ON "Loan"("date");

-- A2. Remboursements
CREATE TABLE IF NOT EXISTS "LoanRepayment" (
    "id" TEXT NOT NULL,
    "loanId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "method" TEXT NOT NULL,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoanRepayment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "LoanRepayment_loanId_date_idx" ON "LoanRepayment"("loanId", "date");

-- A3. Dépense payée avec une avance (lien facultatif)
ALTER TABLE "Expense" ADD COLUMN IF NOT EXISTS "loanId" TEXT;

-- A4. Clés étrangères
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Loan_lenderUserId_fkey') THEN
    ALTER TABLE "Loan" ADD CONSTRAINT "Loan_lenderUserId_fkey"
      FOREIGN KEY ("lenderUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Loan_createdBy_fkey') THEN
    ALTER TABLE "Loan" ADD CONSTRAINT "Loan_createdBy_fkey"
      FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LoanRepayment_loanId_fkey') THEN
    ALTER TABLE "LoanRepayment" ADD CONSTRAINT "LoanRepayment_loanId_fkey"
      FOREIGN KEY ("loanId") REFERENCES "Loan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LoanRepayment_createdBy_fkey') THEN
    ALTER TABLE "LoanRepayment" ADD CONSTRAINT "LoanRepayment_createdBy_fkey"
      FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Expense_loanId_fkey') THEN
    ALTER TABLE "Expense" ADD CONSTRAINT "Expense_loanId_fkey"
      FOREIGN KEY ("loanId") REFERENCES "Loan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- B. Retrait du module Contrats
-- ---------------------------------------------------------------------------

-- B1. Archive en lecture seule, sans clé étrangère (hors schéma Prisma)
CREATE TABLE IF NOT EXISTS "ContractArchive" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "templateType" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "notes" TEXT,
    "fileUrl" TEXT,
    "signedAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "projectName" TEXT,
    "clientName" TEXT,
    "creatorName" TEXT,
    "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractArchive_pkey" PRIMARY KEY ("id")
);

-- B2 et B3. Copie des contrats avec les noms joints, puis suppression des clés
-- étrangères et de la table "Contract". Le tout dans un seul bloc : la table
-- n'est supprimée que si chaque contrat est bien présent dans l'archive.
DO $$
DECLARE
  fk RECORD;
  missing INTEGER;
BEGIN
  IF to_regclass('public."Contract"') IS NOT NULL THEN
    INSERT INTO "ContractArchive" (
      "id", "projectId", "clientId", "templateType", "status", "notes",
      "fileUrl", "signedAt", "createdBy", "createdAt", "updatedAt",
      "projectName", "clientName", "creatorName", "archivedAt"
    )
    SELECT
      c."id", c."projectId", c."clientId", c."templateType", c."status", c."notes",
      c."fileUrl", c."signedAt", c."createdBy", c."createdAt", c."updatedAt",
      p."title",
      cl."name",
      NULLIF(TRIM(CONCAT_WS(' ', u."firstName", u."lastName")), ''),
      CURRENT_TIMESTAMP
    FROM "Contract" c
    LEFT JOIN "Project" p ON p."id" = c."projectId"
    LEFT JOIN "Client" cl ON cl."id" = c."clientId"
    LEFT JOIN "User" u ON u."id" = c."createdBy"
    ON CONFLICT ("id") DO NOTHING;

    SELECT COUNT(*) INTO missing
    FROM "Contract" c
    WHERE NOT EXISTS (SELECT 1 FROM "ContractArchive" a WHERE a."id" = c."id");
    IF missing > 0 THEN
      RAISE EXCEPTION 'Archive incomplète : % contrat(s) non copiés, table "Contract" conservée', missing;
    END IF;

    FOR fk IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'public."Contract"'::regclass AND contype = 'f'
    LOOP
      EXECUTE format('ALTER TABLE "Contract" DROP CONSTRAINT %I', fk.conname);
    END LOOP;

    DROP TABLE "Contract";
  END IF;
END $$;

-- B4. Anciennes notifications « contrat signé »
DELETE FROM "Notification" WHERE "type" = 'contrat_signe';

-- AlterTable
ALTER TABLE "Bug" ADD COLUMN "reopenCount" INTEGER NOT NULL DEFAULT 0;

-- Bugs que já estão reabertos contam como 1 volta
UPDATE "Bug" SET "reopenCount" = 1 WHERE "status" = 'REOPENED';

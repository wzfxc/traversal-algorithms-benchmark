-- AlterEnum
ALTER TYPE "GraphKind" ADD VALUE 'grid';

-- AlterTable: earlier runs had no Jump Point Search, so their scanned cells are their edges
ALTER TABLE "runs" ADD COLUMN "scanned" INTEGER;
UPDATE "runs" SET "scanned" = "relaxed";
ALTER TABLE "runs" ALTER COLUMN "scanned" SET NOT NULL;

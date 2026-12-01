-- DropIndex
DROP INDEX "query_pairs_experiment_id_graph_id_idx";

-- AlterTable
ALTER TABLE "experiments" ADD COLUMN     "error" TEXT;

-- AlterTable
ALTER TABLE "query_pairs" ADD COLUMN     "seq" INTEGER NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "query_pairs_experiment_id_graph_id_seq_key" ON "query_pairs"("experiment_id", "graph_id", "seq");


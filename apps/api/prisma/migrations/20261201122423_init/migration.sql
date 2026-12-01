-- CreateEnum
CREATE TYPE "GraphKind" AS ENUM ('test', 'city', 'oblast', 'union', 'national', 'full');

-- CreateEnum
CREATE TYPE "ExperimentSource" AS ENUM ('cli', 'web');

-- CreateEnum
CREATE TYPE "ExperimentStatus" AS ENUM ('queued', 'running', 'done', 'failed');

-- CreateEnum
CREATE TYPE "PreprocessingAlgorithm" AS ENUM ('alt', 'ch');

-- CreateTable
CREATE TABLE "graphs" (
    "id" TEXT NOT NULL,
    "kind" "GraphKind" NOT NULL,
    "name_uk" TEXT NOT NULL,
    "nodes" INTEGER NOT NULL,
    "edges" INTEGER NOT NULL,
    "bbox" JSONB NOT NULL,
    "center_lat" DOUBLE PRECISION NOT NULL,
    "center_lon" DOUBLE PRECISION NOT NULL,
    "file_sha256" TEXT NOT NULL,
    "built_at" TIMESTAMP(3) NOT NULL,
    "partial" BOOLEAN NOT NULL DEFAULT false,
    "partial_reason" TEXT,

    CONSTRAINT "graphs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "experiments" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "source" "ExperimentSource" NOT NULL,
    "status" "ExperimentStatus" NOT NULL DEFAULT 'queued',
    "config" JSONB NOT NULL,
    "environment" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "experiments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "query_pairs" (
    "id" SERIAL NOT NULL,
    "experiment_id" INTEGER NOT NULL,
    "graph_id" TEXT NOT NULL,
    "source" INTEGER NOT NULL,
    "target" INTEGER NOT NULL,
    "crow_distance_m" DOUBLE PRECISION NOT NULL,
    "dijkstra_rank" INTEGER,
    "optimal_cost" DOUBLE PRECISION,

    CONSTRAINT "query_pairs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "runs" (
    "id" SERIAL NOT NULL,
    "pair_id" INTEGER NOT NULL,
    "algorithm" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "time_ms_median" DOUBLE PRECISION NOT NULL,
    "time_ms_samples" DOUBLE PRECISION[],
    "expanded" INTEGER NOT NULL,
    "relaxed" INTEGER NOT NULL,
    "max_frontier" INTEGER NOT NULL,
    "cost" DOUBLE PRECISION,
    "path_nodes" INTEGER NOT NULL,
    "path_length_m" DOUBLE PRECISION NOT NULL,
    "path_time_s" DOUBLE PRECISION NOT NULL,
    "suboptimality" DOUBLE PRECISION,
    "found" BOOLEAN NOT NULL,

    CONSTRAINT "runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preprocessing" (
    "id" SERIAL NOT NULL,
    "graph_id" TEXT NOT NULL,
    "algorithm" "PreprocessingAlgorithm" NOT NULL,
    "params" JSONB NOT NULL,
    "time_ms" DOUBLE PRECISION NOT NULL,
    "bytes" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "preprocessing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "query_pairs_experiment_id_graph_id_idx" ON "query_pairs"("experiment_id", "graph_id");

-- CreateIndex
CREATE INDEX "runs_pair_id_idx" ON "runs"("pair_id");

-- CreateIndex
CREATE INDEX "runs_algorithm_idx" ON "runs"("algorithm");

-- AddForeignKey
ALTER TABLE "query_pairs" ADD CONSTRAINT "query_pairs_experiment_id_fkey" FOREIGN KEY ("experiment_id") REFERENCES "experiments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "query_pairs" ADD CONSTRAINT "query_pairs_graph_id_fkey" FOREIGN KEY ("graph_id") REFERENCES "graphs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "runs" ADD CONSTRAINT "runs_pair_id_fkey" FOREIGN KEY ("pair_id") REFERENCES "query_pairs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preprocessing" ADD CONSTRAINT "preprocessing_graph_id_fkey" FOREIGN KEY ("graph_id") REFERENCES "graphs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

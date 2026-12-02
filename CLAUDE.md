# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project state

Diploma thesis project: a web app comparing pathfinding algorithms on grids and on real road graphs of Ukrainian oblasts from OpenStreetMap, with the emphasis on reproducible benchmarks.

The specification [docs/SPEC.md](docs/SPEC.md) (in Ukrainian) is the source of truth; read it before implementing. **Implemented so far** (see docs/PLAN.md): the scaffold, the data pipeline with all graphs, all packages, `apps/api`, the `apps/bench` CLI, and `apps/web` with the home, `/grid`, `/region`, `/national`, `/compare` and `/experiments` pages. All algorithms but the optional CH are in place (stages 1–10; the final runs of stage 10 are started by the author, never by Claude). Experiments run on road graph files or on generated grids (E8). `spikes/region-sizing/` is throwaway measurement code: never import it. Update this file wherever the code diverges.

## Workflow (SPEC §15–16)

- [docs/PLAN.md](docs/PLAN.md) (in Ukrainian) tracks progress. Implement one stage at a time and show the result before starting the next; tick items only once verified and keep the progress table current. Its section on approved spec changes overrides SPEC.md.
- After each stage: run lint, typecheck and tests; commit with a Conventional Commits message; report what was done, how to verify it and what comes next.
- Ask the author when the spec is contradictory, infeasible or clearly improvable; do not change it silently. Decisions in §2 are fixed.
- Justify any dependency or service outside the §3 stack. No Redis/BullMQ.
- Code and identifiers in English; UI text in Ukrainian, all of it in a single dictionary file `uk.ts`.

## Commands

Node 26, pnpm 12.

```bash
pnpm install
docker compose up -d db  # PostgreSQL on localhost:5433 (5432 is taken by a local install)
pnpm test                # Vitest, all workspaces; API tests need the database running
pnpm test packages/graph/src/foo.test.ts -t "name"   # one file / one test
pnpm lint                # ESLint + Prettier check
pnpm format              # Prettier write
pnpm typecheck
pnpm db:migrate          # apply migrations (after: cp .env.example .env)
pnpm db:sync-graphs      # data/graphs/*.meta.json -> `graphs` table
pnpm bench run --config experiments/e1.yaml   # continues an equal unfinished experiment
pnpm bench run --graphs kyiv,lviv --algorithms dijkstra,astar --pairs 1000 --repeats 5 --seed 42 --metric length
pnpm bench list
pnpm bench archive 21-65 67             # service series: hidden in /experiments (unarchive brings them back)
pnpm bench final --list                 # every final run of the thesis with a time estimate (experiments/final.yaml)
pnpm bench final                        # warm-up run, then E1-E8 in order; the same command continues after an interruption
pnpm bench export <experimentId> --out results.csv
pnpm figures [--only E1,E2] [--experiment 67]   # thesis tables and charts -> docs/thesis-figures/ (reads the database; never while final runs are going; the README index lists only what this call built)
pnpm bench preprocess --graph kyiv --algorithm alt --landmarks 16   # recompute and time landmarks
pnpm dev                 # API on :4000 (Swagger at /api/docs) and web on :3000
pnpm build               # production build of the web app
pnpm --filter @pathfinding/db exec prisma migrate dev --name <change>    # after editing schema.prisma
pnpm --filter @pathfinding/db db:generate                                 # then regenerate the client
pnpm data:build --graph chernivtsi  # also --kind oblast, --all, --force; first run reads the 886 MB extract
pnpm graph:info chernivtsi          # N, M, load time
docker compose run --rm pipeline build_graphs.py --graph chernivtsi
pnpm graph:info --all               # TypeScript reads every built graph
pnpm search:compare chernivtsi 100 length   # quick algorithm comparison, not the benchmark

# from data-pipeline/
.venv/Scripts/python validate_builder.py --graph chernivtsi   # builder vs OSMnx
.venv/Scripts/python report_graphs.py    # tables of docs/measurements/graphs.md (all graphs built)
.venv/Scripts/python analyze_gaps.py     # why partial graphs fall apart

# Python, from data-pipeline/ (venv in .venv, setup in README)
.venv/Scripts/python -m pytest -k name
.venv/Scripts/python -m ruff check .
.venv/Scripts/python -m ruff format .
.venv/Scripts/python tests/make_fixture.py   # after a format change
```

Docker (root `Dockerfile` with targets `api` and `web`):

```bash
docker compose up                      # db, api :4000 (Swagger at /api/docs), web :3000; graphs are mounted from data/graphs
docker compose run --rm bench list     # CLI in a container (profile tools); final timings only on the host
```

TypeScript is pinned to 6.0 because typescript-eslint does not support 7. Packages export their TypeScript source directly (no build step). `tsconfig.base.json` has `types: []`; only `api`, `bench`, `db` and `experiments` get Node types, and ESLint forbids Node imports in the browser-reachable packages. Tests go in `{apps,packages}/*/{src,test}/**/*.test.ts`.

## Architecture

pnpm monorepo: `apps/{web,api,bench}`, `packages/{graph,algorithms,grid,shared,experiments,db}`, and a separate Python `data-pipeline/`.

Data flow: Python (offline only) → `data/graphs/<id>.bin` + `<id>.meta.json` → TypeScript runtime reads them. PostgreSQL (Prisma) stores only graph metadata, experiments and results, never the graphs themselves.

Package dependencies: `shared` ← `graph` ← `algorithms` ← (`api`, `bench`). `grid` depends on `graph` and `algorithms`. `web` imports only `shared` (types) and `grid` (maze generation and cell ↔ node mapping). `experiments` depends on `shared`, `graph` and `algorithms` and is used by `db`, `api` and `bench`; `db` (Prisma) depends on `experiments`, `graph` and `shared` and is used by `api` and `bench`. The main entry points of `graph`, `algorithms` and `grid` must stay browser-safe; file reading goes in a separate `./node` entry (`src/node/`). In `graph`, `src/node`, `test` and `scripts` each have their own `tsconfig.json` with Node types, so that the main one proves browser safety.

Env: `.env.example` holds host values (database on `localhost`, local graphs path, a relative `GRAPHS_DIR` resolves from the repo root); `docker-compose.yml` overrides them for containers.

Invariants that span several packages:

- **Algorithms are written once**, in `packages/algorithms`, and used by both the API and the bench CLI. The frontend never searches, not even on the grid: it calls the API and replays the returned trace.
- Algorithms are pure functions over the `Graph` interface with one shared signature, with no Fastify, Prisma or filesystem dependencies. Grids are built as an in-memory `Graph`, so the same code serves grids and roads (JPS is grid-only).
- **Binary graph format** (CSR, little-endian, 64-byte header with magic `PFG1`, 8-byte aligned sections, SPEC §6) is written by Python and read zero-copy by `packages/graph`. The writer is `data-pipeline/export_format.py`, the reader `packages/graph/src/format.ts`, the shared fixture `data-pipeline/tests/fixtures/`; change them together. Graphs are listed in `data-pipeline/regions.yaml` and built by `builder.py` (vertices only at junctions and road ends, largest strongly connected component; `meta.connectivity` says how much it keeps). `kherson` and `zaporizhzhia` are `partial`: the component with the oblast centre, with `partial_reason`; experiments E1 and E2 skip partial graphs unless asked, and `/region` shows a note. Towns farther than 5 km from a graph are not anchors (`meta.dropped_anchors`). Measurement reports are in docs/measurements/. The committed test graph is `data/graphs/kopychyntsi.bin`; other graphs are generated and git-ignored.
- Edge lengths are never below the haversine distance of their end points (the writer enforces it; both sides use radius 6 371 009 m).
- The online `ExperimentRunner` in the API and the bench CLI must execute the same `runExperiment` code from `packages/experiments`. The queue is the `experiments` table.
- API request/response schemas are Zod, in `packages/shared`, shared with the frontend. Errors are `{ error: { code, message } }`.
- Searches in the API run in a `worker_threads` pool; graphs are shared with workers through `SharedArrayBuffer` (`GRAPH_CACHE_MB` defaults to 1024).
- A trace is an `Int32Array` of `[type, node, prev]` triples, at most 200 000 events, sampled above that.

Experiments (`packages/experiments`, `packages/db`, `apps/bench`):

- Every variant is measured in an isolate of its own (`isolate.ts`, `config.isolation`: a process by default, or a worker thread), one at a time; processes are pinned to the performance cores (`affinity.ts`). Final runs need the Windows power mode "best performance" and a discarded warm-up run before a series; the caller only coordinates. Without `createMeasurer` (tests) everything runs in the calling thread. Do not measure two variants in one isolate: it changes their times (docs/measurements/isolation.md).
- Grids are graphs named by their generator (`parseGridId` in shared); `graphs` rows of kind `grid` have no files.
- `runExperiment` knows nothing of the database: it hands results to an `ExperimentStore`, pair by pair in one transaction, and skips pairs the store already has (`query_pairs.seq`). Measuring is synchronous; saving is awaited between pairs.
- Every random choice is seeded per graph and purpose (`randomFor`), so a continued run has the same pairs and the same algorithm order.
- `planExperiment` resolves a configuration into the stored one (graphs, pair counts, file hashes, explicit options). The CLI continues an experiment only if that is identical; a rebuilt graph stops it.
- `executeExperiment` (db) is the one way to run a stored experiment: environment per session, `requireAcPower`, status. Only `ConfigError` and `OptimalityError` messages are stored and shown (`publicError`).
- Changing the order or content of the random draws changes the pairs of future experiments: do not do it casually.
- `sampling: anchors` (E7) takes every pair of the towns of a graph: `PlannedGraph.anchors` holds their vertices, `pairs` does not apply. `bench preprocess` times landmarks only on mains power in the best-performance mode (`--allow-slow` overrides), records the power in `preprocessing.params`, and discards its first build.
- Dashboard logic is pure, in `apps/web/lib/experiment-charts.ts`; chart exports are redrawn in the light theme.

API (`apps/api`):

- Request and response schemas live in `packages/shared/src/api.ts`; the binary formats for traces (`PFE1`) and networks (`PFN1`) in `binary.ts`; every Ukrainian string in `uk.ts`.
- `buildApp` (app.ts) is separate from `server.ts` for tests. Graph lists come from the `meta.json` files, not the database; only experiments need the database.
- Workers get the graph as a `SharedArrayBuffer`, parse it per task and keep nothing, so `GraphCache` alone decides what is cached. A worker collects garbage before a task on a different graph than its previous one (otherwise it retains evicted graphs); an idle worker keeps its last graph (docs/measurements/memory.md). `RouteService` counts active searches itself: piscina's `maxQueue` does not apply to abortable tasks.
- The Prisma schema and client live in `packages/db`; the client is generated into its `src/generated/` (git-ignored) by the root `postinstall`.
- `ExperimentRunner` runs one queued web experiment at a time in a worker thread; `running` ones are requeued on start.
- On Windows, stopping `pnpm dev` can leave the server process holding port 4000.

Web (`apps/web`, Next.js 16, Tailwind 4, shadcn/ui):

- Logic lives in `lib/` as pure modules with tests (`playback`, `grid-model`, `url-state`, `store`); components stay thin.
- Canvases subscribe to the zustand store and redraw in `requestAnimationFrame`; they do not re-render React per frame. A grid is drawn as one pixel per cell, then scaled.
- Any change of the question bumps `revision`, clears results and drops late answers.
- Add shadcn components with `pnpm dlx shadcn@latest add <name>` from `apps/web`, then replace its `import { cn } from 'cn'` with `@/lib/utils` (clsx + tailwind-merge; the author prefers mature dependencies over the `cn` package), remove `cn` and check which dependencies it left out. Theme variables are in `app/globals.css`.
- `agentRules: false` in `next.config.ts` stops `next dev` from writing AGENTS.md.

## Rules that affect measurement validity

- Bidirectional searches stop at topF + topB >= best and count `expanded` on both sides. JPS `expanded` counts jump points: compare it with A* by time, not by expansions.
- ALT gets its data in `options.landmarks`; it is built by `preprocessLandmarks` and cached through `@pathfinding/algorithms/node`. Distances stay Float64: rounding would break consistency.
- `ALGORITHM_GRAPHS` (shared) says where an algorithm is offered, `ALGORITHMS[id].supports(graph)` whether it can run.
- A* and weighted A* never reopen an expanded vertex, so their guarantees need a consistent heuristic. `equirectangular` is not even admissible; compare costs with Dijkstra only where `ALGORITHMS[id].isOptimal(graph, options)` is true.
- All algorithms test for the target when expanding it, so that `expanded` is comparable. Each is a separate file with its own loop on purpose: do not merge them behind per-vertex callbacks.
- Algorithm tests import the grid by relative path (`../../grid/src`): a package dependency would be a cycle, since `grid` depends on `algorithms`.
- Hot loops allocate no per-node objects: typed arrays, a typed-array binary heap with lazy deletion, and a `SearchWorkspace` reused through a generation counter, used identically by every algorithm.
- `trace: 'none'` (what benchmarks measure) must add no tracing overhead; stats counters are always collected.
- With `metric: 'time'` the heuristic is distance divided by the graph's maximum speed (from `meta.json`), otherwise it is inadmissible.
- DFS is iterative.
- Benchmarks (SPEC §11.2): identical seeded pairs for all algorithms, warm-up, repeats with median and all samples stored, shuffled algorithm order per pair, `--expose-gc` with GC only between blocks, one worker for final timings, environment recorded including the power state (final runs on mains power). 1000 pairs × 5 repeats for `city`/`oblast`/`national`, 300 × 5 for `union`/`full`; results are stored pair by pair and a rerun skips finished pairs. A cost mismatch with Dijkstra from an optimal algorithm stops the run.
- TypeScript `strict`, no `any` in public interfaces. Each algorithm gets its own file with JSDoc (idea, complexity, guarantees, source); this feeds the thesis text, so keep the code readable.

## Frontend constraints

- MapLibre and deck.gl only in client components, loaded via `next/dynamic` with `ssr: false`.
- Replaying a trace only moves a `DataFilterExtension` range in `requestAnimationFrame`: the GPU buffers are built once per result (`lib/map-trace.ts`). No React state per event or per frame.
- Map pages (`/region`, `/national`, `/compare`) are `MapPage` with a `mode`; `/national` offers only the `ukraine-major` graph. Map pages share `lib/map-store.ts`; `enter(mode, query)` takes the state from the link. Bumping `revision` clears results and drops late answers.
- Page state (graph, points, algorithms) lives in URL query parameters.
- Algorithm colors come from one colorblind-safe palette in `shared`.
- The road network is not drawn by default (only trace and path); the "show network" toggle exists for `city`, `oblast` and `national` graphs only.
- Show the "© OpenStreetMap contributors" attribution on maps (ODbL).
- Without the internet the base style fails to load: `MapView` calls `onOffline`, switches to `FALLBACK_STYLE` (`lib/map-offline.ts`) and the page draws the graph boundary and the roads. Theme: `lib/theme.ts` (system/light/dark, `data-theme` on `<html>`, set by a script before the first paint); components that cannot follow CSS variables use `useDark()`.

## Out of scope

Hosting/deployment (but keep everything configurable by environment variables), authentication, arbitrary user-requested areas, traffic, turn restrictions, public transport, mobile UI.

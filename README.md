# Порівняння алгоритмів пошуку шляху

Вебдодаток дипломного проєкту: BFS, DFS, Dijkstra, A* та інші алгоритми на сітці й на дорожніх графах міст України.

> Чернетка. Зараз є лише каркас монорепозиторію. Стан робіт — [docs/PLAN.md](docs/PLAN.md), специфікація — [docs/SPEC.md](docs/SPEC.md).

## Вимоги

- Node.js 26
- pnpm 12
- Docker з Compose

## Запуск того, що вже є

```bash
pnpm install
cp .env.example .env
docker compose up -d db   # PostgreSQL на localhost:5433
pnpm lint
pnpm typecheck
pnpm test
```

## Структура

- `apps/` — `web`, `api`, `bench`
- `packages/` — `shared`, `graph`, `algorithms`, `grid`, `experiments`
- `data/graphs/` — згенеровані графи

## Дані

Дорожні мережі походять з OpenStreetMap і поширюються за ліцензією ODbL: © OpenStreetMap contributors.

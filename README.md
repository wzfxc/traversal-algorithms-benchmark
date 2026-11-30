# Порівняння алгоритмів пошуку шляху

Вебдодаток дипломного проєкту: BFS, DFS, Dijkstra, A* та інші алгоритми на сітці й на дорожніх графах міст України.

> Чернетка. Зараз є каркас монорепозиторію, конвеєр даних і читання графів. Стан робіт — [docs/PLAN.md](docs/PLAN.md), специфікація — [docs/SPEC.md](docs/SPEC.md).

## Вимоги

- Node.js 26
- pnpm 12
- Docker з Compose
- Python 3.11+ (лише для збирання графів без Docker)

## Запуск того, що вже є

```bash
pnpm install
cp .env.example .env
docker compose up -d db   # PostgreSQL на localhost:5433
pnpm lint
pnpm typecheck
pnpm test
```

## Збирання графів

Список міст — `data-pipeline/cities.yaml`. Результат з’являється в `data/graphs/`; Копичинці вже є в репозиторії.

Через Docker (Python не потрібен):

```bash
docker compose run --rm pipeline build_city.py --city kyiv
```

Або локально (Windows; на Linux і macOS замість `Scripts` — `bin`):

```bash
python -m venv data-pipeline/.venv
data-pipeline/.venv/Scripts/python -m pip install -e "data-pipeline[dev]"
pnpm data:build --city kyiv   # або --all; --force перезбирає
pnpm graph:info kyiv
```

## Структура

- `apps/` — `web`, `api`, `bench`
- `packages/` — `shared`, `graph`, `algorithms`, `grid`, `experiments`
- `data-pipeline/` — Python: OpenStreetMap → бінарні графи
- `data/graphs/` — згенеровані графи

## Дані

Дорожні мережі походять з OpenStreetMap і поширюються за ліцензією ODbL: © OpenStreetMap contributors.

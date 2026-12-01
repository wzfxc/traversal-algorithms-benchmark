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

Усі графи перелічені в `data-pipeline/regions.yaml` і будуються з одного зафіксованого витягу Geofabrik (886 МБ, завантажується під час першої збірки в `data/raw/geofabrik/`). Geofabrik зберігає датовані файли обмежений час, тому бережіть свою копію. Результат — у `data/graphs/`; Копичинці вже є в репозиторії.

Локально (Windows; на Linux і macOS замість `Scripts` — `bin`):

```bash
python -m venv data-pipeline/.venv
data-pipeline/.venv/Scripts/python -m pip install -e "data-pipeline[dev]"
pnpm data:build --graph chernivtsi   # або --kind oblast, --all; --force перезбирає
pnpm graph:info chernivtsi
```

Або через Docker:

```bash
docker compose run --rm pipeline build_graphs.py --graph chernivtsi
```

## Структура

- `apps/` — `web`, `api`, `bench`
- `packages/` — `shared`, `graph`, `algorithms`, `grid`, `experiments`
- `data-pipeline/` — Python: OpenStreetMap → бінарні графи
- `data/graphs/` — згенеровані графи

## Дані

Дорожні мережі походять з OpenStreetMap і поширюються за ліцензією ODbL: © OpenStreetMap contributors.

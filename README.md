# Порівняння алгоритмів пошуку шляху

Вебдодаток дипломного проєкту: BFS, DFS, Dijkstra, A* та інші алгоритми на сітці й на дорожніх графах міст України.

> Чернетка. Зараз є каркас монорепозиторію, конвеєр даних, усі графи, алгоритми BFS, DFS, Dijkstra, Greedy, A*, Weighted A*, двонаправлені Dijkstra і A*, ALT та Jump Point Search, сітка, бекенд API, бенчмарк-CLI та сторінки сітки, регіону, порівняння й досліджень. Таблиця графів — [docs/measurements/graphs.md](docs/measurements/graphs.md). Стан робіт — [docs/PLAN.md](docs/PLAN.md), специфікація — [docs/SPEC.md](docs/SPEC.md).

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

## Запуск застосунку

```bash
cp .env.example .env
docker compose up -d db
pnpm db:migrate
pnpm db:sync-graphs
pnpm dev                  # застосунок: http://localhost:3000, API: http://localhost:4000/api (документація — /api/docs)
```

Тести API потребують запущеної БД і самі створюють базу `pathfinding_test`.

Карти використовують підкладку OpenFreeMap, тому потрібен інтернет (адреса стилю — `NEXT_PUBLIC_MAP_STYLE_URL`). Мережа доріг © OpenStreetMap contributors (ODbL).

**Пам'ять.** `GRAPH_CACHE_MB` обмежує кеш графів, а не всю пам'ять процесу: поза лімітом лишаються воркери з робочими масивами та витіснені графи, які ще тримає запит або для яких це останній граф простоюючого воркера. З повним графом і двома воркерами процес займає близько 0,5 ГБ. Деталі — [docs/measurements/memory.md](docs/measurements/memory.md).

## Збирання графів

Усі графи перелічені в `data-pipeline/regions.yaml` і будуються з одного зафіксованого витягу Geofabrik (886 МБ, завантажується під час першої збірки в `data/raw/geofabrik/`). Geofabrik зберігає датовані файли обмежений час, тому бережіть свою копію. Результат — у `data/graphs/`; Копичинці вже є в репозиторії.

Локально (Windows; на Linux і macOS замість `Scripts` — `bin`):

```bash
python -m venv data-pipeline/.venv
data-pipeline/.venv/Scripts/python -m pip install -e "data-pipeline[dev]"
pnpm data:build --graph chernivtsi   # або --kind oblast, --all; --force перезбирає
pnpm graph:info chernivtsi           # або --all
```

Або через Docker:

```bash
docker compose run --rm pipeline build_graphs.py --graph chernivtsi
```

Херсонська та Запорізька області — часткові графи: у даних OSM їхні частини не з'єднані дорогами, тому граф охоплює лише частину з обласним центром.

## Порівняння алгоритмів

```bash
pnpm search:compare chernivtsi 100 length   # граф, кількість пар, метрика
```

Це швидка перевірка, а не бенчмарк. Результати — [docs/measurements/algorithms.md](docs/measurements/algorithms.md).

## Експерименти

Потрібні запущена БД із застосованими міграціями (`pnpm db:migrate`) і зібрані графи.

```bash
pnpm bench run --config experiments/e1.yaml     # E1: п'ять областей, 1000 пар × 5 повторів
pnpm bench run --graphs kyiv,lviv --algorithms dijkstra,astar --pairs 100 --name test
pnpm bench list
pnpm bench export 1 --out results.csv
pnpm bench preprocess --graph kyiv --algorithm alt --landmarks 16   # орієнтири ALT і ціна передобчислення
```

Орієнтири ALT кешуються в `data/graphs/landmarks/`; якщо їх немає, їх обчислює перший запит чи експеримент (на повному графі це десятки секунд).

Результати пишуться в БД попарно: після переривання та сама команда продовжує з місця зупинки (`--fresh` починає заново). Час міряється навколо кожного виклику (`process.hrtime`), зберігається медіана і всі семпли. Cost алгоритмів, що гарантують оптимум, звіряється з Dijkstra; розбіжність зупиняє прогін. Часткові графи пропускаються, якщо не задано `includePartial: true`.

**Фінальні виміри — лише від мережі й у режимі найвищої продуктивності** (Windows: Параметри → Система → Живлення → Режим живлення), без інших навантажень і з одним воркером. Кожен алгоритм міряється в окремому процесі, на гібридному процесорі — лише на P-ядрах. Перед серією прогонів робиться один розминковий. `requireAcPower: true` у конфігурації не дасть почати прогін від батареї; режим живлення, процесор, версія Node і коміт зберігаються з кожним сеансом. Живлення перевіряється на початку сеансу: не відключайте ноутбук під час прогону.

Перегляд — сторінка `/experiments`: таблиця, графіки (експорт PNG і SVG), CSV.

## Структура

- `apps/` — `web`, `api`, `bench`
- `packages/` — `shared`, `graph`, `algorithms`, `grid`, `experiments`, `db`
- `experiments/` — YAML-конфігурації експериментів
- `data-pipeline/` — Python: OpenStreetMap → бінарні графи
- `data/graphs/` — згенеровані графи

## Дані

Дорожні мережі походять з OpenStreetMap і поширюються за ліцензією ODbL: © OpenStreetMap contributors.

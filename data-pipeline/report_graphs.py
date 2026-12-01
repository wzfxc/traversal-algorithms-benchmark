"""Regenerate the tables of docs/measurements/graphs.md from the metadata of the built graphs.

    python report_graphs.py

Only the text between the `<!-- tables:... -->` markers is replaced.
"""

import json
import re
import sys

from build_graphs import KINDS, REPO_ROOT, load_catalog, resolve_dir

REPORT = REPO_ROOT / "docs" / "measurements" / "graphs.md"
START, END = "<!-- tables:start -->", "<!-- tables:end -->"

# Land area in km2: Wikidata P2046, read 2026-12-01. Sevastopol is not returned by that query;
# its 864 km2 is the commonly cited figure and was not verified. Merged regions are sums.
LAND_AREA_KM2 = {
    "cherkasy": 20900, "chernihiv": 31865, "chernivtsi": 8097, "crimea": 26081 + 864,
    "dnipropetrovsk": 31914, "donetsk": 26517, "ivano-frankivsk": 13900, "kharkiv": 31415,
    "kherson": 28461, "khmelnytskyi": 20629, "kirovohrad": 24588, "kyiv-oblast": 28131 + 848,
    "luhansk": 26684, "lviv": 21833, "mykolaiv": 24598, "odesa": 33310, "poltava": 28748,
    "rivne": 20047, "sumy": 23834, "ternopil": 13823, "vinnytsia": 26513, "volyn": 20143,
    "zakarpattia": 12777, "zaporizhzhia": 27180, "zhytomyr": 29832,
}  # fmt: skip


def number(value: float, digits: int = 0) -> str:
    return f"{value:,.{digits}f}".replace(",", " ").replace(".", ",")


def table(header: list[str], rows: list[list[str]]) -> str:
    lines = [header, ["---"] * len(header), *rows]
    return "\n".join("| " + " | ".join(line) + " |" for line in lines)


def render(graphs: list[dict]) -> str:
    """`graphs` are metadata dictionaries in the order they should be listed."""

    def name(meta):
        return f"`{meta['id']}`" + (" ⚠" if meta["partial"] else "")

    sizes = table(
        ["Граф", "`kind`", "Вершини", "Ребра", "Розмір, МБ", "Збірка, с", "Якорі"],
        [
            [
                name(m),
                m["kind"],
                number(m["nodes"]),
                number(m["edges"]),
                number(m["file_size"] / 1e6, 2),
                number(m["build_seconds"], 1),
                str(len(m["anchors"])),
            ]
            for m in graphs
        ],
    )
    completeness = table(
        ["Граф", "Вершин лишилось", "Доріг лишилось", "Відпало вершин", "Відпало доріг, км"],
        [
            [
                name(m),
                number(100 * m["connectivity"]["kept_vertex_share"], 1) + "%",
                number(100 * m["connectivity"]["kept_length_share"], 1) + "%",
                number(m["connectivity"]["dropped_vertices"]),
                number(m["connectivity"]["dropped_length_km"]),
            ]
            for m in graphs
        ],
    )

    regions = [m for m in graphs if m["id"] in LAND_AREA_KM2]
    rows = []
    for m in regions:
        c = m["connectivity"]
        # Junctions before the component filter, per square kilometre of land.
        density = (m["nodes"] + c["dropped_vertices"]) / LAND_AREA_KM2[m["id"]]
        rows.append((name(m), m["area_km2"], LAND_AREA_KM2[m["id"]], density))
    median = sorted(r[3] for r in rows)[len(rows) // 2]
    areas = table(
        ["Регіон", "Площа полігона, км²", "Суходіл за Wikidata, км²", "Перехресть на км²"],
        [[r[0], number(r[1]), number(r[2]), number(r[3], 2)] for r in rows],
    )

    dropped = table(
        ["Граф", "Прибрані міста (відстань до графа, км)"],
        [
            [
                name(m),
                ", ".join(
                    f"{a['name_uk']} ({number(a['distance_m'] / 1000)})"
                    for a in m["dropped_anchors"]
                ),
            ]
            for m in graphs
            if m["dropped_anchors"]
        ],
    )
    return "\n\n".join(
        [
            "## Розміри та час збірки",
            sizes,
            "## Повнота: що відпадає при виборі компоненти",
            completeness,
            "## Площі та щільність регіонів",
            areas,
            f"Медіана щільності по регіонах: {number(median, 2)}.",
            "## Прибрані якірні точки",
            dropped,
        ]
    )


def main() -> int:
    _, catalog = load_catalog()
    graphs_dir = resolve_dir("GRAPHS_DIR", "data/graphs")
    graphs = []
    for entry in sorted(catalog.values(), key=lambda g: KINDS.index(g["kind"])):
        path = graphs_dir / f"{entry['id']}.meta.json"
        if not path.exists():
            raise SystemExit(f"{entry['id']} is not built")
        graphs.append(json.loads(path.read_text(encoding="utf-8")))

    text = REPORT.read_text(encoding="utf-8")
    block = f"{START}\n\n{render(graphs)}\n\n{END}"
    text, count = re.subn(f"{START}.*{END}", lambda _: block, text, flags=re.DOTALL)
    if count != 1:
        raise SystemExit(f"{REPORT} lacks the table markers")
    REPORT.write_text(text, encoding="utf-8", newline="\n")
    print(f"updated {REPORT} ({len(graphs)} graphs)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

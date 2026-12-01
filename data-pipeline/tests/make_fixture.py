"""The hand-made graph shared by the Python and TypeScript format tests.

Regenerate the committed fixture after a format change: `python tests/make_fixture.py`.
Expected values are also hard-coded in packages/graph/test/format.test.ts.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from export_format import GraphData, build_csr, write_graph  # noqa: E402

FIXTURE_DIR = Path(__file__).resolve().parent / "fixtures"
FIXTURE_ID = "small"
META = {"kind": "test", "name_uk": "Тестовий граф"}


def small_graph() -> GraphData:
    """Four vertices; 0<->1 two-way, a one-way cycle 1->2->3->0, one edge with geometry."""
    lat = [50.0, 50.0, 50.01, 50.01]
    lon = [30.0, 30.01, 30.01, 30.0]
    edges = [  # source, target, length, time, intermediate (lon, lat) points
        (2, 3, 800.0, 40.0, []),
        (0, 1, 1000.0, 50.0, []),
        (1, 0, 1000.0, 100.0, []),
        (3, 0, 1500.0, 60.0, [(29.995, 50.005)]),
        (1, 2, 1200.0, 60.0, []),
    ]
    sources, targets, length, time, geometry = zip(*edges, strict=True)
    counts = [len(points) for points in geometry]
    points = [point for edge in geometry for point in edge]
    return build_csr(lat, lon, sources, targets, length, time, (counts, points))


if __name__ == "__main__":
    write_graph(small_graph(), FIXTURE_DIR, FIXTURE_ID, META)
    print(f"wrote {FIXTURE_DIR / FIXTURE_ID}.bin")

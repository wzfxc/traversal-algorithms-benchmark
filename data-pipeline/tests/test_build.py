import networkx as nx
import numpy as np

import build_city
from build_city import convert, hilbert_index


def test_hilbert_curve_visits_neighbours_in_turn():
    x, y = np.meshgrid(np.arange(8), np.arange(8))
    x, y = x.ravel(), y.ravel()
    d = hilbert_index(x, y, order=3)
    assert sorted(d.tolist()) == list(range(64))
    order = np.argsort(d)
    steps = np.abs(np.diff(x[order])) + np.abs(np.diff(y[order]))
    assert (steps == 1).all()


def test_convert_keeps_main_component_and_useful_edges():
    g = nx.MultiDiGraph(crs="epsg:4326")
    for node, (lon, lat) in {10: (30.0, 50.0), 20: (30.01, 50.0), 30: (30.02, 50.0)}.items():
        g.add_node(node, x=lon, y=lat)
    road = {"highway": "residential"}
    g.add_edge(10, 20, length=1000.0, maxspeed="40", **road)
    g.add_edge(10, 20, length=2000.0, maxspeed="40", **road)  # worse both ways: dropped
    g.add_edge(10, 20, length=1500.0, maxspeed="90", **road)  # longer but faster: kept
    g.add_edge(10, 10, length=50.0, **road)  # self-loop: dropped
    g.add_edge(20, 10, length=1000.0, **road)
    g.add_edge(20, 30, length=1000.0, **road)  # 30 is a dead end: outside the component

    graph = convert(g)

    assert (graph.n, graph.m) == (2, 3)
    assert sorted(graph.length.tolist()) == [1000.0, 1000.0, 1500.0]


def test_batch_skips_built_cities_and_survives_a_failure(tmp_path, monkeypatch):
    (tmp_path / "uzhhorod.meta.json").write_text("{}")
    attempted = []

    def fail_or_build(city):
        attempted.append(city["id"])
        if city["id"] == "kopychyntsi":
            raise RuntimeError("no network")
        g = nx.MultiDiGraph(crs="epsg:4326")
        g.add_node(1, x=30.0, y=50.0)
        g.add_node(2, x=30.01, y=50.0)
        g.add_edge(1, 2, length=1000.0, highway="residential")
        g.add_edge(2, 1, length=1000.0, highway="residential")
        return g

    monkeypatch.setattr(build_city, "download", fail_or_build)
    monkeypatch.setenv("GRAPHS_DIR", str(tmp_path))

    args = ["--city", "kopychyntsi", "--city", "uzhhorod", "--city", "lviv"]
    assert build_city.main(args) == 1
    assert attempted == ["kopychyntsi", "lviv"]
    assert (tmp_path / "lviv.bin").exists()
    assert not (tmp_path / "kopychyntsi.bin").exists()

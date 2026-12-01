import json

import numpy as np
from shapely import box

import build_graphs
from extract import Extract, RoadCollector, area_km2


def extract():
    collector = RoadCollector()
    collector.add({"highway": "primary"}, [(1, 30.0, 50.0), (2, 30.01, 50.0)])
    places = [
        {"name_uk": "Мале", "place": "town", "population": 10, "lon": 30.011, "lat": 50.001},
        {"name_uk": "Відрізане", "place": "town", "population": 5, "lon": 30.09, "lat": 50.0},
        {"name_uk": "Далеке", "place": "city", "population": 99, "lon": 35.0, "lat": 50.0},
    ]
    return Extract(collector.result(), {7: box(29.9, 49.9, 30.1, 50.1)}, places)


def test_catalog_is_consistent():
    source, graphs = build_graphs.load_catalog()
    by_kind = {k: [g for g in graphs.values() if g["kind"] == k] for k in build_graphs.KINDS}
    assert len(by_kind["oblast"]) == 25
    assert len(by_kind["city"]) == len(by_kind["national"]) == len(by_kind["full"]) == 1
    # 24 oblasts, Crimea, Sevastopol and the city of Kyiv.
    assert len(graphs["ukraine"]["relations"]) == 27
    assert source["file"] in source["url"]
    unions = [g for g in graphs.values() if g["kind"] == "union"]
    assert [len(g["members"]) for g in unions] == [3, 6, 12]
    for smaller, larger in zip(unions, unions[1:], strict=False):
        assert set(smaller["members"]) < set(larger["members"])
    assert not any(graphs[m].get("partial") for g in unions for m in g["members"])
    assert sorted(i for i, g in graphs.items() if g.get("partial")) == ["kherson", "zaporizhzhia"]


def test_batch_writes_meta_skips_built_and_survives_a_failure(tmp_path, monkeypatch):
    catalog = {
        "broken": {"id": "broken", "kind": "oblast", "name_uk": "Б", "relations": [404]},
        "good": {"id": "good", "kind": "oblast", "name_uk": "Д", "relations": [7]},
        "done": {"id": "done", "kind": "oblast", "name_uk": "Г", "relations": [7]},
    }
    source = {"file": "x.osm.pbf", "md5": "abc", "url": ""}
    monkeypatch.setattr(build_graphs, "load_catalog", lambda: (source, catalog))
    monkeypatch.setattr(build_graphs, "ensure_source", lambda *_: tmp_path / source["file"])
    monkeypatch.setattr(build_graphs, "load_extract", lambda *_: extract())
    monkeypatch.setenv("GRAPHS_DIR", str(tmp_path))
    (tmp_path / "done.meta.json").write_text("{}")

    assert build_graphs.main(["--kind", "oblast"]) == 1

    assert not (tmp_path / "broken.bin").exists()
    assert not (tmp_path / "done.bin").exists()
    meta = json.loads((tmp_path / "good.meta.json").read_text(encoding="utf-8"))
    assert (meta["kind"], meta["nodes"], meta["edges"]) == ("oblast", 2, 2)
    assert meta["source"] == {"file": "x.osm.pbf", "md5": "abc"}
    assert [a["name_uk"] for a in meta["anchors"]] == ["Мале"]  # the far city is outside
    assert 100 < meta["anchors"][0]["distance_m"] < 200
    # Inside the area but more than 5 km from the graph: not offered, only recorded.
    assert [a["name_uk"] for a in meta["dropped_anchors"]] == ["Відрізане"]
    assert (meta["partial"], meta["partial_reason"]) == (False, None)


def test_a_node_on_the_boundary_belongs_to_the_area():
    inside = build_graphs.mask_of(box(0, 0, 1, 1))
    assert inside(np.array([1.0, 0.5, 1.001]), np.array([0.5, 0.5, 0.5])).tolist() == [1, 1, 0]


def test_area_on_the_sphere():
    degree_km = 6371.009 * np.pi / 180
    expected = degree_km**2 * np.cos(np.radians(50))
    assert abs(area_km2(box(30, 49.5, 31, 50.5)) / expected - 1) < 1e-3

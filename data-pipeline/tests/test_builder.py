import re

import numpy as np
import pytest
import shapely
from osmnx import _overpass
from shapely import LineString, box

import config
from builder import build_graph, hilbert_index
from extract import RoadCollector, assemble_boundary, direction, is_drivable, parse_maxspeed

# Junctions are about 700 m apart: node id -> (lon, lat).
NODES = {
    1: (30.00, 50.00),
    2: (30.01, 50.00),
    3: (30.02, 50.00),
    4: (30.03, 50.00),
    5: (30.02, 50.01),
    6: (30.01, 50.01),
    7: (30.04, 50.00),
    8: (31.00, 50.00),  # 70 km away, for separate components
    9: (31.01, 50.00),
}


def roads(*ways):
    """Each way is (node ids, tags)."""
    collector = RoadCollector()
    for ids, tags in ways:
        collector.add({"highway": "residential", **tags}, [(i, *NODES[i]) for i in ids])
    return collector.result()


def edges(graph):
    """Set of (source node id, target node id, number of intermediate points)."""
    ids = {(lat, lon): i for i, (lon, lat) in NODES.items()}
    name = [ids[(lat, lon)] for lat, lon in zip(graph.lat, graph.lon, strict=True)]
    points = np.diff(graph.geom_offsets)
    return {
        (name[v], name[graph.targets[e]], int(points[e]))
        for v in range(graph.n)
        for e in range(graph.offsets[v], graph.offsets[v + 1])
    }


def test_points_in_the_middle_of_a_road_become_geometry():
    # Two ways meeting end to end are one road: node 2 and node 3 are not vertices.
    graph = build_graph(roads(([1, 2], {}), ([2, 3, 4], {})))
    assert edges(graph) == {(1, 4, 2), (4, 1, 2)}
    assert graph.length[0] == pytest.approx(3 * 714.8, rel=1e-3)
    assert graph.time[0] == pytest.approx(graph.length[0] / (40 / 3.6), rel=1e-6)


def test_junctions_and_dead_ends_are_vertices():
    graph = build_graph(roads(([1, 2, 3, 4], {}), ([3, 5], {})))
    assert edges(graph) == {(1, 3, 1), (3, 1, 1), (3, 4, 0), (4, 3, 0), (3, 5, 0), (5, 3, 0)}


def test_time_is_summed_per_segment_with_the_speed_of_each_way():
    graph = build_graph(roads(([1, 2], {"maxspeed": "90"}), ([2, 3], {"highway": "trunk"})))
    assert graph.time[0] == pytest.approx(714.8 / 25 + 714.8 / 25, rel=1e-3)


def test_one_way_loop_keeps_direction_and_dead_one_way_is_dropped():
    fast = {"maxspeed": "130"}
    graph = build_graph(
        roads(
            ([1, 2, 3], {}),
            ([3, 5, 6], {"oneway": "yes", **fast}),
            ([1, 6], {"oneway": "-1", **fast}),  # drivable only from 6 to 1
            ([3, 4, 7], {"oneway": "yes"}),  # no way back: outside the component
        )
    )
    # Node 1 joins a two-way road to a one-way one, so it stays a vertex. The loop 3-5-6-1 is a
    # longer but faster parallel of 3-2-1, so both are kept.
    assert edges(graph) == {(1, 3, 1), (3, 1, 1), (3, 1, 2)}


def test_parallel_edge_that_is_never_better_is_dropped():
    # The side roads to 4 and 7 make nodes 3 and 1 junctions.
    graph = build_graph(roads(([1, 2, 3], {}), ([3, 5, 6, 1], {}), ([3, 4], {}), ([1, 7], {})))
    assert edges(graph) == {(1, 3, 1), (3, 1, 1), (3, 4, 0), (4, 3, 0), (1, 7, 0), (7, 1, 0)}


def test_ring_without_a_junction_is_not_a_graph():
    with pytest.raises(ValueError):
        build_graph(roads(([1, 2, 3, 5, 6, 1], {})))


def test_reports_how_much_the_largest_component_keeps():
    stats = {}
    build_graph(roads(([1, 2, 3], {}), ([3, 4], {"oneway": "yes"})), stats=stats)
    # Node 4 can be reached but not left: two thirds of the length remain.
    assert stats["kept_vertex_share"] == pytest.approx(2 / 3, abs=1e-4)
    assert (stats["dropped_vertices"], stats["largest_dropped_component_vertices"]) == (1, 1)
    assert 0.7 < stats["kept_length_share"] < 0.85


def test_component_can_be_chosen_by_a_point():
    network = roads(([1, 2], {}), ([2, 3], {}), ([2, 6], {}), ([8, 9], {}))
    assert build_graph(network).n == 4  # the star around node 2
    stats = {}
    graph = build_graph(network, stats=stats, component_at=(50.0, 31.0))
    assert (graph.n, stats["dropped_vertices"]) == (2, 4)
    assert stats["largest_dropped_component_vertices"] == 4
    with pytest.raises(ValueError, match="no road junction"):
        build_graph(network, component_at=(51.0, 30.0))


def test_segments_leaving_the_area_are_cut():
    area = box(29.99, 49.99, 30.025, 50.02)
    graph = build_graph(
        roads(([1, 2, 3, 4, 7], {})),
        inside=lambda lon, lat: shapely.contains_xy(area, lon, lat),
    )
    assert edges(graph) == {(1, 3, 1), (3, 1, 1)}


def test_road_class_filter_for_the_national_graph():
    graph = build_graph(
        roads(([1, 2, 3], {"highway": "primary"}), ([3, 4], {"highway": "residential"})),
        highways=config.NATIONAL_HIGHWAYS,
    )
    assert edges(graph) == {(1, 3, 1), (3, 1, 1)}


@pytest.mark.parametrize(
    ("tags", "expected"),
    [
        ({}, 0),
        ({"oneway": "no"}, 0),
        ({"oneway": "yes"}, 1),
        ({"oneway": "-1"}, -1),
        ({"junction": "roundabout"}, 1),
    ],
)
def test_direction(tags, expected):
    assert direction(tags) == expected


@pytest.mark.parametrize(
    ("value", "expected"),
    [("50", 50), ("50 km/h", 50), ("30 mph", 48.28), ("UA:urban", 50), ("60|80", 70)],
)
def test_maxspeed(value, expected):
    assert parse_maxspeed(value) == pytest.approx(expected, rel=1e-3)


@pytest.mark.parametrize("value", [None, "none", "walk", "600", "0", "50;60"])
def test_unusable_maxspeed(value):
    assert np.isnan(parse_maxspeed(value))


def test_filter_is_the_drive_filter_of_osmnx():
    clauses = re.findall(r'\["(\w+)"(?:!~"([^"]*)")?\]', _overpass._get_network_filter("drive"))
    assert {key: pattern for key, pattern in clauses if pattern} == config.DRIVE_EXCLUDE
    assert ("highway", "") in clauses
    assert is_drivable({"highway": "residential"})
    assert not is_drivable({"highway": "service"})
    assert not is_drivable({"highway": "residential", "access": "private"})
    assert not is_drivable({"building": "yes"})


def test_dangling_lines_do_not_lose_the_boundary():
    ring = [LineString([(0, 0), (1, 0), (1, 1)]), LineString([(1, 1), (0, 1), (0, 0)])]
    hole = [LineString([(0.2, 0.2), (0.4, 0.2), (0.4, 0.4), (0.2, 0.2)])]
    stray = LineString([(1, 1), (2, 2)])
    outline, dangling = assemble_boundary([*ring, stray], hole)
    assert outline.area == pytest.approx(1 - 0.02)
    assert dangling >= 1


def test_hilbert_curve_visits_neighbours_in_turn():
    x, y = np.meshgrid(np.arange(8), np.arange(8))
    x, y = x.ravel(), y.ravel()
    d = hilbert_index(x, y, order=3)
    assert sorted(d.tolist()) == list(range(64))
    order = np.argsort(d)
    steps = np.abs(np.diff(x[order])) + np.abs(np.diff(y[order]))
    assert (steps == 1).all()

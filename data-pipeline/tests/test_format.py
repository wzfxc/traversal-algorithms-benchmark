import json

import numpy as np
import pytest
from make_fixture import FIXTURE_DIR, FIXTURE_ID, META, small_graph

from export_format import SECTIONS, decode, encode, haversine_m, write_graph


def assert_same(a, b):
    for name, _ in SECTIONS:
        np.testing.assert_array_equal(getattr(a, name), getattr(b, name), err_msg=name)


def test_round_trip(tmp_path):
    graph = small_graph()
    meta = write_graph(graph, tmp_path, FIXTURE_ID, META)
    assert_same(decode((tmp_path / "small.bin").read_bytes()), graph)
    assert json.loads((tmp_path / "small.meta.json").read_text(encoding="utf-8")) == meta
    assert not list(tmp_path.glob("*.tmp"))


def test_committed_fixture_matches_writer():
    assert (FIXTURE_DIR / "small.bin").read_bytes() == encode(small_graph())


def test_csr_and_transpose():
    graph = small_graph()
    assert graph.offsets.tolist() == [0, 1, 3, 4, 5]
    assert graph.targets.tolist() == [1, 0, 2, 3, 0]
    assert graph.rev_offsets.tolist() == [0, 2, 3, 4, 5]
    assert graph.rev_sources.tolist() == [1, 3, 0, 1, 2]
    for v in range(graph.n):
        for i in range(graph.rev_offsets[v], graph.rev_offsets[v + 1]):
            edge, source = graph.rev_edge[i], graph.rev_sources[i]
            assert graph.targets[edge] == v
            assert graph.offsets[source] <= edge < graph.offsets[source + 1]
    assert graph.geom_offsets.tolist() == [0, 0, 0, 0, 0, 1]


def test_sections_are_aligned():
    data = encode(small_graph())
    offsets = np.frombuffer(data, "<u4", count=11, offset=20)
    assert (offsets % 8 == 0).all() and len(data) % 8 == 0


def test_lengths_never_undercut_straight_line():
    graph = small_graph()
    sources = np.repeat(np.arange(graph.n), np.diff(graph.offsets))
    straight = haversine_m(
        graph.lat[sources], graph.lon[sources], graph.lat[graph.targets], graph.lon[graph.targets]
    )
    assert (graph.length.astype(np.float64) >= straight).all()


@pytest.mark.parametrize(
    ("data", "message"),
    [(b"NOPE" + bytes(60), "not a PFG1"), (b"PFG1\x63" + bytes(59), "version 99")],
)
def test_rejects_foreign_files(data, message):
    with pytest.raises(ValueError, match=message):
        decode(data)

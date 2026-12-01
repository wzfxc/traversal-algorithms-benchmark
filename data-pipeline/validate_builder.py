"""Check the own builder against OSMnx on the same data.

    python validate_builder.py --graph chernivtsi

The reference reads the same extract independently of `extract.py`: ways are selected with the
filter string of OSMnx itself and processed by `graph_from_xml`, `truncate_graph_polygon`,
`simplify_graph` and `largest_component`.
"""

import argparse
import logging
import re
import sys

import networkx as nx
import numpy as np
import osmium
import osmnx as ox
import shapely
from osmnx import _overpass
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from shapely.ops import unary_union

import config
from build_graphs import load_catalog, resolve_dir
from builder import _useful_edges
from export_format import GraphData, decode
from extract import ensure_source, load_extract

PAIRS = 1000
SEED = 42
TOLERANCE = 0.001


def write_reference_xml(source, outline, target) -> None:
    """Ways passing the OSMnx drive filter with at least one node near the area, as OSM XML."""
    clauses = re.findall(r'\["(\w+)"!~"([^"]*)"\]', _overpass._get_network_filter("drive"))
    excluded = [(key, re.compile(pattern)) for key, pattern in clauses]
    west, south, east, north = outline.bounds
    target.unlink(missing_ok=True)
    ways = osmium.FileProcessor(str(source), osmium.osm.NODE | osmium.osm.WAY).with_locations()
    with osmium.BackReferenceWriter(str(target), ref_src=str(source), overwrite=True) as writer:
        for way in ways.with_filter(osmium.filter.KeyFilter("highway")):
            if not way.is_way() or any(
                k in way.tags and regex.search(way.tags[k]) for k, regex in excluded
            ):
                continue
            if any(
                n.location.valid()
                and west <= n.location.lon <= east
                and south <= n.location.lat <= north
                for n in way.nodes
            ):
                writer.add_way(way)


def to_edges(graph: nx.MultiDiGraph) -> dict:
    """An OSMnx graph as coordinate arrays and edge arrays."""
    index = {node: i for i, node in enumerate(graph.nodes)}
    lat = np.array([graph.nodes[v]["y"] for v in graph.nodes])
    lon = np.array([graph.nodes[v]["x"] for v in graph.nodes])
    rows = [
        (index[u], index[v], d["length"], d["travel_time"]) for u, v, d in graph.edges(data=True)
    ]
    src, dst, length, travel_time = (np.array(column) for column in zip(*rows, strict=True))
    return {"lat": lat, "lon": lon, "src": src, "dst": dst, "length": length, "time": travel_time}


def of_builder(graph: GraphData) -> dict:
    return {
        "lat": graph.lat,
        "lon": graph.lon,
        "src": np.repeat(np.arange(graph.n), np.diff(graph.offsets)),
        "dst": graph.targets.astype(np.int64),
        "length": graph.length.astype(np.float64),
        "time": graph.time.astype(np.float64),
    }


def cleaned(edges: dict) -> dict:
    """Apply the project's rule for self-loops and parallel edges to a reference graph."""
    keep = _useful_edges(edges["src"], edges["dst"], edges["length"], edges["time"])
    return {k: (v if k in ("lat", "lon") else v[keep]) for k, v in edges.items()}


def matrix(edges: dict, metric: str) -> csr_matrix:
    """Adjacency matrix with the smallest weight of every vertex pair."""
    n = len(edges["lat"])
    key = edges["src"] * n + edges["dst"]
    order = np.lexsort((edges[metric], key))
    first = order[np.concatenate(([True], key[order][1:] != key[order][:-1]))]
    return csr_matrix((edges[metric][first], (edges["src"][first], edges["dst"][first])), (n, n))


def coordinates(edges: dict) -> list[tuple[float, float]]:
    return list(zip(edges["lat"].round(7).tolist(), edges["lon"].round(7).tolist(), strict=True))


def compare_distances(mine: dict, reference: dict) -> dict:
    """Dijkstra on the same pairs of vertices, matched by coordinates."""
    mine_id = {c: i for i, c in enumerate(coordinates(mine))}
    reference_id = {c: i for i, c in enumerate(coordinates(reference))}
    common = sorted(mine_id.keys() & reference_id.keys())
    rng = np.random.default_rng(SEED)
    pairs = rng.choice(len(common), size=(PAIRS, 2))

    result = {}
    for metric in ("length", "time"):
        values = []
        for graph, ids in ((mine, mine_id), (reference, reference_id)):
            sources = np.array([ids[common[a]] for a, _ in pairs])
            targets = np.array([ids[common[b]] for _, b in pairs])
            unique, row = np.unique(sources, return_inverse=True)
            table = dijkstra(matrix(graph, metric), indices=unique)
            values.append(table[row, targets])
        own, ref = values
        if not (np.isfinite(own).all() and np.isfinite(ref).all()):
            raise RuntimeError("a pair has no path")
        relative = np.abs(own - ref) / np.where(ref == 0, 1, ref)
        result[metric] = {
            "max": float(relative.max()),
            "median": float(np.median(relative)),
            "over_tolerance": int((relative > TOLERANCE).sum()),
        }
    return result


def report(label: str, mine: dict, reference: dict) -> None:
    own, ref = set(coordinates(mine)), set(coordinates(reference))
    print(f"\n== {label}")
    print(f"vertices: builder {len(mine['lat'])}, reference {len(reference['lat'])}")
    print(f"edges:    builder {len(mine['src'])}, reference {len(reference['src'])}")
    print(f"vertices only in builder {len(own - ref)}, only in reference {len(ref - own)}")
    print(f"total km: builder {mine['length'].sum() / 1000:.1f}, "
          f"reference {reference['length'].sum() / 1000:.1f}")  # fmt: skip
    for metric, r in compare_distances(mine, reference).items():
        print(
            f"{metric}: {PAIRS} pairs, max difference {r['max']:.2e}, "
            f"median {r['median']:.2e}, above 0.1%: {r['over_tolerance']}"
        )


def main() -> int:
    parser = argparse.ArgumentParser(description="Check the builder against OSMnx.")
    parser.add_argument("--graph", default="chernivtsi")
    name = parser.parse_args().graph
    logging.basicConfig(level=logging.WARNING, format="%(message)s")

    source, graphs = load_catalog()
    raw = resolve_dir("DATA_RAW_DIR", "data/raw")
    path = ensure_source(source, raw / "geofabrik")
    relations = {r for g in graphs.values() for r in g["relations"]}
    extract = load_extract(path, source["md5"], relations, raw / "cache")
    outline = unary_union([extract.boundaries[r] for r in graphs[name]["relations"]])
    shapely.prepare(outline)

    built = resolve_dir("GRAPHS_DIR", "data/graphs") / f"{name}.bin"
    mine = of_builder(decode(built.read_bytes()))

    xml = raw / "cache" / f"{name}-reference.osm"
    if not xml.exists():
        write_reference_xml(path, outline, xml)
    ox.settings.use_cache = False
    unsimplified = ox.graph_from_xml(xml, simplify=False, retain_all=True)
    unsimplified = ox.truncate.truncate_graph_polygon(unsimplified, outline)

    def speeds(graph):
        graph = ox.add_edge_speeds(
            graph, hwy_speeds=config.HIGHWAY_SPEEDS_KPH, fallback=config.FALLBACK_SPEED_KPH
        )
        return ox.add_edge_travel_times(graph)

    def finish(graph):
        graph = ox.truncate.largest_component(graph, strongly=True)
        return cleaned(to_edges(graph))

    # A: time per road segment, summed by the simplification. This is what the builder does.
    per_segment = finish(ox.simplify_graph(speeds(unsimplified.copy())))
    report("OSMnx, speeds per segment (like for like)", mine, per_segment)
    # B: the usual OSMnx order, one imputed speed per already merged edge.
    usual = finish(speeds(ox.simplify_graph(unsimplified)))
    report("OSMnx, speeds after simplification (usual order)", mine, usual)
    return 0


if __name__ == "__main__":
    sys.exit(main())

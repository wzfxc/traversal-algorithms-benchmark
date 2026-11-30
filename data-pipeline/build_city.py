"""Build city road graphs from OpenStreetMap.

python build_city.py --city kyiv [--force]
python build_city.py --all
"""

import argparse
import datetime as dt
import logging
import os
import sys
import time
from pathlib import Path

import networkx as nx
import numpy as np
import osmnx as ox
import yaml

import config
from export_format import GraphData, build_csr, write_graph

PIPELINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_DIR.parent
log = logging.getLogger("build_city")


def resolve_dir(variable: str, default: str) -> Path:
    """Directory from the environment; relative paths resolve from the repository root."""
    return REPO_ROOT / os.environ.get(variable, default)


def download(city: dict) -> nx.MultiDiGraph:
    if relation := city.get("osm_relation_id"):
        boundary = ox.geocode_to_gdf(f"R{relation}", by_osmid=True)
        return ox.graph_from_polygon(
            boundary.geometry.iloc[0], network_type=config.NETWORK_TYPE, simplify=True
        )
    return ox.graph_from_place(city["osm_query"], network_type=config.NETWORK_TYPE, simplify=True)


def hilbert_index(x: np.ndarray, y: np.ndarray, order: int = 16) -> np.ndarray:
    """Position of integer points (x, y) along a Hilbert curve of side 2**order."""
    x, y = x.astype(np.int64), y.astype(np.int64)
    d = np.zeros_like(x)
    side = 1 << order
    s = side >> 1
    while s:
        rx = (x & s) > 0
        ry = (y & s) > 0
        d += s * s * ((3 * rx) ^ ry)
        # Rotate the quadrant so that the curve stays continuous.
        flip = rx & ~ry
        x = np.where(flip, side - 1 - x, x)
        y = np.where(flip, side - 1 - y, y)
        x, y = np.where(ry, x, y), np.where(ry, y, x)
        s >>= 1
    return d


def spatial_order(lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
    """Vertex order along a Hilbert curve: neighbours on the map stay close in memory."""

    def scale(v: np.ndarray) -> np.ndarray:
        span = v.max() - v.min()
        return np.zeros(len(v)) if span == 0 else (v - v.min()) / span * 65535

    return np.argsort(hilbert_index(scale(lon), scale(lat)), kind="stable")


def convert(graph: nx.MultiDiGraph) -> GraphData:
    """Turn an OSMnx graph into CSR arrays."""
    graph = ox.truncate.largest_component(graph, strongly=True)
    graph = ox.add_edge_speeds(
        graph, hwy_speeds=config.HIGHWAY_SPEEDS_KPH, fallback=config.FALLBACK_SPEED_KPH
    )
    graph = ox.add_edge_travel_times(graph)

    node_ids = list(graph.nodes)
    lat = np.array([graph.nodes[v]["y"] for v in node_ids], dtype=np.float64)
    lon = np.array([graph.nodes[v]["x"] for v in node_ids], dtype=np.float64)
    order = spatial_order(lat, lon)
    index = {node_ids[old]: new for new, old in enumerate(order)}
    lat, lon = lat[order], lon[order]

    # Self-loops are never part of a shortest path. A parallel edge is dropped only if another
    # one between the same vertices is at least as good by both length and time.
    parallel: dict[tuple[int, int], list[tuple[float, float, np.ndarray]]] = {}
    for u, v, data in graph.edges(data=True):
        if u == v:
            continue
        points = np.array(data["geometry"].coords)[1:-1] if "geometry" in data else np.empty((0, 2))
        parallel.setdefault((index[u], index[v]), []).append(
            (float(data["length"]), float(data["travel_time"]), points)
        )

    sources, targets, length, travel_time, geometry = [], [], [], [], []
    for (u, v), edges in parallel.items():
        best_time = float("inf")
        for edge_length, edge_time, points in sorted(edges, key=lambda e: (e[0], e[1])):
            if edge_time >= best_time:
                continue
            best_time = edge_time
            sources.append(u)
            targets.append(v)
            length.append(edge_length)
            travel_time.append(edge_time)
            geometry.append(points)

    return build_csr(lat, lon, sources, targets, length, travel_time, geometry)


def build(city: dict, graphs_dir: Path, force: bool) -> None:
    city_id = city["id"]
    if not force and (graphs_dir / f"{city_id}.meta.json").exists():
        log.info("%s: already built, skipping (use --force to rebuild)", city_id)
        return

    started = time.perf_counter()
    graph = convert(download(city))
    meta = write_graph(
        graph,
        graphs_dir,
        city_id,
        {
            "kind": "city",
            "name_uk": city["name_uk"],
            "oblast": city.get("oblast"),
            "population": city.get("population"),
            "osm_relation_id": city.get("osm_relation_id"),
            "built_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
            "osmnx_version": ox.__version__,
        },
    )
    log.info(
        "%s: %d vertices, %d edges, %.2f MB, %.1f s",
        city_id,
        meta["nodes"],
        meta["edges"],
        meta["file_size"] / 1e6,
        time.perf_counter() - started,
    )


def main(argv: list[str] | None = None) -> int:
    cities = yaml.safe_load((PIPELINE_DIR / "cities.yaml").read_text(encoding="utf-8"))["cities"]
    by_id = {c["id"]: c for c in cities}

    parser = argparse.ArgumentParser(description="Build city road graphs from OpenStreetMap.")
    which = parser.add_mutually_exclusive_group(required=True)
    which.add_argument("--city", choices=sorted(by_id), action="append", help="may be repeated")
    which.add_argument("--all", action="store_true", help="every city in cities.yaml")
    parser.add_argument("--force", action="store_true", help="rebuild existing graphs")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(message)s")
    ox.settings.use_cache = True
    ox.settings.cache_folder = resolve_dir("DATA_RAW_DIR", "data/raw")
    graphs_dir = resolve_dir("GRAPHS_DIR", "data/graphs")

    failed = []
    for city in cities if args.all else [by_id[i] for i in args.city]:
        try:
            build(city, graphs_dir, args.force)
        except Exception:  # one broken city must not stop the batch
            log.exception("%s: build failed", city["id"])
            failed.append(city["id"])
    if failed:
        log.error("failed: %s", ", ".join(failed))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())

"""Build routing graphs from the Geofabrik extract.

python build_graphs.py --graph chernivtsi [--force]
python build_graphs.py --kind oblast
python build_graphs.py --all
"""

import argparse
import datetime as dt
import logging
import os
import sys
import time
from pathlib import Path

import numpy as np
import shapely
import yaml
from scipy.spatial import cKDTree
from shapely.ops import unary_union

import config
from builder import build_graph
from export_format import GraphData, haversine_m, write_graph
from extract import Extract, area_km2, ensure_source, load_extract

PIPELINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_DIR.parent
KINDS = ("test", "city", "oblast", "union", "national", "full")
log = logging.getLogger("build_graphs")


def resolve_dir(variable: str, default: str) -> Path:
    """Directory from the environment; relative paths resolve from the repository root."""
    return REPO_ROOT / os.environ.get(variable, default)


def load_catalog(path: Path = PIPELINE_DIR / "regions.yaml") -> tuple[dict, dict[str, dict]]:
    """The source description and the graphs by id, with `members` resolved to relations."""
    catalog = yaml.safe_load(path.read_text(encoding="utf-8"))
    graphs = {}
    for entry in catalog["graphs"]:
        if entry["id"] in graphs:
            raise ValueError(f"duplicate graph id {entry['id']}")
        if entry["kind"] not in KINDS:
            raise ValueError(f"{entry['id']}: unknown kind {entry['kind']}")
        graphs[entry["id"]] = entry
    oblasts = [g["id"] for g in graphs.values() if g["kind"] == "oblast"]
    for entry in graphs.values():
        if members := entry.get("members"):
            members = oblasts if members == "oblasts" else members
            entry["relations"] = sorted({r for m in members for r in graphs[m]["relations"]})
    return catalog["source"], graphs


def mask_of(outline):
    """Which points belong to the area, including its boundary.

    Roads often cross a border at a node they share with the boundary line; OSMnx keeps it too.
    """
    shapely.prepare(outline)
    return lambda lon, lat: shapely.intersects_xy(outline, lon, lat)


def anchors_of(graph: GraphData, kind: str, outline, places: list[dict]):
    """Towns inside the area, each with the vertex nearest to its centre.

    Returns the anchors and the towns left out because the graph does not reach them.
    """
    wanted = ("city",) if kind in ("national", "full") else ("city", "town")
    chosen = [p for p in places if p["place"] in wanted]
    if chosen:
        lon = np.array([p["lon"] for p in chosen])
        lat = np.array([p["lat"] for p in chosen])
        inside = shapely.contains_xy(outline, lon, lat)
        chosen = [p for p, keep in zip(chosen, inside, strict=True) if keep]
    if not chosen:
        return [], []

    def on_sphere(lat, lon):
        lat, lon = np.radians(lat), np.radians(lon)
        return np.column_stack((np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)))

    lat = np.array([p["lat"] for p in chosen])
    lon = np.array([p["lon"] for p in chosen])
    _, vertices = cKDTree(on_sphere(graph.lat, graph.lon)).query(on_sphere(lat, lon))
    distance = haversine_m(lat, lon, graph.lat[vertices], graph.lon[vertices])
    anchors, dropped = [], []
    for place, vertex, d in zip(chosen, vertices, distance, strict=True):
        town = {k: place[k] for k in ("name_uk", "place", "population")}
        # A namesake town (Mykolaiv in the Lviv oblast) is not the centre: only cities count.
        town["oblast_centre"] = (
            place["place"] == "city" and place["name_uk"] in config.OBLAST_CENTRES
        )
        if d <= config.MAX_ANCHOR_DISTANCE_M:
            anchors.append({**town, "vertex": int(vertex), "distance_m": round(float(d))})
        else:
            dropped.append({**town, "distance_m": round(float(d))})

    def by_size(town):
        return (-(town["population"] or 0), town["name_uk"])

    return sorted(anchors, key=by_size), sorted(dropped, key=by_size)


def position_of(town: str, outline, places: list[dict]) -> tuple[float, float]:
    """(lat, lon) of the most populous town of that name inside the area."""
    found = [
        p
        for p in places
        if p["name_uk"] == town and shapely.intersects_xy(outline, p["lon"], p["lat"])
    ]
    if not found:
        raise ValueError(f"town {town} not found in the area")
    best = max(found, key=lambda p: p["population"] or 0)
    return best["lat"], best["lon"]


def build(entry: dict, extract: Extract, source: dict, graphs_dir: Path) -> dict:
    started = time.perf_counter()
    outline = unary_union([extract.boundaries[r] for r in entry["relations"]])
    partial = entry.get("partial")
    connectivity: dict = {}
    graph = build_graph(
        extract.roads,
        inside=mask_of(outline),
        highways=config.NATIONAL_HIGHWAYS if entry["kind"] == "national" else None,
        stats=connectivity,
        component_at=position_of(partial["component_of"], outline, extract.places)
        if partial
        else None,
    )
    if not partial and connectivity["kept_length_share"] < config.EXPECTED_KEPT_SHARE:
        log.warning("%s: only part of the roads is connected, check the data", entry["id"])
    anchors, dropped = anchors_of(graph, entry["kind"], outline, extract.places)
    seconds = time.perf_counter() - started
    meta = write_graph(
        graph,
        graphs_dir,
        entry["id"],
        {
            "kind": entry["kind"],
            "name_uk": entry["name_uk"],
            "relations": entry["relations"],
            "area_km2": round(area_km2(outline)),
            "connectivity": connectivity,
            "partial": bool(partial),
            "partial_reason": partial["reason"] if partial else None,
            "source": {"file": source["file"], "md5": source["md5"]},
            "builder_version": config.BUILDER_VERSION,
            "built_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
            "build_seconds": round(seconds, 1),
            "anchors": anchors,
            "dropped_anchors": dropped,
        },
    )
    log.info(
        "%s: %d vertices, %d edges, %.2f MB, %d km2, %d towns, %.1f%% of road km kept, %.1f s",
        entry["id"],
        meta["nodes"],
        meta["edges"],
        meta["file_size"] / 1e6,
        meta["area_km2"],
        len(anchors),
        100 * connectivity["kept_length_share"],
        seconds,
    )
    return meta


def main(argv: list[str] | None = None) -> int:
    source, graphs = load_catalog()
    parser = argparse.ArgumentParser(description="Build routing graphs from the Geofabrik extract.")
    which = parser.add_mutually_exclusive_group(required=True)
    which.add_argument("--graph", choices=sorted(graphs), action="append", help="may be repeated")
    which.add_argument("--kind", choices=KINDS, action="append", help="may be repeated")
    which.add_argument("--all", action="store_true", help="every graph in regions.yaml")
    parser.add_argument("--force", action="store_true", help="rebuild existing graphs")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(message)s")
    graphs_dir = resolve_dir("GRAPHS_DIR", "data/graphs")
    chosen = [
        g
        for g in graphs.values()
        if args.all or g["id"] in (args.graph or []) or g["kind"] in (args.kind or [])
    ]
    pending = []
    for entry in chosen:
        if not args.force and (graphs_dir / f"{entry['id']}.meta.json").exists():
            log.info("%s: already built, skipping (use --force to rebuild)", entry["id"])
        else:
            pending.append(entry)
    if not pending:
        return 0

    raw_dir = resolve_dir("DATA_RAW_DIR", "data/raw")
    path = ensure_source(source, raw_dir / "geofabrik")
    # All relations of the catalog, so that the cache serves every later run.
    relations = {r for g in graphs.values() for r in g["relations"]}
    extract = load_extract(path, source["md5"], relations, raw_dir / "cache")

    failed = []
    for entry in pending:
        try:
            build(entry, extract, source, graphs_dir)
        except Exception:  # one broken graph must not stop the batch
            log.exception("%s: build failed", entry["id"])
            failed.append(entry["id"])
    if failed:
        log.error("failed: %s", ", ".join(failed))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())

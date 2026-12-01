"""Prototype: build region and national graphs from a Geofabrik extract and report their sizes.

Runs inside the spike image, with the repository's `data/` mounted at /data:

    build.py prepare                  # once: cut highways and region boundaries from the extract
    build.py region <relation id> <name>
    build.py union <relation id>... <name>
    build.py national <name>
"""

import json
import math
import re
import resource
import subprocess
import sys
import time
from pathlib import Path

import networkx as nx
import osmium
import osmnx as ox
from shapely import LineString, Polygon
from shapely.geometry import mapping, shape
from shapely.ops import polygonize, unary_union

sys.path.insert(0, "/app")
from build_city import convert  # noqa: E402
from export_format import write_graph  # noqa: E402

EXTRACT = next(Path("/data/raw/geofabrik").glob("ukraine-*.osm.pbf"))
WORK = Path("/data/raw/spike")
OUT = Path("/data/graphs/spike")

# The `drive` filter of OSMnx 2.x, applied to way tags.
EXCLUDED = {
    "highway": "abandoned|bridleway|bus_guideway|construction|corridor|cycleway|elevator|"
    "escalator|footway|no|path|pedestrian|planned|platform|proposed|raceway|razed|rest_area|"
    "service|services|steps|track",
    "area": "yes",
    "access": "private",
    "motor_vehicle": "no",
    "motorcar": "no",
    "service": "alley|driveway|emergency_access|parking|parking_aisle|private",
}
MAJOR = re.compile(r"(motorway|trunk|primary|secondary)(_link)?")


def run(*args: object) -> None:
    subprocess.run([str(a) for a in args], check=True)


def prepare() -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    started = time.perf_counter()
    run("osmium", "tags-filter", EXTRACT, "w/highway", "-o", WORK / "highways.osm.pbf", "-O")
    run("osmium", "tags-filter", EXTRACT, "r/admin_level=4", "-o", WORK / "admin4.osm.pbf", "-O")
    print(f"prepared in {time.perf_counter() - started:.0f} s")
    for relation, feature in sorted(boundaries().items()):
        outline = shape(feature["geometry"])
        # Rough equal-area figure, good enough to rank the regions.
        km2 = outline.area * 111.2**2 * math.cos(math.radians(outline.centroid.y))
        print(relation, feature["properties"]["ISO3166-2"], feature["properties"]["name"],
              f"{km2:.0f} km2")  # fmt: skip


def boundaries() -> dict[int, dict]:
    """admin_level=4 areas by relation id.

    Rings are assembled with shapely because `osmium export` silently drops a whole area when
    any member way dangles, which is the case for Kyiv and Kyiv oblast in the current data.
    """
    source = str(WORK / "admin4.osm.pbf")
    relations = {}
    for r in osmium.FileProcessor(source, osmium.osm.RELATION):
        if r.tags.get("admin_level") == "4" and "ISO3166-2" in r.tags:
            members = [(m.ref, m.role == "inner") for m in r.members if m.type == "w"]
            relations[r.id] = (dict(r.tags), members)
    wanted = {ref for _, members in relations.values() for ref, _ in members}
    lines = {}
    for item in osmium.FileProcessor(source).with_locations():
        if item.is_way() and item.id in wanted:
            lines[item.id] = LineString([(n.lon, n.lat) for n in item.nodes])

    found = {}
    for relation, (tags, members) in relations.items():

        def area(inner: bool, members=members):
            ring = [lines[ref] for ref, hole in members if hole == inner and ref in lines]
            return unary_union(list(polygonize(unary_union(ring)))) if ring else Polygon()

        outline = area(False).difference(area(True))
        if not outline.is_empty:
            found[relation] = {"type": "Feature", "properties": tags, "geometry": mapping(outline)}
    return found


def write_filtered_xml(source: Path, target: Path, keep) -> None:
    """Write the ways accepted by `keep`, with their nodes, as OSM XML."""
    target.unlink(missing_ok=True)
    with osmium.BackReferenceWriter(str(target), ref_src=str(source), overwrite=True) as writer:
        for way in osmium.FileProcessor(str(source), osmium.osm.WAY):
            if keep(way.tags):
                writer.add_way(way)


def is_drivable(tags) -> bool:
    if "highway" not in tags:
        return False
    return not any(k in tags and re.search(v, tags[k]) for k, v in EXCLUDED.items())


def export(graph: nx.MultiDiGraph, name: str, kind: str) -> dict:
    started = time.perf_counter()
    data = convert(graph)
    meta = write_graph(data, OUT, name, {"kind": kind})
    return {
        "nodes": meta["nodes"],
        "edges": meta["edges"],
        "bin_bytes": meta["file_size"],
        "geometry_points": int(data.geom_offsets[-1]),
        "total_km": round(float(data.length.sum()) / 1000),
        "convert_s": round(time.perf_counter() - started, 1),
    }


def build(name: str, kind: str, source: Path, keep, polygon=None) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    timings = {}
    mark = time.perf_counter()

    def lap(step: str) -> None:
        nonlocal mark
        timings[step] = round(time.perf_counter() - mark, 1)
        mark = time.perf_counter()
        print(f"{name}: {step} {timings[step]} s", flush=True)

    if polygon is not None:
        outline = WORK / f"{name}.geojson"
        outline.write_text(json.dumps(polygon), encoding="utf-8")
        cut = WORK / f"{name}.osm.pbf"
        run("osmium", "extract", "-p", outline, source, "-o", cut, "-O")
        source = cut
        lap("cut")
    xml = WORK / f"{name}.osm"
    write_filtered_xml(source, xml, keep)
    lap("filter")
    raw = ox.graph_from_xml(xml, simplify=False, retain_all=True)
    if polygon is not None:
        raw = ox.truncate.truncate_graph_polygon(raw, shape(polygon["geometry"]))
    lap("read")
    simplified = ox.simplify_graph(raw)
    lap("simplify")
    report = {"name": name, "simplified": export(simplified, name, kind)}
    lap("write")
    # Memory is read here, before the optional unsimplified variant.
    report["peak_rss_mb"] = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024)
    report["build_s"] = round(sum(timings.values()), 1)
    report["steps_s"] = timings
    del simplified
    report["unsimplified"] = export(raw, f"{name}-raw", kind)
    (OUT / f"{name}.report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report))
    xml.unlink()


def main(command: str, *args: str) -> None:
    ox.settings.use_cache = False
    if command == "prepare":
        prepare()
    elif command == "region":
        relation, name = int(args[0]), args[1]
        build(name, "oblast", WORK / "highways.osm.pbf", is_drivable, boundaries()[relation])
    elif command == "union":
        parts = [shape(boundaries()[int(r)]["geometry"]) for r in args[:-1]]
        feature = {"type": "Feature", "properties": {}, "geometry": mapping(unary_union(parts))}
        build(args[-1], "oblast", WORK / "highways.osm.pbf", is_drivable, feature)
    elif command == "national":

        def is_major(tags) -> bool:
            return is_drivable(tags) and MAJOR.fullmatch(tags["highway"]) is not None

        build(args[0], "national", WORK / "highways.osm.pbf", is_major)
    else:
        raise SystemExit(f"unknown command {command}")


if __name__ == "__main__":
    main(*sys.argv[1:])

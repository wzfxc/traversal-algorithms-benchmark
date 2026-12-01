"""Streaming reader of the Geofabrik extract: drivable roads, region boundaries and towns.

The extract is read once; the result is cached next to it and reused by every graph.
"""

import hashlib
import json
import logging
import re
import urllib.request
from array import array
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import osmium
import shapely
from shapely import LineString, Polygon
from shapely.geometry import mapping, shape
from shapely.geometry.base import BaseGeometry
from shapely.ops import polygonize_full, unary_union

import config

log = logging.getLogger("extract")

_EXCLUDE = {key: re.compile(pattern) for key, pattern in config.DRIVE_EXCLUDE.items()}
_MAXSPEED = re.compile(r"^([0-9][\.,0-9]*?)(?:[ ]?(?:km/h|kmh|kph|mph|knots))?$")


def is_drivable(tags) -> bool:
    if "highway" not in tags:
        return False
    return not any(key in tags and regex.search(tags[key]) for key, regex in _EXCLUDE.items())


def parse_maxspeed(value: str | None) -> float:
    """Speed in km/h from a `maxspeed` tag, or NaN when there is no usable value."""
    if value is None:
        return np.nan
    speeds = []
    for part in value.split("|"):
        if match := _MAXSPEED.match(part):
            try:
                speed = float(match.group(1).replace(",", "."))
            except ValueError:
                return np.nan
            speeds.append(speed * 1.60934 if "mph" in value.lower() else speed)
        elif part in config.IMPLICIT_MAXSPEEDS_KPH:
            speeds.append(config.IMPLICIT_MAXSPEEDS_KPH[part])
        else:
            return np.nan
    speed = float(np.mean(speeds))
    low, high = config.SPEED_LIMITS_KPH
    return speed if low <= speed <= high else np.nan


def direction(tags) -> int:
    """0 for a two-way road, 1 for one-way along the node order, -1 for one-way against it."""
    oneway = tags.get("oneway")
    if oneway in ("-1", "reverse", "T"):
        return -1
    if oneway in ("yes", "true", "1", "F") or tags.get("junction") == "roundabout":
        return 1
    return 0


@dataclass
class Roads:
    """Drivable ways. Way `w` consists of references `offsets[w] .. offsets[w + 1] - 1`."""

    offsets: np.ndarray
    node_ids: np.ndarray  # per reference
    lon: np.ndarray  # per reference
    lat: np.ndarray  # per reference
    highway: np.ndarray  # per way, index into `highway_names`
    maxspeed_kph: np.ndarray  # per way, NaN if unknown
    direction: np.ndarray  # per way, see `direction`
    highway_names: np.ndarray


class RoadCollector:
    def __init__(self) -> None:
        self.offsets = array("q", [0])
        self.node_ids = array("q")
        self.lon = array("d")
        self.lat = array("d")
        self.highway = array("h")
        self.maxspeed = array("d")
        self.direction = array("b")
        self.names: dict[str, int] = {}

    def add(self, tags, nodes: list[tuple[int, float, float]]) -> None:
        """`nodes` are (id, lon, lat); consecutive repetitions of a node are dropped."""
        previous = None
        count = 0
        for node_id, lon, lat in nodes:
            if node_id == previous:
                continue
            previous = node_id
            self.node_ids.append(node_id)
            self.lon.append(lon)
            self.lat.append(lat)
            count += 1
        if count == 0:
            return
        self.offsets.append(len(self.node_ids))
        self.highway.append(self.names.setdefault(tags["highway"], len(self.names)))
        self.maxspeed.append(parse_maxspeed(tags.get("maxspeed")))
        self.direction.append(direction(tags))

    def result(self) -> Roads:
        return Roads(
            offsets=np.array(self.offsets, np.int64),
            node_ids=np.array(self.node_ids, np.int64),
            lon=np.array(self.lon),
            lat=np.array(self.lat),
            highway=np.array(self.highway, np.int16),
            maxspeed_kph=np.array(self.maxspeed),
            direction=np.array(self.direction, np.int8),
            highway_names=np.array(list(self.names), dtype=str),
        )


def area_km2(geometry: BaseGeometry) -> float:
    """Area on the sphere, through a cylindrical equal-area projection."""
    radius_km = config.EARTH_RADIUS_M / 1000

    def project(points: np.ndarray) -> np.ndarray:
        lon, lat = np.radians(points[:, 0]), np.radians(points[:, 1])
        return np.column_stack((radius_km * lon, radius_km * np.sin(lat)))

    return float(shapely.transform(geometry, project).area)


def assemble_boundary(outer: list[LineString], inner: list[LineString]) -> tuple[BaseGeometry, int]:
    """Polygon from the lines of a boundary relation: outer rings minus inner rings.

    Lines that do not close a ring (they exist in the boundaries of Kyiv and Kyiv oblast) are
    left out here, instead of losing the whole area as `osmium export` does.
    Returns the geometry and the number of such dangling pieces.
    """
    dangling = 0

    def rings(lines: list[LineString]) -> BaseGeometry:
        nonlocal dangling
        if not lines:
            return Polygon()
        polygons, cuts, dangles, invalid = polygonize_full(unary_union(lines))
        dangling += len(cuts.geoms) + len(dangles.geoms) + len(invalid.geoms)
        return unary_union(list(polygons.geoms))

    outline = rings(outer).difference(rings(inner))
    return outline, dangling


@dataclass
class Extract:
    roads: Roads
    boundaries: dict[int, BaseGeometry]  # by relation id
    places: list[dict]  # {"name_uk", "place", "population", "lon", "lat"}


def md5_of(path: Path) -> str:
    digest = hashlib.md5()
    with path.open("rb") as file:
        while chunk := file.read(1 << 24):
            digest.update(chunk)
    return digest.hexdigest()


def ensure_source(source: dict, directory: Path) -> Path:
    """The pinned extract, downloaded if absent, with its checksum verified."""
    path = directory / source["file"]
    if not path.exists():
        directory.mkdir(parents=True, exist_ok=True)
        log.info("downloading %s", source["url"])
        partial = path.with_suffix(".partial")
        urllib.request.urlretrieve(source["url"], partial)
        partial.replace(path)
    if (actual := md5_of(path)) != source["md5"]:
        raise ValueError(f"{path.name}: MD5 is {actual}, expected {source['md5']}")
    return path


def read_extract(path: Path, relation_ids: set[int]) -> Extract:
    members: dict[int, list[tuple[int, bool]]] = {}
    relations = osmium.FileProcessor(str(path), osmium.osm.RELATION).with_filter(
        osmium.filter.KeyFilter("boundary")
    )
    for relation in relations:
        if relation.id in relation_ids:
            members[relation.id] = [
                (m.ref, m.role == "inner") for m in relation.members if m.type == "w"
            ]
    if missing := relation_ids - members.keys():
        raise ValueError(f"boundary relations not found in the extract: {sorted(missing)}")
    boundary_ways = {ref for ways in members.values() for ref, _ in ways}

    collector = RoadCollector()
    lines: dict[int, LineString] = {}
    places: list[dict] = []
    # Untagged nodes are dropped in C++; their locations are still recorded for the ways.
    processor = (
        osmium.FileProcessor(str(path), osmium.osm.NODE | osmium.osm.WAY)
        .with_locations()
        .with_filter(osmium.filter.KeyFilter("place").enable_for(osmium.osm.NODE))
    )
    for item in processor:
        if item.is_node():
            tags = item.tags
            name = tags.get("name:uk") or tags.get("name")
            if tags.get("place") in ("city", "town") and name:
                population = tags.get("population", "")
                places.append(
                    {
                        "name_uk": name,
                        "place": tags["place"],
                        "population": int(population) if population.isdigit() else None,
                        "lon": item.location.lon,
                        "lat": item.location.lat,
                    }
                )
            continue
        if item.id in boundary_ways:
            lines[item.id] = LineString([(n.lon, n.lat) for n in item.nodes if n.location.valid()])
        if is_drivable(item.tags):
            collector.add(
                item.tags,
                [(n.ref, n.location.lon, n.location.lat) for n in item.nodes if n.location.valid()],
            )

    boundaries = {}
    for relation_id, ways in members.items():
        outer = [lines[ref] for ref, is_inner in ways if not is_inner and ref in lines]
        inner = [lines[ref] for ref, is_inner in ways if is_inner and ref in lines]
        outline, dangling = assemble_boundary(outer, inner)
        absent = sum(ref not in lines for ref, _ in ways)
        if outline.is_empty:
            raise ValueError(f"relation {relation_id}: no closed boundary ring")
        log.info(
            "relation %d: %.0f km2, %d ways, %d missing, %d dangling pieces dropped",
            relation_id,
            area_km2(outline),
            len(ways),
            absent,
            dangling,
        )
        boundaries[relation_id] = outline
    return Extract(collector.result(), boundaries, places)


def load_extract(path: Path, md5: str, relation_ids: set[int], cache_root: Path) -> Extract:
    """`read_extract` with an on-disk cache."""
    key = hashlib.sha256(
        f"{md5} {config.BUILDER_VERSION} {sorted(relation_ids)}".encode()
    ).hexdigest()[:16]
    cache = cache_root / key
    roads_file, rest_file = cache / "roads.npz", cache / "rest.json"
    if rest_file.exists():
        with np.load(roads_file) as arrays:
            roads = Roads(**{name: arrays[name] for name in arrays.files})
        rest = json.loads(rest_file.read_text(encoding="utf-8"))
        boundaries = {int(k): shape(v) for k, v in rest["boundaries"].items()}
        return Extract(roads, boundaries, rest["places"])

    log.info("reading %s (once, takes a few minutes)", path.name)
    result = read_extract(path, relation_ids)
    cache.mkdir(parents=True, exist_ok=True)
    np.savez(roads_file, **vars(result.roads))
    rest = {
        "boundaries": {str(k): mapping(v) for k, v in result.boundaries.items()},
        "places": result.places,
    }
    rest_file.write_text(json.dumps(rest, ensure_ascii=False), encoding="utf-8")
    return result

"""Why do the roads of a partial graph fall apart? Facts from OSM tags.

    python analyze_gaps.py

For every graph marked `partial`, all road-like objects of the extract are read, including the
ones the drive filter rejects. Between two parts of the drivable network the script finds the
connection with the least length of non-drivable road: its objects are what separates them.
The search ignores one-way directions and stays inside the area.
"""

import json
import sys

import numpy as np
import osmium
import shapely
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree
from shapely.ops import unary_union

from build_graphs import load_catalog, mask_of, position_of, resolve_dir
from export_format import haversine_m
from extract import ensure_source, is_drivable, load_extract

# Road classes meant for general traffic; anything else (tracks, service roads, paths) is
# considered only if no connection exists without it.
PUBLIC = {
    f"{kind}{suffix}"
    for kind in ("motorway", "trunk", "primary", "secondary", "tertiary")
    for suffix in ("", "_link")
} | {"unclassified", "residential", "living_street", "road"}
MINOR = {"track", "service"}
LIFECYCLE = ("destroyed", "demolished", "razed", "abandoned", "disused", "was", "ruins",
             "construction", "proposed", "collapsed")  # fmt: skip
SHOWN_TAGS = (
    "highway", "access", "motor_vehicle", "motorcar", "vehicle", "bridge", "man_made", "route",
    "ref", "name", "destroyed", "damaged", "note", "description",
)  # fmt: skip


def road_class(tags) -> str | None:
    """The road class of an object, also of a road that no longer is one."""
    if tags.get("route") == "ferry":
        return "ferry"
    highway = tags.get("highway")
    if highway in PUBLIC | MINOR:
        return highway
    if highway in LIFECYCLE:
        former = tags.get(highway) or tags.get(f"{highway}:highway")
        return former if former in PUBLIC | MINOR else highway
    for prefix in LIFECYCLE:
        if (former := tags.get(f"{prefix}:highway")) is not None:
            return former if former in PUBLIC | MINOR else prefix
    return None


def read_roads(path, bounds) -> list[tuple[int, dict, list]]:
    """(way id, tags, [(node id, lon, lat)]) of every road-like way near the bounds."""
    west, south, east, north = bounds
    ways = []
    processor = osmium.FileProcessor(str(path), osmium.osm.NODE | osmium.osm.WAY).with_locations()
    for way in processor.with_filter(osmium.filter.EmptyTagFilter()):
        if not way.is_way() or road_class(way.tags) is None:
            continue
        nodes = [(n.ref, n.location.lon, n.location.lat) for n in way.nodes if n.location.valid()]
        if any(west <= x <= east and south <= y <= north for _, x, y in nodes):
            ways.append((way.id, {t.k: t.v for t in way.tags}, nodes))
    return ways


class Network:
    """Undirected node graph of the road-like ways inside one area."""

    def __init__(self, ways, outline):
        inside = mask_of(outline)
        index: dict[int, int] = {}
        self.lon, self.lat = [], []
        src, dst, way_of, drivable = [], [], [], []
        for w, (_, tags, nodes) in enumerate(ways):
            keep = inside(np.array([n[1] for n in nodes]), np.array([n[2] for n in nodes]))
            ids = []
            for (node, lon, lat), ok in zip(nodes, keep, strict=True):
                if not ok:
                    ids.append(None)
                    continue
                if node not in index:
                    index[node] = len(self.lon)
                    self.lon.append(lon)
                    self.lat.append(lat)
                ids.append(index[node])
            open_road = is_drivable(tags)
            for a, b in zip(ids, ids[1:], strict=False):
                if a is not None and b is not None and a != b:
                    src.append(a)
                    dst.append(b)
                    way_of.append(w)
                    drivable.append(open_road)
        self.ways = ways
        self.node_ids = np.array(list(index))
        self.lon, self.lat = np.array(self.lon), np.array(self.lat)
        self.src, self.dst = np.array(src), np.array(dst)
        self.way_of, self.drivable = np.array(way_of), np.array(drivable)
        self.metres = haversine_m(
            self.lat[self.src], self.lon[self.src], self.lat[self.dst], self.lon[self.dst]
        )
        self.classes = np.array([road_class(t) for _, t, _ in ways])[self.way_of]

    def matrix(self, edges, weights) -> csr_matrix:
        """Symmetric matrix with the smallest weight of every node pair."""
        n = len(self.lon)
        a = np.concatenate((self.src[edges], self.dst[edges]))
        b = np.concatenate((self.dst[edges], self.src[edges]))
        w = np.concatenate((weights, weights))
        order = np.lexsort((w, b, a))
        a, b, w = a[order], b[order], w[order]
        first = np.concatenate(([True], (a[1:] != a[:-1]) | (b[1:] != b[:-1])))
        return csr_matrix((w[first], (a[first], b[first])), (n, n))

    def parts(self) -> tuple[np.ndarray, np.ndarray]:
        """Component label per node of the drivable roads, and road length per label."""
        edges = np.flatnonzero(self.drivable)
        _, labels = connected_components(self.matrix(edges, np.ones(len(edges))), directed=False)
        length = np.bincount(labels[self.src[edges]], weights=self.metres[edges],
                             minlength=labels.max() + 1)  # fmt: skip
        return labels, length

    def connection(self, from_nodes, to_nodes, minor: bool) -> list[int] | None:
        """Segments of the path with the least non-drivable length, or None."""
        allowed = self.drivable | np.isin(self.classes, list(PUBLIC) + ["ferry", *LIFECYCLE])
        if minor:
            allowed |= np.isin(self.classes, list(MINOR))
        edges = np.flatnonzero(allowed)
        # Drivable road is almost free, so the search minimises the non-drivable length.
        cost = np.where(self.drivable[edges], self.metres[edges] * 1e-6, self.metres[edges] + 1)
        distance, predecessor, _ = dijkstra(
            self.matrix(edges, cost), indices=from_nodes, min_only=True, return_predecessors=True
        )
        target = to_nodes[np.argmin(distance[to_nodes])]
        if not np.isfinite(distance[target]):
            return None
        best = {}
        for e, c in zip(edges.tolist(), cost.tolist(), strict=True):
            key = frozenset((int(self.src[e]), int(self.dst[e])))
            if key not in best or c < best[key][0]:
                best[key] = (c, e)
        path = []
        while predecessor[target] >= 0:
            previous = int(predecessor[target])
            path.append(best[frozenset((previous, int(target)))][1])
            target = previous
        return path[::-1]

    def ends_of_main_roads(self, a_nodes, b_nodes) -> list[str]:
        """Where the numbered main roads present in both parts come closest to each other."""
        refs = np.array([t.get("ref", "") for _, t, _ in self.ways])[self.way_of]
        main = self.drivable & np.isin(self.classes, ["trunk", "primary", "secondary"])
        xy = np.column_stack((self.lon * np.cos(np.radians(self.lat.mean())), self.lat))
        lines = []
        for ref in sorted(set(refs[main].tolist()) - {""}):
            edges = np.flatnonzero(main & (refs == ref))
            nodes = np.unique(np.concatenate((self.src[edges], self.dst[edges])))
            a, b = np.intersect1d(nodes, a_nodes), np.intersect1d(nodes, b_nodes)
            if len(a) == 0 or len(b) == 0:
                continue
            distance, nearest = cKDTree(xy[b]).query(xy[a])
            i = int(distance.argmin())
            pair = (a[i], b[nearest[i]])
            ends = []
            for node in pair:
                at_node = np.unique(self.way_of[(self.src == node) | (self.dst == node)])
                ids = ", ".join(f"way/{self.ways[w][0]}" for w in at_node)
                ends.append(f"{ids} ({self.lat[node]:.4f}, {self.lon[node]:.4f})")
            gap = haversine_m(*(v[node] for node in pair for v in (self.lat, self.lon)))
            lines.append(f"| {ref} | {gap / 1000:.1f} | {ends[0]} | {ends[1]} |")
        return lines

    def describe_blockers(self, path) -> list[str]:
        rows, order = {}, []
        for e in path:
            if self.drivable[e]:
                continue
            w = int(self.way_of[e])
            if w not in rows:
                rows[w] = [0.0, self.lat[self.src[e]], self.lon[self.src[e]]]
                order.append(w)
            rows[w][0] += self.metres[e]
        lines = []
        for w in order:
            way_id, tags, _ = self.ways[w]
            length, lat, lon = rows[w]
            shown = {
                k: v
                for k, v in tags.items()
                if k in SHOWN_TAGS or k.split(":")[0] in LIFECYCLE or k.endswith(":highway")
            }
            tag_text = "; ".join(f"{k}={v}" for k, v in sorted(shown.items()))
            lines.append(f"| way/{way_id} | {length:.0f} | {lat:.4f}, {lon:.4f} | `{tag_text}` |")
        return lines


def main() -> int:
    source, graphs = load_catalog()
    raw = resolve_dir("DATA_RAW_DIR", "data/raw")
    path = ensure_source(source, raw / "geofabrik")
    relations = {r for g in graphs.values() for r in g["relations"]}
    extract = load_extract(path, source["md5"], relations, raw / "cache")
    partial = [g for g in graphs.values() if g.get("partial")]
    outlines = {g["id"]: unary_union([extract.boundaries[r] for r in g["relations"]])
                for g in partial}  # fmt: skip
    cache = raw / "cache" / f"road-objects-{source['md5'][:8]}.json"
    if cache.exists():
        ways = json.loads(cache.read_text(encoding="utf-8"))
    else:
        ways = read_roads(path, unary_union(list(outlines.values())).bounds)
        cache.write_text(json.dumps(ways, ensure_ascii=False), encoding="utf-8")

    for entry in partial:
        name, outline = entry["id"], outlines[entry["id"]]
        shapely.prepare(outline)
        net = Network(ways, outline)
        labels, length = net.parts()
        total = length.sum()
        main_parts = [int(c) for c in np.argsort(length)[::-1] if length[c] > 0.05 * total]
        lat, lon = position_of(entry["partial"]["component_of"], outline, extract.places)
        near = (haversine_m(net.lat, net.lon, lat, lon) < 3000) & (length[labels] > 0)
        centre = int(np.bincount(labels[near]).argmax())

        print(f"\n## {name}")
        print("parts of the drivable network (one-way ignored), share of road length:")
        towns = [p for p in extract.places if shapely.intersects_xy(outline, p["lon"], p["lat"])]
        for number, part in enumerate(main_parts, 1):
            nodes = np.flatnonzero(labels == part)
            names = [
                p["name_uk"]
                for p in sorted(towns, key=lambda p: -(p["population"] or 0))
                if haversine_m(net.lat[nodes], net.lon[nodes], p["lat"], p["lon"]).min() < 2000
            ]
            marker = " (with the oblast centre)" if part == centre else ""
            print(f"  part {number}: {length[part] / total:.1%}{marker}: {', '.join(names[:6])}")

        start = np.flatnonzero(labels == centre)
        for number, part in enumerate(main_parts, 1):
            if part == centre:
                continue
            goal = np.flatnonzero(labels == part)
            for minor in (False, True):
                segments = net.connection(start, goal, minor)
                if segments is not None:
                    break
            kind = "with tracks and service roads" if minor else "public road classes only"
            if segments is None:
                print(f"\ncentre part -> part {number}: NO connection through any road object")
                print(
                    "| Дорога | Відстань між кінцями, км | Кінець у частині з центром | "
                    "Кінець у другій частині |"
                )
                print("| --- | --- | --- | --- |")
                print("\n".join(net.ends_of_main_roads(start, goal)))
                continue
            blockers = net.describe_blockers(segments)
            blocked = net.metres[[e for e in segments if not net.drivable[e]]].sum()
            print(f"\ncentre part -> part {number} ({kind}): {blocked:.0f} m not drivable, "
                  f"{len(blockers)} objects")  # fmt: skip
            print("| Об'єкт | Довжина непроїзної ділянки, м | Координати | Теги |")
            print("| --- | --- | --- | --- |")
            print("\n".join(blockers))
    return 0


if __name__ == "__main__":
    sys.exit(main())

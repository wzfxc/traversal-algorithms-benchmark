"""Turn drivable ways into a routing graph.

Vertices are only intersections and road ends: the rule is the one of `osmnx.simplify_graph`.
All other nodes of a road become the geometry of an edge.
"""

from array import array

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components

import config
from export_format import GraphData, build_csr, haversine_m
from extract import Roads


def _ranges(starts: np.ndarray, counts: np.ndarray) -> np.ndarray:
    """Concatenation of `arange(starts[i], starts[i] + counts[i])`."""
    total = int(counts.sum())
    shift = np.repeat(starts - np.concatenate(([0], np.cumsum(counts)[:-1])), counts)
    return np.arange(total) + shift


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


def build_graph(
    roads: Roads,
    inside=None,
    highways: frozenset[str] | None = None,
    stats: dict | None = None,
    component_at: tuple[float, float] | None = None,
) -> GraphData:
    """Build the largest strongly connected graph of the selected roads.

    `inside(lon, lat)` returns a mask of the points that belong to the region; a road segment
    is used only if both of its ends do. `highways` restricts the road classes.
    `stats`, if given, receives how much of the network the chosen component keeps.
    The component is the largest one, or the one at the `(lat, lon)` of `component_at`.
    """
    way_count = np.diff(roads.offsets)
    selected = np.ones(len(way_count), bool)
    if highways is not None:
        selected = np.isin(roads.highway_names, sorted(highways))[roads.highway]

    # A segment joins two consecutive references of one way.
    ways = np.flatnonzero(selected & (way_count > 1))
    first = _ranges(roads.offsets[ways], way_count[ways] - 1)
    way = np.repeat(ways, way_count[ways] - 1)
    if inside is not None:
        used = np.zeros(len(roads.node_ids), bool)
        used[first] = True
        used[first + 1] = True
        refs = np.flatnonzero(used)
        keep_ref = np.zeros(len(roads.node_ids), bool)
        keep_ref[refs] = inside(roads.lon[refs], roads.lat[refs])
        keep = keep_ref[first] & keep_ref[first + 1]
        first, way = first[keep], way[keep]
    if len(first) == 0:
        raise ValueError("no road segments in the selected area")

    # Compact node numbering.
    refs = np.concatenate((first, first + 1))
    _, position, inverse = np.unique(roads.node_ids[refs], return_index=True, return_inverse=True)
    node_lon, node_lat = roads.lon[refs[position]], roads.lat[refs[position]]
    k = len(position)
    a, b = inverse[: len(first)], inverse[len(first) :]

    segment_m = haversine_m(node_lat[a], node_lon[a], node_lat[b], node_lon[b])
    table = np.array(
        [config.HIGHWAY_SPEEDS_KPH.get(n, config.FALLBACK_SPEED_KPH) for n in roads.highway_names]
    )
    speed = np.where(np.isnan(roads.maxspeed_kph), table[roads.highway], roads.maxspeed_kph)[way]
    segment_s = segment_m / (speed / 3.6)

    # Directed arcs.
    forward = roads.direction[way] >= 0
    backward = roads.direction[way] <= 0
    src = np.concatenate((a[forward], b[backward]))
    dst = np.concatenate((b[forward], a[backward]))
    arc_m = np.concatenate((segment_m[forward], segment_m[backward]))
    arc_s = np.concatenate((segment_s[forward], segment_s[backward]))
    order = np.lexsort((dst, src))
    src, dst, arc_m, arc_s = src[order], dst[order], arc_m[order], arc_s[order]

    endpoint = _endpoints(src, dst, k)
    edges = _merge_chains(src, dst, arc_m, arc_s, endpoint, k)
    if len(edges["src"]) == 0:
        raise ValueError("the roads form no edge between junctions or road ends")
    return _finish(edges, node_lat, node_lon, stats, component_at)


def _endpoints(src: np.ndarray, dst: np.ndarray, k: int) -> np.ndarray:
    """Nodes that stay vertices: all but the points in the middle of one road."""
    out_degree = np.bincount(src, minlength=k)
    in_degree = np.bincount(dst, minlength=k)
    neighbours = np.unique(
        np.concatenate((src * k + dst, dst * k + src))
    )  # one entry per (node, neighbour)
    neighbour_count = np.bincount(neighbours // k, minlength=k)
    degree = out_degree + in_degree
    removable = (
        (neighbour_count == 2)
        & ((degree == 2) | (degree == 4))
        # Also excludes odd digitisations (three arcs in, one out), where a walk could get stuck.
        & (in_degree == out_degree)
    )
    removable[src[src == dst]] = False
    return ~removable


def _merge_chains(src, dst, arc_m, arc_s, endpoint, k) -> dict:
    """Follow every road from vertex to vertex. Rings without any vertex are dropped."""
    indptr_array = np.concatenate(([0], np.cumsum(np.bincount(src, minlength=k))))
    # Memory views give fast scalar access without converting the arrays to Python lists.
    indptr = memoryview(indptr_array.astype(np.int64))
    head = memoryview(dst.astype(np.int64))
    length = memoryview(arc_m.astype(np.float64))
    duration = memoryview(arc_s.astype(np.float64))
    stop = memoryview(endpoint.astype(np.uint8))

    sources, targets = array("q"), array("q")
    lengths, times = array("d"), array("d")
    counts, points = array("q"), array("q")

    for u in np.flatnonzero(endpoint).tolist():
        previous_successor = -1
        for arc in range(indptr[u], indptr[u + 1]):
            v = head[arc]
            total_m, total_s = length[arc], duration[arc]
            count = 0
            if not stop[v]:
                # Arcs are sorted by target: a duplicated segment must start only one chain.
                if v == previous_successor:
                    continue
                previous_successor = v
                before = u
                while not stop[v]:
                    points.append(v)
                    count += 1
                    for step in range(indptr[v], indptr[v + 1]):
                        if head[step] != before:
                            break
                    before, v = v, head[step]
                    total_m += length[step]
                    total_s += duration[step]
                    if count > k:
                        raise RuntimeError(f"road walk from node {u} does not end")
            sources.append(u)
            targets.append(v)
            lengths.append(total_m)
            times.append(total_s)
            counts.append(count)

    return {
        "src": np.array(sources, np.int64),
        "dst": np.array(targets, np.int64),
        "length": np.array(lengths),
        "time": np.array(times),
        "count": np.array(counts, np.int64),
        "points": np.array(points, np.int64),
    }


def _useful_edges(src, dst, length, time) -> np.ndarray:
    """Indices without self-loops and without parallel edges that are never better.

    A parallel edge is dropped only if another one between the same vertices is at least
    as good by both length and time.
    """
    order = np.lexsort((time, length, dst, src))
    order = order[src[order] != dst[order]]
    s, d, t = src[order], dst[order], time[order]
    keep = np.ones(len(order), bool)
    same = np.flatnonzero((s[1:] == s[:-1]) & (d[1:] == d[:-1])) + 1
    best = {}
    for i in same.tolist():
        group = (int(s[i]), int(d[i]))
        fastest = best.get(group, t[i - 1])
        if t[i] >= fastest:
            keep[i] = False
        best[group] = min(fastest, t[i])
    return order[keep]


def _component_at(labels, lat, lon, point: tuple[float, float]) -> int:
    """Label of the component with most vertices around the point."""
    near = haversine_m(lat, lon, *point) <= config.COMPONENT_SEARCH_RADIUS_M
    if not near.any():
        raise ValueError(f"no road junction near {point}")
    return int(np.bincount(labels[near]).argmax())


def _finish(edges: dict, node_lat, node_lon, stats: dict | None, component_at) -> GraphData:
    keep = _useful_edges(edges["src"], edges["dst"], edges["length"], edges["time"])
    src, dst = edges["src"][keep], edges["dst"][keep]

    # One strongly connected component, so that a path exists between any two vertices.
    vertices, inverse = np.unique(np.concatenate((src, dst)), return_inverse=True)
    n = len(vertices)
    u, v = inverse[: len(src)], inverse[len(src) :]
    adjacency = csr_matrix((np.ones(len(u), np.int8), (u, v)), shape=(n, n))
    _, labels = connected_components(adjacency, directed=True, connection="strong")
    sizes = np.bincount(labels)
    if component_at is None:
        chosen = int(sizes.argmax())
    else:
        chosen = _component_at(labels, node_lat[vertices], node_lon[vertices], component_at)
    member = labels == chosen
    inside = member[u] & member[v]
    if stats is not None:
        metres = edges["length"][keep]
        others = np.delete(sizes, chosen)
        stats["kept_vertex_share"] = round(float(sizes[chosen] / n), 4)
        stats["kept_length_share"] = round(float(metres[inside].sum() / metres.sum()), 4)
        stats["dropped_vertices"] = int(n - sizes[chosen])
        stats["dropped_length_km"] = round(float(metres[~inside].sum() / 1000), 1)
        stats["largest_dropped_component_vertices"] = int(others.max()) if len(others) else 0
    keep, u, v = keep[inside], u[inside], v[inside]
    vertices = vertices[member]
    compact = np.cumsum(member) - 1
    u, v = compact[u], compact[v]

    lat, lon = node_lat[vertices], node_lon[vertices]
    order = spatial_order(lat, lon)
    rank = np.empty_like(order)
    rank[order] = np.arange(len(order))

    starts = np.concatenate(([0], np.cumsum(edges["count"])[:-1]))
    counts = edges["count"][keep]
    points = edges["points"][_ranges(starts[keep], counts)]
    return build_csr(
        lat[order],
        lon[order],
        rank[u],
        rank[v],
        edges["length"][keep],
        edges["time"][keep],
        (counts, np.column_stack((node_lon[points], node_lat[points]))),
    )

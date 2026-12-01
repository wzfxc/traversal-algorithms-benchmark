"""Writer and reader of the binary graph format (docs/SPEC.md, section 6).

`packages/graph/src/format.ts` reads the same format: change both together.

Layout, all little-endian:
    bytes 0..4    magic "PFG1"
    bytes 4..20   u32 version, u32 N, u32 M, u32 flags
    bytes 20..64  u32 byte offset of each section in SECTIONS order, 0 if absent
Every section starts at a multiple of 8.
"""

import hashlib
import json
import struct
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from config import EARTH_RADIUS_M

MAGIC = b"PFG1"
VERSION = 1
HEADER_SIZE = 64
FLAG_REVERSE = 1
FLAG_GEOMETRY = 2

SECTIONS: tuple[tuple[str, str], ...] = (
    ("lat", "<f8"),
    ("lon", "<f8"),
    ("offsets", "<i4"),
    ("targets", "<i4"),
    ("length", "<f4"),
    ("time", "<f4"),
    ("rev_offsets", "<i4"),
    ("rev_sources", "<i4"),
    ("rev_edge", "<i4"),
    ("geom_offsets", "<i4"),
    ("geom_coords", "<f4"),
)


@dataclass
class GraphData:
    """A directed graph in CSR form, ready to be written."""

    lat: np.ndarray
    lon: np.ndarray
    offsets: np.ndarray
    targets: np.ndarray
    length: np.ndarray  # metres
    time: np.ndarray  # seconds
    rev_offsets: np.ndarray
    rev_sources: np.ndarray
    rev_edge: np.ndarray  # index of the forward edge, to look up its weights
    geom_offsets: np.ndarray | None = None  # in points, M + 1 entries
    geom_coords: np.ndarray | None = None  # lon, lat pairs of intermediate points

    @property
    def n(self) -> int:
        return len(self.lat)

    @property
    def m(self) -> int:
        return len(self.targets)

    @property
    def max_speed_mps(self) -> float:
        """Fastest edge, computed from the stored (rounded) weights."""
        moving = self.time > 0
        if not moving.any():
            return 0.0
        speeds = self.length[moving].astype(np.float64) / self.time[moving].astype(np.float64)
        return float(speeds.max())


def haversine_m(lat1, lon1, lat2, lon2) -> np.ndarray:
    lat1, lon1, lat2, lon2 = (np.radians(v) for v in (lat1, lon1, lat2, lon2))
    h = (
        np.sin((lat2 - lat1) / 2) ** 2
        + np.cos(lat1) * np.cos(lat2) * np.sin((lon2 - lon1) / 2) ** 2
    )
    return 2 * EARTH_RADIUS_M * np.arcsin(np.sqrt(h))


def float32_not_below(values: np.ndarray) -> np.ndarray:
    """Round to float32 towards +infinity, so a stored weight never undercuts the exact one."""
    rounded = values.astype(np.float32)
    low = rounded.astype(np.float64) < values
    rounded[low] = np.nextafter(rounded[low], np.float32(np.inf))
    return rounded


def build_csr(
    lat: np.ndarray,
    lon: np.ndarray,
    sources: np.ndarray,
    targets: np.ndarray,
    length: np.ndarray,
    time: np.ndarray,
    geometry: tuple[np.ndarray, np.ndarray] | None = None,
) -> GraphData:
    """Build forward and transposed CSR arrays from an edge list.

    `geometry` is `(counts, points)`: the number of intermediate points of every edge and all
    of them as one (K, 2) array of (lon, lat), in the order of the edges.
    Lengths are raised to at least the straight-line distance between the end points,
    which keeps distance heuristics admissible despite rounding.
    """
    lat = np.asarray(lat, dtype=np.float64)
    lon = np.asarray(lon, dtype=np.float64)
    sources = np.asarray(sources, dtype=np.int64)
    targets = np.asarray(targets, dtype=np.int64)
    n = len(lat)

    order = np.lexsort((targets, sources))
    sources, targets = sources[order], targets[order]
    straight = haversine_m(lat[sources], lon[sources], lat[targets], lon[targets])
    exact_length = np.maximum(np.asarray(length, dtype=np.float64)[order], straight)
    exact_time = np.asarray(time, dtype=np.float64)[order]

    def offsets_of(keys: np.ndarray) -> np.ndarray:
        return np.concatenate(([0], np.cumsum(np.bincount(keys, minlength=n)))).astype(np.int32)

    reverse_order = np.lexsort((sources, targets))
    graph = GraphData(
        lat=lat,
        lon=lon,
        offsets=offsets_of(sources),
        targets=targets.astype(np.int32),
        length=float32_not_below(exact_length),
        time=float32_not_below(exact_time),
        rev_offsets=offsets_of(targets),
        rev_sources=sources[reverse_order].astype(np.int32),
        rev_edge=reverse_order.astype(np.int32),
    )
    if geometry is not None:
        counts = np.asarray(geometry[0], dtype=np.int64)
        points = np.asarray(geometry[1], dtype=np.float32).reshape(-1, 2)
        starts = np.concatenate(([0], np.cumsum(counts)[:-1]))
        moved = counts[order]
        offsets = np.concatenate(([0], np.cumsum(moved)))
        take = np.arange(offsets[-1]) + np.repeat(starts[order] - offsets[:-1], moved)
        graph.geom_offsets = offsets.astype(np.int32)
        graph.geom_coords = points[take].ravel()
    return graph


def encode(graph: GraphData) -> bytes:
    offsets: list[int] = []
    body = bytearray()
    for name, dtype in SECTIONS:
        array = getattr(graph, name)
        if array is None:
            offsets.append(0)
            continue
        offsets.append(HEADER_SIZE + len(body))
        body += np.ascontiguousarray(array, dtype=dtype).tobytes()
        body += bytes(-len(body) % 8)

    flags = FLAG_REVERSE | (FLAG_GEOMETRY if graph.geom_offsets is not None else 0)
    header = MAGIC + struct.pack("<4I11I", VERSION, graph.n, graph.m, flags, *offsets)
    assert len(header) == HEADER_SIZE
    return header + bytes(body)


def decode(data: bytes) -> GraphData:
    if data[:4] != MAGIC:
        raise ValueError("not a PFG1 graph file")
    version, n, m, _flags, *offsets = struct.unpack_from("<4I11I", data, 4)
    if version != VERSION:
        raise ValueError(f"unsupported graph format version {version}")

    arrays: dict[str, np.ndarray | None] = {}
    counts = {
        "lat": n, "lon": n, "offsets": n + 1, "targets": m, "length": m, "time": m,
        "rev_offsets": n + 1, "rev_sources": m, "rev_edge": m, "geom_offsets": m + 1,
    }  # fmt: skip
    for (name, dtype), offset in zip(SECTIONS, offsets, strict=True):
        if offset == 0:
            arrays[name] = None
            continue
        count = counts.get(name)
        if count is None:  # geom_coords: two values per point
            count = 2 * int(arrays["geom_offsets"][-1])
        arrays[name] = np.frombuffer(data, dtype=dtype, count=count, offset=offset)
    return GraphData(**arrays)


def write_graph(graph: GraphData, directory: Path, graph_id: str, meta: dict) -> dict:
    """Write `<id>.bin` and `<id>.meta.json`; return the complete metadata."""
    directory.mkdir(parents=True, exist_ok=True)
    data = encode(graph)
    bbox = [graph.lon.min(), graph.lat.min(), graph.lon.max(), graph.lat.max()]
    full_meta = {
        "id": graph_id,
        **meta,
        "format_version": VERSION,
        "nodes": graph.n,
        "edges": graph.m,
        "bbox": [round(float(v), 7) for v in bbox],  # min lon, min lat, max lon, max lat
        "center": {
            "lat": round(float(bbox[1] + bbox[3]) / 2, 7),
            "lon": round(float(bbox[0] + bbox[2]) / 2, 7),
        },
        "max_speed_mps": graph.max_speed_mps,
        "file_size": len(data),
        "file_sha256": hashlib.sha256(data).hexdigest(),
    }
    # Rename at the end so an interrupted build never leaves a truncated file behind.
    # The meta file goes last: its presence marks the graph as complete.
    bin_tmp = directory / f"{graph_id}.bin.tmp"
    bin_tmp.write_bytes(data)
    meta_tmp = directory / f"{graph_id}.meta.json.tmp"
    meta_tmp.write_text(
        json.dumps(full_meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
    bin_tmp.replace(directory / f"{graph_id}.bin")
    meta_tmp.replace(directory / f"{graph_id}.meta.json")
    return full_meta

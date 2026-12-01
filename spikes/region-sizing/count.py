"""Estimate the simplified size of a drivable network without building it.

A node stays a vertex after simplification if it is not just a point in the middle of one road:
it is a dead end or is shared by ways. Run in the spike image: count.py <pbf> [<pbf> ...]
"""

import sys
from array import array

import numpy as np
import osmium

sys.path.insert(0, "/spike")
from build import is_drivable  # noqa: E402

for path in sys.argv[1:]:
    refs, ends, ways = array("q"), array("q"), 0
    for way in osmium.FileProcessor(path, osmium.osm.WAY):
        if is_drivable(way.tags) and len(way.nodes) > 1:
            ids = [n.ref for n in way.nodes]
            refs.extend(ids)
            ends.extend((ids[0], ids[-1]))
            ways += 1
    ids, counts = np.unique(np.frombuffer(refs, np.int64), return_counts=True)
    # Degree: every occurrence joins two segments, except at the two ends of a way.
    degree = 2 * counts
    end_ids, end_counts = np.unique(np.frombuffer(ends, np.int64), return_counts=True)
    degree[np.searchsorted(ids, end_ids)] -= end_counts
    vertices = (degree != 2).sum()
    print(f"{path}: ways {ways}, raw nodes {len(ids)}, junctions and dead ends {vertices}")

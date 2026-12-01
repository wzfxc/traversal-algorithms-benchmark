"""Add `oblast_centre` to the anchors of graphs built before the flag existed.

Only the `meta.json` files change: the `.bin` files, their hashes and the stored experiments stay
valid. A rebuilt graph gets the flag from `build_graphs.py`. Run from this directory:

    .venv/Scripts/python mark_centres.py
"""

import json
from pathlib import Path

import config

GRAPHS = Path(__file__).resolve().parent.parent / "data" / "graphs"


def main() -> None:
    for path in sorted(GRAPHS.glob("*.meta.json")):
        meta = json.loads(path.read_text(encoding="utf-8"))
        flags = [
            a["place"] == "city" and a["name_uk"] in config.OBLAST_CENTRES for a in meta["anchors"]
        ]
        for anchor, flag in zip(meta["anchors"], flags, strict=True):
            anchor["oblast_centre"] = flag
        path.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"{path.stem}: {sum(flags)} centres of {len(flags)} anchors")


if __name__ == "__main__":
    main()

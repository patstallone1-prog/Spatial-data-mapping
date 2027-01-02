"""The credits of everything that stands in the homes, from the list of pieces: docs/interior-assets/HOMES-CREDITS.md.

python3 tools/interiors/home_credits.py
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BY = {"CC-BY-4.0": "https://creativecommons.org/licenses/by/4.0/", "CC0-1.0": "https://creativecommons.org/publicdomain/zero/1.0/"}


def text() -> str:
    pieces = json.loads((ROOT / "src/smc/interiors/homes/pieces.json").read_text())
    library = json.loads((ROOT / "docs/interior-assets/library.json").read_text())
    known = {e["id"]: e for e in (library if isinstance(library, list) else library["assets"])}
    of = lambda *kinds: sorted(k for k, p in pieces.items() if p["source"] in kinds)  # noqa: E731
    out = [
        "# What stands in the homes: credits\n",
        "Written by tools/interiors/home_credits.py from the list of pieces.\n",
        "## Furniture, lamps, rugs and prints from Amazon Berkeley Objects\n",
        f"{len(of('abo'))} models, Amazon Berkeley Objects (https://amazon-berkeley-objects.s3.amazonaws.com/index.html), [CC BY 4.0]({BY['CC-BY-4.0']}). "
        "Credit for the data, including all images and 3D models: Amazon.com. Credit for building the dataset, archives and benchmark sets: "
        "Matthieu Guillaumin (Amazon.com), Thomas Dideriksen (Amazon.com), Kenan Deng (Amazon.com), Himanshu Arora (Amazon.com), "
        "Jasmine Collins (UC Berkeley) and Jitendra Malik (UC Berkeley). Changed: fewer triangles, smaller pictures, in some the color.\n",
        "## Models from the Poly Haven library\n",
        "Books, vases, baskets, plants, boxes, woods and cloths by Poly Haven (https://polyhaven.com), CC0.\n",
        "## Prints on the walls\n",
        "Paintings and prints in the public domain, pictures by the Art Institute of Chicago (https://www.artic.edu), CC0.\n",
        "## Single models\n",
        'The bicycle: City bike low poly by guillaumemariette156, https://sketchfab.com/3d-models/75647cd8b30548a9af8de5bd07446b16, CC-BY-4.0\n',
    ]
    for key in of("store"):
        e = known.get(key)
        if e and e.get("license") in BY:
            out.append(f"- {e['attribution'].replace(' (Objaverse, ' + e['license'] + ')', '')}, {e['source']}, {e['license']}")
    out += ["", "Kitchen and bath units, rails, shelves and curtains are Kerbside's own, in Poly Haven's woods and cloths.", ""]
    return "\n".join(out)


if __name__ == "__main__":
    (ROOT / "docs/interior-assets/HOMES-CREDITS.md").write_text(text())

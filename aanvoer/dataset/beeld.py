#!/usr/bin/env python3
"""Zet de rapporten in het image: van scholar-aanvoer (app en Docling, uit de CI) naar scholar-aanvoer-compleet.

    python3 -I aanvoer/dataset/catalogus.py ~/verzameling
    python3 -I aanvoer/dataset/beeld.py ~/verzameling ~/werkmap --basis docker://<registry>/scholar-aanvoer:<versie> \\
      --naar docker://<registry>/scholar-aanvoer-compleet:<versie>

Met --naar gaat elke laag meteen naar de registry en daarna van de schijf af; 2 GB vrije ruimte is dan genoeg. Tot de laatste laag
heet het image daar <versie>-in-opbouw. Na een storing begint u opnieuw: wat er al staat, gaat niet nog eens over de lijn.
Zonder --naar staat het hele image in de werkmap (7 GB), klaar voor `skopeo copy --preserve-digests oci:$HOME/werkmap:compleet …`.

Draait niets uit het image en heeft geen Docker nodig, alleen skopeo. De rapporten komen in zeventien lagen: een per vak, en de
catalogus. Zonder datum of eigenaar, dus dezelfde rapporten geven altijd dezelfde lagen: bij een nieuwe versie van de app gaat er
geen rapport opnieuw over de lijn.

Dit image bevat volledige rapporten waar auteursrecht op rust. Zet het alleen in een besloten registry van de eigen organisatie.
"""

import argparse
import datetime
import gzip
import hashlib
import io
import json
import os
import pathlib
import subprocess
import sys
import tarfile
from concurrent.futures import ThreadPoolExecutor

LAAG = "application/vnd.oci.image.layer.v1.tar+gzip"


class Teller(io.RawIOBase):
    """Schrijft door en rekent onderweg de sha256 en de lengte uit."""

    def __init__(self, doel):
        self.doel, self.som, self.lengte = doel, hashlib.sha256(), 0

    def writable(self):
        return True

    def write(self, b):
        self.som.update(b)
        self.lengte += len(b)
        return self.doel.write(b)


def laag(blobs, naam, wortel, paden):
    """Eén laag met deze bestanden onder /dataset. Geeft (sha256 van de laag, lengte, sha256 van de tar)."""
    tijdelijk = blobs / f".{naam}.deel"
    with open(tijdelijk, "wb") as f:
        buiten = Teller(f)
        with gzip.GzipFile(filename="", mode="wb", compresslevel=1, fileobj=buiten, mtime=0) as z:
            binnen = Teller(z)
            with tarfile.open(fileobj=binnen, mode="w|", format=tarfile.PAX_FORMAT) as t:
                mappen = {"dataset"} | {f"dataset/{m}" for p in paden for m in map(str, p.relative_to(wortel).parents) if m != "."}
                for m in sorted(mappen):
                    i = tarfile.TarInfo(m)
                    i.type, i.mode = tarfile.DIRTYPE, 0o755
                    t.addfile(i)
                for p in paden:
                    i = tarfile.TarInfo(f"dataset/{p.relative_to(wortel)}")
                    i.size, i.mode = p.stat().st_size, 0o644
                    with open(p, "rb") as g:
                        t.addfile(i, g)
    som = buiten.som.hexdigest()
    os.replace(tijdelijk, blobs / som)
    return som, buiten.lengte, binnen.som.hexdigest()


def controleer(verzameling):
    """Elk rapport uit de catalogus staat er, met de sha256 uit de catalogus, en er staat niets anders."""
    c = json.loads(gzip.decompress((verzameling / "catalogus.json.gz").read_bytes()))
    moet = {f"pdf/{d['vak']}/{d['id']}.pdf": d["sha256"] for d in c["documenten"]}
    er = {str(p.relative_to(verzameling)) for p in verzameling.rglob("*") if p.is_file()} - {"catalogus.json.gz"}
    if er != set(moet):
        sys.exit(f"de map klopt niet met de catalogus: {len(set(moet) - er)} te weinig, {len(er - set(moet))} te veel")

    def som(p):
        with open(verzameling / p, "rb") as f:
            return hashlib.file_digest(f, "sha256").hexdigest()

    with ThreadPoolExecutor(4) as e:
        fout = [p for p, s in zip(moet, e.map(som, moet)) if s != moet[p]]
    if fout:
        sys.exit(f"{len(fout)} rapporten zijn anders dan de catalogus zegt, zoals {fout[0]}")
    return len(moet)


def bouw(layout, verzameling, van="basis", naar="compleet", stuur=None):
    """Voegt in een OCI-map aan het image `van` de rapporten toe en noemt het `naar`.

    Met `stuur` gebeurt dat laag voor laag: na elke laag krijgt `stuur` te horen of het de laatste was, en daarna gaat die laag weg."""
    blobs = layout / "blobs/sha256"
    lees = lambda d: json.loads((blobs / d["digest"].removeprefix("sha256:")).read_text())  # noqa: E731

    def schrijf(x, soort):
        b = json.dumps(x, separators=(",", ":"), sort_keys=True).encode()
        som = hashlib.sha256(b).hexdigest()
        (blobs / som).write_bytes(b)
        return {"mediaType": soort, "digest": f"sha256:{som}", "size": len(b)}

    naam = "org.opencontainers.image.ref.name"
    aantal = controleer(verzameling)

    def image(delen, lagen):
        index = json.loads((layout / "index.json").read_text())
        manifest = lees(next(m for m in index["manifests"] if m.get("annotations", {}).get(naam) == van))
        config = lees(manifest["config"])
        for (n, _), (som, lengte, kaal) in zip(delen, lagen):
            manifest["layers"].append({"mediaType": LAAG, "digest": f"sha256:{som}", "size": lengte})
            config["rootfs"]["diff_ids"].append(f"sha256:{kaal}")
            config.setdefault("history", []).append({"created": "1970-01-01T00:00:00Z", "created_by": f"aanvoer/dataset/beeld.py {n}"})
        config["config"].setdefault("Labels", {}).update({"org.opencontainers.image.title": "Indentia Scholar Aanvoer with reports", "org.opencontainers.image.description": "Aanvoer with publications of TNO, MARIN and NLR. Private registry only: the reports are copyrighted", "ai.indentia.scholar.documents": str(aantal)})
        manifest["config"] = {**manifest["config"], **schrijf(config, manifest["config"]["mediaType"])}
        nieuw = {**schrijf(manifest, manifest["mediaType"]), "annotations": {naam: naar}, "platform": {"os": config["os"], "architecture": config["architecture"]}}
        index["manifests"] = [m for m in index["manifests"] if m.get("annotations", {}).get(naam) != naar] + [nieuw]
        (layout / "index.json").write_text(json.dumps(index))
        return {"documenten": aantal, "digest": nieuw["digest"], "lagen": len(manifest["layers"]), "bytes": sum(x["size"] for x in manifest["layers"]), "dataset_bytes": sum(x[1] for x in lagen)}

    delen = [("catalogus", [verzameling / "catalogus.json.gz"])] + [(m.name, sorted(m.iterdir())) for m in sorted((verzameling / "pdf").iterdir())]
    if not stuur:
        with ThreadPoolExecutor(4) as e:
            return image(delen, list(e.map(lambda d: laag(blobs, d[0], verzameling, d[1]), delen)))
    lagen = []
    for d in delen:
        lagen.append(laag(blobs, d[0], verzameling, d[1]))
        uit = image(delen, lagen)
        stuur(len(lagen) == len(delen))
        (blobs / lagen[-1][0]).unlink()
    return uit


def main():
    p = argparse.ArgumentParser(description="Zet de rapporten in het image scholar-aanvoer.")
    p.add_argument("verzameling", type=pathlib.Path, help="de map van catalogus.py")
    p.add_argument("werkmap", type=pathlib.Path, help="hier komt het image als OCI-map; reken op 7 GB, of 2 GB met --naar")
    p.add_argument("--basis", required=True, help="het image scholar-aanvoer, zoals docker://<registry>/scholar-aanvoer:<versie>")
    p.add_argument("--naar", help="stuur het laag voor laag naar docker://<registry>/scholar-aanvoer-compleet:<versie>")
    p.add_argument("--arch", default="amd64")
    a = p.parse_args()
    a.werkmap.mkdir(parents=True, exist_ok=True)
    subprocess.run(["skopeo", "copy", "--override-os", "linux", "--override-arch", a.arch, a.basis, f"oci:{a.werkmap}:basis"], check=True)

    def stuur(laatste):
        doel = a.naar if laatste else f"{a.naar}-in-opbouw"
        subprocess.run(["skopeo", "copy", "--quiet", "--preserve-digests", "--retry-times", "5", f"oci:{a.werkmap}:compleet", doel], check=True)
        print(f"{datetime.datetime.now():%H:%M:%S} {doel}", file=sys.stderr, flush=True)

    print(json.dumps(bouw(a.werkmap, a.verzameling, stuur=stuur if a.naar else None)))


if __name__ == "__main__":
    main()

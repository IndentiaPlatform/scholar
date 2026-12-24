#!/usr/bin/env python3
"""Zet de publicaties van TNO, MARIN en NLR klaar voor het dataset-image: de PDF's en een catalogus met hun gegevens.

    python3 -I aanvoer/dataset/catalogus.py <doelmap> [--bron data/silver/documenten] [--proef 40]

De bron is de map die pipeline/documenten_open.py maakt. Erin komt elke publicatie met een PDF. Wat zichzelf vertrouwelijk of beperkt
verspreidbaar noemt (`besloten` in omgezet.json, en NIET_OPENBAAR in server/documenten.ts), krijgt `besloten` in de catalogus, en de
app zegt het erbij. Elke PDF wordt nagerekend met haar sha256. De PDF's staan verdeeld over zestien vakken, zodat een nieuwe publicatie later maar een laag van het image verandert.

Het image bevat volledige rapporten waar auteursrecht op rust. Het hoort alleen in een registry van de eigen organisatie.
"""

import argparse
import collections
import datetime
import gzip
import hashlib
import json
import os
import pathlib
import re
import shutil
import sys
from concurrent.futures import ThreadPoolExecutor

WORTEL = pathlib.Path(__file__).resolve().parents[2]
VELDEN = ("id", "titel", "auteurs", "instituut", "datum", "jaar", "soort", "taal", "samenvatting", "trefwoorden", "url", "bron", "nummer", "doi")


def vak(nummer):
    return hashlib.sha256(nummer.encode()).hexdigest()[0]


def niet_openbaar():
    m = re.search(r"NIET_OPENBAAR = new Set\(\[(.*?)\]\)", (WORTEL / "server/documenten.ts").read_text())
    l = set(re.findall(r"'([^']+)'", m[1])) if m else set()
    if not l:
        sys.exit("NIET_OPENBAAR staat niet meer in server/documenten.ts; pas dit script aan")
    return l


def kies(werken, register, buiten):
    """Geeft de publicaties voor het image, en waarom de rest er niet in zit."""
    uit, weg = [], collections.Counter()
    for w in werken:
        d = register.get(w["id"])
        if not d:
            weg["zonder_pdf"] += 1
        else:
            uit.append({**{k: w[k] for k in VELDEN if w.get(k)}, "paginas": d["paginas"], "bytes": d["pdf"]["bytes"], "sha256": d["pdf"]["sha256"], **({"licentie": d["licentie"]} if d.get("licentie") else {}), **({"besloten": True} if d.get("besloten") or w["id"] in buiten else {}), "vak": vak(w["id"])})
    return uit, dict(weg)


def bij_de_bron(lijst):
    """De catalogus voor een openbaar image: alleen de gegevens om een rapport te vinden en het adres van de PDF bij het instituut.
    Geen samenvatting, geen trefwoorden, geen PDF, en niets van een rapport dat zichzelf vertrouwelijk noemt."""
    uit = [{k: w for k, w in d.items() if k not in ("samenvatting", "trefwoorden")} for d in lijst if not d.get("besloten")]
    return uit, len(lijst) - len(uit)


def main():
    p = argparse.ArgumentParser(description="Zet de publicaties klaar voor het dataset-image.")
    p.add_argument("doel", type=pathlib.Path, help="een lege map, of met --bij-de-bron het bestand voor de catalogus")
    p.add_argument("--bij-de-bron", action="store_true", help="alleen een catalogus met de adressen van de PDF's, zonder rapporten")
    p.add_argument("--bron", type=pathlib.Path, default=WORTEL / "data/silver/documenten")
    p.add_argument("--proef", type=int, help="alleen zoveel korte publicaties, verdeeld over de instituten")
    a = p.parse_args()
    if not a.bij_de_bron and a.doel.exists() and any(a.doel.iterdir()):
        sys.exit(f"{a.doel} is niet leeg")
    werken = json.loads(gzip.decompress((WORTEL / "dataset/scholar.json.gz").read_bytes()))["werken"]
    register = {d["id"]: d for d in json.loads((a.bron / "omgezet.json").read_text())["documenten"] if (a.bron / f"{d['id']}.pdf").exists()}
    lijst, weg = kies(werken, register, niet_openbaar())
    if a.bij_de_bron:
        for d in lijst:
            d["pdf"] = register[d["id"]]["url"]
        lijst, weg["vertrouwelijk"] = bij_de_bron(lijst)
        c = {"datum": datetime.date.today().isoformat(), "publicaties": len(werken), "weggelaten": weg, "bij_de_bron": True, "documenten": lijst}
        a.doel.write_bytes(gzip.compress(json.dumps(c, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0))
        print(f"{len(lijst)} publicaties bij de bron, {a.doel.stat().st_size >> 10} KB; weggelaten: {weg}")
        return
    if a.proef:
        per = collections.defaultdict(list)
        for d in sorted(lijst, key=lambda d: d["paginas"]):
            per[d["instituut"]].append(d)
        lijst = [d for l in per.values() for d in l[: -(-a.proef // len(per))]][: a.proef]

    def zet(d):
        bron, doel = a.bron / f"{d['id']}.pdf", a.doel / "pdf" / d["vak"] / f"{d['id']}.pdf"
        doel.parent.mkdir(parents=True, exist_ok=True)
        with open(bron, "rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != d["sha256"]:
                return d["id"]
        try:
            os.link(bron.resolve(), doel)  # kost geen ruimte
        except OSError:
            shutil.copyfile(bron, doel)
        return None

    for v in "0123456789abcdef":
        (a.doel / "pdf" / v).mkdir(parents=True)
    with ThreadPoolExecutor(8) as ex:
        fout = [i for i in ex.map(zet, lijst) if i]
    if fout:
        sys.exit(f"van {len(fout)} publicaties klopt de PDF niet met het register: {', '.join(fout[:5])}")
    c = {"datum": datetime.date.today().isoformat(), "publicaties": len(werken), "weggelaten": weg, **({"proef": True} if a.proef else {}), "documenten": lijst}
    (a.doel / "catalogus.json.gz").write_bytes(gzip.compress(json.dumps(c, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0))
    print(f"{len(lijst)} publicaties, {sum(d['paginas'] for d in lijst)} bladzijden, {sum(d['bytes'] for d in lijst) >> 20} MB; {sum(d.get('besloten', False) for d in lijst)} noemen zichzelf vertrouwelijk; weggelaten: {weg}")


if __name__ == "__main__":
    main()

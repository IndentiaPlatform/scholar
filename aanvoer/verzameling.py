"""De publicaties in het image: `catalogus.json.gz` met de gegevens, en per publicatie een PDF. Gemaakt door dataset/catalogus.py."""

import gzip
import json
import pathlib
import unicodedata


def plat(t):
    return "".join(c for c in unicodedata.normalize("NFD", t.lower()) if not unicodedata.combining(c))


class Verzameling:
    def __init__(self, map_):
        self.map = pathlib.Path(map_)
        pad = self.map / "catalogus.json.gz"
        c = json.loads(gzip.decompress(pad.read_bytes())) if pad.exists() else {"documenten": []}
        self.over = {k: w for k, w in c.items() if k != "documenten"}
        self.per = {d["id"]: d for d in c["documenten"]}
        self._zoek = {i: plat(" ".join([d["titel"], *d.get("auteurs", []), d.get("nummer") or "", *d.get("trefwoorden", []), "vertrouwelijk" if d.get("besloten") else "", i])) for i, d in self.per.items()}

    def pdf(self, nummer):
        return self.map / "pdf" / self.per[nummer]["vak"] / f"{nummer}.pdf"

    def kies(self, f, staat_van):
        """De nummers die bij een keuze horen, nieuwste publicatie eerst. Lege velden tellen niet mee."""
        woorden = plat(str(f.get("q") or "")).split()
        van, tot = int(f.get("van") or 0), int(f.get("tot") or 9999)
        return [
            i for i, d in self.per.items()
            if (not f.get("instituut") or d["instituut"] == f["instituut"]) and (not f.get("soort") or d["soort"] == f["soort"]) and van <= d["jaar"] <= tot
            and (not f.get("staat") or staat_van(i) == f["staat"]) and all(w in self._zoek[i] for w in woorden)
        ]

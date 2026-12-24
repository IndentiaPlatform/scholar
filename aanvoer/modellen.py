"""Haalt bij het bouwen van het image de modellen van modellen.txt op en controleert elk bestand.

    python modellen.py modellen.txt <map> <adres van Hugging Face of een spiegel>
"""

import hashlib
import pathlib
import sys
import urllib.request


def haal(lijst, map_, spiegel):
    for r in pathlib.Path(lijst).read_text().splitlines():
        if not r or r.startswith("#"):
            continue
        som, plaats, bron = r.split()
        doel = pathlib.Path(map_, plaats)
        doel.parent.mkdir(parents=True, exist_ok=True)
        h = hashlib.sha256()
        with urllib.request.urlopen(f"{spiegel.rstrip('/')}/{bron}", timeout=120) as a, doel.open("wb") as uit:
            while stuk := a.read(1 << 20):
                h.update(stuk)
                uit.write(stuk)
        if h.hexdigest() != som:
            sys.exit(f"{plaats}: controlegetal klopt niet ({h.hexdigest()})")
        print(f"{plaats}: {doel.stat().st_size} bytes")


if __name__ == "__main__":
    haal(*sys.argv[1:4])

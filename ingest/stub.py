"""Zet echte documenten uit een Scholar op een Pulsar-topic, in de vorm van `silver-ready`. Alleen voor een proef.

    stub.py [--aantal 40] [--vraag waterstof] [--rechten rid:513]   documenten plaatsen
    stub.py --weg tno-1032279                                       een document weer intrekken

Wat er later aan een document verandert, gaat zonder de tekst over het topic voor wijzigingen (PULSAR_TOPIC_WIJZIGINGEN):

    stub.py --dicht tno-1032279                                     alleen nog voor een groep
    stub.py --open tno-1032279 besloten-proef                       voor iedereen
    stub.py --titel tno-1032279 "Een andere titel"                  een andere titel

De documenten komen van scholar.indentia.ai: de open API, zonder account. Alleen wat zelf CC BY of CC0 zegt, gaat mee.
Er gaat ook een verzonnen document mee dat niet voor iedereen is. Scholar hoort dat te weigeren.
"""

import argparse
import datetime
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

VRIJ = re.compile(r"^CC(?: BY(?: \d\.\d)?|0(?: 1\.0)?| 0(?: 1\.0)?)$")
BLADZIJDE = re.compile(r"^<!-- .*? -->\n?", re.M)


def nu():
    return datetime.datetime.now(datetime.UTC).isoformat()


def haal(bron, pad):
    v = urllib.request.Request(f"{bron}/api/v1{pad}", headers={"User-Agent": "scholar-stub/1.0"})
    with urllib.request.urlopen(v, timeout=60) as r:
        return r.read()


def zoek(bron, vraag):
    """De nummers van publicaties waarvan de tekst er te lezen is, in de volgorde van de zoekmachine."""
    pagina = 1
    while True:
        d = json.loads(haal(bron, "/zoeken?" + urllib.parse.urlencode({"q": vraag, "per": 100, "pagina": pagina})))
        if not d["treffers"]:
            break
        yield from (t["werk"]["id"] for t in d["treffers"] if t["werk"].get("vrij"))
        if pagina * d["perPagina"] >= d["totaal"]:
            break
        pagina += 1
        time.sleep(0.1)


def bericht(werk, document, markdown, rechten, op):
    """Een publicatie als bericht. De bladzijdenummers gaan eruit, want een echt bericht heeft ze ook niet."""
    tekst = re.sub(r"\n{3,}", "\n\n", BLADZIJDE.sub("", markdown)).strip() + "\n"
    extra = {
        "Auteurs": "; ".join(werk.get("auteurs", [])), "Publicatiedatum": werk.get("datum"), "Samenvatting": werk.get("samenvatting"),
        "Documentsoort": werk.get("soort"), "Rapportnummer": werk.get("nummer"), "Uitgever": werk.get("bron") or werk.get("instituut"),
        "Licentie": document["licentie"], "Trefwoorden": "; ".join(werk.get("trefwoorden", [])),
    }
    return {
        "doc_id": f"scholar:{werk['id']}",
        "_source": {
            "title": werk["titel"], "url": werk["url"], "filename": f"{werk['id']}.pdf", "fileextension": "pdf", "content_type": "application/pdf",
            "item_type": "file", "source_system": "scholar", "collection": werk.get("instituut"), "body": tekst, "content_hash": document["pdf"]["sha256"],
            "raw_metadata": {k: w for k, w in extra.items() if w}, "raw_fetched_at": op, "extracted_at": op, "_allow_access_control": rechten, "acl_inherits": False,
        },
        "body_chunks": [],
        "pulsar_metadata": {"source": "scholar", "change_type": "upsert", "correlation_id": f"stub-{werk['id']}", "silver_row_at": op},
    }


def besloten(op):
    """Verzonnen, en alleen voor een groep. Duikt dit in Scholar op, dan werkt de controle op rechten niet."""
    return {
        "doc_id": "scholar:besloten-proef",
        "_source": {
            "title": "Besloten proefdocument", "filename": "besloten-proef.docx", "source_system": "scholar", "_allow_access_control": ["rid:1201"], "acl_inherits": False,
            "body": "# Besloten proefdocument\n\nDit verzonnen document is alleen voor groep 1201. U hoort het in Scholar niet te vinden.\n",
        },
        "body_chunks": [],
        "pulsar_metadata": {"source": "scholar", "change_type": "upsert", "silver_row_at": op},
    }


def grafsteen(nummer, op):
    return {"doc_id": f"scholar:{nummer}", "_tombstone": True, "pulsar_metadata": {"source": "scholar", "change_type": "delete", "silver_row_at": op}}


def wijziging(nummer, op, **velden):
    return {"doc_id": f"scholar:{nummer}", **velden, "target_index": "stub", "pulsar_metadata": {"source": "scholar", "change_type": "update", "silver_row_at": op}}


def rechten(nummer, lijst, op):
    """Alleen de rechten: zo'n bericht noemt de titel en de tekst niet."""
    return wijziging(nummer, op, _acl_update=True, acl_fields={"_allow_access_control": lijst, "acl_inherits": False}, acl_json={})


def wijzigingen(a):
    for n in a.dicht or []:
        yield rechten(n, ["rid:1201"], nu())
    for n in a.open or []:
        yield rechten(n, a.rechten, nu())
    for n, titel in a.titel or []:
        yield wijziging(n, nu(), _metadata_update=True, metadata_fields={"title": titel})


def berichten(a):
    """Een voor een, zodat er nooit meer dan een document in het geheugen staat."""
    if a.weg:
        for n in a.weg:
            yield grafsteen(n, nu())
        return
    if a.dicht or a.open or a.titel:
        yield from wijzigingen(a)
        return
    klaar, overgeslagen = 0, 0
    for n in zoek(a.bron, a.vraag):
        if klaar >= a.aantal:
            break
        q = urllib.parse.quote(n)
        document = json.loads(haal(a.bron, f"/documenten/{q}"))
        # Te lezen is niet hetzelfde als vrij: alleen wat het document zelf over de licentie zegt, telt.
        if not VRIJ.match(document.get("licentie") or ""):
            overgeslagen += 1
            time.sleep(0.05)
            continue
        werk = json.loads(haal(a.bron, f"/werken/{q}"))["werk"]
        yield bericht(werk, document, haal(a.bron, f"/documenten/{q}.md").decode(), a.rechten, nu())
        klaar += 1
        time.sleep(0.1)
    print(f"{klaar} vrije publicaties bij {a.bron}; {overgeslagen} overgeslagen zonder CC BY of CC0", flush=True)
    if not a.zonder_besloten:
        yield besloten(nu())


def main():
    p = argparse.ArgumentParser(description="Zet documenten uit een Scholar als silver-ready op een Pulsar-topic.")
    p.add_argument("--bron", default=os.environ.get("STUB_BRON", "https://scholar.indentia.ai"))
    p.add_argument("--aantal", type=int, default=40)
    p.add_argument("--vraag", default="", help="alleen publicaties die hierop gevonden worden")
    p.add_argument("--rechten", nargs="+", default=["rid:513"])
    p.add_argument("--zonder-besloten", action="store_true")
    p.add_argument("--weg", nargs="+", metavar="NUMMER", help="stuur voor deze publicaties een grafsteen")
    p.add_argument("--dicht", nargs="+", metavar="NUMMER", help="deze publicaties zijn alleen nog voor een groep")
    p.add_argument("--open", nargs="+", metavar="NUMMER", help="deze publicaties zijn weer voor iedereen")
    p.add_argument("--titel", nargs=2, action="append", metavar=("NUMMER", "TITEL"), help="deze publicatie krijgt een andere titel")
    a = p.parse_args()

    import pulsar

    client = pulsar.Client(os.environ["PULSAR_URL"], operation_timeout_seconds=30, logger=pulsar.ConsoleLogger(pulsar.LoggerLevel.Error))
    try:
        topic = os.environ["PULSAR_TOPIC_WIJZIGINGEN" if (a.dicht or a.open or a.titel) and not a.weg else "PULSAR_TOPIC"]
        zender = client.create_producer(topic, compression_type=pulsar.CompressionType.LZ4, max_pending_messages=10)
        n = 0
        for b in berichten(a):
            zender.send(json.dumps(b, ensure_ascii=False).encode(), partition_key=b["doc_id"])
            n += 1
            print(f"  {b['doc_id']}{'  (grafsteen)' if b.get('_tombstone') else '  (rechten)' if b.get('_acl_update') else '  (metadata)' if b.get('_metadata_update') else ''}", flush=True)
        print(f"{n} berichten op {topic}", flush=True)
    finally:
        client.close()
    return 0 if n else 1


if __name__ == "__main__":
    sys.exit(main())

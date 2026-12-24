"""Een publicatie als bericht in de vorm van `silver-ready` (docs/ingest.md), en een grafsteen om haar weer in te trekken."""

import datetime
import re

BLADZIJDE = re.compile(r"^<!-- pagina \d+ -->\n?", re.M)


def nu():
    return datetime.datetime.now(datetime.UTC).isoformat()


def bericht(werk, markdown, rechten, op, bladzijden=True):
    """`markdown` heeft boven elke bladzijde een regel met haar nummer. Scholar verwijst daarmee naar de bladzijde; in de
    berichten van andere pipelines staan die regels niet, dus ze kunnen er ook uit."""
    tekst = markdown if bladzijden else re.sub(r"\n{3,}", "\n\n", BLADZIJDE.sub("", markdown)).strip() + "\n"
    extra = {
        "Auteurs": "; ".join(werk.get("auteurs", [])), "Publicatiedatum": werk.get("datum"), "Samenvatting": werk.get("samenvatting"),
        "Documentsoort": werk.get("soort"), "Rapportnummer": werk.get("nummer"), "Uitgever": werk.get("bron") or werk.get("instituut"),
        "Licentie": werk.get("licentie"), "Trefwoorden": "; ".join(werk.get("trefwoorden", [])),
        "Markering": "Het rapport noemt zichzelf vertrouwelijk of beperkt verspreidbaar" if werk.get("besloten") else None,
    }
    return {
        "doc_id": f"scholar:{werk['id']}",
        "_source": {
            "title": werk["titel"], "url": werk["url"], "filename": f"{werk['id']}.pdf", "fileextension": "pdf", "content_type": "application/pdf",
            "item_type": "file", "source_system": "scholar", "collection": werk.get("instituut"), "body": tekst, "content_hash": werk["sha256"],
            "raw_metadata": {k: w for k, w in extra.items() if w}, "raw_fetched_at": op, "extracted_at": op, "_allow_access_control": rechten, "acl_inherits": False,
        },
        "body_chunks": [],
        "pulsar_metadata": {"source": "scholar", "change_type": "upsert", "correlation_id": f"aanvoer-{werk['id']}", "silver_row_at": op},
    }


def grafsteen(nummer, op):
    return {"doc_id": f"scholar:{nummer}", "_tombstone": True, "pulsar_metadata": {"source": "scholar", "change_type": "delete", "correlation_id": f"aanvoer-{nummer}", "silver_row_at": op}}

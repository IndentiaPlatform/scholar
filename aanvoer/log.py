"""Een regel JSON zoals de rest van Scholar (ADR-030). Nooit iets uit een document; het nummer van een publicatie mag."""

import datetime
import json
import os


def meld(niveau, tekst, **velden):
    nu = datetime.datetime.now(datetime.UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    regel = {"timestamp": nu, "level": niveau, "service": "scholar-aanvoer", "tenant_id": os.environ.get("TENANT", "demo"), "message": tekst, **velden}
    print(json.dumps({k: w for k, w in regel.items() if w is not None}, ensure_ascii=False), flush=True)

"""De verbinding met Pulsar: een zender op een topic. Dezelfde instellingen als ingest/ophalen.py."""

import json
import pathlib
import time

from log import meld
from werk import Mislukt


def instelling(env):
    v = lambda n: (env.get(n) or "").strip()  # noqa: E731
    if not v("PULSAR_URL").startswith(("pulsar://", "pulsar+ssl://")):
        raise ValueError("PULSAR_URL begint met pulsar:// of pulsar+ssl://")
    if "://" not in v("PULSAR_TOPIC"):
        raise ValueError("PULSAR_TOPIC is de volledige naam, zoals persistent://public/default/silver-ready")
    if bool(v("PULSAR_TLS_CERT")) != bool(v("PULSAR_TLS_KEY")):
        raise ValueError("PULSAR_TLS_CERT en PULSAR_TLS_KEY horen bij elkaar")
    if v("PULSAR_TLS_CERT") and v("PULSAR_TOKEN_FILE"):
        raise ValueError("Kies een token of een certificaat, niet allebei")
    return {"url": v("PULSAR_URL"), "topic": v("PULSAR_TOPIC"), "token": v("PULSAR_TOKEN_FILE"), "ca": v("PULSAR_CA_FILE"), "cert": v("PULSAR_TLS_CERT"), "sleutel": v("PULSAR_TLS_KEY")}


class Bus:
    """Alleen de draad `verzender` gebruikt de zender; de webapp leest hooguit `stand`."""

    def __init__(self, c, pulsar):
        self.c, self.pulsar, self.client, self.zender, self.pauze, self.weer = c, pulsar, None, None, 2, 0.0
        self.stand = {"staat": "zoekt", "url": c["url"], "topic": c["topic"]}

    def verbind(self):
        if self.zender:
            return
        p, c = self.pulsar, self.c
        toegang = None
        if c["token"]:
            # Bij elke verbinding opnieuw gelezen, zodat een vernieuwd token vanzelf geldt.
            toegang = p.AuthenticationToken(lambda: pathlib.Path(c["token"]).read_text().strip())
        elif c["cert"]:
            toegang = p.AuthenticationTLS(c["cert"], c["sleutel"])
        extra = {"tls_trust_certs_file_path": c["ca"]} if c["ca"] else {}
        if c["url"].startswith("pulsar+ssl://"):
            extra["tls_validate_hostname"] = True
        self.client = p.Client(c["url"], authentication=toegang, operation_timeout_seconds=15, logger=p.ConsoleLogger(p.LoggerLevel.Error), **extra)
        self.zender = self.client.create_producer(c["topic"], compression_type=p.CompressionType.LZ4, max_pending_messages=10, send_timeout_millis=30_000)
        self.pauze, self.stand = 2, {**self.stand, "staat": "verbonden", "melding": None}
        meld("info", "verbonden met Pulsar", event="aanvoer_verbonden", topic=c["topic"])

    def stuur(self, b):
        self.verbind()
        try:
            return str(self.zender.send(json.dumps(b, ensure_ascii=False).encode(), partition_key=b["doc_id"]))
        except self.pulsar.MessageTooBig:
            raise Mislukt("De tekst is groter dan dit topic per bericht toelaat (maxMessageSize van de broker).") from None

    def kijk(self):
        """Als er niets te versturen is: weet de webapp of Pulsar er is?"""
        if time.monotonic() < self.weer:
            return
        self.weer = time.monotonic() + 15
        try:
            self.verbind()
            if not self.zender.is_connected():
                raise ConnectionError("de verbinding viel weg")
        except Exception as e:  # noqa: BLE001 - elke fout van de client betekent: straks opnieuw
            self.stuk(e)

    def stuk(self, e):
        if self.stand["staat"] != "weg":
            meld("error", "geen verbinding met Pulsar", event="aanvoer_verbinding", **{"error.type": type(e).__name__, "error.message": str(e)[:300]})
        self.stand = {**self.stand, "staat": "weg", "melding": f"{type(e).__name__}: {str(e)[:200]}"}
        self.sluit()
        self.pauze = min(self.pauze * 2, 60)

    def sluit(self):
        client, self.client, self.zender = self.client, None, None
        if client:
            try:
                client.close()
            except Exception:  # noqa: BLE001 - al gesloten of nooit verbonden
                pass

"""Haalt berichten van een Pulsar-topic en geeft ze een voor een aan Scholar in dezelfde pod (server/ingest.ts, docs/ingest.md).

Dit proces kijkt niet in de berichten en bewaart niets. Een bericht verdwijnt pas uit de wachtrij als Scholar het document
op schijf heeft. Is Scholar er even niet, dan wacht het bericht hier; de volgorde blijft zo ook heel.
"""

import datetime
import json
import os
import pathlib
import signal
import sys
import threading
import time
import urllib.error
import urllib.request

LEEFT = pathlib.Path(os.environ.get("INGEST_LEEFT", "/tmp/leeft"))
POGINGEN = 10
# Alleen naar de eigen pod, dus nooit via een proxy uit de omgeving.
_open = urllib.request.build_opener(urllib.request.ProxyHandler({})).open
klaar = threading.Event()


def meld(niveau, bericht, **velden):
    """Een regel JSON zoals de rest van Scholar (ADR-030). Nooit iets uit een document."""
    nu = datetime.datetime.now(datetime.UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    regel = {"timestamp": nu, "level": niveau, "service": "scholar-ingest", "tenant_id": os.environ.get("TENANT", "demo"), "message": bericht, **velden}
    print(json.dumps({k: w for k, w in regel.items() if w is not None}, ensure_ascii=False), flush=True)


def instelling(env):
    """Leest de omgeving. Wat niet klopt, stopt het proces bij de start en niet pas bij het eerste bericht."""
    v = lambda n: (env.get(n) or "").strip()  # noqa: E731
    topics = [t.strip() for t in v("PULSAR_TOPICS").split(",") if t.strip()]
    if not v("PULSAR_URL").startswith(("pulsar://", "pulsar+ssl://")):
        raise ValueError("PULSAR_URL begint met pulsar:// of pulsar+ssl://")
    if not topics:
        raise ValueError("PULSAR_TOPICS noemt minstens een topic")
    if bool(v("PULSAR_TLS_CERT")) != bool(v("PULSAR_TLS_KEY")):
        raise ValueError("PULSAR_TLS_CERT en PULSAR_TLS_KEY horen bij elkaar")
    if v("PULSAR_TLS_CERT") and v("PULSAR_TOKEN_FILE"):
        raise ValueError("Kies een token of een certificaat, niet allebei")
    return {
        "url": v("PULSAR_URL"), "topics": topics, "naam": v("PULSAR_SUBSCRIPTION") or "scholar", "token": v("PULSAR_TOKEN_FILE"),
        "ca": v("PULSAR_CA_FILE"), "cert": v("PULSAR_TLS_CERT"), "sleutel": v("PULSAR_TLS_KEY"), "scholar": v("SCHOLAR_INGEST_URL") or "http://127.0.0.1:4495",
    }


def post(url, inhoud, koppen=None, seconden=120):
    """Geeft de status en het antwoord. Een fout van de server is ook een antwoord; geen verbinding is status 0."""
    v = urllib.request.Request(url, data=inhoud, method="POST", headers={"content-type": "application/json", **(koppen or {})})
    try:
        with _open(v, timeout=seconden) as r:
            return r.status, r.read(10_000)
    except urllib.error.HTTPError as e:
        with e:
            return e.code, e.read(10_000)
    except (OSError, ValueError):
        return 0, b""


def stand(c, verbonden):
    post(c["scholar"] + "/stand", json.dumps({"verbonden": verbonden}).encode(), seconden=5)


def leef():
    LEEFT.touch()


def lever(c, bericht, wacht=None):
    """Biedt een bericht aan tot Scholar het heeft. Onwaar als het proces moet stoppen: het bericht blijft dan in de wachtrij."""
    wacht = wacht or klaar.wait
    op = datetime.datetime.fromtimestamp(bericht.publish_timestamp() / 1000, datetime.UTC).isoformat()
    fout, pauze = 0, 1
    while not klaar.is_set():
        leef()
        status, _ = post(c["scholar"] + "/bericht", bericht.data(), {"x-gepubliceerd": op})
        if 200 <= status < 300:
            return True
        # Onbereikbaar of 503 gaat over: Scholar start op, of de schijf of objectopslag werkt even niet.
        if status not in (0, 503):
            fout += 1
            if fout >= POGINGEN:
                # Een bericht waar Scholar steeds op stukloopt, mag de rest niet voor altijd ophouden.
                meld("error", "bericht overgeslagen: Scholar kan het niet verwerken", event="ingest_overgeslagen", status=status, message_id=str(bericht.message_id()))
                return True
        if pauze == 8:
            meld("warning", "Scholar neemt het bericht nog niet aan", event="ingest_wacht", status=status)
        wacht(pauze)
        pauze = min(pauze * 2, 30)
    return False


def verbind(c, pulsar):
    """Een failover-abonnement vanaf het begin: een nieuwe Scholar leest alles wat er nog ligt, en een tweede pod wacht op zijn beurt."""
    toegang = None
    if c["token"]:
        # Bij elke verbinding opnieuw gelezen, zodat een vernieuwd token vanzelf geldt.
        toegang = pulsar.AuthenticationToken(lambda: pathlib.Path(c["token"]).read_text().strip())
    elif c["cert"]:
        toegang = pulsar.AuthenticationTLS(c["cert"], c["sleutel"])
    extra = {"tls_trust_certs_file_path": c["ca"]} if c["ca"] else {}
    if c["url"].startswith("pulsar+ssl://"):
        extra["tls_validate_hostname"] = True
    client = pulsar.Client(c["url"], authentication=toegang, operation_timeout_seconds=30, logger=pulsar.ConsoleLogger(pulsar.LoggerLevel.Error), **extra)
    try:
        # Weinig vooruit ophalen: een bericht kan megabytes groot zijn.
        return client, [client.subscribe(t, c["naam"], consumer_type=pulsar.ConsumerType.Failover, initial_position=pulsar.InitialPosition.Earliest, receiver_queue_size=20) for t in c["topics"]]
    except Exception:
        client.close()
        raise


class Rij:
    """De berichten van alle topics in de volgorde waarin ze verstuurd zijn.

    Een wijziging van rechten of metadata staat op een ander topic dan het document. Bij een achterstand zou zo'n klein bericht het
    document inhalen, en dan heeft Scholar nog niets om te wijzigen. Daarom ligt van elk topic het voorste bericht klaar, en gaat het
    oudste eerst. Op een topic dat leeg bleek, wachten we niet opnieuw.
    """

    def __init__(self, consumers, pulsar, geduld=1000):
        self.consumers, self.pulsar, self.geduld = consumers, pulsar, geduld
        self.voor, self.leeg = {}, set()

    def volgende(self):
        """Geeft (consumer, bericht), of niets als alle topics leeg zijn."""
        for i, consumer in enumerate(self.consumers):
            if i in self.voor:
                continue
            try:
                self.voor[i] = consumer.receive(timeout_millis=1 if i in self.leeg else self.geduld)
                self.leeg.discard(i)
            except self.pulsar.Timeout:
                self.leeg.add(i)
        if not self.voor:
            return None
        i = min(self.voor, key=lambda n: self.voor[n].publish_timestamp())
        return self.consumers[i], self.voor.pop(i)


def lees(c, consumers, pulsar):
    gemeld, rij = 0.0, Rij(consumers, pulsar)
    while not klaar.is_set():
        leef()
        if time.monotonic() - gemeld > 30:
            stand(c, all(x.is_connected() for x in consumers))
            gemeld = time.monotonic()
        paar = rij.volgende()
        if not paar:
            klaar.wait(0.5)
        elif lever(c, paar[1]):
            paar[0].acknowledge(paar[1])


def main():
    import pulsar

    try:
        c = instelling(os.environ)
    except ValueError as e:
        meld("critical", str(e), event="ingest_instelling")
        return 2
    for s in (signal.SIGTERM, signal.SIGINT):
        signal.signal(s, lambda *_: klaar.set())
    pauze = 2
    while not klaar.is_set():
        leef()
        client = None
        try:
            client, consumers = verbind(c, pulsar)
            meld("info", "geabonneerd", event="ingest_verbonden", topics=c["topics"], subscription=c["naam"])
            pauze = 2
            lees(c, consumers, pulsar)
        except Exception as e:  # noqa: BLE001 - elke fout van de client betekent: opnieuw verbinden
            meld("error", "geen verbinding met Pulsar", event="ingest_verbinding", **{"error.type": type(e).__name__, "error.message": str(e)[:300]})
            stand(c, False)
            klaar.wait(pauze)
            pauze = min(pauze * 2, 60)
        finally:
            if client:
                try:
                    client.close()
                except Exception:  # noqa: BLE001 - al gesloten of nooit verbonden
                    pass
    meld("info", "stopt", event="stop")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""De webapp Aanvoer: kies publicaties uit de verzameling in dit image, laat Docling ze omzetten en zet ze als `silver-ready` op
een Pulsar-topic. Alleen de standaardbibliotheek, Docling en de Pulsar-client. Zie docs/aanvoer.md."""

import base64
import http.server
import json
import mimetypes
import os
import pathlib
import re
import signal
import sys
import threading
import urllib.parse

import bericht
import bus as busmodule
from log import meld
from verzameling import Verzameling
from werk import GEEN, VERSTUURD, Werklijst

HIER = pathlib.Path(__file__).resolve().parent
PER = 50
CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"


def instelling(env):
    v = lambda n, w="": (env.get(n) or "").strip() or w  # noqa: E731

    def getal(n, w, laag, hoog):
        x = int(v(n, str(w)))
        if not laag <= x <= hoog:
            raise ValueError(f"{n} ligt tussen {laag} en {hoog}")
        return x

    adres = v("AANVOER_ADRES", "http://localhost:8483")
    u = urllib.parse.urlsplit(adres)
    if u.scheme not in ("http", "https") or not u.netloc:
        raise ValueError("AANVOER_ADRES is het adres in de browser, zoals https://aanvoer.voorbeeld.nl")
    rechten = [r.strip() for r in v("AANVOER_RECHTEN", "rid:513").split(",") if r.strip()]
    return {
        "bind": v("BIND", "0.0.0.0"), "poort": getal("PORT", 3000, 1, 65535), "host": u.netloc.lower(), "rol": v("AANVOER_ROL"), "data": v("AANVOER_DATA", "/data"), "dataset": v("AANVOER_DATASET", "/dataset"),
        "rechten": rechten, "bladzijden": v("AANVOER_BLADZIJDEN", "1") == "1", "omzetters": getal("AANVOER_OMZETTERS", 1, 1, 32),
        "seconden": getal("AANVOER_SECONDEN", 90, 5, 3600), "geheugen": getal("AANVOER_GEHEUGEN", 4000, 500, 1_000_000),
    }


class Weiger(Exception):
    def __init__(self, status, tekst):
        super().__init__(tekst)
        self.status = status


def rollen(kop):
    """De rollen in het token. oauth2-proxy zit in dezelfde pod, haalde het token zelf op en is de enige die hier bij kan; daarom
    rekent dit de handtekening niet nog eens na."""
    try:
        deel = kop.removeprefix("Bearer ").split(".")[1]
        r = json.loads(base64.urlsafe_b64decode(deel + "=" * (-len(deel) % 4))).get("roles")
        return r if isinstance(r, list) else []
    except (IndexError, ValueError):
        return []


def dienst(c, werk, bus, web):
    v = werk.v

    def regel(i):
        d, r = v.per[i], werk.rij(i)
        nu = werk.nu.get(i)
        return {**{k: d.get(k) for k in ("id", "titel", "auteurs", "instituut", "jaar", "soort", "nummer", "paginas", "bytes", "licentie", "besloten") if d.get(k) is not None}, **r, **({"gedaan": nu["gedaan"]} if nu else {})}

    def stand(_):
        return {**werk.stand(), "pulsar": bus.stand, "verzameling": {**v.over, "documenten": len(v.per), "paginas": sum(d["paginas"] for d in v.per.values()), "besloten": sum(d.get("besloten", False) for d in v.per.values())}, "rechten": c["rechten"], "omzetters": c["omzetters"]}

    def keuze(x):
        if not isinstance(x, dict) or any(not isinstance(w, str | int) for w in x.values()):
            raise Weiger(400, "Deze keuze klopt niet.")
        try:
            return v.kies(x, werk.staat)
        except ValueError:
            raise Weiger(400, "Een jaartal is een getal.") from None

    def documenten(q):
        f = {k: q[k] for k in ("q", "instituut", "soort", "van", "tot", "staat") if q.get(k)}
        l = keuze(f)
        l.sort(key=lambda i: (-v.per[i]["jaar"], v.per[i]["titel"].lower()))

        def tel(veld, waarde):
            uit = {}
            for i in keuze({k: w for k, w in f.items() if k != veld}):
                uit[waarde(i)] = uit.get(waarde(i), 0) + 1
            return dict(sorted(uit.items(), key=lambda p: -p[1]))

        p = q.get("pagina", "1")
        pagina = max(1, int(p)) if p.isdecimal() else 1
        return {
            "totaal": len(l), "per": PER, "documenten": [regel(i) for i in l[(pagina - 1) * PER : pagina * PER]], "paginas": sum(v.per[i]["paginas"] for i in l),
            "teVersturen": sum(werk.staat(i) not in ("wacht", "bezig", "gereed", VERSTUURD) for i in l),
            "facetten": {"instituut": tel("instituut", lambda i: v.per[i]["instituut"]), "soort": tel("soort", lambda i: v.per[i]["soort"]), "staat": tel("staat", werk.staat)},
        }

    def document(q):
        i = q.get("id", "")
        if i not in v.per:
            raise Weiger(404, "Deze publicatie zit niet in de verzameling.")
        t = werk.tekst(i)
        d = {"document": {**v.per[i], **regel(i)}, "tekst": t}
        # Het voorbeeld heeft alle velden van het echte bericht; alleen de tekst is ingekort, want die staat er al naast.
        b = bericht.bericht(v.per[i], t or "", c["rechten"], bericht.nu(), c["bladzijden"])
        b["_source"]["body"] = b["_source"]["body"][:200] + ("…" if len(b["_source"]["body"]) > 200 else "")
        return {**d, "voorbeeld": b}

    def opdracht(x):
        doe, ids = x.get("doe"), x.get("ids")
        if doe not in ("versturen", "omzetten", "stoppen", "intrekken"):
            raise Weiger(400, "Deze opdracht bestaat niet.")
        if isinstance(ids, list):
            if any(i not in v.per for i in ids):
                raise Weiger(404, "Een van deze publicaties zit niet in de verzameling.")
            l = list(dict.fromkeys(ids))
        elif isinstance(x.get("keuze"), dict):
            l = sorted(keuze(x["keuze"]), key=lambda i: v.per[i]["paginas"])  # korte eerst: dan is er snel iets te zien
        else:
            raise Weiger(400, "Kies publicaties of een selectie.")
        n = werk.opdracht(doe, l, not isinstance(ids, list))
        meld("info", "opdracht", event="aanvoer_opdracht", doe=doe, gekozen=len(l), aantal=n)
        return {"aantal": n, "gekozen": len(l)}

    def pauze(x):
        if not isinstance(x.get("aan"), bool):
            raise Weiger(400, "Pauze is aan of uit.")
        werk.zet_pauze(x["aan"])
        return {"pauze": x["aan"]}

    lees, doe = {"/api/stand": stand, "/api/documenten": documenten, "/api/document": document}, {"/api/opdracht": opdracht, "/api/pauze": pauze}

    class Dienst(http.server.BaseHTTPRequestHandler):
        protocol_version, server_version, sys_version, timeout = "HTTP/1.1", "aanvoer", "", 60

        def log_message(self, *_):
            pass

        def geef(self, status, inhoud, soort="application/json; charset=utf-8", **koppen):
            b = inhoud if isinstance(inhoud, bytes) else json.dumps(inhoud, ensure_ascii=False).encode()
            self.send_response(status)
            for k, w in {"Content-Type": soort, "Content-Length": len(b), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Content-Security-Policy": CSP, **koppen}.items():
                self.send_header(k.replace("_", "-"), str(w))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(b)

        def mag(self):
            """Alleen onder het eigen adres: zo kan een andere website deze app niet via de browser van de gebruiker bedienen."""
            h = (self.headers.get("Host") or "").lower()
            if h != c["host"] and h.rsplit(":", 1)[0] not in ("localhost", "127.0.0.1", "[::1]"):
                raise Weiger(421, "Open de app op het adres uit AANVOER_ADRES.")
            if c["rol"] and c["rol"] not in rollen(self.headers.get("Authorization") or ""):
                raise Weiger(403, f"Uw account mist de rol {c['rol']}. Vraag de beheerder erom.")

        def verwerk(self, f):
            try:
                pad, _, vraag = self.path.partition("?")
                if pad == "/healthz":
                    return self.geef(200, {"ok": True})
                self.mag()
                return f(pad, {k: w[-1] for k, w in urllib.parse.parse_qs(vraag).items()})
            except Weiger as e:
                self.close_connection = True  # er kan nog een ongelezen inhoud op de lijn staan
                return self.geef(e.status, {"fout": str(e)})
            except (BrokenPipeError, ConnectionResetError, TimeoutError):
                self.close_connection = True
            except Exception as e:  # noqa: BLE001 - de webapp blijft staan
                self.close_connection = True
                meld("error", "antwoord mislukt", event="aanvoer_fout", **{"error.type": type(e).__name__, "error.message": str(e)[:300]})
                return self.geef(500, {"fout": "Er ging iets mis. Het log van de pod zegt wat."})

        def do_GET(self):
            def f(pad, q):
                if pad in lees:
                    return self.geef(200, lees[pad](q))
                if pad.startswith("/api/"):
                    raise Weiger(404, "Dit adres bestaat niet.")
                m = re.fullmatch(r"/(assets/[\w.-]+|favicon\.svg)", pad)
                p = web / (m[1] if m else "index.html")
                if not p.is_file():
                    raise Weiger(404, "Dit adres bestaat niet.")
                soort = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
                return self.geef(200, p.read_bytes(), f"{soort}; charset=utf-8" if soort.startswith("text/") else soort, **({"Cache_Control": "public, max-age=31536000, immutable"} if m and m[1].startswith("assets/") else {}))

            return self.verwerk(f)

        do_HEAD = do_GET

        def do_POST(self):
            def f(pad, _):
                herkomst, n = self.headers.get("Origin"), self.headers.get("Content-Length") or ""
                if herkomst and urllib.parse.urlsplit(herkomst).netloc.lower() != (self.headers.get("Host") or "").lower():
                    raise Weiger(403, "Deze opdracht komt van een andere website.")
                if pad not in doe:
                    raise Weiger(404, "Dit adres bestaat niet.")
                if (self.headers.get("Content-Type") or "").split(";")[0].strip() != "application/json":
                    raise Weiger(415, "Stuur JSON.")
                if not n.isdigit() or int(n) > 2_000_000:
                    raise Weiger(413, "Deze opdracht is te groot.")
                try:
                    x = json.loads(self.rfile.read(int(n)))
                except ValueError:
                    raise Weiger(400, "Dit is geen geldige JSON.") from None
                if not isinstance(x, dict):
                    raise Weiger(400, "Dit is geen opdracht.")
                return self.geef(200, doe[pad](x))

            return self.verwerk(f)

    class Server(http.server.ThreadingHTTPServer):
        daemon_threads, request_queue_size = True, 64

    return Server((c["bind"], c["poort"]), Dienst)


def main():
    import pulsar

    try:
        c, p = instelling(os.environ), busmodule.instelling(os.environ)
    except ValueError as e:
        meld("critical", str(e), event="aanvoer_instelling")
        return 2
    v = Verzameling(c["dataset"])
    if not v.per:
        meld("error", "geen verzameling gevonden: gebruik het image met de dataset, of koppel haar op AANVOER_DATASET", event="aanvoer_leeg")
    bus = busmodule.Bus(p, pulsar)
    werk = Werklijst(c["data"], v, c)
    server = dienst(c, werk, bus, HIER / "web")
    for s in (signal.SIGTERM, signal.SIGINT):
        signal.signal(s, lambda *_: threading.Thread(target=server.shutdown).start())
    werk.begin(bus, c["omzetters"])
    meld("info", "gereed", event="start", publicaties=len(v.per), omzetters=c["omzetters"], wachtend=sum(s != GEEN for s in werk.per.values()))
    server.serve_forever()
    meld("info", "stopt", event="stop")
    werk.stop()
    bus.sluit()
    return 0


if __name__ == "__main__":
    sys.exit(main())

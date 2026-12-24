"""Alleen de standaardbibliotheek: Docling en Pulsar zijn hier nagespeeld."""

import base64
import gzip
import http.client
import json
import pathlib
import sys
import tempfile
import threading
import time
import types
import unittest
from unittest import mock

HIER = pathlib.Path(__file__).resolve()
sys.path[:0] = [str(HIER.parents[1]), str(HIER.parents[1] / "dataset")]
import app
import bericht
import bus as busmodule
import bron
import catalogus
import werk as w
from verzameling import Verzameling

DOCS = [
    {"id": "tno-1", "titel": "Énergie op zee", "auteurs": ["Jansen, P."], "instituut": "TNO", "datum": "2024-05-01", "jaar": 2024, "soort": "rapport", "taal": "nl", "url": "https://voorbeeld.nl/1", "bron": "TNO", "nummer": "R1", "licentie": "CC BY 4.0", "trefwoorden": ["wind"], "paginas": 25, "bytes": 5, "sha256": "aa", "vak": "0"},
    {"id": "nlr-2", "titel": "Laminates", "instituut": "NLR", "datum": "2023", "jaar": 2023, "soort": "artikel", "taal": "en", "url": "https://voorbeeld.nl/2", "paginas": 3, "bytes": 5, "sha256": "bb", "vak": "0"},
    {"id": "marin-3", "titel": "Ships", "instituut": "MARIN", "datum": "2003", "jaar": 2003, "soort": "vakblad", "taal": "en", "url": "https://voorbeeld.nl/3", "paginas": 1, "bytes": 5, "sha256": "cc", "vak": "0"},
]
C = {"rechten": ["rid:513"], "bladzijden": True, "omzetters": 1, "seconden": 5, "geheugen": 4000}


class Docling:
    """Speelt omzetten.py na. `stuk_bij` zijn bladzijden waar Docling op vastloopt; na `grens` stukken wacht het op `poort`."""

    def __init__(self, stuk_bij=(), grens=None):
        self.stuk_bij, self.gevraagd, self.gestopt, self.grens, self.poort = set(stuk_bij), [], 0, grens, threading.Event()
        self.poort.set()

    def vraag(self, o, _):
        nummer = pathlib.Path(o["pdf"]).stem
        if o["doe"] == "begin":
            return {"paginas": next(d["paginas"] for d in DOCS if d["id"] == nummer), "ocr": False, "docling": {"docling": "2"}, "mb": 1}
        self.poort.wait(5)
        if o["doe"] == "kaal":
            return {"bladen": [f"kaal {o['van']}"], "mb": 1}
        self.gevraagd.append((o["van"], o["tot"]))
        if len(self.gevraagd) == self.grens:
            self.poort.clear()
        if self.stuk_bij & set(range(o["van"], o["tot"] + 1)):
            raise w.Vastgelopen("duurt te lang")
        return {"bladen": [f"tekst {p}" for p in range(o["van"], o["tot"] + 1)], "mb": 1}

    def stop(self):
        self.gestopt += 1


class Bus:
    pauze = 0.01

    def __init__(self, fouten=()):
        self.fouten, self.berichten, self.stand = list(fouten), [], {"staat": "verbonden"}

    def stuur(self, b):
        if self.fouten:
            raise self.fouten.pop(0)
        self.berichten.append(b)
        return f"(1,{len(self.berichten)},-1,-1)"

    def stuk(self, e):
        self.stand = {"staat": "weg", "melding": str(e)}

    def kijk(self):
        pass


class Basis(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.map = pathlib.Path(t.name)
        (self.map / "set").mkdir()
        (self.map / "set/catalogus.json.gz").write_bytes(gzip.compress(json.dumps({"datum": "2026-12-24", "documenten": DOCS}).encode()))
        self.v = Verzameling(self.map / "set")

    def lijst(self, docling, bus, begin=True):
        l = w.Werklijst(self.map / "data", self.v, C)
        l.wacht = lambda *_: l.klaar.wait(0.01)
        if begin:
            l.draden = [threading.Thread(target=l.omzetter, args=(docling,), daemon=True), threading.Thread(target=l.verzender, args=(bus,), daemon=True)]
            for d in l.draden:
                d.start()
        self.addCleanup(l.stop, 5)
        return l

    def tot(self, f):
        eind = time.monotonic() + 5
        while not f():
            self.assertLess(time.monotonic(), eind, "duurt te lang")
            time.sleep(0.01)


class TestWerklijst(Basis):
    def test_omzetten_en_versturen(self):
        d, b = Docling(), Bus()
        l = self.lijst(d, b)
        self.assertEqual(l.opdracht("versturen", ["tno-1"], False), 1)
        self.tot(lambda: l.staat("tno-1") == w.VERSTUURD)
        self.assertEqual(d.gevraagd, [(1, 10), (11, 20), (21, 25)])
        s = b.berichten[0]
        self.assertEqual((s["doc_id"], s["_source"]["_allow_access_control"], s["_source"]["content_hash"]), ("scholar:tno-1", ["rid:513"], "aa"))
        self.assertTrue(s["_source"]["body"].startswith("<!-- pagina 1 -->\n\ntekst 1\n\n<!-- pagina 2 -->"))
        self.assertIn("<!-- pagina 25 -->\n\ntekst 25\n", s["_source"]["body"])
        self.assertEqual(s["_source"]["raw_metadata"], {"Auteurs": "Jansen, P.", "Publicatiedatum": "2024-05-01", "Documentsoort": "rapport", "Rapportnummer": "R1", "Uitgever": "TNO", "Licentie": "CC BY 4.0", "Trefwoorden": "wind"})
        r = l.rij("tno-1")
        self.assertEqual((r["bericht"], r["omzetting"]["kaal"], r["verstuurd"]), ("(1,1,-1,-1)", [], s["pulsar_metadata"]["silver_row_at"]))
        # Nog eens versturen kost Docling niets, en een hele keuze laat verstuurde rapporten met rust.
        self.assertEqual(l.opdracht("versturen", ["tno-1"], True), 0)
        l.opdracht("versturen", ["tno-1"], False)
        self.tot(lambda: len(b.berichten) == 2)
        self.assertEqual(len(d.gevraagd), 3)
        self.assertGreater(b.berichten[1]["pulsar_metadata"]["silver_row_at"], s["pulsar_metadata"]["silver_row_at"])

    def test_een_lastige_bladzijde_houdt_alleen_zichzelf_op(self):
        d, b = Docling({12}), Bus()
        l = self.lijst(d, b)
        l.opdracht("versturen", ["tno-1"], False)
        self.tot(lambda: l.staat("tno-1") == w.VERSTUURD)
        tekst = l.tekst("tno-1")
        self.assertIn("<!-- pagina 12 -->\n\nkaal 12\n", tekst)
        self.assertEqual([tekst.count(f"tekst {p}\n") for p in (11, 13, 20)], [1, 1, 1])
        self.assertEqual(l.rij("tno-1")["omzetting"]["kaal"], [12])

    def test_na_een_herstart_gaat_het_verder_waar_het_was(self):
        d, b = Docling(grens=1), Bus()
        l = self.lijst(d, b)
        l.opdracht("versturen", ["tno-1", "nlr-2"], False)
        self.tot(lambda: list((self.map / "data/stukken/tno-1").glob("*.json")))
        l.klaar.set()
        d.poort.set()
        l.stop(5)
        klaar = len(list((self.map / "data/stukken/tno-1").glob("*.json")))
        d2, b2 = Docling(), Bus()
        l2 = self.lijst(d2, b2)
        self.tot(lambda: l2.staat("nlr-2") == w.VERSTUURD)
        self.assertEqual(d2.gevraagd[0], (1 + 10 * klaar, min(25, 10 + 10 * klaar)))
        self.assertEqual([x["doc_id"] for x in b2.berichten], ["scholar:tno-1", "scholar:nlr-2"])
        self.assertIn("tekst 1\n", l2.tekst("tno-1"))

    def test_zonder_pulsar_blijft_het_rapport_klaarliggen(self):
        b = Bus([ConnectionError("weg"), ConnectionError("weg")])
        l = self.lijst(Docling(), b)
        l.opdracht("versturen", ["nlr-2"], False)
        self.tot(lambda: l.staat("nlr-2") == w.VERSTUURD)
        self.assertEqual((len(b.berichten), b.stand["staat"]), (1, "weg"))

    def test_te_groot_is_mislukt_en_houdt_de_rest_niet_op(self):
        b = Bus([w.Mislukt("te groot")])
        l = self.lijst(Docling(), b)
        l.opdracht("versturen", ["nlr-2", "marin-3"], False)
        self.tot(lambda: l.staat("marin-3") == w.VERSTUURD)
        self.assertEqual((l.staat("nlr-2"), l.rij("nlr-2")["fout"]), (w.MISLUKT, "te groot"))

    def test_intrekken_en_uit_de_rij(self):
        b = Bus()
        l = self.lijst(Docling(), b)
        l.opdracht("versturen", ["nlr-2"], False)
        self.tot(lambda: l.staat("nlr-2") == w.VERSTUURD)
        self.assertEqual(l.opdracht("intrekken", ["nlr-2", "tno-1"], False), 1)
        self.tot(lambda: l.staat("nlr-2") == w.INGETROKKEN)
        self.assertEqual((b.berichten[1]["doc_id"], b.berichten[1]["_tombstone"]), ("scholar:nlr-2", True))
        l.zet_pauze(True)
        l.opdracht("versturen", ["tno-1", "marin-3"], False)
        self.assertEqual(l.stand()["bladzijden"], 26)
        self.assertEqual(l.opdracht("stoppen", ["tno-1"], False), 1)
        self.assertEqual((l.staat("tno-1"), l.staat("marin-3"), l.stand()["tel"]["geen"]), (w.GEEN, w.WACHT, 1))
        time.sleep(0.05)
        self.assertEqual(len(b.berichten), 2)
        self.assertTrue(w.Werklijst(self.map / "data", self.v, C).pauze)

    def test_zoeken_en_filteren(self):
        k = lambda **f: self.v.kies(f, lambda i: "verstuurd" if i == "tno-1" else "geen")  # noqa: E731
        self.assertEqual(k(q="energie JANSEN"), ["tno-1"])
        self.assertEqual(k(instituut="NLR"), ["nlr-2"])
        self.assertEqual(k(van="2004", tot="2023"), ["nlr-2"])
        self.assertEqual(k(staat="geen", soort="vakblad"), ["marin-3"])

    def test_vertrouwelijk_rapport_is_te_vinden_en_gemarkeerd(self):
        with tempfile.TemporaryDirectory() as m:
            pathlib.Path(m, "catalogus.json.gz").write_bytes(gzip.compress(json.dumps({"documenten": [DOCS[0], {**DOCS[1], "besloten": True}]}).encode()))
            self.assertEqual(Verzameling(m).kies({"q": "Vertrouwelijk"}, lambda i: "geen"), ["nlr-2"])
        meta = lambda d: bericht.bericht(d, "x", ["rid:513"], "2026-12-24T10:00:00+00:00")["_source"]["raw_metadata"]  # noqa: E731
        self.assertIn("vertrouwelijk", meta({**DOCS[1], "besloten": True})["Markering"])
        self.assertNotIn("Markering", meta(DOCS[1]))

    def test_bericht_zonder_bladzijdenummers(self):
        b = bericht.bericht(DOCS[1], "<!-- pagina 1 -->\n\n# Kop\n\n<!-- pagina 2 -->\n\nmeer\n", ["rid:513"], "2026-12-24T10:00:00+00:00", False)
        self.assertEqual(b["_source"]["body"], "# Kop\n\nmeer\n")

    def test_catalogus_markeert_vertrouwelijke_rapporten(self):
        werken = [{k: x for k, x in d.items() if k not in ("paginas", "bytes", "sha256", "vak", "licentie")} for d in DOCS] + [{**DOCS[0], "id": "tno-9"}]
        reg = {i: {"paginas": 2, "pdf": {"bytes": 1, "sha256": "x"}, **e} for i, e in (("tno-1", {"licentie": "CC BY"}), ("nlr-2", {"besloten": True}), ("marin-3", {}))}
        uit, weg = catalogus.kies(werken, reg, {"marin-3"})
        self.assertEqual(([(d["id"], d.get("besloten")) for d in uit], weg), ([("tno-1", None), ("nlr-2", True), ("marin-3", True)], {"zonder_pdf": 1}))
        self.assertEqual((uit[0]["licentie"], len(uit[0]["vak"])), ("CC BY", 1))
        self.assertIn("marin-32558-1-dir", catalogus.niet_openbaar())

    def test_bij_de_bron_staat_er_alleen_wat_nodig_is_om_te_vinden(self):
        uit, weg = catalogus.bij_de_bron([{**DOCS[0], "samenvatting": "tekst", "pdf": "https://voorbeeld.nl/1.pdf"}, {**DOCS[1], "besloten": True}])
        self.assertEqual(([d["id"] for d in uit], weg), (["tno-1"], 1))
        self.assertEqual((uit[0]["pdf"], "samenvatting" in uit[0], "trefwoorden" in uit[0]), ("https://voorbeeld.nl/1.pdf", False, False))

    def test_een_rapport_komt_bij_eerste_gebruik_van_het_instituut(self):
        import contextlib
        import hashlib
        import io

        doel, verzoeken = self.map / "pdf/tno-1.pdf", []

        def open_(adres):
            verzoeken.append(adres)
            return contextlib.closing(io.BytesIO(b"%PDF-"))

        with mock.patch.object(bron, "PAUZE", 0):
            som = hashlib.sha256(b"%PDF-").hexdigest()
            self.assertTrue(bron.haal("https://voorbeeld.nl/1.pdf", doel, som, 5, open_))
            self.assertFalse(bron.haal("https://voorbeeld.nl/1.pdf", doel, som, 5, open_))
            self.assertEqual((len(verzoeken), doel.read_bytes()), (1, b"%PDF-"))
            with self.assertRaisesRegex(bron.Niet, "niet meer het bestand"):
                bron.haal("https://voorbeeld.nl/2.pdf", self.map / "pdf/x.pdf", "ander", 5, open_)
            self.assertFalse((self.map / "pdf/x.pdf").exists())
            with self.assertRaisesRegex(bron.Niet, "geen https"):
                bron.haal("http://voorbeeld.nl/1.pdf", self.map / "pdf/y.pdf", som, 5, open_)

    def test_omzetten_haalt_een_ontbrekend_rapport_op(self):
        v = self.v
        v.per["tno-1"]["pdf"] = "https://voorbeeld.nl/1.pdf"
        with mock.patch.object(bron, "haal", side_effect=bron.Niet("Het instituut is niet bereikbaar.")) as haal:
            bus = Bus()
            l = self.lijst(Docling(), bus)
            l.opdracht("versturen", ["tno-1"], False)
            self.tot(lambda: l.staat("tno-1") == "mislukt")
        self.assertEqual((haal.call_args.args[0], l.rij("tno-1")["fout"], bus.berichten), ("https://voorbeeld.nl/1.pdf", "Het instituut is niet bereikbaar.", []))

    def test_instellingen(self):
        goed = {"PULSAR_URL": "pulsar://x:6650", "PULSAR_TOPIC": "persistent://a/b/c"}
        self.assertEqual(busmodule.instelling(goed)["topic"], "persistent://a/b/c")
        for fout in ({**goed, "PULSAR_URL": "http://x"}, {**goed, "PULSAR_TOPIC": "c"}, {**goed, "PULSAR_TLS_CERT": "x"}):
            self.assertRaises(ValueError, busmodule.instelling, fout)
        self.assertRaises(ValueError, app.instelling, {"AANVOER_ADRES": "x"})
        self.assertRaises(ValueError, app.instelling, {"AANVOER_OMZETTERS": "0"})
        self.assertEqual(app.instelling({"AANVOER_ADRES": "https://A.nl", "AANVOER_RECHTEN": "x, y"})["host"], "a.nl")

    def test_een_echt_kindproces(self):
        kind = "import sys,json,time\nfor r in sys.stdin:\n o=json.loads(r)\n if o['doe']=='hang': time.sleep(9)\n if o['doe']=='val': sys.exit(1)\n print(json.dumps({'terug':o['doe']}),flush=True)"
        p = w.Omzetproces([sys.executable, "-c", kind])
        self.addCleanup(p.stop)
        self.assertEqual(p.vraag({"doe": "een"}, 10), {"terug": "een"})
        self.assertRaises(w.Vastgelopen, p.vraag, {"doe": "hang"}, 0.3)
        self.assertEqual(p.vraag({"doe": "twee"}, 10), {"terug": "twee"})
        self.assertRaises(w.Vastgelopen, p.vraag, {"doe": "val"}, 10)
        self.assertEqual(p.vraag({"doe": "drie"}, 10), {"terug": "drie"})


class TestDienst(Basis):
    def dienst(self, **extra):
        c = {**app.instelling({"BIND": "127.0.0.1", "AANVOER_ADRES": "http://aanvoer.test"}), "poort": 0, **extra}
        self.b, web = Bus(), self.map / "web"
        web.mkdir()
        (web / "index.html").write_text("<!doctype html>")
        self.l = self.lijst(Docling(), self.b)
        s = app.dienst(c, self.l, self.b, web)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        self.poort = s.server_address[1]

    def vraag(self, pad, inhoud=None, **koppen):
        v = http.client.HTTPConnection("127.0.0.1", self.poort, timeout=5)
        k = {"Host": "aanvoer.test", **({"Content-Type": "application/json"} if inhoud is not None else {}), **{n.replace("_", "-"): x for n, x in koppen.items()}}
        v.request("GET" if inhoud is None else "POST", pad, None if inhoud is None else json.dumps(inhoud), k)
        r = v.getresponse()
        t = r.read()
        v.close()
        return r.status, json.loads(t) if "json" in r.headers["Content-Type"] else t.decode()

    def test_lijst_opdracht_en_document(self):
        self.dienst()
        _, l = self.vraag("/api/documenten?instituut=TNO")
        self.assertEqual((l["totaal"], l["teVersturen"], l["facetten"]["instituut"]), (1, 1, {"TNO": 1, "NLR": 1, "MARIN": 1}))
        self.assertEqual(self.vraag("/api/opdracht", {"doe": "versturen", "keuze": {}}), (200, {"aantal": 3, "gekozen": 3}))
        self.tot(lambda: len(self.b.berichten) == 3)
        # Bij een hele keuze gaan de korte rapporten voor.
        self.assertEqual([x["doc_id"] for x in self.b.berichten], ["scholar:marin-3", "scholar:nlr-2", "scholar:tno-1"])
        _, s = self.vraag("/api/stand")
        self.assertEqual((s["tel"]["verstuurd"], s["verzameling"]["documenten"], s["bladzijden"]), (3, 3, 0))
        _, d = self.vraag("/api/document?id=nlr-2")
        self.assertEqual((d["document"]["staat"], d["tekst"][:17], d["voorbeeld"]["doc_id"]), ("verstuurd", "<!-- pagina 1 -->", "scholar:nlr-2"))
        self.assertEqual(self.vraag("/")[0], 200)

    def test_wat_niet_mag(self):
        self.dienst()
        goed = {"doe": "versturen", "ids": ["nlr-2"]}
        self.assertEqual(self.vraag("/api/opdracht", goed, Host="kwaad.test")[0], 421)
        self.assertEqual(self.vraag("/api/opdracht", goed, Origin="http://kwaad.test")[0], 403)
        self.assertEqual(self.vraag("/api/opdracht", goed, Content_Type="text/plain")[0], 415)
        self.assertEqual(self.vraag("/api/opdracht", {"doe": "wissen", "ids": []})[0], 400)
        self.assertEqual(self.vraag("/api/opdracht", {"doe": "versturen", "ids": ["../x"]})[0], 404)
        self.assertEqual(self.vraag("/api/opdracht", {"doe": "versturen", "keuze": {"q": []}})[0], 400)
        self.assertEqual(self.vraag("/api/documenten?van=abc")[0], 400)
        self.assertEqual(self.vraag("/assets/../../werklijst.sqlite")[1], "<!doctype html>")
        self.assertEqual(self.vraag("/healthz", Host="10.0.0.1")[0], 200)
        self.assertEqual(self.b.berichten, [])

    def test_de_rol(self):
        self.dienst(rol="scholar:aanvoer")
        token = lambda r: "Bearer x." + base64.urlsafe_b64encode(json.dumps({"roles": r}).encode()).decode().rstrip("=") + ".y"  # noqa: E731
        self.assertEqual(self.vraag("/api/stand")[0], 403)
        self.assertEqual(self.vraag("/api/stand", Authorization=token(["wiki:redacteur"]))[0], 403)
        self.assertEqual(self.vraag("/api/stand", Authorization="Bearer onzin")[0], 403)
        self.assertEqual(self.vraag("/api/stand", Authorization=token(["scholar:aanvoer"]))[0], 200)


if __name__ == "__main__":
    unittest.main()

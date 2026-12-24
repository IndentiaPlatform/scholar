"""De werklijst: welke publicaties er wachten, worden omgezet, klaarliggen of verstuurd zijn. Staat in SQLite op het volume,
zodat een herstart verdergaat waar het werk bleef. Omzetten gaat in stukken van een paar bladzijden; elk stuk staat meteen op schijf."""

import collections
import json
import os
import pathlib
import selectors
import shutil
import sqlite3
import subprocess
import sys
import threading
import time

import bericht
import bron
from log import meld

GEEN, WACHT, BEZIG, GEREED, VERSTUURD, MISLUKT, INTREKKEN, INGETROKKEN = "geen", "wacht", "bezig", "gereed", "verstuurd", "mislukt", "intrekken", "ingetrokken"
STUK = 10  # bladzijden per keer: klein genoeg om te kunnen pauzeren, groot genoeg voor een alinea die doorloopt


class Mislukt(Exception):
    """Met een zin die de gebruiker te zien krijgt."""


class Vastgelopen(Exception):
    pass


class Omzetproces:
    """omzetten.py als kindproces, met een tijdslimiet per opdracht."""

    def __init__(self, opdracht=None):
        self.opdracht, self.p, self.kijk, self.rest = opdracht or [sys.executable, str(pathlib.Path(__file__).with_name("omzetten.py"))], None, None, b""

    def vraag(self, o, seconden):
        if self.p is None or self.p.poll() is not None:
            self.stop()
            self.p = subprocess.Popen(self.opdracht, stdin=subprocess.PIPE, stdout=subprocess.PIPE, bufsize=0)
            self.kijk, self.rest = selectors.DefaultSelector(), b""
            self.kijk.register(self.p.stdout, selectors.EVENT_READ)
        eind = time.monotonic() + seconden
        try:
            self.p.stdin.write(json.dumps(o).encode() + b"\n")
            while b"\n" not in self.rest:
                over = eind - time.monotonic()
                if over <= 0 or not self.kijk.select(over):
                    raise Vastgelopen("duurt te lang")
                deel = os.read(self.p.stdout.fileno(), 1 << 20)
                if not deel:
                    raise Vastgelopen("Docling stopte onverwacht")
                self.rest += deel
        except (Vastgelopen, OSError) as e:
            self.stop()
            raise Vastgelopen(str(e)) from None
        regel, self.rest = self.rest.split(b"\n", 1)
        return json.loads(regel)

    def stop(self):
        if self.p:
            self.kijk.close()
            self.p.kill()
            self.p.wait()
            self.p.stdin.close()
            self.p.stdout.close()
            self.p = None


class Werklijst:
    def __init__(self, map_, verzameling, c):
        self.map, self.v, self.c = pathlib.Path(map_), verzameling, c
        for m in ("tekst", "stukken"):
            (self.map / m).mkdir(parents=True, exist_ok=True)
        self.slot, self.sein, self.klaar = threading.RLock(), threading.Condition(), threading.Event()
        self.db = sqlite3.connect(self.map / "werklijst.sqlite", check_same_thread=False, isolation_level=None)
        self.db.executescript("""
            PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
            CREATE TABLE IF NOT EXISTS werk (id TEXT PRIMARY KEY, staat TEXT NOT NULL, volgorde INTEGER NOT NULL, gedaan INTEGER NOT NULL DEFAULT 0, fout TEXT, verstuurd TEXT, bericht TEXT, omzetting TEXT);
            CREATE INDEX IF NOT EXISTS werk_staat ON werk (staat, volgorde);
            CREATE TABLE IF NOT EXISTS stand (naam TEXT PRIMARY KEY, waarde TEXT NOT NULL);
        """)
        self.db.execute("UPDATE werk SET staat=? WHERE staat=?", (WACHT, BEZIG))
        r = self.db.execute("SELECT waarde FROM stand WHERE naam='pauze'").fetchone()
        self.pauze = bool(r and r[0] == "1")
        self.per = {r[0]: r[1] for r in self.db.execute("SELECT id, staat FROM werk")}
        self.nu, self.tempo, self.draden = {}, collections.deque(maxlen=200), []

    # ---- Stand -------------------------------------------------------------------
    def staat(self, nummer):
        return self.per.get(nummer, GEEN)

    def rij(self, nummer):
        with self.slot:
            r = self.db.execute("SELECT staat, gedaan, fout, verstuurd, bericht, omzetting FROM werk WHERE id=?", (nummer,)).fetchone()
        if not r:
            return {"staat": GEEN}
        r = dict(zip(("staat", "gedaan", "fout", "verstuurd", "bericht", "omzetting"), r, strict=True))
        r["omzetting"] = json.loads(r["omzetting"]) if r["omzetting"] else None
        return {k: w for k, w in r.items() if w}

    def rijen(self, nummers):
        return [self.rij(n) for n in nummers]

    def zet(self, nummer, staat, **velden):
        with self.slot:
            if staat in (WACHT, INTREKKEN):  # achteraan in de rij
                velden["volgorde"] = self.db.execute("SELECT COALESCE(MAX(volgorde), 0) + 1 FROM werk").fetchone()[0]
            self.db.execute("INSERT OR IGNORE INTO werk (id, staat, volgorde) VALUES (?, ?, 0)", (nummer, staat))
            namen = {"staat": staat, **velden}
            self.db.execute(f"UPDATE werk SET {', '.join(f'{n}=?' for n in namen)} WHERE id=?", (*namen.values(), nummer))
            self.per[nummer] = staat
        self.wek()

    def wek(self):
        with self.sein:
            self.sein.notify_all()

    def wacht(self, seconden=2.0):
        with self.sein:
            if not self.klaar.is_set():
                self.sein.wait(seconden)

    def stand(self):
        with self.slot:
            tel = dict(self.db.execute("SELECT staat, COUNT(*) FROM werk GROUP BY staat"))
            wachtend = [r[0] for r in self.db.execute("SELECT id FROM werk WHERE staat=?", (WACHT,))]
            nu = [{"id": i, **x} for i, x in list(self.nu.items())]
        tel[GEEN] = tel.get(GEEN, 0) + sum(1 for i in self.v.per if i not in self.per)
        over = sum(self.v.per[i]["paginas"] for i in wachtend if i in self.v.per) + sum(x["paginas"] - x["gedaan"] for x in nu)
        # Bladzijden per minuut over de laatste stukken, voor alle omzetters samen. Een pauze telt zo niet mee.
        t = list(self.tempo)
        tempo = sum(n for _, n in t) / max(0.1, sum(s for s, _ in t)) * 60 * self.c["omzetters"] if t else 0
        return {"tel": tel, "pauze": self.pauze, "nu": nu, "bladzijden": over, **({"tempo": round(tempo, 1)} if tempo else {}), **({"seconden": round(over / tempo * 60)} if tempo and over else {})}

    # ---- Opdrachten --------------------------------------------------------------
    def zet_pauze(self, aan):
        with self.slot:
            self.pauze = aan
            self.db.execute("INSERT OR REPLACE INTO stand VALUES ('pauze', ?)", ("1" if aan else "0",))
        self.wek()

    def opdracht(self, doe, nummers, hele_keuze):
        """Geeft hoeveel publicaties het raakt. Bij een hele keuze blijft wat al verstuurd is of al loopt met rust; wie er zelf een
        aanwijst, wil haar opnieuw."""
        n = 0
        with self.slot:
            self.db.execute("BEGIN")
            try:
                for i in nummers:
                    s = self.staat(i)
                    if doe == "versturen" and s not in (WACHT, BEZIG, GEREED) and not (hele_keuze and s == VERSTUURD):
                        self.zet(i, WACHT, fout=None)
                    elif doe == "omzetten" and s not in (BEZIG,):
                        self.vergeet(i)
                        self.zet(i, WACHT, fout=None, gedaan=0, omzetting=None)
                    elif doe == "stoppen" and s in (WACHT, BEZIG, GEREED):
                        eerder = self.rij(i).get("verstuurd")
                        self.zet(i, VERSTUURD if eerder else GEEN)
                    elif doe == "intrekken" and s != INGETROKKEN and self.rij(i).get("verstuurd"):
                        self.zet(i, INTREKKEN, fout=None)
                    else:
                        continue
                    n += 1
                self.db.execute("COMMIT")
            except BaseException:
                self.db.execute("ROLLBACK")
                self.per = {r[0]: r[1] for r in self.db.execute("SELECT id, staat FROM werk")}
                raise
        return n

    def volgende(self, *staten):
        with self.slot:
            if self.pauze:
                return None
            r = self.db.execute(f"SELECT id, staat FROM werk WHERE staat IN ({','.join('?' * len(staten))}) ORDER BY volgorde LIMIT 1", staten).fetchone()
            if r and r[0] not in self.v.per:  # stond in een vorige verzameling
                self.zet(r[0], MISLUKT, fout="Deze publicatie zit niet meer in de verzameling.")
                return None
            return r

    # ---- Omzetten ----------------------------------------------------------------
    def tekst(self, nummer):
        p = self.map / "tekst" / f"{nummer}.md"
        return p.read_text() if p.exists() else None

    def vergeet(self, nummer):
        (self.map / "tekst" / f"{nummer}.md").unlink(missing_ok=True)
        shutil.rmtree(self.map / "stukken" / nummer, ignore_errors=True)

    def _mag_door(self, nummer):
        """Tussen twee stukken: wacht zolang de pauze duurt, en stop als iemand de publicatie uit de rij haalde."""
        while self.pauze and not self.klaar.is_set() and self.staat(nummer) == BEZIG:
            self.wacht()
        return not self.klaar.is_set() and self.staat(nummer) == BEZIG

    def pdf(self, nummer):
        """De PDF uit de verzameling. Zit zij er niet in, dan haalt de app haar bij het instituut en bewaart haar op het volume."""
        d = self.v.per[nummer]
        p = self.v.pdf(nummer)
        if p.exists() or not d.get("pdf"):
            return p
        p = self.map / "pdf" / f"{nummer}.pdf"
        self.nu[nummer] = {"titel": d["titel"], "paginas": d["paginas"], "gedaan": 0, "ophalen": True}
        try:
            if bron.haal(d["pdf"], p, d["sha256"], d["bytes"]):
                meld("info", "rapport opgehaald", event="aanvoer_opgehaald", id=nummer, bytes=d["bytes"])
        except bron.Niet as e:
            raise Mislukt(str(e)) from None
        return p

    def zet_om(self, nummer, proces):
        """Waar als de hele tekst er is. Onwaar als het werk halverwege is gestopt; wat er al was, blijft staan."""
        d, begon = self.v.per[nummer], time.monotonic()
        pdf = str(self.pdf(nummer))
        b = proces.vraag({"doe": "begin", "pdf": pdf}, 300)
        if "fout" in b:
            raise Mislukt(f"De PDF is niet te openen ({b['fout']}).")
        n, map_ = b["paginas"], self.map / "stukken" / nummer
        map_.mkdir(exist_ok=True)
        bladen, kaal = {}, []
        for f in map_.glob("*.json"):
            s = json.loads(f.read_text())
            if s["sha256"] != d["sha256"]:  # van een vorige uitgave van de PDF
                continue
            bladen |= {int(p): t for p, t in s["bladen"].items()}
            kaal += s["kaal"]
        stapel = [(a, min(a + STUK - 1, n)) for a in range(1, n + 1, STUK)][::-1]
        while stapel:
            van, tot = stapel.pop()
            if all(p in bladen for p in range(van, tot + 1)):
                continue
            self.nu[nummer] = {"titel": d["titel"], "paginas": n, "gedaan": len(bladen), "ocr": b["ocr"]}
            if not self._mag_door(nummer):
                return False
            t0, zonder = time.monotonic(), False
            try:
                a = proces.vraag({"doe": "stuk", "pdf": pdf, "van": van, "tot": tot, "ocr": b["ocr"]}, 120 + self.c["seconden"] * (tot - van + 1))
                fout = a.get("fout")
            except Vastgelopen as e:
                fout = str(e)
            if self.klaar.is_set():
                return False
            if fout:
                meld("warning", "stuk niet omgezet", event="aanvoer_stuk", id=nummer, van=van, tot=tot, reden=fout)
                if tot > van:  # een lastige bladzijde houdt zo hooguit zichzelf op
                    m = (van + tot) // 2
                    stapel += [(m + 1, tot), (van, m)]
                    continue
                a, zonder = proces.vraag({"doe": "kaal", "pdf": pdf, "van": van}, 120), True
                if "fout" in a:
                    a = {"bladen": [""]}
                kaal.append(van)
            nieuw = dict(zip(range(van, tot + 1), a["bladen"], strict=True))
            bladen |= nieuw
            schrijf(map_ / f"{van:05d}.json", json.dumps({"sha256": d["sha256"], "bladen": nieuw, "kaal": [van] if zonder else []}, ensure_ascii=False))
            self.tempo.append((time.monotonic() - t0, tot - van + 1))
            with self.slot:
                self.db.execute("UPDATE werk SET gedaan=? WHERE id=?", (len(bladen), nummer))
            if a.get("mb", 0) > self.c["geheugen"]:
                proces.stop()
        if not any(t.strip() for t in bladen.values()):
            raise Mislukt("Docling vond geen tekst in deze PDF.")
        schrijf(self.map / "tekst" / f"{nummer}.md", "\n\n".join(f"<!-- pagina {p} -->\n\n{bladen[p]}".rstrip() for p in range(1, n + 1)) + "\n")
        with self.slot:
            self.db.execute("UPDATE werk SET omzetting=? WHERE id=?", (json.dumps({"sha256": d["sha256"], "docling": b["docling"], "paginas": n, "ocr": b["ocr"], "kaal": sorted(kaal), "seconden": round(time.monotonic() - begon)}), nummer))
        shutil.rmtree(map_, ignore_errors=True)
        return True

    def omzetter(self, proces=None):
        proces = proces or Omzetproces()
        while not self.klaar.is_set():
            with self.slot:
                r = self.volgende(WACHT)
                if r:
                    i = r[0]
                    al = self.tekst(i) is not None and (self.rij(i).get("omzetting") or {}).get("sha256") == self.v.per[i]["sha256"]
                    self.zet(i, GEREED if al else BEZIG)
            if not r:
                self.wacht()
                continue
            if al:
                continue
            try:
                heel = self.zet_om(i, proces)
                with self.slot:
                    if heel and self.staat(i) == BEZIG:
                        self.zet(i, GEREED)
            except (Mislukt, Vastgelopen, OSError) as e:
                meld("error", "publicatie niet omgezet", event="aanvoer_mislukt", id=i, reden=str(e)[:300])
                self.zet(i, MISLUKT, fout=str(e)[:300] if isinstance(e, Mislukt) else f"Omzetten lukte niet: {str(e)[:200]}.")
                if isinstance(e, OSError):  # de schijf is vol of weg: niet in een tel de hele rij laten mislukken
                    self.klaar.wait(30)
            finally:
                self.nu.pop(i, None)
        proces.stop()

    # ---- Versturen ---------------------------------------------------------------
    def verzender(self, bus):
        """Een voor een, en pas `verstuurd` als Pulsar het bericht heeft bevestigd. Is Pulsar er niet, dan wacht de rij."""
        while not self.klaar.is_set():
            r = self.volgende(GEREED, INTREKKEN)
            if not r:
                bus.kijk()
                self.wacht()
                continue
            i, staat = r
            op = bericht.nu()
            tekst = None if staat == INTREKKEN else self.tekst(i)
            if staat == GEREED and tekst is None:
                self.zet(i, WACHT, omzetting=None)
                continue
            b = bericht.grafsteen(i, op) if staat == INTREKKEN else bericht.bericht(self.v.per[i], tekst, self.c["rechten"], op, self.c["bladzijden"])
            try:
                nummer = bus.stuur(b)
            except Mislukt as e:
                self.zet(i, MISLUKT, fout=str(e))
                continue
            except Exception as e:  # noqa: BLE001 - elke andere fout van de client gaat over; het bericht blijft in de rij
                bus.stuk(e)
                self.klaar.wait(bus.pauze)
                continue
            with self.slot:
                # Haalde iemand de publicatie intussen uit de rij, dan is zij toch verstuurd.
                self.zet(i, INGETROKKEN if staat == INTREKKEN else VERSTUURD, verstuurd=None if staat == INTREKKEN else op, bericht=nummer, fout=None)

    def begin(self, bus, omzetters):
        self.draden = [threading.Thread(target=self.omzetter, daemon=True, name=f"omzetter-{n}") for n in range(omzetters)]
        self.draden.append(threading.Thread(target=self.verzender, args=(bus,), daemon=True, name="verzender"))
        for d in self.draden:
            d.start()

    def stop(self, seconden=20):
        self.klaar.set()
        self.wek()
        eind = time.monotonic() + seconden
        for d in self.draden:
            d.join(max(0.0, eind - time.monotonic()))


def schrijf(pad, tekst):
    nieuw = pad.with_suffix(".nieuw")
    with open(nieuw, "w") as f:
        f.write(tekst)
        f.flush()
        os.fsync(f.fileno())
    nieuw.rename(pad)

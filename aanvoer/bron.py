"""Een rapport dat niet in het image zit, bij eerste gebruik ophalen bij het instituut zelf. Alleen over https, een verzoek
tegelijk met een pauze ertussen, en alleen als het bestand byte voor byte het bestand uit de catalogus is."""

import hashlib
import threading
import time
import urllib.error
import urllib.request

PAUZE = 1.0  # seconden tussen twee verzoeken
POGINGEN = 3
slot = threading.Lock()


class Niet(Exception):
    """Met een zin die de gebruiker te zien krijgt."""


def open_adres(adres):
    return urllib.request.urlopen(urllib.request.Request(adres, headers={"User-Agent": "publication-reader/1.0"}), timeout=60)


def haal(adres, doel, sha256, lengte, open_=open_adres):
    """Zet het bestand op `doel`, tenzij het er al goed staat."""
    if doel.exists() and hashlib.sha256(doel.read_bytes()).hexdigest() == sha256:
        return False
    if not adres.startswith("https://"):
        raise Niet("Het adres van dit rapport in de catalogus is geen https-adres.")
    for n in range(1, POGINGEN + 1):
        with slot:
            try:
                with open_(adres) as a:
                    b = a.read(lengte + 1)
                break
            except urllib.error.HTTPError as e:
                if e.code < 500 and e.code != 429 or n == POGINGEN:
                    raise Niet(f"Het instituut gaf HTTP {e.code} op dit rapport.") from None
            except (OSError, urllib.error.URLError) as e:
                if n == POGINGEN:
                    raise Niet(f"Het instituut is niet bereikbaar ({str(getattr(e, 'reason', e))[:80]}). Hiervoor is internet nodig.") from None
            finally:
                time.sleep(PAUZE)
        time.sleep(5 * n)
    if hashlib.sha256(b).hexdigest() != sha256:
        raise Niet("Het bestand bij het instituut is niet meer het bestand uit de catalogus.")
    doel.parent.mkdir(parents=True, exist_ok=True)
    nieuw = doel.with_suffix(".nieuw")
    nieuw.write_bytes(b)
    nieuw.replace(doel)
    return True

# De wiki-motor

Een wiki uit de publicaties van Scholar, in IndentiaDB. Elke zin draagt een letterlijk citaat of staat er als eigen tekst van de
redactie, en een ander mens dan de schrijver zet haar op de pagina. Waarom het zo is gebouwd staat in `../docs/wiki.md`.

## Lokaal draaien

Nodig: docker, go, opa en een checkout van abac-engine (`ABAC_ENGINE`, standaard `~/indentia/abac-engine`). Alles luistert op
127.0.0.1. Vanuit de hoofdmap:

```sh
scripts/wiki-local.sh start                       # database, besluitdienst, beleid, proeflogin en motor
WIKI_URL=http://127.0.0.1:7499 pnpm server        # Scholar, met de wiki aan
scripts/wiki-local.sh stop
```

De sleutel van het taalmodel komt uit Bitwarden en staat nergens op schijf. Met `WIKI_ZONDER_MODEL=1` start de motor zonder
taalmodel; dan leest de beoordelaar elk citaat zelf en is er geen tabblad Maken.

Een lege wiki vullen met de beginartikelen uit `zaad/`, als voorstellen die nog een beoordelaar nodig hebben:

```sh
eval "$(wiki/lokaal/stapel.sh env)"; export WIKI_BRONNEN=$PWD/data/local/wiki/bronnen.json
wiki/target/debug/scholar-wiki laad wiki/zaad/bronstand.json wiki/zaad/wiki.json wiki/zaad/oordeel.json
```

De proeflogin geeft zonder wachtwoord een token voor Lot (lezer), Rob (redacteur), Bea en Bram (beoordelaars). De motor weigert
te starten als hij met een proeflogin op een ander adres dan 127.0.0.1 moet luisteren.

## Een artikel maken

In het tabblad Maken, met `scholar-wiki maak "<onderwerp>" <werk-id> ...`, of in een gesprek met de assistent. In Maken gaat het zo:

1. Het taalmodel wijst passages aan. Alleen wat woord voor woord op een bladzijde staat, blijft over.
2. Het schrijft zinnen uit die citaten.
3. Code controleert citaat en getallen, de keurder leest elke zin naast het citaat. Wat zakt, gaat hooguit twee keer terug.
4. De rest valt af, met de reden erbij. Het resultaat is een voorstel; een beoordelaar beslist per zin.

Met de hand schrijven gaat in de paginabewerker van Scholar, zie `../docs/wiki.md`.

## Routes voor pagina's

Alles onder `/api`, met het token van de gebruiker. `src/pagina.rs` rekent het verschil uit, `src/blik.rs` bouwt oude versies op.

| Route | Doet |
|---|---|
| `POST pagina` | het hele artikel zoals het moet worden. `proef: true` kijkt na en schrijft niets, `vervangt` trekt een eigen voorstel in, `weg: true` stelt voor het artikel weg te halen |
| `GET geschiedenis/{artikel}` | alle bijwerkingen, nieuwste eerst |
| `GET geschiedenis/{artikel}/{nr}` | het artikel zoals het toen was, met wat die bijwerking deed |
| `GET voorstellen/{id}/pagina` | het artikel zoals het wordt als dit voorstel wordt goedgekeurd |
| `POST voorstellen/{id}/intrekken` | de voorsteller trekt zijn voorstel in |
| `POST meldingen` | een vraag bij een `zin` of `artikel`, of een antwoord met `antwoord_op` |

## Rollen

| Rol in het token | Mag |
|---|---|
| `wiki:lezer` | lezen en melden wat niet klopt |
| `wiki:redacteur` | ook wijzigingen voorstellen, artikelen laten maken en meldingen sluiten |
| `wiki:beoordelaar` | ook voorstellen van anderen goedkeuren of afwijzen |

## Instellingen

| Naam | Betekenis |
|---|---|
| `WIKI_IG_URL`, `WIKI_BESLUIT_URL` | IndentiaDB en de besluitdienst |
| `WIKI_DIENST_TOKEN`, `WIKI_BEHEER_TOKEN`, `WIKI_APP_SLEUTEL` | geheimen, of een pad naar een bestand ermee |
| `WIKI_ISSUER`, `WIKI_JWKS_URL`, `WIKI_PUBLIEK` | wie de tokens van mensen uitgeeft |
| `WIKI_IEDEREEN_LEEST` | `1`: iedereen van de organisatie leest, ook zonder rol. Schrijven vraagt altijd een rol |
| `WIKI_TENANT`, `WIKI_KB` | organisatie en wiki |
| `WIKI_BRONNEN` | JSON met publicaties en hun bladzijden, gemaakt door `lokaal/uit-scholar.py` |
| `WIKI_LLM_URL`, `WIKI_LLM_SLEUTEL`, `WIKI_LLM_MODEL` | taalmodel, mag ontbreken |
| `WIKI_PROEFLOGIN` | alleen lokaal |

## Hoe snel

Gemeten op 22 december 2026 met `lokaal/schaal.py`, een debugbuild op een drukke Mac: een voorstel van 41 onderdelen doen
kost 2 tot 4 seconden, goedkeuren 2,5 tot 5 seconden, de hele wiki lezen 0,5 tot 2 seconden. Tot 280 zinnen groeit goedkeuren
niet zichtbaar mee. Verder is niet gemeten. Elke leesactie haalt de hele wiki op, dus bij duizenden zinnen is dat het eerste
wat per artikel moet gaan. Een artikel maken kost anderhalve tot zeven minuten, bijna helemaal wachten op het taalmodel.

## Proeven

```sh
(cd wiki && cargo test)                                                        # zonder netwerk
opa test wiki/beleid
(cd wiki && eval "$(lokaal/stapel.sh env)" && cargo test --test sloten -- --ignored)   # echte database en besluitdienst
PLAYWRIGHT=<map> AXE=<axe.min.js> wiki/lokaal/schermtoets.sh                   # echte browser, verse wiki; STUK=1/2 doet de helft
python3 wiki/lokaal/schaal.py http://127.0.0.1:7499                            # groeit de tijd mee? vult de wiki met proefzinnen
```

`scholar-wiki sleutels <map>` schrijft een verse set geheimen voor de motor, IndentiaDB en de besluitdienst. De lokale stapel en de
pod op demo gebruiken allebei dat commando.

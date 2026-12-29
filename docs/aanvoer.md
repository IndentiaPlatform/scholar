# Aanvoer: rapporten zelf omzetten en op een Pulsar-topic zetten

Aanvoer is een webapp met de rapporten van NLR, MARIN en TNO in haar image. U kiest een rapport, een selectie of alles. Docling zet
ze om naar Markdown in dezelfde container, en de app zet elk rapport als `silver-ready` op een Pulsar-topic. Scholar leest het daar
(`docs/ingest.md`), en elke andere afnemer van dat topic ook. Er is geen internet voor nodig.

De app staat standaard uit in de chart, en scholar.indentia.ai gebruikt haar niet.

## Wat er in het image zit

| Image | Inhoud | Waar het vandaan komt |
|---|---|---|
| `scholar-aanvoer` | de webapp, Docling met de modellen voor indeling, tabellen en tekstherkenning, de Pulsar-client | de CI |
| `scholar-aanvoer-compleet` | hetzelfde, met de rapporten erbij | `aanvoer/dataset/beeld.py`, met de hand |

De verzameling telde op 24 december 2026 2.826 rapporten met 55.000 bladzijden, samen 6 GB. Van de 4.382 publicaties in Scholar ontbreken er
1.556, omdat het instituut er geen vrije PDF van aanbiedt.

18 rapporten noemen zichzelf vertrouwelijk of beperkt verspreidbaar, ook al staan ze open op de site van het instituut. Ze zitten er sinds
24 december 2026 bij. De app zegt het bij elk van die rapporten, en wie zoekt op "vertrouwelijk" ziet ze bij
elkaar. In het bericht staat het in `raw_metadata.Markering`. Ze krijgen dezelfde rechten als de rest, dus wie de andere rapporten mag
lezen, leest ook deze; de tekst staat in uw Scholar gewoon bij de publicatie. Op scholar.indentia.ai blijft hun tekst dicht.

**Zet `scholar-aanvoer-compleet` alleen in een besloten registry van de eigen organisatie.** Op de rapporten rust auteursrecht. Ze
staan daarom niet in Git en niet in de images van Scholar zelf.

### Docling bijwerken

Het image bevat van Docling alleen wat een PDF nodig heeft. De versies staan met controlegetal in `aanvoer/requirements.txt`, de
modellen in `aanvoer/modellen.txt`. Bovenin `aanvoer/requirements.in` staat hoe u de lijst opnieuw maakt. Tijdens het bouwen leest
Docling een proefbladzijde, met en zonder tekstherkenning, zonder dat er iets wordt opgehaald. Vergelijk na een nieuwe versie ook de
tekst van een paar echte rapporten.

## Zonder de rapporten in het image

`scholar-aanvoer` bevat alleen een catalogus (`aanvoer/catalogus.json.gz`): titels, auteurs en het adres van elke PDF bij TNO, MARIN
of NLR. Zet u een rapport om, dan haalt de app het daar op, over https en een verzoek tegelijk. Het bestand moet byte voor byte het
bestand uit de catalogus zijn; anders zegt de app dat en zet zij het niet om. Ze bewaart de PDF op haar volume en haalt haar niet
nog eens op. Samenvattingen, trefwoorden en de rapporten die zichzelf vertrouwelijk noemen staan niet in deze catalogus. Hiervoor is
internet nodig (een proxy via `HTTPS_PROXY` mag). Zonder internet gebruikt u `scholar-aanvoer-compleet`.

Na nieuwe publicaties maakt u de catalogus opnieuw:

```sh
python3 -I aanvoer/dataset/catalogus.py --bij-de-bron aanvoer/catalogus.json.gz
```

## Wat u in de app doet

- **Kiezen.** Zoek op titel, auteur of nummer en filter op instituut, soort, jaar en stand. Vink rapporten aan, of neem alles wat aan
  het filter voldoet. Wat al verstuurd is of in de rij staat, slaat een opdracht voor een heel filter over.
- **Versturen.** Zet om en stuurt. Is de tekst er al, dan stuurt de app die opnieuw zonder om te zetten.
- **Opnieuw omzetten.** Gooit de tekst weg en begint opnieuw.
- **Stoppen** haalt rapporten uit de rij. **Pauze** laat de rij staan; het rapport dat bezig is, gaat verder waar het was.
- **Intrekken.** Stuurt een grafsteen (`_tombstone`). Scholar haalt het rapport dan weg.
- **Bekijken.** Een klik op een rapport toont de tekst en het bericht zoals het op het topic komt.

De rij staat op het volume. Na een herstart gaat de app verder bij de laatste tien bladzijden die nog niet af waren.

## Hoe het omzetten gaat

- Docling draait als apart proces en krijgt tien bladzijden tegelijk. Loopt het vast of kost het te veel geheugen, dan begint een
  nieuw proces aan een kleiner stuk. Blijft een bladzijde mislukken, dan neemt de app de kale tekstlaag van die bladzijde en
  zegt dat bij het rapport.
- Heeft een stuk geen tekstlaag, dan gebruikt Docling tekstherkenning. Dat duurt langer.
- Voor elke bladzijde staat in de tekst `<!-- pagina N -->`. Zo kan Scholar zeggen op welke bladzijde iets staat. Zet
  `aanvoer.pageMarkers: false` als een andere afnemer daar last van heeft.
- Het model dat de indeling van een bladzijde herkent, draait via ONNX op `aanvoer.threads` processors. PyTorch, voor tabellen, krijgt er één.
  Met meer processors per rapport wint u weinig; met `aanvoer.converters` zet de app meer rapporten tegelijk om. Reken
  per omzetter op 2 GiB geheugen en verhoog `aanvoer.resources`.

## Installeren

```yaml
aanvoer:
  enabled: true
  image: {tag: <versie>}
  url: https://aanvoer.voorbeeld.nl      # leeg: alleen via kubectl port-forward, zonder aanmelden
  pulsar:
    url: pulsar+ssl://pulsar.voorbeeld.nl:6651
    topic: persistent://tenant/namespace/silver-ready   # elke naam mag; leeg: het eerste topic van ingest
    existingTokenSecret: aanvoer-pulsar  # mag `produce` op het topic
  ingress: {enabled: true, tlsSecret: aanvoer-tls}
# Scholar leest hetzelfde topic
ingest:
  enabled: true
  maxDocuments: 100000                   # standaard 100.000; verhoog resources.limits.memory mee
```

Met een `url` melden gebruikers zich aan met de client uit `auth`. Voeg `<url>/oauth2/callback` toe aan de redirect-URI's van die
client, en geef wie dit mag de rol `scholar:aanvoer` in de claim `roles`. Zonder `url` is er geen Service en
geen aanmelding; dan komt alleen wie `kubectl port-forward` mag gebruiken bij de app:

```sh
kubectl -n scholar port-forward deployment/scholar-aanvoer 8483:3000     # http://localhost:8483
```

Met de hele verzameling in Scholar heeft de pod van Scholar meer geheugen nodig: zet `resources.limits.memory` op 3Gi.

Liever geen image van 7 GB? Zet de map van `catalogus.py` op een volume, noem dat in `aanvoer.dataset.existingClaim` en gebruik
`scholar-aanvoer`.

### Zonder Kubernetes

```sh
docker run --rm -p 127.0.0.1:8483:3000 -v aanvoer:/data \
  -e PULSAR_URL=pulsar://<host>:6650 -e PULSAR_TOPIC=persistent://public/default/silver-ready \
  <registry>/scholar-aanvoer-compleet:<versie>
```

Zo is er geen aanmelding. Laat `127.0.0.1` dus staan.

## Het complete image maken

Op een machine met de PDF's (`pipeline/documenten_open.py`) en `skopeo`, aangemeld bij de registry. Elke laag gaat meteen naar de
registry en dan van de schijf af, dus 2 GB vrije ruimte is genoeg als de verzameling op dezelfde schijf komt als de PDF's. Anders is
er 6 GB meer nodig.

```sh
python3 -I aanvoer/dataset/catalogus.py ~/verzameling
python3 -I aanvoer/dataset/beeld.py ~/verzameling ~/werkmap --basis docker://<registry>/scholar-aanvoer:<versie> \
  --naar docker://<registry>/scholar-aanvoer-compleet:<versie>
```

Controleer eerst dat niemand zonder aanmelding bij die plek kan: `skopeo inspect --no-creds docker://…` moet weigeren.

`beeld.py` rekent elk rapport na met de sha256 uit de catalogus. Dezelfde rapporten geven altijd dezelfde lagen, dus bij een nieuwe
versie van de app gaat alleen de app over de lijn.

## Proberen op uw eigen machine

Na `pulsar.sh` (docs/ingest.md):

```sh
sh deploy/helm/lokaal/beelden.sh aanvoer                     # 2 GB
python3 -I aanvoer/dataset/catalogus.py ~/proef --proef 45
sh deploy/helm/lokaal/aanvoer.sh ~/proef                     # http://localhost:8483, als redacteur
```

`PLAYWRIGHT=<map van playwright-core> node deploy/helm/lokaal/toets-aanvoer.cjs` speelt het hele pad na in een browser, tot in Scholar.

## Instellingen van de container

| Variabele | Standaard | |
|---|---|---|
| `PULSAR_URL`, `PULSAR_TOPIC` | | verplicht |
| `PULSAR_TOKEN_FILE`, of `PULSAR_TLS_CERT` en `PULSAR_TLS_KEY`; `PULSAR_CA_FILE` | | toegang tot Pulsar |
| `TENANT` | `demo` | de organisatie, in het log |
| `AANVOER_ADRES` | `http://localhost:8483` | het adres in de browser; op een ander adres weigert de app |
| `AANVOER_ROL` | | rol die het token moet hebben. Zet er dan oauth2-proxy voor, die het token controleert |
| `AANVOER_RECHTEN` | `rid:513` | de rechten in elk bericht, gescheiden door komma's |
| `AANVOER_BLADZIJDEN` | `1` | `0` laat `<!-- pagina N -->` weg |
| `AANVOER_OMZETTERS`, `AANVOER_DRADEN` | `1`, `4` | rapporten tegelijk, en processors per rapport |
| `AANVOER_SECONDEN` | `90` | langste tijd per bladzijde |
| `AANVOER_GEHEUGEN` | `4000` | MB; daarboven begint een nieuw Docling-proces |

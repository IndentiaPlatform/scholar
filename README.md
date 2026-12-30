# Indentia Scholar

Zoeken en lezen in de publicaties van TNO, MARIN en NLR, met een wiki waarin onder elke zin een letterlijk citaat staat.

## Wat er wel en niet in zit

- De broncode van de frontend, de backend, de wiki, de ingest, de webapp Aanvoer en de Helm-chart.
- Van elke publicatie alleen titel, auteurs, jaar en de link naar het instituut. Er staat geen tekst, samenvatting of PDF van een
  rapport in deze repo of in de images.
  Zoeken werkt daardoor eerst alleen op titels en auteurs; samenvattingen, kernpunten, stellingen en effectketens zijn leeg. Wat u
  via Aanvoer toevoegt, is wel op de tekst te vinden. Al het zoeken doet de meegeleverde IndentiaDB (Community) in zijn eigen
  tekst- en vectorindex (`/rdf-search`); Scholar heeft zelf geen BM25-index. Zie `docs/zoekindex.md`.
- **Aanvoer** haalt een PDF pas op als u haar omzet, rechtstreeks bij het instituut, en controleert haar met een sha256. Docling
  zet haar in uw eigen cluster om en Scholar leest de tekst via Pulsar. Op de rapporten rust auteursrecht; kijk bij elk instituut
  wat u ermee mag.
- De UI-bibliotheek van Indentia zit er als gebouwd pakket in (`vendor/`), zonder broncode en met een eigen licentie.
- IndentiaDB en de besluitdienst van de wiki zijn er alleen als image.

## Images

Voor amd64 en arm64, op `ghcr.io/indentiaplatform`: `scholar-frontend`, `scholar-wiki`, `scholar-ingest`, `scholar-aanvoer`,
`indentiadb` (IndentiaDB Community met `/rdf-search`), `sparql-proxy`, `pulsarconsole-api` en `pulsarconsole-web`
(Pulsar Console 2.2.0).

## Proberen op Docker Desktop

Zet Kubernetes aan in Docker Desktop en installeer `kubectl` en `helm`.

```sh
sh deploy/helm/lokaal/pulsar.sh      # alles: Scholar, de wiki, Pulsar, Pulsar Console en Aanvoer
```

| Wat | Adres |
|---|---|
| Scholar en de wiki | http://localhost:8480 |
| Pulsar Console 2.2 | http://localhost:8482 |
| Aanvoer | http://localhost:8483 |

Keycloak voor het aanmelden staat op poort 8481. Alleen Scholar en de wiki, zonder Pulsar: `sh deploy/helm/lokaal/start.sh`.

Het script zegt aan het eind hoe u het wachtwoord van een account opvraagt. Zoek in Aanvoer een rapport en kies Versturen; na het
omzetten staat de tekst bij de publicatie in Scholar. Aanvoer heeft daarvoor internet nodig.

## In een eigen cluster

De chart staat in `deploy/helm/scholar`; alle instellingen staan met uitleg in `values.yaml`. Aanmelden loopt via uw eigen
OpenID Connect. `docs/ingest.md` beschrijft de berichten die Scholar van Pulsar leest, `docs/aanvoer.md` de webapp Aanvoer.

Een taalmodel is niet nodig. Met `llm.url` en `llm.models` koppelt u elk eindpunt met het OpenAI-koppelvlak.

## Zelf bouwen

```sh
pnpm install
pnpm build
buildah bud -t scholar-frontend .     # of: docker build -f Containerfile -t scholar-frontend .
```

## Licentie

Apache-2.0 voor de broncode in deze repo (`LICENSE`). Uitzonderingen: het pakket in `vendor/` en de viewer in
`public/doclang-viewer` hebben hun eigen licentie.

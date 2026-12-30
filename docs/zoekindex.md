# Zoeken in IndentiaDB

Scholar doet al het zoeken (publicaties, uitspraken, volledige teksten, zinnen en verwante publicaties) in de
persistente zoekindex van IndentiaDB via `/rdf-search/*`. De Node-server heeft géén eigen BM25- of woordenindex
meer en valt ook niet terug op lokaal zoeken: zolang de index in IndentiaDB niet geladen of bereikbaar is, antwoorden
de zoekroutes met `503` en een `Retry-After`-kop. De webapp probeert het dan zelf opnieuw.

## Bibliografische index (publicaties en uitspraken)

1. Bij het starten berekent `Zoeker` (`server/zoek.ts`) uitsluitend de gewogen termfrequenties en documentlengtes
   per werk en per uitspraak. Er wordt geen omgekeerde index in het geheugen bewaard.
2. `IndentiaBibliografie` (`server/indentiadb-zoek.ts`) schrijft elke publicatie en uitspraak als RDF in de graaf
   `https://id.indentia.ai/sources/_/scholar-bibliografie`:
   `isch:bibWerkTermen` / `isch:bibUitspraakTermen` (`term<TAB>gewicht` per regel),
   `isch:bibWerkLengte` / `isch:bibUitspraakLengte` (documentlengte voor BM25),
   `isch:bibWerkItem` / `isch:bibUitspraakItem` (id) en `isch:bibWerkZin` / `isch:bibUitspraakZin`
   (platte tekst voor exacte zin-zoekopdrachten). Een stempel `isch:bibDataset` voorkomt opnieuw schrijven
   wanneer de inhoud ongewijzigd is.
3. Hij maakt of herstelt de indexen `scholar_werken` en `scholar_uitspraken` met een `weighted_field` (`tekst`),
   een Tantivy-tekstveld `zin` en het opgeslagen veld `item`.
4. `Zoeker.zoek` en `Zoeker.zoekUitspraken` vragen IndentiaDB per clausule om BM25-scores via
   `text_scoring: "weighted"` (AND over stammen, met voorvoegseluitbreiding in IndentiaDB). Exacte zinnen tussen
   aanhalingstekens gaan als phrase-query met `text_scoring: "bm25"` op het veld `zin`. Begripsverrijking (SKOS),
   auteursfilters, facetten en de rangorde met recentheid en volledige tekst blijven in Scholar.
5. Verwante publicaties (`verwant`) halen de scores van de kenmerkendste woorden van een publicatie bij IndentiaDB
   en voegen die samen met gedeelde begrippen.

## Passages (volledige teksten)

1. Bij het opstarten schrijft `IndentiaZoeker` de vaste passages (indien aanwezig) naar
   `https://id.indentia.ai/sources/_/scholar-passages` en de passages buiten de vaste verzameling
   (`haalBij` op verzoek gelezen rapporten en `voegToe` van de berichtenbus) naar de eigen graaf
   `https://id.indentia.ai/sources/_/scholar-passages-extra`.
2. Daarvoor bestaan de indexen `scholar_passages` en `scholar_passages_extra` met tekstveld `text`
   (passage plus titel, instituut, nummer en jaar), tekstveld `tekst` (de pure passage voor zin- en
   bladzijdezoekopdrachten), vectorveld `embedding` (cosine) en opgeslagen velden voor werk, bladzijde, tekst,
   instituut en jaar. De extra graaf wordt bij het opstarten geleegd en daarna per document atomair bijgewerkt
   of gewist via SPARQL Update, zodat ingetrokken teksten direct verdwijnen.
3. `Passages.zoek` vraagt IndentiaDB om de beste passages per deelvraag (`text_scoring: "coverage"` en optioneel
   hybride vectorzoeken met `vector_weight: 1` en `text_weight: 0.3`). De resultaten van de vaste en de extra
   index worden op score samengevoegd met het maximum per werk. Herordening (`rerank`) gebeurt na het ophalen
   in Scholar. `SCHOLAR_IG_EXACT=0` zet exacte cosine-scan uit (standaard aan).

## Instellingen

| Variabele | Betekenis |
|---|---|
| `IG_URL`, `IG_TOKEN_DIR` | Adres van IndentiaDB en de map met de tokens `admin` en `lezer` |
| `SCHOLAR_IG_EXACT` | `0` gebruikt benaderende HNSW in plaats van exacte cosine (passages) |

`SCHOLAR_IG_ZOEKEN` bestaat niet meer: zoeken kan niet op lokaal BM25 terugvallen.

De lezer-token moet leesrecht hebben op de passagesgrafen (vaste en extra) en de bibliografiegraaf. In de
Enterprise-configuratie staan die grafen in `allow_graphs` (`config/ig/security.toml` en de GitOps-configmap);
in Community geldt een rolgrens voor de hele database.

## Vereiste IndentiaDB

Gebruik een IndentiaDB-build met `/rdf-search` en `text_scoring: "weighted"`. Deze zoeklaag zit zowel in de
Enterprise-build als in de Community-build van IndentiaDB vanaf de introductie van `rdf-search`; de aparte
Elasticsearch-compatibele laag (`[elasticsearch_compat]`) wordt door Scholar niet gebruikt.

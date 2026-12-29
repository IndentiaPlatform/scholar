# Documenten van een berichtenbus

Scholar kan naast de vaste verzameling ook documenten van een Pulsar-topic lezen, in de vorm van `silver-ready` uit de
ELTL-pipeline van Eagle: één JSON-bericht per document, met de tekst als Markdown. Wijzigingen van alleen de rechten of alleen de
metadata verwerkt Scholar ook. De ingest staat standaard uit. Op
scholar.indentia.ai staat hij nooit aan.

## Hoe het loopt

1. De container `ingest` in de pod van Scholar (`ingest/ophalen.py`) heeft een failover-abonnement op elk topic, vanaf het begin. Hij
   leest de topics in de volgorde waarin de berichten zijn verstuurd, zodat een wijziging na het document komt waar zij over gaat.
2. Hij geeft elk bericht ongewijzigd aan Scholar op `127.0.0.1:4495/bericht`. Van buiten de pod is dat adres niet te bereiken.
3. Scholar bewaart het document in `data/ingest/` op het volume en antwoordt pas daarna. Dan pas bevestigt de ophaler het bericht
   aan Pulsar. Valt de pod weg, dan komt het bericht dus opnieuw; Scholar herkent een gelijk document en doet er niets mee.
4. Na een korte pauze zijn de nieuwe documenten te vinden en te lezen, en staan ze ook in de graaf (`sources/<tenant>/scholar-ingest`).

Antwoordt Scholar niet of met 503 (schijf vol, Scholar start op), dan wacht de ophaler en probeert hetzelfde bericht opnieuw. Loopt
Scholar tien keer op hetzelfde bericht stuk, dan slaat de ophaler het over en schrijft het nummer van het bericht in het log.

## Wie wat ziet

Scholar kent geen rechten per document. Daarom komt alleen binnen wat iedereen mag lezen: een document met een van de kenmerken uit
`ingest.everyoneMarks` (standaard `rid:513`) in `_allow_access_control`. Een document zonder rechten telt als besloten. Gaat een
document later dicht, of komt er een grafsteen (`_tombstone`), dan is de tekst meteen weg. De titel verdwijnt enkele seconden later uit
de zoekresultaten, als de index is bijgewerkt.

Met `ingest.rights: all` komt alles binnen, ongeacht de rechten. Doe dat alleen als iedereen die Scholar kan openen ook alles mag
zien. De chart weigert het samen met `publicRead: true`.

Een document van de bus gaat nooit naar een taalmodel buiten de organisatie: met de ingest aan eist Scholar `llm.own: true`.

## Wat Scholar uit een bericht haalt

| Veld | Waar het vandaan komt |
|---|---|
| nummer | `doc_id`. In adressen staat een hash ervan, want het nummer kan een pad of naam bevatten |
| titel | `_source.title`, anders de eerste kop, anders de bestandsnaam |
| tekst | `_source.body_md` of `body`; te grote teksten via `text_ref` uit de objectopslag (`ingest.s3`) |
| versie | `pulsar_metadata.silver_row_at`. Een ouder bericht overschrijft nooit een nieuwer |
| auteurs, datum, samenvatting, soort, nummer, uitgever, licentie, trefwoorden | `raw_metadata` of `_source`, met de namen uit `ingest.fields` |

De tekst wordt in delen geknipt bij koppen. Van de metadata bewaart Scholar alleen de velden uit deze tabel. De pagina Herkomst toont hoeveel documenten er zijn, wanneer het laatste kwam, en waarom berichten zijn geweigerd. Inhoud of titels
staan niet in het log.

## Als alleen de rechten of de metadata veranderen

Zulke wijzigingen komen over een ander topic dan het document. Zet die topics ook in `ingest.pulsar.topics`; anders blijft een
document dat dichtging hier leesbaar.

| Topic bij Eagle | Wat erop staat |
|---|---|
| `silver-ready` | volledige documenten en grafstenen |
| `partial-updates` | wijzigingen van de rechten, en van de metadata als die niet eerst tot een heel document worden opgebouwd |
| `silver-metadata-refresh-ready` | het hele document opnieuw na een wijziging van de metadata. Alleen als dat bij Eagle aanstaat |

| Bericht | Wat Scholar doet |
|---|---|
| `_acl_update`, niet meer voor iedereen | het document verdwijnt |
| `_acl_update`, wel voor iedereen | het document komt erin, als Scholar de tekst heeft (zie hieronder) |
| `_metadata_update` | de velden die het bericht noemt, vervangen de oude; `null` haalt een veld weg. `raw_metadata` gaat er als geheel voor in de plaats. Staan er ook rechten in, dan gelden die |
| `_metadata_refresh` | vervangt alle metadata, en de rechten als het hele document erin staat. De tekst blijft, want die heeft hier geen opmaak |
| `_content_reuse` | niets: het document zelf volgt op `silver-ready` |

De tekst, de metadata en de rechten van een document hebben elk hun eigen versie. Haalt een wijziging het document in, dan blijft zij
toch gelden. Zijn twee opgaven van de rechten even oud, dan geldt besloten. Van een document dat er niet is, onthoudt Scholar daarom
wanneer het verdween of dichtging: in `data/ingest/merktekens.jsonl` staat een hash van het nummer, een tijdstip en of het open is, van
de laatste 200.000 documenten.

**Een document gaat open.** Het bericht daarover heeft geen tekst, en een besloten document bewaart Scholar standaard niet. Het
komt er dan pas in met het volgende volledige bericht; Herkomst telt hoeveel documenten daarop wachten. Wilt u ze er meteen in
hebben, zet dan `ingest.keepClosed` op het aantal besloten documenten dat Scholar mag bewaren. Hun tekst en metadata staan dan op het
volume van Scholar, buiten de zoekindex, de graaf en de API. Het volume moet daar groot genoeg voor zijn, en wie bij het
volume of een reservekopie kan, kan ze lezen. Zet u de waarde terug op 0, dan verdwijnen ze bij de volgende start.

Verandert u `ingest.rights` of `ingest.everyoneMarks`, dan verdwijnt bij de start wat niet meer voor iedereen is. Wat er door de
verandering bij mag, komt pas met een nieuw bericht.

## Waar u op let

- Pulsar bewaart elk bericht tot het abonnement `scholar` het gelezen heeft. Zet u de ingest uit, of haalt u een topic uit de lijst,
  verwijder dan ook het abonnement op dat topic, anders loopt de achterstand op de bus op.
- Het account van Scholar heeft op elk topic het recht `consume` nodig.
- Scholar houdt de teksten in het geheugen. `ingest.maxDocuments` staat standaard op 100.000; verhoog `resources.limits.memory` mee. De ingest-graaf wordt per gewijzigd document bijgewerkt en een eerder gevulde kennisgraaf op een blijvend volume hoeft bij herstart niet opnieuw gevuld te worden.
- Documenten van de bus zijn nog geen bron voor de wiki.

## Een publicatie die Scholar al kent

Staat het adres (`url`) van een document ook bij een publicatie in de vaste verzameling, dan hangt het af van de tekst:

- **Met bladzijdenummers** (`<!-- pagina N -->`), zoals Aanvoer ze stuurt (`docs/aanvoer.md`): de tekst komt bij die publicatie te staan. Zij
  wordt dan te lezen, te doorzoeken en te bevragen, en staat niet twee keer in de resultaten. De gegevens blijven die van de vaste
  verzameling. Had Scholar de tekst al, dan verandert er niets. Dit geldt ook voor een publicatie die zichzelf vertrouwelijk
  noemt: wat uw organisatie op de bus zet, is in uw Scholar te lezen.
- **Zonder bladzijdenummers**: het document staat apart in Scholar, met een verwijzing naar de publicatie als andere versie. Een citaat met een
  bladzijde zou anders naar de verkeerde plek wijzen.

## Proberen op uw eigen machine

`deploy/helm/lokaal/pulsar.sh` zet Scholar neer met een Pulsar, Pulsar Console en de webapp Aanvoer, en laat
Scholar de topics `silver-ready` en `partial-updates` in `persistent://public/default` lezen. `stub.sh` zet er echte publicaties van scholar.indentia.ai op,
alleen die met een CC BY- of CC0-licentie, plus één verzonnen besloten document dat Scholar hoort te weigeren.

```sh
sh deploy/helm/lokaal/pulsar.sh
sh deploy/helm/lokaal/stub.sh --aantal 40
sh deploy/helm/lokaal/stub.sh --weg tno-1032279                  # een grafsteen
sh deploy/helm/lokaal/stub.sh --dicht tno-1032276                # alleen de rechten: het document verdwijnt
sh deploy/helm/lokaal/stub.sh --open tno-1032276 besloten-proef  # en is er weer, met het verzonnen document erbij
sh deploy/helm/lokaal/stub.sh --titel tno-1032276 "Anders"       # alleen de metadata
```

Pulsar Console staat op <http://localhost:8482>; u meldt zich aan met een proefaccount. Anderen hebben Pulsar Console niet nodig:
de chart leest elke Pulsar die er al is.

Pulsar Console 2.2 bewaart zijn gegevens in IndentiaDB, in dezelfde databank als Scholar, met een eigen token. IndentiaDB Community
kan de leesrol niet tot bepaalde grafen beperken. Daarom staan de vrije SPARQL-vragen van Scholar dan uit, ook voor de assistent
(`SCHOLAR_GRAAF_GEDEELD=1`); de RDF-bladeraar toont alleen de grafen van Scholar. Het token van de Console mag in de hele databank
schrijven. Had u de proef al met versie 1, dan begint de Console leeg en blijft het
oude volume `pulsarconsole-data` staan tot u het weggooit (`kubectl -n scholar delete pvc pulsarconsole-data`). De berichten in
Pulsar blijven bewaard.

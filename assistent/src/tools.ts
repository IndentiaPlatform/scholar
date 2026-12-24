// De tools zoals het model ze ziet: naam, uitleg en invoer. Het werk zelf staat in server/gereedschap.ts.
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type, type TSchema } from '@sinclair/typebox';
import { GRAFIEKEN } from '../../shared/gesprek.ts';
import { codefouten } from './code.ts';
import * as g from '../../server/gereedschap.ts';
import { leesWiki, schrijfWikiArtikel } from '../../server/gereedschap-wiki.ts';
import { HttpError } from '../../server/http.ts';
import { BEWERKINGEN, DIMENSIES, METINGEN, VERBANDEN } from '../../server/telling.ts';

const keuze = (l: readonly string[], description?: string) => Type.String({ enum: [...l], ...(description ? { description } : {}) });
const optie = Type.Optional;
/** Met een berichtenbus is er een vierde bron, onder de naam die de beheerder koos (docs/ingest.md). */
const INSTITUUT = optie(Type.Array(keuze(['TNO', 'MARIN', 'NLR', ...(process.env.INGEST_PORT?.trim() ? [process.env.INGEST_NAAM?.trim() || 'Eigen'] : [])]), { maxItems: 4 }));
const SOORT = optie(Type.Array(keuze(['rapport', 'artikel', 'vakblad', 'congresbijdrage', 'proefschrift', 'presentatie', 'hoofdstuk', 'boek', 'overig']), { maxItems: 9 }));
const BEGRIP = optie(Type.Array(Type.String({ maxLength: 60 }), { maxItems: 12, description: 'id\'s van begrippen, bijvoorbeeld "waterstof"; zie lees_begrip' }));
const JAAR = (d: string) => optie(Type.Integer({ minimum: 1900, maximum: 2100, description: d }));
const ID = (d: string) => Type.String({ minLength: 1, maxLength: 200, description: d });
const TITEL = Type.String({ minLength: 3, maxLength: 140, description: 'korte titel in gewone taal' });
const TOELICHTING = optie(Type.String({ maxLength: 900, description: 'wat er te zien is en wat het niet laat zien, in hooguit drie zinnen' }));
const VERVANGT = optie(Type.String({ pattern: '^r\\d+$', description: 'id van het resultaat dat dit verbetert, bijvoorbeeld r2' }));
const FILTER = optie(Type.Object({ vraag: optie(Type.String({ maxLength: 300, description: 'alleen publicaties die op deze zoekvraag passen' })), instituut: INSTITUUT, soort: SOORT, begrip: BEGRIP, auteur: optie(Type.String({ maxLength: 80 })), van: JAAR('vanaf dit jaar'), tot: JAAR('tot en met dit jaar') }));

const ALS_TABEL = optie(Type.String({ minLength: 3, maxLength: 140, description: 'geef een titel op om alle treffers als tabel te bewaren (g1, g2, …) voor een grafiek of weergave' }));
const SCHEMA_GRAAF = `Voorbeeld: SELECT ?citaat ?jaar WHERE { GRAPH <https://id.indentia.ai/sources/_/scholar> { ?u a isch:Claim ; isch:quotation ?citaat ; prov:wasQuotedFrom ?w . ?w isch:year ?jaar } } LIMIT 50. Zonder GRAPH vindt u niets.
Klassen en eigenschappen (alles in GRAPH <https://id.indentia.ai/sources/_/scholar>, prefixen worden vanzelf toegevoegd):
isch:Publication: dcterms:title, isch:year, isch:institute ("TNO"|"MARIN"|"NLR", zonder taal), isch:kind, dcterms:subject (skos:Concept), isch:authorName/foaf:name, cito:cites, dcterms:hasVersion, dcterms:abstract
isch:Claim: isch:quotation, isch:page, isch:kind (bevinding|verwachting|aanbeveling|aanname), isch:hedged, isch:quantified, prov:wasQuotedFrom (publicatie), dcterms:subject
isch:Proposition (stelling): skos:prefLabel, isch:theme, isch:summary, dcterms:subject
isch:Assessment: rdf:reifies <<( ?claim cito:supports|cito:disputes ?stelling )>>, isch:strength (1..3), isch:independenceGroup, isch:counts, isch:year, isch:caveat, dcterms:replaces
isch:TermDescription (begrip in een rapport, via ?concept isch:describedIn): isch:quotation, isch:page, isch:defining, isch:occurrences, isch:generatedDescription, prov:wasQuotedFrom
isch:MetadataReading: isch:field, isch:reading, isch:verbatim, isch:comparedWithCatalogue, isch:catalogueValue, prov:wasDerivedFrom
skos:Concept: skos:prefLabel (@nl en @en), skos:altLabel, skos:broader, skos:related. IRI: <https://id.indentia.ai/glossary/term/_/scholar/waterstof>
isch:EffectChain met isch:Effect, isch:Measure, isch:Hypothesis (isch:cause, isch:effect, isch:dependsOn, isch:testedBy), isch:Assumption, isch:Observation (isch:value, isch:modelled), isch:Decision, isch:Lesson, elk met isch:partOf en skos:prefLabel`;

/** Tools die iets aan de gebruiker laten zien; de rest leest of rekent. */
export const MAAKT = /^(toets|maak|schrijf)_/;
/** Alle waarden los onder elkaar, voor de controle op getallen. In JSON leest [2000,214] als één getal. */
export const waarden = (v: unknown): string => (v === null || typeof v !== 'object' ? String(v) : Object.values(v).map(waarden).join('\n'));
/** Na zoveel mislukte, lege of herhaalde aanroepen op rij gaat een tool dicht; anders probeert het model eindeloos varianten. */
const VRUCHTELOOS = 3;
export interface ToolUit { ok: boolean; gevonden?: number }
/** Zoveel tekst krijgt het model van één aanroep. Passages en bladzijden mogen meer, want die zijn het bewijs. */
export const tekstVan = (data: unknown, max = 24_000): string => { const t = JSON.stringify(data); return t.length > max ? `${t.slice(0, max)}… [ingekort: vraag gerichter]` : t; };
const RUIM = /^(zoek_passages|lees_bladzijden|maak_effectketen)$/;

export function maakTools(w: g.Werkruimte, na: (tekst: string, sleutels: string[]) => void, stop?: AbortSignal, dicht = new Set<string>()): AgentTool<any>[] {
  const gedaan = new Set<string>(), koppen = new Map<string, number>(), vruchteloos = new Map<string, number>();
  const t = <S extends TSchema>(name: string, label: string, description: string, parameters: S, doe: (p: any) => g.Uit | Promise<g.Uit>): AgentTool<any> => ({
    name, label, description, parameters,
    execute: async (_id: string, p: unknown) => {
      // Wie iets maakt mag vaker proberen: daar helpt de foutmelding echt.
      const telMis = () => { const n = (vruchteloos.get(name) ?? 0) + 1; vruchteloos.set(name, n); if (n >= VRUCHTELOOS * (MAAKT.test(name) ? 2 : 1)) dicht.add(name); };
      try {
        if (dicht.has(name)) throw new HttpError(400, 'ongeldig', `${name} is in deze vraag niet meer beschikbaar, omdat het steeds niets opleverde. Maak het gevraagde met de tabellen die er zijn, of antwoord met wat u heeft en zeg wat ontbreekt.`);
        const zelfde = `${name} ${JSON.stringify(p)}`;
        if (gedaan.has(zelfde)) throw new HttpError(400, 'ongeldig', 'Deze aanroep deed u al en gaf hetzelfde. Zoek met andere woorden of geef het antwoord met wat u heeft.');
        // Eén keer verbeteren mag; daarna draait het model in een kring en komt de rest niet af.
        const kop = MAAKT.test(name) ? `${name} ${String((p as { titel?: string }).titel ?? '').toLowerCase()}` : '', keer = koppen.get(kop) ?? 0;
        if (kop && keer >= 2) throw new HttpError(400, 'ongeldig', 'Dit staat al in beeld en is al een keer verbeterd. Laat het zo en maak af wat nog ontbreekt.');
        const u = await doe(p);
        if (kop) koppen.set(kop, keer + 1);
        gedaan.add(zelfde); if (u.gevonden === 0) telMis(); else vruchteloos.set(name, 0);
        const tekst = tekstVan(u.data, RUIM.test(name) ? undefined : 14_000);
        na(waarden(u.data), u.sleutels ?? []);
        return { content: [{ type: 'text' as const, text: tekst }], details: { ok: true, gevonden: u.gevonden } satisfies ToolUit };
      } catch (e) {
        // Een afgewezen aanroep is informatie voor het model; een onverwachte fout niet.
        telMis();
        if (e instanceof HttpError) console.warn(`assistent: ${name} afgewezen (${e.code})`); else console.error(`assistent: tool ${name}:`, e);
        const text = JSON.stringify({ fout: e instanceof HttpError ? e.message : 'Deze tool werkte niet. Probeer een andere weg.' });
        return { content: [{ type: 'text' as const, text }], details: { ok: false } satisfies ToolUit };
      }
    },
  });
  return [
    t('zoek_passages', 'In de teksten zoeken', `Zoek op betekenis in de volledige tekst van de ${w.passages.meta.rapporten} gelezen rapporten, en in titel en samenvatting van de rest. Noemt u publicaties met tekst_te_lezen, dan komt ook van die publicaties de volledige tekst erbij. De beste weg naar een feit, getal, definitie of uitleg. Geef per feit één zelfstandige zoekvraag, in het Nederlands en het Engels; meer feiten tegelijk mag. Met publicaties zoekt u binnen bepaalde rapporten. Verwijs naar het veld "bron".`,
      Type.Object({ vragen: Type.Array(Type.Object({ nl: Type.String({ minLength: 3, maxLength: 300 }), en: Type.String({ maxLength: 300 }) }), { minItems: 1, maxItems: 4 }), publicaties: optie(Type.Array(ID('id van een publicatie'), { maxItems: 12 })), instituut: INSTITUUT, van: JAAR('vanaf dit jaar'), tot: JAAR('tot en met dit jaar'), maximaal: optie(Type.Integer({ minimum: 1, maximum: 16, description: 'standaard 10' })) }), p => g.zoekPassages(w, p, stop)),
    t('lees_bladzijden', 'Bladzijden lezen', 'De tekst van een tot vier bladzijden achter elkaar uit een publicatie met tekst_te_lezen. Voor de context rond een passage, een tabel die doorloopt of een hoofdstuk.',
      Type.Object({ publicatie: ID('id van de publicatie'), van: Type.Integer({ minimum: 1, maximum: 2000, description: 'eerste bladzijde' }), tot: optie(Type.Integer({ minimum: 1, maximum: 2000, description: 'laatste bladzijde' })) }), p => g.leesBladzijden(w, p)),
    t('zoek_publicaties', 'Publicaties zoeken', 'Zoek publicaties van TNO, MARIN en NLR op woorden en begrippen, om te weten wat er is. Voor wat erin staat: zoek_passages. "exacte woorden" tussen aanhalingstekens, auteur:naam, -woord sluit uit. Geeft id, titel, jaar en een fragment; lees daarna de publicatie, zoek uitspraken, of zoek met zoek_passages in de volledige tekst als tekst_te_lezen waar is.',
      Type.Object({ vraag: Type.String({ maxLength: 300 }), instituut: INSTITUUT, soort: SOORT, begrip: BEGRIP, van: JAAR('vanaf dit jaar'), tot: JAAR('tot en met dit jaar'), alleen_volledig: optie(Type.Boolean({ description: 'alleen de vooraf doorgewerkte rapporten; meestal niet nodig' })), nieuwste_eerst: optie(Type.Boolean()), maximaal: optie(Type.Integer({ minimum: 1, maximum: 500, description: 'standaard 12, hoogstens 30; als tabel hoogstens 500' })), als_tabel: ALS_TABEL }), p => g.zoekPublicaties(w, p)),
    t('lees_publicatie', 'Publicatie lezen', 'Eén publicatie: samenvatting, de letterlijke uitspraken met paginanummer, verwijzingen en de stellingen waarin zij bewijs is.', Type.Object({ id: ID('id uit zoek_publicaties') }), p => g.leesPublicatie(w, p)),
    t('zoek_uitspraken', 'Uitspraken zoeken', 'Zoek op woorden in de letterlijke zinnen die Scholar uit de publicaties haalde, elk met pagina en soort (bevinding, verwachting, aanbeveling, aanname). Voor bewijs voor een stelling, tegenspraak en overzichten van citaten. Met als_tabel wordt het een tabel met citaat, soort, instituut, jaar, pagina, publicatie, uitspraak en werk: gebruik dat voor een tijdlijn of overzicht van citaten. OR bestaat niet: zoek elke formulering apart, en vul de tabel aan met bij.',
      Type.Object({ vraag: Type.String({ minLength: 2, maxLength: 300 }), soort: optie(Type.Array(keuze(['bevinding', 'verwachting', 'aanbeveling', 'aanname']), { maxItems: 4 })), instituut: INSTITUUT, maximaal: optie(Type.Integer({ minimum: 1, maximum: 200, description: 'standaard 20, hoogstens 40; als tabel hoogstens 200' })), als_tabel: ALS_TABEL, bij: optie(Type.String({ pattern: '^g\\d+$', description: 'met als_tabel: vul deze eerdere tabel met uitspraken aan, zonder dubbelen' })) }), p => g.zoekUitspraken(w, p)),
    t('lees_stelling', 'Stellingen lezen', 'Zonder id: alle stellingen met hun gewogen status. Met id: het bewijs voor en tegen, wat meetelt en waarom, en de status door de jaren.', Type.Object({ id: optie(ID('id van de stelling')) }), p => g.leesStelling(w, p)),
    t('lees_effectketen', 'Effectketen lezen', 'De effectketens van de redactie. Zonder id: welke er zijn. Met id: maatregelen, effecten, hypothesen, aannames, indicatoren met waarden, besluiten en lessen.', Type.Object({ id: optie(ID('id van de keten')) }), p => g.leesKeten(w, p)),
    t('maak_effectketen', 'Effectketen maken', `Haal uit een tot ${g.KETEN_MAX} gekozen publicaties een effectketen: welke maatregel leidt tot welk effect, met welk bewijs voor en tegen, op welke aannames, met welke waarden. Voor vragen als "wat werkt", "wat levert dit op", "waar rust dit op" over publicaties. Zoek eerst welke publicaties erover gaan. Duurt tot een halve minuut. Verwijs naar het veld "bron" bij het bewijs, en naar de hele keten met keten:ID of keten:ID1/ID2.`,
      Type.Object({ publicaties: Type.Array(ID('id van een publicatie'), { minItems: 1, maxItems: g.KETEN_MAX }) }), p => g.maakKeten(w, p, stop)),
    t('lees_begrip', 'Begrippen lezen', 'Zonder id: de vaste begrippenlijst met aantallen publicaties. Met id: ruimere, smallere en verwante begrippen, of bij een begrip uit zoek_begrippen alles wat de rapporten erover zeggen.', Type.Object({ id: optie(ID('id of naam van het begrip')) }), p => g.leesBegrip(w, p)),
    t('zoek_begrippen', 'Begrippen en definities zoeken', 'Zoek begrippen, afkortingen en definities die Indentia Lexicon in de volledig gelezen rapporten vond, met citaat en pagina per rapport. Een omschrijving door het taalmodel is geen citaat; noem haar ook zo. Met publicatie krijgt u de begrippen van één rapport. Met als_tabel wordt het een tabel (begrip, uitleg, instituut, jaar, pagina, keer genoemd).',
      Type.Object({ vraag: optie(Type.String({ maxLength: 200 })), publicatie: optie(ID('id van een publicatie')), alleen: optie(keuze(['letterlijk', 'meer', 'afkorting'], 'letterlijk: het rapport legt het begrip zelf uit; meer: in meer dan één rapport; afkorting: met afkorting')), maximaal: optie(Type.Integer({ minimum: 1, maximum: 500 })), als_tabel: ALS_TABEL }), p => g.zoekBegrippen(w, p)),
    t('lees_metadata', 'Metadata lezen', 'Metadata die Lexicon in het rapport zelf las (titel, auteurs, datum, nummer, opdrachtgever, rubricering, divisie, trefwoorden), naast wat het instituut op zijn site vermeldt. Met alleen_verschillen ziet u waar die twee van elkaar afwijken.',
      Type.Object({ publicatie: optie(ID('id van een publicatie')), alleen_verschillen: optie(Type.Boolean()), als_tabel: ALS_TABEL }), p => g.leesMetadata(w, p)),
    t('mijn_bibliotheek', 'Uw bibliotheek lezen', 'De publicaties die deze gebruiker zelf bewaarde, met labels en notities.', Type.Object({}), () => g.mijnBibliotheek(w)),
    t('tel', 'Tellen', 'Tel publicaties of uitspraken per een of twee dimensies, over het hele corpus of een selectie. Maakt een tabel (g1, g2, …) voor grafieken. "maximaal" houdt de grootste waarden van de eerste dimensie over.',
      Type.Object({ titel: TITEL, over: keuze(['publicaties', 'uitspraken']), per: Type.Array(keuze(DIMENSIES), { minItems: 1, maxItems: 2 }), meting: optie(keuze(METINGEN, 'aantal (standaard), of voor publicaties de som van verwijzingen of paginas')), filter: FILTER, maximaal: optie(Type.Integer({ minimum: 1, maximum: 500 })) }), p => g.telling(w, p)),
    t('verbanden', 'Verbanden zoeken', 'Maak een netwerktabel (van, naar, aantal): auteurs die samen schreven, begrippen die samen voorkomen, of publicaties die naar elkaar verwijzen.',
      Type.Object({ titel: TITEL, soort: keuze(VERBANDEN), filter: FILTER, maximaal: optie(Type.Integer({ minimum: 5, maximum: 300, description: 'aantal sterkste verbanden, standaard 80' })) }), p => g.netwerk(w, p)),
    t('reken', 'Rekenen', 'Reken op een getalkolom van een tabel; maakt een nieuwe tabel. aandeel is in procenten. Met "per" gebeurt het binnen elke groep, bijvoorbeeld het aandeel per jaar.',
      Type.Object({ titel: TITEL, gegevens: ID('tabel, bijvoorbeeld g1'), bewerking: keuze(BEWERKINGEN), kolom: Type.String({ maxLength: 80 }), per: optie(Type.String({ maxLength: 80 })) }), p => g.reken(w, p)),
    t('vraag_graaf', 'Graaf bevragen', `Stel een alleen-lezen SPARQL 1.2-vraag (SELECT of ASK) als de andere tools tekortschieten. De uitkomst wordt een tabel.\n${SCHEMA_GRAAF}`,
      Type.Object({ titel: TITEL, sparql: Type.String({ minLength: 10, maxLength: 4000 }) }), p => g.vraagGraaf(w, p)),
    t('verzamel_waarden', 'Waarden verzamelen', 'Maak een tabel met cijfers die u uit gelezen passages, bladzijden of citaten overneemt, voor een grafiek of weergave (voor een lijst citaten: zoek_uitspraken met als_tabel). Elke rij hangt aan één bron; elk getal moet daar letterlijk staan. Laat weg wat u niet zeker leest. De bron komt er vanzelf bij, in de kolommen bron en vindplaats.',
      Type.Object({ titel: TITEL, kolommen: Type.Array(Type.String({ minLength: 1, maxLength: 60 }), { minItems: 1, maxItems: 8 }), rijen: Type.Array(Type.Object({ bron: ID('sleutel uit het veld bron, bijvoorbeeld bladzijde:ID/12 of uitspraak:ID'), waarden: Type.Array(Type.Union([Type.Number(), Type.String({ maxLength: 200 })]), { minItems: 1, maxItems: 8 }) }), { minItems: 1, maxItems: 60 }) }), p => g.verzamelWaarden(w, p)),
    t('lees_resultaat', 'Eerder resultaat lezen', 'Lees een eerder resultaat (r1) of een tabel (g1) uit dit gesprek terug, ook de code van een weergave.', Type.Object({ id: Type.String({ pattern: '^(resultaat:)?[gr]\\d+$' }) }), p => g.leesResultaat(w, p)),
    t('toets_stelling', 'Stelling toetsen', 'Leg een stelling voor met bewijs voor en tegen. U geeft per uitspraak de houding en de kracht; de rekenkern weegt en geeft de status. De gebruiker beslist of de stelling wordt overgenomen.',
      Type.Object({ tekst: Type.String({ minLength: 15, maxLength: 240, description: 'een zin die waar of onwaar kan zijn' }), toelichting: TOELICHTING, vervangt: VERVANGT, bewijs: Type.Array(Type.Object({ uitspraak: ID('id van een gelezen uitspraak'), houding: keuze(['steunt', 'weerspreekt']), kracht: keuze(['weak', 'moderate', 'strong'], 'weak: zijdelings of met voorbehoud; moderate: direct, uit model of kleine studie; strong: direct en gemeten'), let_op: optie(Type.String({ maxLength: 300 })) }), { minItems: 1, maxItems: 20 }) }), p => g.toetsStelling(w, p)),
    t('maak_grafiek', 'Grafiek maken', 'Toon een tabel als grafiek. x is de categorie of tijd, y het getal; reeks splitst in kleuren. Bij warmtekaart en netwerk zijn x en y categorieën en is waarde het getal. Tijd: lijn. Vergelijken: liggende-staaf. Deel van geheel door de tijd: gestapeld. Twee kenmerken: warmtekaart. Losse cijfers of citaten: tabel.',
      Type.Object({ titel: TITEL, toelichting: TOELICHTING, soort: keuze(GRAFIEKEN), gegevens: ID('tabel, bijvoorbeeld g1'), x: optie(Type.String({ maxLength: 80 })), y: optie(Type.String({ maxLength: 80 })), reeks: optie(Type.String({ maxLength: 80 })), waarde: optie(Type.String({ maxLength: 80 })), label: optie(Type.String({ maxLength: 80, description: 'kolom met de naam van een punt (spreiding)' })), eenheid: optie(Type.String({ maxLength: 40 })), vervangt: VERVANGT }), p => g.maakGrafiek(w, p)),
    t('maak_weergave', 'Weergave bouwen', `Bouw een eigen interactieve weergave met d3 v7 als maak_grafiek niet genoeg is: een tijdlijn, kaart van begrippen, animatie, simulatie, vergelijker, zoekbaar overzicht. De pagina heeft geen netwerk.
Beschikbaar in js: d3; GEGEVENS.g1 is een array van objecten met de kolomnamen als sleutel; doel is het element waarin u tekent; KLEUREN is een vaste reeks van acht kleuren voor categorieën; KLEUR heeft tekst, zacht, rand, vlak, accent en reeks (functie 0..1 voor licht naar donker); breedte() geeft de actuele breedte; bijMaat(f) roept f aan bij de start en als de breedte wijzigt; openBron('werk:ID') opent een bron als de gebruiker klikt.
Teken met viewBox of breedte(), werk op 360 en op 1000 pixels breed, kies het aantal tikken naar de breedte (as.ticks(breedte()/70)) zodat jaartallen niet over elkaar vallen, geef uitleg bij aanwijzen (hover) en zet assen, eenheden en een legenda neer. De pagina bestaat in licht en donker: gebruik in css alleen var(--tekst), var(--zacht), var(--rand), var(--vlak) en var(--accent), nooit een eigen kleurcode; ook assen van d3 volgen die kleuren. Tekst in het Nederlands. Animaties hebben een knop om te stoppen. Koppel knoppen met addEventListener; onclick-attributen werken niet. Zet nooit eigen getallen in de code.`,
      Type.Object({ titel: TITEL, toelichting: TOELICHTING, gegevens: Type.Array(Type.String({ pattern: '^g\\d+$' }), { minItems: 1, maxItems: 6 }), html: optie(Type.String({ maxLength: 20000, description: 'inhoud van het element doel, zonder script' })), css: optie(Type.String({ maxLength: 20000 })), js: Type.String({ minLength: 20, maxLength: 50000 }), vervangt: VERVANGT }), p => g.maakWeergave(w, p, codefouten)),
    t('schrijf_rapport', 'Rapport schrijven', 'Schrijf een onderzoeksverslag in Markdown dat de gebruiker kan bewaren en downloaden. Verwijs met [tekst](werk:ID) of [tekst](uitspraak:ID) en neem een resultaat op met een eigen regel ![titel](resultaat:r1). Opbouw: antwoord, bevindingen met bron, wat ertegen pleit, wat onbekend is, werkwijze.',
      Type.Object({ titel: TITEL, toelichting: TOELICHTING, tekst: Type.String({ minLength: 200, maxLength: 24000 }), vervangt: VERVANGT }), p => g.schrijfRapport(w, p)),
    ...(w.wiki ? [
      t('lees_wiki', 'Wiki lezen', 'De wiki van Scholar: artikelen waarvan elke zin een letterlijk citaat draagt. Zonder invoer: alle artikelen, wat nog ontbreekt en waar bronnen elkaar tegenspreken. Met artikel: de zinnen met hun citaten. Met vraag: zinnen die erop passen. De wiki is afgeleid werk en geen bewijs: verwijs naar de uitspraak of publicatie eronder.',
        Type.Object({ artikel: optie(ID('id van een artikel, bijvoorbeeld duurzame-kerosine')), vraag: optie(Type.String({ minLength: 2, maxLength: 200 })) }), p => leesWiki(w, p)),
      t('schrijf_wiki_artikel', 'Wiki-artikel schrijven', 'Schrijf een artikel voor de wiki als concept. Elke zin zegt één ding, in eigen woorden, en draagt één of meer uitspraken die samen de hele zin dekken; elk getal in de zin staat letterlijk in zo\'n citaat. Neem voorbehoud over: een verwachting blijft een verwachting. Schrijf zes tot twaalf zinnen onder twee tot vier kopjes; een langer artikel wordt afgekapt, dus de rest komt later als aanvulling. Met artikel vult u een bestaand artikel aan; schrijf dan alleen wat er nog niet staat. De gebruiker legt het concept zelf voor aan de beoordelaars.',
        Type.Object({ titel: Type.String({ minLength: 3, maxLength: 80, description: 'het onderwerp, bijvoorbeeld "Waterstof"' }), beschrijving: Type.String({ minLength: 10, maxLength: 240, description: 'één zin die zegt waar het artikel over gaat, zonder getallen' }), soort: optie(keuze(['Begrip', 'Techniek', 'Beleid', 'Methode', 'Programma'])), artikel: optie(ID('id van het artikel dat u aanvult')), toelichting: TOELICHTING, vervangt: VERVANGT,
          secties: Type.Array(Type.Object({ kop: Type.String({ minLength: 2, maxLength: 80 }), zinnen: Type.Array(Type.Object({ tekst: Type.String({ minLength: 10, maxLength: 300 }), uitspraken: Type.Array(ID('id van een gelezen uitspraak'), { minItems: 1, maxItems: 3 }) }), { minItems: 1, maxItems: 8 }) }), { minItems: 1, maxItems: 4 }) }), p => schrijfWikiArtikel(w, p)),
    ] : []),
  ];
}
/** Wat de gebruiker ziet terwijl een tool loopt. */
export function omschrijf(naam: string, p: Record<string, any>): string {
  const kort = (x: unknown, n = 70) => { const s = String(x ?? ''); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
  switch (naam) {
    case 'zoek_passages': return `Gezocht in de teksten: ${(Array.isArray(p.vragen) ? p.vragen : []).map((v: any) => kort(v?.nl || v?.en, 60)).join('; ')}`;
    case 'lees_bladzijden': return `Bladzijde ${p.van}${p.tot && p.tot !== p.van ? ` tot en met ${p.tot}` : ''} gelezen`;
    case 'zoek_publicaties': return `Publicaties gezocht: ${kort(p.vraag)}`;
    case 'zoek_uitspraken': return `Uitspraken gezocht: ${kort(p.vraag)}`;
    case 'lees_publicatie': return 'Publicatie gelezen';
    case 'lees_stelling': return p.id ? 'Stelling gelezen' : 'Alle stellingen gelezen';
    case 'lees_effectketen': return p.id ? 'Effectketen gelezen' : 'Effectketens gelezen';
    case 'maak_effectketen': { const n = Array.isArray(p.publicaties) ? p.publicaties.length : 1; return `Effectketen gemaakt uit ${n} ${n === 1 ? 'publicatie' : 'publicaties'}`; }
    case 'lees_begrip': return p.id ? `Begrip gelezen: ${kort(p.id)}` : 'Begrippen gelezen';
    case 'zoek_begrippen': return p.vraag ? `Begrippen gezocht: ${kort(p.vraag)}` : 'Begrippen uit de rapporten gelezen';
    case 'lees_metadata': return 'Metadata uit de rapporten gelezen';
    case 'mijn_bibliotheek': return 'Uw bibliotheek gelezen';
    case 'tel': return `Geteld: ${kort(p.titel)}`;
    case 'verbanden': return `Verbanden gezocht: ${kort(p.titel)}`;
    case 'reken': return `Berekend: ${kort(p.titel)}`;
    case 'vraag_graaf': return `Graaf bevraagd: ${kort(p.titel)}`;
    case 'verzamel_waarden': return `Waarden uit citaten verzameld: ${kort(p.titel)}`;
    case 'lees_resultaat': return `Eerder resultaat gelezen: ${kort(p.id)}`;
    case 'toets_stelling': return `Stelling getoetst: ${kort(p.tekst)}`;
    case 'maak_grafiek': return `Grafiek gemaakt: ${kort(p.titel)}`;
    case 'maak_weergave': return `Weergave gebouwd: ${kort(p.titel)}`;
    case 'schrijf_rapport': return `Rapport geschreven: ${kort(p.titel)}`;
    case 'lees_wiki': return p.artikel ? `Wiki gelezen: ${kort(p.artikel)}` : p.vraag ? `Wiki doorzocht: ${kort(p.vraag)}` : 'Wiki gelezen';
    case 'schrijf_wiki_artikel': return `Wiki-artikel geschreven: ${kort(p.titel)}`;
    default: return naam.replaceAll('_', ' ');
  }
}

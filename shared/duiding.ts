// Wat een label betekent. Eén plek voor alle woorden die iets zeggen over bewijs, zekerheid of herkomst, zodat dezelfde uitleg op elke
// pagina staat en ook op /zekerheid. Elke uitleg volgt de regel die het label zet; verandert de regel, verander dan ook de zin hier.
import type { Status } from './engine.ts';
import type { Etiket } from './gesprek.ts';
import type { Aard, Bewijs, TermKort, UitspraakSoort, VeldOordeel } from './types.ts';
import type { Reden } from './weeg.ts';

export interface Duiding { naam: string; /** Wat het betekent. */ wat: string; /** Wat u er niet uit mag afleiden. */ niet?: string }

export const STATUS: Record<Status, Duiding> = {
  ondersteund: { naam: 'Ondersteund', wat: 'Er zijn minstens 3 punten aan bewijs voor, en geen bewijs tegen dat meetelt.', niet: 'Het is geen bewijs dat het altijd klopt. Nieuw onderzoek, of een publicatie die hier ontbreekt, kan de uitkomst veranderen.' },
  'zwak ondersteund': { naam: 'Zwak ondersteund', wat: 'Er is bewijs voor en geen bewijs tegen, maar het is te weinig om op te bouwen: 1 of 2 punten, terwijl er 3 nodig zijn.', niet: '“Zwak” gaat over hoeveel bewijs Scholar heeft. Het zegt niet dat het onderzoek slecht is of dat de bewering onjuist is.' },
  betwist: { naam: 'Betwist', wat: 'Er is bewijs voor en ook bewijs tegen. Scholar kiest dan geen kant, ook niet als één kant meer punten heeft.', niet: 'De twee kanten hoeven niet even sterk te zijn. Vergelijk de punten en lees de citaten.' },
  'zwak weersproken': { naam: 'Zwak weersproken', wat: 'Er is bewijs tegen en geen bewijs voor, maar het is te weinig om de bewering te verwerpen: 1 of 2 punten, terwijl er 3 nodig zijn.', niet: 'De bewering is dus niet weerlegd. Er is alleen reden om te twijfelen.' },
  weerlegd: { naam: 'Weerlegd', wat: 'Er zijn minstens 3 punten aan bewijs tegen, en geen bewijs voor dat meetelt.', niet: 'Dit geldt voor de publicaties in Scholar. Een bron die hier ontbreekt, kan iets anders zeggen.' },
  verondersteld: { naam: 'Verondersteld', wat: 'Er is nog geen bewijs dat meetelt, niet voor en niet tegen.', niet: 'Het betekent niet dat het onjuist is. Het is hier alleen nog niet getoetst.' },
};
export const PUNTEN = 'Zwak bewijs telt voor 1 punt, matig voor 2 en sterk voor 3. Rapporten uit dezelfde reeks of met hetzelfde rekenmodel tellen als één bron.';
const punt = (n: number) => `${n} ${n === 1 ? 'punt' : 'punten'}`;
/** De stand bij dit ene label. */
export const stand = (steun: number, tegen: number): string => (steun || tegen ? `Hier: ${steun ? punt(steun) : 'niets'} voor en ${tegen ? punt(tegen) : 'niets'} tegen.` : 'Hier: niets voor en niets tegen.');
export const WEEGSCHAAL: Duiding = { naam: 'Tegenspraak en steun', wat: 'Links staat het bewijs tegen, rechts het bewijs voor, in punten. Het streepje staat bij 3 punten: genoeg om iets te besluiten, als de andere kant leeg is.', niet: 'Het is geen percentage, en geen kans dat iets waar is.' };

export const AARD: Record<Aard, Duiding> = {
  meting: { naam: 'Gemeten', wat: 'Het citaat geeft een uitkomst die is gemeten, getest of waargenomen. In een effectketen telt dat voor 2 punten.', niet: 'Het zegt niet hoe goed of hoe vaak er is gemeten. Dat leest u in de publicatie.' },
  berekening: { naam: 'Berekend', wat: 'De uitkomst komt uit een rekenmodel, simulatie of analyse. In een effectketen telt dat voor 1 punt, minder dan een meting.', niet: 'Berekend is niet hetzelfde als onjuist. Of het klopt, hangt af van het model en van de gegevens die erin gingen.' },
  verwachting: { naam: 'Verwacht', wat: 'De publicatie verwacht iets, wil iets of beveelt iets aan, zonder er een uitkomst bij te geven. Daarom telt het niet mee.' },
};
export const AARD_HOE = 'Bij bewijs bepaalde een taalmodel dit, in twee rondes. Verschilden die, dan telt de voorzichtigste.';
export const BEREKEND: Duiding = { naam: 'Berekend, niet gemeten', wat: 'Deze waarden komen uit een rekenmodel of simulatie. Ze zijn niet in het echt gemeten.', niet: 'Ze kunnen goed kloppen, maar deze cijfers laten dat niet zelf zien. Daarom weegt een berekening lichter dan een meting.' };

export const KRACHT: Record<Bewijs['kracht'], Duiding> = {
  weak: { naam: 'Zwak bewijs', wat: 'Het citaat zegt maar weinig over de bewering, bijvoorbeeld omdat de uitkomst klein is of omdat het een inschatting is. Het telt voor 1 punt.' },
  moderate: { naam: 'Matig bewijs', wat: 'Het citaat zegt duidelijk iets over de bewering, maar met een beperking, bijvoorbeeld omdat het over één gebied of één proef gaat. Het telt voor 2 punten.' },
  strong: { naam: 'Sterk bewijs', wat: 'Het citaat gaat rechtstreeks over de bewering en is er duidelijk over. Het telt voor 3 punten.' },
};
export const KRACHT_HOE = 'Wie het bewijs toevoegde, schatte de kracht in: de redactie met hulp van AI, een gebruiker of de assistent. De kracht zegt niet hoe goed het onderzoek is.';
export const BEWIJS = {
  kracht: { naam: 'Kracht', wat: 'Hoeveel het citaat over de bewering zegt. Zwak telt voor 1 punt, matig voor 2 en sterk voor 3.' },
  koppeling: { naam: 'Koppeling', wat: 'Wie besloot dat dit citaat bij de stelling hoort. Bij “met kanttekening” staat boven dit blok waar u op moet letten.' },
  bron: { naam: 'Bron na te lopen', wat: 'Hoe makkelijk u de bron zelf kunt controleren.', niet: 'Het telt niet mee in de weging, want een goed vindbaar rapport kan ongelijk hebben.' },
  groep: { naam: 'Bron of model', wat: 'De reeks of het rekenmodel waar dit bewijs uit komt. Al het bewijs met dezelfde naam telt samen als één bron, en per kant telt alleen het sterkste stuk.' },
} satisfies Record<string, Duiding>;
export const REDEN: Record<Reden, Duiding> = {
  telt: { naam: 'Telt mee', wat: 'Dit bewijs zit in de uitkomst.' },
  'zelfde-groep': { naam: 'Telt niet extra', wat: 'Uit dezelfde reeks of hetzelfde rekenmodel telt al een stuk dat minstens even sterk is. Zo telt één onderzoek niet twee keer.' },
  vervangen: { naam: 'Vervangen', wat: 'Er is een nieuwere uitgave van hetzelfde onderzoek. Die telt mee, deze niet meer.' },
  'telt-niet': { naam: 'Ter informatie', wat: 'Dit citaat hoort bij het onderwerp, maar telt niet mee in de uitkomst. Het noemt de bewering bijvoorbeeld alleen, of geeft een verwachting zonder uitkomst.' },
  later: { naam: 'Bestond nog niet', wat: 'U kijkt met de kennis van een eerder jaar. Deze publicatie verscheen later en telt daarom nu niet mee.' },
  uitgezet: { naam: 'Door u uitgezet', wat: 'U heeft dit bewijs weggehaald om te zien of de uitkomst dan verandert. Alleen u ziet dat.' },
};

/** De kop boven een effect, zoals `beoordeel` in keten.ts hem maakt. */
export const EFFECT: Record<string, Duiding> = {
  Onderbouwd: { naam: 'Onderbouwd', wat: 'Minstens één hypothese onder dit effect heeft 3 punten steun of meer en geen tegenspraak, en er is geen bewijs tegen de aannames waar zij op rust.', niet: 'Het zegt niet hoe groot het effect is, en ook niet dat het overal optreedt.' },
  'Onderbouwd, maar een aanname wankelt': { naam: 'Onderbouwd, maar een aanname wankelt', wat: 'Er is genoeg steun, maar die rust op een aanname waar ook bewijs tegen is. Klopt die aanname niet, dan kan de onderbouwing wegvallen.' },
  'Bewijs voor en tegen': { naam: 'Bewijs voor en tegen', wat: 'De publicaties spreken elkaar tegen over dit effect. Scholar kiest geen kant; de citaten eronder laten beide kanten zien.' },
  'De bronnen spreken dit tegen': { naam: 'De bronnen spreken dit tegen', wat: 'Over dit effect is alleen bewijs tegen gevonden.', niet: 'Het geldt voor de gekozen publicaties. Met andere publicaties kan de uitkomst anders zijn.' },
  'Eerste aanwijzingen': { naam: 'Eerste aanwijzingen', wat: 'Er is wel steun, maar geen enkele hypothese heeft 3 punten of meer zonder tegenspraak. Vaak is er maar één bron of één berekening.', niet: 'Het is te vroeg om hierop te bouwen, maar ook te vroeg om het af te schrijven.' },
  'Nog niet onderbouwd': { naam: 'Nog niet onderbouwd', wat: 'De publicaties verwachten dit effect, maar geven er geen meting of berekening bij.', niet: 'Het zegt niet dat het effect uitblijft.' },
  'Nog niet aangetoond': { naam: 'Nog niet aangetoond', wat: 'Er is geen meting van voor en na de maatregel. Zonder die vergelijking is niet te zeggen of het effect er echt is.', niet: 'Het zegt niet dat de maatregel niet werkt.' },
  'geen verbetering waargenomen': { naam: 'Geen verbetering waargenomen', wat: 'De metingen na de start van de maatregel laten geen verbetering zien.' },
  'verbetering toeschrijving onzeker': { naam: 'Verbetering, oorzaak onzeker', wat: 'Er is een verbetering gemeten, maar toeval of een andere oorzaak kan die ook verklaren.' },
  'verbetering toeschrijving onbewezen': { naam: 'Verbetering, oorzaak onbewezen', wat: 'Er is een verbetering gemeten, maar er is nog te weinig bewijs dat de maatregel die veroorzaakte.' },
  'verbetering toeschrijving aannemelijk': { naam: 'Verbetering, oorzaak aannemelijk', wat: 'Er is een verbetering gemeten, en er is genoeg bewijs dat de maatregel daaraan bijdroeg.' },
};
export const KETEN = {
  opnieuw: { naam: 'Opnieuw bekijken', wat: 'Dit rust op een aanname die u heeft uitgezet. Zonder die aanname moet iemand opnieuw beoordelen of het nog klopt.' },
  weggevallen: { naam: 'Weggevallen', wat: 'U heeft deze aanname uitgezet om te zien wat er dan wankelt. Er wordt niets bewaard; zet het vinkje terug om haar weer mee te nemen.' },
  wankelt: { naam: 'Rust op een aanname die wordt tegengesproken', wat: 'Een van de aannames hiernaast heeft bewijs tegen zich. De hypothese kan genoeg steun hebben en toch vervallen als die aanname niet klopt.' },
  voorbeeld: { naam: 'Voorbeeld', wat: 'De redactie bedacht dit besluit om te laten zien wat er op de keten kan rusten. Het is geen besluit dat ergens is genomen.' },
} satisfies Record<string, Duiding>;

export const UITSPRAAK: Record<UitspraakSoort, Duiding> = {
  bevinding: { naam: 'Bevinding', wat: 'De auteurs zeggen wat hun onderzoek uitwees.' },
  verwachting: { naam: 'Verwachting', wat: 'De auteurs zeggen wat zij verwachten. Het is nog niet vastgesteld.' },
  aanbeveling: { naam: 'Aanbeveling', wat: 'De auteurs raden iets aan. Dat is een advies, geen uitkomst.' },
  aanname: { naam: 'Aanname', wat: 'De auteurs gaan hiervan uit om verder te kunnen rekenen of redeneren. Meestal is het in dit onderzoek niet getoetst.' },
};
export const UITSPRAAK_HOE = 'De computer koos dit op signaalwoorden in de zin. Dat gaat soms mis; lees bij twijfel de bladzijde.';
export const VOORZICHTIG: Duiding = { naam: 'Voorzichtig', wat: 'In de zin staat een woord dat ruimte laat, zoals “mogelijk”, “waarschijnlijk” of “may”. De auteurs zeggen het dus niet stellig.', niet: 'Het gaat over hoe de zin is geschreven, niet over de kwaliteit van het onderzoek.' };

export const TERM: Record<TermKort['soort'], Duiding> = {
  letterlijk: { naam: 'Het rapport zelf', wat: 'Een letterlijke zin uit het rapport die zegt wat het begrip is.', niet: 'Een ander rapport kan hetzelfde woord anders gebruiken.' },
  model: { naam: 'Taalmodel', wat: 'Een taalmodel omschreef het begrip op basis van het rapport. Het rapport zegt het zelf niet zo.', niet: 'Het is geen officiële definitie. Vergelijk het met de zin uit het rapport.' },
  zin: { naam: 'Zin uit het rapport', wat: 'Het rapport legt het begrip niet uit. Dit is een zin waarin het voorkomt.' },
  genoemd: { naam: 'Alleen genoemd', wat: 'Het rapport gebruikt het begrip zonder uitleg, bijvoorbeeld in een afkortingenlijst of een tabel.' },
};
export const VELD: Record<VeldOordeel, Duiding> = {
  gelijk: { naam: 'Gelijk aan de site', wat: 'Het rapport en de site van het instituut zeggen hetzelfde.' },
  vollediger: { naam: 'Preciezer dan de site', wat: 'Het rapport geeft meer dan de site van het instituut, bijvoorbeeld een volledige datum in plaats van een jaar.' },
  anders: { naam: 'Anders dan de site', wat: 'Het rapport en de site van het instituut zeggen iets anders.', niet: 'Het is niet altijd een leesfout: soms klopt de site niet. Kijk op de bladzijde die erbij staat.' },
  'alleen-document': { naam: 'Alleen in het rapport', wat: 'De site van het instituut noemt dit niet. Er is dus niets om het mee te vergelijken.' },
};
export const HERKOMST = {
  nietPrecies: { naam: 'Niet precies zo', wat: 'De waarde staat er niet letterlijk zo. De aangewezen plek komt het dichtst in de buurt.' },
  afgeleid: { naam: 'Afgeleid door het taalmodel', wat: 'Dit staat nergens letterlijk in het document. Een taalmodel leidde het af uit de tekst, zoals een onderwerp of een soort document.', niet: 'Behandel het als een voorstel, niet als iets wat de auteurs zeggen.' },
  verbeterd: { naam: 'Door u verbeterd', wat: 'U heeft deze waarde zelf aangepast.' },
  zelfcijfer: { naam: 'Zekerheid volgens het model zelf', wat: 'Het taalmodel geeft zichzelf dit cijfer bij elk veld dat het las.', niet: 'Het is geen gemeten kans dat het klopt.' },
  gelezen: { naam: 'Volledig gelezen', wat: 'Scholar doorzoekt de hele tekst van deze publicatie. Bij andere publicaties zoekt Scholar in de titel, de samenvatting en de onderwerpen.' },
  vasteLijst: { naam: 'Vaste lijst', wat: 'Dit begrip staat in de lijst waarmee Scholar zoekt. Zoekt u op het ene woord, dan vindt Scholar ook publicaties met een ander woord voor hetzelfde.' },
  woordenlijst: { naam: 'Woordenlijst', wat: 'Het rapport heeft een eigen lijst van begrippen of afkortingen, en dit begrip staat erin.' },
  lijktOp: { naam: 'Lijkt op', wat: 'De computer berekende dit uit de titel, de samenvatting en de onderwerpen.', niet: 'De auteurs verwijzen niet naar elkaar, tenzij dat er apart bij staat.' },
} satisfies Record<string, Duiding>;
export const MAAKSEL = {
  keten: { naam: 'Gemaakt door een taalmodel', wat: 'Een taalmodel las de publicaties en stelde de maatregelen, effecten en hypothesen voor. De citaten zijn letterlijk, en het oordeel volgt uit vaste regels.', niet: 'Geen mens heeft deze keten nagelezen.' },
  samenvatting: { naam: 'AI-samenvatting', wat: 'Een taalmodel schreef deze tekst. Achter elke zin staat waar die op rust.', niet: 'Het is niet de samenvatting van de auteurs, en geen mens heeft hem nagelezen.' },
  vertaling: { naam: 'Machinevertaling', wat: 'Een taalmodel vertaalde deze tekst. De computer controleerde alleen of de getallen gelijk bleven.', niet: 'Het is geen citaat. Lees bij twijfel het origineel.' },
  getallen: { naam: 'Getallen nakijken', wat: 'De computer vond in de vertaling een getal dat niet in het origineel staat, of andersom. Vergelijk ze voordat u het getal gebruikt.' },
  formules: { naam: 'Formules opnieuw opgebouwd', wat: 'Een model las deze formules van de bladzijde, of Scholar bouwde ze op uit de plek van elk teken in de PDF. Een gelezen formule staat er alleen als de tekens kloppen met die in de PDF, of als twee modellen los van elkaar hetzelfde lazen.', niet: 'Of elk teken op de goede hoogte staat, zoals een macht of een index, is niet nagekeken. Vergelijk een formule met de PDF voordat u ermee rekent.' },
} satisfies Record<string, Duiding>;
export const REGEL = {
  voldoet: { naam: 'Voldoet', wat: 'Alle gegevens van deze soort houden zich aan de regel links.', niet: 'Het gaat over de vorm, zoals een verplicht veld. Of de inhoud klopt, zegt het niet.' },
  fout: { naam: 'Voldoet niet', wat: 'Bij zoveel gegevens is de regel links niet gevolgd, bijvoorbeeld omdat een verplicht veld ontbreekt.' },
} satisfies Record<string, Duiding>;
export const ANTWOORD: Record<Etiket, Duiding> = {
  onderbouwd: { naam: 'Herleidbaar', wat: 'Elke verwijzing wijst naar een bron die in dit gesprek is gelezen, en elk getal staat in de gelezen gegevens.', niet: 'Of elke zin ook klopt met zijn bron, staat bij Zekerheid.' },
  geteld: { naam: 'Geteld in Scholar', wat: 'Dit rust op tellingen over alle publicaties, niet op losse bronnen. Elk getal staat in die tellingen.' },
  aangepast: { naam: 'Resultaat aangepast', wat: 'De assistent paste een resultaat uit dit gesprek aan en las daarvoor geen nieuwe bronnen.' },
  deels: { naam: 'Deels herleidbaar', wat: 'Een verwijzing is vervallen, of een getal staat niet in de gelezen gegevens. Controleer dat deel zelf.' },
  'zonder-verwijzing': { naam: 'Zonder verwijzing', wat: 'Er wordt naar geen enkele bron verwezen. Behandel het als onbewezen.' },
  'niets-gelezen': { naam: 'Niets gelezen', wat: 'Hiervoor is niets uit Scholar gelezen.' },
  vast: { naam: 'Vaste tekst', wat: 'Deze tekst staat vast. Er is geen taalmodel voor gebruikt.' },
  'geen-antwoord': { naam: 'Geen antwoord', wat: 'Er kwam geen antwoord.' },
};

/** Alles bij elkaar, voor het overzicht op /zekerheid. `id` is ook het anker. */
export const GROEPEN: readonly { id: string; naam: string; bij: string; hoe?: string; lijst: readonly Duiding[] }[] = [
  { id: 'uitkomst', naam: 'De uitkomst van een stelling, hypothese of aanname', bij: 'Volgt uit vaste regels. Er komt geen taalmodel aan te pas.', hoe: PUNTEN, lijst: [...Object.values(STATUS), WEEGSCHAAL] },
  { id: 'effect', naam: 'De kop bij een effect', bij: 'Staat in een effectketen, boven de hypothesen.', lijst: [...Object.values(EFFECT), ...Object.values(KETEN)] },
  { id: 'aard', naam: 'Gemeten, berekend of verwacht', bij: 'Staat bij bewijs en bij waarden in een effectketen.', hoe: AARD_HOE, lijst: [...Object.values(AARD), BEREKEND] },
  { id: 'bewijs', naam: 'Hoe een bewijsstuk telt', bij: 'Staat bij elk citaat onder een stelling.', hoe: KRACHT_HOE, lijst: [...Object.values(KRACHT), ...Object.values(REDEN), BEWIJS.koppeling, BEWIJS.bron, BEWIJS.groep] },
  { id: 'uitspraak', naam: 'Wat voor zin het is', bij: 'Staat bij uitspraken in de zoekresultaten en bij een publicatie.', hoe: UITSPRAAK_HOE, lijst: [...Object.values(UITSPRAAK), VOORZICHTIG] },
  { id: 'begrip', naam: 'Wie een begrip uitlegt', bij: 'Staat bij elk begrip.', lijst: [...Object.values(TERM), HERKOMST.vasteLijst, HERKOMST.woordenlijst] },
  { id: 'veld', naam: 'Metadata naast de site van het instituut', bij: 'Staat bij de velden die Lexicon in een rapport las.', lijst: [...Object.values(VELD), HERKOMST.nietPrecies, HERKOMST.afgeleid, HERKOMST.verbeterd, HERKOMST.zelfcijfer] },
  { id: 'gemaakt', naam: 'Gemaakt of gelezen door de computer', bij: 'Staat bij tekst die niet van de auteurs is, en bij wat Scholar zelf berekende.', lijst: [...Object.values(MAAKSEL), HERKOMST.gelezen, HERKOMST.lijktOp, ...Object.values(REGEL)] },
  { id: 'antwoord', naam: 'Bij een antwoord of rapport van de assistent', bij: 'Staat onder het antwoord en onder een resultaat.', lijst: Object.values(ANTWOORD) },
];
const PLEK = new Map(GROEPEN.flatMap(g => g.lijst.map(d => [d, g] as const)));
/** In welk deel van het overzicht deze uitleg staat, met de regel die voor het hele deel geldt. */
export const groepVan = (d: Duiding) => PLEK.get(d);
/** Deze staan in een deel met een vaste regel, maar die regel gaat niet over hen. */
const ZONDER = new Set<Duiding>([BEREKEND, ...Object.values(REDEN), ...Object.values(BEWIJS)]);
export const hoeVan = (d: Duiding) => (ZONDER.has(d) ? undefined : PLEK.get(d)?.hoe);
export const alsTekst = (d: Duiding, hier?: string) => [d.wat, hier, d.niet].filter(Boolean).join(' ');

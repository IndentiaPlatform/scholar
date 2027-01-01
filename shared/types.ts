// De vorm van de goudlaag (dataset/scholar.json.gz, gemaakt door pipeline/goud.py) en van de API.
import type { Gebied } from './gebied.ts';

/** De drie instituten, of de naam die de beheerder gaf aan wat er via de berichtenbus binnenkomt (docs/ingest.md). */
export type Instituut = 'TNO' | 'MARIN' | 'NLR' | (string & {});
/** Hiermee begint het nummer van een document dat via de berichtenbus binnenkwam. */
export const INGEST = 'ingest-';
export type Houding = 'steunt' | 'weerspreekt';
export type Kracht = 'weak' | 'moderate' | 'strong';
/** Een meting of proef, een berekening of model, of alleen een verwachting. */
export type Aard = 'meting' | 'berekening' | 'verwachting';
export type UitspraakSoort = 'bevinding' | 'verwachting' | 'aanbeveling' | 'aanname';

export interface Vergelijking {
  metatags: boolean; pdfKoppeling: boolean; max5mb: boolean; doorzoekbaar: boolean; robots: boolean;
  belemmeringen: string[]; openalex: string; citaties: number | null; zoeklink: string;
}
export type VerwijzingPlek = [pagina: number, waaraan: string];
export interface Werk {
  id: string; instituut: Instituut; titel: string; titelAlt?: string; auteurs?: string[]; datum: string; jaar: number;
  soort: string; taal: 'nl' | 'en'; samenvatting?: string; nummer?: string; trefwoorden?: string[]; url: string; pdf?: string; doi?: string;
  bron?: string; licentie?: string; sha256?: string; opgehaald: string; begrippen?: string[]; versies?: string[]; verwijst?: string[];
  volledig?: boolean; paginas?: number; pdfSha256?: string; pdfBytes?: number; tekstlaag?: boolean; vergelijking?: Vergelijking;
  /** Alleen bij een document van de berichtenbus: het begin van de tekst, als er geen samenvatting bij zat. */ begin?: string;
  /** Waar de verwijzing staat en waaraan zij is herkend (pipeline/verwijzingen.py). */ verwijstOp?: Record<string, VerwijzingPlek>;
  /** De bron gaf geen webadres; `url` is dan de eigen pagina in Scholar. */ zonderAdres?: true;
}
export interface Uitspraak {
  id: string; werk: string; pagina: number; citaat: string; soort: UitspraakSoort; stellig: boolean; getal: boolean; taal: 'nl' | 'en'; begrippen: string[];
  /** Alleen gekozen als bewijs bij een stelling: de soort is niet bepaald en de lijst met uitspraken noemt hem niet. */
  bewijs?: true;
}
export interface Begrip { id: string; nl: string; en: string; ook: string[]; ruimer: string | null; verwant: string[] }

export interface Bewijs {
  id: string; werk: string; pagina: number; citaat: string; houding: Houding; kracht: Kracht; groep: string;
  let_op?: string; vervangt?: string[]; telt?: boolean; jaar: number; taal: 'nl' | 'en'; uitspraak: string;
  /** Alleen in een keten die een taalmodel maakte: wat voor uitkomst het citaat geeft. */ aard?: Aard;
  /** Alleen bij een oordeel van een gebruiker. */
  door?: string; op?: string; eigen?: boolean;
}
export interface Stelling {
  id: string; thema: string; tekst: string; kern: string; begrippen: string[]; bewijs: Bewijs[];
  door?: string; op?: string; eigen?: boolean;
}
export interface Waarde { id: string; label: string; waarde: number; werk: string; pagina: number; citaat: string }
export interface Indicator { id: string; tekst: string; eenheid: string; effect: string; soort: 'model' | 'meting'; richting: 'lager' | 'hoger'; waarden: Waarde[] }
export interface Hypothese {
  id: string; tekst: string; soort: 'effect' | 'alternatief'; oorzaak: string; effect: string; stelling?: string; aannames: string[]; bewijs?: Bewijs[];
}
export interface Aanname { id: string; tekst: string; stelling?: string; bewijs?: Bewijs[] }
export interface Keten {
  id: string; titel: string; doel: string; kern: string;
  effecten: { id: string; tekst: string }[]; activiteiten: { id: string; tekst: string; jaar?: number }[];
  indicatoren: Indicator[]; hypothesen: Hypothese[]; aannames: Aanname[];
  besluiten: { id: string; tekst: string; op: string[]; bron?: Plek }[]; lessen: { id: string; tekst: string; op: string[] }[];
  /** Een taalmodel haalde deze keten uit de publicaties. Anders is hij van de redactie. */ gemaakt?: true;
}
/** Waar een letterlijk citaat staat. Pagina 0 is de samenvatting van de auteurs. */
export interface Plek { werk: string; pagina: number; citaat: string; taal: 'nl' | 'en' }
export interface BronsBron { bron: string; naam: string; adres: string; wijze: string; regels: number; sha256: string }
export interface Herkomst {
  brons: BronsBron[];
  zilver: { pdfs: number; paginas: number; zonderTekstlaag: string[]; verschovenPaginas: number };
  goud: Record<'werken' | 'samenvattingen' | 'uitspraken' | 'begrippen' | 'stellingen' | 'bewijs' | 'ketens' | 'citatenGecontroleerd' | 'verwijzingen', number>;
  vergelijking: { datum: string; rapporten: number };
}
export interface Dataset {
  versie: string; werken: Werk[]; uitspraken: Uitspraak[]; begrippen: Begrip[];
  stellingen: { toelichting: string; stellingen: Stelling[] }; ketens: { toelichting: string; ketens: Keten[] }; herkomst: Herkomst;
}
// ---- Wat Indentia Lexicon uit de gelezen rapporten haalde (dataset/uitgelezen.json.gz, gemaakt door pipeline/uitgelezen.ts)
/** Eén begrip in één document. Het citaat is de tekst van de pagina; de omschrijving is door een taalmodel geschreven. */
export interface TermIn {
  werk: string; pagina: number; citaat: string;
  /** Het citaat zegt zelf wat het begrip is. */
  bepaling: boolean; aantal: number; omschrijving?: string; taal?: 'nl' | 'en'; woordenlijst?: boolean;
}
export interface Term {
  id: string; nl: string; en?: string; ook: string[]; afkorting?: string;
  /** Alleen in het Engels gevonden; `nl` is dan de Engelse vorm. */
  zonderNl?: boolean;
  /** Hetzelfde begrip in de vaste begrippenlijst van Scholar. */
  begrip?: string;
  /** Komt vaker terug, heeft een afkorting of een bepaling; de rest staat er op verzoek bij. */
  kern: boolean; in: TermIn[];
}
export type VeldOordeel = 'gelijk' | 'vollediger' | 'anders' | 'alleen-document';
export interface Veld {
  veld: string; naam: string; waarde: string;
  /** Door het model zelf opgegeven, 0 tot 1. Geen gemeten betrouwbaarheid. */
  zekerheid?: number;
  /** De hele waarde staat letterlijk op `pagina`. */
  letterlijk: boolean; pagina?: number; fragment?: [string, string, string]; oordeel?: VeldOordeel; catalogus?: string; verschil?: string;
}
export interface UitgelezenWerk { id: string; velden: Veld[]; termen: number; vervallen: number; ruis: number; /** Er is geen vrije PDF; Lexicon las de tekst op de pagina van het instituut. */ bron?: 'pagina' }
export interface Uitgelezen { lexicon: string; model: string; werken: UitgelezenWerk[]; termen: Term[] }
/** Wie de publicatie uitgaf. Zonder `naam` noemt het instituut geen uitgever; `reeks` is dan het tijdschrift of congres. */
export interface Uitgever { naam?: string; instituut?: Instituut; met?: string[]; reeks?: string; /** `rapport`: gelezen op het titelblad. `lijst`: uit de publicatielijst van het instituut. */ uit: 'rapport' | 'lijst'; pagina?: number }
/** Eén regel in een lijst van begrippen. `uitleg` is een letterlijke bepaling, anders de omschrijving van het model, anders alleen een zin waarin het begrip staat. */
export interface TermKort {
  id: string; nl: string; en?: string; zonderNl?: boolean; afkorting?: string; begrip?: string; kern: boolean; rapporten: number; aantal: number;
  uitleg: string; soort: 'letterlijk' | 'model' | 'zin' | 'genoemd'; pagina: number; werk: string;
}
/** Een eigen document van een gebruiker, uitgelezen door Lexicon. De tekst zelf wordt niet bewaard. */
export type DocumentStaat = 'bezig' | 'klaar' | 'mislukt' | 'afgebroken';
export interface DocumentKort { id: string; naam: string; op: string; paginas: number; gelezen: number; staat: DocumentStaat; gedaan: number; delen: number; melding?: string; termen: number; velden: number; nagekeken: number }
export interface EigenTerm extends Term { /** Hetzelfde begrip in de gelezen rapporten. */ bekend?: string }
export interface EigenVeld extends Veld { bevestigd?: boolean; /** Wat Lexicon gaf, als de gebruiker het verbeterde. */ gelezen?: string }
export interface EigenDocument extends Omit<DocumentKort, 'termen' | 'velden'> { model: string; termen: EigenTerm[]; velden: EigenVeld[]; vervallen: number; ruis: number }
export interface UitlezenStatus { beschikbaar: boolean; reden?: string; maxTekens: number; maxDocumenten: number; documenten: DocumentKort[] }

export interface Woordindex { documenten: string[]; woorden: Record<string, number[][]> }

/** Het document van een publicatie (dataset/documenten.json). De kopie van de PDF is alleen voor de pipelines. Markdown en DocLang ontbreken zolang Docling hem nog niet omzette. */
export interface Bestand { bytes: number; sha256: string }
export interface DocumentMeta { id: string; paginas: number; /** De PDF bij het instituut. */ url?: string; /** De open licentie die het document zichzelf geeft (CC BY of CC0). Alleen dan staan er downloadknoppen. */ licentie?: string; /** Meest voorkomende paginabreedte in punten. */ breedte: number; blokken?: number; /** Het document noemt zichzelf vertrouwelijk of beperkt verspreidbaar: de tekst gaat niet naar een taalmodel. */ besloten?: true; /** Gelezen met tekstherkenning: de PDF heeft geen tekstlaag. */ ocr?: true; /** Bladzijden met een kapot lettertype, los gelezen met tekstherkenning. */ opnieuw?: number[]; /** Bladzijden die Docling niet aankon: alleen de tekst uit de PDF, zonder koppen en tabellen. */ kaal?: number[]; /** Zoveel formules en formuleregels zijn door een model van de bladzijde gelezen en gecontroleerd (pipeline/formules.py). */ formules?: number; /** Zoveel pagina's kregen het ontbrekende lettertype terug: Scholar las een herstelde kopie. */ hersteld?: number; docling?: Record<string, string>; pdf: Bestand; md?: Bestand; doclang?: Bestand; /** De kale tekstlaag per bladzijde, voor een document dat Docling nog niet omzette. */ tekst?: Bestand; /** De assistent en het samenvatten kunnen de tekst lezen. Vult de server in. */ leesbaar?: boolean; /** Kwam via de berichtenbus binnen: de tekst staat hier en er is geen PDF. */ ingest?: true; /** De bron gaf geen bladzijden; de nummers zijn delen van de tekst. */ delen?: true }

// ---- Samenvatten
export type PuntSoort = 'doel' | 'aanpak' | 'bevinding' | 'aanbeveling' | 'beperking';
/** Een kernpunt uit de volledige tekst: de zin is van het taalmodel, het citaat staat letterlijk op de pagina. `kern`: hoort bij de belangrijkste van het rapport. `ruim`: een deel van de zin staat niet in het citaat maar elders op die pagina. */
export interface Kernpunt { soort: PuntSoort; tekst: string; pagina: number; citaat: string; kern?: true; ruim?: true }
/** Waar een zin op steunt. Pagina 0 is de samenvatting van de auteurs. */
export interface Steun { werk: string; pagina: number; citaat: string; ruim?: true }
/** `uit` wijst naar plaatsen in `steun`. */
export interface SamenZin { tekst: string; uit: number[]; let_op?: string }
export interface SamenDeel { kop: string; zinnen: SamenZin[]; soort?: 'eens' | 'oneens' }
export interface Samenvatting {
  /** Alle gekozen publicaties, nieuwste eerst. */ werken: string[]; /** Waar de lezer op wilde letten. */ let?: string;
  kort: SamenZin[]; delen: SamenDeel[]; /** Bij een reeks: wat elke publicatie toevoegt. */ per?: { werk: string; zin: SamenZin }[]; steun: Steun[];
  basis: { volledig: string[]; samenvatting: string[]; niets: string[] };
  /** Zinnen die vervielen omdat er geen bron bij stond of omdat ze niet uit het citaat volgden. */ geschrapt: number;
  /** De tweede ronde heeft alle zinnen gelezen. */ nagekeken: boolean; model: string; op: string; ms: number;
}
export type SamenAntwoord = { staat: 'klaar'; samenvatting: Samenvatting } | { staat: 'bezig'; stap: string };
// ---- Effectketens uit gekozen publicaties
export interface KetenMaak {
  /** Alle gekozen publicaties, nieuwste eerst. */ werken: string[]; /** Waar de lezer op wilde letten. */ let?: string;
  /** Ontbreekt als er in de publicaties geen maatregel met een effect staat. */ keten?: Keten; reden?: string;
  basis: { volledig: string[]; samenvatting: string[]; niets: string[] }; /** Deden mee, maar er kwam niets van in de keten. */ stil: string[];
  /** Voorstellen van het taalmodel die vervielen: geen bron, een vreemd getal of niet wat er staat. */ geschrapt: number; model: string; op: string; ms: number;
}
export type KetenAntwoord = { staat: 'klaar'; gemaakt: KetenMaak; werken: Record<string, WerkKort> } | { staat: 'bezig'; stap: string };
/** Een regel in de lijst met ketens die al klaarliggen. */
export interface KetenKort { werk: string; titel: string; doel: string; maatregelen: number; effecten: number; hypothesen: number }
/** Hoogstens zoveel publicaties in één samenvatting of effectketen. */
export const MAX_REEKS = 25;
/** `keten:noordzee` is een keten van de redactie; `keten:nlr-1555/tno-12` is de keten uit die publicaties. */
export const ketenVraag = (id: string): { keten: string } | { werken: string } => (/^(tno|marin|nlr|ingest)-/.test(id) ? { werken: id.split('/').join(',') } : { keten: id });

// ---- API
export type Stuk = { t: string; m?: boolean };
export interface WerkKort {
  id: string; instituut: Instituut; /** Vakgebied, voor kleur en omslag. */ gebied: Gebied; titel: string; auteurs: string[]; /** Het instituut noemt geen auteurs, het document wel. */ auteursRapport?: string[]; jaar: number; datum: string; soort: string; taal: string; nummer?: string; bron?: string;
  url: string; pdf?: string; volledig: boolean; /** Scholar kent het document: de assistent kan erover antwoorden. */ document?: true; /** De tekst is hier te lezen. Anders leest men bij de bron. */ vrij?: true; /** Er is DocLang, dus ook de DocLang Viewer. */ doclang?: true; /** Waar een AI-samenvatting op kan steunen. Ontbreekt bij alleen een titel. */ samen?: 'volledig' | 'samenvatting'; /** De nummers zijn delen van de tekst, geen bladzijden. */ delen?: true; /** Er is geen webadres bij de bron. */ zonderAdres?: true; geciteerdDoor: number; versies: number; uitspraken: number; stellingen: number; begrippen: { id: string; nl: string }[];
  uitgever: Uitgever; /** Voor wie het gemaakt is, volgens het rapport. */ opdrachtgever?: string;
}
/** `lexicon`: wat Lexicon uit dit rapport las. */
export interface Treffer { werk: WerkKort; titel: Stuk[]; fragment: Stuk[]; paginas: number[]; via: string[]; lexicon?: { velden: Veld[]; termen: number; kern: { id: string; nl: string; en?: string; aantal: number }[] } }
export interface Vertaling { tekst: string; /** Wat de computer bij het narekenen opviel. */ let_op?: string }
export interface Facet { id: string; naam: string; aantal: number }
export interface ZoekAntwoord {
  vraag: string; totaal: number; pagina: number; perPagina: number; /** Zo lang zocht de server, zonder het netwerk. */ ms: number; verruimd: boolean;
  uitgebreid: { begrip: string; naam: string; woorden: string[] }[];
  treffers: Treffer[]; facetten: { gebied: Facet[]; instituut: Facet[]; soort: Facet[]; taal: Facet[]; begrip: Facet[]; volledig: Facet[] };
  jaren: { jaar: number; aantal: number }[];
}
export interface UitspraakTreffer { uitspraak: Uitspraak; tekst: Stuk[]; werk: WerkKort }
export interface Sessie { mode: 'gateway' | 'local'; /** Niet aangemeld: een bezoeker, herkend aan een cookie. */ gast?: boolean; /** Zo lang blijft staan wat een bezoeker maakt. */ bewaardagen?: number; aanmelden?: string; afmelden?: string; /** De dienst waar de accounts staan, zoals auth.indentia.ai. */ accountBij?: string; /** Het taalmodel is van de organisatie zelf, niet dat van Indentia in de cloud. */ eigenModel?: boolean; user: { id: string; name: string; email?: string }; csrf: string; /** Er is een taalmodel om te vertalen. */ vertalen?: boolean; /** … en om samen te vatten. */ samenvatten?: boolean; /** De wiki staat aan op deze server. */ wiki?: boolean }
export interface BiebItem { werk: string; labels: string[]; notitie: string; op: string }
export interface BiebZoek { id: string; naam: string; vraag: string; op: string }
/** Een bewaarde samenvatting is een kopie: hij verandert niet mee als Scholar er later een nieuwe maakt. */
export interface BiebSamen { id: string; naam: string; op: string; samenvatting: Samenvatting }
export interface Bieb { items: BiebItem[]; zoekopdrachten: BiebZoek[]; samenvattingen: BiebSamen[] }
/** Wat er via de berichtenbus binnenkwam. Zonder ingest ontbreekt dit. */
export interface IngestStatus {
  naam: string; verbonden: boolean; aantal: number; /** Zoveel daarvan zijn de tekst van een publicatie die Scholar al kende. */ onder: number; max: number; /** Neemt ook documenten die niet voor iedereen zijn. */ alles: boolean; laatst?: string;
  /** Berichten sinds de start, per uitkomst; `redenen` verdeelt de geweigerde. */ tellers: Record<string, number>; redenen: Record<string, number>;
  recent: { id: string; titel: string; op: string }[];
  /** Besloten documenten die uit het zicht klaarliggen. */ dicht: number; /** Bij de bron opengezet, maar Scholar heeft de tekst nog niet. */ wacht: number;
}
export interface GraafStatus { staat: 'laden' | 'gereed' | 'storing' | 'uit'; melding: string; triples: number; werken: number; stellingen: number; bewijs: number; geladenOp?: string }
export interface ProblemDetails { type: string; title: string; status: number; detail: string; code: string; /** Alleen bij een storing: hiermee is de regel in het log terug te vinden. */ trace_id?: string }

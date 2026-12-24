// Gesprekken met de onderzoeksassistent: wat de server bewaart en de voorkant toont.
import type { Bewijs } from './types.ts';
import type { Status } from './engine.ts';
import type { Niveau } from './zekerheid.ts';

export type Cel = string | number | null;
export interface Kolom { naam: string; type: 'getal' | 'tekst' }
/** Een tabel die een tool opleverde. Grafieken verwijzen ernaar; het model levert zelf geen rijen aan. */
export interface Tabel { id: string; titel: string; kolommen: Kolom[]; rijen: Cel[][]; afgekapt: boolean; bron: string; herkomst: 'corpus' | 'graaf' | 'citaten' }

export const GRAFIEKEN = ['staaf', 'liggende-staaf', 'gestapeld', 'lijn', 'spreiding', 'warmtekaart', 'netwerk', 'tabel'] as const;
export type GrafiekSoort = (typeof GRAFIEKEN)[number];
/** x en y zijn kolommen van de tabel. Bij een warmtekaart en een netwerk is `waarde` de kolom met het getal (kleur of dikte). */
export interface GrafiekSpec { soort: GrafiekSoort; gegevens: string; x: string; y: string; reeks?: string; waarde?: string; label?: string; eenheid?: string }
export interface StellingConcept { tekst: string; status: Status; steun: number; tegen: number; groepen: number; bewijs: Bewijs[] }

/** Een artikel voor de wiki, nog nergens vastgelegd. `artikel` is gevuld als het een bestaand artikel aanvult. */
export interface WikiConcept { artikel?: string; beschrijving: string; type: string; secties: { kop: string; zinnen: { tekst: string; uitspraken: string[] }[] }[]; citaten: Record<string, { werk: string; pagina: number; citaat: string; taal: string; bron: string }> }

interface Basis { id: string; titel: string; toelichting: string; op: string; beurt: number; vervangt?: string }
export type Resultaat = Basis & (
  | { soort: 'grafiek'; spec: GrafiekSpec }
  | { soort: 'weergave'; gegevens: string[]; bytes: number }
  | { soort: 'rapport'; tekst: string; controle: Controle }
  | { soort: 'stelling'; concept: StellingConcept; overgenomen?: string }
  | { soort: 'wiki'; concept: WikiConcept; /** Nummer van het voorstel in de wiki, nadat de gebruiker het voorlegde. */ overgenomen?: string });
export type ResultaatKort = Pick<Basis, 'id' | 'titel' | 'op'> & { soort: Resultaat['soort'] };

export interface Stap { id: string; naam: string; label: string; staat: 'loopt' | 'klaar' | 'fout'; gevonden?: number }
/** De drie velden waaruit een vrije weergave bestaat; de server maakt er een afgeschermde pagina van. */
export interface WeergaveBron { html: string; css: string; js: string }

export const BRONSOORTEN = ['bladzijde', 'uitspraak', 'werk', 'stelling', 'begrip', 'term', 'keten'] as const;
export type BronSoort = (typeof BRONSOORTEN)[number];
/** Een verwijzing in de tekst: `[wat er staat](bladzijde:tno-2024-r10662/27)`. */
export const SLEUTEL = /^(bladzijde|uitspraak|werk|stelling|begrip|term|keten):([\w./-]{1,200})$/;
export interface Verwijzing {
  soort: BronSoort; id: string; titel: string; onder?: string; kort: string; werk?: string; pagina?: number;
  /** Voor de kaart bij een verwijzing. */
  publicatie?: string; jaar?: number; instituut?: string; uitgever?: string; taal?: string; document?: true; vrij?: true; pdf?: string; aard?: string;
}
/** Een letterlijke passage die de tweede ronde bij een zin aanwees en die in de bron is teruggevonden. */
export interface Vindplaats { bron: string; citaat: string }
/** Een zin uit het antwoord, naast zijn bronnen gelegd. `van` en `tot` zijn posities in het antwoord. Zonder niveau beweert de zin niets. */
export interface AntwoordZin { van: number; tot: number; bronnen: string[]; niveau?: Niveau; mist?: string; citaten: Vindplaats[]; /** De tweede ronde gaf over deze zin geen oordeel. */ open?: true }
export type Etiket = 'onderbouwd' | 'geteld' | 'aangepast' | 'deels' | 'zonder-verwijzing' | 'niets-gelezen' | 'vast' | 'geen-antwoord';
export interface Controle { etiket: Etiket; vervallen: number; getallen: number; nietGevonden: string[] }
export type Stop = 'klaar' | 'tijd' | 'stappen' | 'lengte' | 'gestopt' | 'fout';
export interface Beurt {
  nr: number; vraag: string; op: string; antwoord: string; stappen: Stap[]; resultaten: string[]; verwijzingen: Verwijzing[]; controle: Controle;
  stop: Stop; melding?: string; model: string; ms: number; korpus: string;
  /** Per zin of zij in de bron staat. Ontbreekt bij oudere antwoorden en als het nakijken niet lukte. */
  zinnen?: AntwoordZin[];
  /** Publicaties die de gebruiker voor deze vraag had uitgezet. */
  zonder?: string[];
}
export interface GesprekKort { id: string; titel: string; gemaakt: string; gewijzigd: string; beurten: number; resultaten: ResultaatKort[]; bezig: boolean; /** Het gesprek gaat over dit document. */ document?: { id: string; titel: string } }
export interface Gesprek extends GesprekKort { verloop: Beurt[]; uitgewerkt: Resultaat[]; lopend?: { vraag: string; op: string };
  /** De vraag die bezig was toen de server stopte. */
  afgebroken?: { vraag: string; op: string } }

export type Gebeurtenis =
  | { t: 'stap'; stap: Stap } | { t: 'grens' } | { t: 'nakijken'; herstel?: number } | { t: 'tekst'; deel: string } | { t: 'resultaat'; resultaat: Resultaat } | { t: 'klaar'; beurt: Beurt; titel: string };

export interface AssistentStatus { beschikbaar: boolean; reden?: string; model?: string; perUur: number; maxVraag: number }

export const ETIKET: Record<Etiket, { naam: string; uitleg: string }> = {
  onderbouwd: { naam: 'Herleidbaar', uitleg: 'Elke verwijzing wijst naar een bron die in dit gesprek is gelezen en elk getal staat in de gelezen gegevens. Of elke zin ook klopt met zijn bron, staat bij Zekerheid.' },
  geteld: { naam: 'Geteld in Scholar', uitleg: 'Dit antwoord rust op tellingen over het corpus, niet op losse bronnen. Elk getal staat in die tellingen; de tabellen staan bij het resultaat.' },
  aangepast: { naam: 'Resultaat aangepast', uitleg: 'De assistent paste een resultaat uit dit gesprek aan en las daarvoor geen nieuwe bronnen.' },
  deels: { naam: 'Deels herleidbaar', uitleg: 'Een verwijzing is vervallen, of een getal staat niet in de gelezen gegevens.' },
  'zonder-verwijzing': { naam: 'Zonder verwijzing', uitleg: 'Dit antwoord verwijst naar geen enkele bron. Behandel het als onbewezen.' },
  'niets-gelezen': { naam: 'Niets gelezen', uitleg: 'Voor dit antwoord is niets uit Scholar gelezen.' },
  vast: { naam: 'Vaste tekst', uitleg: 'Deze tekst staat vast. Er is geen taalmodel voor gebruikt.' },
  'geen-antwoord': { naam: 'Geen antwoord', uitleg: 'Er kwam geen antwoord.' },
};

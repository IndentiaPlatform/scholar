// Knopen en randen voor de graafweergaven. De soorten komen overeen met klassen en eigenschappen uit ontologie/scholar.ttl.
import type { Status } from './engine.ts';
import type { Gebied } from './gebied.ts';
export type KnoopSoort = 'publicatie' | 'hoofdstuk' | 'begrip' | 'onderwerp' | 'uitspraak' | 'stelling' | 'auteur';
export type RandSoort = 'bevat' | 'noemt' | 'omschrijft' | 'zegt' | 'steunt' | 'weerspreekt' | 'gaat-over' | 'geschreven-door' | 'verwijst-naar' | 'versie-van' | 'lijkt-op';
export interface Knoop { id: string; soort: KnoopSoort; naam: string; onder?: string; iri: string; pagina?: number; jaar?: number; /** Hoe een lezer het kort noemt: eerste auteur en jaar. */ label?: string; gebied?: Gebied; instituut?: string; /** Bij een stelling: het oordeel van de weging. */ status?: Status; /** De publicatie waar het om gaat. */ midden?: true }
export interface Rand { id: string; van: string; naar: string; soort: RandSoort; pagina?: number; citaat?: string }
export interface Samenhang { knopen: Knoop[]; randen: Rand[]; /** Per soort wat er niet in past, zodat de lezer weet dat het beeld een keuze is. */ weggelaten: Record<string, number> }

export const KNOOP: Record<KnoopSoort, { naam: string; meer: string; klasse: string; uitleg: string }> = {
  publicatie: { naam: 'Publicatie', meer: 'publicaties', klasse: 'isch:Publication', uitleg: 'Een rapport, artikel of andere uitgave.' },
  hoofdstuk: { naam: 'Hoofdstuk', meer: 'hoofdstukken', klasse: 'idoc:Section', uitleg: 'Uit de opbouw van het document (DocLang).' },
  begrip: { naam: 'Begrip', meer: 'begrippen', klasse: 'skos:Concept', uitleg: 'Vaktaal die Lexicon in de rapporten vond.' },
  onderwerp: { naam: 'Onderwerp', meer: 'onderwerpen', klasse: 'skos:Concept', uitleg: 'Uit het vaste begrippenkader van Scholar.' },
  uitspraak: { naam: 'Uitspraak', meer: 'uitspraken', klasse: 'isch:Claim', uitleg: 'Een letterlijke zin met pagina.' },
  stelling: { naam: 'Stelling', meer: 'stellingen', klasse: 'isch:Proposition', uitleg: 'Een toetsbare bewering met bewijs voor en tegen.' },
  auteur: { naam: 'Auteur', meer: 'auteurs', klasse: 'isch:AuthorName', uitleg: 'Een naam zoals die in de metadata staat; geen vastgestelde persoon.' },
};
export const RAND: Record<RandSoort, { naam: string; terug: string; eigenschap: string }> = {
  bevat: { naam: 'bevat', terug: 'staat in', eigenschap: 'dcterms:hasPart' }, noemt: { naam: 'noemt', terug: 'genoemd in', eigenschap: 'isch:describedIn' }, omschrijft: { naam: 'legt uit', terug: 'uitgelegd in', eigenschap: 'skos:definition' },
  zegt: { naam: 'zegt', terug: 'staat in', eigenschap: 'prov:wasQuotedFrom' }, steunt: { naam: 'steunt', terug: 'gesteund door', eigenschap: 'cito:supports' }, weerspreekt: { naam: 'weerspreekt', terug: 'weersproken door', eigenschap: 'cito:disputes' },
  'gaat-over': { naam: 'gaat over', terug: 'onderwerp van', eigenschap: 'dcterms:subject' }, 'geschreven-door': { naam: 'geschreven door', terug: 'schreef', eigenschap: 'isch:authorName' }, 'verwijst-naar': { naam: 'verwijst naar', terug: 'geciteerd door', eigenschap: 'cito:cites' },
  'versie-van': { naam: 'andere versie van', terug: 'andere versie van', eigenschap: 'dcterms:hasVersion' }, 'lijkt-op': { naam: 'lijkt op', terug: 'lijkt op', eigenschap: 'berekend uit titel, samenvatting en onderwerpen' },
};
